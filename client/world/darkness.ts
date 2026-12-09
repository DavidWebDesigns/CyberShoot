import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';

// ¿Hay luz ambiental en un punto? Fuera de las zonas oscuras del mapa (MapDef.darkZones) la luz
// ambiental está en todo el mapa; adentro no hay ninguna (docs/arte.md). Lo usan los
// personajes y el arma (que no leen la luz por voxel) y el encandilamiento de las gafas.

/** true si el punto (en metros) está dentro de una zona oscura. */
export function inDarkZone(map: MapDef, xM: number, yM: number, zM: number): boolean {
  const x = xM / VOXEL_SIZE_M;
  const y = yM / VOXEL_SIZE_M;
  const z = zM / VOXEL_SIZE_M;
  for (const zone of map.darkZones) {
    if (x >= zone.min.x && x < zone.max.x && y >= zone.min.y && y < zone.max.y && z >= zone.min.z && z < zone.max.z) return true;
  }
  return false;
}
