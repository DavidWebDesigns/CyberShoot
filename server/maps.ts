import { getMap } from '@cybershoot/shared/maps/index';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';

// El servidor genera cada mapa una sola vez (con el mismo código y semilla que el cliente, así
// que el mapa nunca viaja por la red) y todas las salas de ese mapa comparten la grilla, que
// solo se lee. Se genera la primera vez que una sala lo pide (~43 MB el mapa 1).

export interface LoadedMap {
  def: MapDef;
  grid: VoxelGrid;
}

const loaded = new Map<string, LoadedMap>();

export function loadMap(mapId: string, log: (message: string) => void = () => {}): LoadedMap {
  const cached = loaded.get(mapId);
  if (cached) return cached;
  const def = getMap(mapId);
  const start = performance.now();
  const grid = new VoxelGrid(def.size.x, def.size.y, def.size.z);
  def.build(grid);
  log(`[mapa] "${def.name}" generado en ${(performance.now() - start).toFixed(0)} ms`);
  const map = { def, grid };
  loaded.set(mapId, map);
  return map;
}
