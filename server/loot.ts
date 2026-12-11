import {
  DROP_MIN_DIST_PLAYER_M,
  DROP_MIN_DIST_SPAWN_M,
  DROP_RESPAWN_MAX_S,
  DROP_RESPAWN_MIN_S,
  DROP_RETRY_S,
  DROP_SIGHT_HEIGHT_M,
  DROPPED_WEAPON_TTL_S,
  PICKUP_RADIUS_M,
  VIEW_DISTANCE_M,
} from '@cybershoot/shared/constants';
import { newGun, type Gun } from '@cybershoot/shared/loadout';
import type { FloorItem } from '@cybershoot/shared/pickup';
import { Random } from '@cybershoot/shared/random';
import { isWeaponId, LOOT_TABLE, type LootEntry, type LootKind } from '@cybershoot/shared/weapons';

// Drops aleatorios (docs/jugador-y-armas.md → Drops aleatorios). El servidor decide qué hay en el
// piso: al empezar la partida activa DROPS_ACTIVE puntos al azar de los candidatos del mapa y
// sortea qué sale en cada uno según la rareza de LOOT_TABLE (con el tope de francotiradores).
// Cuando alguien recoge uno, entre DROP_RESPAWN_MIN_S y DROP_RESPAWN_MAX_S después aparece otro en
// otro punto libre, nunca a la vista de un jugador ni cerca de él o de un spawn. Lo que sueltan los
// jugadores (al morir o al cambiar de arma) desaparece a los DROPPED_WEAPON_TTL_S.
//
// Hay grupos de drops con sus propios puntos, cantidad activa, tabla de rareza y reaparición: el
// principal (armas y munición) y, aparte, los paquetes de granadas y los botiquines (fase 7). Un
// punto nunca tiene dos cosas a la vez, aunque dos grupos compartan la lista de puntos.
//
// Todo el azar sale de un generador con la semilla de la partida: con la misma semilla y lo mismo
// pasando en la partida, los drops salen iguales (para depurar). Tiempos en segundos del reloj de
// la sala; posiciones en metros.

export interface LootPoint {
  x: number;
  y: number;
  z: number;
}

export interface LootItem {
  id: number;
  kind: LootKind;
  /** Dónde está (m): el centro, a la altura del piso. */
  x: number;
  y: number;
  z: number;
  /** Un arma: su munición. La caja de munición: null. */
  gun: Gun | null;
  /** Grupo y punto candidato donde salió, o -1 si lo soltó un jugador. */
  pool: number;
  point: number;
  /** Lo soltó un jugador: cuándo desaparece (s). null = no desaparece. */
  expiresAt: number | null;
}

/** Un grupo de drops: dónde, cuántos a la vez, qué sale y cuándo reaparece. */
export interface LootPoolOptions {
  /** Puntos candidatos (m), ya apoyados en el piso. */
  points: readonly LootPoint[];
  /** Drops activos a la vez. */
  active: number;
  /** Qué sale y con qué rareza (por defecto LOOT_TABLE: armas y munición). */
  table?: readonly LootEntry[];
  /** Al recoger uno, otro aparece entre estos tiempos (s; por defecto DROP_RESPAWN_MIN_S–MAX_S). */
  respawnS?: readonly [number, number];
}

/** El grupo principal (armas y munición) y, en `pools`, los demás (granadas, botiquines). */
export interface LootOptions extends LootPoolOptions {
  seed: number;
  /** Puntos de aparición de los jugadores (m): ningún candidato a menos de DROP_MIN_DIST_SPAWN_M. */
  spawns: readonly LootPoint[];
  pools?: readonly LootPoolOptions[];
  /**
   * false = lo que se recoge no reaparece (modos por rondas: los drops se regeneran enteros al
   * empezar cada ronda). Por defecto, sí.
   */
  respawns?: boolean;
}

interface Pool {
  options: LootPoolOptions;
  /** Índices de los puntos que sirven (lejos de los spawns). */
  candidates: number[];
}

/** Lo que el sistema de drops necesita saber de la partida en cada momento. */
export interface LootContext {
  /** Ojos de los jugadores vivos (m). */
  eyes: readonly LootPoint[];
  /** Nada tapa la vista entre los dos puntos (m). */
  lineOfSight(from: LootPoint, to: LootPoint): boolean;
  /** Cuántos de `kind` llevan los jugadores en la mano (tope de LOOT_TABLE). */
  held(kind: LootKind): number;
}

/** Sortea qué sale según la rareza; lo que llegó a su tope en el mapa (`onMap`) no sale. */
export function rollLootKind(rng: Random, onMap: (kind: LootKind) => number, table: readonly LootEntry[] = LOOT_TABLE): LootKind {
  const limited = table.filter((entry) => entry.maxOnMap === undefined || onMap(entry.kind) < entry.maxOnMap);
  const allowed = limited.length > 0 ? limited : table;
  const total = allowed.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = rng.next() * total;
  for (const entry of allowed) {
    roll -= entry.weight;
    if (roll < 0) return entry.kind;
  }
  return allowed.at(-1)!.kind;
}

export class Loot {
  readonly seed: number;
  private readonly rng: Random;
  private readonly items = new Map<number, LootItem>();
  private nextId = 1;
  private readonly pools: Pool[];
  private readonly respawns: boolean;
  /** Reapariciones pendientes: cuándo toca, de qué grupo y qué punto quedó libre (para no repetirlo). */
  private readonly pending: { at: number; pool: number; vacated: number }[] = [];

  constructor(options: LootOptions) {
    this.seed = options.seed;
    this.rng = new Random(options.seed);
    this.respawns = options.respawns ?? true;
    this.pools = [options, ...(options.pools ?? [])].map((pool) => ({
      options: pool,
      candidates: pool.points.flatMap((p, i) => (options.spawns.every((s) => Math.hypot(p.x - s.x, p.z - s.z) >= DROP_MIN_DIST_SPAWN_M) ? [i] : [])),
    }));
  }

  /** Lo que hay en el piso ahora. */
  list(): IterableIterator<LootItem> {
    return this.items.values();
  }

  get(id: number): LootItem | undefined {
    return this.items.get(id);
  }

  /** Reapariciones que esperan su turno. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /** Empieza la partida: en cada grupo activa `active` puntos libres al azar y sortea qué sale en cada uno. */
  start(context: LootContext): void {
    this.pools.forEach((pool, index) => {
      const order = [...pool.candidates];
      // Fisher-Yates con el generador de la partida.
      for (let i = order.length - 1; i > 0; i--) {
        const j = this.rng.int(0, i);
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      let placed = 0;
      for (const point of order) {
        if (placed >= pool.options.active) break;
        if (!this.isFree(pool.options.points[point]!)) continue;
        this.spawnAt(index, point, context);
        placed++;
      }
    });
  }

  /**
   * Avanza al instante `now`: desaparece lo soltado que venció y aparecen las reapariciones que
   * tocan (si no hay ningún punto que sirva, se vuelve a intentar a los DROP_RETRY_S). Devuelve si
   * cambió lo que hay en el piso.
   */
  update(now: number, context: LootContext): boolean {
    let changed = false;
    for (const item of [...this.items.values()]) {
      if (item.expiresAt !== null && now >= item.expiresAt) {
        this.items.delete(item.id);
        changed = true;
      }
    }
    for (const entry of this.pending) {
      if (now < entry.at) continue;
      const point = this.pickRespawnPoint(entry.pool, entry.vacated, context);
      if (point === null) {
        entry.at = now + DROP_RETRY_S;
        continue;
      }
      this.spawnAt(entry.pool, point, context);
      entry.at = Infinity;
      changed = true;
    }
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i]!.at === Infinity) this.pending.splice(i, 1);
    return changed;
  }

  /**
   * Alguien recogió `id`: sale del piso. Si había salido en un punto del mapa, en DROP_RESPAWN_MIN_S
   * a DROP_RESPAWN_MAX_S aparece otro en otro punto (salvo sin reaparición: modos por rondas).
   */
  take(id: number, now: number): LootItem | null {
    const item = this.items.get(id);
    if (!item) return null;
    this.items.delete(id);
    if (item.point >= 0 && this.respawns) {
      const [min, max] = this.pools[item.pool]!.options.respawnS ?? [DROP_RESPAWN_MIN_S, DROP_RESPAWN_MAX_S];
      this.pending.push({ at: now + (max > min ? this.rng.range(min, max) : min), pool: item.pool, vacated: item.point });
    }
    return item;
  }

  /** Un jugador soltó un arma (con su munición) en (x, y, z): desaparece a los DROPPED_WEAPON_TTL_S. */
  drop(gun: Gun, x: number, y: number, z: number, now: number): LootItem {
    const item: LootItem = { id: this.nextId++, kind: gun.weapon, x, y, z, gun: { ...gun }, pool: -1, point: -1, expiresAt: now + DROPPED_WEAPON_TTL_S };
    this.items.set(item.id, item);
    return item;
  }

  /** Un jugador soltó una granada o un botiquín en (x, y, z): desaparece a los DROPPED_WEAPON_TTL_S. */
  dropItem(kind: LootKind, x: number, y: number, z: number, now: number): LootItem {
    const item: LootItem = { id: this.nextId++, kind, x, y, z, gun: gunFor(kind), pool: -1, point: -1, expiresAt: now + DROPPED_WEAPON_TTL_S };
    this.items.set(item.id, item);
    return item;
  }

  /** Pone algo en el piso a mano, sin punto ni vencimiento (pruebas). */
  place(kind: LootKind, x: number, y: number, z: number): LootItem {
    const item: LootItem = { id: this.nextId++, kind, x, y, z, gun: gunFor(kind), pool: -1, point: -1, expiresAt: null };
    this.items.set(item.id, item);
    return item;
  }

  /** Cuántos de `kind` hay en el mapa: en el piso y en manos de jugadores. */
  countOnMap(kind: LootKind, context: LootContext): number {
    let count = context.held(kind);
    for (const item of this.items.values()) if (item.kind === kind) count++;
    return count;
  }

  /** Lo que hay en el piso, como viaja por la red. */
  floorItems(now: number): FloorItem[] {
    return [...this.items.values()].map((item) => ({
      id: item.id,
      kind: item.kind,
      x: item.x,
      y: item.y,
      z: item.z,
      mag: item.gun?.mag ?? 0,
      reserve: item.gun?.reserve ?? 0,
      // Con décimas alcanza; algo por vencer nunca viaja como 0 (que es "no desaparece").
      ttlS: item.expiresAt === null ? 0 : Math.max(0.1, Math.round((item.expiresAt - now) * 10) / 10),
    }));
  }

  private spawnAt(pool: number, point: number, context: LootContext): void {
    const { points, table } = this.pools[pool]!.options;
    const p = points[point]!;
    const kind = rollLootKind(this.rng, (k) => this.countOnMap(k, context), table);
    const item: LootItem = { id: this.nextId++, kind, x: p.x, y: p.y, z: p.z, gun: gunFor(kind), pool, point, expiresAt: null };
    this.items.set(item.id, item);
  }

  /** Nada en el piso a menos de PICKUP_RADIUS_M del punto. */
  private isFree(p: LootPoint): boolean {
    for (const item of this.items.values()) if (Math.hypot(item.x - p.x, item.y - p.y, item.z - p.z) < PICKUP_RADIUS_M) return false;
    return true;
  }

  /**
   * Un punto al azar del grupo para una reaparición: libre (nada en el piso a menos de
   * PICKUP_RADIUS_M), distinto del que quedó libre (si hay otro), a más de DROP_MIN_DIST_PLAYER_M
   * de cada jugador y fuera de su vista (hasta VIEW_DISTANCE_M; más allá solo hay niebla). null si
   * no hay ninguno.
   */
  private pickRespawnPoint(poolIndex: number, vacated: number, context: LootContext): number | null {
    const { candidates, options } = this.pools[poolIndex]!;
    const free = candidates.filter((i) => this.isFree(options.points[i]!));
    const others = free.filter((i) => i !== vacated);
    const pool = others.length > 0 ? others : free;
    const valid = pool.filter((i) => {
      const p = options.points[i]!;
      const target = { x: p.x, y: p.y + DROP_SIGHT_HEIGHT_M, z: p.z };
      for (const eye of context.eyes) {
        const dist = Math.hypot(eye.x - p.x, eye.z - p.z);
        if (dist < DROP_MIN_DIST_PLAYER_M) return false;
        if (Math.hypot(eye.x - target.x, eye.y - target.y, eye.z - target.z) <= VIEW_DISTANCE_M && context.lineOfSight(eye, target)) return false;
      }
      return true;
    });
    return valid.length > 0 ? this.rng.pick(valid) : null;
  }
}

/** Un arma nueva para lo que sale en el piso (lo demás no lleva munición). */
function gunFor(kind: LootKind): Gun | null {
  return isWeaponId(kind) ? newGun(kind) : null;
}
