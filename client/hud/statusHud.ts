import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';
import { MEDKIT_MAX_CARRY, MEDKIT_USE_S } from '@cybershoot/shared/constants';
import type { StatusView } from '@cybershoot/shared/protocol';
import { findStatus, type StatusId } from '@cybershoot/shared/status';
import { GRENADE_IDS, GRENADES, type GrenadeId } from '@cybershoot/shared/weapons';
import type { GrenadeWarning } from '../grenades/grenadeView';
import { GRENADE_STYLE, MEDKIT_STYLE, STATUS_STYLE } from '../render/style';

// HUD de granadas, botiquines y estados alterados (docs/jugador-y-armas.md, docs/hud-movil-ajustes.md):
// las granadas que llevas (la elegida resaltada) y los botiquines, la barra del botiquín en uso,
// un icono por estado con su tiempo, los efectos en pantalla (cegado = blanco, veneno = borde
// violeta que late, interferencia = estática, quemado, ralentizado, humo con la cámara adentro)
// y el aviso de granada cerca con una flecha hacia ella. Es DOM sobre el canvas; los colores
// vienen de client/render/style.ts.

function el(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id} en index.html`);
  return element;
}

/** Distancia de la mira a la que van los avisos de granada (px). */
const WARN_RADIUS_PX = 150;

export interface StatusHudState {
  /** Jugando y vivo (si no, todo se esconde). */
  alive: boolean;
  grenades: readonly GrenadeId[];
  selected: GrenadeId | null;
  preparing: boolean;
  medkits: number;
  /** Usando un botiquín: segundos que faltan (0 = no). */
  healingS: number;
  status: readonly StatusView[];
  /** Humo en la cámara (0–1). */
  smoke: number;
  warnings: readonly GrenadeWarning[];
  /** Nombre de la tecla de cada acción (se cambian en Ajustes). */
  keys: { grenadeThrow: string; grenadeNext: string; medkit: string };
}

export class StatusHud {
  private readonly gear = el('gear');
  private readonly gearGrenades = el('gear-grenades');
  private readonly gearMedkits = el('gear-medkits');
  private readonly icons = el('status-icons');
  private readonly medkitBar = el('medkit-bar');
  private readonly warnLayer = el('grenade-warn');
  private readonly blind = el('fx-blind');
  private readonly poison = el('fx-poison');
  private readonly burn = el('fx-burn');
  private readonly frost = el('fx-frost');
  private readonly staticFx = el('fx-static');
  private readonly smoke = el('fx-smoke');
  private readonly iconEls = new Map<StatusId, HTMLElement>();
  private readonly warnEls: HTMLElement[] = [];
  private gearKey = '';
  private timeS = 0;
  private readonly forward = new Vector3();

  constructor() {
    this.medkitBar.style.setProperty('--c', MEDKIT_STYLE.neon);
    this.gearMedkits.style.setProperty('--c', MEDKIT_STYLE.neon);
    this.smoke.style.background = STATUS_STYLE.smokeVeil;
    this.poison.style.setProperty('--c', STATUS_STYLE.color.poisoned);
    this.burn.style.setProperty('--c', STATUS_STYLE.color.burning);
    this.frost.style.setProperty('--c', STATUS_STYLE.color.slowed);
  }

  update(dt: number, s: StatusHudState, camera: PerspectiveCamera): void {
    this.timeS += dt;
    const status = s.alive ? s.status : [];

    // Granadas y botiquines que lleva.
    this.gear.hidden = !s.alive;
    const key = `${s.grenades.join(',')}|${s.selected}|${s.preparing}|${s.medkits}|${s.keys.grenadeNext}|${s.keys.grenadeThrow}|${s.keys.medkit}`;
    if (key !== this.gearKey) {
      this.gearKey = key;
      this.gearGrenades.replaceChildren();
      for (const kind of GRENADE_IDS) {
        const count = s.grenades.filter((k) => k === kind).length;
        if (count === 0) continue;
        const chip = document.createElement('span');
        chip.className = 'gchip';
        chip.style.setProperty('--c', GRENADE_STYLE.neon[kind]);
        chip.dataset['selected'] = String(kind === s.selected);
        chip.title = GRENADES[kind].name;
        chip.textContent = `${GRENADE_STYLE.letter[kind]}${count > 1 ? `×${count}` : ''}`;
        this.gearGrenades.appendChild(chip);
      }
      if (s.grenades.length === 0) this.gearGrenades.textContent = 'SIN GRANADAS';
      const name = s.selected ? GRENADES[s.selected].name.toUpperCase() : '';
      this.gear.dataset['preparing'] = String(s.preparing);
      this.gear.querySelector('.gear-name')!.textContent = s.preparing ? `${name} · SUELTA ${s.keys.grenadeThrow}` : name ? `${name} · ${s.keys.grenadeNext} CAMBIA · ${s.keys.grenadeThrow} LANZA` : 'GRANADAS';
      this.gearMedkits.textContent = `✚ ${s.medkits}/${MEDKIT_MAX_CARRY} · ${s.keys.medkit}`;
      this.gearMedkits.dataset['empty'] = String(s.medkits === 0);
    }

    // Botiquín en uso.
    this.medkitBar.hidden = !(s.alive && s.healingS > 0);
    if (!this.medkitBar.hidden) this.medkitBar.style.setProperty('--progress', String(1 - s.healingS / MEDKIT_USE_S));

    // Iconos de estados.
    const present = new Set<StatusId>();
    for (const effect of status) {
      present.add(effect.id);
      let icon = this.iconEls.get(effect.id);
      if (!icon) {
        icon = document.createElement('div');
        icon.className = 'status-icon';
        icon.style.setProperty('--c', STATUS_STYLE.color[effect.id]);
        this.icons.appendChild(icon);
        this.iconEls.set(effect.id, icon);
      }
      icon.textContent = `${STATUS_STYLE.label[effect.id]} ${effect.remainingS.toFixed(1)}s`;
    }
    for (const [id, icon] of this.iconEls) {
      if (present.has(id)) continue;
      icon.remove();
      this.iconEls.delete(id);
    }

    // Efectos en pantalla.
    const blinded = findStatus(status, 'blinded');
    this.blind.style.opacity = blinded ? String(Math.min(1, blinded.remainingS / STATUS_STYLE.blindFadeS)) : '0';
    const pulse = 0.5 + 0.5 * Math.sin(this.timeS * Math.PI * 2 * STATUS_STYLE.poisonPulseHz);
    this.poison.style.opacity = findStatus(status, 'poisoned') ? String(0.3 + 0.35 * pulse) : '0';
    this.burn.style.opacity = findStatus(status, 'burning') ? String(0.5 + 0.3 * Math.sin(this.timeS * 17) * Math.sin(this.timeS * 7)) : '0';
    this.frost.style.opacity = findStatus(status, 'slowed') ? '0.8' : '0';
    const interference = findStatus(status, 'interference');
    this.staticFx.hidden = !interference;
    if (interference) {
      this.staticFx.style.backgroundPosition = `0 ${Math.floor(Math.random() * 40)}px, ${Math.floor(Math.random() * 300)}px 0`;
      this.staticFx.style.opacity = String(0.35 + Math.random() * 0.35);
    }
    this.smoke.style.opacity = String(s.alive ? Math.min(0.97, s.smoke) : 0);

    // Avisos de granada cerca: icono de su color con una flecha hacia ella.
    const warnings = s.alive ? s.warnings : [];
    while (this.warnEls.length < warnings.length) {
      const warn = document.createElement('div');
      warn.className = 'grenade-warn';
      warn.innerHTML = '<i></i><b></b>';
      this.warnLayer.appendChild(warn);
      this.warnEls.push(warn);
    }
    camera.getWorldDirection(this.forward);
    const fx = this.forward.x;
    const fz = this.forward.z;
    const flat = Math.hypot(fx, fz) || 1;
    this.warnEls.forEach((warn, i) => {
      const w = warnings[i];
      warn.hidden = !w;
      if (!w) return;
      const dx = w.x - camera.position.x;
      const dz = w.z - camera.position.z;
      const angle = Math.atan2((dx * -fz + dz * fx) / flat, (dx * fx + dz * fz) / flat);
      warn.style.setProperty('--c', GRENADE_STYLE.neon[w.kind]);
      warn.style.transform = `rotate(${angle.toFixed(3)}rad) translateY(${-WARN_RADIUS_PX}px)`;
      (warn.querySelector('b') as HTMLElement).style.transform = `rotate(${(-angle).toFixed(3)}rad)`;
      (warn.querySelector('b') as HTMLElement).textContent = GRENADE_STYLE.letter[w.kind];
    });
  }

  /** ¿Hay que esconder la mira? (interferencia). */
  static crosshairOff(status: readonly StatusView[]): boolean {
    return findStatus(status, 'interference') !== undefined;
  }
}
