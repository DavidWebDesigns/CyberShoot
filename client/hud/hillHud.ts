import { HILL_WARNING_S } from '@cybershoot/shared/constants';
import { hillCenter, hillDistance } from '@cybershoot/shared/hill';
import type { HillZone } from '@cybershoot/shared/maps/mapDef';
import type { HillState } from '@cybershoot/shared/protocol';
import { HILL_STYLE } from '../render/style';
import { formatClock, type MatchState } from './matchHud';

// HUD de Rey de la Colina (docs/hud-movil-ajustes.md → HUD; docs/modos.md): debajo del reloj de
// la partida, una flecha que apunta a la zona con su nombre y distancia (o "EN LA ZONA"), quién
// la controla con su color y cuánto falta para que se mueva. Durante el aviso (HILL_WARNING_S)
// aparece una segunda flecha, parpadeando, hacia la siguiente zona. Todo como texto (textContent).

/** Desde dónde se mira: los ojos de la cámara (m) y hacia dónde (yaw: 0 = hacia -z, como la cámara). */
export interface HillViewer {
  x: number;
  /** Los pies (m): para decir si la zona está arriba o abajo. */
  feetY: number;
  z: number;
  yaw: number;
  /** El jugador está vivo dentro de la zona activa. */
  inside: boolean;
}

/** Quién controla la zona, como se muestra: texto y color. */
export interface HillHolderLabel {
  text: string;
  color: string;
  contested: boolean;
}

/** Segundos hasta que la zona se mueve según el último `match`. */
export function hillMoveInS(match: MatchState, hill: HillState, nowMs: number): number {
  return Math.max(0, hill.moveInS - (nowMs - match.receivedAtMs) / 1000);
}

/**
 * Cuánto girar la flecha (grados, sentido horario en pantalla; 0 = hacia arriba = adelante) para
 * apuntar desde (x, z) mirando con `yaw` hacia (tx, tz).
 */
export function arrowDegrees(x: number, z: number, yaw: number, tx: number, tz: number): number {
  const bearing = Math.atan2(-(tx - x), -(tz - z));
  let rel = bearing - yaw;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  // yaw crece hacia la izquierda (visto desde arriba): en pantalla eso es girar al revés.
  return (-rel * 180) / Math.PI;
}

/** "23 m", con ▲ o ▼ si la zona está más arriba o más abajo. */
export function distanceText(zone: HillZone, viewer: HillViewer): string {
  const meters = Math.round(hillDistance(zone, viewer.x, viewer.z));
  const dy = hillCenter(zone).y - viewer.feetY;
  const level = dy > HILL_STYLE.hudLevelM ? ' ▲' : dy < -HILL_STYLE.hudLevelM ? ' ▼' : '';
  return `${meters} m${level}`;
}

/** Una fila con flecha: nombre de la zona y distancia. */
class ArrowRow {
  readonly el = document.createElement('div');
  private readonly arrow = document.createElement('i');
  private readonly name = document.createElement('b');
  private readonly dist = document.createElement('span');
  private lastDeg = Number.NaN;
  private lastText = '';

  constructor(className: string) {
    this.el.className = `hill-row ${className}`;
    this.arrow.className = 'hill-arrow';
    this.name.className = 'hill-name';
    this.dist.className = 'hill-dist';
    this.el.append(this.arrow, this.name, this.dist);
  }

  set(label: string, zone: HillZone, viewer: HillViewer, here: boolean): void {
    const text = here ? `${label}|EN LA ZONA` : `${label}|${distanceText(zone, viewer)}`;
    if (text !== this.lastText) {
      this.lastText = text;
      const [name, dist] = text.split('|');
      this.name.textContent = name!;
      this.dist.textContent = dist!;
    }
    this.arrow.hidden = here;
    if (here) return;
    const center = hillCenter(zone);
    const deg = arrowDegrees(viewer.x, viewer.z, viewer.yaw, center.x, center.z);
    if (Math.abs(deg - this.lastDeg) < 1) return;
    this.lastDeg = deg;
    this.arrow.style.transform = `rotate(${deg.toFixed(1)}deg)`;
  }
}

export class HillHud {
  private readonly current = new ArrowRow('hill-current');
  private readonly next = new ArrowRow('hill-next');
  private readonly state = document.createElement('div');
  private readonly move = document.createElement('div');
  private lastState = '';
  private lastMove = '';

  constructor(private readonly root: HTMLElement) {
    this.state.className = 'hill-state';
    this.move.className = 'hill-move';
    const info = document.createElement('div');
    info.className = 'hill-info';
    info.append(this.state, this.move);
    root.replaceChildren(this.current.el, info, this.next.el);
    root.style.setProperty('--hill-neutral', HILL_STYLE.neutral);
    root.hidden = true;
  }

  /** `match` null (o sin colina, o terminada): no se ve. */
  update(match: MatchState | null, nowMs: number, zones: readonly HillZone[], viewer: HillViewer, holder: HillHolderLabel): void {
    const hill = match?.phase === 'playing' ? match.hill : null;
    const zone = hill ? zones[hill.zone] : undefined;
    if (!match || !hill || !zone) {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    this.root.style.setProperty('--c', holder.color);
    this.root.classList.toggle('contested', holder.contested);
    this.current.set(zone.label, zone, viewer, viewer.inside);
    const stateText = holder.text;
    if (stateText !== this.lastState) {
      this.lastState = stateText;
      this.state.textContent = stateText;
    }

    const moveIn = hillMoveInS(match, hill, nowMs);
    const nextZone = zones[hill.next];
    const warning = moveIn <= HILL_WARNING_S && nextZone !== undefined && hill.next !== hill.zone;
    const moveText = `SE MUEVE EN ${formatClock(moveIn)}`;
    if (moveText !== this.lastMove) {
      this.lastMove = moveText;
      this.move.textContent = moveText;
    }
    this.move.classList.toggle('warn', warning);
    this.next.el.hidden = !warning;
    if (warning) this.next.set(`SIGUIENTE · ${nextZone.label}`, nextZone, viewer, false);
  }
}
