import type { DamageCause } from '@cybershoot/shared/combat';
import { GRENADES, isGrenadeId, WEAPONS } from '@cybershoot/shared/weapons';

// Kill feed (docs/modos.md → Marcador): arriba a la derecha, "asesino [causa] víctima" con el
// color de cada jugador e icono de headshot. Las bajas donde participas se destacan. Cada línea
// dura unos segundos y se desvanece. Los nombres van siempre como texto, nunca como HTML.

const ENTRY_S = 5;
const FADE_S = 0.6;
const MAX_ENTRIES = 5;

export interface FeedPlayer {
  name: string;
  color: string;
}

export interface FeedEntry {
  /** null = nadie (caída). */
  killer: FeedPlayer | null;
  victim: FeedPlayer;
  cause: DamageCause;
  headshot: boolean;
  /** El jugador local es el asesino o la víctima. */
  mine: boolean;
}

/** Texto de la causa: el nombre del arma o de la granada, la caída o la zona que se cierra. */
export function causeLabel(cause: DamageCause): string {
  if (cause === 'fall') return 'CAÍDA';
  if (cause === 'zone') return 'ZONA';
  if (isGrenadeId(cause)) return `GRANADA ${GRENADES[cause].name.toUpperCase()}`;
  return WEAPONS[cause].name.toUpperCase();
}

export class KillFeed {
  private readonly lines: { element: HTMLElement; ageS: number }[] = [];

  constructor(private readonly root: HTMLElement) {}

  add(entry: FeedEntry): void {
    const line = document.createElement('div');
    line.className = 'feed-line';
    if (entry.mine) line.classList.add('mine');
    if (entry.killer) line.appendChild(this.name(entry.killer));
    const cause = document.createElement('span');
    cause.className = 'feed-cause';
    cause.textContent = `[${causeLabel(entry.cause)}]`;
    line.appendChild(cause);
    if (entry.headshot) {
      const head = document.createElement('span');
      head.className = 'feed-head';
      head.title = 'Headshot';
      head.textContent = '◎';
      line.appendChild(head);
    }
    line.appendChild(this.name(entry.victim));
    this.root.appendChild(line);
    this.lines.push({ element: line, ageS: 0 });
    while (this.lines.length > MAX_ENTRIES) this.lines.shift()!.element.remove();
  }

  update(dt: number): void {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const line = this.lines[i]!;
      line.ageS += dt;
      if (line.ageS >= ENTRY_S) {
        line.element.remove();
        this.lines.splice(i, 1);
        continue;
      }
      line.element.style.opacity = String(Math.min(1, (ENTRY_S - line.ageS) / FADE_S));
    }
  }

  clear(): void {
    for (const line of this.lines) line.element.remove();
    this.lines.length = 0;
  }

  private name(player: FeedPlayer): HTMLElement {
    const span = document.createElement('span');
    span.className = 'feed-name';
    span.textContent = player.name;
    span.style.color = player.color;
    return span;
  }
}
