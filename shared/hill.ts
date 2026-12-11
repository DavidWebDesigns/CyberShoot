import { HILL_POINTS_PER_S, VOXEL_SIZE_M } from './constants';
import type { HillZone } from './maps/mapDef';
import type { TeamId } from './modes';

// La zona de Rey de la Colina (docs/modos.md → Rey de la Colina): quién está dentro, quién la
// controla y adónde rota. El servidor decide con esto los puntos (server/modes/kingOfTheHill.ts);
// el cliente lo usa para dibujarla y para saber si uno está dentro (client/render/hillZone.ts,
// client/hud/hillHud.ts). Las zonas están en el mapa (`hillZones`, en voxeles).

/** Margen bajo el piso de la zona (m): los pies apoyados justo en el piso cuentan como dentro. */
const FEET_SLACK_M = 0.05;

/** ¿Los pies de un jugador en (x, y, z) (m) están dentro de la zona? */
export function insideHill(zone: HillZone, x: number, y: number, z: number): boolean {
  const V = VOXEL_SIZE_M;
  const { min, max } = zone.box;
  return x >= min.x * V && x < max.x * V && z >= min.z * V && z < max.z * V && y >= min.y * V - FEET_SLACK_M && y < max.y * V;
}

/** Centro de la zona sobre su piso (m). */
export function hillCenter(zone: HillZone): { x: number; y: number; z: number } {
  const V = VOXEL_SIZE_M;
  const { min, max } = zone.box;
  return { x: ((min.x + max.x) / 2) * V, y: min.y * V, z: ((min.z + max.z) / 2) * V };
}

/** Distancia en horizontal (m) desde (x, z) hasta el borde de la zona (0 si está encima o dentro). */
export function hillDistance(zone: HillZone, x: number, z: number): number {
  const V = VOXEL_SIZE_M;
  const { min, max } = zone.box;
  const dx = Math.max(min.x * V - x, 0, x - max.x * V);
  const dz = Math.max(min.z * V - z, 0, z - max.z * V);
  return Math.hypot(dx, dz);
}

/** Alguien vivo dentro de la zona. */
export interface HillOccupant {
  id: number;
  team: TeamId | null;
}

/** Quién controla la zona. */
export interface HillControl {
  /** Por equipos: el equipo que suma (null = nadie). Sin equipos, siempre null. */
  team: TeamId | null;
  /** Sin equipos: el jugador que suma (0 = nadie). Por equipos, siempre 0. */
  playerId: number;
  /** Hay enemigos de dos bandos dentro: nadie suma. */
  contested: boolean;
}

export const HILL_EMPTY: HillControl = { team: null, playerId: 0, contested: false };

/**
 * Quién suma según quién está dentro: por equipos, el único equipo presente; sin equipos, el único
 * jugador. Si hay de dos bandos (dos equipos, o dos jugadores sin equipos), está disputada.
 */
export function hillControl(occupants: readonly HillOccupant[], teams: boolean): HillControl {
  if (occupants.length === 0) return HILL_EMPTY;
  if (!teams) return occupants.length === 1 ? { team: null, playerId: occupants[0]!.id, contested: false } : { team: null, playerId: 0, contested: true };
  const first = occupants[0]!.team;
  if (occupants.every((o) => o.team === first)) return { team: first, playerId: 0, contested: false };
  return { team: null, playerId: 0, contested: true };
}

/** Segundos enteros (lo que muestra el marcador); el margen evita que 30 × 1/30 dé 0.999… */
export function wholeSeconds(seconds: number): number {
  return Math.floor(seconds + 1e-6);
}

/** Puntos de la colina por un tiempo sumando (s): HILL_POINTS_PER_S por cada segundo entero. */
export function hillPoints(seconds: number): number {
  return Math.floor(wholeSeconds(seconds) * HILL_POINTS_PER_S);
}

/** La siguiente zona: cualquiera menos la actual (al azar con `random` de 0 a 1). */
export function nextHill(count: number, current: number, random: () => number): number {
  if (count <= 1) return 0;
  const pick = Math.min(count - 2, Math.floor(random() * (count - 1)));
  return pick >= current ? pick + 1 : pick;
}
