import { ZONE_SHRINK_DURATION_S } from '@cybershoot/shared/constants';
import type { RoyaleState, ZoneState } from '@cybershoot/shared/protocol';
import { lerpCircle, type ZoneCircle } from '@cybershoot/shared/zone';
import { ZONE_STYLE } from '../render/style';
import { arrowDegrees } from './hillHud';
import { formatClock, type MatchState } from './matchHud';

// HUD de Último en pie (docs/hud-movil-ajustes.md → HUD; docs/modos.md): arriba al centro, los
// jugadores vivos y tus bajas, y la cuenta regresiva de la zona ("LA RED SE DESCONECTA EN 0:15",
// "LA RED SE ESTÁ CERRANDO", "SECTOR MÍNIMO") con el daño que hace afuera. Fuera de la zona, un
// aviso rojo con una flecha hacia adentro y la distancia, y la pantalla teñida de rojo; dentro
// pero fuera del próximo círculo, una flecha tenue hacia él. Todo como texto (textContent).

/** Segundos que le quedan a la fase de la zona según el último `match`. */
export function zoneSecondsLeft(match: MatchState, zone: ZoneState, nowMs: number): number {
  return Math.max(0, zone.leftS - (nowMs - match.receivedAtMs) / 1000);
}

/**
 * Dónde está el borde ahora: quieto, el círculo de la etapa; cerrándose, entre el círculo del que
 * sale y el próximo, según lo que falta (el servidor hace la misma cuenta con su reloj).
 */
export function liveZoneCircle(match: MatchState, zone: ZoneState, nowMs: number): ZoneCircle {
  if (zone.phase !== 'shrink' || !zone.next) return zone.circle;
  const progress = 1 - zoneSecondsLeft(match, zone, nowMs) / ZONE_SHRINK_DURATION_S;
  return lerpCircle(zone.circle, zone.next, Math.min(1, Math.max(0, progress)));
}

/** El texto de la cuenta de la zona. */
export function zoneTimerText(royale: RoyaleState, leftS: number): string {
  const zone = royale.zone;
  if (royale.phase === 'waiting' || !zone) return 'ESPERANDO JUGADORES · SE JUEGA LIBRE';
  if (zone.phase === 'shrink') return `LA RED SE ESTÁ CERRANDO · ${formatClock(leftS)}`;
  if (zone.phase === 'final') return 'SECTOR MÍNIMO · EL DAÑO SIGUE SUBIENDO';
  return `LA RED SE DESCONECTA EN ${formatClock(leftS)}`;
}

/** El jugador local: dónde está y hacia dónde mira (yaw como la cámara), o null si no está vivo. */
export interface ZoneViewer {
  x: number;
  z: number;
  yaw: number;
}

export interface ZoneHudView {
  myKills: number;
  viewer: ZoneViewer | null;
  /** El borde ahora (liveZoneCircle), o null sin zona. */
  circle: ZoneCircle | null;
}

export class ZoneHud {
  private readonly alive = document.createElement('b');
  private readonly kills = document.createElement('span');
  private readonly timer = document.createElement('div');
  private readonly damage = document.createElement('small');
  private readonly join = document.createElement('small');
  private readonly guide = document.createElement('div');
  private readonly arrow = document.createElement('i');
  private readonly guideText = document.createElement('span');
  private lastText = '';
  private lastGuide = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly tint: HTMLElement,
  ) {
    const top = document.createElement('div');
    top.className = 'zone-top';
    this.alive.className = 'zone-alive';
    this.kills.className = 'zone-kills';
    top.append(this.alive, this.kills);
    this.timer.className = 'zone-timer';
    const info = document.createElement('div');
    info.className = 'zone-info';
    this.damage.className = 'zone-damage';
    this.join.className = 'zone-join';
    info.append(this.damage, this.join);
    this.guide.className = 'zone-guide';
    this.arrow.className = 'zone-arrow';
    this.guide.append(this.arrow, this.guideText);
    root.replaceChildren(top, this.timer, info, this.guide);
    root.hidden = true;
    root.style.setProperty('--zone', ZONE_STYLE.wall);
    tint.style.setProperty('--c', ZONE_STYLE.wall);
    tint.style.opacity = '0';
  }

  update(match: MatchState | null, nowMs: number, view: ZoneHudView): void {
    const royale = match?.phase === 'playing' ? match.royale : null;
    if (!match || !royale) {
      this.root.hidden = true;
      this.tint.style.opacity = '0';
      this.lastText = '';
      this.lastGuide = '';
      return;
    }
    this.root.hidden = false;
    const zone = royale.zone;
    const leftS = zone ? zoneSecondsLeft(match, zone, nowMs) : 0;
    const joinS = Math.max(0, royale.joinS - (nowMs - match.receivedAtMs) / 1000);
    const live = royale.phase === 'live';
    const alive = live ? `VIVOS ${royale.alive}` : `EN LA SALA ${royale.players}`;
    const kills = `${view.myKills} ${view.myKills === 1 ? 'BAJA' : 'BAJAS'}`;
    const timer = zoneTimerText(royale, leftS);
    const damage = zone ? `DAÑO AFUERA ${Math.round(zone.dps)}/s` : '';
    const join = live && joinS > 0 ? `SE PUEDE ENTRAR ${formatClock(joinS)}` : '';
    const warn = zone !== null && zone.phase !== 'final' && zone.phase !== 'shrink' && leftS <= 15;
    const text = `${alive}|${kills}|${timer}|${damage}|${join}|${warn}|${zone?.phase}`;
    if (text !== this.lastText) {
      this.lastText = text;
      this.alive.textContent = alive;
      this.kills.textContent = kills;
      this.timer.textContent = timer;
      this.timer.classList.toggle('warn', warn);
      this.timer.classList.toggle('closing', zone?.phase === 'shrink');
      this.damage.textContent = damage;
      this.damage.hidden = damage === '';
      this.join.textContent = join;
      this.join.hidden = join === '';
    }

    // Afuera del borde: aviso rojo, flecha al centro y la distancia hasta volver. Adentro pero
    // fuera del próximo círculo (y todavía no se cierra): flecha tenue hacia él.
    const v = view.viewer;
    const circle = view.circle;
    let guide = '';
    let degrees = 0;
    let outside = false;
    if (v && circle && zone) {
      const toBorder = Math.hypot(v.x - circle.x, v.z - circle.z) - circle.r;
      const next = zone.phase === 'shrink' ? zone.next : zone.phase === 'final' ? null : zone.next;
      if (toBorder > 0) {
        outside = true;
        degrees = arrowDegrees(v.x, v.z, v.yaw, circle.x, circle.z);
        guide = `FUERA DE LA RED · −${Math.round(zone.dps)} VIDA/s · ${Math.ceil(toBorder)} m`;
      } else if (next) {
        const toNext = Math.hypot(v.x - next.x, v.z - next.z) - next.r;
        if (toNext > 0) {
          degrees = arrowDegrees(v.x, v.z, v.yaw, next.x, next.z);
          guide = `PRÓXIMO SECTOR · ${Math.ceil(toNext)} m`;
        }
      }
    }
    this.guide.hidden = guide === '';
    this.guide.classList.toggle('outside', outside);
    if (guide !== this.lastGuide) {
      this.lastGuide = guide;
      this.guideText.textContent = guide;
    }
    if (guide) this.arrow.style.transform = `rotate(${degrees.toFixed(1)}deg)`;
    this.tint.style.opacity = outside ? String(ZONE_STYLE.outsideTint) : '0';
  }
}
