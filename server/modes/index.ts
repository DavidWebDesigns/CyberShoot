import { VOXEL_SIZE_M, ZONE_START_RADIUS_M } from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { MODES, type ModeId } from '@cybershoot/shared/modes';
import type { ZoneSchedule } from '@cybershoot/shared/zone';
import { Deathmatch } from './deathmatch';
import type { GameMode } from './gameMode';
import { KingOfTheHill } from './kingOfTheHill';
import { LastStanding } from './lastStanding';
import { Rounds } from './rounds';

// Un modo nuevo para cada sala (cada partida lleva sus propios relojes y puntos). Algunos modos
// usan cosas del mapa (Rey de la Colina, sus `hillZones`; Último en pie, su tamaño y los
// `zoneCenterCandidates`) y el azar de la sala (con semilla).

export interface CreateModeOptions {
  /** Último en pie: tiempos de la zona (las pruebas usan unos más cortos). */
  zoneSchedule?: ZoneSchedule;
}

export function createMode(id: ModeId, map?: MapDef, random: () => number = Math.random, options: CreateModeOptions = {}): GameMode {
  switch (id) {
    case 'deathmatch':
    case 'teamDeathmatch':
    case 'practice':
      return new Deathmatch(MODES[id]);
    case 'kingOfTheHill':
    case 'teamKingOfTheHill':
      return new KingOfTheHill(MODES[id], map?.hillZones ?? [], random);
    case 'duel':
    case 'elimination':
      return new Rounds(MODES[id]);
    case 'lastStanding': {
      const V = VOXEL_SIZE_M;
      // El primer círculo, centrado en el mapa (sin mapa, en el de 1 km²).
      const cx = map ? (map.size.x * V) / 2 : 500;
      const cz = map ? (map.size.z * V) / 2 : 500;
      const centers = (map?.zoneCenterCandidates ?? []).map((c) => ({ x: (c.x + 0.5) * V, z: (c.z + 0.5) * V }));
      return new LastStanding(MODES[id], { start: { x: cx, z: cz, r: ZONE_START_RADIUS_M }, centers, random, schedule: options.zoneSchedule });
    }
  }
}

export type { GameMode, ModeActor, ModePlayer } from './gameMode';
