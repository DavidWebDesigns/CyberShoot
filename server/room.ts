import { BLOCK_OPAQUE, BLOCK_SOLID, BLOCK_STOPS_BULLETS } from '@cybershoot/shared/blocks';
import { aimDirection, fallDamage, type DamageCause } from '@cybershoot/shared/combat';
import {
  DROP_SCATTER_M,
  DROPS_ACTIVE,
  FIRE_ORIGIN_TOLERANCE_M,
  GRENADE_DROPS_ACTIVE,
  GRENADE_THROW_COOLDOWN_S,
  INPUT_BURST_STEPS,
  INPUT_DRAIN_TICKS,
  INPUT_JITTER_STEPS,
  INPUT_QUEUE_MAX_STEPS,
  INPUT_RATE_TOLERANCE,
  INTEREST_RADIUS_M,
  LAG_COMP_HISTORY_S,
  MATCH_END_SCREEN_S,
  LAG_COMP_MAX_MS,
  MEDKIT_HEAL,
  MEDKIT_MOVE_MULT,
  MEDKIT_RESPAWN_S,
  MEDKIT_USE_S,
  MEDKITS_ACTIVE,
  PHYSICS_HZ,
  PICKUP_SLACK_M,
  PLAYER_HP,
  RECONNECT_WINDOW_S,
  ROOM_EMPTY_TTL_S,
  ROYALE_DROPS_ACTIVE,
  ROYALE_GRENADE_DROPS_ACTIVE,
  ROYALE_MEDKITS_ACTIVE,
  ROYALE_SPAWN_GAP_M,
  SCORE_SEND_INTERVAL_S,
  SPAWN_FAR_FRACTION,
  SPAWN_PROTECTION_S,
  STUN_SPREAD_DEG,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
  ZONE_DAMAGE_INTERVAL_S,
  ZONE_START_RADIUS_M,
} from '@cybershoot/shared/constants';
import { hillCenter, wholeSeconds } from '@cybershoot/shared/hill';
import { fireShot, soldierHitboxes, type BulletResult, type HitTarget } from '@cybershoot/shared/hitscan';
import { normalizePlayerColor, sanitizeName, separatePlayerColor } from '@cybershoot/shared/identity';
import type { Box3, MapDef, SpawnPoint } from '@cybershoot/shared/maps/mapDef';
import type { ModeId, TeamId } from '@cybershoot/shared/modes';
import { BoundedWorld, insidePlayArea } from '@cybershoot/shared/playArea';
import { eyeHeightM, spawnBody, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import type { Vec3 } from '@cybershoot/shared/grenades';
import { ammoBoxRounds, floorBelow, inPickupRange, pickupAction } from '@cybershoot/shared/pickup';
import { applyCommand, CommandButton, type InputCommand } from '@cybershoot/shared/playerCommand';
import {
  faceIndex,
  PlayerFlag,
  type CombatMessage,
  type DropsMessage,
  type ErrorCode,
  type FireMessage,
  type HillState,
  type LoadoutMessage,
  type LobbyMessage,
  type MatchMessage,
  type MatchResult,
  type MedkitMessage,
  type RemotePlayerState,
  type RoundState,
  type ScoreMessage,
  type SelfState,
  type ServerMessage,
  type ShotEnd,
  type ThrowMessage,
  type WelcomeMessage,
} from '@cybershoot/shared/protocol';
import { Random } from '@cybershoot/shared/random';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import {
  applyStatus,
  cureStatuses,
  findStatus,
  STATUSES,
  statusSpeedMult,
  stepStatuses,
  touchHazard,
  type StatusEffect,
  type StatusId,
} from '@cybershoot/shared/status';
import {
  GRENADE_LOOT_TABLE,
  isGrenadeId,
  LOOT_TABLE,
  ROYALE_LOOT_TABLE,
  spreadDeg,
  WEAPONS,
  type GrenadeId,
  type LootKind,
  type WeaponId,
  type WeaponSlot,
} from '@cybershoot/shared/weapons';
import { outsideZone, type ZoneSchedule } from '@cybershoot/shared/zone';
import { Arsenal, type FireRejection } from './arsenal';
import type { NavGraph } from './botNav';
import { BotBrain, botIdentity, type BotEnemy, type BotObjective, type BotView, type BotZone } from './bots';
import { GrenadeSystem, type GrenadeEffects, type GrenadeTarget } from './grenades';
import { PoseHistory, type Pose } from './lagCompensation';
import { Loot, type LootContext, type LootItem, type LootPoint } from './loot';
import { createMode, type GameMode, type ModePlayer } from './modes/index';
import { mapNav, royaleNav } from './navGrid';
import { createStats, recordKill, type PlayerStats } from './stats';

// Una sala: sus jugadores y su propio bucle de TICK_RATE ticks por segundo (docs/red-y-salas.md).
// El servidor manda: cada tick aplica los comandos de movimiento que mandó cada jugador (con la
// misma física que el cliente), valida sus disparos (cadencia, munición, compensación de lag),
// aplica el daño, las muertes y las reapariciones, y le envía a cada uno un snapshot con su
// cuerpo, su vida y los jugadores cercanos. Lo que hay en el piso (drops, server/loot.ts) también
// lo decide aquí: quién recoge qué, la munición y lo que se suelta al morir. Las granadas
// (server/grenades.ts), los estados alterados (shared/status.ts) y los botiquines también se
// deciden aquí: inventario, lanzamiento, daño por segundo y curación. Las reglas de la partida
// (equipos, fuego amigo, cómo cuenta cada baja, cuándo termina) son del modo (server/modes/): al
// terminar se muestra el marcador final MATCH_END_SCREEN_S y empieza otra partida. En los modos por
// rondas el modo dice cuándo empieza cada ronda (todos a su base, drops nuevos, sin granadas) y
// cuándo está todo congelado (se puede mirar, no caminar ni disparar). El modo también elige el
// área jugable: fuera de ella el mundo es pared (shared/playArea.ts). En Último en pie la sala
// reparte a todos en spawns al azar por el mapa completo, pone más drops (sin reaparición), aplica
// el daño de la zona que se cierra (el modo dice dónde está el borde) y a los eliminados les manda
// a todos los vivos, para que puedan seguir a cualquiera. Los bots de prueba (server/bots.ts) son
// jugadores más: mandan comandos y disparos por el mismo camino que un cliente.

/** Pasos de física por tick (60 / 30 = 2). */
const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;
/** Si el reloj se atrasa más que esto (servidor dormido, depurador), no se intenta recuperar. */
const MAX_CATCH_UP_TICKS = 5;
/** Compensación de lag: rebobinado máximo (ticks) y ticks de historial guardados. */
const LAG_COMP_MAX_TICKS = LAG_COMP_MAX_MS / TICK_MS;
const HISTORY_TICKS = Math.ceil(LAG_COMP_HISTORY_S * TICK_RATE) + 1;
/** Ticks entre dos envíos del marcador. */
const SCORE_INTERVAL_TICKS = Math.round(SCORE_SEND_INTERVAL_S * TICK_RATE);
/** Un evento de combate de un comando más viejo que esto (pasos) se descarta... */
const MAX_EVENT_AGE_STEPS = PHYSICS_HZ;
/** ...y se guardan a lo sumo estos esperando su comando (los más viejos se descartan). */
const MAX_PENDING_EVENTS = 64;
/** Disparos rechazados: se anota el primero de cada tipo y luego uno de cada tantos. */
const REJECTION_LOG_EVERY = 50;
/** Cómo quedó el jugador después de cada comando reciente (para los eventos que llegan tarde). */
const TRAIL_STEPS = MAX_EVENT_AGE_STEPS + 8;

/** Lo único que la sala necesita de una conexión. */
export interface PlayerLink {
  send(message: ServerMessage): void;
}

export interface JoinRequest {
  name: string;
  color: string;
  token: string | null;
}

export type JoinResult = { ok: true; playerId: number; welcome: WelcomeMessage } | { ok: false; code: ErrorCode; message: string };

export interface RoomOptions {
  code: string;
  map: MapDef;
  world: VoxelSource;
  /** Reloj en ms (inyectable para las pruebas). */
  now: () => number;
  /** Token de reconexión nuevo. */
  newToken: () => string;
  /** Modo de la partida (sin modo: práctica libre). */
  mode?: ModeId;
  /** Herramientas de prueba (teletransporte, `devGive`); por defecto, las del modo. */
  practiceTools?: boolean;
  /** Semilla de los drops de la partida (para repetir una partida al depurar); sin ella, al azar. */
  lootSeed?: number;
  /** Último en pie: tiempos de la zona (las pruebas usan unos más cortos). */
  zoneSchedule?: ZoneSchedule;
  log?: (message: string) => void;
}

/** Cómo quedó el jugador después de un comando (el disparo de ese comando sale de aquí). */
interface StepState {
  seq: number;
  /** Pasos aplicados hasta ese comando: el reloj del jugador. */
  steps: number;
  x: number;
  /** Pies y ojos (m). */
  y: number;
  eyeY: number;
  z: number;
  speedMS: number;
  onGround: boolean;
  crouching: boolean;
}

interface ServerPlayer {
  id: number;
  name: string;
  color: string;
  /** Equipo en los modos por equipos, o null. */
  team: TeamId | null;
  /** Bot de prueba: su "cliente" es un BotBrain dentro de la sala. */
  bot: BotBrain | null;
  token: string;
  link: PlayerLink | null;
  /** Cuándo se cortó su conexión (ms), o null si está conectado. */
  disconnectedAt: number | null;
  body: PlayerBody;
  yaw: number;
  pitch: number;
  nightVision: boolean;
  /** Camina con Shift (sus pasos no suenan). */
  walking: boolean;
  /** Comandos recibidos que esperan su turno, en orden. */
  queue: InputCommand[];
  /** Último seq recibido (los repetidos o viejos se ignoran) y último aplicado (ack). */
  lastReceivedSeq: number;
  ack: number;
  /** Crédito de pasos de física (anti-trampa de velocidad). */
  budget: number;
  /** Ticks seguidos con la cola por encima de INPUT_JITTER_STEPS. */
  backlogTicks: number;
  /** Pasos de física aplicados desde que entró: su reloj para la cadencia y la recarga. */
  steps: number;
  /** Los últimos comandos aplicados (TRAIL_STEPS). */
  trail: StepState[];
  /** Disparos, recargas y cambios de arma que esperan a que se aplique su comando. */
  events: CombatMessage[];
  lastEventSeq: number;
  hp: number;
  alive: boolean;
  /** Muerto: cuándo reaparece (ms). */
  respawnAt: number;
  /** Invulnerable hasta (ms). */
  protectedUntil: number;
  arsenal: Arsenal;
  /** Daño recibido en esta vida, por atacante (asistencias). */
  ledger: Map<number, number>;
  stats: PlayerStats;
  /** Último ping que midió su cliente (ms). */
  pingMs: number;
  /** Disparos rechazados por el anti-trampa, por motivo (para pruebas y registros). */
  rejected: Partial<Record<FireRejection, number>>;
  /** Granadas que lleva (en el orden en que las recogió) y botiquines guardados. */
  grenades: GrenadeId[];
  medkits: number;
  /** Estados alterados (shared/status.ts). */
  status: StatusEffect[];
  /** Usando un botiquín: en qué paso de su reloj termina (null = no lo está usando). */
  healEndStep: number | null;
  /** Cuándo lanzó su última granada (s del reloj del jugador). */
  lastThrowS: number;
}

/** Daño que no es de un golpe: el de los estados (veneno, fuego) no interrumpe el botiquín. */
interface DamageOptions {
  /** Desde dónde vino (indicador de daño): por defecto el atacante, o la víctima si no hay. */
  from?: { x: number; z: number };
  overTime?: boolean;
}

export class Room {
  readonly code: string;
  readonly mode: GameMode;
  tick = 0;
  /** El mapa visto desde el modo: pared fuera del área jugable. */
  private readonly world: BoundedWorld;
  private readonly practiceTools: boolean;
  /** Puntos de aparición dentro del área del modo (Último en pie: los del mapa completo). */
  private readonly spawns: SpawnPoint[];
  /** Último en pie: mapa completo, zona que se cierra, sin reaparecer. */
  private readonly royale: boolean;
  /** Grafo de caminos de los bots (el de la bodega, o el del mapa completo en Último en pie). */
  private readonly nav: NavGraph;
  /** Último en pie: segundos juntados para el próximo golpe de la zona. */
  private zoneClock = 0;
  /** Último en pie: cuántos bots pidió quien creó la sala (al empezar cada partida se rellena). */
  private botTarget = 0;
  /** Azar de la sala (spawns, bots): con semilla, para repetir una partida al depurar. */
  private readonly rng: Random;
  /** Partida en juego, o terminada mostrando el marcador final hasta `restartAt` (ms). */
  private phase: 'playing' | 'ended' = 'playing';
  private restartAt = 0;
  private result: MatchResult | null = null;
  /** Cambió algo del estado de la partida (puntos de equipo): se avisa a todos al final del tick. */
  private matchDirty = false;
  private readonly players = new Map<number, ServerPlayer>();
  private nextPlayerId = 1;
  private joins = 0;
  private botsAdded = 0;
  /** Siguiente punto de la base de cada equipo (se reparten en orden). */
  private teamSpawnTurn: [number, number] = [0, 0];
  private hostId = 0;
  private emptySince: number;
  private nextTickAt: number | null = null;
  private readonly history = new PoseHistory(HISTORY_TICKS);
  private scoreDirty = false;
  private lastScoreTick = -Infinity;
  /** Lo que hay en el piso: armas y cajas de munición (uno nuevo en cada partida). */
  private loot: Loot;
  /** Cambió lo que hay en el piso: se avisa a todos al final del tick. */
  private lootDirty = false;
  /** Granadas en vuelo, humo, charcos y fuego. */
  private readonly grenades: GrenadeSystem;
  /** Lo que las granadas le hacen a los jugadores de la sala. */
  private readonly grenadeEffects: GrenadeEffects = {
    damage: (targetId, amount, throwerId, kind, from) => {
      const victim = this.players.get(targetId);
      if (!victim) return;
      const attacker = this.players.get(throwerId) ?? null;
      const result = this.damage(victim, amount, attacker, kind, false, { from });
      if (result && attacker && attacker !== victim) attacker.link?.send({ t: 'hit', target: targetId, damage: result.dealt, head: false, killed: result.killed });
    },
    status: (targetId, id, durationS, sourceId, strength) => {
      const player = this.affectable(targetId, sourceId, id);
      if (player) applyStatus(player.status, id, durationS, sourceId, strength);
    },
    hazard: (targetId, id, sourceId) => {
      const player = this.affectable(targetId, sourceId, id);
      if (player) touchHazard(player.status, id, sourceId);
    },
    broadcast: (message) => {
      for (const p of this.players.values()) p.link?.send(message);
    },
  };

  constructor(private readonly options: RoomOptions) {
    this.code = options.code;
    this.emptySince = options.now();
    const seed = options.lootSeed ?? Math.floor(Math.random() * 2 ** 32);
    this.rng = new Random(seed ^ 0x5bd1e995);
    this.mode = createMode(options.mode ?? 'practice', options.map, () => this.rng.next(), { zoneSchedule: options.zoneSchedule });
    const info = this.mode.info;
    this.royale = info.id === 'lastStanding';
    this.practiceTools = options.practiceTools ?? info.practiceTools;
    // Área jugable del modo (si el mapa la tiene): fuera de ella todo es pared.
    const area: readonly Box3[] | null = (info.playArea && options.map.playAreas?.[info.playArea]?.boxes) || null;
    this.world = new BoundedWorld(options.world, area);
    const V = VOXEL_SIZE_M;
    const inArea = (p: { x: number; y: number; z: number }): boolean => insidePlayArea(area, (p.x + 0.5) * V, (p.y + 0.5) * V, (p.z + 0.5) * V);
    // Los modos con área suman los spawns repartidos (en práctica, solo los de siempre).
    const spawns = area ? [...options.map.spawns, ...(options.map.ffaSpawns ?? [])] : [...options.map.spawns];
    this.spawns = spawns.filter((s) => inArea(s.pos));
    if (this.spawns.length === 0) this.spawns = [...options.map.spawns];
    if (this.royale) {
      // El grafo de la superficie y los spawns al azar se arman una vez por mapa (tarda un poco).
      const built = royaleNav(options.map, options.world);
      if (built.spawns.length > 0) this.spawns = built.spawns;
      this.nav = built.nav;
      this.log(`[sala ${options.code}] grafo del mapa completo: ${built.nav.size} puntos, ${built.spawns.length} spawns (${Math.round(built.buildMs)} ms)`);
    } else {
      this.nav = mapNav(options.map);
    }
    this.grenades = new GrenadeSystem(this.world);
    this.loot = this.createLoot(seed);
    this.log(`[sala ${options.code}] ${info.name}, drops con semilla ${seed}`);
  }

  /**
   * Lo que hay en el piso de una partida: los puntos del mapa dentro del área, apoyados en el piso
   * (en m). Empieza ya.
   */
  private createLoot(seed: number): Loot {
    const V = VOXEL_SIZE_M;
    const area = this.world.area;
    const center = (p: { x: number; y: number; z: number }): LootPoint => {
      const x = (p.x + 0.5) * V;
      const z = (p.z + 0.5) * V;
      return { x, y: floorBelow(this.world, x, (p.y + 0.5) * V, z), z };
    };
    // Último en pie: solo los puntos dentro del primer círculo de la zona (las esquinas quedan afuera).
    const mapCenter = { x: (this.options.map.size.x * V) / 2, z: (this.options.map.size.z * V) / 2 };
    const inZone = (p: { x: number; z: number }): boolean => !this.royale || Math.hypot((p.x + 0.5) * V - mapCenter.x, (p.z + 0.5) * V - mapCenter.z) <= ZONE_START_RADIUS_M;
    const inside = (p: { x: number; y: number; z: number }): boolean => inZone(p) && insidePlayArea(area, (p.x + 0.5) * V, (p.y + 0.5) * V, (p.z + 0.5) * V);
    const weaponPoints = this.options.map.weaponSpawnPoints.filter(inside).map(center);
    const loot = new Loot({
      seed,
      // Por rondas, lo que se recoge no reaparece: todo se regenera al empezar la ronda siguiente.
      // En Último en pie tampoco (hay más activos desde el principio).
      respawns: this.mode.info.maxRounds === 0 && !this.royale,
      points: weaponPoints,
      // Los drops quedan lejos de los portones (los spawns del mapa), no de los repartidos.
      spawns: this.options.map.spawns.map((s) => center(s.pos)),
      active: this.royale ? ROYALE_DROPS_ACTIVE : DROPS_ACTIVE,
      table: this.royale ? ROYALE_LOOT_TABLE : LOOT_TABLE,
      pools: [
        // Paquetes de una granada en los mismos puntos que las armas (nunca dos cosas en un punto).
        { points: weaponPoints, active: this.royale ? ROYALE_GRENADE_DROPS_ACTIVE : GRENADE_DROPS_ACTIVE, table: GRENADE_LOOT_TABLE },
        // Botiquines escondidos: puntos propios y reaparición fija.
        {
          points: this.options.map.medkitPoints.filter(inside).map(center),
          active: this.royale ? ROYALE_MEDKITS_ACTIVE : MEDKITS_ACTIVE,
          table: [{ kind: 'medkit', weight: 1 }],
          respawnS: [MEDKIT_RESPAWN_S, MEDKIT_RESPAWN_S],
        },
      ],
    });
    loot.start(this.lootContext());
    return loot;
  }

  get mapId(): string {
    return this.options.map.id;
  }

  /** Personas conectadas ahora (sin los bots). */
  get connectedCount(): number {
    let count = 0;
    for (const p of this.players.values()) if (p.link && !p.bot) count++;
    return count;
  }

  /** Personas en la sala (conectadas o esperando reconectarse). */
  private get humanCount(): number {
    let count = 0;
    for (const p of this.players.values()) if (!p.bot) count++;
    return count;
  }

  /** La sala lleva sin personas más de ROOM_EMPTY_TTL_S (los bots solos no la mantienen): hay que borrarla. */
  isExpired(now: number): boolean {
    return this.humanCount === 0 && now - this.emptySince >= ROOM_EMPTY_TTL_S * 1000;
  }

  /** Jugadores en la sala que cuentan para el modo (conectados, con los bots). */
  private modePlayers(): ServerPlayer[] {
    return [...this.players.values()].filter((p) => p.link);
  }

  // ── Entrar y salir ────────────────────────────────────────────────

  join(link: PlayerLink, request: JoinRequest): JoinResult {
    return this.admit(link, request, null);
  }

  /**
   * Bots de prueba (?bots=N): entran como jugadores más, dejando siempre lugar para una persona.
   * Devuelve cuántos entraron.
   */
  addBots(count: number): number {
    if (this.royale) this.botTarget = Math.max(this.botTarget, Math.min(count, this.mode.info.maxPlayers - 1));
    let added = 0;
    for (let i = 0; i < count && this.players.size < this.mode.info.maxPlayers - 1; i++) {
      const identity = botIdentity(this.botsAdded++);
      const brain = new BotBrain(Math.floor(this.rng.next() * 2 ** 32));
      if (this.admit({ send: () => {} }, { name: identity.name, color: identity.color, token: null }, brain).ok) added++;
    }
    return added;
  }

  private admit(link: PlayerLink, request: JoinRequest, bot: BotBrain | null): JoinResult {
    this.dropExpiredPlayers(this.options.now());
    // Reconexión: el token de un jugador desconectado hace menos de RECONNECT_WINDOW_S.
    // Si ese jugador sigue conectado (otra pestaña con el mismo token), entra uno nuevo.
    const previous = request.token ? [...this.players.values()].find((p) => p.token === request.token && !p.link) : undefined;
    if (previous) {
      previous.link = link;
      previous.disconnectedAt = null;
      this.resetInput(previous);
      // El cliente vuelve con la pistola (puede haber recargado la página): las armas se
      // empiezan de nuevo, igual que la numeración de sus disparos.
      previous.arsenal = new Arsenal();
      previous.lastThrowS = -Infinity;
      // En medio de una ronda vuelve como espectador hasta la siguiente.
      if (previous.alive && !this.mode.canRespawn(previous)) this.setOut(previous);
      this.log(`[sala ${this.code}] ${previous.name} volvió (#${previous.id})`);
      const welcome = this.welcome(previous, false, true);
      link.send(welcome);
      link.send(this.dropsMessage());
      for (const message of this.grenades.joinMessages()) link.send(message);
      link.send(this.matchMessage());
      this.broadcastLobby();
      return { ok: true, playerId: previous.id, welcome };
    }

    const name = sanitizeName(request.name);
    if (!name) return { ok: false, code: 'badName', message: 'Escribe un nombre para entrar.' };
    const normalized = normalizePlayerColor(request.color);
    if (!normalized) return { ok: false, code: 'badColor', message: 'El color no es válido.' };
    // Sala llena: una persona le quita el lugar a un bot.
    if (!bot && this.players.size >= this.mode.info.maxPlayers) this.kickBot();
    if (this.players.size >= this.mode.info.maxPlayers) return { ok: false, code: 'roomFull', message: 'La sala está llena.' };

    const taken = [...this.players.values()].map((p) => p.color);
    const { color, adjusted } = separatePlayerColor(normalized, taken);
    const team = this.mode.onPlayerJoin(this.modePlayers());
    const spawn = this.pickSpawn(null, team);
    const now = this.options.now();
    // En medio de una ronda entra como espectador y aparece en la siguiente.
    const alive = this.mode.canRespawn({ id: -1, team, stats: createStats() });
    const player: ServerPlayer = {
      id: this.nextPlayerId++,
      name,
      color,
      team,
      bot,
      token: this.options.newToken(),
      link,
      disconnectedAt: null,
      body: this.spawnAt(spawn),
      yaw: spawn.yaw,
      pitch: 0,
      nightVision: false,
      walking: false,
      queue: [],
      lastReceivedSeq: 0,
      ack: 0,
      budget: 0,
      backlogTicks: 0,
      steps: 0,
      trail: [],
      events: [],
      lastEventSeq: 0,
      hp: alive ? PLAYER_HP : 0,
      alive,
      respawnAt: 0,
      protectedUntil: alive ? now + SPAWN_PROTECTION_S * 1000 : 0,
      arsenal: new Arsenal(),
      ledger: new Map(),
      stats: createStats(),
      pingMs: 0,
      rejected: {},
      grenades: [],
      medkits: 0,
      status: [],
      healEndStep: null,
      lastThrowS: -Infinity,
    };
    this.players.set(player.id, player);
    this.joins++;
    if (!bot && !this.players.has(this.hostId)) this.hostId = player.id;
    this.log(`[sala ${this.code}] entró ${name} (#${player.id}${team === null ? '' : `, equipo ${team === 0 ? 'azul' : 'naranja'}`}, ${this.players.size} en la sala)`);
    const welcome = this.welcome(player, adjusted, false);
    if (!bot) {
      link.send(welcome);
      link.send(this.dropsMessage());
      for (const message of this.grenades.joinMessages()) link.send(message);
      link.send(this.matchMessage());
    }
    this.broadcastLobby();
    return { ok: true, playerId: player.id, welcome };
  }

  /** Saca un bot para hacerle lugar a una persona (primero uno ya eliminado; del equipo con más jugadores). */
  private kickBot(): void {
    const bots = [...this.players.values()].filter((p) => p.bot);
    if (bots.length === 0) return;
    const size = (team: TeamId | null): number => [...this.players.values()].filter((p) => p.team === team).length;
    bots.sort((a, b) => Number(a.alive) - Number(b.alive) || size(b.team) - size(a.team) || b.id - a.id);
    this.leave(bots[0]!.id);
  }

  /** Salió a propósito (volvió al menú): se va enseguida. */
  leave(playerId: number): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.dropGear(player);
    this.remove(player);
  }

  /** Se cortó su conexión: conserva su lugar RECONNECT_WINDOW_S por si vuelve. */
  disconnect(playerId: number, link: PlayerLink): void {
    const player = this.players.get(playerId);
    if (!player || player.link !== link) return;
    // Al volver empieza con la pistola: lo que llevaba queda en el piso, donde estaba.
    this.dropGear(player);
    player.healEndStep = null;
    player.link = null;
    player.disconnectedAt = this.options.now();
    this.resetInput(player);
    this.log(`[sala ${this.code}] se desconectó ${player.name} (#${player.id})`);
    this.broadcastLobby();
  }

  private remove(player: ServerPlayer): void {
    this.players.delete(player.id);
    this.log(`[sala ${this.code}] salió ${player.name} (#${player.id}, quedan ${this.players.size})`);
    if (!player.bot && this.humanCount === 0) this.emptySince = this.options.now();
    // El anfitrión pasa a la siguiente persona (la que lleva más tiempo en la sala).
    if (player.id === this.hostId) this.hostId = [...this.players.values()].find((p) => !p.bot)?.id ?? 0;
    this.broadcastLobby();
  }

  private dropExpiredPlayers(now: number): void {
    for (const p of [...this.players.values()]) {
      if (p.disconnectedAt !== null && now - p.disconnectedAt >= RECONNECT_WINDOW_S * 1000) this.remove(p);
    }
  }

  private resetInput(player: ServerPlayer): void {
    // Cada conexión numera sus comandos desde 1.
    player.queue = [];
    player.lastReceivedSeq = 0;
    player.ack = 0;
    player.budget = 0;
    player.backlogTicks = 0;
    player.trail = [];
    player.events = [];
    player.lastEventSeq = 0;
  }

  /**
   * Dónde aparece `self` (null = alguien que está entrando) del equipo `team`. Al empezar una
   * partida o una ronda por equipos (o sin enemigos vivos), en la base de su equipo (la que diga el
   * modo: por rondas cambian de lado a la mitad). Si no, lejos de los enemigos vivos: al azar entre
   * los puntos que quedan casi tan lejos como el más lejano (SPAWN_FAR_FRACTION). Sin nadie, el
   * siguiente de la lista. Nunca donde el modo no deja (Rey de la Colina: junto a la zona), salvo
   * que no quede otro punto.
   */
  private pickSpawn(self: ServerPlayer | null, team: TeamId | null, matchStart = false): SpawnPoint {
    const me: ModePlayer = self ?? { id: -1, team, stats: createStats() };
    const enemies = [...this.players.values()].filter((p) => p !== self && p.alive && p.link && this.mode.areEnemies(me, p));
    const side = this.mode.spawnBase(team);
    const base = side !== null ? this.allowedSpawns(this.options.map.teamSpawns?.[side] ?? []) : [];
    if (base.length > 0 && (matchStart || enemies.length === 0)) return base[this.teamSpawnTurn[side!]++ % base.length]!;
    const spawns = this.allowedSpawns(this.spawns);
    const V = VOXEL_SIZE_M;
    if (this.royale) {
      // Último en pie: al azar por el mapa, a más de ROYALE_SPAWN_GAP_M de cualquier vivo (si hay lugar).
      const open = spawns.filter((s) => enemies.every((p) => Math.hypot(p.body.x - (s.pos.x + 0.5) * V, p.body.z - (s.pos.z + 0.5) * V) >= ROYALE_SPAWN_GAP_M));
      if (open.length > 0) return this.rng.pick(open);
    }
    if (enemies.length === 0) return spawns[this.joins % spawns.length]!;
    const far = spawns.map((spawn) => {
      let nearest = Infinity;
      for (const p of enemies) nearest = Math.min(nearest, Math.hypot(p.body.x - spawn.pos.x * V, p.body.z - spawn.pos.z * V));
      return nearest;
    });
    let best = 0;
    for (const d of far) best = Math.max(best, d);
    const good = spawns.filter((_, i) => far[i]! >= best * SPAWN_FAR_FRACTION);
    return this.rng.pick(good);
  }

  /** Los puntos donde el modo deja aparecer ahora (si no deja en ninguno, todos). */
  private allowedSpawns(points: readonly SpawnPoint[]): readonly SpawnPoint[] {
    const V = VOXEL_SIZE_M;
    const allowed = points.filter((s) => this.mode.spawnAllowed((s.pos.x + 0.5) * V, (s.pos.z + 0.5) * V));
    return allowed.length > 0 ? allowed : points;
  }

  private spawnAt(spawn: SpawnPoint): PlayerBody {
    const V = VOXEL_SIZE_M;
    return spawnBody(this.world, (spawn.pos.x + 0.5) * V, spawn.pos.y * V, (spawn.pos.z + 0.5) * V);
  }

  // ── Entradas ──────────────────────────────────────────────────────

  receiveInput(playerId: number, commands: readonly InputCommand[]): void {
    const player = this.players.get(playerId);
    if (!player?.link) return;
    for (const command of commands) {
      if (command.seq <= player.lastReceivedSeq) continue;
      player.lastReceivedSeq = command.seq;
      // Muerto (o partida terminada): los comandos se confirman (el cliente deja de esperarlos)
      // pero no se aplican.
      if (!player.alive || this.phase !== 'playing') {
        player.ack = command.seq;
        continue;
      }
      const accepted = { ...command };
      if (accepted.teleport && !this.practiceTools) delete accepted.teleport;
      if (accepted.teleport) accepted.teleport = this.clampToMap(accepted.teleport);
      player.queue.push(accepted);
    }
    // Una cola muy larga (corte largo, o un cliente que manda de más): los más viejos se descartan.
    if (player.queue.length > INPUT_QUEUE_MAX_STEPS) player.queue.splice(0, player.queue.length - INPUT_QUEUE_MAX_STEPS);
  }

  /**
   * Un disparo, recarga o cambio de arma. Se procesa cuando el servidor aplica el comando `seq`
   * (el último que el cliente había aplicado en ese momento): así sale del mismo lugar y en el
   * mismo instante del reloj del jugador que en su pantalla. Si ese comando ya se aplicó, enseguida.
   */
  receiveCombat(playerId: number, event: CombatMessage): void {
    const player = this.players.get(playerId);
    if (!player?.link || !player.alive || this.phase !== 'playing') return;
    // Nunca adelantado a sus comandos, siempre en orden y no muy viejo.
    if (event.seq > player.lastReceivedSeq || event.seq < player.lastEventSeq) return;
    if (event.seq < player.ack - MAX_EVENT_AGE_STEPS) return;
    player.lastEventSeq = event.seq;
    if (event.seq <= player.ack && player.events.length === 0) {
      this.applyEvent(player, event);
      return;
    }
    player.events.push(event);
    if (player.events.length > MAX_PENDING_EVENTS) player.events.shift();
  }

  setNightVision(playerId: number, on: boolean): void {
    const player = this.players.get(playerId);
    if (player) player.nightVision = on;
  }

  /** Ping que midió el cliente (columna del marcador). */
  setPing(playerId: number, pingMs: number): void {
    const player = this.players.get(playerId);
    if (!player || player.pingMs === pingMs) return;
    player.pingMs = pingMs;
    this.scoreDirty = true;
  }

  /** Herramienta de prueba (salas de práctica): una granada o un botiquín, si hay lugar. */
  devGive(playerId: number, kind: GrenadeId | 'medkit'): void {
    const player = this.players.get(playerId);
    if (!this.practiceTools || !player?.link || !player.alive) return;
    const action = pickupAction(kind, this.gear(player));
    if (action === 'medkit') player.medkits++;
    else if (action === 'grenade' && kind !== 'medkit') player.grenades.push(kind);
  }

  private clampToMap([x, y, z]: [number, number, number]): [number, number, number] {
    const { size } = this.options.map;
    const V = VOXEL_SIZE_M;
    const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, v));
    return [clamp(x, size.x * V), clamp(y, size.y * V), clamp(z, size.z * V)];
  }

  // ── Tick ──────────────────────────────────────────────────────────

  /** Corre los ticks que tocan según el reloj (lo llama el programador de salas). */
  update(now: number): void {
    if (this.nextTickAt === null) this.nextTickAt = now;
    let ticks = 0;
    while (now >= this.nextTickAt && ticks < MAX_CATCH_UP_TICKS) {
      this.step();
      this.nextTickAt += TICK_MS;
      ticks++;
    }
    if (now - this.nextTickAt > TICK_MS * MAX_CATCH_UP_TICKS) this.nextTickAt = now;
  }

  /**
   * Un tick: reaparecen los que esperaban, los bots deciden, se aplican las entradas (con sus
   * disparos), se guarda dónde quedó cada uno (compensación de lag), corren las granadas, los
   * estados y los drops, el modo dice si terminó la partida, y se envía lo que cambió y un
   * snapshot a cada persona. Con la partida terminada nadie se mueve: solo corre la cuenta hasta
   * la siguiente.
   */
  step(): void {
    this.tick++;
    const now = this.options.now();
    this.dropExpiredPlayers(now);
    if (this.phase === 'ended' && now >= this.restartAt) this.startMatch();
    if (this.phase === 'playing') {
      // El modo mira dónde quedó cada uno el tick anterior (la zona de la colina, quién sigue vivo).
      const changes = this.mode.tick(TICK_MS / 1000, this.modePlayers());
      if (changes.match) this.matchDirty = true;
      if (changes.score) this.scoreDirty = true;
      if (changes.newRound) this.startRound();
      for (const player of this.players.values()) {
        if (!player.alive && now >= player.respawnAt && this.mode.canRespawn(player)) this.respawn(player);
      }
      // Congelados, los bots no deciden nada (si no, creerían que se trabaron).
      if (!this.mode.locked()) this.thinkBots();
      for (const player of this.players.values()) if (player.link && player.alive) this.simulate(player);
    }
    this.recordHistory();
    if (this.phase === 'playing' && !this.mode.locked()) {
      // Granadas y zonas (marcan quién pisa el charco), y después el daño de los estados.
      this.grenades.update(STEPS_PER_TICK, this.grenadeTargets(), this.grenadeEffects);
      this.stepStatuses();
      this.stepZone();
    }
    if (this.phase === 'playing') {
      if (this.loot.update(now / 1000, this.lootContext())) this.lootDirty = true;
      const result = this.mode.checkWinCondition(this.modePlayers());
      if (result) this.endMatch(result);
    }
    if (this.lootDirty) this.broadcastDrops();
    if (this.matchDirty) this.broadcastMatch();
    if (this.scoreDirty && this.tick - this.lastScoreTick >= SCORE_INTERVAL_TICKS) this.broadcastScore();
    for (const player of this.players.values()) if (player.link && !player.bot) player.link.send(this.snapshotFor(player, now));
  }

  // ── Partida ───────────────────────────────────────────────────────

  /** Terminó la partida: nadie se mueve ni dispara, y a todos les llega el marcador final y el MVP. */
  private endMatch(result: MatchResult): void {
    this.phase = 'ended';
    this.result = result;
    this.restartAt = this.options.now() + MATCH_END_SCREEN_S * 1000;
    for (const p of this.players.values()) {
      p.queue = [];
      p.events = [];
      p.ack = p.lastReceivedSeq;
      p.healEndStep = null;
    }
    const name = (id: number): string => this.players.get(id)?.name ?? '—';
    const winner = result.winnerTeam !== null ? `equipo ${result.winnerTeam === 0 ? 'azul' : 'naranja'}` : result.winner ? name(result.winner) : 'empate';
    const goal = { kills: 'bajas', hill: 'puntos', rounds: 'rondas', survival: 'último en pie' }[this.mode.info.objective];
    this.log(`[sala ${this.code}] fin de la partida (${result.reason === 'score' ? goal : 'tiempo'}): ganó ${winner}, MVP ${name(result.mvp)}`);
    this.broadcastScore();
    this.broadcastMatch();
  }

  /**
   * Empieza otra partida con los mismos jugadores: marcador y puntos a cero, drops nuevos (otra
   * semilla), sin granadas en el piso, y todos aparecen de nuevo (por equipos, cada uno en su base).
   */
  private startMatch(): void {
    this.phase = 'playing';
    this.result = null;
    this.mode.reset();
    this.teamSpawnTurn = [0, 0];
    this.grenades.clear();
    const seed = Math.floor(this.rng.next() * 2 ** 32);
    this.loot = this.createLoot(seed);
    this.lootDirty = true;
    this.log(`[sala ${this.code}] nueva partida, drops con semilla ${seed}`);
    for (const p of this.players.values()) {
      p.stats = createStats();
      p.alive = false;
      p.bot?.reset();
    }
    for (const p of this.players.values()) this.respawn(p, true);
    // Último en pie: vuelven los bots que salieron para hacerle lugar a alguien que ya se fue.
    if (this.royale) {
      const bots = [...this.players.values()].filter((p) => p.bot).length;
      if (bots < this.botTarget) this.addBots(this.botTarget - bots);
    }
    this.zoneClock = 0;
    this.broadcastScore();
    this.broadcastMatch();
  }

  /**
   * Empieza una ronda (modos por rondas): sin granadas, drops del mapa nuevos (otra semilla) y
   * todos en la base de su equipo con vida llena y sin estados. Los que murieron (y los que
   * entraron durante la ronda) aparecen con la pistola; los que sobrevivieron conservan lo que
   * llevaban. En la primera ronda todos empiezan de cero, con el marcador en cero. Sin protección
   * al aparecer: la congelación ya deja a cada equipo en su base.
   */
  private startRound(): void {
    const first = (this.mode.round()?.number ?? 1) <= 1;
    this.teamSpawnTurn = [0, 0];
    this.grenades.clear();
    const seed = Math.floor(this.rng.next() * 2 ** 32);
    this.loot = this.createLoot(seed);
    this.lootDirty = true;
    for (const p of this.players.values()) {
      if (first) p.stats = createStats();
      p.bot?.reset();
      if (!p.link) {
        // Desconectado: queda fuera de la ronda (si vuelve, espera la siguiente).
        this.setOut(p);
        continue;
      }
      this.respawn(p, true, !first && p.alive);
      p.protectedUntil = 0;
    }
    this.log(`[sala ${this.code}] ronda ${this.mode.round()?.number ?? 0}, drops con semilla ${seed}`);
    this.scoreDirty = true;
    this.matchDirty = true;
  }

  /** Queda fuera de la ronda (sin baja ni muerte): muerto, esperando la siguiente. */
  private setOut(player: ServerPlayer): void {
    player.alive = false;
    player.hp = 0;
    player.status = [];
    player.healEndStep = null;
    player.protectedUntil = 0;
    player.respawnAt = 0;
  }

  private matchMessage(): MatchMessage {
    const playing = this.phase === 'playing';
    return {
      t: 'match',
      mode: this.mode.info.id,
      phase: this.phase,
      timeLeftS: playing ? this.mode.timeLeftS() : Math.max(0, (this.restartAt - this.options.now()) / 1000),
      scoreLimit: this.mode.info.scoreLimit,
      teamScores: this.mode.teamScores(),
      hill: this.mode.hill(),
      round: this.mode.round(),
      royale: this.mode.royale(),
      result: this.result,
    };
  }

  private broadcastMatch(): void {
    this.matchDirty = false;
    const message = this.matchMessage();
    for (const p of this.players.values()) if (!p.bot) p.link?.send(message);
  }

  // ── Bots ──────────────────────────────────────────────────────────

  /** Cada bot mira la partida y manda sus comandos y disparos como un cliente más. */
  private thinkBots(): void {
    for (const p of this.players.values()) {
      if (!p.bot || !p.link) continue;
      const { commands, events } = p.bot.think(this.botView(p));
      if (commands.length > 0) this.receiveInput(p.id, commands);
      for (const event of events) this.receiveCombat(p.id, event);
    }
  }

  /** Lo que un bot sabe de la partida: lo suyo, los enemigos que podría ver y lo que hay en el piso. */
  private botView(bot: ServerPlayer): BotView {
    const now = this.options.now();
    const enemies: BotEnemy[] = [];
    for (const p of this.players.values()) {
      if (!p.link || !p.alive || now < p.protectedUntil || !this.mode.areEnemies(bot, p)) continue;
      enemies.push({ id: p.id, x: p.body.x, y: p.body.y, z: p.body.z, crouching: p.body.crouching });
    }
    // La recarga termina sola con el tiempo del bot: si no, el bot (que no dispara mientras ve
    // que recarga) y el servidor (que la cierra con el próximo evento) se esperan para siempre.
    bot.arsenal.update(bot.steps / PHYSICS_HZ);
    const { arsenal } = bot;
    return {
      world: this.world,
      nav: this.nav,
      timeS: this.tick / TICK_RATE,
      tick: this.tick,
      self: {
        alive: bot.alive,
        body: bot.body,
        yaw: bot.yaw,
        lastSeq: bot.lastReceivedSeq,
        weapon: arsenal.gun.weapon,
        mag: arsenal.gun.mag,
        reserve: arsenal.gun.reserve,
        reloading: arsenal.reloading,
        active: arsenal.active,
        primary: arsenal.primary ? { ...arsenal.primary } : null,
        gear: this.gear(bot),
        blinded: findStatus(bot.status, 'blinded') !== undefined,
      },
      enemies,
      items: [...this.loot.list()].map((i) => ({ id: i.id, kind: i.kind, x: i.x, y: i.y, z: i.z })),
      objective: this.botObjective(),
      zone: this.botZone(),
    };
  }

  /** Último en pie: el borde de la zona ahora y adónde llegar antes de que se cierre (null sin zona). */
  private botZone(): BotZone | null {
    const now = this.mode.royaleZone();
    const state = this.mode.royale()?.zone;
    if (!now || !state) return null;
    const safe = state.next ?? state.circle;
    return { x: now.circle.x, z: now.circle.z, r: now.circle.r, safe: { x: safe.x, z: safe.z, r: safe.r }, key: `${state.phase}:${state.stage}` };
  }

  /** Rey de la Colina: la zona activa, para que los bots vayan a ella (null en los demás modos). */
  private botObjective(): BotObjective | null {
    const hill = this.mode.hill();
    const zone = hill ? this.options.map.hillZones?.[hill.zone] : undefined;
    if (!hill || !zone) return null;
    const V = VOXEL_SIZE_M;
    const { min, max } = zone.box;
    const center = hillCenter(zone);
    return { id: hill.zone, x: center.x, y: center.y, z: center.z, minX: min.x * V, maxX: max.x * V, minZ: min.z * V, maxZ: max.z * V, minY: min.y * V, maxY: max.y * V };
  }

  /**
   * Gasta los comandos en cola a ritmo parejo: STEPS_PER_TICK por tick, así los demás lo ven
   * moverse sin tirones aunque los mensajes lleguen a destiempo (lo que sobra queda de colchón
   * para el próximo mensaje atrasado). Solo si la cola sigue larga por un rato gasta uno extra,
   * de a uno cada INPUT_DRAIN_TICKS. El crédito (`budget`) no deja avanzar más rápido que el reloj
   * real (más un margen).
   */
  private simulate(player: ServerPlayer): void {
    player.budget = Math.min(player.budget + STEPS_PER_TICK * INPUT_RATE_TOLERANCE, INPUT_BURST_STEPS);
    player.backlogTicks = player.queue.length > INPUT_JITTER_STEPS ? player.backlogTicks + 1 : 0;
    let wanted = STEPS_PER_TICK;
    if (player.backlogTicks >= INPUT_DRAIN_TICKS) {
      wanted++;
      player.backlogTicks = 0;
    }
    const steps = Math.min(wanted, player.queue.length, Math.floor(player.budget));
    for (let i = 0; i < steps; i++) {
      let command = player.queue.shift()!;
      // Tope de velocidad del servidor: ralentizado y usando un botiquín (el cliente ya lo aplica).
      const cap = this.speedCap(player);
      if (command.speedMult > cap) command = { ...command, speedMult: cap };
      // Congelados (rondas): se mira alrededor y uno se agacha, pero no camina ni salta.
      if (this.mode.locked()) command = { ...command, forward: 0, strafe: 0, buttons: command.buttons & ~CommandButton.jump };
      const { body, events } = applyCommand(player.body, command, this.world);
      player.body = body;
      player.yaw = command.yaw;
      player.pitch = command.pitch;
      player.walking = (command.buttons & CommandButton.walk) !== 0;
      player.ack = command.seq;
      player.budget -= 1;
      player.steps++;
      player.trail.push({
        seq: command.seq,
        steps: player.steps,
        x: body.x,
        y: body.y,
        eyeY: body.y + eyeHeightM(body),
        z: body.z,
        speedMS: Math.hypot(body.vx, body.vz),
        onGround: body.onGround || body.onLadder,
        crouching: body.crouching,
      });
      if (player.trail.length > TRAIL_STEPS) player.trail.shift();
      // Daño por caída (al agua no hace daño).
      if (events.landed && !events.intoWater) {
        const damage = fallDamage(events.fallM);
        if (damage > 0) this.damage(player, damage, null, 'fall', false);
        if (!player.alive) return; // murió: su cola ya se vació
      }
      this.flushEvents(player);
      if (!player.alive) return;
      if (player.healEndStep !== null && player.steps >= player.healEndStep) this.finishMedkit(player);
    }
  }

  private speedCap(player: ServerPlayer): number {
    return statusSpeedMult(player.status) * (player.healEndStep !== null ? MEDKIT_MOVE_MULT : 1);
  }

  // ── Combate ───────────────────────────────────────────────────────

  /** Procesa los eventos cuyo comando ya se aplicó. */
  private flushEvents(player: ServerPlayer): void {
    while (player.alive && player.events.length > 0 && player.events[0]!.seq <= player.ack) this.applyEvent(player, player.events.shift()!);
  }

  /** Cómo estaba el jugador al aplicar el comando `seq` (el más cercano anterior si no está). */
  private stateAt(player: ServerPlayer, seq: number): StepState {
    for (let i = player.trail.length - 1; i >= 0; i--) {
      const state = player.trail[i]!;
      if (state.seq <= seq) return state;
    }
    const b = player.body;
    return {
      seq,
      steps: player.steps,
      x: b.x,
      y: b.y,
      eyeY: b.y + eyeHeightM(b),
      z: b.z,
      speedMS: Math.hypot(b.vx, b.vz),
      onGround: b.onGround || b.onLadder,
      crouching: b.crouching,
    };
  }

  private applyEvent(player: ServerPlayer, event: CombatMessage): void {
    const state = this.stateAt(player, event.seq);
    const t = state.steps / PHYSICS_HZ;
    // Congelados (rondas): solo recargar y cambiar de arma. Una recogida que no se hace corrige al cliente.
    if (this.mode.locked() && event.t !== 'reload' && event.t !== 'switchWeapon') {
      if (event.t === 'pickup') player.link?.send(this.loadoutMessage(player));
      return;
    }
    switch (event.t) {
      case 'fire':
        this.fire(player, event, state, t);
        break;
      case 'reload':
        player.arsenal.reload(t);
        break;
      case 'switchWeapon':
        player.arsenal.switchTo(event.slot, t);
        break;
      case 'pickup':
        this.pickup(player, event.id, state, t);
        break;
      case 'throw':
        this.throwGrenade(player, event, state, t);
        break;
      case 'medkit':
        this.startMedkit(player, event, state);
        break;
    }
  }

  /**
   * Recoger del piso con la posición del comando del evento: tomar un arma (sin principal),
   * cambiarla por la propia (que queda donde estaba la otra) o sumar una caja de munición. Si no
   * se puede (alguien la tomó antes, o está lejos), el cliente, que ya la había recogido en su
   * pantalla, recibe sus armas como las tiene el servidor.
   */
  private pickup(player: ServerPlayer, id: number, state: StepState, t: number): void {
    const item = this.loot.get(id);
    const arsenal = player.arsenal;
    const action = item && inPickupRange(state, item, PICKUP_SLACK_M) ? pickupAction(item.kind, this.gear(player)) : null;
    if (!item || !action) {
      player.link?.send(this.loadoutMessage(player));
      return;
    }
    const now = this.options.now() / 1000;
    this.loot.take(id, now);
    if (action === 'ammo') {
      arsenal.addReserve(ammoBoxRounds(arsenal.primary!.weapon));
    } else if (action === 'grenade') {
      if (isGrenadeId(item.kind)) player.grenades.push(item.kind);
    } else if (action === 'medkit') {
      player.medkits++;
    } else {
      const previous = arsenal.equip(item.gun!, t);
      if (previous) this.loot.drop(previous, item.x, item.y, item.z, now);
    }
    this.lootDirty = true;
  }

  /** Lo que lleva, para las reglas de recoger (shared/pickup.ts). */
  private gear(player: ServerPlayer): { hasPrimary: boolean; grenades: number; medkits: number } {
    return { hasPrimary: player.arsenal.primary !== null, grenades: player.grenades.length, medkits: player.medkits };
  }

  /**
   * Suelta lo que lleva donde está parado: el arma principal (con su munición) a sus pies y las
   * granadas y botiquines alrededor, a DROP_SCATTER_M. Al morir o al irse.
   */
  private dropGear(player: ServerPlayer): void {
    if (!player.alive || !player.link) return;
    const world = this.world;
    const b = player.body;
    const now = this.options.now() / 1000;
    const gun = player.arsenal.dropPrimary();
    if (gun) this.loot.drop(gun, b.x, floorBelow(world, b.x, b.y, b.z), b.z, now);
    const extras: LootKind[] = [...player.grenades, ...Array.from({ length: player.medkits }, () => 'medkit' as const)];
    player.grenades = [];
    player.medkits = 0;
    extras.forEach((kind, i) => {
      const angle = player.yaw + (i * 2 * Math.PI) / extras.length;
      const spot = this.scatterSpot(b, angle);
      this.loot.dropItem(kind, spot.x, floorBelow(world, spot.x, spot.y, spot.z), spot.z, now);
    });
    if (gun || extras.length > 0) this.lootDirty = true;
  }

  /** Un punto a DROP_SCATTER_M de los pies hacia `angle`, a la altura de las rodillas; si hay una pared, los pies. */
  private scatterSpot(b: PlayerBody, angle: number): Vec3 {
    const from = { x: b.x, y: b.y + 0.3, z: b.z };
    const dx = -Math.sin(angle);
    const dz = -Math.cos(angle);
    const ray = { ox: from.x, oy: from.y, oz: from.z, dx, dy: 0, dz };
    if (raycastVoxels(this.world, ray, DROP_SCATTER_M + 0.2, BLOCK_SOLID)) return from;
    return { x: from.x + dx * DROP_SCATTER_M, y: from.y, z: from.z + dz * DROP_SCATTER_M };
  }

  /** Lo que el sistema de drops necesita de la partida: quién mira desde dónde y qué llevan. */
  private lootContext(): LootContext {
    const eyes: LootPoint[] = [];
    for (const p of this.players.values()) {
      if (p.link && p.alive) eyes.push({ x: p.body.x, y: p.body.y + eyeHeightM(p.body), z: p.body.z });
    }
    return {
      eyes,
      lineOfSight: (from, to) => {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const dist = Math.hypot(dx, dy, dz);
        if (!(dist > 1e-6)) return true;
        const ray = { ox: from.x, oy: from.y, oz: from.z, dx: dx / dist, dy: dy / dist, dz: dz / dist };
        return raycastVoxels(this.world, ray, dist, BLOCK_OPAQUE) === null;
      },
      held: (kind) => {
        let count = 0;
        for (const p of this.players.values()) if (p.link && p.alive && p.arsenal.primary?.weapon === kind) count++;
        return count;
      },
    };
  }

  /**
   * Un disparo: el arsenal revisa cadencia y munición; la bala sale de los ojos (los que ve el
   * cliente, si están cerca de los del servidor) con la semilla del cliente, y pega contra donde
   * el tirador veía a los demás (compensación de lag, como mucho LAG_COMP_MAX_MS atrás).
   */
  private fire(player: ServerPlayer, event: FireMessage, state: StepState, t: number): void {
    const rejection = player.arsenal.fire(t, event.weapon, event.seed);
    if (rejection) {
      const count = (player.rejected[rejection] ?? 0) + 1;
      player.rejected[rejection] = count;
      // En el log: el primero de cada tipo y luego de vez en cuando (un tramposo no lo llena).
      if (count === 1 || count % REJECTION_LOG_EVERY === 0) {
        this.log(`[sala ${this.code}] disparo rechazado de ${player.name} (#${player.id}): ${rejection} ×${count}`);
      }
      return;
    }
    player.protectedUntil = 0; // disparar cancela la protección
    player.healEndStep = null; // y el botiquín
    const def = WEAPONS[event.weapon];
    const origin = this.shotOrigin(state, event.origin);
    // La dispersión nunca menor que la del arma apuntando y sin bloom en ese estado de movimiento
    // (aturdido: con el extra del balanceo de la mira).
    const extraDeg = findStatus(player.status, 'stunned') ? STUN_SPREAD_DEG : 0;
    const minSpread = spreadDeg(def, { speedMS: state.speedMS, onGround: state.onGround, crouching: state.crouching, aim: 1, bloomDeg: 0, extraDeg });
    const viewTick = Math.min(Math.max(event.tick, this.tick - LAG_COMP_MAX_TICKS), this.history.latestTick);
    const targets: HitTarget[] = [];
    for (const other of this.players.values()) {
      // Sin fuego amigo: las balas atraviesan a los compañeros.
      if (!other.link || !other.alive || !this.mode.areEnemies(player, other)) continue;
      const pose = this.history.sample(other.id, viewTick);
      if (pose?.alive) targets.push({ id: other.id, ...soldierHitboxes(pose.x, pose.y, pose.z, pose.yaw, pose.crouching) });
    }
    const [dx, dy, dz] = aimDirection(event.yaw, event.pitch);
    const ray = { ox: origin[0], oy: origin[1], oz: origin[2], dx, dy, dz };
    const bullets = fireShot(this.world, { ray, weapon: def, spreadDeg: Math.max(event.spread, minSpread), seed: event.seed }, targets);
    this.broadcastShot(player, event.weapon, origin, bullets);

    // Los perdigones que pegan en el mismo jugador se suman; cuenta como headshot si alguno fue a la cabeza.
    const perTarget = new Map<number, { damage: number; head: boolean }>();
    for (const bullet of bullets) {
      if (!bullet.target) continue;
      const sum = perTarget.get(bullet.target.id) ?? { damage: 0, head: false };
      sum.damage += bullet.target.damage;
      sum.head ||= bullet.target.part === 'head';
      perTarget.set(bullet.target.id, sum);
    }
    for (const [id, hit] of perTarget) {
      const victim = this.players.get(id);
      if (!victim) continue;
      const result = this.damage(victim, hit.damage, player, event.weapon, hit.head);
      if (result) player.link?.send({ t: 'hit', target: id, damage: result.dealt, head: hit.head, killed: result.killed });
    }
  }

  // ── Granadas, botiquines y estados ────────────────────────────────

  /**
   * Lanzar una granada que lleva (no más seguido que GRENADE_THROW_COOLDOWN_S): sale de los ojos
   * del comando (los que dice el cliente, si están cerca) hacia donde apuntaba. Si no la tiene, se
   * ignora: el inventario del snapshot corrige al cliente.
   */
  private throwGrenade(player: ServerPlayer, event: ThrowMessage, state: StepState, t: number): void {
    const index = player.grenades.indexOf(event.kind);
    if (index < 0 || t - player.lastThrowS < GRENADE_THROW_COOLDOWN_S - 1e-6) return;
    player.grenades.splice(index, 1);
    player.lastThrowS = t;
    player.protectedUntil = 0;
    player.healEndStep = null;
    const origin = this.shotOrigin(state, event.origin);
    this.grenades.throw(this.grenadeEffects, player.id, event.kind, origin, event.yaw, event.pitch, event.soft);
  }

  /** Empieza a usar un botiquín (si tiene, y si le sirve: herido o con algún estado que se cura). */
  private startMedkit(player: ServerPlayer, event: MedkitMessage, state: StepState): void {
    if (player.medkits <= 0 || player.healEndStep !== null) return;
    if (player.hp >= PLAYER_HP && !player.status.some((s) => STATUSES[s.id].curable)) return;
    player.healEndStep = Math.max(state.steps, player.steps - (player.ack - event.seq)) + Math.round(MEDKIT_USE_S * PHYSICS_HZ);
  }

  /** Terminó de usar el botiquín: +MEDKIT_HEAL de vida y sin estados alterados. */
  private finishMedkit(player: ServerPlayer): void {
    player.healEndStep = null;
    if (player.medkits <= 0) return;
    player.medkits--;
    player.hp = Math.min(PLAYER_HP, player.hp + MEDKIT_HEAL);
    cureStatuses(player.status);
  }

  /**
   * Un jugador al que la granada de `sourceId` le puede poner `status`: vivo, conectado, sin
   * protección y, por equipos, enemigo (la cegadora ciega también a los compañeros).
   */
  private affectable(playerId: number, sourceId: number, status: StatusId): ServerPlayer | null {
    const player = this.players.get(playerId);
    if (!player?.link || !player.alive || this.phase !== 'playing' || this.mode.locked() || this.options.now() < player.protectedUntil) return null;
    if (!this.mode.canApplyStatus(this.players.get(sourceId) ?? null, player, status)) return null;
    return player;
  }

  private grenadeTargets(): GrenadeTarget[] {
    const targets: GrenadeTarget[] = [];
    for (const p of this.players.values()) {
      if (!p.link || !p.alive) continue;
      const b = p.body;
      targets.push({ id: p.id, x: b.x, y: b.y, z: b.z, crouching: b.crouching, yaw: p.yaw, pitch: p.pitch, nightVision: p.nightVision });
    }
    return targets;
  }

  /** Corre los estados de cada uno un tick y aplica su daño (la baja es de quien lanzó la granada). */
  /**
   * Último en pie: cada ZONE_DAMAGE_INTERVAL_S, los vivos fuera de la zona pierden lo que diga la
   * fase (daño por segundo × intervalo). Cuenta como daño en el tiempo (no corta el botiquín) y
   * sin atacante: morir así no le da la baja a nadie.
   */
  private stepZone(): void {
    const zone = this.mode.royaleZone();
    if (!zone) {
      this.zoneClock = 0;
      return;
    }
    this.zoneClock += TICK_MS / 1000;
    if (this.zoneClock + 1e-9 < ZONE_DAMAGE_INTERVAL_S) return;
    this.zoneClock -= ZONE_DAMAGE_INTERVAL_S;
    const amount = zone.dps * ZONE_DAMAGE_INTERVAL_S;
    for (const p of this.players.values()) {
      if (!p.link || !p.alive || !outsideZone(zone.circle, p.body.x, p.body.z)) continue;
      this.damage(p, amount, null, 'zone', false, { overTime: true });
    }
  }

  private stepStatuses(): void {
    const dt = TICK_MS / 1000;
    for (const p of this.players.values()) {
      if (!p.link || !p.alive || p.status.length === 0) continue;
      for (const hurt of stepStatuses(p.status, dt, { inWater: p.body.inWater })) {
        const attacker = this.players.get(hurt.sourceId) ?? null;
        this.damage(p, hurt.amount, attacker, hurt.status === 'poisoned' ? 'poison' : 'incendiary', false, { overTime: true, from: p.body });
        if (!p.alive) break;
      }
    }
  }

  /**
   * Origen del disparo: los ojos que vio el cliente (cámara suavizada), si no se alejan más de
   * FIRE_ORIGIN_TOLERANCE_M de los del servidor (si no, se acercan hasta ese límite) y no hay una
   * pared en medio (si la hay, salen de los ojos del servidor).
   */
  private shotOrigin(state: StepState, claimed: readonly [number, number, number]): [number, number, number] {
    const eye: [number, number, number] = [state.x, state.eyeY, state.z];
    const dx = claimed[0] - eye[0];
    const dy = claimed[1] - eye[1];
    const dz = claimed[2] - eye[2];
    const dist = Math.hypot(dx, dy, dz);
    if (!(dist > 1e-6)) return eye;
    const reach = Math.min(dist, FIRE_ORIGIN_TOLERANCE_M);
    const ray = { ox: eye[0], oy: eye[1], oz: eye[2], dx: dx / dist, dy: dy / dist, dz: dz / dist };
    if (raycastVoxels(this.world, ray, reach, BLOCK_STOPS_BULLETS)) return eye;
    return [eye[0] + ray.dx * reach, eye[1] + ray.dy * reach, eye[2] + ray.dz * reach];
  }

  /**
   * Le hace daño a `victim` (no si está muerto o protegido). Devuelve cuánto le quitó y si lo
   * mató. `attacker` null = nadie (caída).
   */
  private damage(
    victim: ServerPlayer,
    amount: number,
    attacker: ServerPlayer | null,
    cause: DamageCause,
    head: boolean,
    options: DamageOptions = {},
  ): { dealt: number; killed: boolean } | null {
    if (!victim.alive || this.phase !== 'playing' || this.mode.locked() || this.options.now() < victim.protectedUntil) return null;
    if (!this.mode.canDamage(attacker, victim, cause)) return null;
    const dealt = Math.min(Math.round(amount), victim.hp);
    if (dealt <= 0) return null;
    victim.hp -= dealt;
    // Un golpe interrumpe el botiquín (no se gasta); el veneno o el fuego no, si no nunca se curaría.
    if (!options.overTime) victim.healEndStep = null;
    if (attacker && attacker !== victim) {
      attacker.stats.damage += dealt;
      victim.ledger.set(attacker.id, (victim.ledger.get(attacker.id) ?? 0) + dealt);
      this.scoreDirty = true;
    }
    const from = options.from ?? (attacker ?? victim).body;
    victim.link?.send({ t: 'hurt', attacker: attacker?.id ?? 0, x: from.x, z: from.z, damage: dealt, hp: victim.hp, cause });
    const killed = victim.hp <= 0;
    if (killed) this.kill(victim, attacker, cause, head);
    return { dealt, killed };
  }

  private kill(victim: ServerPlayer, killer: ServerPlayer | null, cause: DamageCause, headshot: boolean): void {
    // Suelta lo que llevaba donde cayó: el arma (con la munición que le quedaba), granadas y botiquines.
    this.dropGear(victim);
    victim.alive = false;
    victim.status = [];
    victim.healEndStep = null;
    victim.hp = 0;
    victim.respawnAt = this.options.now() + this.mode.info.respawnS * 1000;
    victim.protectedUntil = 0;
    // Lo que tenía en cola ya no se aplica; los comandos que sigan llegando se confirman sin aplicarse.
    victim.queue = [];
    victim.events = [];
    victim.ack = victim.lastReceivedSeq;
    const by = killer && killer !== victim ? killer : null;
    recordKill({
      victim: victim.stats,
      killer: by?.stats ?? null,
      killerId: by?.id ?? null,
      headshot,
      ledger: victim.ledger,
      statsOf: (id) => this.players.get(id)?.stats,
    });
    victim.ledger.clear();
    // El modo cuenta la baja a su manera (bajas del equipo, un suicidio resta).
    this.mode.onPlayerDeath(victim, by);
    if (this.mode.info.teams) this.matchDirty = true;
    this.scoreDirty = true;
    this.log(`[sala ${this.code}] ${by ? `${by.name} eliminó a ${victim.name} (${cause}${headshot ? ', cabeza' : ''})` : `${victim.name} murió (${cause})`}`);
    for (const p of this.players.values()) p.link?.send({ t: 'kill', killer: by?.id ?? 0, victim: victim.id, cause, headshot: by !== null && headshot });
  }

  /**
   * Reaparece lejos de los enemigos (al empezar una partida o una ronda por equipos, en su base),
   * con vida llena, solo la pistola y protección. Con `keep` (sobrevivió a la ronda) conserva sus
   * armas, granadas y botiquines.
   */
  private respawn(player: ServerPlayer, matchStart = false, keep = false): void {
    const spawn = this.pickSpawn(player, player.team, matchStart);
    player.body = this.spawnAt(spawn);
    player.yaw = spawn.yaw;
    player.pitch = 0;
    player.hp = PLAYER_HP;
    player.alive = true;
    player.protectedUntil = this.options.now() + SPAWN_PROTECTION_S * 1000;
    if (!keep) {
      player.arsenal = new Arsenal();
      player.grenades = [];
      player.medkits = 0;
    }
    player.status = [];
    player.healEndStep = null;
    player.queue = [];
    player.events = [];
    player.trail = [];
    player.ledger.clear();
    player.respawnAt = 0;
    player.link?.send({ t: 'respawn', yaw: spawn.yaw, keep });
  }

  /** Guarda dónde quedó cada jugador en este tick (compensación de lag). */
  private recordHistory(): void {
    const poses = new Map<number, Pose>();
    for (const p of this.players.values()) {
      if (!p.link) continue;
      poses.set(p.id, { x: p.body.x, y: p.body.y, z: p.body.z, yaw: p.yaw, crouching: p.body.crouching, alive: p.alive });
    }
    this.history.record(this.tick, poses);
  }

  /** A los cercanos (no al tirador): trazadoras e impactos de un disparo. */
  private broadcastShot(shooter: ServerPlayer, weapon: WeaponId, origin: [number, number, number], bullets: BulletResult[]): void {
    const ends: ShotEnd[] = bullets.map((b) => ({
      x: origin[0] + b.dx * b.distanceM,
      y: origin[1] + b.dy * b.distanceM,
      z: origin[2] + b.dz * b.distanceM,
      impact: b.target ? 'body' : b.wall ? 'wall' : 'none',
      face: b.wall ? faceIndex(b.wall.nx, b.wall.ny, b.wall.nz) : 0,
    }));
    const message: ServerMessage = { t: 'shot', shooter: shooter.id, weapon, from: origin, ends };
    for (const other of this.players.values()) {
      if (other === shooter || !other.link) continue;
      const far = Math.hypot(other.body.x - shooter.body.x, other.body.z - shooter.body.z) > INTEREST_RADIUS_M;
      if (far && !this.isSpectator(other)) continue;
      other.link.send(message);
    }
  }

  private broadcastDrops(): void {
    this.lootDirty = false;
    const message = this.dropsMessage();
    for (const p of this.players.values()) p.link?.send(message);
  }

  private dropsMessage(): DropsMessage {
    return { t: 'drops', items: this.loot.floorItems(this.options.now() / 1000) };
  }

  private loadoutMessage(player: ServerPlayer): LoadoutMessage {
    const { primary, active } = player.arsenal;
    return { t: 'loadout', primary: primary ? { ...primary } : null, active };
  }

  private broadcastScore(): void {
    this.scoreDirty = false;
    this.lastScoreTick = this.tick;
    const message: ScoreMessage = {
      t: 'score',
      players: [...this.players.values()].filter((p) => p.link).map((p) => ({ id: p.id, ...p.stats, hillS: wholeSeconds(p.stats.hillS), pingMs: p.pingMs })),
    };
    for (const p of this.players.values()) if (!p.bot) p.link?.send(message);
  }

  private snapshotFor(player: ServerPlayer, now: number): ServerMessage {
    const players: RemotePlayerState[] = [];
    // Eliminado en Último en pie: recibe a todos los vivos (sigue a cualquiera, esté donde esté).
    const spectator = this.isSpectator(player);
    for (const other of this.players.values()) {
      if (other === player || !other.link) continue;
      // Revelado por un sensor: se le envía a quien tiene derecho a verlo aunque esté lejos.
      const revealed = this.isRevealedTo(other, player);
      const far = Math.hypot(other.body.x - player.body.x, other.body.z - player.body.z) > INTEREST_RADIUS_M;
      if (far && !revealed && !(spectator && other.alive)) continue;
      players.push(remoteState(other, now, revealed));
    }
    const me: SelfState = {
      hp: player.hp,
      dead: !player.alive,
      // Por rondas, el muerto no reaparece hasta la siguiente: 0.
      respawnS: player.alive || !this.mode.canRespawn(player) ? 0 : Math.max(0, (player.respawnAt - now) / 1000),
      protectedS: player.alive ? Math.max(0, (player.protectedUntil - now) / 1000) : 0,
      grenades: [...player.grenades],
      medkits: player.medkits,
      healingS: player.healEndStep === null ? 0 : Math.max(0, (player.healEndStep - player.steps) / PHYSICS_HZ),
      status: player.status.map((s) => ({ id: s.id, remainingS: s.remainingS, strength: s.strength })),
    };
    return { t: 'snapshot', tick: this.tick, ack: player.ack, you: player.body, me, players };
  }

  /** Último en pie: eliminado de la partida en juego (mira a los demás hasta la próxima). */
  private isSpectator(player: ServerPlayer): boolean {
    return this.royale && !player.alive && !this.mode.canRespawn(player);
  }

  /**
   * ¿`viewer` ve a `target` a través de las paredes? Revelado por un sensor: lo ve quien lo lanzó
   * (y, por equipos, sus compañeros); si se reveló a sí mismo (estaba en el radio de su propio
   * sensor), lo ven los demás.
   */
  private isRevealedTo(target: ServerPlayer, viewer: ServerPlayer): boolean {
    if (!target.alive) return false;
    const effect = findStatus(target.status, 'revealed');
    if (!effect) return false;
    if (effect.sourceId === target.id) return viewer !== target;
    if (viewer.id === effect.sourceId) return true;
    const source = this.players.get(effect.sourceId);
    return this.mode.info.teams && source !== undefined && viewer.team !== null && viewer.team === source.team;
  }

  // ── Mensajes ──────────────────────────────────────────────────────

  private welcome(player: ServerPlayer, colorAdjusted: boolean, resumed: boolean): WelcomeMessage {
    return {
      t: 'welcome',
      playerId: player.id,
      roomCode: this.code,
      mapId: this.options.map.id,
      token: player.token,
      name: player.name,
      color: player.color,
      colorAdjusted,
      resumed,
      yaw: player.yaw,
      tick: this.tick,
      mode: this.mode.info.id,
    };
  }

  private broadcastLobby(): void {
    // Cambió quién está: el marcador también (filas nuevas o que se van).
    this.scoreDirty = true;
    const message: LobbyMessage = {
      t: 'lobby',
      hostId: this.hostId,
      players: [...this.players.values()].filter((p) => p.link).map((p) => ({ id: p.id, name: p.name, color: p.color, team: p.team, bot: p.bot !== null })),
    };
    for (const p of this.players.values()) if (!p.bot) p.link?.send(message);
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  /** Estado para pruebas. */
  debugPlayer(playerId: number): {
    body: PlayerBody;
    ack: number;
    queued: number;
    color: string;
    name: string;
    hp: number;
    alive: boolean;
    protected: boolean;
    stats: PlayerStats;
    mag: number;
    reloading: boolean;
    weapon: WeaponId;
    active: WeaponSlot;
    primary: { weapon: WeaponId; mag: number; reserve: number } | null;
    rejected: Partial<Record<FireRejection, number>>;
    grenades: GrenadeId[];
    medkits: number;
    status: StatusEffect[];
    healing: boolean;
  } | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    return {
      body: p.body,
      ack: p.ack,
      queued: p.queue.length,
      color: p.color,
      name: p.name,
      hp: p.hp,
      alive: p.alive,
      protected: this.options.now() < p.protectedUntil,
      stats: { ...p.stats },
      mag: p.arsenal.gun.mag,
      reloading: p.arsenal.reloading,
      weapon: p.arsenal.gun.weapon,
      active: p.arsenal.active,
      primary: p.arsenal.primary ? { ...p.arsenal.primary } : null,
      rejected: { ...p.rejected },
      grenades: [...p.grenades],
      medkits: p.medkits,
      status: p.status.map((s) => ({ ...s })),
      healing: p.healEndStep !== null,
    };
  }

  /** Estado de la partida (pruebas). */
  debugMatch(): {
    phase: 'playing' | 'ended';
    result: MatchResult | null;
    elapsedS: number;
    teamScores: [number, number] | null;
    hill: HillState | null;
    round: RoundState | null;
    teams: Map<number, TeamId | null>;
    bots: number;
  } {
    const teams = new Map<number, TeamId | null>();
    for (const p of this.players.values()) teams.set(p.id, p.team);
    return {
      phase: this.phase,
      result: this.result,
      elapsedS: this.mode.elapsedS,
      teamScores: this.mode.teamScores(),
      hill: this.mode.hill(),
      round: this.mode.round(),
      teams,
      bots: [...this.players.values()].filter((p) => p.bot).length,
    };
  }

  /** Granadas en vuelo y zonas activas (pruebas). */
  debugGrenades(): { live: number; zones: number } {
    return { live: this.grenades.liveCount, zones: this.grenades.zoneCount };
  }

  /** Le pone un estado a mano (pruebas). */
  debugApplyStatus(playerId: number, id: StatusEffect['id'], durationS: number, sourceId: number, strength = 1): void {
    const p = this.players.get(playerId);
    if (p) applyStatus(p.status, id, durationS, sourceId, strength);
  }

  /** Lo que hay en el piso (pruebas). */
  debugLoot(): { seed: number; pending: number; items: LootItem[] } {
    return { seed: this.loot.seed, pending: this.loot.pendingCount, items: [...this.loot.list()].map((i) => ({ ...i, gun: i.gun && { ...i.gun } })) };
  }

  /** Pone algo en el piso a mano, apoyado bajo (x, y, z) en m (pruebas). Devuelve su id. */
  debugPlaceDrop(kind: LootKind, x: number, y: number, z: number): number {
    const item = this.loot.place(kind, x, floorBelow(this.world, x, y, z), z);
    this.lootDirty = true;
    return item.id;
  }

  get host(): number {
    return this.hostId;
  }
}


function remoteState(p: ServerPlayer, now: number, revealed: boolean): RemotePlayerState {
  const b = p.body;
  let flags = 0;
  if (b.crouching) flags |= PlayerFlag.crouching;
  if (b.onGround) flags |= PlayerFlag.onGround;
  if (b.swimming) flags |= PlayerFlag.swimming;
  if (b.onLadder) flags |= PlayerFlag.onLadder;
  if (b.inWater) flags |= PlayerFlag.inWater;
  if (p.nightVision) flags |= PlayerFlag.nightVision;
  if (p.walking) flags |= PlayerFlag.walking;
  if (!p.alive) flags |= PlayerFlag.dead;
  else if (now < p.protectedUntil) flags |= PlayerFlag.protected;
  if (findStatus(p.status, 'burning')) flags |= PlayerFlag.burning;
  if (findStatus(p.status, 'slowed')) flags |= PlayerFlag.slowed;
  if (p.healEndStep !== null) flags |= PlayerFlag.healing;
  if (revealed) flags |= PlayerFlag.revealed;
  return { id: p.id, x: b.x, y: b.y, z: b.z, yaw: p.yaw, pitch: p.pitch, flags };
}
