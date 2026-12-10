import { Block } from '../../blocks';
import { MAP_HEIGHT_VOXELS } from '../../constants';
import { Random } from '../../random';
import type { VoxelGrid } from '../../voxelGrid';
import { box, cylinder, forEachInDisk, voxelText, walls } from '../builders';
import type { Box3, MapLight } from '../mapDef';
import {
  BRIDGE,
  CANAL,
  CANALS,
  CANAL_CROSSINGS,
  CANAL_WALL,
  COMPLEX,
  CONTAINER,
  CONTAINERS,
  COVER,
  DEPOT,
  FENCE_HEIGHT,
  G,
  HILL_CELL,
  LAMP_ARM,
  LAMP_POST_HEIGHT,
  LOADING_ZONE,
  PIPE_BRIDGE,
  ROADS,
  SIZE,
  SMALL_WAREHOUSES,
  SMALL_WAREHOUSE_HEIGHT,
  STREET_LAMPS,
  SUB_FLOOR,
  TOWER,
  TUNNEL,
  TUNNEL_Y0,
  TUNNEL_Y1,
  UNDER_BRIDGE_LEDGE,
  WATER_BOTTOM,
  WATER_TOP,
  WELL,
  canalRect,
  containerInterior,
  gravelPatch,
  hillHeight,
  type Canal,
  type CanalCrossing,
  type Cover,
  type Rect,
} from './layout';

// Exteriores del complejo industrial: terreno, caminos y farolas, zona de carga, canales con
// puentes y pasarelas, pozo con túnel oscuro, torre de agua, patio de contenedores, bodegas
// pequeñas, subestación, cerca perimetral y cobertura dispersa en el terreno abierto.

// ── Luces y zonas oscuras de los exteriores ────────────────────────

/** Altura del brazo de la farola y de la luz que baja al piso (la cabeza está a 5 m). */
const LAMP_LIGHT_Y = G + 4;

export function outdoorLights(): MapLight[] {
  const lights: MapLight[] = STREET_LAMPS.map((l) => ({
    pos: { x: l.x + l.dx * LAMP_ARM, y: LAMP_LIGHT_Y, z: l.z + l.dz * LAMP_ARM },
    level: 12,
    tint: 'cold',
  }));
  for (const w of SMALL_WAREHOUSES) lights.push({ pos: { x: (w.x0 + w.x1) >> 1, y: G + 7, z: (w.z0 + w.z1) >> 1 }, level: 11, tint: 'cold' });
  lights.push({ pos: { x: (DEPOT.x0 + DEPOT.x1) >> 1, y: G + 7, z: (DEPOT.z0 + DEPOT.z1) >> 1 }, level: 11, tint: 'cold' });
  // El letrero gigante de la torre tiñe de magenta el techo del tanque.
  lights.push({ pos: { x: TOWER.x, y: MAP_HEIGHT_VOXELS - 1, z: TOWER.z }, level: 15, tint: 'magenta' });
  return lights;
}

export function outdoorDarkZones(): Box3[] {
  const zones: Box3[] = TUNNEL.map((t) => ({ min: { x: t.x0, y: TUNNEL_Y0, z: t.z0 }, max: { x: t.x1, y: TUNNEL_Y1, z: t.z1 } }));
  for (const c of CONTAINERS) if (c.open) zones.push(containerInterior(c));
  return zones;
}

export function outdoorWater(): Box3[] {
  return [
    ...CANALS.map((c): Box3 => {
      const r = canalRect(c);
      return { min: { x: r.x0, y: WATER_BOTTOM, z: r.z0 }, max: { x: r.x1, y: WATER_TOP, z: r.z1 } };
    }),
    { min: { x: WELL.x - WELL.r, y: WATER_BOTTOM, z: WELL.z - WELL.r }, max: { x: WELL.x + WELL.r, y: WATER_TOP, z: WELL.z + WELL.r } },
  ];
}

// ── Terreno y caminos (antes que la bodega) ────────────────────────

export function buildTerrain(g: VoxelGrid): void {
  // Capas enteras (no ocupan memoria): tierra, el piso mojado del subnivel, la roca de concreto
  // donde se tallan sus pasillos y la capa de la superficie.
  box(g, 0, 0, 0, SIZE, SUB_FLOOR - 1, SIZE, Block.DIRT);
  box(g, 0, SUB_FLOOR - 1, 0, SIZE, SUB_FLOOR, SIZE, Block.FLOOR_WET);
  box(g, 0, SUB_FLOOR, 0, SIZE, G - 1, SIZE, Block.CONCRETE_DARK);
  box(g, 0, G - 1, 0, SIZE, G, SIZE, Block.DIRT);
  for (let cz = 0; cz < SIZE; cz += HILL_CELL) {
    for (let cx = 0; cx < SIZE; cx += HILL_CELL) {
      const h = hillHeight(cx, cz);
      if (h > 0) box(g, cx, G, cz, cx + HILL_CELL, G + h, cz + HILL_CELL, Block.DIRT);
      if (gravelPatch(cx, cz)) box(g, cx, G - 1 + h, cz, cx + HILL_CELL, G + h, cz + HILL_CELL, Block.GRAVEL);
    }
  }
  box(g, COMPLEX.x0, G - 1, COMPLEX.z0, COMPLEX.x1, G, COMPLEX.z1, Block.GRAVEL);
}

const ROAD_DASH = 4;

export function buildRoads(g: VoxelGrid): void {
  for (const road of ROADS) {
    box(g, road.x0, G - 1, road.z0, road.x1, G, road.z1, Block.ASPHALT);
    box(g, road.x0, G, road.z0, road.x1, G + 8, road.z1, Block.AIR);
    if (road.axis === 'x') {
      const mid = (road.z0 + road.z1) >> 1;
      for (let x = road.x0; x < road.x1; x += ROAD_DASH * 2) box(g, x, G - 1, mid, x + ROAD_DASH, G, mid + 1, Block.ROAD_LINE);
    } else {
      const mid = (road.x0 + road.x1) >> 1;
      for (let z = road.z0; z < road.z1; z += ROAD_DASH * 2) box(g, mid, G - 1, z, mid + 1, G, z + ROAD_DASH, Block.ROAD_LINE);
    }
  }
}

// ── El resto (después de la bodega) ─────────────────────────────────

export function buildOutdoors(g: VoxelGrid): void {
  buildLoadingZone(g);
  buildFence(g);
  buildCanals(g);
  for (const crossing of CANAL_CROSSINGS) buildCrossing(g, crossing);
  buildBridge(g);
  buildPipeBridge(g);
  buildWellAndTunnel(g);
  buildWaterTower(g);
  for (const c of CONTAINERS) buildContainer(g, c);
  SMALL_WAREHOUSES.forEach((w, i) => buildSmallWarehouse(g, w, i));
  buildDepot(g);
  for (const lamp of STREET_LAMPS) {
    box(g, lamp.x, G, lamp.z, lamp.x + 1, G + LAMP_POST_HEIGHT, lamp.z + 1, Block.METAL);
    for (let i = 1; i <= LAMP_ARM; i++) g.set(lamp.x + lamp.dx * i, G + LAMP_POST_HEIGHT - 1, lamp.z + lamp.dz * i, Block.METAL);
    for (let i = LAMP_ARM - 1; i <= LAMP_ARM; i++) g.set(lamp.x + lamp.dx * i, G + LAMP_POST_HEIGHT - 2, lamp.z + lamp.dz * i, Block.LAMP_COLD);
  }
  for (const item of COVER) buildCover(g, item);
}

/** Zona de carga con camiones al oeste de la bodega (cobertura grande). */
function buildLoadingZone(g: VoxelGrid): void {
  const z = LOADING_ZONE;
  box(g, z.x0, G - 1, z.z0, z.x1, G, z.z1, Block.ASPHALT);
  // Andén de 1 m contra la pared de la bodega, con un escalón; libre frente al portón.
  for (const [za, zb] of [
    [z.z0 + 4, 988],
    [1012, z.z1 - 4],
  ] as const) {
    box(g, z.x1 - 14, G, za, z.x1, G + 2, zb, Block.CONCRETE_MID);
    box(g, z.x1 - 16, G, za, z.x1 - 14, G + 1, zb, Block.CONCRETE_LIGHT);
  }
  const trailers = [Block.CONTAINER_TEAL, Block.CONTAINER_RUST, Block.CONTAINER_SLATE, Block.CONTAINER_OCHRE];
  [944, 962, 1020, 1040].forEach((tz, i) => {
    const cabX = 838;
    box(g, cabX, G, tz, cabX + 10, G + 7, tz + 6, Block.VEHICLE);
    box(g, cabX, G + 4, tz, cabX + 1, G + 6, tz + 6, Block.VEHICLE_DARK);
    box(g, cabX + 10, G + 1, tz, 882, G + 8, tz + 6, trailers[i]!);
    box(g, cabX + 12, G, tz, cabX + 16, G + 1, tz + 6, Block.VEHICLE_DARK);
    box(g, 870, G, tz, 876, G + 1, tz + 6, Block.VEHICLE_DARK);
  });
}

/** Cerca perimetral de malla con postes, abierta donde pasan los caminos y el canal. */
function buildFence(g: VoxelGrid): void {
  const { x0, z0, x1, z1 } = COMPLEX;
  const h = FENCE_HEIGHT;
  const sides: Rect[] = [
    { x0, z0, x1, z1: z0 + 1 },
    { x0, z0: z1 - 1, x1, z1 },
    { x0, z0, x1: x0 + 1, z1 },
    { x0: x1 - 1, z0, x1, z1 },
  ];
  for (const s of sides) {
    box(g, s.x0, G, s.z0, s.x1, G + h, s.z1, Block.FENCE);
    const alongX = s.x1 - s.x0 > 1;
    const len = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
    for (let t = 0; t < len; t += 12) {
      const px = alongX ? s.x0 + t : s.x0;
      const pz = alongX ? s.z0 : s.z0 + t;
      box(g, px, G, pz, px + 1, G + h + 1, pz + 1, Block.CONCRETE_MID);
    }
    // Huecos: caminos y canal.
    const gaps: Rect[] = [...ROADS, { x0: CANAL.x0 - 2, z0: 0, x1: CANAL.x1 + 2, z1: SIZE }];
    for (const gap of gaps) {
      const ix0 = Math.max(s.x0, gap.x0);
      const ix1 = Math.min(s.x1, gap.x1);
      const iz0 = Math.max(s.z0, gap.z0);
      const iz1 = Math.min(s.z1, gap.z1);
      if (ix0 < ix1 && iz0 < iz1) box(g, ix0, G, iz0, ix1, G + h + 1, iz1, Block.AIR);
    }
  }
}

/** Caja en coordenadas del canal: `u` de través (su ancho), `v` a lo largo. */
function canalBox(g: VoxelGrid, c: Canal, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, id: number): void {
  if (c.axis === 'z') box(g, u0, y0, v0, u1, y1, v1, id);
  else box(g, v0, y0, u0, v1, y1, u1, id);
}

const LADDER_SPACING = 80;

/** Tramos de un canal donde no van escaleras de mano (puentes, pasarelas y cruces con otros canales). */
function ladderBlocked(c: Canal, v: number): boolean {
  if (c.id === 'principal' && (Math.abs(v - (BRIDGE.z0 + BRIDGE.z1) / 2) < 60 || Math.abs(v - PIPE_BRIDGE.z0) < 20)) return true;
  if (CANAL_CROSSINGS.some((x) => x.canal === c && v >= x.v0 - 20 && v < x.v1 + 20)) return true;
  return CANALS.some((other) => other.axis !== c.axis && v >= other.a0 - CANAL_WALL - 4 && v < other.a1 + CANAL_WALL + 4);
}

/**
 * Canales de concreto con agua oscura, de punta a punta del mapa, con escaleras de mano cada 40 m
 * a cada lado. Se arman por pasos para todos a la vez, así en los cruces se juntan las aguas.
 */
function buildCanals(g: VoxelGrid): void {
  for (const c of CANALS) canalBox(g, c, c.a0 - CANAL_WALL, c.a1 + CANAL_WALL, 0, SIZE, 1, G, Block.CONCRETE_MID);
  for (const c of CANALS) {
    canalBox(g, c, c.a0 - CANAL_WALL, c.a0, 0, SIZE, G - 1, G, Block.CONCRETE_LIGHT);
    canalBox(g, c, c.a1, c.a1 + CANAL_WALL, 0, SIZE, G - 1, G, Block.CONCRETE_LIGHT);
  }
  for (const c of CANALS) {
    canalBox(g, c, c.a0, c.a1, 0, SIZE, 1, WATER_BOTTOM, Block.CONCRETE_DARK);
    canalBox(g, c, c.a0, c.a1, 0, SIZE, WATER_BOTTOM, G + 8, Block.AIR);
  }
  for (const c of CANALS) canalBox(g, c, c.a0, c.a1, 0, SIZE, WATER_BOTTOM, WATER_TOP, Block.WATER);
  for (const c of CANALS) {
    for (let v = LADDER_SPACING / 2; v < SIZE; v += LADDER_SPACING) {
      if (ladderBlocked(c, v)) continue;
      canalBox(g, c, c.a0, c.a0 + 1, v, v + 1, WATER_BOTTOM, G, Block.LADDER);
      canalBox(g, c, c.a1 - 1, c.a1, v, v + 1, WATER_BOTTOM, G, Block.LADDER);
    }
  }
}

/**
 * Cruce sobre un canal nuevo, a ras del suelo: puente de camino (asfalto, pilar al medio, barandas
 * con neón) o pasarela peatonal de chapa con barandas. Abajo queda 1.5–2 m sobre el agua.
 */
function buildCrossing(g: VoxelGrid, x: CanalCrossing): void {
  const c = x.canal;
  const u0 = c.a0 - CANAL_WALL;
  const u1 = c.a1 + CANAL_WALL;
  if (x.kind === 'road') {
    canalBox(g, c, u0, u1, x.v0, x.v1, G - 2, G - 1, Block.CONCRETE_MID);
    canalBox(g, c, u0, u1, x.v0, x.v1, G - 1, G, Block.ASPHALT);
    const mid = (c.a0 + c.a1) >> 1;
    canalBox(g, c, mid - 1, mid + 1, x.v0 + 2, x.v1 - 2, 1, G - 2, Block.CONCRETE_MID);
    for (const v of [x.v0, x.v1 - 1]) {
      canalBox(g, c, u0, u1, v, v + 1, G, G + 1, Block.RAILING);
      canalBox(g, c, u0, u1, v, v + 1, G + 1, G + 2, Block.NEON_TURQUOISE);
    }
  } else {
    canalBox(g, c, u0, u1, x.v0, x.v1, G - 1, G, Block.METAL_PLATE);
    for (const v of [x.v0, x.v1 - 1]) canalBox(g, c, u0, u1, v, v + 1, G, G + 2, Block.RAILING);
  }
}

/** Puente principal ancho y expuesto, con barandas de luz; debajo, repisas en sombra con cobertura. */
function buildBridge(g: VoxelGrid): void {
  const b = BRIDGE;
  box(g, b.x0, G, b.z0, b.x1, G + 2, b.z1, Block.CONCRETE_MID);
  box(g, b.x0, G + 1, b.z0, b.x1, G + 2, b.z1, Block.ASPHALT);
  box(g, b.x0 - 4, G, b.z0, b.x0, G + 1, b.z1, Block.CONCRETE_MID);
  box(g, b.x1, G, b.z0, b.x1 + 4, G + 1, b.z1, Block.CONCRETE_MID);
  for (const z of [b.z0, b.z1 - 1]) {
    box(g, b.x0, G + 2, z, b.x1, G + 3, z + 1, Block.RAILING);
    box(g, b.x0, G + 3, z, b.x1, G + 4, z + 1, Block.NEON_TURQUOISE);
    for (let x = b.x0; x < b.x1; x += 6) box(g, x, G + 2, z, x + 1, G + 4, z + 1, Block.METAL);
  }
  for (const px of [1189, 1207]) box(g, px, 1, b.z0 + 2, px + 4, G, b.z1 - 2, Block.CONCRETE_MID);

  // Repisas a nivel del agua bajo el puente, con escaleras de mano y cajas.
  const l = UNDER_BRIDGE_LEDGE;
  for (const [lx0, lx1, ladderX] of [
    [CANAL.x0, CANAL.x0 + l.width, CANAL.x0],
    [CANAL.x1 - l.width, CANAL.x1, CANAL.x1 - 1],
  ] as const) {
    box(g, lx0, WATER_BOTTOM, l.z0, lx1, WATER_TOP, l.z1, Block.CONCRETE_DARK);
    box(g, ladderX, WATER_TOP, l.z0, ladderX + 1, G, l.z0 + 1, Block.LADDER);
    box(g, ladderX, WATER_TOP, l.z1 - 1, ladderX + 1, G, l.z1, Block.LADDER);
  }
  box(g, CANAL.x0 + 1, WATER_TOP, 984, CANAL.x0 + 3, WATER_TOP + 2, 986, Block.CRATE_DARK);
  box(g, CANAL.x0, WATER_TOP, 1014, CANAL.x0 + 2, WATER_TOP + 1, 1018, Block.CRATE);
  box(g, CANAL.x1 - 3, WATER_TOP, 994, CANAL.x1 - 1, WATER_TOP + 2, 997, Block.CRATE_DARK);
}

/** Pasarela angosta de tubería sobre el canal (ruta alternativa al puente). */
function buildPipeBridge(g: VoxelGrid): void {
  const p = PIPE_BRIDGE;
  box(g, p.x0, G, p.z0, p.x1, G + 3, p.z1, Block.PIPE);
  box(g, 1198, 1, p.z0, 1202, G, p.z1, Block.CONCRETE_MID);
  // Escalones de cajas para subir a la tubería por ambos lados.
  box(g, p.x0 - 4, G, p.z0, p.x0, G + 1, p.z1, Block.CRATE);
  box(g, p.x0 - 2, G + 1, p.z0, p.x0, G + 2, p.z1, Block.CRATE_DARK);
  box(g, p.x1, G, p.z0, p.x1 + 4, G + 1, p.z1, Block.CRATE);
  box(g, p.x1, G + 1, p.z0, p.x1 + 2, G + 2, p.z1, Block.CRATE_DARK);
  // Válvulas con luz cada 12 voxeles a los costados.
  for (let x = p.x0 + 6; x < p.x1 - 2; x += 12) g.set(x, G + 1, p.z0, Block.LABEL_LIGHT);
}

/**
 * Pozo redondo con parapeto y rampa en espiral que baja hasta el nivel del agua. Al fondo,
 * a ras del agua, arranca el túnel de drenaje (oscuro) que sale al canal bajo el puente.
 */
function buildWellAndTunnel(g: VoxelGrid): void {
  const { x: wx, z: wz, r } = WELL;
  cylinder(g, wx, wz, r + 2, 1, G, Block.CONCRETE_DARK);
  for (const t of TUNNEL) box(g, t.x0 - 1, TUNNEL_Y0 - 1, t.z0 - 1, Math.min(t.x1 + 1, CANAL.x0 - 2), TUNNEL_Y1, t.z1 + 1, Block.CONCRETE_DARK);
  for (const t of TUNNEL) box(g, t.x0, TUNNEL_Y0, t.z0, t.x1, TUNNEL_Y1, t.z1, Block.AIR);
  cylinder(g, wx, wz, r, WATER_BOTTOM, G + 4, Block.AIR);
  cylinder(g, wx, wz, r + 2, G, G + 2, Block.CONCRETE_MID, r);

  // Rampa: arranca a nivel del suelo en el ángulo START y baja en sentido horario.
  const START = 100;
  const SPAN = 80;
  const LANDING = 35;
  const levels = G - WATER_TOP + 1;
  const angleOf = (x: number, z: number): number => (Math.atan2(z + 0.5 - wz, x + 0.5 - wx) * 180) / Math.PI;
  forEachInDisk(wx, wz, r, (x, z, dist) => {
    if (dist < r - 3) return;
    const phi = (((START - angleOf(x, z)) % 360) + 360) % 360;
    let top: number;
    if (phi < SPAN) top = G - Math.min(levels - 1, Math.floor((phi / SPAN) * levels));
    else if (phi < SPAN + LANDING) top = WATER_TOP;
    else return;
    box(g, x, WATER_BOTTOM, z, x + 1, top, z + 1, Block.CONCRETE_LIGHT);
  });
  // Entrada en el parapeto, sobre el comienzo de la rampa.
  forEachInDisk(wx, wz, r + 2, (x, z, dist) => {
    const a = angleOf(x, z);
    if (dist >= r && a >= START - 14 && a <= START) box(g, x, G, z, x + 1, G + 2, z + 1, Block.AIR);
  });
  cylinder(g, wx, wz, r, WATER_BOTTOM, WATER_TOP, Block.WATER, 0, Block.AIR);
}

/** Torre de agua con escalera de mano, pasarela de reja y anillo de neón; encima, el mástil del letrero. */
function buildWaterTower(g: VoxelGrid): void {
  const { x: tx, z: tz, legTop, tankR, walkR } = TOWER;
  const legs: [number, number][] = [
    [tx - 7, tz - 7],
    [tx + 7, tz - 7],
    [tx - 7, tz + 7],
    [tx + 7, tz + 7],
  ];
  for (const [lx, lz] of legs) {
    box(g, lx - 2, G, lz - 2, lx + 2, G + 1, lz + 2, Block.CONCRETE_MID);
    box(g, lx - 1, G, lz - 1, lx + 1, legTop, lz + 1, Block.METAL);
  }
  // Riostras: la de abajo con neón violeta (a 5 m, sobre las cabezas).
  for (const [y, id] of [
    [G + 10, Block.NEON_VIOLET],
    [G + 21, Block.METAL],
  ] as const) {
    box(g, tx - 6, y, tz - 7, tx + 6, y + 1, tz - 6, id);
    box(g, tx - 6, y, tz + 6, tx + 6, y + 1, tz + 7, id);
    box(g, tx - 7, y, tz - 6, tx - 6, y + 1, tz + 6, id);
    box(g, tx + 6, y, tz - 6, tx + 7, y + 1, tz + 6, id);
  }
  cylinder(g, tx, tz, walkR, legTop, legTop + 1, Block.GRATE);
  cylinder(g, tx, tz, walkR, legTop + 1, legTop + 3, Block.RAILING, walkR - 1);
  cylinder(g, tx, tz, tankR, legTop + 1, legTop + 13, Block.TANK);
  cylinder(g, tx, tz, tankR, legTop + 12, legTop + 13, Block.NEON_VIOLET, tankR - 1);
  for (let i = 0; i < 4; i++) cylinder(g, tx, tz, tankR - 2 * i, legTop + 13 + i, legTop + 14 + i, Block.ROOF);
  box(g, tx, legTop + 17, tz, tx + 1, MAP_HEIGHT_VOXELS, tz + 1, Block.METAL);
  // Escalera de mano por fuera del borde este de la pasarela, sobre un poste que la sostiene;
  // arriba, un hueco en la baranda para pasar a la reja.
  box(g, tx + walkR - 1, G, tz - 1, tx + walkR, legTop, tz + 1, Block.METAL);
  box(g, tx + walkR, G, tz - 1, tx + walkR + 1, legTop + 1, tz + 1, Block.LADDER);
  box(g, tx + walkR - 1, legTop + 1, tz - 2, tx + walkR, legTop + 3, tz + 2, Block.AIR);
}

function buildContainer(g: VoxelGrid, c: (typeof CONTAINERS)[number]): void {
  const { length, width, height } = CONTAINER;
  box(g, c.x, c.y, c.z, c.x + length, c.y + height, c.z + width, c.color);
  if (c.open) {
    const inside = containerInterior(c);
    box(g, inside.min.x, inside.min.y, inside.min.z, inside.max.x + 1, inside.max.y, inside.max.z, Block.AIR);
  }
  if (c.neon) box(g, c.x, c.y + height - 1, c.z - 1, c.x + length, c.y + height, c.z, c.neon);
}

/** Bodegas pequeñas al sur: techos a los que se sube por una escalera de mano exterior. */
function buildSmallWarehouse(g: VoxelGrid, w: Rect, index: number): void {
  const top = G + SMALL_WAREHOUSE_HEIGHT;
  box(g, w.x0, G - 1, w.z0, w.x1, G, w.z1, Block.FLOOR_WET);
  walls(g, w.x0, G, w.z0, w.x1, top, w.z1, Block.CONCRETE_MID);
  box(g, w.x0, top, w.z0, w.x1, top + 1, w.z1, Block.ROOF);
  box(g, w.x0, top, w.z1 - 1, w.x1, top + 1, w.z1, Block.NEON_MAGENTA);
  box(g, w.x0 + 14, G, w.z1 - 1, w.x0 + 26, G + 7, w.z1, Block.AIR);
  box(g, w.x1 - 1, G, w.z0 + 12, w.x1, G + 5, w.z0 + 16, Block.AIR);
  for (let x = w.x0 + 3; x < w.x1 - 3; x++) if (x % 5) box(g, x, G + 6, w.z0, x + 1, G + 8, w.z0 + 1, Block.AIR);
  box(g, w.x0 - 1, G, w.z0 + 6, w.x0, top + 1, w.z0 + 7, Block.LADDER);
  voxelText(g, `B${index + 1}`, (w.x0 + w.x1) >> 1, G + 8, w.z1, '+x', Block.NEON_ACID, true);
  const rng = new Random(w.x0);
  for (let i = 0; i < 5; i++) {
    const x = rng.int(w.x0 + 2, w.x1 - 6);
    const z = rng.int(w.z0 + 2, w.z1 - 8);
    box(g, x, G, z, x + 3, G + rng.int(2, 4), z + 3, rng.chance(0.5) ? Block.CRATE : Block.CRATE_DARK);
  }
  // Pantalla publicitaria sobre el techo de la bodega del medio.
  if (index === 1) {
    const cx = (w.x0 + w.x1) >> 1;
    const z = (w.z0 + w.z1) >> 1;
    box(g, cx - 8, top + 1, z, cx - 7, top + 5, z + 1, Block.METAL);
    box(g, cx + 7, top + 1, z, cx + 8, top + 5, z + 1, Block.METAL);
    box(g, cx - 11, top + 5, z, cx + 11, top + 11, z + 1, Block.SCREEN);
  }
}

/** Subestación al este del canal, con banda de grid holográfico y bordes de neón. */
function buildDepot(g: VoxelGrid): void {
  const d = DEPOT;
  const top = G + 14;
  box(g, d.x0, G - 1, d.z0, d.x1, G, d.z1, Block.TECH_FLOOR);
  walls(g, d.x0, G, d.z0, d.x1, top, d.z1, Block.CONCRETE_DARK, 1);
  walls(g, d.x0, G + 9, d.z0, d.x1, G + 11, d.z1, Block.TECH_WALL, 1);
  box(g, d.x0, top, d.z0, d.x1, top + 1, d.z1, Block.ROOF);
  walls(g, d.x0, top, d.z0, d.x1, top + 1, d.z1, Block.NEON_TURQUOISE, 1);
  box(g, d.x0, G, 1048, d.x0 + 1, G + 8, 1062, Block.AIR);
  voxelText(g, 'SUB-4', d.x0 - 1, G + 9, 1055, '+z', Block.NEON_ACID, true);
  for (const z of [1036, 1068]) box(g, d.x0 + 10, G, z, d.x0 + 18, G + 6, z + 6, Block.METAL);
  box(g, d.x1 - 10, G, d.z0 + 8, d.x1 - 4, G + 4, d.z1 - 8, Block.METAL);
}

// ── Cobertura dispersa ──────────────────────────────────────────────

function buildCover(g: VoxelGrid, item: Cover): void {
  const rng = new Random(item.seed);
  const { x, z } = item;
  const orient = (a: number, b: number): [number, number] => (item.alongX ? [a, b] : [b, a]);
  switch (item.kind) {
    case 'rock': {
      const parts = rng.int(2, 4);
      for (let i = 0; i < parts; i++) {
        const ox = x + rng.int(-3, 3);
        const oz = z + rng.int(-3, 3);
        box(g, ox, G, oz, ox + rng.int(2, 6), G + rng.int(2, 6), oz + rng.int(2, 6), Block.ROCK);
      }
      break;
    }
    case 'ruin': {
      // Muro en L con el borde de arriba roto, una ventana y escombros.
      const a = rng.int(8, 18);
      const b = rng.int(6, 12);
      for (let i = 0; i < a; i++) {
        const [dx, dz] = orient(i, 0);
        const h = i > a / 3 && i < a / 3 + 2 ? 1 : rng.int(3, 8);
        box(g, x + dx, G, z + dz, x + dx + 1, G + h, z + dz + 1, Block.CONCRETE_MID);
      }
      for (let i = 1; i < b; i++) {
        const [dx, dz] = orient(0, i);
        box(g, x + dx, G, z + dz, x + dx + 1, G + rng.int(2, 7), z + dz + 1, Block.CONCRETE_DARK);
      }
      for (let i = 0; i < 4; i++) {
        const ox = x + rng.int(1, 6);
        const oz = z + rng.int(1, 6);
        box(g, ox, G, oz, ox + rng.int(1, 3), G + 1, oz + rng.int(1, 3), Block.RUBBLE);
      }
      break;
    }
    case 'vehicle': {
      const [lx, lz] = orient(8, 4);
      box(g, x, G, z, x + lx, G + 3, z + lz, Block.VEHICLE);
      const [cx, cz] = orient(2, 0);
      const [sx, sz] = orient(4, 4);
      box(g, x + cx, G + 3, z + cz, x + cx + sx, G + 5, z + cz + sz, Block.VEHICLE_DARK);
      break;
    }
  }
}
