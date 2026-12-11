import { MODES, type ModeId } from '@cybershoot/shared/modes';
import { Deathmatch } from './deathmatch';
import type { GameMode } from './gameMode';

// Un modo nuevo para cada sala (cada partida lleva sus propios relojes y puntos).

export function createMode(id: ModeId): GameMode {
  switch (id) {
    case 'deathmatch':
    case 'teamDeathmatch':
    case 'practice':
      return new Deathmatch(MODES[id]);
  }
}

export type { GameMode, ModePlayer } from './gameMode';
