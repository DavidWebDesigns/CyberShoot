import { SUICIDE_PENALTY } from '@cybershoot/shared/constants';
import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { MatchResult } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import { pickMvp, type GameMode, type ModePlayer } from './gameMode';

// Deathmatch (docs/modos.md): cada uno por su cuenta, con reaparición; gana el primero en llegar
// a las bajas del modo o el que tenga más cuando se acaba el tiempo. Con `teams` es Deathmatch por
// equipos: azul contra naranja, cuentan las bajas del equipo y no hay fuego amigo (la cegadora sí
// ciega a los compañeros, y lo propio siempre le hace daño a uno mismo). La práctica libre es esta
// misma clase sin límites: nunca termina y un suicidio no resta.

export class Deathmatch implements GameMode {
  private elapsed = 0;
  private readonly scores: [number, number] = [0, 0];

  constructor(readonly info: ModeInfo) {}

  get elapsedS(): number {
    return this.elapsed;
  }

  /** Por equipos: al que tiene menos jugadores; a igualdad, al que va perdiendo; después al azul. */
  onPlayerJoin(others: readonly ModePlayer[]): TeamId | null {
    if (!this.info.teams) return null;
    const count = [0, 0];
    for (const p of others) if (p.team !== null) count[p.team]!++;
    if (count[0] !== count[1]) return count[0]! < count[1]! ? 0 : 1;
    if (this.scores[0] !== this.scores[1]) return this.scores[0] < this.scores[1] ? 0 : 1;
    return 0;
  }

  /** Una baja suma al que mató (y a su equipo); un suicidio resta SUICIDE_PENALTY (no en práctica). */
  onPlayerDeath(victim: ModePlayer, killer: ModePlayer | null): void {
    if (killer && killer.id !== victim.id) {
      if (this.info.teams && killer.team !== null) this.scores[killer.team]++;
      return;
    }
    if (this.info.scoreLimit <= 0) return;
    victim.stats.kills -= SUICIDE_PENALTY;
    if (this.info.teams && victim.team !== null) this.scores[victim.team] -= SUICIDE_PENALTY;
  }

  canRespawn(): boolean {
    return true;
  }

  areEnemies(a: ModePlayer, b: ModePlayer): boolean {
    if (a.id === b.id) return false;
    return !this.info.teams || a.team === null || a.team !== b.team;
  }

  canDamage(attacker: ModePlayer | null, victim: ModePlayer): boolean {
    if (!attacker || attacker.id === victim.id) return true;
    return this.areEnemies(attacker, victim);
  }

  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean {
    if (status === 'blinded') return true;
    return this.canDamage(source, victim);
  }

  tick(dt: number): void {
    this.elapsed += dt;
  }

  timeLeftS(): number {
    return this.info.timeLimitS > 0 ? Math.max(0, this.info.timeLimitS - this.elapsed) : 0;
  }

  teamScores(): [number, number] | null {
    return this.info.teams ? [this.scores[0], this.scores[1]] : null;
  }

  checkWinCondition(players: readonly ModePlayer[]): MatchResult | null {
    const { scoreLimit, timeLimitS, teams } = this.info;
    const timeUp = timeLimitS > 0 && this.elapsed >= timeLimitS;
    if (teams) {
      const [blue, orange] = this.scores;
      const reached = scoreLimit > 0 && (blue >= scoreLimit || orange >= scoreLimit);
      if (!reached && !timeUp) return null;
      const winnerTeam: TeamId | null = blue === orange ? null : blue > orange ? 0 : 1;
      return { reason: reached ? 'score' : 'time', winner: 0, winnerTeam, mvp: pickMvp(players) };
    }
    const leader = pickMvp(players);
    const top = players.find((p) => p.id === leader);
    const reached = scoreLimit > 0 && top !== undefined && top.stats.kills >= scoreLimit;
    if (!reached && !timeUp) return null;
    // Al terminar el tiempo, empate si hay dos con las mismas bajas arriba (el MVP se desempata por daño).
    const tied = top !== undefined && players.some((p) => p.id !== top.id && p.stats.kills === top.stats.kills);
    return { reason: reached ? 'score' : 'time', winner: top && (reached || !tied) ? top.id : 0, winnerTeam: null, mvp: leader };
  }

  reset(): void {
    this.elapsed = 0;
    this.scores[0] = 0;
    this.scores[1] = 0;
  }
}
