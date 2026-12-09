import { MAP_HEIGHT_VOXELS } from '../constants';
import { Random } from '../random';
import type { VoxelGrid } from '../voxelGrid';
import { G, SEED, SIZE, TOWER } from './industrial/layout';
import { buildOutdoors, buildRoads, buildTerrain, outdoorDarkZones, outdoorLights, outdoorWater } from './industrial/outdoors';
import { WAREHOUSE_DARK_ZONES, buildWarehouse, warehouseLights } from './industrial/warehouse';
import type { MapDef, PointOfInterest, SpawnPoint } from './mapDef';

// Mapa 1: complejo industrial cyberpunk de 1 km² (docs/mapa.md). Coordenadas en voxeles
// (1 voxel = 0.5 m); el mapa mide 2000 × 64 × 2000. Norte = +z, este = +x.
// Todo se genera por código con semillas fijas: cliente y servidor obtienen el mismo mapa.
// El plano está en industrial/layout.ts; la bodega en industrial/warehouse.ts; el resto en
// industrial/outdoors.ts.

function build(g: VoxelGrid): void {
  buildTerrain(g);
  buildRoads(g);
  buildWarehouse(g, new Random(SEED));
  buildOutdoors(g);
}

/** Lugares para la cámara libre (los 9 primeros van en las teclas 1–9). */
const POINTS_OF_INTEREST: PointOfInterest[] = [
  { id: 'bodega', label: 'Bodega (portón oeste)', pos: { x: 908, y: G + 5, z: 1000 }, lookAt: { x: 1000, y: G + 4, z: 985 } },
  { id: 'pasarela', label: 'Pasarela', pos: { x: 926, y: G + 14, z: 937 }, lookAt: { x: 1000, y: G + 8, z: 975 } },
  { id: 'sotano', label: 'Sótano (zona oscura)', pos: { x: 1020, y: 7, z: 1055 }, lookAt: { x: 930, y: 6, z: 1055 } },
  { id: 'torre', label: 'Torre de agua', pos: { x: TOWER.x + 0.5, y: TOWER.legTop + 4, z: TOWER.z - 10.5 }, lookAt: { x: 1000, y: G + 10, z: 1040 } },
  { id: 'pozo', label: 'Pozo', pos: { x: 1122, y: G + 10, z: 1028 }, lookAt: { x: 1145, y: 6, z: 1055 } },
  { id: 'tunel', label: 'Túnel de drenaje (zona oscura)', pos: { x: 1170.5, y: 9, z: 1046 }, lookAt: { x: 1170.5, y: 9, z: 1000 } },
  { id: 'puente', label: 'Puente y canal', pos: { x: 1150, y: G + 10, z: 950 }, lookAt: { x: 1200, y: G, z: 1000 } },
  { id: 'contenedores', label: 'Patio de contenedores', pos: { x: 940, y: G + 12, z: 1098 }, lookAt: { x: 995, y: G + 8, z: 1180 } },
  { id: 'vista', label: 'Vista aérea del complejo', pos: { x: 1000, y: 150, z: 760 }, lookAt: { x: 1010, y: G, z: 1060 } },
  { id: 'estanterias', label: 'Pasillos de estanterías', pos: { x: 930, y: G + 4, z: 974 }, lookAt: { x: 990, y: G + 3, z: 973 } },
  { id: 'oficina', label: 'Oficina', pos: { x: 1068, y: G + 5, z: 1047 }, lookAt: { x: 1092, y: G + 3, z: 1060 } },
  { id: 'pasillo-oscuro', label: 'Pasillo bajo la pasarela (zona oscura)', pos: { x: 1003, y: G + 4, z: 942 }, lookAt: { x: 1000, y: G + 3, z: 934 } },
  { id: 'exterior', label: 'Bodega desde afuera', pos: { x: 840, y: G + 40, z: 870 }, lookAt: { x: 1000, y: G + 8, z: 1000 } },
];

/**
 * Puntos de aparición: adentro de los portones oeste y este de la bodega, cuatro en cada uno,
 * mirando hacia el centro. Los modos (fase 8) suman spawns por equipo y repartidos.
 */
const SPAWN_ZS = [993, 997, 1003, 1007];
const SPAWNS: SpawnPoint[] = [
  ...SPAWN_ZS.map((z) => ({ pos: { x: 907, y: G + 2, z }, yaw: -Math.PI / 2 })),
  ...SPAWN_ZS.map((z) => ({ pos: { x: 1093, y: G + 2, z }, yaw: Math.PI / 2 })),
];

export const industrialComplex: MapDef = {
  id: 'industrial-complex',
  name: 'Complejo industrial',
  size: { x: SIZE, y: MAP_HEIGHT_VOXELS, z: SIZE },
  groundLevel: G,
  build,
  lights: [...warehouseLights(), ...outdoorLights()],
  darkZones: [...WAREHOUSE_DARK_ZONES, ...outdoorDarkZones()],
  water: outdoorWater(),
  pointsOfInterest: POINTS_OF_INTEREST,
  // Letrero gigante sobre la torre de agua: sirve para orientarse desde cualquier punto.
  beaconSigns: [{ text: 'ZETA-9', pos: { x: TOWER.x + 0.5, y: MAP_HEIGHT_VOXELS + 3, z: TOWER.z + 0.5 }, tint: 'magenta' }],
  spawns: SPAWNS,
};
