import { MODES, type ModeId, type TeamId } from '@cybershoot/shared/modes';
import type { MatchMessage } from '@cybershoot/shared/protocol';
import { TEAM_COLORS } from '../render/style';

// Reloj y puntos de la partida arriba al centro (docs/hud-movil-ajustes.md → HUD). Deathmatch:
// el tiempo que queda, tus bajas, las del que va primero y la meta. Por equipos: las bajas de cada
// equipo con su color (el tuyo resaltado). Rey de la Colina: lo mismo con los puntos de la zona, y
// por equipos con una barra hacia la meta debajo de cada número. En práctica libre no se muestra.
// El reloj lo cuenta el cliente desde el último mensaje `match` (el servidor manda otro en cada cambio).

/** Estado de la partida tal como llegó, con cuándo llegó (para contar el reloj). */
export interface MatchState extends MatchMessage {
  receivedAtMs: number;
}

/** Segundos que quedan según el último `match` (jugando: de la partida; terminada: para la próxima). */
export function matchSecondsLeft(match: MatchState, nowMs: number): number {
  return Math.max(0, match.timeLeftS - (nowMs - match.receivedAtMs) / 1000);
}

/** 7:05 */
export function formatClock(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface MatchHudData {
  mode: ModeId;
  /** Tus puntos del modo: bajas, o puntos de la colina. */
  myScore: number;
  /** El que va primero (sin equipos, sin contarte), o null si no hay nadie más. */
  leader: { name: string; score: number } | null;
  myTeam: TeamId | null;
}

export class MatchHud {
  private readonly clock = document.createElement('b');
  private readonly left = document.createElement('span');
  private readonly right = document.createElement('span');
  private readonly goal = document.createElement('span');
  private lastText = '';

  constructor(private readonly root: HTMLElement) {
    this.clock.className = 'match-clock';
    this.left.className = 'match-side';
    this.right.className = 'match-side';
    this.goal.className = 'match-goal';
    root.replaceChildren(this.left, this.clock, this.right, this.goal);
    root.hidden = true;
  }

  update(match: MatchState | null, nowMs: number, data: MatchHudData): void {
    const info = match ? MODES[match.mode] : null;
    if (!match || !info || (info.scoreLimit === 0 && info.timeLimitS === 0)) {
      this.root.hidden = true;
      this.lastText = '';
      return;
    }
    this.root.hidden = false;
    const clock = match.phase === 'playing' ? formatClock(matchSecondsLeft(match, nowMs)) : 'FIN';
    let left: string;
    let right: string;
    if (match.teamScores) {
      left = String(match.teamScores[0]);
      right = String(match.teamScores[1]);
    } else {
      left = `TÚ ${data.myScore}`;
      right = data.leader ? `1° ${data.leader.name.toUpperCase()} ${data.leader.score}` : '1° —';
    }
    const text = `${left}|${clock}|${right}|${match.scoreLimit}|${data.myTeam}`;
    if (text === this.lastText) return;
    this.lastText = text;
    this.clock.textContent = clock;
    this.left.textContent = left;
    this.right.textContent = right;
    this.goal.textContent = match.scoreLimit > 0 ? `META ${match.scoreLimit}` : '';
    const teams = match.teamScores !== null;
    this.root.classList.toggle('teams', teams);
    // Barras de puntos por equipo hacia la meta (Rey de la Colina).
    const bars = teams && info.objective === 'hill' && match.scoreLimit > 0;
    this.root.classList.toggle('bars', bars);
    if (bars && match.teamScores) {
      this.left.style.setProperty('--p', String(Math.min(1, Math.max(0, match.teamScores[0] / match.scoreLimit))));
      this.right.style.setProperty('--p', String(Math.min(1, Math.max(0, match.teamScores[1] / match.scoreLimit))));
    }
    this.left.style.setProperty('--c', teams ? TEAM_COLORS[0] : 'var(--hud-accent)');
    this.right.style.setProperty('--c', teams ? TEAM_COLORS[1] : 'var(--hud-text)');
    this.left.classList.toggle('mine', teams && data.myTeam === 0);
    this.right.classList.toggle('mine', teams && data.myTeam === 1);
  }
}
