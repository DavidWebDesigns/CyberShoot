import { DROP_MIN_DIST_SPAWN_M, MAP_HEIGHT_VOXELS, VOXEL_SIZE_M } from '../constants';
import { Random } from '../random';
import type { VoxelGrid } from '../voxelGrid';
import { G, SEED, SIZE, SMALL_WAREHOUSE_HEIGHT, SUB_CELL, SUB_FLOOR, SUB_STAIRWELLS, TOWER, WATER_TOP, WELL, stairwellHole } from './industrial/layout';
import { buildOutdoors, buildRoads, buildTerrain, outdoorDarkZones, outdoorLights, outdoorWater } from './industrial/outdoors';
import { buildUnderground, subDarkZones, subLights, subMedkitPoints, subWater, subWeaponPoints } from './industrial/underground';
import { WAREHOUSE_BOT_WAYPOINTS } from './industrial/botGraph';
import { WAREHOUSE_DARK_ZONES, WAREHOUSE_FFA_SPAWNS, WAREHOUSE_HILL_ZONES, WAREHOUSE_PLAY_AREA, buildWarehouse, warehouseLights } from './industrial/warehouse';
import type { MapDef, PointOfInterest, SpawnPoint, Vec3 } from './mapDef';

// Mapa 1: complejo industrial cyberpunk de 1 km² (docs/mapa.md). Coordenadas en voxeles
// (1 voxel = 0.5 m); el mapa mide 2000 × 64 × 2000. Norte = +z, este = +x.
// Todo se genera por código con semillas fijas: cliente y servidor obtienen el mismo mapa.
// El plano está en industrial/layout.ts; la bodega en industrial/warehouse.ts; el resto en
// industrial/outdoors.ts; el laberinto de drenaje del subnivel en industrial/underground.ts.

function build(g: VoxelGrid): void {
  buildTerrain(g);
  buildRoads(g);
  buildWarehouse(g, new Random(SEED));
  buildOutdoors(g);
  buildUnderground(g);
}

const FIRST_STAIRWELL = stairwellHole(SUB_STAIRWELLS[0]!);
/** Galería colectora de la fila 31, bajo el camino principal al oeste de la bodega. */
const COLLECTOR_VIEW_Z = 31 * SUB_CELL + 12;

/**
 * Lugares para la cámara libre y para llevar al jugador (los 9 primeros van en las teclas 1–9).
 * `pos.y` son los pies del jugador: bajo techo, 3.6 voxeles de lugar arriba o aparece encima.
 */
const POINTS_OF_INTEREST: PointOfInterest[] = [
  { id: 'bodega', label: 'Bodega (portón oeste)', pos: { x: 908, y: G + 5, z: 1000 }, lookAt: { x: 1000, y: G + 4, z: 985 } },
  { id: 'pasarela', label: 'Pasarela', pos: { x: 926, y: G + 14, z: 937 }, lookAt: { x: 1000, y: G + 8, z: 975 } },
  { id: 'sotano', label: 'Sótano (zona oscura)', pos: { x: 1020, y: 5, z: 1055 }, lookAt: { x: 930, y: 6, z: 1055 } },
  { id: 'torre', label: 'Torre de agua', pos: { x: TOWER.x + 0.5, y: TOWER.legTop + 4, z: TOWER.z - 10.5 }, lookAt: { x: 1000, y: G + 10, z: 1040 } },
  { id: 'pozo', label: 'Pozo', pos: { x: 1122, y: G + 10, z: 1028 }, lookAt: { x: 1145, y: 6, z: 1055 } },
  { id: 'tunel', label: 'Túnel de drenaje (zona oscura)', pos: { x: 1170.5, y: 7, z: 1046 }, lookAt: { x: 1170.5, y: 9, z: 1000 } },
  { id: 'puente', label: 'Puente y canal', pos: { x: 1150, y: G + 10, z: 950 }, lookAt: { x: 1200, y: G, z: 1000 } },
  { id: 'contenedores', label: 'Patio de contenedores', pos: { x: 940, y: G + 12, z: 1098 }, lookAt: { x: 995, y: G + 8, z: 1180 } },
  { id: 'vista', label: 'Vista aérea del complejo', pos: { x: 1000, y: 150, z: 760 }, lookAt: { x: 1010, y: G, z: 1060 } },
  { id: 'estanterias', label: 'Pasillos de estanterías', pos: { x: 930, y: G + 4, z: 974 }, lookAt: { x: 990, y: G + 3, z: 973 } },
  { id: 'oficina', label: 'Oficina', pos: { x: 1068, y: G + 5, z: 1047 }, lookAt: { x: 1092, y: G + 3, z: 1060 } },
  { id: 'pasillo-oscuro', label: 'Pasillo bajo la pasarela (zona oscura)', pos: { x: 1003, y: G + 4, z: 942 }, lookAt: { x: 1000, y: G + 3, z: 934 } },
  { id: 'exterior', label: 'Bodega desde afuera', pos: { x: 840, y: G + 40, z: 870 }, lookAt: { x: 1000, y: G + 8, z: 1000 } },
  {
    id: 'subnivel',
    label: 'Subnivel: escalera de acceso',
    pos: { x: (FIRST_STAIRWELL.x0 + FIRST_STAIRWELL.x1) / 2, y: G + 4, z: FIRST_STAIRWELL.z1 + 8 },
    lookAt: { x: (FIRST_STAIRWELL.x0 + FIRST_STAIRWELL.x1) / 2, y: SUB_FLOOR + 2, z: FIRST_STAIRWELL.z0 },
  },
  { id: 'colector', label: 'Subnivel: galería colectora', pos: { x: 740, y: SUB_FLOOR + 2, z: COLLECTOR_VIEW_Z }, lookAt: { x: 860, y: SUB_FLOOR + 2, z: COLLECTOR_VIEW_Z } },
  { id: 'canales', label: 'Cruce de canales (norte)', pos: { x: 1150, y: G + 30, z: 1540 }, lookAt: { x: 1200, y: G, z: 1612 } },
];

/**
 * Puntos de aparición: adentro de los portones oeste y este de la bodega, cuatro en cada uno,
 * mirando hacia el centro. Deathmatch (fase 8) suma los repartidos por la bodega (`ffaSpawns`); en
 * Deathmatch por equipos, al empezar la partida cada equipo sale de un portón.
 */
const SPAWN_ZS = [993, 997, 1003, 1007];
const SPAWNS: SpawnPoint[] = [
  ...SPAWN_ZS.map((z) => ({ pos: { x: 907, y: G + 2, z }, yaw: -Math.PI / 2 })),
  ...SPAWN_ZS.map((z) => ({ pos: { x: 1093, y: G + 2, z }, yaw: Math.PI / 2 })),
];

/**
 * Puntos candidatos de drops (docs/mapa.md): por todas las zonas, con más densidad en los lugares
 * de riesgo (torre, fondo del pozo y túnel, puente). `y` = el piso donde se apoya. Ninguno a menos
 * de DROP_MIN_DIST_SPAWN_M de un spawn (lo revisa la prueba del mapa).
 */
const WEAPON_SPAWN_POINTS: Vec3[] = [
  // Bodega (el núcleo de los modos rápidos): pasarela, pasillo oscuro bajo ella, pasillos de
  // estanterías, el centro, el lado norte, la oficina y el sótano oscuro.
  { x: 965, y: G + 10, z: 936 },
  { x: 1035, y: G + 10, z: 936 },
  { x: 945, y: G, z: 935 },
  { x: 1050, y: G, z: 935 },
  { x: 960, y: G, z: 960 },
  { x: 1045, y: G, z: 960 },
  { x: 950, y: G, z: 974 },
  { x: 1055, y: G, z: 974 },
  { x: 1005, y: G, z: 975 },
  { x: 1000, y: G, z: 1000 },
  { x: 965, y: G, z: 1026 },
  { x: 1040, y: G, z: 1026 },
  { x: 970, y: G, z: 1040 },
  { x: 1030, y: G, z: 1040 },
  { x: 980, y: G, z: 1060 },
  { x: 1090, y: G, z: 1056 },
  { x: 980, y: 4, z: 1055 },
  { x: 1040, y: 4, z: 1055 },
  { x: 1090, y: 4, z: 1062 },
  // Torre de agua: dos en la pasarela de arriba y uno entre las patas.
  { x: TOWER.x - 11, y: TOWER.legTop + 1, z: TOWER.z },
  { x: TOWER.x, y: TOWER.legTop + 1, z: TOWER.z + 10 },
  { x: TOWER.x + 3, y: G, z: TOWER.z + 3 },
  // Fondo del pozo (boca del túnel) y túnel de drenaje oscuro.
  { x: WELL.x + WELL.r, y: WATER_TOP, z: WELL.z },
  { x: 1170, y: WATER_TOP, z: 1025 },
  // Puente, pasarela de tubería y repisas bajo el puente.
  { x: 1200, y: G + 2, z: 1000 },
  { x: 1200, y: G + 3, z: 1118 },
  { x: 1182, y: WATER_TOP, z: 1000 },
  { x: 1218, y: WATER_TOP, z: 1005 },
  // Patio de contenedores (pasillos entre las pilas).
  { x: 900, y: G, z: 1127 },
  { x: 1050, y: G, z: 1155 },
  { x: 930, y: G, z: 1186 },
  { x: 1060, y: G, z: 1217 },
  { x: 900, y: G, z: 1244 },
  // Zona de carga: entre los camiones y sobre el andén.
  { x: 860, y: G, z: 955 },
  { x: 860, y: G, z: 1033 },
  { x: 892, y: G + 2, z: 955 },
  // Bodegas pequeñas: adentro de dos y en el techo de la del medio.
  { x: 900, y: G, z: 862 },
  { x: 1060, y: G, z: 862 },
  { x: 975, y: G + SMALL_WAREHOUSE_HEIGHT + 1, z: 845 },
  // Subestación y caminos del complejo.
  { x: 1308, y: G, z: 1055 },
  { x: 750, y: G, z: 1000 },
  { x: 1300, y: G, z: 1000 },
  { x: 783, y: G, z: 1200 },
  { x: 1267, y: G, z: 800 },
  { x: 1000, y: G, z: 911 },
  // Afuera del complejo, sobre los caminos que van a los bordes.
  { x: 600, y: G, z: 1000 },
  { x: 1400, y: G, z: 1000 },
  { x: 783, y: G, z: 1400 },
  { x: 1267, y: G, z: 600 },
];

/**
 * Botiquines (docs/mapa.md): escondidos o en lugares de riesgo: sótano oscuro, túnel del pozo,
 * debajo del puente, techos, entre los contenedores, arriba de la torre y la pasarela.
 */
const MEDKIT_POINTS: Vec3[] = [
  // Bodega: sótano oscuro, pasarela, pasillo oscuro bajo ella, estanterías y el lado norte.
  { x: 1000, y: 4, z: 1055 },
  { x: 1060, y: 4, z: 1055 },
  { x: 960, y: 4, z: 1055 },
  { x: 1000, y: G + 10, z: 936 },
  { x: 985, y: G + 10, z: 936 },
  { x: 1000, y: G, z: 935 },
  { x: 955, y: G, z: 970 },
  { x: 1000, y: G, z: 1050 },
  // Túnel de drenaje y repisas bajo el puente.
  { x: 1170, y: WATER_TOP, z: 1035 },
  { x: 1170, y: WATER_TOP, z: 1015 },
  { x: 1182, y: WATER_TOP, z: 1010 },
  { x: 1182, y: WATER_TOP, z: 995 },
  { x: 1218, y: WATER_TOP, z: 1012 },
  // Techo de la bodega pequeña del medio y arriba de la torre de agua.
  { x: 970, y: G + SMALL_WAREHOUSE_HEIGHT + 1, z: 850 },
  { x: 980, y: G + SMALL_WAREHOUSE_HEIGHT + 1, z: 840 },
  { x: TOWER.x + 11, y: TOWER.legTop + 1, z: TOWER.z },
  { x: TOWER.x, y: TOWER.legTop + 1, z: TOWER.z - 11 },
  // Entre los contenedores, la subestación y la zona de carga.
  { x: 1045, y: G, z: 1160 },
  { x: 935, y: G, z: 1190 },
  { x: 1055, y: G, z: 1222 },
  { x: 1305, y: G, z: 1060 },
  { x: 865, y: G, z: 990 },
];

/**
 * Último en pie (fase 11): dónde puede terminar la zona. Lugares abiertos del complejo y de los
 * caminos de afuera, con luz, todos a menos de 250 m del centro del mapa (así el centro del último
 * círculo no queda en una esquina). La zona se corre hacia uno al azar.
 */
const ZONE_CENTER_CANDIDATES: Vec3[] = [
  // Centro de la bodega y el camino al sur de ella.
  { x: 1000, y: G, z: 1000 },
  { x: 1000, y: G, z: 911 },
  // Cruces de caminos dentro del complejo (oeste, junto a la zona de carga, y este, junto al depósito).
  { x: 783, y: G, z: 1087 },
  { x: 783, y: G, z: 911 },
  { x: 1267, y: G, z: 1000 },
  { x: 1267, y: G, z: 1087 },
  // Patio de contenedores, al pie de la torre de agua.
  { x: 1000, y: G, z: 1140 },
  // Caminos que salen del complejo hacia los bordes.
  { x: 620, y: G, z: 1000 },
  { x: 1420, y: G, z: 1000 },
  { x: 783, y: G, z: 1380 },
  { x: 1267, y: G, z: 620 },
];

// Subnivel: armas en una de cada 6 salas y botiquines en otras (lejos de los spawns, como el resto).
const SPAWN_POSITIONS = SPAWNS.map((s) => s.pos);
const SUB_MIN_DIST = DROP_MIN_DIST_SPAWN_M / VOXEL_SIZE_M + 2;
WEAPON_SPAWN_POINTS.push(...subWeaponPoints(6, SPAWN_POSITIONS, SUB_MIN_DIST));
MEDKIT_POINTS.push(...subMedkitPoints(8, SPAWN_POSITIONS, SUB_MIN_DIST));

export const industrialComplex: MapDef = {
  id: 'industrial-complex',
  name: 'Complejo industrial',
  size: { x: SIZE, y: MAP_HEIGHT_VOXELS, z: SIZE },
  groundLevel: G,
  build,
  lights: [...warehouseLights(), ...outdoorLights(), ...subLights()],
  darkZones: [...WAREHOUSE_DARK_ZONES, ...outdoorDarkZones(), ...subDarkZones()],
  water: [...outdoorWater(), ...subWater()],
  pointsOfInterest: POINTS_OF_INTEREST,
  // Letrero gigante sobre la torre de agua: sirve para orientarse desde cualquier punto.
  beaconSigns: [{ text: 'ZETA-9', pos: { x: TOWER.x + 0.5, y: MAP_HEIGHT_VOXELS + 3, z: TOWER.z + 0.5 }, tint: 'magenta' }],
  spawns: SPAWNS,
  weaponSpawnPoints: WEAPON_SPAWN_POINTS,
  medkitPoints: MEDKIT_POINTS,
  ffaSpawns: WAREHOUSE_FFA_SPAWNS,
  // Por equipos: azul por el portón oeste y naranja por el este (con los repartidos de ese lado).
  teamSpawns: [
    [...SPAWNS.filter((s) => s.pos.x < 1000), ...WAREHOUSE_FFA_SPAWNS.filter((s) => s.pos.x < 930)],
    [...SPAWNS.filter((s) => s.pos.x > 1000), ...WAREHOUSE_FFA_SPAWNS.filter((s) => s.pos.x > 1070)],
  ],
  playAreas: { warehouse: WAREHOUSE_PLAY_AREA },
  botWaypoints: WAREHOUSE_BOT_WAYPOINTS,
  hillZones: WAREHOUSE_HILL_ZONES,
  zoneCenterCandidates: ZONE_CENTER_CANDIDATES,
};
