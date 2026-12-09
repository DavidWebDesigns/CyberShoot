import { BLOCK_OPAQUE, BLOCK_STOPS_BULLETS } from '@cybershoot/shared/blocks';
import { aimDirection, fallDamage, type DamageCause } from '@cybershoot/shared/combat';
import {
  DROPS_ACTIVE,
  FIRE_ORIGIN_TOLERANCE_M,
  INPUT_BURST_STEPS,
  INPUT_DRAIN_TICKS,
  INPUT_JITTER_STEPS,
  INPUT_QUEUE_MAX_STEPS,
  INPUT_RATE_TOLERANCE,
  INTEREST_RADIUS_M,
  LAG_COMP_HISTORY_S,
  LAG_COMP_MAX_MS,
  PHYSICS_HZ,
  PICKUP_SLACK_M,
  PLAYER_HP,
  RECONNECT_WINDOW_S,
  RESPAWN_S,
  ROOM_EMPTY_TTL_S,
  ROOM_MAX_PLAYERS,
  SCORE_SEND_INTERVAL_S,
  SPAWN_PROTECTION_S,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
} from '@cybershoot/shared/constants';
import { fireShot, soldierHitboxes, type BulletResult, type HitTarget } from '@cybershoot/shared/hitscan';
import { normalizePlayerColor, sanitizeName, separatePlayerColor } from '@cybershoot/shared/identity';
import type { MapDef, SpawnPoint } from '@cybershoot/shared/maps/mapDef';
import { eyeHeightM, spawnBody, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import { ammoBoxRounds, floorBelow, inPickupRange, pickupAction } from '@cybershoot/shared/pickup';
import { applyCommand, CommandButton, type InputCommand } from '@cybershoot/shared/playerCommand';
import {
  faceIndex,
  PlayerFlag,
  type CombatMessage,
  type DropsMessage,
  type ErrorCode,
  type FireMessage,
  type LoadoutMessage,
  type LobbyMessage,
  type RemotePlayerState,
  type ScoreMessage,
  type ServerMessage,
  type ShotEnd,
  type WelcomeMessage,
} from '@cybershoot/shared/protocol';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { spreadDeg, WEAPONS, type LootKind, type WeaponId, type WeaponSlot } from '@cybershoot/shared/weapons';
import { Arsenal, type FireRejection } from './arsenal';
import { PoseHistory, type Pose } from './lagCompensation';
import { Loot, type LootContext, type LootItem, type LootPoint } from './loot';
import { createStats, recordKill, type PlayerStats } from './stats';

// Una sala: sus jugadores y su propio bucle de TICK_RATE ticks por segundo (docs/red-y-salas.md).
// El servidor manda: cada tick aplica los comandos de movimiento que mandó cada jugador (con la
// misma física que el cliente), valida sus disparos (cadencia, munición, compensación de lag),
// aplica el daño, las muertes y las reapariciones, y le envía a cada uno un snapshot con su
// cuerpo, su vida y los jugadores cercanos. Lo que hay en el piso (drops, server/loot.ts) también
// lo decide aquí: quién recoge qué, la munición y lo que se suelta al morir. Sin modos todavía
// (fase 8): es una sala de práctica libre, todos contra todos y con reaparición.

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
  /** Herramientas de prueba permitidas (salas de práctica): teletransporte. */
  practiceTools: boolean;
  /** Semilla de los drops de la partida (para repetir una partida al depurar); sin ella, al azar. */
  lootSeed?: number;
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
}

export class Room {
  readonly code: string;
  tick = 0;
  private readonly players = new Map<number, ServerPlayer>();
  private nextPlayerId = 1;
  private joins = 0;
  private hostId = 0;
  private emptySince: number;
  private nextTickAt: number | null = null;
  private readonly history = new PoseHistory(HISTORY_TICKS);
  private scoreDirty = false;
  private lastScoreTick = -Infinity;
  /** Lo que hay en el piso: armas y cajas de munición. */
  private readonly loot: Loot;
  /** Cambió lo que hay en el piso: se avisa a todos al final del tick. */
  private lootDirty = false;

  constructor(private readonly options: RoomOptions) {
    this.code = options.code;
    this.emptySince = options.now();
    // Drops: los puntos del mapa apoyados en el piso (en m). La sala es la partida: empieza ya.
    const V = VOXEL_SIZE_M;
    const center = (p: { x: number; y: number; z: number }): LootPoint => {
      const x = (p.x + 0.5) * V;
      const z = (p.z + 0.5) * V;
      return { x, y: floorBelow(options.world, x, (p.y + 0.5) * V, z), z };
    };
    const seed = options.lootSeed ?? Math.floor(Math.random() * 2 ** 32);
    this.loot = new Loot({
      seed,
      points: options.map.weaponSpawnPoints.map(center),
      spawns: options.map.spawns.map((s) => center(s.pos)),
      active: DROPS_ACTIVE,
    });
    this.loot.start(this.lootContext());
    this.log(`[sala ${options.code}] drops con semilla ${seed}`);
  }

  get mapId(): string {
    return this.options.map.id;
  }

  /** Jugadores conectados ahora. */
  get connectedCount(): number {
    let count = 0;
    for (const p of this.players.values()) if (p.link) count++;
    return count;
  }

  /** La sala lleva vacía más de ROOM_EMPTY_TTL_S: hay que borrarla. */
  isExpired(now: number): boolean {
    return this.players.size === 0 && now - this.emptySince >= ROOM_EMPTY_TTL_S * 1000;
  }

  // ── Entrar y salir ────────────────────────────────────────────────

  join(link: PlayerLink, request: JoinRequest): JoinResult {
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
      this.log(`[sala ${this.code}] ${previous.name} volvió (#${previous.id})`);
      const welcome = this.welcome(previous, false, true);
      link.send(welcome);
      link.send(this.dropsMessage());
      this.broadcastLobby();
      return { ok: true, playerId: previous.id, welcome };
    }

    const name = sanitizeName(request.name);
    if (!name) return { ok: false, code: 'badName', message: 'Escribe un nombre para entrar.' };
    const normalized = normalizePlayerColor(request.color);
    if (!normalized) return { ok: false, code: 'badColor', message: 'El color no es válido.' };
    if (this.players.size >= ROOM_MAX_PLAYERS) return { ok: false, code: 'roomFull', message: 'La sala está llena.' };

    const taken = [...this.players.values()].map((p) => p.color);
    const { color, adjusted } = separatePlayerColor(normalized, taken);
    const spawn = this.pickSpawn(null);
    const now = this.options.now();
    const player: ServerPlayer = {
      id: this.nextPlayerId++,
      name,
      color,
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
      hp: PLAYER_HP,
      alive: true,
      respawnAt: 0,
      protectedUntil: now + SPAWN_PROTECTION_S * 1000,
      arsenal: new Arsenal(),
      ledger: new Map(),
      stats: createStats(),
      pingMs: 0,
      rejected: {},
    };
    this.players.set(player.id, player);
    this.joins++;
    if (!this.players.has(this.hostId)) this.hostId = player.id;
    this.log(`[sala ${this.code}] entró ${name} (#${player.id}, ${this.players.size} en la sala)`);
    const welcome = this.welcome(player, adjusted, false);
    link.send(welcome);
    link.send(this.dropsMessage());
    this.broadcastLobby();
    return { ok: true, playerId: player.id, welcome };
  }

  /** Salió a propósito (volvió al menú): se va enseguida. */
  leave(playerId: number): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.dropPrimary(player);
    this.remove(player);
  }

  /** Se cortó su conexión: conserva su lugar RECONNECT_WINDOW_S por si vuelve. */
  disconnect(playerId: number, link: PlayerLink): void {
    const player = this.players.get(playerId);
    if (!player || player.link !== link) return;
    // Al volver empieza con la pistola: lo que llevaba queda en el piso, donde estaba.
    this.dropPrimary(player);
    player.link = null;
    player.disconnectedAt = this.options.now();
    this.resetInput(player);
    this.log(`[sala ${this.code}] se desconectó ${player.name} (#${player.id})`);
    this.broadcastLobby();
  }

  private remove(player: ServerPlayer): void {
    this.players.delete(player.id);
    this.log(`[sala ${this.code}] salió ${player.name} (#${player.id}, quedan ${this.players.size})`);
    if (this.players.size === 0) this.emptySince = this.options.now();
    // El anfitrión pasa al siguiente jugador (el que lleva más tiempo en la sala).
    if (player.id === this.hostId) this.hostId = this.players.keys().next().value ?? 0;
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
   * El punto de aparición más lejos de los demás jugadores vivos (el siguiente de la lista si no
   * hay nadie). `self` = quien reaparece (no cuenta).
   */
  private pickSpawn(self: ServerPlayer | null): SpawnPoint {
    const spawns = this.options.map.spawns;
    const others = [...this.players.values()].filter((p) => p !== self && p.alive && p.link);
    if (others.length === 0) return spawns[this.joins % spawns.length]!;
    const V = VOXEL_SIZE_M;
    let best = spawns[0]!;
    let bestDist = -1;
    for (const spawn of spawns) {
      let nearest = Infinity;
      for (const p of others) nearest = Math.min(nearest, Math.hypot(p.body.x - spawn.pos.x * V, p.body.z - spawn.pos.z * V));
      if (nearest > bestDist) {
        bestDist = nearest;
        best = spawn;
      }
    }
    return best;
  }

  private spawnAt(spawn: SpawnPoint): PlayerBody {
    const V = VOXEL_SIZE_M;
    return spawnBody(this.options.world, (spawn.pos.x + 0.5) * V, spawn.pos.y * V, (spawn.pos.z + 0.5) * V);
  }

  // ── Entradas ──────────────────────────────────────────────────────

  receiveInput(playerId: number, commands: readonly InputCommand[]): void {
    const player = this.players.get(playerId);
    if (!player?.link) return;
    for (const command of commands) {
      if (command.seq <= player.lastReceivedSeq) continue;
      player.lastReceivedSeq = command.seq;
      // Muerto: los comandos se confirman (el cliente deja de esperarlos) pero no se aplican.
      if (!player.alive) {
        player.ack = command.seq;
        continue;
      }
      const accepted = { ...command };
      if (accepted.teleport && !this.options.practiceTools) delete accepted.teleport;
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
    if (!player?.link || !player.alive) return;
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
   * Un tick: reaparecen los que esperaban, se aplican las entradas (con sus disparos), se guarda
   * dónde quedó cada uno (compensación de lag), y se envía el marcador si cambió y un snapshot a
   * cada jugador conectado.
   */
  step(): void {
    this.tick++;
    const now = this.options.now();
    this.dropExpiredPlayers(now);
    for (const player of this.players.values()) if (!player.alive && now >= player.respawnAt) this.respawn(player);
    for (const player of this.players.values()) if (player.link && player.alive) this.simulate(player);
    this.recordHistory();
    if (this.loot.update(now / 1000, this.lootContext())) this.lootDirty = true;
    if (this.lootDirty) this.broadcastDrops();
    if (this.scoreDirty && this.tick - this.lastScoreTick >= SCORE_INTERVAL_TICKS) this.broadcastScore();
    for (const player of this.players.values()) if (player.link) player.link.send(this.snapshotFor(player, now));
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
      const command = player.queue.shift()!;
      const { body, events } = applyCommand(player.body, command, this.options.world);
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
    }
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
    const action = item && inPickupRange(state, item, PICKUP_SLACK_M) ? pickupAction(item.kind, arsenal.primary !== null) : null;
    if (!item || !action) {
      player.link?.send(this.loadoutMessage(player));
      return;
    }
    const now = this.options.now() / 1000;
    this.loot.take(id, now);
    if (action === 'ammo') {
      arsenal.addReserve(ammoBoxRounds(arsenal.primary!.weapon));
    } else {
      const previous = arsenal.equip(item.gun!, t);
      if (previous) this.loot.drop(previous, item.x, item.y, item.z, now);
    }
    this.lootDirty = true;
  }

  /** Suelta su arma principal (con la munición que tenga) donde está parado: al morir o al irse. */
  private dropPrimary(player: ServerPlayer): void {
    if (!player.alive || !player.link) return;
    const gun = player.arsenal.dropPrimary();
    if (!gun) return;
    const b = player.body;
    this.loot.drop(gun, b.x, floorBelow(this.options.world, b.x, b.y, b.z), b.z, this.options.now() / 1000);
    this.lootDirty = true;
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
        return raycastVoxels(this.options.world, ray, dist, BLOCK_OPAQUE) === null;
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
    const def = WEAPONS[event.weapon];
    const origin = this.shotOrigin(state, event.origin);
    // La dispersión nunca menor que la del arma apuntando y sin bloom en ese estado de movimiento.
    const minSpread = spreadDeg(def, { speedMS: state.speedMS, onGround: state.onGround, crouching: state.crouching, aim: 1, bloomDeg: 0 });
    const viewTick = Math.min(Math.max(event.tick, this.tick - LAG_COMP_MAX_TICKS), this.history.latestTick);
    const targets: HitTarget[] = [];
    for (const other of this.players.values()) {
      if (other === player || !other.link || !other.alive) continue;
      const pose = this.history.sample(other.id, viewTick);
      if (pose?.alive) targets.push({ id: other.id, ...soldierHitboxes(pose.x, pose.y, pose.z, pose.yaw, pose.crouching) });
    }
    const [dx, dy, dz] = aimDirection(event.yaw, event.pitch);
    const ray = { ox: origin[0], oy: origin[1], oz: origin[2], dx, dy, dz };
    const bullets = fireShot(this.options.world, { ray, weapon: def, spreadDeg: Math.max(event.spread, minSpread), seed: event.seed }, targets);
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
    if (raycastVoxels(this.options.world, ray, reach, BLOCK_STOPS_BULLETS)) return eye;
    return [eye[0] + ray.dx * reach, eye[1] + ray.dy * reach, eye[2] + ray.dz * reach];
  }

  /**
   * Le hace daño a `victim` (no si está muerto o protegido). Devuelve cuánto le quitó y si lo
   * mató. `attacker` null = nadie (caída).
   */
  private damage(victim: ServerPlayer, amount: number, attacker: ServerPlayer | null, cause: DamageCause, head: boolean): { dealt: number; killed: boolean } | null {
    if (!victim.alive || this.options.now() < victim.protectedUntil) return null;
    const dealt = Math.min(Math.round(amount), victim.hp);
    if (dealt <= 0) return null;
    victim.hp -= dealt;
    if (attacker && attacker !== victim) {
      attacker.stats.damage += dealt;
      victim.ledger.set(attacker.id, (victim.ledger.get(attacker.id) ?? 0) + dealt);
      this.scoreDirty = true;
    }
    const from = attacker ?? victim;
    victim.link?.send({ t: 'hurt', attacker: attacker?.id ?? 0, x: from.body.x, z: from.body.z, damage: dealt, hp: victim.hp, cause });
    const killed = victim.hp <= 0;
    if (killed) this.kill(victim, attacker, cause, head);
    return { dealt, killed };
  }

  private kill(victim: ServerPlayer, killer: ServerPlayer | null, cause: DamageCause, headshot: boolean): void {
    // Suelta su arma principal donde cayó (con la munición que le quedaba).
    this.dropPrimary(victim);
    victim.alive = false;
    victim.hp = 0;
    victim.respawnAt = this.options.now() + RESPAWN_S * 1000;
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
    this.scoreDirty = true;
    this.log(`[sala ${this.code}] ${by ? `${by.name} eliminó a ${victim.name} (${cause}${headshot ? ', cabeza' : ''})` : `${victim.name} murió (${cause})`}`);
    for (const p of this.players.values()) p.link?.send({ t: 'kill', killer: by?.id ?? 0, victim: victim.id, cause, headshot: by !== null && headshot });
  }

  /** Reaparece lejos de los demás, con vida llena, solo la pistola y protección. */
  private respawn(player: ServerPlayer): void {
    const spawn = this.pickSpawn(player);
    player.body = this.spawnAt(spawn);
    player.yaw = spawn.yaw;
    player.pitch = 0;
    player.hp = PLAYER_HP;
    player.alive = true;
    player.protectedUntil = this.options.now() + SPAWN_PROTECTION_S * 1000;
    player.arsenal = new Arsenal();
    player.queue = [];
    player.events = [];
    player.trail = [];
    player.ledger.clear();
    player.link?.send({ t: 'respawn', yaw: spawn.yaw });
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
      if (Math.hypot(other.body.x - shooter.body.x, other.body.z - shooter.body.z) > INTEREST_RADIUS_M) continue;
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
      players: [...this.players.values()].filter((p) => p.link).map((p) => ({ id: p.id, ...p.stats, pingMs: p.pingMs })),
    };
    for (const p of this.players.values()) p.link?.send(message);
  }

  private snapshotFor(player: ServerPlayer, now: number): ServerMessage {
    const players: RemotePlayerState[] = [];
    for (const other of this.players.values()) {
      if (other === player || !other.link) continue;
      if (Math.hypot(other.body.x - player.body.x, other.body.z - player.body.z) > INTEREST_RADIUS_M) continue;
      players.push(remoteState(other, now));
    }
    const me = {
      hp: player.hp,
      dead: !player.alive,
      respawnS: player.alive ? 0 : Math.max(0, (player.respawnAt - now) / 1000),
      protectedS: player.alive ? Math.max(0, (player.protectedUntil - now) / 1000) : 0,
    };
    return { t: 'snapshot', tick: this.tick, ack: player.ack, you: player.body, me, players };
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
    };
  }

  private broadcastLobby(): void {
    // Cambió quién está: el marcador también (filas nuevas o que se van).
    this.scoreDirty = true;
    const message: LobbyMessage = {
      t: 'lobby',
      hostId: this.hostId,
      players: [...this.players.values()].filter((p) => p.link).map((p) => ({ id: p.id, name: p.name, color: p.color })),
    };
    for (const p of this.players.values()) p.link?.send(message);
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
    weapon: WeaponId;
    active: WeaponSlot;
    primary: { weapon: WeaponId; mag: number; reserve: number } | null;
    rejected: Partial<Record<FireRejection, number>>;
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
      weapon: p.arsenal.gun.weapon,
      active: p.arsenal.active,
      primary: p.arsenal.primary ? { ...p.arsenal.primary } : null,
      rejected: { ...p.rejected },
    };
  }

  /** Lo que hay en el piso (pruebas). */
  debugLoot(): { seed: number; pending: number; items: LootItem[] } {
    return { seed: this.loot.seed, pending: this.loot.pendingCount, items: [...this.loot.list()].map((i) => ({ ...i, gun: i.gun && { ...i.gun } })) };
  }

  /** Pone algo en el piso a mano, apoyado bajo (x, y, z) en m (pruebas). Devuelve su id. */
  debugPlaceDrop(kind: LootKind, x: number, y: number, z: number): number {
    const item = this.loot.place(kind, x, floorBelow(this.options.world, x, y, z), z);
    this.lootDirty = true;
    return item.id;
  }

  get host(): number {
    return this.hostId;
  }
}

function remoteState(p: ServerPlayer, now: number): RemotePlayerState {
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
  return { id: p.id, x: b.x, y: b.y, z: b.z, yaw: p.yaw, pitch: p.pitch, flags };
}
