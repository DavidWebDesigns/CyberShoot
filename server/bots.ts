import { BLOCK_SOLID, BLOCK_STOPS_BULLETS } from '@cybershoot/shared/blocks';
import {
  BOT_AIM_ERROR_DEG,
  BOT_AIM_JITTER_DEG,
  BOT_AIM_SETTLE_S,
  BOT_COMBAT_MOVE,
  BOT_ENGAGE_MAX_M,
  BOT_ENGAGE_MIN_M,
  BOT_FIRE_CONE_DEG,
  BOT_FOV_DEG,
  BOT_HILL_CHANCE,
  BOT_HUNT_CHANCE,
  BOT_LOOT_RADIUS_M,
  BOT_MEMORY_S,
  BOT_PERCEPTION_S,
  BOT_REACTION_MAX_S,
  BOT_REACTION_MIN_S,
  BOT_REPLAN_SPREAD_S,
  BOT_ROYALE_LOOT_RADIUS_M,
  BOT_SEMI_AUTO_PAUSE_MAX_S,
  BOT_SEMI_AUTO_PAUSE_MIN_S,
  BOT_SIGHT_M,
  BOT_STRAFE_MAX_S,
  BOT_STRAFE_MIN_S,
  BOT_STUCK_M,
  BOT_STUCK_S,
  BOT_TURN_RATE_DEG_S,
  BOT_WAYPOINT_REACH_M,
  BOT_ZONE_DEPTH,
  PHYSICS_HZ,
  TICK_RATE,
  WEAPON_SWITCH_S,
} from '@cybershoot/shared/constants';
import { hslToRgb, toHexColor } from '@cybershoot/shared/identity';
import type { Gun } from '@cybershoot/shared/loadout';
import { eyeHeightM, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import { inPickupRange, pickupAction, type Gear } from '@cybershoot/shared/pickup';
import { CommandButton, wrapAngle, type InputCommand } from '@cybershoot/shared/playerCommand';
import type { CombatMessage } from '@cybershoot/shared/protocol';
import { Random } from '@cybershoot/shared/random';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { spreadDeg, WEAPONS, type LootKind, type WeaponId, type WeaponSlot } from '@cybershoot/shared/weapons';
import { steer, yawTo, type NavGraph } from './botNav';

// Bots de prueba (?bots=N, fase 8): para probar los modos sin más personas. No son "bots
// inteligentes" (fuera del MVP): caminan por un grafo de caminos (el `botWaypoints` del mapa o,
// en Último en pie, el de la superficie que arma server/navGrid.ts), van por un arma si no
// tienen, en Rey de la Colina van a la zona y se quedan dentro, en Último en pie se quedan dentro
// de la zona que se cierra (y entran antes de que se cierre), persiguen a quien vieron y
// disparan con puntería imperfecta (tiempo de reacción, error que se corrige de a poco, temblor y
// giro limitado). Cada tick mandan sus comandos de
// movimiento y sus disparos a la sala por el mismo camino que un cliente, así el servidor los
// valida igual que a una persona (cadencia, munición, compensación de lag).

const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;
const DT = 1 / TICK_RATE;
const DEG = Math.PI / 180;
/** Un enlace donde se atascó no se usa por un rato (s). */
const BLOCKED_EDGE_S = 20;
/** Un destino al azar queda al menos a esta distancia (m), para que recorran la bodega. */
const ROAM_MIN_M = 25;
/** Altura del pecho y de la cabeza sobre los pies, de pie y agachado (m): adonde apuntan. */
const CHEST_M = 1.24;
const CHEST_CROUCH_M = 0.85;

/** Lo suyo que el bot sabe. */
export interface BotSelf {
  alive: boolean;
  body: PlayerBody;
  yaw: number;
  /** Último comando que recibió la sala de este bot. */
  lastSeq: number;
  weapon: WeaponId;
  mag: number;
  reserve: number;
  reloading: boolean;
  active: WeaponSlot;
  primary: Gun | null;
  gear: Gear;
  blinded: boolean;
}

/** Un enemigo vivo y sin protección (pies, en m). */
export interface BotEnemy {
  id: number;
  x: number;
  y: number;
  z: number;
  crouching: boolean;
}

export interface BotItem {
  id: number;
  kind: LootKind;
  x: number;
  y: number;
  z: number;
}

/**
 * Rey de la Colina: la zona activa (m). Centro sobre el piso y la caja que cuenta como dentro;
 * `id` cambia cuando la zona se mueve.
 */
export interface BotObjective {
  id: number;
  x: number;
  y: number;
  z: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** ¿Los pies del bot están dentro de la zona? */
function insideObjective(o: BotObjective, x: number, y: number, z: number): boolean {
  return x >= o.minX && x < o.maxX && z >= o.minZ && z < o.maxZ && y >= o.minY - 0.05 && y < o.maxY;
}

/** Último en pie: la zona que se cierra (m, en el plano). */
export interface BotZone {
  /** Dónde está el borde ahora. */
  x: number;
  z: number;
  r: number;
  /** Adónde hay que llegar antes de que se cierre (el próximo círculo; en la fase final, el último). */
  safe: { x: number; z: number; r: number };
  /** Cambia con cada fase de la zona: el bot vuelve a elegir adónde ir. */
  key: string;
}

/** Lo que la sala le muestra a un bot cada tick. */
export interface BotView {
  world: VoxelSource;
  /** El grafo de caminos (con su búsqueda de puntos cercanos y el A*). */
  nav: NavGraph;
  /** Reloj de la sala (s) y su tick. */
  timeS: number;
  tick: number;
  self: BotSelf;
  enemies: readonly BotEnemy[];
  items: readonly BotItem[];
  /** Rey de la Colina: la zona a la que ir (null en los demás modos). */
  objective: BotObjective | null;
  /** Último en pie: la zona que se cierra (null en los demás modos). */
  zone: BotZone | null;
}

export interface BotOutput {
  commands: InputCommand[];
  events: CombatMessage[];
}

const BOT_NAMES = ['Neón', 'Byte', 'Glitch', 'Pixel', 'Vector', 'Kernel', 'Sombra', 'Chispa', 'Rayo', 'Nodo', 'Cifra', 'Eco', 'Fractal', 'Proxy', 'Ruido', 'Voltio', 'Cromo', 'Delta', 'Omega', 'Sigma', 'Zero', 'Hex', 'Flux'];

/** Nombre ("BOT …") y color del bot número `index`: tonos repartidos con el ángulo áureo. */
export function botIdentity(index: number): { name: string; color: string } {
  const base = BOT_NAMES[index % BOT_NAMES.length]!;
  const round = Math.floor(index / BOT_NAMES.length);
  const name = `BOT ${base}${round > 0 ? ` ${round + 1}` : ''}`;
  const color = toHexColor(...hslToRgb((index * 137.508 + 20) % 360, 1, 0.55));
  return { name, color };
}

/** Alturas sobre los pies (m) y separación a los costados (m) de los rayos de `clearWalk`. */
const WALK_RAY_HEIGHTS = [0.4, 1, 1.6];
const WALK_RAY_SIDE_M = 0.3;

/**
 * ¿Se camina derecho de (x, y, z) a (tx, ty, tz) (m, pies)? Ningún sólido en un pasillo del ancho
 * del cuerpo, de las rodillas a la cabeza (no mira el piso: los enlaces del grafo sí lo prueban).
 */
export function clearWalk(world: VoxelSource, x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
  const dx = tx - x;
  const dy = ty - y;
  const dz = tz - z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-6) return true;
  const flat = Math.hypot(dx, dz) || 1;
  const sideX = (-dz / flat) * WALK_RAY_SIDE_M;
  const sideZ = (dx / flat) * WALK_RAY_SIDE_M;
  for (const h of WALK_RAY_HEIGHTS) {
    for (const side of [-1, 0, 1]) {
      const ray = { ox: x + sideX * side, oy: y + h, oz: z + sideZ * side, dx: dx / dist, dy: dy / dist, dz: dz / dist };
      if (raycastVoxels(world, ray, dist, BLOCK_SOLID)) return false;
    }
  }
  return true;
}

/** Ángulo de `from` a `to` por el camino corto (rad, de -π a π). */
function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

export class BotBrain {
  private readonly rng: Random;
  private seq = 0;
  private fireSeed = 0;
  private wasAlive = false;
  /** Hacia dónde mira ahora (rad): gira de a poco hacia donde quiere. */
  private yaw = 0;
  private pitch = 0;

  // Camino por el grafo.
  private path: number[] = [];
  private pathIndex = 0;
  /** Al terminar el camino, ir derecho hasta aquí (un arma del piso o donde vio al enemigo). */
  private finalPoint: { x: number; y: number; z: number } | null = null;
  private goalKind: 'roam' | 'loot' | 'hunt' | 'hill' | 'zone' = 'roam';
  /** La zona de la colina que conoce (si se mueve, deja de ir a la vieja). */
  private objectiveId: number | null = null;
  /** La fase de la zona que se cierra que conoce, y cuándo recalcular el camino por el cambio. */
  private zoneKey: string | null = null;
  private replanAt: number | null = null;
  /** El arma del piso a la que va (si se atasca yendo, la deja de lado un rato). */
  private goalItem: number | null = null;
  private readonly blockedEdges = new Map<string, number>();
  private readonly ignoredItems = new Map<number, number>();
  /** Puntos del grafo a los que no pudo llegar derecho desde donde estaba (un rato). */
  private readonly avoidedStarts = new Map<number, number>();

  // Enemigo.
  private targetId: number | null = null;
  private targetVisible = false;
  private lastKnown: { x: number; y: number; z: number } | null = null;
  private memoryUntil = 0;
  private reactionUntil = 0;
  private acquiredAt = 0;
  private aimErrYaw = 0;
  private aimErrPitch = 0;
  private nextPerception = 0;
  private strafeDir = 1;
  private strafeUntil = 0;

  // Armas.
  private nextFireS = 0;
  private weaponReadyAt = 0;
  private lastWeapon: WeaponId | null = null;
  private lastActive: WeaponSlot | null = null;
  private readonly triedPickups = new Map<number, number>();

  // Atascado.
  private stuckFrom = { x: 0, z: 0, t: 0 };
  private stuckCount = 0;
  private jumpUntil = 0;

  constructor(seed: number) {
    this.rng = new Random(seed);
  }

  /** Partida nueva: olvida lo que perseguía y por dónde iba. */
  reset(): void {
    this.wasAlive = false;
    this.forgetTarget();
    this.path = [];
    this.finalPoint = null;
    this.blockedEdges.clear();
    this.ignoredItems.clear();
    this.avoidedStarts.clear();
    this.triedPickups.clear();
    this.objectiveId = null;
    this.zoneKey = null;
    this.replanAt = null;
  }

  /** Lo que hace este tick: STEPS_PER_TICK comandos iguales y, a veces, un disparo, una recarga o recoger. */
  think(view: BotView): BotOutput {
    const out: BotOutput = { commands: [], events: [] };
    const self = view.self;
    const t = view.timeS;
    if (!self.alive) {
      this.wasAlive = false;
      return out;
    }
    this.seq = Math.max(this.seq, self.lastSeq);
    if (!this.wasAlive) this.onSpawn(view);
    if (self.weapon !== this.lastWeapon || self.active !== this.lastActive) {
      this.weaponReadyAt = t + WEAPON_SWITCH_S + 0.05;
      this.lastWeapon = self.weapon;
      this.lastActive = self.active;
    }
    // La zona de la colina se movió: si iba a la vieja (o paseaba), vuelve a elegir adónde ir.
    const objectiveId = view.objective?.id ?? null;
    if (objectiveId !== this.objectiveId) {
      this.objectiveId = objectiveId;
      if (this.goalKind === 'hill' || this.goalKind === 'roam') this.clearPath();
    }
    // Cambió la fase de la zona que se cierra: más tarde o más temprano (cada uno en su momento),
    // vuelve a elegir adónde ir, salvo que esté yendo por un arma.
    const zoneKey = view.zone?.key ?? null;
    if (zoneKey !== this.zoneKey) {
      this.zoneKey = zoneKey;
      this.replanAt = t + this.rng.range(0, BOT_REPLAN_SPREAD_S);
    }
    if (this.replanAt !== null && t >= this.replanAt) {
      this.replanAt = null;
      if (this.goalKind !== 'loot') this.clearPath();
    }
    if (t >= this.nextPerception) {
      this.nextPerception = t + BOT_PERCEPTION_S;
      this.perceive(view);
    }

    const body = self.body;
    const target = this.targetVisible && this.targetId !== null ? view.enemies.find((e) => e.id === this.targetId) : undefined;
    let forward = 0;
    let strafe = 0;
    let wantYaw = this.yaw;
    let wantPitch = 0;
    let fire = false;

    if (target) {
      // Combate: apuntar al pecho con el error del momento, moverse de costado y a la distancia justa.
      const aimY = target.y + (target.crouching ? CHEST_CROUCH_M : CHEST_M);
      const eyeY = body.y + eyeHeightM(body);
      const dx = target.x - body.x;
      const dz = target.z - body.z;
      const flat = Math.hypot(dx, dz);
      const settle = Math.exp(-(t - this.acquiredAt) / BOT_AIM_SETTLE_S);
      const jitter = (): number => (this.rng.next() * 2 - 1) * BOT_AIM_JITTER_DEG * DEG;
      wantYaw = yawTo(body.x, body.z, target.x, target.z) + this.aimErrYaw * settle + jitter();
      wantPitch = Math.atan2(aimY - eyeY, flat) + this.aimErrPitch * settle + jitter() * 0.5;
      if (t >= this.strafeUntil) {
        this.strafeDir = this.rng.chance(0.5) ? 1 : -1;
        this.strafeUntil = t + this.rng.range(BOT_STRAFE_MIN_S, BOT_STRAFE_MAX_S);
      }
      strafe = this.strafeDir * BOT_COMBAT_MOVE;
      forward = flat > BOT_ENGAGE_MAX_M ? 1 : flat < BOT_ENGAGE_MIN_M ? -BOT_COMBAT_MOVE : 0;
      // Dentro de la zona de la colina no la deja para acercarse o alejarse: pelea desde ahí.
      const hill = view.objective;
      if (hill && insideObjective(hill, body.x, body.y, body.z)) forward = 0;
      // Fuera de la zona que se cierra: pelea caminando hacia adentro.
      const zone = view.zone;
      if (zone && Math.hypot(body.x - zone.x, body.z - zone.z) > zone.r - 1) {
        const s = steer(this.yaw, zone.x - body.x, zone.z - body.z);
        forward = s.forward;
        strafe = s.strafe;
      }
      this.lastKnown = { x: target.x, y: target.y, z: target.z };
      fire = t >= this.reactionUntil;
    } else {
      const move = this.navigate(view);
      if (move) {
        wantYaw = yawTo(body.x, body.z, body.x + move.dx, body.z + move.dz);
        const s = steer(this.yaw, move.dx, move.dz);
        forward = s.forward;
        strafe = s.strafe;
      }
    }

    // La mira gira como mucho BOT_TURN_RATE_DEG_S.
    const maxTurn = BOT_TURN_RATE_DEG_S * DEG * DT;
    this.yaw = wrapAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, angleDiff(this.yaw, wantYaw))));
    this.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - this.pitch));

    const moving = forward !== 0 || strafe !== 0;
    const jump = this.checkStuck(view, moving);
    const def = WEAPONS[self.weapon];
    const firstSeq = this.seq + 1;
    for (let i = 0; i < STEPS_PER_TICK; i++) {
      out.commands.push({
        seq: ++this.seq,
        forward,
        strafe,
        yaw: this.yaw,
        pitch: this.pitch,
        buttons: jump ? CommandButton.jump : 0,
        speedMult: def.moveSpeedMult,
      });
    }

    // Armas: recargar, cambiar a la pistola si la principal se vació, disparar.
    const eye: [number, number, number] = [body.x, body.y + eyeHeightM(body), body.z];
    if (t >= this.weaponReadyAt && !self.reloading) {
      const canReload = self.mag < def.magazine && (def.infiniteReserve || self.reserve > 0);
      if (self.mag <= 0 && canReload) {
        out.events.push({ t: 'reload', seq: firstSeq });
      } else if (self.mag <= 0 && self.active === 'primary') {
        out.events.push({ t: 'switchWeapon', seq: firstSeq, slot: 'secondary' });
      } else if (!target && self.active === 'secondary' && self.primary && (self.primary.mag > 0 || self.primary.reserve > 0)) {
        out.events.push({ t: 'switchWeapon', seq: firstSeq, slot: 'primary' });
      } else if (!target && self.mag < def.magazine * 0.4 && canReload) {
        out.events.push({ t: 'reload', seq: firstSeq });
      } else if (fire && self.mag > 0 && t + 1e-6 >= this.nextFireS) {
        const off = Math.hypot(angleDiff(this.yaw, wantYaw), this.pitch - wantPitch);
        if (off <= BOT_FIRE_CONE_DEG * DEG) {
          const speedMS = Math.hypot(body.vx, body.vz);
          const spread = spreadDeg(def, { speedMS, onGround: body.onGround, crouching: false, aim: 0.5, bloomDeg: 0 });
          out.events.push({ t: 'fire', seq: firstSeq, tick: view.tick, origin: eye, yaw: this.yaw, pitch: this.pitch, weapon: self.weapon, spread, seed: ++this.fireSeed });
          this.nextFireS = t + 1 / def.fireRate + (def.automatic ? 0 : this.rng.range(BOT_SEMI_AUTO_PAUSE_MIN_S, BOT_SEMI_AUTO_PAUSE_MAX_S));
        }
      }
    }

    // Recoger: un arma si no tiene principal, y cajas de munición para la suya.
    for (const item of view.items) {
      if (!inPickupRange(body, item)) continue;
      const action = pickupAction(item.kind, self.gear);
      if (action !== 'take' && action !== 'ammo') continue;
      if ((this.triedPickups.get(item.id) ?? -Infinity) > t - 1) continue;
      this.triedPickups.set(item.id, t);
      out.events.push({ t: 'pickup', seq: firstSeq, id: item.id });
      if (this.goalKind === 'loot') this.clearPath();
      break;
    }
    return out;
  }

  private onSpawn(view: BotView): void {
    this.wasAlive = true;
    this.yaw = view.self.yaw;
    this.pitch = 0;
    this.forgetTarget();
    this.clearPath();
    this.nextFireS = 0;
    this.stuckFrom = { x: view.self.body.x, z: view.self.body.z, t: view.timeS };
    this.stuckCount = 0;
  }

  private forgetTarget(): void {
    this.targetId = null;
    this.targetVisible = false;
    this.lastKnown = null;
    this.memoryUntil = 0;
  }

  private clearPath(): void {
    this.path = [];
    this.pathIndex = 0;
    this.finalPoint = null;
    this.goalKind = 'roam';
    this.goalItem = null;
  }

  /**
   * Mira a su alrededor: los enemigos a menos de BOT_SIGHT_M, dentro de su campo de visión (al que
   * ya perseguía lo sigue aunque quede de costado) y sin paredes en medio. Cegado no ve a nadie.
   */
  private perceive(view: BotView): void {
    const t = view.timeS;
    const body = view.self.body;
    const eye = { x: body.x, y: body.y + eyeHeightM(body), z: body.z };
    let best: BotEnemy | null = null;
    let bestDist = Infinity;
    if (!view.self.blinded) {
      for (const e of view.enemies) {
        const dx = e.x - eye.x;
        const dz = e.z - eye.z;
        const dy = e.y + CHEST_M - eye.y;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > BOT_SIGHT_M) continue;
        if (e.id !== this.targetId && Math.abs(angleDiff(this.yaw, yawTo(eye.x, eye.z, e.x, e.z))) > (BOT_FOV_DEG / 2) * DEG) continue;
        if (!(dist > 1e-6) || raycastVoxels(view.world, { ox: eye.x, oy: eye.y, oz: eye.z, dx: dx / dist, dy: dy / dist, dz: dz / dist }, dist, BLOCK_STOPS_BULLETS)) continue;
        // Prefiere al que ya perseguía; si no, al más cercano.
        const score = e.id === this.targetId ? dist * 0.5 : dist;
        if (score < bestDist) {
          bestDist = score;
          best = e;
        }
      }
    }
    if (best) {
      if (best.id !== this.targetId || !this.targetVisible) {
        // Lo acaba de ver: tarda en reaccionar y la mira arranca desviada.
        this.targetId = best.id;
        this.acquiredAt = t;
        this.reactionUntil = t + this.rng.range(BOT_REACTION_MIN_S, BOT_REACTION_MAX_S);
        this.aimErrYaw = (this.rng.next() * 2 - 1) * BOT_AIM_ERROR_DEG * DEG;
        this.aimErrPitch = (this.rng.next() * 2 - 1) * BOT_AIM_ERROR_DEG * 0.5 * DEG;
      }
      this.targetVisible = true;
      this.memoryUntil = t + BOT_MEMORY_S;
      this.clearPath();
      return;
    }
    // Lo perdió de vista: lo va a buscar donde lo vio por última vez, un rato.
    if (this.targetVisible) {
      this.targetVisible = false;
      this.clearPath();
    }
    if (this.targetId !== null && t >= this.memoryUntil) this.forgetTarget();
  }

  /** Por dónde caminar (dirección en el piso, m) sin un enemigo a la vista, o null para quedarse. */
  private navigate(view: BotView): { dx: number; dz: number } | null {
    const nav = view.nav;
    if (nav.size === 0) return null;
    const body = view.self.body;
    const t = view.timeS;
    if (this.path.length === 0 || this.pathIndex >= this.path.length) {
      if (this.finalPoint) {
        const dx = this.finalPoint.x - body.x;
        const dz = this.finalPoint.z - body.z;
        if (Math.hypot(dx, dz) > BOT_WAYPOINT_REACH_M * 0.5) return { dx, dz };
        // Llegó: donde vio al enemigo ya no hay nadie (lo olvida); el arma ya la intentó recoger.
        if (this.goalKind === 'hunt') this.forgetTarget();
        if (this.goalItem !== null) this.ignoredItems.set(this.goalItem, t + BLOCKED_EDGE_S);
        this.clearPath();
      }
      this.plan(view);
      if (this.path.length === 0) {
        // Un punto al que se va derecho (dentro de la zona de la colina), sin pasar por el grafo.
        if (!this.finalPoint) return null;
        const dx = this.finalPoint.x - body.x;
        const dz = this.finalPoint.z - body.z;
        return Math.hypot(dx, dz) > BOT_WAYPOINT_REACH_M * 0.5 ? { dx, dz } : null;
      }
    }
    const [nx, ny, nz] = nav.pos(this.path[this.pathIndex]!);
    const dx = nx - body.x;
    const dz = nz - body.z;
    if (Math.hypot(dx, dz) < BOT_WAYPOINT_REACH_M && Math.abs(ny - body.y) < 1.2) {
      this.pathIndex++;
      this.stuckCount = 0;
      this.stuckFrom = { x: body.x, z: body.z, t };
      return this.navigate(view);
    }
    return { dx, dz };
  }

  /**
   * Elige adónde ir: un arma cercana si no tiene principal; en Rey de la Colina, casi siempre la
   * zona (y si ya está dentro, otro lugar dentro de ella); donde vio al enemigo; o un lugar al azar.
   * En Último en pie, antes que nada entra a la zona si el borde ya lo dejó afuera, y después de
   * buscar un arma, al próximo círculo; las armas, los enemigos y los paseos, solo dentro de él.
   */
  private plan(view: BotView): void {
    const nav = view.nav;
    const body = view.self.body;
    const t = view.timeS;
    for (const [key, until] of this.blockedEdges) if (until <= t) this.blockedEdges.delete(key);
    for (const [id, until] of this.ignoredItems) if (until <= t) this.ignoredItems.delete(id);
    for (const [i, until] of this.avoidedStarts) if (until <= t) this.avoidedStarts.delete(i);
    const from = this.visibleWaypoint(view, body.x, body.y, body.z, this.avoidedStarts);
    let to = -1;
    this.clearPath();
    const zone = view.zone;
    const safe = zone?.safe ?? null;
    const inSafe = (x: number, z: number, margin = 0): boolean => !safe || Math.hypot(x - safe.x, z - safe.z) <= Math.max(0, safe.r - margin);
    const outsideBorder = zone !== null && Math.hypot(body.x - zone.x, body.z - zone.z) > zone.r;
    if (outsideBorder) {
      this.goToZone(view, from);
      return;
    }
    if (!view.self.primary) {
      let nearest = zone ? BOT_ROYALE_LOOT_RADIUS_M : BOT_LOOT_RADIUS_M;
      for (const item of view.items) {
        if (pickupAction(item.kind, view.self.gear) !== 'take' || this.ignoredItems.has(item.id) || !inSafe(item.x, item.z)) continue;
        const d = Math.hypot(item.x - body.x, item.z - body.z);
        if (d < nearest && Math.abs(item.y - body.y) < 6) {
          nearest = d;
          this.finalPoint = { x: item.x, y: item.y, z: item.z };
          this.goalItem = item.id;
        }
      }
      if (this.finalPoint) this.goalKind = 'loot';
    }
    if (!this.finalPoint && !inSafe(body.x, body.z)) {
      this.goToZone(view, from);
      return;
    }
    const hill = view.objective;
    if (!this.finalPoint && hill && this.rng.chance(BOT_HILL_CHANCE)) {
      this.goalKind = 'hill';
      if (insideObjective(hill, body.x, body.y, body.z)) {
        // Ya está dentro: se mueve a otro lugar de la zona, derecho (sin salir al grafo).
        const spot = this.spotInObjective(view, hill);
        if (spot) {
          this.finalPoint = spot;
          this.path = [];
          this.pathIndex = 0;
          return;
        }
      }
      this.finalPoint = { x: hill.x, y: hill.y, z: hill.z };
    }
    if (!this.finalPoint && this.lastKnown && this.targetId !== null && inSafe(this.lastKnown.x, this.lastKnown.z)) {
      this.finalPoint = this.lastKnown;
      this.goalKind = 'hunt';
    }
    const enemies = view.enemies.filter((e) => inSafe(e.x, e.z));
    if (this.finalPoint) {
      to = this.visibleWaypoint(view, this.finalPoint.x, this.finalPoint.y, this.finalPoint.z);
    } else if (enemies.length > 0 && this.rng.chance(BOT_HUNT_CHANCE)) {
      // Van hacia el enemigo más cercano (saben más o menos dónde anda, como si lo oyeran).
      let nearest: BotEnemy = enemies[0]!;
      for (const e of enemies) if (Math.hypot(e.x - body.x, e.z - body.z) < Math.hypot(nearest.x - body.x, nearest.z - body.z)) nearest = e;
      to = nav.nearest(nearest.x, nearest.y, nearest.z);
    } else {
      // Un lugar al azar (dentro de la zona): lejos si se puede; si la zona ya es chica, cualquiera.
      const roamMin = safe ? Math.min(ROAM_MIN_M, safe.r * 0.5) : ROAM_MIN_M;
      for (let tries = 0; tries < 12; tries++) {
        const pick = this.rng.int(0, nav.size - 1);
        const [wx, , wz] = nav.pos(pick);
        if (!inSafe(wx, wz, 2)) continue;
        to = pick;
        if (Math.hypot(wx - body.x, wz - body.z) >= roamMin) break;
      }
      if (to < 0) {
        this.goToZone(view, from);
        return;
      }
    }
    const path = nav.findPath(from, to, (a, b) => this.blockedEdges.has(`${a}-${b}`));
    this.path = path ?? [from];
    this.pathIndex = 0;
  }

  /**
   * Último en pie: a un lugar al azar bien adentro del próximo círculo (BOT_ZONE_DEPTH del radio).
   * Si el círculo ya es chico, al centro, derecho desde el último punto del camino.
   */
  private goToZone(view: BotView, from: number): void {
    const safe = view.zone!.safe;
    const body = view.self.body;
    const angle = this.rng.next() * Math.PI * 2;
    const reach = Math.sqrt(this.rng.next()) * safe.r * BOT_ZONE_DEPTH;
    const x = safe.x + Math.sin(angle) * reach;
    const z = safe.z + Math.cos(angle) * reach;
    this.goalKind = 'zone';
    let to = view.nav.nearest(x, body.y, z);
    if (safe.r < BOT_WAYPOINT_REACH_M * 4) {
      this.finalPoint = { x: safe.x, y: body.y, z: safe.z };
      to = this.visibleWaypoint(view, safe.x, body.y, safe.z);
    }
    const path = view.nav.findPath(from, to, (a, b) => this.blockedEdges.has(`${a}-${b}`));
    this.path = path ?? [from];
    this.pathIndex = 0;
  }

  /** Un lugar al azar dentro de la zona al que se llega derecho desde donde está (o null). */
  private spotInObjective(view: BotView, hill: BotObjective): { x: number; y: number; z: number } | null {
    const body = view.self.body;
    const margin = 0.6;
    for (let tries = 0; tries < 6; tries++) {
      const x = this.rng.range(hill.minX + margin, hill.maxX - margin);
      const z = this.rng.range(hill.minZ + margin, hill.maxZ - margin);
      if (Math.hypot(x - body.x, z - body.z) < 1.5) continue;
      if (clearWalk(view.world, body.x, body.y, body.z, x, body.y, z)) return { x, y: body.y, z };
    }
    return null;
  }

  /**
   * El punto del grafo más cercano a (x, y, z) (m) al que se llega derecho: un pasillo libre del
   * ancho del cuerpo, de las rodillas a la cabeza (unas estanterías dejan ver entre los estantes,
   * pero no pasar). Si ninguno de los más cercanos lo cumple, el más cercano. `avoid` = los que no.
   */
  private visibleWaypoint(view: BotView, x: number, y: number, z: number, avoid?: ReadonlyMap<number, number>): number {
    const ranked = view.nav
      .ranked(x, y, z, 8 + (avoid?.size ?? 0))
      .filter((w) => !avoid?.has(w.i))
      .slice(0, 8);
    if (ranked.length === 0) return view.nav.nearest(x, y, z);
    for (const w of ranked) if (clearWalk(view.world, x, y, z, w.x, w.y, w.z)) return w.i;
    return ranked[0]!.i;
  }

  /**
   * Atascado: si en BOT_STUCK_S avanzó menos de BOT_STUCK_M queriendo moverse, salta; si sigue
   * atascado, deja de usar ese enlace un rato y busca otro camino. Devuelve si salta este tick.
   */
  private checkStuck(view: BotView, moving: boolean): boolean {
    const body = view.self.body;
    const t = view.timeS;
    if (!moving) {
      this.stuckFrom = { x: body.x, z: body.z, t };
      return false;
    }
    if (t - this.stuckFrom.t >= BOT_STUCK_S) {
      const moved = Math.hypot(body.x - this.stuckFrom.x, body.z - this.stuckFrom.z);
      if (moved < BOT_STUCK_M) {
        this.stuckCount++;
        if (this.stuckCount === 1) {
          this.jumpUntil = t + 2 * DT;
        } else {
          const a = this.path[this.pathIndex - 1];
          const b = this.path[this.pathIndex];
          if (a !== undefined && b !== undefined) {
            this.blockedEdges.set(`${a}-${b}`, t + BLOCKED_EDGE_S);
            this.blockedEdges.set(`${b}-${a}`, t + BLOCKED_EDGE_S);
          }
          if (this.goalItem !== null) this.ignoredItems.set(this.goalItem, t + BLOCKED_EDGE_S);
          // No llegaba ni al primer punto: desde aquí, ese no.
          if (a === undefined && b !== undefined) this.avoidedStarts.set(b, t + BLOCKED_EDGE_S);
          this.clearPath();
          this.stuckCount = 0;
        }
      } else {
        this.stuckCount = 0;
      }
      this.stuckFrom = { x: body.x, z: body.z, t };
    }
    return t < this.jumpUntil && body.onGround;
  }
}
