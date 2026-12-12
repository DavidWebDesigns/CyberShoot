import type { TeamId } from '@cybershoot/shared/modes';
import type { MatchResult } from '@cybershoot/shared/protocol';
import { HUD_STYLE, TEAM_COLORS, TEAM_NAMES } from '../render/style';
import { formatClock, type SideLabel } from './matchHud';
import { killDeathRatio, modeColumns, showHillColumns, sortScore, teamLabel, type Objective, type ScoreRow } from './scoreboard';

// Pantalla de fin de partida (docs/modos.md → Fin de partida): quién ganó, el MVP con sus números
// y el marcador final, con la cuenta hasta la próxima partida (empieza sola). En Rey de la Colina
// cuentan los puntos y el tiempo en la colina; por rondas, las rondas ganadas. En Último en pie, el
// puesto en que quedaste ("#3 DE 24", o "¡ÚLTIMO EN PIE!"), tus bajas y quién te eliminó, y la tabla
// por puesto. Los nombres siempre como texto (textContent), nunca como HTML.

/** Filas que se muestran en el marcador final (las demás quedan en Tab). */
const FINAL_ROWS = 8;

export interface MatchEndData {
  result: MatchResult;
  scoreLimit: number;
  rows: ScoreRow[];
  localId: number;
  myTeam: TeamId | null;
  teams: boolean;
  /** Qué sumaba puntos: bajas, la zona de la colina o las rondas. */
  objective: Objective;
  /** Por rondas: cuántas se jugaban como mucho. */
  maxRounds: number;
  /** Por equipos: cómo se llama y de qué color se ve cada lado (Duelo: cada jugador). */
  sides?: readonly [SideLabel, SideLabel];
  /** Último en pie: cuántos jugaron la partida y quién te eliminó (null = nadie, o sigues vivo). */
  royale?: { players: number; eliminatedBy: { name: string; cause: string } | null };
}

/** Título y color: VICTORIA, DERROTA, EMPATE o GANÓ <nombre>. */
export function matchTitle(data: MatchEndData): { title: string; subtitle: string; color: string } {
  const { result } = data;
  if (data.objective === 'survival') return royaleTitle(data);
  const goal = { kills: 'BAJAS', hill: 'PUNTOS', rounds: 'RONDAS', survival: '' }[data.objective];
  const timeUp = data.objective === 'rounds' ? `SE JUGARON LAS ${data.maxRounds} RONDAS` : 'SE ACABÓ EL TIEMPO';
  const reason = result.reason === 'score' ? `LLEGÓ A ${data.scoreLimit} ${goal}` : timeUp;
  if (data.teams) {
    if (result.winnerTeam === null) return { title: 'EMPATE', subtitle: reason, color: HUD_STYLE.text };
    const named = data.sides?.[result.winnerTeam].label;
    const team = `GANÓ ${named ? teamLabel(result.winnerTeam, data.sides) : `EL EQUIPO ${TEAM_NAMES[result.winnerTeam]}`} · ${reason}`;
    const color = data.sides?.[result.winnerTeam].color ?? TEAM_COLORS[result.winnerTeam];
    return { title: data.myTeam === result.winnerTeam ? 'VICTORIA' : 'DERROTA', subtitle: team, color };
  }
  if (result.winner === 0) return { title: 'EMPATE', subtitle: reason, color: HUD_STYLE.text };
  if (result.winner === data.localId) return { title: 'VICTORIA', subtitle: reason, color: HUD_STYLE.mvp };
  const winner = data.rows.find((r) => r.id === result.winner);
  return { title: `GANÓ ${(winner?.name ?? '—').toUpperCase()}`, subtitle: reason, color: winner?.color ?? HUD_STYLE.text };
}

/** Último en pie: tu puesto de cuántos, quién ganó, tus bajas y quién te eliminó. */
function royaleTitle(data: MatchEndData): { title: string; subtitle: string; color: string } {
  const { result } = data;
  const me = data.rows.find((r) => r.id === data.localId);
  const players = data.royale?.players ?? data.rows.length;
  const winner = data.rows.find((r) => r.id === result.winner);
  const kills = me ? `${me.kills} ${me.kills === 1 ? 'BAJA' : 'BAJAS'}` : '';
  const by = data.royale?.eliminatedBy;
  const eliminated = by ? `TE ELIMINÓ ${by.name.toUpperCase()} (${by.cause})` : '';
  if (result.winner !== 0 && result.winner === data.localId) {
    return { title: '¡ÚLTIMO EN PIE!', subtitle: [`GANASTE ENTRE ${players}`, kills].filter(Boolean).join(' · '), color: HUD_STYLE.mvp };
  }
  const won = result.winner === 0 ? 'EMPATE: CAYERON LOS ÚLTIMOS JUNTOS' : `GANÓ ${(winner?.name ?? '—').toUpperCase()}`;
  const subtitle = [won, kills, eliminated].filter(Boolean).join(' · ');
  if (me && me.place > 0) return { title: `#${me.place} DE ${players}`, subtitle, color: HUD_STYLE.text };
  return { title: result.winner === 0 ? 'EMPATE' : 'FIN DE LA PARTIDA', subtitle, color: winner?.color ?? HUD_STYLE.text };
}

export class MatchEndScreen {
  private readonly title: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly mvp: HTMLElement;
  private readonly body: HTMLElement;
  private readonly countdown: HTMLElement;
  private lastCountdown = '';

  constructor(private readonly root: HTMLElement) {
    const find = (selector: string): HTMLElement => {
      const element = root.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`Falta ${selector} en #match-end (index.html)`);
      return element;
    };
    this.title = find('.end-title');
    this.subtitle = find('.end-subtitle');
    this.mvp = find('.end-mvp');
    this.body = find('tbody');
    this.countdown = find('.end-countdown');
    root.hidden = true;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(data: MatchEndData): void {
    const { title, subtitle, color } = matchTitle(data);
    this.root.hidden = false;
    this.root.style.setProperty('--c', color);
    this.title.textContent = title;
    this.subtitle.textContent = subtitle;

    const mvp = data.rows.find((r) => r.id === data.result.mvp);
    this.mvp.hidden = !mvp;
    if (mvp) {
      const label = document.createElement('span');
      label.textContent = 'MVP';
      const name = document.createElement('b');
      name.textContent = mvp.name;
      name.style.setProperty('--c', mvp.color);
      const numbers = document.createElement('span');
      const hill = data.objective === 'hill' ? `${formatClock(mvp.hillS)} EN LA COLINA · ` : '';
      numbers.textContent = `${hill}${mvp.kills} BAJAS · ${mvp.deaths} MUERTES · ${mvp.damage} DAÑO`;
      this.mvp.replaceChildren(label, name, numbers);
    }

    // Por equipos, primero el ganador; dentro de cada equipo, como el marcador.
    showHillColumns(this.root, data.objective);
    let rows = sortScore(data.rows, data.objective);
    // Último en pie: por puesto (el ganador primero; los que no jugaron la partida, al final).
    if (data.objective === 'survival') rows = [...rows].sort((a, b) => (a.place || Infinity) - (b.place || Infinity));
    if (data.teams) {
      const first = data.result.winnerTeam ?? 0;
      rows = [...rows].sort((a, b) => (a.team === first ? 0 : 1) - (b.team === first ? 0 : 1));
    }
    const shown = rows.slice(0, FINAL_ROWS);
    const me = rows.find((r) => r.id === data.localId);
    if (me && !shown.includes(me)) shown.push(me);
    this.body.replaceChildren(
      ...shown.map((row) => {
        const tr = document.createElement('tr');
        if (row.id === data.localId) tr.className = 'me';
        const name = document.createElement('td');
        name.className = 'score-name';
        name.textContent = row.name;
        name.style.setProperty('--c', row.color);
        tr.appendChild(name);
        const values: (string | number)[] = [...modeColumns(row, data.objective), row.kills, row.deaths, killDeathRatio(row.kills, row.deaths), row.damage, row.headshots];
        for (const value of values) {
          const td = document.createElement('td');
          td.textContent = String(value);
          tr.appendChild(td);
        }
        if (row.id === data.result.mvp) tr.classList.add('mvp');
        return tr;
      }),
    );
    this.lastCountdown = '';
  }

  /** Cuenta hasta la próxima partida. */
  setCountdown(seconds: number): void {
    const text = `SIGUIENTE PARTIDA EN ${formatClock(seconds)}`;
    if (text === this.lastCountdown) return;
    this.lastCountdown = text;
    this.countdown.textContent = text;
  }

  hide(): void {
    this.root.hidden = true;
  }
}
