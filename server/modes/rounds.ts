import { ROUND_END_S, ROUND_FREEZE_S } from '@cybershoot/shared/constants';
import { sideSwapRound, type ModeInfo, type TeamId } from '@cybershoot/shared/modes';
import type { MatchResult, RoundPhase, RoundState } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import { balancedTeam, enemiesByTeam, NO_CHANGES, pickMvp, type GameMode, type ModeActor, type ModeChanges, type ModePlayer } from './gameMode';

// Modos por rondas (docs/modos.md → Duelo 1 contra 1 y Eliminación 5 contra 5, estilo
// Counter-Strike): azul contra naranja (en el Duelo, un jugador por lado), sin reaparecer dentro de
// la ronda. Cada ronda empieza con ROUND_FREEZE_S de congelación (todos en su base, nadie camina ni
// dispara); la gana el equipo que elimina al otro o, al acabarse el tiempo, el que tiene más vivos
// (con los mismos, empate). Después, ROUND_END_S con todo quieto mostrando quién la ganó, y la
// siguiente. Gana la partida el primero en llegar a las rondas del modo; jugadas las rondas máximas,
// el que ganó más. A la mitad de las rondas máximas los equipos cambian de lado (de base). Si a un
// lado no le queda nadie, se espera (`waiting`: se juega libre, con reaparición) a que vuelva a
// haber alguien. La sala hace lo que cambia en el mundo al empezar cada ronda (`newRound`): todos a
// su base, drops nuevos, sin granadas. Las bajas no dan puntos y el suicidio no resta.

/** Para no quedar un tick corto al sumar 1/30 de a uno. */
const EPS = 1e-6;

/**
 * Quién gana una ronda con `alive` vivos de cada equipo [azul, naranja]: el que eliminó al otro
 * y, al acabarse el tiempo, el que tiene más vivos. undefined = sigue; null = empate (los dos sin
 * nadie, o los mismos vivos al acabarse el tiempo).
 */
export function roundOutcome(alive: readonly [number, number], timeUp: boolean): TeamId | null | undefined {
  const [blue, orange] = alive;
  if (blue === 0 && orange === 0) return null;
  if (orange === 0) return 0;
  if (blue === 0) return 1;
  if (!timeUp) return undefined;
  return blue === orange ? null : blue > orange ? 0 : 1;
}

/**
 * ¿Terminó la partida con `wins` rondas ganadas por equipo y `played` jugadas? Gana el primero en
 * `toWin`; jugadas `maxRounds` (puede pasar con rondas empatadas), el que ganó más, o empate.
 * undefined = sigue.
 */
export function matchOutcome(
  wins: readonly [number, number],
  played: number,
  toWin: number,
  maxRounds: number,
): { winnerTeam: TeamId | null; reason: MatchResult['reason'] } | undefined {
  const [blue, orange] = wins;
  if (blue >= toWin || orange >= toWin) return { winnerTeam: blue > orange ? 0 : 1, reason: 'score' };
  if (played < maxRounds) return undefined;
  return { winnerTeam: blue === orange ? null : blue > orange ? 0 : 1, reason: 'time' };
}

export class Rounds implements GameMode {
  private elapsed = 0;
  private phase: RoundPhase = 'waiting';
  /** Ronda en juego (o la última que terminó); 0 = ninguna todavía. */
  private number = 0;
  /** Rondas terminadas. */
  private played = 0;
  /** Segundos que le quedan a la fase (congelación, ronda o pausa). */
  private leftS = 0;
  private readonly wins: [number, number] = [0, 0];
  /** La última ronda terminada: el equipo que la ganó (null = empate). */
  private winner: TeamId | null = null;
  private swapped = false;
  /** Vivos y jugadores de cada equipo en el último tick. */
  private alive: [number, number] = [0, 0];
  private players: [number, number] = [0, 0];

  constructor(readonly info: ModeInfo) {
    if (info.maxRounds <= 0 || info.roundS <= 0) throw new Error(`${info.name} necesita rondas (maxRounds, roundS)`);
  }

  get elapsedS(): number {
    return this.elapsed;
  }

  /** Al que tiene menos jugadores; a igualdad, al que va perdiendo; después al azul. */
  onPlayerJoin(others: readonly ModePlayer[]): TeamId | null {
    return balancedTeam(others, this.wins);
  }

  /** Las bajas no dan rondas: morir solo te deja fuera hasta la siguiente. */
  onPlayerDeath(): void {}

  /** Se aparece esperando a que haya dos lados y durante la congelación; no en medio de una ronda. */
  canRespawn(): boolean {
    return this.phase === 'waiting' || this.phase === 'freeze';
  }

  areEnemies(a: ModePlayer, b: ModePlayer): boolean {
    return enemiesByTeam(true, a, b);
  }

  canDamage(attacker: ModePlayer | null, victim: ModePlayer): boolean {
    if (!attacker || attacker.id === victim.id) return true;
    return this.areEnemies(attacker, victim);
  }

  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean {
    if (status === 'blinded') return true;
    return this.canDamage(source, victim);
  }

  /**
   * Un tick: cuenta quién está vivo de cada lado y avanza la ronda. Avisa (`match`) cuando cambia
   * la fase o cuántos quedan, y `newRound` cuando empieza una ronda.
   */
  tick(dt: number, players: readonly ModeActor[]): Readonly<ModeChanges> {
    this.elapsed += dt;
    const alive: [number, number] = [0, 0];
    const total: [number, number] = [0, 0];
    for (const p of players) {
      if (p.team === null) continue;
      total[p.team]++;
      if (p.alive) alive[p.team]++;
    }
    let match = alive[0] !== this.alive[0] || alive[1] !== this.alive[1] || total[0] !== this.players[0] || total[1] !== this.players[1];
    this.alive = alive;
    this.players = total;
    const bothSides = total[0] > 0 && total[1] > 0;
    let newRound = false;
    switch (this.phase) {
      case 'waiting':
        if (bothSides) {
          this.beginRound();
          newRound = match = true;
        }
        break;
      case 'freeze':
        this.leftS -= dt;
        if (!bothSides) {
          this.wait();
          match = true;
        } else if (this.leftS <= EPS) {
          this.phase = 'live';
          this.leftS = this.info.roundS;
          match = true;
        }
        break;
      case 'live': {
        this.leftS -= dt;
        const outcome = roundOutcome(alive, this.leftS <= EPS);
        if (outcome !== undefined) {
          this.endRound(outcome);
          match = true;
        }
        break;
      }
      case 'over':
        this.leftS -= dt;
        if (this.leftS <= EPS) {
          if (bothSides) {
            this.beginRound();
            newRound = true;
          } else {
            this.wait();
          }
          match = true;
        }
        break;
    }
    return match ? { match, score: false, newRound } : NO_CHANGES;
  }

  /** Sin reloj de partida: el de cada ronda va en `round()`. */
  timeLeftS(): number {
    return 0;
  }

  /** Rondas ganadas por cada equipo. */
  teamScores(): [number, number] {
    return [this.wins[0], this.wins[1]];
  }

  hill(): null {
    return null;
  }

  spawnAllowed(): boolean {
    return true;
  }

  /** Pasada la mitad, cada equipo aparece en la base del otro. */
  spawnBase(team: TeamId | null): TeamId | null {
    if (team === null) return null;
    return this.swapped ? (team === 0 ? 1 : 0) : team;
  }

  round(): RoundState {
    return {
      number: this.number,
      phase: this.phase,
      leftS: Math.max(0, this.leftS),
      winner: this.winner,
      alive: [this.alive[0], this.alive[1]],
      players: [this.players[0], this.players[1]],
      swapped: this.swapped,
    };
  }

  royale(): null {
    return null;
  }

  royaleZone(): null {
    return null;
  }

  locked(): boolean {
    return this.phase === 'freeze' || this.phase === 'over';
  }

  /** Al terminar la ronda que decide: el MVP es el de más bajas (como en Deathmatch). */
  checkWinCondition(players: readonly ModePlayer[]): MatchResult | null {
    if (this.phase !== 'over') return null;
    const outcome = matchOutcome(this.wins, this.played, this.info.scoreLimit, this.info.maxRounds);
    if (!outcome) return null;
    return { reason: outcome.reason, winner: 0, winnerTeam: outcome.winnerTeam, mvp: pickMvp(players) };
  }

  reset(): void {
    this.elapsed = 0;
    this.phase = 'waiting';
    this.number = 0;
    this.played = 0;
    this.leftS = 0;
    this.wins[0] = 0;
    this.wins[1] = 0;
    this.winner = null;
    this.swapped = false;
    this.alive = [0, 0];
    this.players = [0, 0];
  }

  /** Rondas terminadas (pruebas). */
  get roundsPlayed(): number {
    return this.played;
  }

  private beginRound(): void {
    this.number = this.played + 1;
    this.phase = 'freeze';
    this.leftS = ROUND_FREEZE_S;
    this.winner = null;
  }

  private endRound(winner: TeamId | null): void {
    this.played++;
    this.winner = winner;
    if (winner !== null) this.wins[winner]++;
    this.phase = 'over';
    this.leftS = ROUND_END_S;
    // A la mitad, los equipos cambian de base desde la ronda siguiente.
    if (this.played === sideSwapRound(this.info)) this.swapped = !this.swapped;
  }

  private wait(): void {
    this.phase = 'waiting';
    this.leftS = 0;
    this.winner = null;
  }
}
