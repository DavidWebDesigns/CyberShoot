import type { ScoreEntry } from '@cybershoot/shared/protocol';

// Marcador (docs/modos.md → Marcador): se ve mientras se mantiene Tab. Columnas comunes a todos
// los modos: Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping.
// Las estadísticas las lleva el servidor (server/stats.ts) y llegan en el mensaje `score`.

export interface ScoreRow extends ScoreEntry {
  name: string;
  color: string;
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

  constructor(private readonly root: HTMLElement) {
    const body = root.querySelector('tbody');
    if (!body) throw new Error('Falta el <tbody> del marcador en index.html');
    this.body = body;
  }

  set(rows: ScoreRow[], localId: number): void {
    this.rows = rows;
    this.localId = localId;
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
    this.body.replaceChildren(
      ...sortScore(this.rows).map((row) => {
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
      }),
    );
  }
}
