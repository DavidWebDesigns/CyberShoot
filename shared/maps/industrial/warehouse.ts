import { Block } from '../../blocks';
import type { Random } from '../../random';
import type { VoxelGrid } from '../../voxelGrid';
import { box, stairs, voxelText, walls } from '../builders';
import type { Box3, HillZone, MapLight, PlayArea, SpawnPoint } from '../mapDef';
import { G } from './layout';

// Bodega principal del complejo industrial: el núcleo donde se juegan los modos rápidos
// (~100 × 70 m). Estanterías, pasarela con pasillo oscuro debajo, oficina con sótano oscuro.

// ── Bodega principal (el núcleo de los modos rápidos, ~100 × 70 m) ──
export const WH = { x0: 900, x1: 1100, z0: 930, z1: 1070 } as const;
/** Grosor de las paredes, alto de las paredes y del techo. */
const WALL = 2;
const WALL_H = 20;
/** Pasarela: losa en y = G + 9 (se camina a 5 m), sobre el pasillo oscuro del lado sur. */
const CATWALK = { x0: 912, x1: 1088, z0: WH.z0 + WALL, z1: 941, y: G + 9 } as const;
/** Pasillo oscuro bajo la pasarela, cerrado por un tabique en z = 938. */
const UNDER_CATWALK = { x0: CATWALK.x0, x1: CATWALK.x1, z0: CATWALK.z0, z1: 938 } as const;
/** Oficina en la esquina noreste; el sótano (cuarto frío) está debajo. */
const OFFICE = { x0: 1062, x1: WH.x1 - WALL, z0: 1044, z1: WH.z1 - WALL, h: 8 } as const;
/** Sótano: piso en y = 3, aire de y = 4 a 10; el techo es la losa del piso de la bodega (y = 11). */
export const BASEMENT_FLOOR = 3;
export const COLD_ROOM = { x0: OFFICE.x0, x1: 1096, z0: OFFICE.z0, z1: 1066 } as const;
export const BASEMENT_CORRIDOR = { x0: 910, x1: COLD_ROOM.x0, z0: 1052, z1: 1058, top: 10 } as const;

// ── Área jugable de los modos rápidos y spawns repartidos (fase 8) ──

/**
 * Núcleo de la bodega (docs/mapa.md → Áreas jugables): la bodega del piso al techo, el pasillo
 * del sótano y el cuarto frío. Lo demás es borde: los portones y las puertas quedan cerrados por
 * una pared de grid, y también los dos pasillos que unen el sótano con el laberinto del subnivel.
 */
export const WAREHOUSE_PLAY_AREA: PlayArea = {
  label: 'Núcleo de la bodega',
  boxes: [
    { min: { x: WH.x0, y: G - 1, z: WH.z0 }, max: { x: WH.x1, y: G + WALL_H + 2, z: WH.z1 } },
    { min: { x: BASEMENT_CORRIDOR.x0 - 2, y: BASEMENT_FLOOR, z: BASEMENT_CORRIDOR.z0 }, max: { x: COLD_ROOM.x0, y: G, z: BASEMENT_CORRIDOR.z1 } },
    { min: { x: COLD_ROOM.x0, y: BASEMENT_FLOOR, z: COLD_ROOM.z0 }, max: { x: COLD_ROOM.x1, y: G, z: COLD_ROOM.z1 } },
  ],
};

const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const NORTH = Math.PI;
const SOUTH = 0;

/**
 * Puntos de aparición repartidos por la bodega para Deathmatch (además de los de los portones):
 * pasillos de las estanterías, la pasarela, el lado norte y la oficina. Ninguno en zona oscura.
 */
export const WAREHOUSE_FFA_SPAWNS: SpawnPoint[] = [
  { pos: { x: 915, y: G, z: 947 }, yaw: EAST },
  { pos: { x: 1085, y: G, z: 947 }, yaw: WEST },
  { pos: { x: 920, y: G + 10, z: 936 }, yaw: EAST },
  { pos: { x: 1080, y: G + 10, z: 936 }, yaw: WEST },
  { pos: { x: 958, y: G, z: 974 }, yaw: EAST },
  { pos: { x: 1042, y: G, z: 955 }, yaw: WEST },
  { pos: { x: 958, y: G, z: 1022 }, yaw: EAST },
  { pos: { x: 1042, y: G, z: 1042 }, yaw: WEST },
  { pos: { x: 958, y: G, z: 1013 }, yaw: SOUTH },
  { pos: { x: 1042, y: G, z: 986 }, yaw: NORTH },
  { pos: { x: 920, y: G, z: 1062 }, yaw: EAST },
  { pos: { x: 1040, y: G, z: 1062 }, yaw: WEST },
  { pos: { x: 1092, y: G, z: 1060 }, yaw: SOUTH },
];

// ── Zonas de Rey de la Colina (fase 9) ──────────────────────────────

/** Una zona de la colina: de `x0` a `x1` y de `z0` a `z1` (voxeles), desde el piso `y` y 4 m hacia arriba. */
function hill(id: string, label: string, x0: number, z0: number, x1: number, z1: number, y: number): HillZone {
  return { id, label, box: { min: { x: x0, y, z: z0 }, max: { x: x1, y: y + 8, z: z1 } } };
}

/**
 * Las posiciones de la colina dentro del núcleo de la bodega (docs/modos.md → Rey de la Colina),
 * en lugares distintos: el centro (la primera de cada partida, a la misma distancia de las dos
 * bases), arriba en la pasarela, la oficina, un pasillo de estanterías de cada lado y el pasillo
 * oscuro bajo la pasarela (visión nocturna). Ninguna toca a otra.
 */
export const WAREHOUSE_HILL_ZONES: HillZone[] = [
  hill('centro', 'CENTRO', 990, 990, 1010, 1010, G),
  hill('pasarela', 'PASARELA', 984, 932, 1012, 941, CATWALK.y + 1),
  hill('oficina', 'OFICINA', 1070, 1046, 1094, 1062, G),
  hill('estanterias-oeste', 'ESTANTERÍAS OESTE', 936, 968, 960, 980, G),
  hill('estanterias-este', 'ESTANTERÍAS ESTE', 1030, 1020, 1054, 1032, G),
  hill('pasillo-oscuro', 'PASILLO OSCURO', 1046, UNDER_CATWALK.z0, 1074, UNDER_CATWALK.z1, G),
];

// ── Luces y zonas oscuras ───────────────────────────────────────────

/** Columnas de cerchas y lámparas colgantes del techo de la bodega. */
const TRUSS_XS = [920, 940, 960, 980, 1000, 1020, 1040, 1060, 1080];
const LAMP_ROWS_Z = [952, 980, 1010, 1040];

export function warehouseLights(): MapLight[] {
  const lights: MapLight[] = [];
  // Bajo cada lámpara del techo, una luz a 3 m del piso: el techo está a 10 m y la luz por
  // voxel solo alcanza 7.5 m, así que esta luz representa el cono que llega al piso.
  for (const x of TRUSS_XS) for (const z of LAMP_ROWS_Z) lights.push({ pos: { x, y: G + 6, z }, level: 12, tint: 'cold' });
  // Oficina.
  lights.push({ pos: { x: 1080, y: G + 5, z: 1056 }, level: 11, tint: 'cold' });
  return lights;
}

export const WAREHOUSE_DARK_ZONES: Box3[] = [
  // Pasillo bajo la pasarela.
  { min: { x: UNDER_CATWALK.x0, y: G, z: UNDER_CATWALK.z0 }, max: { x: UNDER_CATWALK.x1, y: CATWALK.y, z: UNDER_CATWALK.z1 } },
  // Sótano: cuarto frío bajo la oficina + pasillo hasta la escalera del noroeste.
  { min: { x: 908, y: BASEMENT_FLOOR + 1, z: COLD_ROOM.z0 }, max: { x: COLD_ROOM.x1, y: G - 1, z: COLD_ROOM.z1 } },
];

export function buildWarehouse(g: VoxelGrid, rng: Random): void {
  const { x0, x1, z0, z1 } = WH;
  const top = G + WALL_H;

  // Piso de concreto mojado, paredes en bandas y techo.
  box(g, x0, G - 1, z0, x1, G, z1, Block.FLOOR_WET);
  walls(g, x0, G, z0, x1, top, z1, Block.CONCRETE_DARK, WALL);
  walls(g, x0, G, z0, x1, G + 2, z1, Block.CONCRETE_MID, WALL);
  walls(g, x0, top - 3, z0, x1, top, z1, Block.CONCRETE_LIGHT, WALL);
  box(g, x0, top, z0, x1, top + 2, z1, Block.ROOF);
  // Bordes del techo con neón (arriba, lejos del suelo de combate).
  box(g, x0, top + 1, z0, x1, top + 2, z0 + 1, Block.NEON_MAGENTA);
  box(g, x0, top + 1, z1 - 1, x1, top + 2, z1, Block.NEON_MAGENTA);
  box(g, x0, top + 1, z0, x0 + 1, top + 2, z1, Block.NEON_VIOLET);
  box(g, x1 - 1, top + 1, z0, x1, top + 2, z1, Block.NEON_VIOLET);

  // Portones oeste y este (los spawns de los modos rápidos), puerta norte y puerta sur
  // (la sur entra directo al pasillo oscuro bajo la pasarela).
  box(g, x0, G, 990, x0 + WALL, G + 10, 1010, Block.AIR);
  box(g, x1 - WALL, G, 990, x1, G + 10, 1010, Block.AIR);
  box(g, 930, G, z1 - WALL, 942, G + 8, z1, Block.AIR);
  box(g, 1040, G, z0, 1052, G + 8, z0 + WALL, Block.AIR);
  // Franjas de neón sobre los portones.
  box(g, x0, G + 11, 988, x0 + WALL, G + 12, 1012, Block.NEON_ACID);
  box(g, x1 - WALL, G + 11, 988, x1, G + 12, 1012, Block.NEON_ACID);

  // Franjas de neón interiores, altas (9 m al oeste y este, 8 m al norte), empotradas en la pared.
  box(g, x0 + 1, G + 18, z0 + 4, x0 + 2, G + 19, z1 - 4, Block.NEON_MAGENTA);
  box(g, x1 - 2, G + 18, z0 + 4, x1 - 1, G + 19, z1 - 4, Block.NEON_TURQUOISE);
  box(g, x0 + 4, G + 16, z1 - 2, OFFICE.x0 - 2, G + 17, z1 - 1, Block.NEON_VIOLET);

  // Letreros de marcas inventadas, por dentro y por fuera, sobre la altura de la cabeza.
  voxelText(g, 'BODEGA 7', x0 + WALL, G + 12, 1000, '-z', Block.NEON_MAGENTA, true);
  voxelText(g, 'BODEGA 7', x0 - 1, G + 12, 1000, '+z', Block.NEON_MAGENTA, true);
  voxelText(g, 'MUELLE 7', x1 - WALL - 1, G + 12, 1000, '+z', Block.NEON_TURQUOISE, true);
  voxelText(g, 'MUELLE 7', x1, G + 12, 1000, '-z', Block.NEON_TURQUOISE, true);
  voxelText(g, 'VOLTARIA', 980, G + 10, z1 - WALL - 1, '-x', Block.NEON_VIOLET, true);
  voxelText(g, 'VOLTARIA', 980, G + 12, z1, '+x', Block.NEON_VIOLET, true);
  voxelText(g, 'QUIMERA', 1000, G + 14, z0 + WALL, '+x', Block.NEON_ACID, true);
  voxelText(g, 'QUIMERA', 1000, G + 12, z0 - 1, '-x', Block.NEON_ACID, true);

  // Cerchas del techo con lámparas colgantes de tubo (algunas parpadean).
  for (const x of TRUSS_XS) {
    box(g, x, top - 2, z0 + WALL, x + 1, top, z1 - WALL, Block.METAL);
    for (const z of [936, ...LAMP_ROWS_Z]) {
      box(g, x, G + 16, z, x + 1, top - 2, z + 1, Block.METAL);
      box(g, x, G + 15, z - 3, x + 1, G + 16, z + 3, Block.LAMP_COLD);
    }
  }

  // Piso técnico con grid holográfico en el pasillo central y en las zonas de spawn.
  box(g, 990, G - 1, 944, 1010, G, 1050, Block.TECH_FLOOR);
  box(g, x0 + WALL, G - 1, 986, x0 + 14, G, 1014, Block.TECH_FLOOR);
  box(g, x1 - 14, G - 1, 986, x1 - WALL, G, 1014, Block.TECH_FLOOR);

  buildCatwalk(g);
  buildShelving(g, rng);
  buildFloorCover(g, rng);
  // El sótano va antes que la oficina: la escalera de la oficina se talla dentro del sótano.
  buildBasement(g, rng);
  buildOffice(g, rng);
}

/** Pasarela elevada a 5 m con dos escaleras, y el pasillo oscuro debajo. */
function buildCatwalk(g: VoxelGrid): void {
  const c = CATWALK;
  const floorTop = c.y + 1;
  // Tabique del pasillo oscuro, con tres puertas; los extremos quedan abiertos.
  box(g, c.x0, G, UNDER_CATWALK.z1, c.x1, c.y, UNDER_CATWALK.z1 + 1, Block.CONCRETE_MID);
  for (const dx of [958, 998, 1038]) box(g, dx, G, UNDER_CATWALK.z1, dx + 4, G + 5, UNDER_CATWALK.z1 + 1, Block.AIR);
  // Tuberías a lo largo del pasillo (cobertura baja y detalle).
  box(g, c.x0, G + 6, c.z0, c.x1, G + 7, c.z0 + 1, Block.PIPE);
  for (const x of [930, 975, 1020, 1065]) box(g, x, G, c.z0, x + 2, G + 2, c.z0 + 2, Block.CRATE_DARK);

  // Losa, pilares del borde y baranda (con huecos donde llegan las escaleras).
  box(g, c.x0, c.y, c.z0, c.x1, floorTop, c.z1, Block.METAL_PLATE);
  for (let x = c.x0 + 8; x < c.x1; x += 16) box(g, x, G, c.z1 - 1, x + 1, c.y, c.z1, Block.METAL);
  box(g, c.x0 + 6, floorTop, c.z1 - 1, c.x1 - 6, floorTop + 2, c.z1, Block.RAILING);
  box(g, c.x0, floorTop, c.z0, c.x0 + 1, floorTop + 2, c.z1 - 1, Block.RAILING);
  box(g, c.x1 - 1, floorTop, c.z0, c.x1, floorTop + 2, c.z1 - 1, Block.RAILING);

  // Escaleras: suben 10 escalones de 0.5 m hacia los extremos de la pasarela.
  const rise = floorTop - G;
  stairs(g, { x: c.x0 + 2 * rise - 1, y: G, z: c.z1, dir: '-x', rise, run: 2, width: 3, id: Block.METAL_PLATE });
  stairs(g, { x: c.x1 - 2 * rise, y: G, z: c.z1, dir: '+x', rise, run: 2, width: 3, id: Block.METAL_PLATE });
}

/** Estanterías altas en pasillos paralelos, con cajas y pequeñas etiquetas de luz. */
function buildShelving(g: VoxelGrid, rng: Random): void {
  const rows: [number, number, number][] = [];
  for (const z of [952, 966, 980, 1018, 1032]) rows.push([928, 988, z], [1012, 1072, z]);
  rows.push([928, 988, 1046], [1012, 1056, 1046]);
  for (const [xa, xb, z] of rows) buildShelf(g, rng, xa, xb, z);
}

const SHELF_DEPTH = 2;
const SHELF_BAY = 6;
const SHELF_LEVELS = [0, 3, 6];
const SHELF_HEIGHT = 10;

function buildShelf(g: VoxelGrid, rng: Random, xa: number, xb: number, z: number): void {
  const z1 = z + SHELF_DEPTH;
  for (const level of SHELF_LEVELS) box(g, xa, G + level, z, xb, G + level + 1, z1, Block.SHELF);
  for (let x = xa; x < xb; x += SHELF_BAY) {
    const uprightX = Math.min(x, xb - 1);
    box(g, uprightX, G, z, uprightX + 1, G + SHELF_HEIGHT, z1, Block.METAL);
    // Algunos tramos vacíos dejan ver (y disparar) a través de la estantería.
    if (rng.chance(0.12)) continue;
    for (const level of SHELF_LEVELS) {
      for (const slot of [1, 3]) {
        if (!rng.chance(0.65)) continue;
        const cx = x + slot;
        if (cx + 2 > xb - 1) continue;
        const y = G + level + 1;
        box(g, cx, y, z, cx + 2, y + 2, z1, rng.chance(0.5) ? Block.CRATE : Block.CRATE_DARK);
        if (rng.chance(0.3)) g.set(cx + rng.int(0, 1), y + 1, rng.chance(0.5) ? z : z1 - 1, Block.LABEL_LIGHT);
      }
    }
  }
  box(g, xb - 1, G, z, xb, G + SHELF_HEIGHT, z1, Block.METAL);
  box(g, xa, G + SHELF_HEIGHT - 1, z, xb, G + SHELF_HEIGHT, z1, Block.SHELF);
}

/** Pallets con cajas como cobertura en el piso: los tres caminos entre spawns tienen dónde cubrirse. */
function buildFloorCover(g: VoxelGrid, rng: Random): void {
  const stacks: [number, number, number, number, number][] = [
    // x, z, ancho, fondo, alto (en voxeles)
    [916, 958, 4, 4, 3],
    [918, 1028, 4, 4, 4],
    [934, 994, 3, 4, 2],
    [958, 1004, 4, 3, 3],
    [972, 992, 3, 3, 2],
    [996, 958, 4, 4, 2],
    [1002, 1036, 4, 4, 3],
    [1024, 1006, 3, 3, 2],
    [1040, 992, 3, 4, 2],
    [1062, 1003, 4, 4, 3],
    [1080, 958, 4, 4, 3],
    [1078, 1026, 4, 4, 2],
  ];
  for (const [x, z, w, d, h] of stacks) {
    box(g, x - 1, G, z - 1, x + w + 1, G + 1, z + d + 1, Block.PALLET);
    box(g, x, G + 1, z, x + w, G + h, z + d, Block.CRATE);
    // Última fila incompleta, para que no sean bloques perfectos.
    for (let i = 0; i < w; i++) if (rng.chance(0.6)) box(g, x + i, G + h, z, x + i + 1, G + h + 1, z + d - rng.int(0, d - 1), Block.CRATE_DARK);
  }
}

/** Oficina en la esquina noreste, con ventanas, pantallas y escalera al sótano. */
function buildOffice(g: VoxelGrid, rng: Random): void {
  const o = OFFICE;
  const roof = G + o.h;
  box(g, o.x0, G, o.z0, o.x0 + 1, roof, o.z1, Block.CONCRETE_LIGHT);
  box(g, o.x0, G, o.z0, o.x1, roof, o.z0 + 1, Block.CONCRETE_LIGHT);
  box(g, o.x0, roof, o.z0, o.x1, roof + 1, o.z1, Block.METAL_PLATE);
  // Ventanas con parantes cada 4 voxeles, y puerta.
  for (let z = o.z0 + 4; z < o.z1 - 4; z++) if (z % 4) box(g, o.x0, G + 3, z, o.x0 + 1, G + 6, z + 1, Block.AIR);
  for (let x = o.x0 + 10; x < o.x1 - 2; x++) if (x % 4) box(g, x, G + 3, o.z0, x + 1, G + 6, o.z0 + 1, Block.AIR);
  box(g, o.x0 + 2, G, o.z0, o.x0 + 5, G + 5, o.z0 + 1, Block.AIR);

  // Escritorios, archivadores y pantallas en la pared del fondo.
  box(g, 1072, G, 1049, 1078, G + 2, 1052, Block.METAL);
  box(g, 1084, G, 1049, 1090, G + 2, 1052, Block.METAL);
  box(g, 1072, G, 1055, 1078, G + 2, 1058, Block.METAL);
  box(g, o.x1 - 1, G, 1046, o.x1, G + 4, 1050, Block.METAL);
  box(g, o.x1 - 1, G + 3, 1052, o.x1, G + 6, 1060, Block.SCREEN);
  if (rng.chance(0.5)) box(g, 1086, G + 2, 1050, 1088, G + 3, 1051, Block.SCREEN);

  // Letrero sobre el techo de la oficina, mirando al sur.
  box(g, o.x0 + 4, roof + 1, o.z0 + 1, o.x1 - 3, roof + 7, o.z0 + 2, Block.METAL);
  voxelText(g, 'OFICINA', 1079, roof + 2, o.z0, '-x', Block.NEON_TURQUOISE, true);

  // Escalera que baja al cuarto frío, contra la pared norte, con baranda.
  const sx = o.x0 + 4;
  const sz0 = 1062;
  const sz1 = 1066;
  const steps = G - 1 - (BASEMENT_FLOOR + 1);
  for (let k = 0; k < steps + 1; k++) {
    const stepTop = G - 1 - k;
    box(g, sx + 2 * k, BASEMENT_FLOOR, sz0, sx + 2 * k + 2, stepTop, sz1, Block.CONCRETE_DARK);
    box(g, sx + 2 * k, stepTop, sz0, sx + 2 * k + 2, G, sz1, Block.AIR);
  }
  const holeEnd = sx + 2 * (steps + 1);
  box(g, sx, G, sz0 - 1, holeEnd, G + 2, sz0, Block.RAILING);
  box(g, sx, G, sz1, holeEnd, G + 2, sz1 + 1, Block.RAILING);
  box(g, holeEnd, G, sz0 - 1, holeEnd + 1, G + 2, sz1 + 1, Block.RAILING);
}

/** Sótano / cuarto frío bajo la oficina, y pasillo hasta una escalera en el noroeste. Zona oscura. */
function buildBasement(g: VoxelGrid, rng: Random): void {
  const r = COLD_ROOM;
  const c = BASEMENT_CORRIDOR;
  const ceiling = G - 1;
  // Cáscara de concreto y luego el aire.
  box(g, r.x0 - 1, BASEMENT_FLOOR, r.z0 - 1, r.x1 + 1, ceiling, r.z1 + 1, Block.CONCRETE_DARK);
  box(g, c.x0 - 2, BASEMENT_FLOOR, c.z0 - 1, c.x1, ceiling, c.z1 + 1, Block.CONCRETE_DARK);
  box(g, r.x0, BASEMENT_FLOOR + 1, r.z0, r.x1, ceiling, r.z1, Block.AIR);
  box(g, c.x0, BASEMENT_FLOOR + 1, c.z0, c.x1, c.top, c.z1, Block.AIR);

  // Cámaras frigoríficas, cajas y tuberías en el techo.
  box(g, 1086, BASEMENT_FLOOR + 1, r.z0, r.x1, BASEMENT_FLOOR + 6, r.z0 + 5, Block.METAL);
  box(g, 1086, BASEMENT_FLOOR + 1, 1052, r.x1, BASEMENT_FLOOR + 6, 1058, Block.METAL);
  box(g, r.x0, ceiling - 1, r.z0, r.x1, ceiling, r.z0 + 1, Block.PIPE);
  box(g, c.x0, c.top - 1, c.z0, c.x1, c.top, c.z0 + 1, Block.PIPE);
  for (let i = 0; i < 6; i++) {
    const x = rng.int(r.x0 + 2, 1080);
    const z = rng.int(r.z0 + 2, 1058);
    box(g, x, BASEMENT_FLOOR + 1, z, x + 2, BASEMENT_FLOOR + 3, z + 2, Block.CRATE_DARK);
  }
  for (const x of [950, 1000, 1030]) box(g, x, BASEMENT_FLOOR + 1, c.z1 - 2, x + 2, BASEMENT_FLOOR + 3, c.z1, Block.CRATE_DARK);

  // Escalera de salida al noroeste: sube hacia el oeste hasta el piso de la bodega, con baranda.
  const rise = G - (BASEMENT_FLOOR + 1);
  const sx = c.x0 - 2 + 2 * rise - 1; // primer escalón (el más bajo), lado este
  stairs(g, { x: sx, y: BASEMENT_FLOOR + 1, z: c.z0, dir: '-x', rise, run: 2, width: c.z1 - c.z0, id: Block.CONCRETE_DARK, fillFrom: BASEMENT_FLOOR, clearTo: G });
  const holeX0 = c.x0;
  const holeX1 = sx + 1;
  box(g, holeX0, G, c.z0 - 1, holeX1, G + 2, c.z0, Block.RAILING);
  box(g, holeX0, G, c.z1, holeX1, G + 2, c.z1 + 1, Block.RAILING);
  box(g, holeX1, G, c.z0 - 1, holeX1 + 1, G + 2, c.z1 + 1, Block.RAILING);
}
