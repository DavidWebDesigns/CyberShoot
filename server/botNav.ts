import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { BotWaypoint } from '@cybershoot/shared/maps/mapDef';

// Navegación de los bots (fase 8): el grafo `botWaypoints` del mapa, el camino más corto (A*) y el
// "volante": qué avance y qué lateral pedir para ir hacia un punto mirando hacia otro lado. Lo
// usan server/bots.ts y la prueba que recorre cada enlace del grafo con la física compartida.

export type Point3 = readonly [number, number, number];

/** Posición de un punto del grafo en metros: centro del voxel, pies apoyados en su capa. */
export function waypointPos(waypoint: BotWaypoint): [number, number, number] {
  const V = VOXEL_SIZE_M;
  return [(waypoint.pos.x + 0.5) * V, waypoint.pos.y * V, (waypoint.pos.z + 0.5) * V];
}

/** Hacia dónde mirar (yaw, rad) para ver desde (x, z) hacia (tx, tz): 0 = hacia -z. */
export function yawTo(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(-(tx - x), -(tz - z));
}

/**
 * Avance y lateral (de -1 a 1) para moverse en la dirección (dx, dz) mirando con `yaw`. Es la
 * inversa de shared/physics.ts: adelante = (-sin yaw, -cos yaw), derecha = (cos yaw, -sin yaw).
 */
export function steer(yaw: number, dx: number, dz: number): { forward: number; strafe: number } {
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return { forward: 0, strafe: 0 };
  const mx = dx / length;
  const mz = dz / length;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { forward: -sin * mx - cos * mz, strafe: cos * mx - sin * mz };
}

/** El punto del grafo más cercano a (x, y, z) en metros (la altura pesa el doble: otro piso). */
export function nearestWaypoint(waypoints: readonly BotWaypoint[], x: number, y: number, z: number): number {
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const [wx, wy, wz] = waypointPos(waypoints[i]!);
    const cost = Math.hypot(wx - x, wz - z) + 2 * Math.abs(wy - y);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

function distance(a: BotWaypoint, b: BotWaypoint): number {
  return Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) * VOXEL_SIZE_M;
}

/** Montículo binario de mínimos (índice de punto, puntaje) para el A*. */
class MinHeap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      ids[i] = ids[parent]!;
      keys[i] = keys[parent]!;
      i = parent;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0]!;
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        if (left >= n) break;
        const right = left + 1;
        const child = right < n && keys[right]! < keys[left]! ? right : left;
        if (keys[child]! >= lastKey) break;
        ids[i] = ids[child]!;
        keys[i] = keys[child]!;
        i = child;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

/**
 * Camino más corto (A*) entre dos puntos del grafo: la lista de índices desde `from` (incluido)
 * hasta `to` (incluido), o null si no hay camino. `blocked` evita un enlace (el bot se atascó ahí).
 * Con montículo: sirve también para el grafo del mapa completo (decenas de miles de puntos).
 */
export function findPath(waypoints: readonly BotWaypoint[], from: number, to: number, blocked?: (a: number, b: number) => boolean): number[] | null {
  if (from === to) return [from];
  if (from < 0 || to < 0) return null;
  const goal = waypoints[to]!;
  const cost = new Map<number, number>([[from, 0]]);
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  const open = new MinHeap();
  open.push(from, distance(waypoints[from]!, goal));
  while (open.size > 0) {
    const current = open.pop();
    if (closed.has(current)) continue;
    if (current === to) {
      const path = [to];
      let at = to;
      while (cameFrom.has(at)) {
        at = cameFrom.get(at)!;
        path.push(at);
      }
      return path.reverse();
    }
    closed.add(current);
    const here = waypoints[current]!;
    const base = cost.get(current)!;
    for (const next of here.links) {
      if (closed.has(next) || blocked?.(current, next)) continue;
      const tentative = base + distance(here, waypoints[next]!);
      if (tentative < (cost.get(next) ?? Infinity)) {
        cameFrom.set(next, current);
        cost.set(next, tentative);
        open.push(next, tentative + distance(waypoints[next]!, goal));
      }
    }
  }
  return null;
}

/** Un punto del grafo con su posición (m) y su costo hasta donde se preguntó. */
export interface RankedWaypoint {
  i: number;
  x: number;
  y: number;
  z: number;
  cost: number;
}

/**
 * Un grafo de caminos listo para los bots: las posiciones en metros y una grilla de celdas para
 * encontrar rápido los puntos cercanos (el grafo del mapa completo tiene decenas de miles).
 */
export class NavGraph {
  readonly px: Float64Array;
  readonly py: Float64Array;
  readonly pz: Float64Array;
  private readonly cells = new Map<number, number[]>();
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cols: number;
  private readonly rows: number;
  /** Enlaces en arreglos planos: los de `i` son linkTo[linkStart[i] .. linkStart[i + 1]). */
  private readonly linkStart: Int32Array;
  private readonly linkTo: Int32Array;
  // Memoria del A* que se reusa de un camino al otro (marcada con el número de búsqueda).
  private readonly gScore: Float64Array;
  private readonly cameFrom: Int32Array;
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private search = 0;

  constructor(
    readonly waypoints: readonly BotWaypoint[],
    private readonly cellM = 16,
  ) {
    const n = waypoints.length;
    this.px = new Float64Array(n);
    this.py = new Float64Array(n);
    this.pz = new Float64Array(n);
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = waypointPos(waypoints[i]!);
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      minX = Math.min(minX, x);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxZ = Math.max(maxZ, z);
    }
    this.minX = n > 0 ? minX : 0;
    this.minZ = n > 0 ? minZ : 0;
    this.cols = n > 0 ? Math.floor((maxX - minX) / cellM) + 1 : 1;
    this.rows = n > 0 ? Math.floor((maxZ - minZ) / cellM) + 1 : 1;
    for (let i = 0; i < n; i++) {
      const key = this.cellKey(this.cellOf(this.px[i]!, this.minX, this.cols), this.cellOf(this.pz[i]!, this.minZ, this.rows));
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    }
    this.linkStart = new Int32Array(n + 1);
    let total = 0;
    for (let i = 0; i < n; i++) {
      this.linkStart[i] = total;
      total += waypoints[i]!.links.length;
    }
    this.linkStart[n] = total;
    this.linkTo = new Int32Array(total);
    for (let i = 0; i < n; i++) this.linkTo.set(waypoints[i]!.links, this.linkStart[i]!);
    this.gScore = new Float64Array(n);
    this.cameFrom = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  get size(): number {
    return this.waypoints.length;
  }

  /** Posición (m) del punto `i`: centro del voxel, pies apoyados. */
  pos(i: number): [number, number, number] {
    return [this.px[i]!, this.py[i]!, this.pz[i]!];
  }

  /**
   * Los puntos más baratos de llegar desde (x, y, z) (m): distancia horizontal más el doble de la
   * diferencia de altura (otro piso), hasta `limit`, del más barato al más caro. Busca en celdas
   * cada vez más lejos hasta juntar los que pide.
   */
  ranked(x: number, y: number, z: number, limit = 8): RankedWaypoint[] {
    const n = this.waypoints.length;
    if (n === 0) return [];
    const found: RankedWaypoint[] = [];
    const cx = this.cellOf(x, this.minX, this.cols);
    const cz = this.cellOf(z, this.minZ, this.rows);
    const maxRing = Math.max(this.cols, this.rows);
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let i = cx - ring; i <= cx + ring; i++) {
        for (let j = cz - ring; j <= cz + ring; j++) {
          // Solo el borde del anillo (lo de adentro ya se miró).
          if (ring > 0 && i !== cx - ring && i !== cx + ring && j !== cz - ring && j !== cz + ring) continue;
          if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) continue;
          for (const w of this.cells.get(this.cellKey(i, j)) ?? []) {
            const wx = this.px[w]!;
            const wy = this.py[w]!;
            const wz = this.pz[w]!;
            found.push({ i: w, x: wx, y: wy, z: wz, cost: Math.hypot(wx - x, wz - z) + 2 * Math.abs(wy - y) });
          }
        }
      }
      // Lo que queda sin mirar está al menos a ring × cellM: si ya hay `limit` más cerca, listo.
      if (found.length >= limit) {
        found.sort((a, b) => a.cost - b.cost);
        if (found[limit - 1]!.cost <= ring * this.cellM) break;
      }
    }
    found.sort((a, b) => a.cost - b.cost);
    return found.slice(0, limit);
  }

  /** El punto más barato de llegar desde (x, y, z) (m), o -1 sin puntos. */
  nearest(x: number, y: number, z: number): number {
    return this.ranked(x, y, z, 1)[0]?.i ?? -1;
  }

  /** El mismo A* que `findPath`, con la memoria en arreglos (el grafo del mapa completo es grande). */
  findPath(from: number, to: number, blocked?: (a: number, b: number) => boolean): number[] | null {
    const n = this.waypoints.length;
    if (from === to && from >= 0 && from < n) return [from];
    if (from < 0 || to < 0 || from >= n || to >= n) return null;
    if (++this.search >= 0xffffffff) {
      this.search = 1;
      this.seen.fill(0);
      this.closed.fill(0);
    }
    const mark = this.search;
    const { px, py, pz, gScore, cameFrom, seen, closed, linkStart, linkTo } = this;
    const gx = px[to]!;
    const gy = py[to]!;
    const gz = pz[to]!;
    const open = new MinHeap();
    seen[from] = mark;
    gScore[from] = 0;
    cameFrom[from] = -1;
    open.push(from, Math.hypot(px[from]! - gx, py[from]! - gy, pz[from]! - gz));
    while (open.size > 0) {
      const current = open.pop();
      if (closed[current] === mark) continue;
      if (current === to) {
        const path = [to];
        for (let at = cameFrom[to]!; at >= 0; at = cameFrom[at]!) path.push(at);
        return path.reverse();
      }
      closed[current] = mark;
      const cx = px[current]!;
      const cy = py[current]!;
      const cz = pz[current]!;
      const base = gScore[current]!;
      for (let k = linkStart[current]!; k < linkStart[current + 1]!; k++) {
        const next = linkTo[k]!;
        if (closed[next] === mark || blocked?.(current, next)) continue;
        const nx = px[next]!;
        const ny = py[next]!;
        const nz = pz[next]!;
        const tentative = base + Math.hypot(nx - cx, ny - cy, nz - cz);
        if (seen[next] !== mark || tentative < gScore[next]!) {
          seen[next] = mark;
          gScore[next] = tentative;
          cameFrom[next] = current;
          open.push(next, tentative + Math.hypot(nx - gx, ny - gy, nz - gz));
        }
      }
    }
    return null;
  }

  private cellOf(v: number, min: number, count: number): number {
    return Math.min(count - 1, Math.max(0, Math.floor((v - min) / this.cellM)));
  }

  private cellKey(i: number, j: number): number {
    return j * this.cols + i;
  }
}
