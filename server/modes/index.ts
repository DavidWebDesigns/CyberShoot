import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { MODES, type ModeId } from '@cybershoot/shared/modes';
import { Deathmatch } from './deathmatch';
import type { GameMode } from './gameMode';
import { KingOfTheHill } from './kingOfTheHill';
import { Rounds } from './rounds';

// Un modo nuevo para cada sala (cada partida lleva sus propios relojes y puntos). Algunos modos
// usan cosas del mapa (Rey de la Colina, sus `hillZones`) y el azar de la sala (con semilla).

export function createMode(id: ModeId, map?: MapDef, random: () => number = Math.random): GameMode {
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
  }
}

export type { GameMode, ModeActor, ModePlayer } from './gameMode';
