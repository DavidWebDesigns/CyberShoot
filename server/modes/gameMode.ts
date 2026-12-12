import type { DamageCause } from '@cybershoot/shared/combat';
import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { HillState, MatchResult, RoundState, RoyaleState } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import type { ZoneCircle } from '@cybershoot/shared/zone';
import type { PlayerStats } from '../stats';

// Interfaz común de los modos (docs/modos.md). La sala (server/room.ts) no sabe de reglas: le
// pregunta al modo activo a qué equipo va cada uno, quién le puede hacer daño a quién, quién
// reaparece y dónde, cómo cuenta cada muerte, qué pasa en la zona de la colina, cuándo empieza una
// ronda y cuándo está todo congelado, dónde está la zona que se cierra (Último en pie) y cuándo
// termina la partida. Un archivo por modo.

/** Lo que un modo ve de un jugador. Las estadísticas son las del marcador (el modo las puede tocar). */
export interface ModePlayer {
  readonly id: number;
  readonly team: TeamId | null;
  readonly stats: PlayerStats;
}

/** Un jugador con su cuerpo: lo que el modo mira cada tick (la zona de la colina). Pies en m. */
export interface ModeActor extends ModePlayer {
  readonly alive: boolean;
  readonly body: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * Lo que cambió en un tick: hay que avisar el estado de la partida (`match`) o el marcador
 * (`score`); por rondas (y al empezar Último en pie), empieza una ronda nueva (`newRound`: la sala
 * lleva a todos a su punto de partida, regenera los drops y borra las granadas).
 */
export interface ModeChanges {
  match: boolean;
  score: boolean;
  newRound: boolean;
}

export const NO_CHANGES: Readonly<ModeChanges> = { match: false, score: false, newRound: false };

export interface GameMode {
  readonly info: ModeInfo;
  /** Segundos de partida jugados (los cuenta `tick`). */
  readonly elapsedS: number;
  /** Entra un jugador: su equipo (null sin equipos). `others` = los que ya están en la sala. */
  onPlayerJoin(others: readonly ModePlayer[]): TeamId | null;
  /** Murió `victim`; `killer` = quien lo mató, o null si fue un suicidio (caída, granada propia). */
  onPlayerDeath(victim: ModePlayer, killer: ModePlayer | null): void;
  /** ¿Puede reaparecer (o entrar vivo) ahora? Por rondas, no mientras se pelea una ronda. */
  canRespawn(player: ModePlayer): boolean;
  /** ¿`a` y `b` son enemigos? (sin equipos, todos lo son entre sí). */
  areEnemies(a: ModePlayer, b: ModePlayer): boolean;
  /** ¿`attacker` le hace daño a `victim` con `cause`? (fuego amigo). A sí mismo, siempre. */
  canDamage(attacker: ModePlayer | null, victim: ModePlayer, cause: DamageCause): boolean;
  /** ¿La granada de `source` le pone `status` a `victim`? (la cegadora ciega también a los compañeros). */
  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean;
  /** Avanza los relojes del modo; `players` = los que están en la sala (para la zona de la colina). */
  tick(dt: number, players: readonly ModeActor[]): Readonly<ModeChanges>;
  /** Segundos que le quedan a la partida (0 = sin límite de tiempo). */
  timeLeftS(): number;
  /** Puntos de cada equipo [azul, naranja] (bajas o puntos de la colina), o null sin equipos. */
  teamScores(): [number, number] | null;
  /** Rey de la Colina: la zona activa, la siguiente y quién la controla; null en los demás modos. */
  hill(): HillState | null;
  /** ¿Se puede reaparecer en (x, z) (m)? Rey de la Colina no deja aparecer en la zona ni junto a ella. */
  spawnAllowed(x: number, z: number): boolean;
  /** La base (`teamSpawns` del mapa) donde aparece `team`: por rondas, los equipos cambian de lado a la mitad. */
  spawnBase(team: TeamId | null): TeamId | null;
  /** Por rondas: la ronda en juego; null en los demás modos. */
  round(): RoundState | null;
  /**
   * ¿Todo congelado? (congelación al empezar una ronda y pausa al terminarla): se puede mirar
   * alrededor, recargar y cambiar de arma, pero no caminar, saltar, disparar, lanzar ni recoger.
   */
  locked(): boolean;
  /** Último en pie: vivos, los que empezaron y la zona (para el mensaje `match`); null en los demás modos. */
  royale(): RoyaleState | null;
  /** Último en pie: dónde está ahora el borde de la zona y cuánto daño por segundo hace afuera; null sin zona. */
  royaleZone(): { circle: ZoneCircle; dps: number } | null;
  /** ¿Terminó la partida? `players` = los que están en la sala (con quién sigue vivo). */
  checkWinCondition(players: readonly ModeActor[]): MatchResult | null;
  /** Empieza una partida nueva: relojes y puntos de equipo a cero. */
  reset(): void;
}

/**
 * MVP de una partida: más bajas; a igualdad, más daño; después menos muertes; después quien
 * entró primero (id más bajo). 0 si no hay nadie. Con `first`, antes que todo cuenta eso (Rey de
 * la Colina: el tiempo en la colina).
 */
export function pickMvp(players: readonly ModePlayer[], first?: (stats: PlayerStats) => number): number {
  let best: ModePlayer | null = null;
  for (const p of players) {
    if (!best) {
      best = p;
      continue;
    }
    const a = p.stats;
    const b = best.stats;
    const fa = first ? first(a) : 0;
    const fb = first ? first(b) : 0;
    if (fa !== fb) {
      if (fa > fb) best = p;
      continue;
    }
    if (a.kills !== b.kills ? a.kills > b.kills : a.damage !== b.damage ? a.damage > b.damage : a.deaths !== b.deaths ? a.deaths < b.deaths : p.id < best.id) best = p;
  }
  return best?.id ?? 0;
}

/** Por equipos, a qué equipo va el que entra: al que tiene menos jugadores; a igualdad, al que va perdiendo; después al azul. */
export function balancedTeam(others: readonly ModePlayer[], scores: readonly [number, number]): TeamId {
  const count = [0, 0];
  for (const p of others) if (p.team !== null) count[p.team]!++;
  if (count[0] !== count[1]) return count[0]! < count[1]! ? 0 : 1;
  if (scores[0] !== scores[1]) return scores[0] < scores[1] ? 0 : 1;
  return 0;
}

/** Sin equipos todos son enemigos entre sí; por equipos, los del otro equipo. Uno mismo nunca. */
export function enemiesByTeam(teams: boolean, a: ModePlayer, b: ModePlayer): boolean {
  if (a.id === b.id) return false;
  return !teams || a.team === null || a.team !== b.team;
}
