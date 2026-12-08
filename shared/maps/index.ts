import { industrialComplex } from './industrialComplex';
import type { MapDef } from './mapDef';

/** Todos los mapas del juego, por id. */
export const MAPS: Readonly<Record<string, MapDef>> = {
  [industrialComplex.id]: industrialComplex,
};

export const DEFAULT_MAP_ID = industrialComplex.id;

export function getMap(id: string): MapDef {
  const map = MAPS[id];
  if (!map) throw new Error(`Mapa desconocido: ${id}`);
  return map;
}
