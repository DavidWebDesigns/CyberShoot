import type { TeamId } from '@cybershoot/shared/modes';
import type { ScoreEntry } from '@cybershoot/shared/protocol';
import { TEAM_COLORS, TEAM_NAMES } from '../render/style';

// Marcador (docs/modos.md → Marcador): se ve mientras se mantiene Tab. Columnas comunes a todos
// los modos: Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping.
// Las estadísticas las lleva el servidor (server/stats.ts) y llegan en el mensaje `score`. En los
// modos por equipos se agrupa por equipo, cada uno con sus bajas del modo arriba.

export interface ScoreRow extends ScoreEntry {
  name: string;
  /** El color con que se ve (por equipos, el del equipo). */
  color: string;
  team: TeamId | null;
}

/** K/D con dos decimales; sin muertes es igual a las bajas. */
export function killDeathRatio(kills: number, deaths: number): string {
  return (deaths === 0 ? kills : kills / deaths).toFixed(2);
}

/** Orden: más bajas primero; a igualdad, menos muertes y luego más daño. */
export function sortScore<T extends ScoreEntry>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage || a.id - b.id);
}

export class Scoreboard {
  private readonly body: HTMLElement;
  private visible = false;
  private dirty = true;
  private rows: ScoreRow[] = [];
  private localId = -1;
  /** Por equipos: las bajas de cada equipo (las del modo), o null. */
  private teamScores: [number, number] | null = null;

  constructor(private readonly root: HTMLElement) {
    const body = root.querySelector('tbody');
    if (!body) throw new Error('Falta el <tbody> del marcador en index.html');
    this.body = body;
  }

  set(rows: ScoreRow[], localId: number, teamScores: [number, number] | null = null): void {
    this.rows = rows;
    this.localId = localId;
    this.teamScores = teamScores;
    this.dirty = true;
    if (this.visible) this.render();
  }

  show(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.root.hidden = !visible;
    if (visible && this.dirty) this.render();
  }

  private render(): void {
    this.dirty = false;
    const sorted = sortScore(this.rows);
    if (!this.teamScores) {
      this.body.replaceChildren(...sorted.map((row) => this.rowElement(row)));
      return;
    }
    const children: HTMLElement[] = [];
    for (const team of [0, 1] as const) {
      const header = document.createElement('tr');
      header.className = 'team-row';
      header.style.setProperty('--c', TEAM_COLORS[team]);
      const cell = document.createElement('td');
      cell.colSpan = 8;
      const kills = this.teamScores[team];
      cell.textContent = `EQUIPO ${TEAM_NAMES[team]} · ${kills} ${kills === 1 ? 'BAJA' : 'BAJAS'}`;
      header.appendChild(cell);
      children.push(header, ...sorted.filter((row) => row.team === team).map((row) => this.rowElement(row)));
    }
    this.body.replaceChildren(...children);
  }

  private rowElement(row: ScoreRow): HTMLElement {
    const tr = document.createElement('tr');
    if (row.id === this.localId) tr.className = 'me';
    const name = document.createElement('td');
    name.className = 'score-name';
    name.textContent = row.name; // siempre como texto
    name.style.setProperty('--c', row.color);
    tr.appendChild(name);
    for (const value of [row.kills, row.deaths, row.assists, killDeathRatio(row.kills, row.deaths), row.damage, row.headshots, `${row.pingMs} ms`]) {
      const td = document.createElement('td');
      td.textContent = String(value);
      tr.appendChild(td);
    }
    return tr;
  }
}
