import { Block } from '../../blocks';
import { MAP_SIZE_VOXELS } from '../../constants';
import { Random, valueNoise2 } from '../../random';
import type { Box3 } from '../mapDef';

// Plano del complejo industrial: dónde va cada cosa. Todo en voxeles (1 voxel = 0.5 m),
// norte = +z, este = +x. Lo que se reparte al azar (contenedores, cobertura, farolas) se
// calcula aquí una sola vez con semillas fijas, para que la construcción, las luces y las
// zonas oscuras usen exactamente las mismas posiciones.

export const SIZE = MAP_SIZE_VOXELS;
export const SEED = 7_100_017;
/** Primera capa de aire sobre el terreno plano: el suelo ocupa y < G (6 m de subsuelo). */
export const G = 12;
/** Agua del canal y del pozo: ocupa y de WATER_BOTTOM a WATER_TOP - 1. */
export const WATER_BOTTOM = 2;
export const WATER_TOP = 7;

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** El complejo cercado (~310 × 290 m). Afuera: terreno abierto con cobertura dispersa. */
export const COMPLEX: Rect = { x0: 720, z0: 720, x1: 1340, z1: 1300 };
export const FENCE_HEIGHT = 5;

/** Canal principal: cruza todo el mapa de norte a sur por el complejo y lo divide en dos. */
export const CANAL = { x0: 1180, x1: 1220 } as const;
export const BRIDGE: Rect = { x0: 1166, z0: 990, x1: 1234, z1: 1010 };
/** Repisas a nivel del agua bajo el puente (zona de sombra con cobertura). */
export const UNDER_BRIDGE_LEDGE = { z0: 976, z1: 1024, width: 4 } as const;
/** Pasarela angosta de tubería que cruza el canal al norte del puente. */
export const PIPE_BRIDGE: Rect = { x0: 1172, z0: 1117, x1: 1228, z1: 1120 };

/** Pozo redondo amplio con rampa en espiral; su fondo conecta con el túnel de drenaje. */
export const WELL = { x: 1140, z: 1050, r: 12 } as const;
/** Túnel de drenaje (zona oscura) del pozo al canal, saliendo bajo el puente. Aire de y = 7 a 10. */
export const TUNNEL: readonly Rect[] = [
  { x0: WELL.x + WELL.r - 2, z0: 1049, x1: 1172, z1: 1052 },
  { x0: 1169, z0: 1000, x1: 1172, z1: 1052 },
  { x0: 1169, z0: 1000, x1: CANAL.x0, z1: 1003 },
];
export const TUNNEL_Y0 = WATER_TOP;
export const TUNNEL_Y1 = G - 1;

/** Torre de agua en el patio de contenedores: el mejor punto de francotirador, muy expuesto. */
export const TOWER = { x: 1000, z: 1180, legTop: G + 32, tankR: 9, walkR: 12 } as const;
export const YARD: Rect = { x0: 860, z0: 1104, x1: 1090, z1: 1250 };
export const LOADING_ZONE: Rect = { x0: 796, z0: 936, x1: 900, z1: 1064 };
export const SMALL_WAREHOUSES: readonly Rect[] = [880, 960, 1040].map((x) => ({ x0: x, z0: 836, x1: x + 40, z1: 866 }));
export const SMALL_WAREHOUSE_HEIGHT = 12;
export const DEPOT: Rect = { x0: 1284, z0: 1030, x1: 1330, z1: 1080 };

// ── Caminos ─────────────────────────────────────────────────────────

export interface Road extends Rect {
  /** Eje largo del camino. */
  axis: 'x' | 'z';
  /** Lado de las farolas: +1 = lado de mayor coordenada, -1 = el otro. */
  lampSide: 1 | -1;
  lampSpacing: number;
}

const COMPLEX_LAMP_SPACING = 40;
const OUTER_LAMP_SPACING = 80;

export const ROADS: readonly Road[] = [
  // Dentro del complejo.
  { x0: 720, x1: 1176, z0: 1080, z1: 1094, axis: 'x', lampSide: 1, lampSpacing: COMPLEX_LAMP_SPACING },
  { x0: 720, x1: 1176, z0: 904, z1: 918, axis: 'x', lampSide: -1, lampSpacing: COMPLEX_LAMP_SPACING },
  { x0: 776, x1: 790, z0: 720, z1: 1300, axis: 'z', lampSide: -1, lampSpacing: COMPLEX_LAMP_SPACING },
  { x0: 1100, x1: 1340, z0: 993, z1: 1007, axis: 'x', lampSide: 1, lampSpacing: COMPLEX_LAMP_SPACING },
  { x0: 1260, x1: 1274, z0: 720, z1: 1300, axis: 'z', lampSide: 1, lampSpacing: COMPLEX_LAMP_SPACING },
  // Hacia los bordes del mapa.
  { x0: 0, x1: 720, z0: 993, z1: 1007, axis: 'x', lampSide: 1, lampSpacing: OUTER_LAMP_SPACING },
  { x0: 776, x1: 790, z0: 1300, z1: SIZE, axis: 'z', lampSide: -1, lampSpacing: OUTER_LAMP_SPACING },
  { x0: 1260, x1: 1274, z0: 0, z1: 720, axis: 'z', lampSide: 1, lampSpacing: OUTER_LAMP_SPACING },
  { x0: 1340, x1: SIZE, z0: 993, z1: 1007, axis: 'x', lampSide: 1, lampSpacing: OUTER_LAMP_SPACING },
];

export function inRect(x: number, z: number, r: Rect, margin = 0): boolean {
  return x >= r.x0 - margin && x < r.x1 + margin && z >= r.z0 - margin && z < r.z1 + margin;
}

export function expandRect(r: Rect, margin: number): Rect {
  return { x0: r.x0 - margin, z0: r.z0 - margin, x1: r.x1 + margin, z1: r.z1 + margin };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
}

// ── Canales ─────────────────────────────────────────────────────────

/**
 * Canal de punta a punta del mapa. `axis` = hacia dónde corre (z: de norte a sur, x: de este a
 * oeste); `a0`–`a1` = su ancho de agua en el otro eje. Paredes de concreto de CANAL_WALL a cada lado.
 */
export interface Canal {
  id: string;
  axis: 'x' | 'z';
  a0: number;
  a1: number;
}

export const CANAL_WALL = 2;

/** El canal principal y cuatro más angostos que cuadriculan el mapa (se cruzan en 6 esquinas). */
export const CANALS: readonly Canal[] = [
  { id: 'principal', axis: 'z', a0: CANAL.x0, a1: CANAL.x1 },
  { id: 'oeste', axis: 'z', a0: 380, a1: 404 },
  { id: 'este', axis: 'z', a0: 1640, a1: 1664 },
  { id: 'sur', axis: 'x', a0: 380, a1: 404 },
  { id: 'norte', axis: 'x', a0: 1600, a1: 1624 },
];

/** Planta del agua de un canal (con `margin`: más ancho, sin pasarse de punta a punta). */
export function canalRect(c: Canal, margin = 0): Rect {
  return c.axis === 'z' ? { x0: c.a0 - margin, x1: c.a1 + margin, z0: 0, z1: SIZE } : { x0: 0, x1: SIZE, z0: c.a0 - margin, z1: c.a1 + margin };
}

/** true si (x, z) está a menos de `margin` voxeles del agua de algún canal. */
export function nearCanal(x: number, z: number, margin: number): boolean {
  return CANALS.some((c) => inRect(x, z, canalRect(c), margin));
}

/** Cruce sobre un canal: `v0`–`v1` es el tramo que ocupa a lo largo del canal. */
export interface CanalCrossing {
  canal: Canal;
  v0: number;
  v1: number;
  kind: 'road' | 'foot';
}

/** Pasarelas peatonales de metal a ras del suelo sobre los canales (además de los puentes). */
const FOOTBRIDGE_WIDTH = 5;
const FOOTBRIDGE_AT: Record<string, readonly number[]> = {
  principal: [560, 1460],
  oeste: [700, 1300],
  este: [700, 1300],
  sur: [800, 1500],
  norte: [1000, 1450],
};

function planCrossings(): CanalCrossing[] {
  const crossings: CanalCrossing[] = [];
  for (const canal of CANALS) {
    for (const v of FOOTBRIDGE_AT[canal.id] ?? []) crossings.push({ canal, v0: v, v1: v + FOOTBRIDGE_WIDTH, kind: 'foot' });
    // Puentes de los caminos que cruzan los canales nuevos (el principal tiene su puente propio).
    if (canal.id === 'principal') continue;
    for (const road of ROADS) {
      if (road.axis === canal.axis) continue;
      const across = canal.axis === 'z' ? [road.x0, road.x1] : [road.z0, road.z1];
      if (across[0]! >= canal.a1 + CANAL_WALL || across[1]! <= canal.a0 - CANAL_WALL) continue;
      const v0 = canal.axis === 'z' ? road.z0 : road.x0;
      const v1 = canal.axis === 'z' ? road.z1 : road.x1;
      crossings.push({ canal, v0, v1, kind: 'road' });
    }
  }
  return crossings;
}

export const CANAL_CROSSINGS: readonly CanalCrossing[] = planCrossings();

// ── Subnivel: laberinto de drenaje bajo todo el mapa ──────────────

/** Primera capa de aire del subnivel: se camina 4 m bajo el suelo (el piso es la capa y = 3). */
export const SUB_FLOOR = 4;
/** Primera capa sólida sobre el subnivel: aire de y = 4 a 9 (3 m de alto). */
export const SUB_TOP = 10;
/** Celda del laberinto: 32 voxeles (16 m), alineada con los chunks. */
export const SUB_CELL = 32;
export const SUB_CELLS = Math.floor(SIZE / SUB_CELL);
/** Banda de un pasillo dentro de su celda (6 voxeles = 3 m de ancho). */
export const SUB_LANE = { a: 13, b: 19 } as const;
/** Banda de una galería colectora (6 m) y de su canal de agua en el medio (2 m). */
export const SUB_WIDE = { a: 10, b: 22 } as const;
export const SUB_CHANNEL = { a: 14, b: 18 } as const;
/** Agua de los colectores: y de 1 a 3, 1.5 m de hondo, a ras del piso. */
export const SUB_WATER_BOTTOM = 1;
/** Filas (a lo largo de x) y columnas (a lo largo de z) de celdas con galería colectora. */
export const SUB_COLLECTOR_LINES: readonly number[] = [7, 19, 31, 43, 55];

/** Escalera de acceso con kiosco y letrero: en la celda (i, j), baja hacia el sur hasta su nodo. */
export interface Stairwell {
  i: number;
  j: number;
}

export const SUB_STAIRWELLS: readonly Stairwell[] = [
  // Dentro del complejo.
  { i: 35, j: 29 },
  { i: 23, j: 26 },
  { i: 29, j: 39 },
  { i: 40, j: 27 },
  // Afuera, repartidas por el terreno abierto.
  { i: 5, j: 5 },
  { i: 20, j: 15 },
  { i: 30, j: 4 },
  { i: 45, j: 20 },
  { i: 56, j: 4 },
  { i: 46, j: 5 },
  { i: 5, j: 32 },
  { i: 57, j: 32 },
  { i: 18, j: 45 },
  { i: 46, j: 46 },
  { i: 8, j: 56 },
  { i: 30, j: 58 },
  { i: 57, j: 56 },
  { i: 44, j: 56 },
];

/** Escalones de la escalera de acceso: bajan de 1 en 1 desde G hasta SUB_FLOOR, 2 voxeles cada uno. */
export const STAIRWELL_STEPS = G - SUB_FLOOR;
export const STAIRWELL_RUN = 2;

/** Hueco de la escalera en la superficie (x en la banda del pasillo, z al norte del nodo). */
export function stairwellHole(s: Stairwell): Rect {
  const x = s.i * SUB_CELL;
  const z = s.j * SUB_CELL + SUB_LANE.b;
  return { x0: x + SUB_LANE.a, x1: x + SUB_LANE.b, z0: z, z1: z + STAIRWELL_STEPS * STAIRWELL_RUN };
}

/** Kiosco con techo sobre la escalera (paredes a los lados y atrás; se entra por el norte). */
export function stairwellShelter(s: Stairwell): Rect {
  const hole = stairwellHole(s);
  return { x0: hole.x0 - 1, x1: hole.x1 + 1, z0: hole.z0 - 1, z1: hole.z1 };
}

function distanceToRect(x: number, z: number, r: Rect): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

// ── Farolas ─────────────────────────────────────────────────────────

/** Farola: poste en (x, z) y brazo de 3 voxeles en dirección (dx, dz) sobre el camino. */
export interface StreetLamp {
  x: number;
  z: number;
  dx: number;
  dz: number;
}
export const LAMP_POST_HEIGHT = 12;
export const LAMP_ARM = 3;

function lampBlocked(x: number, z: number, own: Road): boolean {
  if (x < 2 || z < 2 || x >= SIZE - 2 || z >= SIZE - 2) return true;
  if (nearCanal(x, z, 10)) return true;
  if (Math.hypot(x - WELL.x, z - WELL.z) < WELL.r + 6) return true;
  return ROADS.some((road) => road !== own && inRect(x, z, road, 3));
}

function planStreetLamps(): StreetLamp[] {
  const lamps: StreetLamp[] = [];
  for (const road of ROADS) {
    const start = road.axis === 'x' ? road.x0 : road.z0;
    const end = road.axis === 'x' ? road.x1 : road.z1;
    for (let t = start + road.lampSpacing / 2; t < end; t += road.lampSpacing) {
      const across = road.lampSide > 0 ? (road.axis === 'x' ? road.z1 : road.x1) + 1 : (road.axis === 'x' ? road.z0 : road.x0) - 2;
      const x = road.axis === 'x' ? t : across;
      const z = road.axis === 'x' ? across : t;
      if (lampBlocked(x, z, road)) continue;
      const toward = -road.lampSide;
      lamps.push(road.axis === 'x' ? { x, z, dx: 0, dz: toward } : { x, z, dx: toward, dz: 0 });
    }
  }
  // Una farola junto al pozo.
  lamps.push({ x: WELL.x + WELL.r + 6, z: WELL.z, dx: -1, dz: 0 });
  return lamps;
}

export const STREET_LAMPS: readonly StreetLamp[] = planStreetLamps();

// ── Contenedores ────────────────────────────────────────────────────

export const CONTAINER = { length: 12, width: 6, height: 6 } as const;
const CONTAINER_COLORS = [Block.CONTAINER_RUST, Block.CONTAINER_TEAL, Block.CONTAINER_OCHRE, Block.CONTAINER_SLATE];

export interface Container {
  x: number;
  y: number;
  z: number;
  color: number;
  /** Abierto en su extremo este: por dentro es zona oscura. */
  open: boolean;
  /** Franja de neón en el borde de arriba (solo el de arriba de la pila). */
  neon: number;
}

function planContainers(): Container[] {
  const rng = new Random(SEED + 11);
  const containers: Container[] = [];
  const stacks: [number, number][] = [];
  const rows = [1108, 1114, 1134, 1140, 1164, 1170, 1196, 1202, 1226, 1232];
  const columns = [864, 878, 892, 906, 920, 934, 948, 1022, 1036, 1050, 1064, 1078];
  for (const z of rows) for (const x of columns) stacks.push([x, z]);
  // Del otro lado del canal.
  for (const z of [1150, 1156, 1200, 1206]) for (const x of [1232, 1246]) stacks.push([x, z]);

  for (const [x, z] of stacks) {
    if (rng.chance(0.28)) continue;
    const roll = rng.next();
    const height = roll < 0.45 ? 1 : roll < 0.82 ? 2 : 3;
    for (let level = 0; level < height; level++) {
      const isTop = level === height - 1;
      containers.push({
        x,
        y: G + level * CONTAINER.height,
        z,
        color: rng.pick(CONTAINER_COLORS),
        open: level === 0 && rng.chance(0.22),
        neon: isTop && rng.chance(0.35) ? rng.pick([Block.NEON_TURQUOISE, Block.NEON_MAGENTA, Block.NEON_ACID]) : 0,
      });
    }
  }
  return containers;
}

export const CONTAINERS: readonly Container[] = planContainers();

/** Interior de un contenedor abierto. */
export function containerInterior(c: Container): Box3 {
  return {
    min: { x: c.x + 1, y: c.y + 1, z: c.z + 1 },
    max: { x: c.x + CONTAINER.length - 1, y: c.y + CONTAINER.height - 1, z: c.z + CONTAINER.width - 1 },
  };
}

// ── Terreno ─────────────────────────────────────────────────────────

/** Las colinas se arman en celdas de 4 × 4 voxeles (terrazas low poly de 2 m). */
export const HILL_CELL = 4;
const HILL_MAX = 4;

/** Alto de la colina (en voxeles sobre G) de la celda que empieza en (cx, cz). Casi plano. */
export function hillHeight(cx: number, cz: number): number {
  const x = cx + HILL_CELL / 2;
  const z = cz + HILL_CELL / 2;
  if (nearCanal(x, z, 25)) return 0;
  if (SUB_STAIRWELLS.some((s) => inRect(x, z, stairwellShelter(s), 14))) return 0;
  const fade = Math.min(1, Math.max(0, (distanceToRect(x, z, COMPLEX) - 30) / 120));
  if (fade === 0) return 0;
  const n = valueNoise2(x, z, 220, SEED) * 0.65 + valueNoise2(x, z, 64, SEED + 1) * 0.35;
  return Math.min(HILL_MAX, Math.floor(Math.max(0, n - 0.42) * 14 * fade));
}

/** Manchones de grava en el terreno abierto. */
export function gravelPatch(cx: number, cz: number): boolean {
  return valueNoise2(cx, cz, 90, SEED + 2) > 0.62;
}

// ── Cobertura dispersa fuera del complejo ──────────────────────────

export type CoverKind = 'rock' | 'ruin' | 'vehicle';

export interface Cover {
  kind: CoverKind;
  x: number;
  z: number;
  alongX: boolean;
  seed: number;
}

const COVER_TARGET = 230;
const COVER_SPACING = 46;

function planCover(): Cover[] {
  const rng = new Random(SEED + 23);
  const items: Cover[] = [];
  for (let attempt = 0; attempt < 4000 && items.length < COVER_TARGET; attempt++) {
    const x = rng.int(40, SIZE - 60);
    const z = rng.int(40, SIZE - 60);
    if (inRect(x, z, COMPLEX, 40)) continue;
    if (nearCanal(x, z, 30)) continue;
    if (SUB_STAIRWELLS.some((s) => inRect(x, z, stairwellShelter(s), 20))) continue;
    if (ROADS.some((road) => inRect(x, z, road, 14))) continue;
    if (items.some((other) => Math.abs(other.x - x) < COVER_SPACING && Math.abs(other.z - z) < COVER_SPACING)) continue;
    const roll = rng.next();
    items.push({ kind: roll < 0.45 ? 'rock' : roll < 0.75 ? 'ruin' : 'vehicle', x, z, alongX: rng.chance(0.5), seed: rng.int(1, 1e9) });
  }
  return items;
}

export const COVER: readonly Cover[] = planCover();
