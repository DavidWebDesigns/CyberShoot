import { MODES, type ModeId, type TeamId } from '@cybershoot/shared/modes';
import type { MatchMessage, RoundState } from '@cybershoot/shared/protocol';

// Reloj y puntos de la partida arriba al centro (docs/hud-movil-ajustes.md → HUD). Deathmatch:
// el tiempo que queda, tus bajas, las del que va primero y la meta. Por equipos: las bajas de cada
// equipo con su color (el tuyo resaltado). Rey de la Colina: lo mismo con los puntos de la zona, y
// por equipos con una barra hacia la meta debajo de cada número. Por rondas (Duelo, Eliminación):
// las rondas ganadas de cada lado (en el Duelo, con el nombre de cada uno), quiénes siguen vivos
// (● vivo, ○ muerto), el reloj de la ronda y el número de ronda. En práctica libre no se muestra.
// El reloj lo cuenta el cliente desde el último mensaje `match` (el servidor manda otro en cada cambio).

/** Estado de la partida tal como llegó, con cuándo llegó (para contar el reloj). */
export interface MatchState extends MatchMessage {
  receivedAtMs: number;
}

/** Segundos que quedan según el último `match` (jugando: de la partida; terminada: para la próxima). */
export function matchSecondsLeft(match: MatchState, nowMs: number): number {
  return Math.max(0, match.timeLeftS - (nowMs - match.receivedAtMs) / 1000);
}

/** Por rondas: segundos que le quedan a la fase de la ronda (congelación, ronda o pausa). */
export function roundSecondsLeft(match: MatchState, round: RoundState, nowMs: number): number {
  return Math.max(0, round.leftS - (nowMs - match.receivedAtMs) / 1000);
}

/** Vivos (●) y muertos (○) de un lado. */
export function alivePips(alive: number, players: number): string {
  return '●'.repeat(Math.max(0, alive)) + '○'.repeat(Math.max(0, players - alive));
}

/** 7:05 */
export function formatClock(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Cómo se muestra un lado (equipo): su nombre (vacío = solo el número) y su color. */
export interface SideLabel {
  label: string;
  color: string;
}

export interface MatchHudData {
  mode: ModeId;
  /** Tus puntos del modo: bajas, o puntos de la colina. */
  myScore: number;
  /** El que va primero (sin equipos, sin contarte), o null si no hay nadie más. */
  leader: { name: string; score: number } | null;
  myTeam: TeamId | null;
  /** Por equipos: cada lado [azul, naranja]; en el Duelo, el nombre y el color de cada jugador. */
  sides: readonly [SideLabel, SideLabel];
}

export class MatchHud {
  private readonly clock = document.createElement('b');
  private readonly left = document.createElement('span');
  private readonly right = document.createElement('span');
  private readonly leftScore = document.createElement('span');
  private readonly rightScore = document.createElement('span');
  private readonly leftPips = document.createElement('small');
  private readonly rightPips = document.createElement('small');
  private readonly goal = document.createElement('span');
  private lastText = '';

  constructor(private readonly root: HTMLElement) {
    this.clock.className = 'match-clock';
    this.left.className = 'match-side';
    this.right.className = 'match-side';
    this.leftPips.className = 'match-pips';
    this.rightPips.className = 'match-pips';
    this.left.append(this.leftScore, this.leftPips);
    this.right.append(this.rightScore, this.rightPips);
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
    const round = match.round;
    let clock = match.phase === 'playing' ? formatClock(matchSecondsLeft(match, nowMs)) : 'FIN';
    let left: string;
    let right: string;
    let pips = ['', ''];
    let goal = match.scoreLimit > 0 ? `META ${match.scoreLimit}` : '';
    if (round && match.teamScores) {
      // Por rondas: el reloj de la ronda (en la congelación, lo que va a durar), las rondas
      // ganadas y quiénes siguen vivos de cada lado.
      if (match.phase === 'playing') {
        clock = round.phase === 'live' ? formatClock(roundSecondsLeft(match, round, nowMs)) : round.phase === 'freeze' ? formatClock(info.roundS) : '–:––';
      }
      const side = (team: TeamId): string => `${data.sides[team].label ? `${data.sides[team].label.toUpperCase()} ` : ''}${match.teamScores![team]}`;
      left = side(0);
      right = side(1);
      pips = [alivePips(round.alive[0], round.players[0]), alivePips(round.alive[1], round.players[1])];
      goal = round.number > 0 ? `RONDA ${round.number} · GANA EL PRIMERO EN ${match.scoreLimit}` : `PRIMERO EN ${match.scoreLimit} RONDAS`;
    } else if (match.teamScores) {
      left = String(match.teamScores[0]);
      right = String(match.teamScores[1]);
    } else {
      left = `TÚ ${data.myScore}`;
      right = data.leader ? `1° ${data.leader.name.toUpperCase()} ${data.leader.score}` : '1° —';
    }
    const colors = [data.sides[0].color, data.sides[1].color];
    const text = `${left}|${clock}|${right}|${goal}|${data.myTeam}|${pips.join('|')}|${colors.join('|')}`;
    if (text === this.lastText) return;
    this.lastText = text;
    this.clock.textContent = clock;
    this.leftScore.textContent = left;
    this.rightScore.textContent = right;
    this.leftPips.textContent = pips[0]!;
    this.rightPips.textContent = pips[1]!;
    this.leftPips.hidden = pips[0] === '';
    this.rightPips.hidden = pips[1] === '';
    this.goal.textContent = goal;
    const teams = match.teamScores !== null;
    this.root.classList.toggle('teams', teams);
    // Barras de puntos por equipo hacia la meta (Rey de la Colina).
    const bars = teams && info.objective === 'hill' && match.scoreLimit > 0;
    this.root.classList.toggle('bars', bars);
    if (bars && match.teamScores) {
      this.left.style.setProperty('--p', String(Math.min(1, Math.max(0, match.teamScores[0] / match.scoreLimit))));
      this.right.style.setProperty('--p', String(Math.min(1, Math.max(0, match.teamScores[1] / match.scoreLimit))));
    }
    this.left.style.setProperty('--c', teams ? colors[0]! : 'var(--hud-accent)');
    this.right.style.setProperty('--c', teams ? colors[1]! : 'var(--hud-text)');
    this.left.classList.toggle('mine', teams && data.myTeam === 0);
    this.right.classList.toggle('mine', teams && data.myTeam === 1);
  }
}
