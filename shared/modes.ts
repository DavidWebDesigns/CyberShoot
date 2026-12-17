import {
  DM_MAX_PLAYERS,
  DM_SCORE_LIMIT,
  DM_TIME_LIMIT_S,
  DUEL_MAX_PLAYERS,
  DUEL_MAX_ROUNDS,
  DUEL_ROUND_S,
  DUEL_ROUNDS_TO_WIN,
  ELIM_MAX_PLAYERS,
  ELIM_MAX_ROUNDS,
  ELIM_ROUND_S,
  ELIM_ROUNDS_TO_WIN,
  KOTH_MAX_PLAYERS,
  KOTH_RESPAWN_S,
  KOTH_SCORE_LIMIT,
  KOTH_TIME_LIMIT_S,
  RESPAWN_S,
  ROOM_MAX_PLAYERS,
  ROYALE_MAX_PLAYERS,
  TDM_MAX_PLAYERS,
  TDM_SCORE_LIMIT,
} from './constants';

// Los modos de juego tal como los ven el cliente y el servidor (docs/modos.md): su nombre, si son
// por equipos, qué suma puntos, cuánto hay que hacer para ganar y en qué área del mapa se juegan.
// Las reglas viven en server/modes/ (una clase por modo); el cliente solo necesita esto para el
// menú y el HUD.

export type ModeId = 'practice' | 'deathmatch' | 'teamDeathmatch' | 'kingOfTheHill' | 'teamKingOfTheHill' | 'duel' | 'elimination' | 'lastStanding';

/** Equipo: 0 = azul (A), 1 = naranja (B). Los colores están en client/render/style.ts. */
export type TeamId = 0 | 1;

export interface ModeInfo {
  id: ModeId;
  name: string;
  /** Nombre que cabe en un botón del menú en el celular. */
  shortName: string;
  /** Texto corto para el menú. */
  description: string;
  /**
   * Por equipos (o por lados): azul contra naranja, sin fuego amigo, cada uno aparece en la base
   * de su equipo y el marcador se agrupa por equipo. En el Duelo cada lado es un jugador.
   */
  teams: boolean;
  /** Por equipos, todos se ven del color de su equipo; si no, cada uno del suyo (el Duelo). */
  teamColors: boolean;
  maxPlayers: number;
  /**
   * Qué suma puntos: las bajas (Deathmatch), el tiempo en la zona (Rey de la Colina), las rondas
   * ganadas (Duelo y Eliminación) o seguir vivo (Último en pie: gana el último, sin reaparecer).
   */
  objective: 'kills' | 'hill' | 'rounds' | 'survival';
  /** Puntos (bajas, puntos de la colina o rondas, del jugador o del equipo) para ganar; 0 = sin fin. */
  scoreLimit: number;
  /** Duración de la partida (s); 0 = sin fin (los modos por rondas no tienen reloj de partida). */
  timeLimitS: number;
  /** Por rondas: cuántas como mucho (si nadie llegó a `scoreLimit`) y cuánto dura cada una (s); 0 sin rondas. */
  maxRounds: number;
  roundS: number;
  /** Id del área jugable del mapa (`playAreas`), o null = todo el mapa. */
  playArea: string | null;
  /** Segundos muerto hasta reaparecer (por rondas, solo mientras se espera a que haya dos lados). */
  respawnS: number;
  /** Herramientas de prueba: llevar al jugador de un lugar a otro (P), muñecos, `cybershoot.give`. */
  practiceTools: boolean;
}

/** Lo que no cambia entre los modos sin rondas. */
const NO_ROUNDS = { maxRounds: 0, roundS: 0 } as const;

export const MODES: Readonly<Record<ModeId, ModeInfo>> = {
  deathmatch: {
    id: 'deathmatch',
    name: 'Deathmatch',
    shortName: 'Deathmatch',
    description: `Todos contra todos en la bodega · ${DM_SCORE_LIMIT} bajas`,
    teams: false,
    teamColors: false,
    maxPlayers: DM_MAX_PLAYERS,
    objective: 'kills',
    scoreLimit: DM_SCORE_LIMIT,
    timeLimitS: DM_TIME_LIMIT_S,
    ...NO_ROUNDS,
    playArea: 'warehouse',
    respawnS: RESPAWN_S,
    practiceTools: false,
  },
  teamDeathmatch: {
    id: 'teamDeathmatch',
    name: 'Deathmatch por equipos',
    shortName: 'Deathmatch equipos',
    description: `Azul contra naranja en la bodega · ${TDM_SCORE_LIMIT} bajas`,
    teams: true,
    teamColors: true,
    maxPlayers: TDM_MAX_PLAYERS,
    objective: 'kills',
    scoreLimit: TDM_SCORE_LIMIT,
    timeLimitS: DM_TIME_LIMIT_S,
    ...NO_ROUNDS,
    playArea: 'warehouse',
    respawnS: RESPAWN_S,
    practiceTools: false,
  },
  kingOfTheHill: {
    id: 'kingOfTheHill',
    name: 'Rey de la Colina',
    shortName: 'Rey de la Colina',
    description: `Todos contra todos por la zona que rota · ${KOTH_SCORE_LIMIT} puntos`,
    teams: false,
    teamColors: false,
    maxPlayers: KOTH_MAX_PLAYERS,
    objective: 'hill',
    scoreLimit: KOTH_SCORE_LIMIT,
    timeLimitS: KOTH_TIME_LIMIT_S,
    ...NO_ROUNDS,
    playArea: 'warehouse',
    respawnS: KOTH_RESPAWN_S,
    practiceTools: false,
  },
  teamKingOfTheHill: {
    id: 'teamKingOfTheHill',
    name: 'Rey de la Colina por equipos',
    shortName: 'Colina por equipos',
    description: `Azul contra naranja por la zona que rota · ${KOTH_SCORE_LIMIT} puntos`,
    teams: true,
    teamColors: true,
    maxPlayers: KOTH_MAX_PLAYERS,
    objective: 'hill',
    scoreLimit: KOTH_SCORE_LIMIT,
    timeLimitS: KOTH_TIME_LIMIT_S,
    ...NO_ROUNDS,
    playArea: 'warehouse',
    respawnS: KOTH_RESPAWN_S,
    practiceTools: false,
  },
  duel: {
    id: 'duel',
    name: 'Duelo 1 contra 1',
    shortName: 'Duelo 1v1',
    description: `Uno contra uno por rondas, sin reaparecer · ${DUEL_ROUNDS_TO_WIN} rondas`,
    teams: true,
    teamColors: false,
    maxPlayers: DUEL_MAX_PLAYERS,
    objective: 'rounds',
    scoreLimit: DUEL_ROUNDS_TO_WIN,
    timeLimitS: 0,
    maxRounds: DUEL_MAX_ROUNDS,
    roundS: DUEL_ROUND_S,
    playArea: 'warehouse',
    respawnS: RESPAWN_S,
    practiceTools: false,
  },
  elimination: {
    id: 'elimination',
    name: 'Eliminación 5 contra 5',
    shortName: 'Eliminación 5v5',
    description: `Azul contra naranja por rondas, sin reaparecer · ${ELIM_ROUNDS_TO_WIN} rondas`,
    teams: true,
    teamColors: true,
    maxPlayers: ELIM_MAX_PLAYERS,
    objective: 'rounds',
    scoreLimit: ELIM_ROUNDS_TO_WIN,
    timeLimitS: 0,
    maxRounds: ELIM_MAX_ROUNDS,
    roundS: ELIM_ROUND_S,
    playArea: 'warehouse',
    respawnS: RESPAWN_S,
    practiceTools: false,
  },
  lastStanding: {
    id: 'lastStanding',
    name: 'Último en pie',
    shortName: 'Último en pie',
    description: `Todos contra todos en el mapa completo, sin reaparecer · la zona se cierra`,
    teams: false,
    teamColors: false,
    maxPlayers: ROYALE_MAX_PLAYERS,
    objective: 'survival',
    scoreLimit: 0,
    timeLimitS: 0,
    ...NO_ROUNDS,
    playArea: null,
    // Solo mientras se espera a que haya con quién jugar (después no se reaparece).
    respawnS: RESPAWN_S,
    practiceTools: false,
  },
  practice: {
    id: 'practice',
    name: 'Práctica libre',
    shortName: 'Práctica libre',
    description: 'Todo el mapa, sin fin, con herramientas de prueba',
    teams: false,
    teamColors: false,
    maxPlayers: ROOM_MAX_PLAYERS,
    objective: 'kills',
    scoreLimit: 0,
    timeLimitS: 0,
    ...NO_ROUNDS,
    playArea: null,
    respawnS: RESPAWN_S,
    practiceTools: true,
  },
};

/** En el orden del menú. */
export const MODE_IDS: readonly ModeId[] = ['deathmatch', 'teamDeathmatch', 'kingOfTheHill', 'teamKingOfTheHill', 'duel', 'elimination', 'lastStanding', 'practice'];

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODE_IDS as readonly string[]).includes(value);
}

export function isTeamId(value: unknown): value is TeamId {
  return value === 0 || value === 1;
}

/**
 * Por rondas: después de qué ronda los equipos cambian de lado (de base), a la mitad de las rondas
 * como mucho (Eliminación: 15 → después de la 7; Duelo: 9 → después de la 4). 0 = nunca.
 */
export function sideSwapRound(info: Pick<ModeInfo, 'maxRounds'>): number {
  return Math.floor(info.maxRounds / 2);
}
