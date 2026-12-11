import {
  DM_MAX_PLAYERS,
  DM_SCORE_LIMIT,
  DM_TIME_LIMIT_S,
  ROOM_MAX_PLAYERS,
  TDM_MAX_PLAYERS,
  TDM_SCORE_LIMIT,
} from './constants';

// Los modos de juego tal como los ven el cliente y el servidor (docs/modos.md): su nombre, si son
// por equipos, cuánto hay que hacer para ganar y en qué área del mapa se juegan. Las reglas viven
// en server/modes/ (una clase por modo); el cliente solo necesita esto para el menú y el HUD.

export type ModeId = 'practice' | 'deathmatch' | 'teamDeathmatch';

/** Equipo: 0 = azul (A), 1 = naranja (B). Los colores están en client/render/style.ts. */
export type TeamId = 0 | 1;

export interface ModeInfo {
  id: ModeId;
  name: string;
  /** Texto corto para el menú. */
  description: string;
  teams: boolean;
  maxPlayers: number;
  /** Bajas (del jugador o del equipo) para ganar; 0 = sin fin. */
  scoreLimit: number;
  /** Duración de la partida (s); 0 = sin fin. */
  timeLimitS: number;
  /** Id del área jugable del mapa (`playAreas`), o null = todo el mapa. */
  playArea: string | null;
  /** Herramientas de prueba: llevar al jugador de un lugar a otro (P), muñecos, `cybershoot.give`. */
  practiceTools: boolean;
}

export const MODES: Readonly<Record<ModeId, ModeInfo>> = {
  deathmatch: {
    id: 'deathmatch',
    name: 'Deathmatch',
    description: `Todos contra todos en la bodega · ${DM_SCORE_LIMIT} bajas`,
    teams: false,
    maxPlayers: DM_MAX_PLAYERS,
    scoreLimit: DM_SCORE_LIMIT,
    timeLimitS: DM_TIME_LIMIT_S,
    playArea: 'warehouse',
    practiceTools: false,
  },
  teamDeathmatch: {
    id: 'teamDeathmatch',
    name: 'Deathmatch por equipos',
    description: `Azul contra naranja en la bodega · ${TDM_SCORE_LIMIT} bajas`,
    teams: true,
    maxPlayers: TDM_MAX_PLAYERS,
    scoreLimit: TDM_SCORE_LIMIT,
    timeLimitS: DM_TIME_LIMIT_S,
    playArea: 'warehouse',
    practiceTools: false,
  },
  practice: {
    id: 'practice',
    name: 'Práctica libre',
    description: 'Todo el mapa, sin fin, con herramientas de prueba',
    teams: false,
    maxPlayers: ROOM_MAX_PLAYERS,
    scoreLimit: 0,
    timeLimitS: 0,
    playArea: null,
    practiceTools: true,
  },
};

/** En el orden del menú. */
export const MODE_IDS: readonly ModeId[] = ['deathmatch', 'teamDeathmatch', 'practice'];

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODE_IDS as readonly string[]).includes(value);
}

export function isTeamId(value: unknown): value is TeamId {
  return value === 0 || value === 1;
}
