import { Block } from '../../blocks';
import { Random, valueNoise2 } from '../../random';
import type { VoxelGrid } from '../../voxelGrid';
import { box, voxelText, walls } from '../builders';
import type { Box3, MapLight, Vec3 } from '../mapDef';
import {
  BRIDGE,
  CANALS,
  CANAL_CROSSINGS,
  CANAL_WALL,
  G,
  PIPE_BRIDGE,
  ROADS,
  SEED,
  SMALL_WAREHOUSES,
  STAIRWELL_RUN,
  STAIRWELL_STEPS,
  SUB_CELL,
  SUB_CELLS,
  SUB_CHANNEL,
  SUB_COLLECTOR_LINES,
  SUB_FLOOR,
  SUB_LANE,
  SUB_STAIRWELLS,
  SUB_TOP,
  SUB_WATER_BOTTOM,
  SUB_WIDE,
  TUNNEL,
  WATER_TOP,
  WELL,
  COMPLEX,
  canalRect,
  expandRect,
  rectsOverlap,
  stairwellHole,
  stairwellShelter,
  type Canal,
  type Rect,
  type Stairwell,
} from './layout';
import { BASEMENT_CORRIDOR, BASEMENT_FLOOR, COLD_ROOM } from './warehouse';

// Subnivel del complejo industrial (docs/mapa.md): un laberinto de drenaje 4 m bajo todo el mapa.
//
// - El mapa se divide en celdas de 16 m (SUB_CELL). Cada celda tiene un nodo en el medio y se
//   une a sus vecinas con pasillos de 3 m: un árbol al azar (laberinto con callejones sin salida)
//   más algunos atajos que cierran vueltas.
// - Cinco filas y cinco columnas son galerías colectoras: más anchas, con un canal de agua en el
//   medio y rejas para cruzarlo. Algunas celdas son salas con pilares y cajas.
// - Por zonas no hay ninguna luz (visión nocturna). El resto tiene la luz ambiental del mapa.
// - Se entra por escaleras con kiosco, por alcantarillas con escalera de mano, por bocas de desagüe
//   en los canales, por el túnel del pozo y por el sótano de la bodega.
//
// El subnivel no cruza los canales (llegan hasta el fondo): cada franja entre canales tiene su
// parte del laberinto, y se pasa de una a otra nadando de una boca de desagüe a la de enfrente.
// La roca del subnivel es una capa uniforme (buildTerrain): solo los pasillos ocupan memoria.

const N = SUB_CELLS;
const LINE = new Set(SUB_COLLECTOR_LINES);
/** Probabilidad de abrir un atajo entre dos celdas ya unidas (vueltas en el laberinto). */
const SHORTCUT_CHANCE = 0.1;
/** Una sala cada ~6 × 6 celdas. */
const ROOM_BLOCK = 6;
const ROOM_CHANCE = 0.85;
/** Margen de la sala dentro de su celda (la sala mide 24 × 24 voxeles). */
const ROOM_INSET = 4;
/** Fracción aproximada de celdas sin ninguna luz (por manchones, con ruido). */
const DARK_NOISE_CELL = 4;
const DARK_THRESHOLD = 0.6;
/** Cada cuántas celdas se intenta una boca de desagüe a lo largo de cada canal. */
const OUTLET_EVERY = 6;
/** Escalones que sube una boca de desagüe: se abre justo sobre el agua del canal (como el túnel). */
const OUTLET_RISE = WATER_TOP - SUB_FLOOR;
/** Bocas de desagüe y conexiones: 2 voxeles de descanso arriba + la pared que atraviesan. */
const PASSAGE_LANDING = 4;
/** Cada cuántas celdas hay una alcantarilla a lo largo de los caminos. */
const MANHOLE_EVERY = 5;

export const subCellIndex = (i: number, j: number): number => j * N + i;

export function subCellRect(i: number, j: number): Rect {
  return { x0: i * SUB_CELL, z0: j * SUB_CELL, x1: (i + 1) * SUB_CELL, z1: (j + 1) * SUB_CELL };
}

/** Celda de una galería colectora a lo largo de x (fila) o de z (columna). */
export const isCollectorRow = (j: number): boolean => LINE.has(j);
export const isCollectorCol = (i: number): boolean => LINE.has(i);
const isWide = (i: number, j: number): boolean => isCollectorRow(j) || isCollectorCol(i);

/** Nodo de la celda: el cruce de sus pasillos (más ancho en las galerías). */
export function subNodeRect(i: number, j: number): Rect {
  const band = isWide(i, j) ? SUB_WIDE : SUB_LANE;
  const x = i * SUB_CELL;
  const z = j * SUB_CELL;
  return { x0: x + band.a, x1: x + band.b, z0: z + band.a, z1: z + band.b };
}

/** Lo que el subnivel no cruza: canales con sus paredes, el pozo, el túnel y el sótano de la bodega. */
export const SUB_OBSTACLES: readonly Rect[] = [
  ...CANALS.map((c) => canalRect(c, CANAL_WALL + 2)),
  { x0: WELL.x - WELL.r - 4, x1: WELL.x + WELL.r + 4, z0: WELL.z - WELL.r - 4, z1: WELL.z + WELL.r + 4 },
  ...TUNNEL.map((t) => expandRect(t, 3)),
  expandRect({ x0: BASEMENT_CORRIDOR.x0 - 4, x1: COLD_ROOM.x1, z0: COLD_ROOM.z0, z1: COLD_ROOM.z1 }, 3),
];

/** Pasaje de conexión fuera de las celdas: del borde de un nodo hasta el agua, el túnel o el sótano. */
export interface SubPassage {
  kind: 'outlet' | 'tunnel' | 'basement';
  /** Eje del recorrido. */
  axis: 'x' | 'z';
  /** Borde del nodo donde arranca (piso SUB_FLOOR) y primera coordenada del destino. */
  near: number;
  far: number;
  /** Banda transversal [b0, b1). */
  b0: number;
  b1: number;
  /** Voxeles que sube al final (0 = todo al mismo nivel). */
  rise: number;
  /** Celda del laberinto de la que sale. */
  i: number;
  j: number;
  /** Canal al que desagua (bocas de desagüe). */
  canal?: Canal;
}

/** Alcantarilla: hueco de 2 × 2 en (x, z) con escalera de mano en su lado oeste. */
export interface Manhole {
  x: number;
  z: number;
  i: number;
  j: number;
}

export interface SubPlan {
  /** 1 si la celda tiene laberinto. */
  included: Uint8Array;
  /** Pasillo de la celda (i, j) a la (i + 1, j) y a la (i, j + 1). */
  edgeE: Uint8Array;
  edgeN: Uint8Array;
  /** 1 si la celda es una sala; 1 si está a oscuras. */
  room: Uint8Array;
  dark: Uint8Array;
  /** Parte del laberinto a la que pertenece cada celda (las franjas entre canales y bolsillos). */
  component: Int32Array;
  stairwells: readonly Stairwell[];
  manholes: Manhole[];
  passages: SubPassage[];
}

// ── Plan ────────────────────────────────────────────────────────────

function planIncluded(): Uint8Array {
  const included = new Uint8Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const rect = expandRect(subCellRect(i, j), 2);
      if (!SUB_OBSTACLES.some((o) => rectsOverlap(rect, o))) included[subCellIndex(i, j)] = 1;
    }
  return included;
}

class UnionFind {
  private readonly parent: Int32Array;
  constructor(size: number) {
    this.parent = new Int32Array(size).map((_, i) => i);
  }
  find(a: number): number {
    while (this.parent[a] !== a) {
      this.parent[a] = this.parent[this.parent[a]!]!;
      a = this.parent[a]!;
    }
    return a;
  }
  union(a: number, b: number): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent[ra] = rb;
    return true;
  }
}

/** Laberinto: Kruskal al azar (árbol) con las galerías forzadas y algunos atajos que cierran vueltas. */
function planEdges(included: Uint8Array, rng: Random): { edgeE: Uint8Array; edgeN: Uint8Array } {
  const edgeE = new Uint8Array(N * N);
  const edgeN = new Uint8Array(N * N);
  const blockedN = new Set(SUB_STAIRWELLS.map((s) => subCellIndex(s.i, s.j))); // ahí baja la escalera
  const sets = new UnionFind(N * N);
  const candidates: [number, 'E' | 'N'][] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const c = subCellIndex(i, j);
      if (!included[c]) continue;
      if (i + 1 < N && included[subCellIndex(i + 1, j)]) {
        if (isCollectorRow(j)) {
          edgeE[c] = 1;
          sets.union(c, subCellIndex(i + 1, j));
        } else candidates.push([c, 'E']);
      }
      if (j + 1 < N && included[subCellIndex(i, j + 1)] && !blockedN.has(c)) {
        if (isCollectorCol(i)) {
          edgeN[c] = 1;
          sets.union(c, subCellIndex(i, j + 1));
        } else candidates.push([c, 'N']);
      }
    }
  for (let k = candidates.length - 1; k > 0; k--) {
    const r = Math.floor(rng.next() * (k + 1));
    [candidates[k], candidates[r]] = [candidates[r]!, candidates[k]!];
  }
  for (const [c, dir] of candidates) {
    const other = dir === 'E' ? c + 1 : c + N;
    if (sets.union(c, other) || rng.chance(SHORTCUT_CHANCE)) (dir === 'E' ? edgeE : edgeN)[c] = 1;
  }
  return { edgeE, edgeN };
}

function planComponents(included: Uint8Array, edgeE: Uint8Array, edgeN: Uint8Array): Int32Array {
  const component = new Int32Array(N * N).fill(-1);
  let next = 0;
  for (let start = 0; start < N * N; start++) {
    if (!included[start] || component[start] !== -1) continue;
    const stack = [start];
    component[start] = next;
    while (stack.length > 0) {
      const c = stack.pop()!;
      const i = c % N;
      const neighbors: number[] = [];
      if (edgeE[c]) neighbors.push(c + 1);
      if (i > 0 && edgeE[c - 1]) neighbors.push(c - 1);
      if (edgeN[c]) neighbors.push(c + N);
      if (c >= N && edgeN[c - N]) neighbors.push(c - N);
      for (const n of neighbors) {
        if (component[n] !== -1) continue;
        component[n] = next;
        stack.push(n);
      }
    }
    next++;
  }
  return component;
}

/** Celdas donde baja una escalera de acceso (su nodo y la celda al norte, donde empieza el hueco). */
function stairwellCells(): Set<number> {
  const cells = new Set<number>();
  for (const s of SUB_STAIRWELLS) {
    cells.add(subCellIndex(s.i, s.j));
    cells.add(subCellIndex(s.i, s.j + 1));
  }
  return cells;
}

/** Partes del nodo donde se puede pisar (sin el agua de las galerías). */
function nodeFloorBlocked(i: number, j: number, x: number, z: number): boolean {
  const cx = x - i * SUB_CELL;
  const cz = z - j * SUB_CELL;
  if (isCollectorRow(j) && cz >= SUB_CHANNEL.a - 1 && cz < SUB_CHANNEL.b + 1) return true;
  if (isCollectorCol(i) && cx >= SUB_CHANNEL.a - 1 && cx < SUB_CHANNEL.b + 1) return true;
  return false;
}

/** Busca un hueco de 2 × 2 en el piso del nodo; con `allowed`, su marco (1 voxel más) queda adentro. */
function findManholeSpot(i: number, j: number, allowed?: Rect): Manhole | undefined {
  const node = subNodeRect(i, j);
  for (let z = node.z0; z <= node.z1 - 2; z++)
    for (let x = node.x0; x <= node.x1 - 2; x++) {
      let ok = true;
      for (let dz = 0; dz < 2 && ok; dz++) for (let dx = 0; dx < 2 && ok; dx++) if (nodeFloorBlocked(i, j, x + dx, z + dz)) ok = false;
      if (!ok) continue;
      if (allowed && !(x - 1 >= allowed.x0 && x + 3 <= allowed.x1 && z - 1 >= allowed.z0 && z + 3 <= allowed.z1)) continue;
      return { x, z, i, j };
    }
  return undefined;
}

/** Alcantarillas: a lo largo de los caminos y algunas escondidas (bodegas pequeñas, torre de agua). */
function planManholes(included: Uint8Array): Manhole[] {
  const taken = stairwellCells();
  const manholes: Manhole[] = [];
  const fenceLines = (x: number, z: number): boolean =>
    Math.min(Math.abs(x - COMPLEX.x0), Math.abs(x - COMPLEX.x1)) < 8 || Math.min(Math.abs(z - COMPLEX.z0), Math.abs(z - COMPLEX.z1)) < 8;
  const add = (i: number, j: number, allowed?: Rect): void => {
    const c = subCellIndex(i, j);
    if (i < 0 || j < 0 || i >= N || j >= N || !included[c] || taken.has(c)) return;
    const spot = findManholeSpot(i, j, allowed);
    if (!spot || fenceLines(spot.x, spot.z)) return;
    taken.add(c);
    manholes.push(spot);
  };
  for (const road of ROADS) {
    if (road.axis === 'z') {
      const i = Math.floor((road.x0 + road.x1) / 2 / SUB_CELL);
      for (let j = Math.ceil(road.z0 / SUB_CELL); j < Math.floor(road.z1 / SUB_CELL); j++)
        if (j % MANHOLE_EVERY === 2) add(i, j, expandRect(road, -1));
    } else {
      const j = Math.floor((road.z0 + road.z1) / 2 / SUB_CELL);
      for (let i = Math.ceil(road.x0 / SUB_CELL); i < Math.floor(road.x1 / SUB_CELL); i++)
        if (i % MANHOLE_EVERY === 2) add(i, j, expandRect(road, -1));
    }
  }
  // Trampillas escondidas dentro de las tres bodegas pequeñas y junto a la base de la torre de agua.
  for (const w of SMALL_WAREHOUSES) {
    const i = Math.floor((w.x0 + w.x1) / 2 / SUB_CELL);
    const j = Math.floor((w.z0 + w.z1) / 2 / SUB_CELL);
    add(i, j, expandRect(w, -2));
  }
  add(31, 36, { x0: 996, x1: 1016, z0: 1158, z1: 1168 });
  return manholes;
}

/** Tramos del canal `canal` donde no van bocas de desagüe (puentes, pasarelas, túnel, repisas). */
function outletBlocked(canal: Canal, v0: number, v1: number): boolean {
  const near = (a0: number, a1: number, margin: number): boolean => v0 < a1 + margin && a0 - margin < v1;
  if (CANAL_CROSSINGS.some((c) => c.canal === canal && near(c.v0, c.v1, 16))) return true;
  if (canal.id === 'principal' && (near(BRIDGE.z0, BRIDGE.z1, 30) || near(PIPE_BRIDGE.z0, PIPE_BRIDGE.z1, 16))) return true;
  return false;
}

function passageRect(p: SubPassage): Rect {
  const t0 = Math.min(p.near, p.far);
  const t1 = Math.max(p.near, p.far);
  return p.axis === 'x' ? { x0: t0, x1: t1, z0: p.b0, z1: p.b1 } : { x0: p.b0, x1: p.b1, z0: t0, z1: t1 };
}

/** Bocas de desagüe: de la celda más cercana a cada lado de cada canal, cada OUTLET_EVERY celdas. */
function planOutlets(included: Uint8Array): SubPassage[] {
  const outlets: SubPassage[] = [];
  CANALS.forEach((canal, canalIndex) => {
    const others = SUB_OBSTACLES.filter((_, k) => k !== canalIndex);
    // Recorrido perpendicular al canal: si el canal corre en z, la boca va en x.
    const axis: 'x' | 'z' = canal.axis === 'z' ? 'x' : 'z';
    for (let t = 0; t < N; t++) {
      if (t % OUTLET_EVERY !== 3 && !LINE.has(t)) continue;
      for (const side of [-1, 1] as const) {
        // Primera celda con laberinto saliendo del canal hacia `side`.
        const start = side < 0 ? Math.floor((canal.a0 - CANAL_WALL - 1) / SUB_CELL) : Math.floor((canal.a1 + CANAL_WALL) / SUB_CELL);
        let u = -1;
        for (let k = 0; k < 4; k++) {
          const cand = start + side * k;
          if (cand < 0 || cand >= N) break;
          const [ci, cj] = axis === 'x' ? [cand, t] : [t, cand];
          if (included[subCellIndex(ci, cj)]) {
            u = cand;
            break;
          }
        }
        if (u < 0) continue;
        const [i, j] = axis === 'x' ? [u, t] : [t, u];
        const node = subNodeRect(i, j);
        // Si la galería corre en el mismo eje que la boca, la boca sale por su vereda (no por el agua).
        const alongChannel = axis === 'x' ? isCollectorRow(j) : isCollectorCol(i);
        const base = t * SUB_CELL;
        const band = alongChannel ? { a: SUB_WIDE.a, b: SUB_CHANNEL.a } : SUB_CHANNEL;
        const nodeLow = axis === 'x' ? node.x0 : node.z0;
        const nodeHigh = axis === 'x' ? node.x1 : node.z1;
        const outlet: SubPassage = {
          kind: 'outlet',
          axis,
          near: side < 0 ? nodeHigh : nodeLow,
          far: side < 0 ? canal.a0 : canal.a1,
          b0: base + band.a,
          b1: base + band.b,
          rise: OUTLET_RISE,
          i,
          j,
          canal,
        };
        const len = Math.abs(outlet.far - outlet.near);
        if (len < PASSAGE_LANDING + 2 * outlet.rise + 2 || len > 3 * SUB_CELL) continue;
        if (outletBlocked(canal, outlet.b0, outlet.b1)) continue;
        const rect = expandRect(passageRect(outlet), 1);
        if (others.some((o) => rectsOverlap(rect, o))) continue;
        outlets.push(outlet);
      }
    }
  });
  return outlets;
}

/** El laberinto se une al túnel del pozo (galería de la fila 31) y al sótano de la bodega. */
function planConnectors(included: Uint8Array): SubPassage[] {
  const row = 31;
  const z = row * SUB_CELL;
  const connectors: SubPassage[] = [
    // Al túnel de drenaje: por la vereda sur de la galería, subiendo al piso del túnel.
    { kind: 'tunnel', axis: 'x', near: subNodeRect(35, row).x1, far: TUNNEL[1]!.x0, b0: z + SUB_WIDE.a, b1: z + SUB_CHANNEL.a, rise: OUTLET_RISE, i: 35, j: row },
    // Al pasillo del sótano, a su mismo nivel, en dos lugares.
    ...[29, 32].map(
      (i): SubPassage => ({
        kind: 'basement',
        axis: 'z',
        near: subNodeRect(i, row).z1,
        far: BASEMENT_CORRIDOR.z0,
        b0: i * SUB_CELL + SUB_LANE.a,
        b1: i * SUB_CELL + SUB_LANE.b,
        rise: BASEMENT_FLOOR + 1 - SUB_FLOOR,
        i,
        j: row,
      }),
    ),
  ];
  for (const c of connectors) if (!included[subCellIndex(c.i, c.j)]) throw new Error(`Conexión del subnivel sin laberinto en (${c.i}, ${c.j})`);
  return connectors;
}

function planRooms(included: Uint8Array, reserved: Set<number>, rng: Random): Uint8Array {
  const room = new Uint8Array(N * N);
  for (let bj = 0; bj < N; bj += ROOM_BLOCK)
    for (let bi = 0; bi < N; bi += ROOM_BLOCK) {
      const options: number[] = [];
      for (let j = bj; j < Math.min(N, bj + ROOM_BLOCK); j++)
        for (let i = bi; i < Math.min(N, bi + ROOM_BLOCK); i++) {
          const c = subCellIndex(i, j);
          if (included[c] && !isWide(i, j) && !reserved.has(c)) options.push(c);
        }
      if (options.length > 0 && rng.chance(ROOM_CHANCE)) room[rng.pick(options)] = 1;
    }
  return room;
}

function planSub(): SubPlan {
  const rng = new Random(SEED + 101);
  const included = planIncluded();
  for (const s of SUB_STAIRWELLS) {
    if (isWide(s.i, s.j) || isWide(s.i, s.j + 1)) throw new Error(`Escalera de acceso sobre una galería en (${s.i}, ${s.j})`);
    if (!included[subCellIndex(s.i, s.j)] || !included[subCellIndex(s.i, s.j + 1)])
      throw new Error(`Escalera de acceso sin laberinto en (${s.i}, ${s.j})`);
  }
  const { edgeE, edgeN } = planEdges(included, rng);
  const manholes = planManholes(included);
  const passages = [...planOutlets(included), ...planConnectors(included)];
  // Celdas con entradas: siempre con luz y sin sala encima.
  const entranceCells = stairwellCells();
  for (const m of manholes) entranceCells.add(subCellIndex(m.i, m.j));
  for (const p of passages) if (p.kind !== 'outlet') entranceCells.add(subCellIndex(p.i, p.j));
  const room = planRooms(included, entranceCells, rng);
  const dark = new Uint8Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const c = subCellIndex(i, j);
      if (included[c] && !entranceCells.has(c) && valueNoise2(i, j, DARK_NOISE_CELL, SEED + 44) > DARK_THRESHOLD) dark[c] = 1;
    }
  return { included, edgeE, edgeN, room, dark, component: planComponents(included, edgeE, edgeN), stairwells: SUB_STAIRWELLS, manholes, passages };
}

export const SUB_PLAN: SubPlan = planSub();

// ── Zonas oscuras, agua, luces y puntos ─────────────────────────────

/** Celdas a oscuras, unidas en tiras por fila (y de SUB_WATER_BOTTOM a SUB_TOP, sin tocar la superficie). */
export function subDarkZones(): Box3[] {
  const zones: Box3[] = [];
  for (let j = 0; j < N; j++) {
    let i = 0;
    while (i < N) {
      if (!SUB_PLAN.dark[subCellIndex(i, j)]) {
        i++;
        continue;
      }
      const i0 = i;
      while (i < N && SUB_PLAN.dark[subCellIndex(i, j)]) i++;
      zones.push({ min: { x: i0 * SUB_CELL, y: SUB_WATER_BOTTOM, z: j * SUB_CELL }, max: { x: i * SUB_CELL, y: SUB_TOP + 1, z: (j + 1) * SUB_CELL } });
    }
  }
  return zones;
}

/** Tramos de canal de agua de las galerías: uno por pasillo de galería. */
function channelRects(): Rect[] {
  const rects: Rect[] = [];
  const { edgeE, edgeN } = SUB_PLAN;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const c = subCellIndex(i, j);
      const x = i * SUB_CELL;
      const z = j * SUB_CELL;
      if (edgeE[c] && isCollectorRow(j)) rects.push({ x0: x + SUB_WIDE.a, x1: x + SUB_CELL + SUB_WIDE.b, z0: z + SUB_CHANNEL.a, z1: z + SUB_CHANNEL.b });
      if (edgeN[c] && isCollectorCol(i)) rects.push({ x0: x + SUB_CHANNEL.a, x1: x + SUB_CHANNEL.b, z0: z + SUB_WIDE.a, z1: z + SUB_CELL + SUB_WIDE.b });
    }
  return rects;
}

export function subWater(): Box3[] {
  return channelRects().map((r) => ({ min: { x: r.x0, y: SUB_WATER_BOTTOM, z: r.z0 }, max: { x: r.x1, y: SUB_FLOOR, z: r.z1 } }));
}

/** Luz de cada escalera de acceso (la lámpara bajo el techo del kiosco). */
export function subLights(): MapLight[] {
  return SUB_STAIRWELLS.map((s) => {
    const hole = stairwellHole(s);
    return { pos: { x: (hole.x0 + hole.x1) >> 1, y: G + 1, z: (hole.z0 + hole.z1) >> 1 }, level: 12, tint: 'acid' };
  });
}

/** Salas en orden (para repartir armas y botiquines). */
function rooms(): { i: number; j: number }[] {
  const list: { i: number; j: number }[] = [];
  for (let c = 0; c < N * N; c++) if (SUB_PLAN.room[c]) list.push({ i: c % N, j: Math.floor(c / N) });
  return list;
}

/** Armas en una de cada `every` salas, en el pasillo norte de la sala (a nivel del piso). */
export function subWeaponPoints(every: number, avoid: readonly Vec3[], minDist: number): Vec3[] {
  return pickRoomPoints(every, 0, 16, 25, avoid, minDist);
}

/** Botiquines en otras salas, en el pasillo este de la sala. */
export function subMedkitPoints(every: number, avoid: readonly Vec3[], minDist: number): Vec3[] {
  return pickRoomPoints(every, Math.floor(every / 2), 25, 16, avoid, minDist);
}

function pickRoomPoints(every: number, offset: number, dx: number, dz: number, avoid: readonly Vec3[], minDist: number): Vec3[] {
  const points: Vec3[] = [];
  rooms().forEach((r, k) => {
    if (k % every !== offset) return;
    const p = { x: r.i * SUB_CELL + dx, y: SUB_FLOOR, z: r.j * SUB_CELL + dz };
    if (avoid.every((a) => Math.hypot(a.x - p.x, a.z - p.z) >= minDist)) points.push(p);
  });
  return points;
}

// ── Construcción ────────────────────────────────────────────────────

/** Caja en coordenadas del recorrido: `t` a lo largo de `axis`, `b` de través. */
function boxAlong(g: VoxelGrid, axis: 'x' | 'z', t0: number, t1: number, b0: number, b1: number, y0: number, y1: number, id: number): void {
  if (axis === 'x') box(g, t0, y0, b0, t1, y1, b1, id);
  else box(g, b0, y0, t0, b1, y1, t1, id);
}

export function buildUnderground(g: VoxelGrid): void {
  const { included, edgeE, edgeN, room } = SUB_PLAN;
  const rng = new Random(SEED + 202);

  // Salas tecnológicas: paredes de panel antes de tallar el aire.
  for (let c = 0; c < N * N; c++) {
    if (!room[c] || c % 2) continue;
    const x = (c % N) * SUB_CELL;
    const z = Math.floor(c / N) * SUB_CELL;
    walls(g, x + ROOM_INSET - 1, SUB_FLOOR, z + ROOM_INSET - 1, x + SUB_CELL - ROOM_INSET + 1, SUB_TOP, z + SUB_CELL - ROOM_INSET + 1, Block.TECH_WALL);
  }

  // Aire: nodos, pasillos y salas.
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const c = subCellIndex(i, j);
      if (!included[c]) continue;
      const node = subNodeRect(i, j);
      box(g, node.x0, SUB_FLOOR, node.z0, node.x1, SUB_TOP, node.z1, Block.AIR);
      if (edgeE[c]) {
        const band = isCollectorRow(j) ? SUB_WIDE : SUB_LANE;
        box(g, node.x1, SUB_FLOOR, j * SUB_CELL + band.a, (i + 1) * SUB_CELL + band.b, SUB_TOP, j * SUB_CELL + band.b, Block.AIR);
      }
      if (edgeN[c]) {
        const band = isCollectorCol(i) ? SUB_WIDE : SUB_LANE;
        box(g, i * SUB_CELL + band.a, SUB_FLOOR, node.z1, i * SUB_CELL + band.b, SUB_TOP, (j + 1) * SUB_CELL + band.b, Block.AIR);
      }
      if (room[c]) buildRoom(g, i, j, c % 2 === 0, rng);
    }

  // Galerías: canal de agua con borde de concreto, caños en lo alto y rejas para cruzar.
  for (const r of channelRects()) {
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    box(g, r.x0 - (alongX ? 0 : 1), 0, r.z0 - (alongX ? 1 : 0), r.x1 + (alongX ? 0 : 1), SUB_FLOOR, r.z1 + (alongX ? 1 : 0), Block.CONCRETE_DARK);
    box(g, r.x0, SUB_WATER_BOTTOM, r.z0, r.x1, SUB_FLOOR, r.z1, Block.WATER);
    const wideA = SUB_WIDE.a - SUB_CHANNEL.a;
    const wideB = SUB_WIDE.b - SUB_CHANNEL.b;
    if (alongX) {
      box(g, r.x0, SUB_TOP - 1, r.z0 + wideA, r.x1, SUB_TOP, r.z0 + wideA + 1, Block.PIPE);
      box(g, r.x0, SUB_TOP - 1, r.z1 + wideB - 1, r.x1, SUB_TOP, r.z1 + wideB, Block.PIPE);
    } else {
      box(g, r.x0 + wideA, SUB_TOP - 1, r.z0, r.x0 + wideA + 1, SUB_TOP, r.z1, Block.PIPE);
      box(g, r.x1 + wideB - 1, SUB_TOP - 1, r.z0, r.x1 + wideB, SUB_TOP, r.z1, Block.PIPE);
    }
  }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      if (!included[subCellIndex(i, j)]) continue;
      const x = i * SUB_CELL;
      const z = j * SUB_CELL;
      if (isCollectorRow(j)) box(g, x + SUB_LANE.a, SUB_FLOOR - 1, z + SUB_CHANNEL.a, x + SUB_LANE.b, SUB_FLOOR, z + SUB_CHANNEL.b, Block.GRATE);
      if (isCollectorCol(i)) box(g, x + SUB_CHANNEL.a, SUB_FLOOR - 1, z + SUB_LANE.a, x + SUB_CHANNEL.b, SUB_FLOOR, z + SUB_LANE.b, Block.GRATE);
    }

  for (const p of SUB_PLAN.passages) buildPassage(g, p);
  for (const s of SUB_PLAN.stairwells) buildStairwell(g, s);
  for (const m of SUB_PLAN.manholes) buildManhole(g, m);
}

/** Sala de 24 × 24 con cuatro pilares y cajas en las esquinas; la mitad con piso y paredes de panel. */
function buildRoom(g: VoxelGrid, i: number, j: number, tech: boolean, rng: Random): void {
  const x = i * SUB_CELL;
  const z = j * SUB_CELL;
  const a = ROOM_INSET;
  const b = SUB_CELL - ROOM_INSET;
  box(g, x + a, SUB_FLOOR, z + a, x + b, SUB_TOP, z + b, Block.AIR);
  if (tech) box(g, x + a, SUB_FLOOR - 1, z + a, x + b, SUB_FLOOR, z + b, Block.TECH_FLOOR);
  for (const px of [8, 22]) for (const pz of [8, 22]) box(g, x + px, SUB_FLOOR, z + pz, x + px + 2, SUB_TOP, z + pz + 2, Block.CONCRETE_MID);
  // Cajas en las esquinas (lejos de los pasillos y de los puntos de armas y botiquines).
  for (const [cx, cz] of [
    [a + 1, a + 1],
    [b - 4, a + 1],
    [a + 1, b - 4],
    [b - 4, b - 4],
  ] as const) {
    if (!rng.chance(0.6)) continue;
    const size = rng.int(2, 3);
    box(g, x + cx, SUB_FLOOR, z + cz, x + cx + size, SUB_FLOOR + rng.int(2, 3), z + cz + size, rng.chance(0.5) ? Block.CRATE : Block.CRATE_DARK);
  }
}

/**
 * Pasaje: tramo plano al nivel del subnivel desde el nodo; si sube, escalones de 1 voxel cada 2 y un
 * descanso de PASSAGE_LANDING que atraviesa la pared del destino.
 */
function buildPassage(g: VoxelGrid, p: SubPassage): void {
  const dir = Math.sign(p.far - p.near);
  const len = Math.abs(p.far - p.near);
  const span = (d0: number, d1: number): [number, number] => (dir > 0 ? [p.near + d0, p.near + d1] : [p.near - d1, p.near - d0]);
  const carve = (d0: number, d1: number, floor: number, top: number): void => {
    const [t0, t1] = span(d0, d1);
    boxAlong(g, p.axis, t0, t1, p.b0, p.b1, floor, top, Block.AIR);
  };
  if (p.rise === 0) {
    carve(0, len, SUB_FLOOR, SUB_TOP);
    return;
  }
  const stairsStart = len - PASSAGE_LANDING - 2 * p.rise;
  carve(0, stairsStart, SUB_FLOOR, SUB_TOP);
  for (let k = 0; k < p.rise; k++) {
    const d0 = stairsStart + 2 * k;
    const [t0, t1] = span(d0, d0 + 2);
    boxAlong(g, p.axis, t0, t1, p.b0, p.b1, SUB_FLOOR - 1, SUB_FLOOR + k + 1, Block.CONCRETE_LIGHT);
    carve(d0, d0 + 2, SUB_FLOOR + k + 1, SUB_TOP + 1);
  }
  const top = SUB_FLOOR + p.rise;
  carve(len - PASSAGE_LANDING, len, top, top + 4);
}

/** Escalera de acceso: kiosco con techo, lámpara y letrero; los escalones bajan hacia el sur. */
function buildStairwell(g: VoxelGrid, s: Stairwell): void {
  const hole = stairwellHole(s);
  const shelter = stairwellShelter(s);
  for (let k = 0; k < STAIRWELL_STEPS; k++) {
    const z1 = hole.z1 - k * STAIRWELL_RUN;
    const z0 = z1 - STAIRWELL_RUN;
    const floor = G - 1 - k; // primera capa de aire sobre el escalón
    box(g, hole.x0, floor - 1, z0, hole.x1, floor, z1, Block.CONCRETE_LIGHT);
    box(g, hole.x0, floor, z0, hole.x1, G + 6, z1, Block.AIR);
  }
  const roof = G + 6;
  box(g, shelter.x0, G, shelter.z0, shelter.x0 + 1, roof, shelter.z1, Block.CONCRETE_MID);
  box(g, shelter.x1 - 1, G, shelter.z0, shelter.x1, roof, shelter.z1, Block.CONCRETE_MID);
  box(g, shelter.x0, G, shelter.z0, shelter.x1, roof, shelter.z0 + 1, Block.CONCRETE_MID);
  box(g, shelter.x0, roof, shelter.z0, shelter.x1, roof + 1, shelter.z1, Block.ROOF);
  box(g, shelter.x0, roof, shelter.z1 - 1, shelter.x1, roof + 1, shelter.z1, Block.NEON_ACID);
  const cx = (hole.x0 + hole.x1) >> 1;
  g.set(cx, roof - 1, (hole.z0 + hole.z1) >> 1, Block.LAMP_COLD);
  // Letrero sobre el techo, mirando al norte (por donde se entra).
  box(g, cx - 7, roof + 1, shelter.z1 - 1, cx + 7, roof + 8, shelter.z1, Block.METAL);
  voxelText(g, 'SUB', cx, roof + 2, shelter.z1, '+x', Block.NEON_ACID, true);
}

/** Alcantarilla: marco de chapa a ras del suelo con una luz, hueco de 2 × 2 y escalera de mano. */
function buildManhole(g: VoxelGrid, m: Manhole): void {
  box(g, m.x - 1, G, m.z - 1, m.x + 3, G + 4, m.z + 3, Block.AIR);
  box(g, m.x - 1, G - 1, m.z - 1, m.x + 3, G, m.z + 3, Block.METAL_PLATE);
  g.set(m.x + 2, G - 1, m.z - 1, Block.LABEL_LIGHT);
  box(g, m.x, SUB_TOP, m.z, m.x + 2, G, m.z + 2, Block.AIR);
  box(g, m.x, SUB_FLOOR, m.z, m.x + 1, G, m.z + 2, Block.LADDER);
  // Poste detrás de la escalera: al caminar contra ella se trepa en vez de atravesarla.
  box(g, m.x - 1, SUB_FLOOR, m.z, m.x, SUB_TOP, m.z + 2, Block.METAL);
}

/** Todas las entradas al subnivel, en voxeles (para pruebas y para el minimapa más adelante). */
export function subEntrances(): { kind: 'stairwell' | 'manhole' | SubPassage['kind']; i: number; j: number }[] {
  return [
    ...SUB_PLAN.stairwells.map((s) => ({ kind: 'stairwell' as const, i: s.i, j: s.j })),
    ...SUB_PLAN.manholes.map((m) => ({ kind: 'manhole' as const, i: m.i, j: m.j })),
    ...SUB_PLAN.passages.map((p) => ({ kind: p.kind, i: p.i, j: p.j })),
  ];
}
