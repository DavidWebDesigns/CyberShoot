import { CHUNK_SIZE, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { Box3, MapDef } from '@cybershoot/shared/maps/mapDef';

// ¿Hay luz ambiental en un punto? Fuera de las zonas oscuras del mapa (MapDef.darkZones) la luz
// ambiental está en todo el mapa; adentro no hay ninguna (docs/arte.md). Lo usan los
// personajes y el arma (que no leen la luz por voxel) y el encandilamiento de las gafas.
//
// El subnivel suma cientos de zonas: se agrupan por columna de chunks para revisar solo las cercanas.

const SHIFT = Math.log2(CHUNK_SIZE);
const indexes = new WeakMap<MapDef, Map<number, Box3[]>>();

const columnKey = (cx: number, cz: number): number => cx * 65536 + cz;

function indexOf(map: MapDef): Map<number, Box3[]> {
  let index = indexes.get(map);
  if (index) return index;
  index = new Map();
  for (const zone of map.darkZones) {
    for (let cz = zone.min.z >> SHIFT; cz <= (zone.max.z - 1) >> SHIFT; cz++)
      for (let cx = zone.min.x >> SHIFT; cx <= (zone.max.x - 1) >> SHIFT; cx++) {
        const key = columnKey(cx, cz);
        const list = index.get(key);
        if (list) list.push(zone);
        else index.set(key, [zone]);
      }
  }
  indexes.set(map, index);
  return index;
}

/** true si el punto (en metros) está dentro de una zona oscura. */
export function inDarkZone(map: MapDef, xM: number, yM: number, zM: number): boolean {
  const x = xM / VOXEL_SIZE_M;
  const y = yM / VOXEL_SIZE_M;
  const z = zM / VOXEL_SIZE_M;
  const zones = indexOf(map).get(columnKey(Math.floor(x) >> SHIFT, Math.floor(z) >> SHIFT));
  if (!zones) return false;
  for (const zone of zones) {
    if (x >= zone.min.x && x < zone.max.x && y >= zone.min.y && y < zone.max.y && z >= zone.min.z && z < zone.max.z) return true;
  }
  return false;
}
