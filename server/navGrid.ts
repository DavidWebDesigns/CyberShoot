import { BLOCK_LIQUID, BLOCK_SOLID } from '@cybershoot/shared/blocks';
import { CHUNK_SIZE, ROYALE_SPAWN_MAX_R_M, ROYALE_SPAWN_MIN_R_M, VOXEL_SIZE_M, ZONE_START_RADIUS_M } from '@cybershoot/shared/constants';
import type { BotWaypoint, MapDef, SpawnPoint } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { insideBoxes } from '@cybershoot/shared/playArea';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { NavGraph, yawTo } from './botNav';

// Grafo de caminos automático para el mapa completo (Último en pie, fase 11). El grafo hecho a
// mano (`botWaypoints`) cubre solo la bodega; afuera, el servidor arma uno a partir de los voxeles:
// una grilla de puntos sobre el piso de la superficie (el más bajo desde el suelo, sin subir a los
// techos), cada uno unido a sus vecinos si se camina derecho de uno a otro sin agua, sin huecos,
// sin escalones de más de un voxel y con lugar para el cuerpo. Se le suma el grafo de la bodega
// (con enlaces a los puntos cercanos) y se queda la parte conectada más grande: así cualquier
// camino que pida un bot existe. Se arma una vez por mapa (lo comparten las salas) y de él salen
// también los spawns al azar de Último en pie. Coordenadas de la grilla en voxeles.

/** Separación de la grilla (voxeles): un punto cada 4 m. */
const GRID_SPACING = 8;
/** Hasta cuántos voxeles sobre el suelo se busca piso (más arriba: techos y contenedores, no). */
const MAX_RISE = 12;
/** Alto libre para estar parado (voxeles: 1.8 m del cuerpo, redondeado). */
const CLEAR_HEIGHT = 4;
/** Medio ancho del cuerpo para ver si pasa (voxeles: 0.3 m más un poco). */
const BODY_HALF = 0.62;
/** Desnivel máximo entre dos puntos vecinos de la grilla (voxeles). */
const MAX_LINK_RISE = 4;
/** Si el punto de la grilla no sirve, se prueban estos corrimientos (en cuartos de la separación). */
const NUDGES: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];
/** Vecinos con los que se intenta unir cada punto (los demás lo hacen desde el otro lado). */
const NEIGHBORS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];
/** Los puntos del grafo de la bodega se unen a los de la grilla hasta esta distancia (voxeles). */
const EXTRA_LINK_RANGE = GRID_SPACING * 1.6;
/** Separación entre los spawns candidatos de Último en pie (m). */
const SPAWN_CELL_M = 24;

export interface SurfaceGraphOptions {
  /** Primera capa de aire del suelo (`groundLevel`): el piso más bajo que cuenta. */
  groundY: number;
  /** Solo puntos donde esto da true (voxeles), p. ej. dentro del primer círculo de la zona. */
  include?: (x: number, z: number) => boolean;
  /** Rectángulo de columnas (voxeles, [x0, x1) × [z0, z1)) que se mira; por defecto todo el mapa. */
  bounds?: { x0: number; z0: number; x1: number; z1: number };
  /** Grafo hecho a mano que se suma (la bodega). */
  extra?: readonly BotWaypoint[];
  spacing?: number;
}

/** Por id de bloque: 1 = sólido, 2 = líquido, 0 = ninguno. */
const CELL_FLAGS = new Uint8Array(BLOCK_SOLID.length);
for (let id = 0; id < CELL_FLAGS.length; id++) CELL_FLAGS[id] = BLOCK_SOLID[id] === 1 ? 1 : BLOCK_LIQUID[id] === 1 ? 2 : 0;

/**
 * Las capas que importan, columna por columna, como bits: `solid` desde y0 (un bit por capa) y
 * `liquid` igual. Leerlas así es mucho más rápido que preguntar voxel por voxel a la grilla.
 */
class ColumnMasks {
  readonly solid: Uint32Array;
  readonly liquid: Uint32Array;

  constructor(
    world: VoxelSource,
    readonly x0: number,
    readonly z0: number,
    readonly width: number,
    readonly depth: number,
    readonly y0: number,
    readonly layers: number,
  ) {
    this.solid = new Uint32Array(width * depth);
    this.liquid = new Uint32Array(width * depth);
    if (world instanceof VoxelGrid) this.fillFromChunks(world);
    else this.fillFromGet(world);
  }

  private fillFromGet(world: VoxelSource): void {
    for (let k = 0; k < this.layers; k++) {
      const y = this.y0 + k;
      const bit = 1 << k;
      for (let z = 0; z < this.depth; z++) {
        for (let x = 0; x < this.width; x++) {
          const id = world.get(this.x0 + x, y, this.z0 + z);
          const i = z * this.width + x;
          if (BLOCK_SOLID[id] === 1) this.solid[i]! |= bit;
          else if (BLOCK_LIQUID[id] === 1) this.liquid[i]! |= bit;
        }
      }
    }
  }

  /** Lo mismo leyendo las capas de los chunks directamente. */
  private fillFromChunks(grid: VoxelGrid): void {
    const S = CHUNK_SIZE;
    const { x0, z0, width, solid, liquid } = this;
    const xEnd = x0 + width;
    const zEnd = z0 + this.depth;
    // Capas ya vistas que no tienen nada sólido ni líquido (las uniformes de aire se comparten).
    const empty = new WeakSet<Uint8Array>();
    for (let k = 0; k < this.layers; k++) {
      const y = this.y0 + k;
      if (y < 0 || y >= grid.sizeY) continue;
      const bit = 1 << k;
      const cy = Math.floor(y / S);
      const ly = y - cy * S;
      for (let cz = Math.floor(z0 / S); cz * S < zEnd && cz < grid.chunksZ; cz++) {
        for (let cx = Math.floor(x0 / S); cx * S < xEnd && cx < grid.chunksX; cx++) {
          const chunk = grid.getChunkByIndex(grid.chunkIndex(cx, cy, cz));
          if (!chunk) continue;
          const layer = chunk.layers[ly]!;
          if (empty.has(layer)) continue;
          const xa = Math.max(x0, cx * S);
          const xb = Math.min(xEnd, cx * S + S);
          const za = Math.max(z0, cz * S);
          const zb = Math.min(zEnd, cz * S + S);
          let any = false;
          for (let z = za; z < zb; z++) {
            const row = (z - cz * S) * S - cx * S;
            const out = (z - z0) * width - x0;
            for (let x = xa; x < xb; x++) {
              const flags = CELL_FLAGS[layer[row + x]!]!;
              if (flags === 0) continue;
              any = true;
              if (flags === 1) solid[out + x]! |= bit;
              else liquid[out + x]! |= bit;
            }
          }
          if (!any && xa === cx * S && za === cz * S && xb === cx * S + S && zb === cz * S + S) empty.add(layer);
        }
      }
    }
  }

  /** Índice de la columna, o -1 si queda fuera del rectángulo. */
  index(x: number, z: number): number {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (lx < 0 || lz < 0 || lx >= this.width || lz >= this.depth) return -1;
    return lz * this.width + lx;
  }
}

/** Arma el grafo de la superficie (ver arriba). */
export function buildSurfaceGraph(world: VoxelSource, options: SurfaceGraphOptions): BotWaypoint[] {
  const spacing = options.spacing ?? GRID_SPACING;
  const half = spacing >> 1;
  const bounds = options.bounds ?? { x0: 0, z0: 0, x1: world.sizeX, z1: world.sizeZ };
  const bx0 = Math.max(0, Math.floor(bounds.x0));
  const bz0 = Math.max(0, Math.floor(bounds.z0));
  const bx1 = Math.min(world.sizeX, Math.ceil(bounds.x1));
  const bz1 = Math.min(world.sizeZ, Math.ceil(bounds.z1));
  // Capas desde el piso del escalón más bajo posible hasta el techo del cuerpo en el más alto.
  const y0 = options.groundY - 2;
  const layers = MAX_RISE + CLEAR_HEIGHT + 4;
  const masks = new ColumnMasks(world, bx0, bz0, Math.max(0, bx1 - bx0), Math.max(0, bz1 - bz0), y0, layers);
  const { solid: S, liquid: L } = masks;
  /** Bits de las capas [from, from + count) (las que caen fuera del rango no cuentan). */
  const span = (from: number, count: number): number => {
    let bits = 0;
    for (let y = from; y < from + count; y++) {
      const k = y - y0;
      if (k >= 0 && k < layers) bits |= 1 << k;
    }
    return bits;
  };
  const top = y0 + layers + 2;
  const bodyBits = new Uint32Array(top);
  const sideBits = new Uint32Array(top);
  const layerBit = new Uint32Array(top);
  for (let y = 0; y < top; y++) {
    bodyBits[y] = span(y, CLEAR_HEIGHT);
    sideBits[y] = span(y + 1, CLEAR_HEIGHT);
    layerBit[y] = span(y, 1);
  }
  /** Piso en (x, y - 1) y aire (no agua) en y. Fuera del rectángulo, nada. */
  const floorAt = (i: number, y: number): boolean => {
    if (i < 0 || y - 1 < y0 || y >= y0 + layers) return false;
    return (S[i]! & layerBit[y - 1]!) !== 0 && ((S[i]! | L[i]!) & layerBit[y]!) === 0;
  };
  /** Lugar para el cuerpo parado en y (con agua a la altura de las rodillas tampoco). */
  const clearAt = (i: number, y: number): boolean => i >= 0 && (S[i]! & bodyBits[y]!) === 0 && (L[i]! & layerBit[y + 1]!) === 0;
  /** Una columna al lado del cuerpo: puede tener un escalón (lo sube solo) pero nada más arriba. */
  const sideClear = (i: number, y: number): boolean => i >= 0 && (S[i]! & sideBits[y]!) === 0;
  /** Se puede estar parado en (x, y, z): piso, cuerpo libre y lugar alrededor. */
  const standable = (x: number, y: number, z: number): boolean => {
    const i = masks.index(x, z);
    if (!floorAt(i, y) || !clearAt(i, y)) return false;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) if ((dx !== 0 || dz !== 0) && !sideClear(masks.index(x + dx, z + dz), y)) return false;
    }
    return true;
  };
  const surface = (x: number, z: number): number => {
    for (let y = options.groundY; y <= options.groundY + MAX_RISE; y++) if (standable(x, y, z)) return y;
    return -1;
  };
  /**
   * ¿Se camina derecho de a a b (voxeles, pies)? A medio voxel por vez: el piso no sube ni baja
   * más de un voxel por paso, nunca hay agua ni hueco debajo, y el cuerpo entra entre las paredes
   * (bajo sus esquinas se admite un escalón).
   */
  const walkable = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean => {
    const dx = bx - ax;
    const dz = bz - az;
    const steps = Math.ceil(Math.hypot(dx, dz) * 2);
    let h = ay;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const fx = ax + 0.5 + dx * t;
      const fz = az + 0.5 + dz * t;
      const i = masks.index(Math.floor(fx), Math.floor(fz));
      let next = -1;
      if (floorAt(i, h)) next = h;
      else if (floorAt(i, h + 1)) next = h + 1;
      else if (floorAt(i, h - 1)) next = h - 1;
      if (next < 0 || !clearAt(i, next)) return false;
      const from = Math.max(next, h);
      const x0 = Math.floor(fx - BODY_HALF);
      const x1 = Math.floor(fx + BODY_HALF);
      const z0 = Math.floor(fz - BODY_HALF);
      const z1 = Math.floor(fz + BODY_HALF);
      if (!sideClear(masks.index(x0, z0), from) || !sideClear(masks.index(x1, z0), from)) return false;
      if (!sideClear(masks.index(x0, z1), from) || !sideClear(masks.index(x1, z1), from)) return false;
      h = next;
    }
    return h === by;
  };
  type P = { x: number; y: number; z: number };
  const walkableBoth = (p: P, q: P): boolean => walkable(p.x, p.y, p.z, q.x, q.y, q.z) && walkable(q.x, q.y, q.z, p.x, p.y, p.z);

  // Puntos de la grilla: el centro de cada celda de `spacing` dentro del rectángulo.
  const gx0 = Math.ceil((bx0 - half) / spacing);
  const gz0 = Math.ceil((bz0 - half) / spacing);
  const cols = Math.max(0, Math.floor((bx1 - 1 - half) / spacing) - gx0 + 1);
  const rows = Math.max(0, Math.floor((bz1 - 1 - half) / spacing) - gz0 + 1);
  const nodeAt = new Int32Array(cols * rows).fill(-1);
  const pos: P[] = [];
  const links: number[][] = [];
  const nudge = Math.max(1, Math.round(spacing / 4));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = (gx0 + c) * spacing + half;
      const cz = (gz0 + r) * spacing + half;
      if (options.include && !options.include(cx, cz)) continue;
      for (const [nx, nz] of NUDGES) {
        const x = cx + nx * nudge;
        const z = cz + nz * nudge;
        const y = surface(x, z);
        if (y < 0) continue;
        nodeAt[r * cols + c] = pos.length;
        pos.push({ x, y, z });
        links.push([]);
        break;
      }
    }
  }
  const link = (a: number, b: number): void => {
    if (a === b || links[a]!.includes(b)) return;
    links[a]!.push(b);
    links[b]!.push(a);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = nodeAt[r * cols + c]!;
      if (a < 0) continue;
      for (const [oc, or] of NEIGHBORS) {
        const nc = c + oc;
        const nr = r + or;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const b = nodeAt[nr * cols + nc]!;
        if (b < 0) continue;
        const p = pos[a]!;
        const q = pos[b]!;
        if (Math.abs(p.y - q.y) <= MAX_LINK_RISE && walkableBoth(p, q)) link(a, b);
      }
    }
  }

  // El grafo hecho a mano: sus enlaces tal cual y unos nuevos con los puntos de la grilla cercanos.
  const extra = options.extra ?? [];
  const base = pos.length;
  for (const w of extra) {
    pos.push({ ...w.pos });
    links.push([]);
  }
  extra.forEach((w, i) => {
    for (const j of w.links) link(base + i, base + j);
    const p = w.pos;
    const c0 = Math.max(0, Math.floor((p.x - EXTRA_LINK_RANGE - half) / spacing) - gx0);
    const c1 = Math.min(cols - 1, Math.ceil((p.x + EXTRA_LINK_RANGE - half) / spacing) - gx0);
    const r0 = Math.max(0, Math.floor((p.z - EXTRA_LINK_RANGE - half) / spacing) - gz0);
    const r1 = Math.min(rows - 1, Math.ceil((p.z + EXTRA_LINK_RANGE - half) / spacing) - gz0);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const b = nodeAt[r * cols + c]!;
        if (b < 0) continue;
        const q = pos[b]!;
        if (Math.hypot(q.x - p.x, q.z - p.z) > EXTRA_LINK_RANGE || Math.abs(q.y - p.y) > 2) continue;
        if (walkableBoth(p, q)) link(base + i, b);
      }
    }
  });

  return largestComponent(pos, links);
}

/** Solo la parte conectada más grande del grafo, con los índices renumerados. */
function largestComponent(pos: readonly { x: number; y: number; z: number }[], links: readonly number[][]): BotWaypoint[] {
  const component = new Int32Array(pos.length).fill(-1);
  let best = -1;
  let bestSize = 0;
  let id = 0;
  for (let start = 0; start < pos.length; start++) {
    if (component[start]! >= 0) continue;
    const stack = [start];
    component[start] = id;
    let size = 0;
    while (stack.length > 0) {
      const at = stack.pop()!;
      size++;
      for (const next of links[at]!) {
        if (component[next]! < 0) {
          component[next] = id;
          stack.push(next);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = id;
    }
    id++;
  }
  const remap = new Int32Array(pos.length).fill(-1);
  let n = 0;
  for (let i = 0; i < pos.length; i++) if (component[i] === best) remap[i] = n++;
  const out: BotWaypoint[] = [];
  for (let i = 0; i < pos.length; i++) {
    if (remap[i]! < 0) continue;
    out.push({ pos: { ...pos[i]! }, links: links[i]!.map((j) => remap[j]!).filter((j) => j >= 0) });
  }
  return out;
}

/** Lo que se arma una vez por mapa para Último en pie: el grafo de los bots y los spawns. */
export interface RoyaleNav {
  nav: NavGraph;
  spawns: SpawnPoint[];
  buildMs: number;
}

const royaleCache = new WeakMap<VoxelSource, Map<string, RoyaleNav>>();
const warehouseCache = new WeakMap<MapDef, NavGraph>();

/** El grafo hecho a mano del mapa (la bodega), para los modos rápidos. */
export function mapNav(map: MapDef): NavGraph {
  let nav = warehouseCache.get(map);
  if (!nav) {
    nav = new NavGraph(map.botWaypoints ?? []);
    warehouseCache.set(map, nav);
  }
  return nav;
}

/**
 * El grafo de la superficie dentro del primer círculo de la zona (más el de la bodega) y los
 * spawns al azar de Último en pie, armados una vez por mapa y grilla.
 */
export function royaleNav(map: MapDef, world: VoxelSource): RoyaleNav {
  let perMap = royaleCache.get(world);
  if (!perMap) {
    perMap = new Map();
    royaleCache.set(world, perMap);
  }
  const cached = perMap.get(map.id);
  if (cached) return cached;
  const start = performance.now();
  const V = VOXEL_SIZE_M;
  const cx = (map.size.x * V) / 2;
  const cz = (map.size.z * V) / 2;
  const reach = ZONE_START_RADIUS_M + 10;
  const reachVox = reach / V;
  const waypoints = buildSurfaceGraph(world, {
    groundY: map.groundLevel,
    include: (x, z) => Math.hypot((x + 0.5) * V - cx, (z + 0.5) * V - cz) <= reach,
    bounds: { x0: cx / V - reachVox, z0: cz / V - reachVox, x1: cx / V + reachVox, z1: cz / V + reachVox },
    extra: map.botWaypoints,
  });
  const nav = new NavGraph(waypoints);
  const result: RoyaleNav = { nav, spawns: royaleSpawns(map, nav, cx, cz), buildMs: performance.now() - start };
  perMap.set(map.id, result);
  return result;
}

/**
 * Spawns de Último en pie: puntos del grafo de la superficie (se llega caminando a todos) en un
 * anillo alrededor del centro, uno por celda de SPAWN_CELL_M, fuera de las zonas oscuras y
 * mirando hacia el centro. La sala elige entre ellos los más lejos de los demás.
 */
function royaleSpawns(map: MapDef, nav: NavGraph, cx: number, cz: number): SpawnPoint[] {
  const cells = new Set<string>();
  const spawns: SpawnPoint[] = [];
  for (let i = 0; i < nav.size; i++) {
    const w = nav.waypoints[i]!;
    const [x, , z] = nav.pos(i);
    const d = Math.hypot(x - cx, z - cz);
    if (d < ROYALE_SPAWN_MIN_R_M || d > ROYALE_SPAWN_MAX_R_M || w.pos.y < map.groundLevel) continue;
    if (insideBoxes(map.darkZones, w.pos.x, w.pos.y, w.pos.z) || insideBoxes(map.darkZones, w.pos.x, w.pos.y + 2, w.pos.z)) continue;
    const key = `${Math.floor(x / SPAWN_CELL_M)},${Math.floor(z / SPAWN_CELL_M)}`;
    if (cells.has(key)) continue;
    cells.add(key);
    spawns.push({ pos: { ...w.pos }, yaw: yawTo(x, z, cx, cz) });
  }
  return spawns;
}
