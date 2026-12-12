import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { ScoreEntry } from '@cybershoot/shared/protocol';
import { TEAM_COLORS, TEAM_NAMES } from '../render/style';
import { formatClock, type SideLabel } from './matchHud';

// Marcador (docs/modos.md → Marcador): se ve mientras se mantiene Tab. Columnas comunes a todos
// los modos: Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping.
// Rey de la Colina suma, después del nombre, "Tiempo en la colina" (y ordena por ella). Último en
// pie suma "Posición" (#3: el puesto en que quedó cada eliminado; los vivos, sin puesto todavía)
// y los vivos que quedan en el título; ordena por bajas.
// Las estadísticas las lleva el servidor (server/stats.ts) y llegan en el mensaje `score`. En los
// modos por equipos se agrupa por equipo, cada uno con sus puntos del modo arriba (por rondas, las
// rondas ganadas, y una calavera junto a los muertos de la ronda en juego).

export type Objective = ModeInfo['objective'];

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

/**
 * Orden: más bajas primero; a igualdad, menos muertes y luego más daño. En Rey de la Colina,
 * antes que todo, más tiempo en la colina.
 */
export function sortScore<T extends ScoreEntry>(rows: readonly T[], objective: Objective = 'kills'): T[] {
  const hill = objective === 'hill';
  return [...rows].sort((a, b) => (hill ? b.hillS - a.hillS : 0) || b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage || a.id - b.id);
}

/** "BAJAS", "PUNTOS" o "RONDAS" (con el número), para los encabezados de equipo. */
export function pointsLabel(points: number, objective: Objective): string {
  if (objective === 'hill') return `${points} ${points === 1 ? 'PUNTO' : 'PUNTOS'}`;
  if (objective === 'rounds') return `${points} ${points === 1 ? 'RONDA' : 'RONDAS'}`;
  return `${points} ${points === 1 ? 'BAJA' : 'BAJAS'}`;
}

/** Nombre de un equipo en los encabezados: el del lado si tiene (Duelo: el jugador) o "EQUIPO AZUL". */
export function teamLabel(team: TeamId, sides?: readonly [SideLabel, SideLabel]): string {
  const label = sides?.[team].label;
  return label ? label.toUpperCase() : `EQUIPO ${TEAM_NAMES[team]}`;
}

/** Lo que el marcador agrega según el modo: los nombres de los lados y quién está muerto en la ronda. */
export interface ScoreboardExtras {
  sides?: readonly [SideLabel, SideLabel];
  /** Por rondas: los muertos de la ronda en juego (calavera junto al nombre). */
  dead?: ReadonlySet<number>;
  /** Último en pie: los vivos que quedan (van en el título). */
  alive?: number | null;
}

/** Muestra u oculta las columnas de Rey de la Colina (`th[data-hill]`) y de Último en pie (`th[data-place]`) de una tabla. */
export function showHillColumns(table: HTMLElement, objective: Objective): void {
  for (const th of table.querySelectorAll<HTMLElement>('[data-hill]')) th.hidden = objective !== 'hill';
  for (const th of table.querySelectorAll<HTMLElement>('[data-place]')) th.hidden = objective !== 'survival';
}

/** Último en pie: "#3", o "—" para quien sigue vivo (todavía sin puesto). */
export function placeLabel(place: number): string {
  return place > 0 ? `#${place}` : '—';
}

/** Columnas que el modo agrega después del nombre (tiempo en la colina, posición). */
export function modeColumns(row: ScoreEntry, objective: Objective): string[] {
  if (objective === 'hill') return [formatClock(row.hillS)];
  if (objective === 'survival') return [placeLabel(row.place)];
  return [];
}

const EMPTY_ENTRY: ScoreEntry = { id: 0, kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, hillS: 0, pingMs: 0, place: 0 };

export class Scoreboard {
  private readonly body: HTMLElement;
  private visible = false;
  private dirty = true;
  private rows: ScoreRow[] = [];
  private localId = -1;
  /** Por equipos: los puntos de cada equipo (los del modo), o null. */
  private teamScores: [number, number] | null = null;
  private objective: Objective = 'kills';
  private extras: ScoreboardExtras = {};

  private readonly title: HTMLElement | null;

  constructor(private readonly root: HTMLElement) {
    const body = root.querySelector('tbody');
    if (!body) throw new Error('Falta el <tbody> del marcador en index.html');
    this.body = body;
    this.title = root.querySelector<HTMLElement>('.score-title');
  }

  set(rows: ScoreRow[], localId: number, teamScores: [number, number] | null = null, objective: Objective = 'kills', extras: ScoreboardExtras = {}): void {
    this.rows = rows;
    this.localId = localId;
    this.teamScores = teamScores;
    this.objective = objective;
    this.extras = extras;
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
    showHillColumns(this.root, this.objective);
    if (this.title) this.title.textContent = typeof this.extras.alive === 'number' ? `MARCADOR · VIVOS ${this.extras.alive}` : 'MARCADOR';
    const sorted = sortScore(this.rows, this.objective);
    if (!this.teamScores) {
      this.body.replaceChildren(...sorted.map((row) => this.rowElement(row)));
      return;
    }
    const children: HTMLElement[] = [];
    for (const team of [0, 1] as const) {
      const header = document.createElement('tr');
      header.className = 'team-row';
      header.style.setProperty('--c', this.extras.sides?.[team].color ?? TEAM_COLORS[team]);
      const cell = document.createElement('td');
      cell.colSpan = 8 + modeColumns({ ...EMPTY_ENTRY }, this.objective).length;
      cell.textContent = `${teamLabel(team, this.extras.sides)} · ${pointsLabel(this.teamScores[team], this.objective)}`;
      header.appendChild(cell);
      children.push(header, ...sorted.filter((row) => row.team === team).map((row) => this.rowElement(row)));
    }
    this.body.replaceChildren(...children);
  }

  private rowElement(row: ScoreRow): HTMLElement {
    const tr = document.createElement('tr');
    if (row.id === this.localId) tr.className = 'me';
    if (this.extras.dead?.has(row.id)) tr.classList.add('dead');
    const name = document.createElement('td');
    name.className = 'score-name';
    name.textContent = row.name; // siempre como texto
    name.style.setProperty('--c', row.color);
    tr.appendChild(name);
    const values: (string | number)[] = [
      ...modeColumns(row, this.objective),
      row.kills,
      row.deaths,
      row.assists,
      killDeathRatio(row.kills, row.deaths),
      row.damage,
      row.headshots,
      `${row.pingMs} ms`,
    ];
    for (const value of values) {
      const td = document.createElement('td');
      td.textContent = String(value);
      tr.appendChild(td);
    }
    return tr;
  }
}
