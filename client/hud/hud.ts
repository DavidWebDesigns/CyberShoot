import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { DamageCause } from '@cybershoot/shared/combat';
import { NV_BATTERY_S, PLAYER_HP } from '@cybershoot/shared/constants';
import type { HitPart } from '@cybershoot/shared/hitscan';
import { isGrenadeId } from '@cybershoot/shared/weapons';
import { HUD_STYLE } from '../render/style';
import { causeLabel, type FeedPlayer } from './killFeed';

// HUD de combate (docs/arte.md → Interfaz y docs/hud-movil-ajustes.md): mira de 4 líneas que
// se abre con la dispersión real del arma y cambia de color según el fondo, marcador de
// impacto, vida, munición, batería de las gafas, visor del francotirador, encandilamiento,
// números de daño y barras de vida de los muñecos de prueba; en red, el indicador de dirección
// del daño recibido, el borde rojo, la pantalla de muerte y la protección al reaparecer.
// Es DOM sobre el canvas.

function el(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id} en index.html`);
  return element;
}

/** Cuánto dura el marcador de impacto y los números de daño (s), y cuánto suben (px). */
const HITMARKER_S = 0.18;
const DAMAGE_NUMBER_S = 0.8;
const DAMAGE_NUMBER_RISE_PX = 40;
/** Separación mínima de las líneas de la mira (px). */
const CROSSHAIR_MIN_GAP_PX = 4;
/** Cuántos segmentos tienen las barras de vida y de batería. */
const BAR_SEGMENTS = 10;
/** Indicador de dirección del daño: cuánto dura (s), a qué distancia de la mira va (px). */
const HURT_INDICATOR_S = 1.4;
const HURT_INDICATOR_RADIUS_PX = 110;
const MAX_HURT_INDICATORS = 6;
/** Borde rojo al recibir daño: cuánto dura (s) y qué tan fuerte llega con 50 de daño. */
const HURT_FLASH_S = 0.5;
const HURT_FLASH_PER_50 = 0.7;

/** Quién te eliminó, para la pantalla de muerte (killer null = nadie: caída, o no se sabe). */
export interface DeathInfo {
  killer: FeedPlayer | null;
  /** null = no se sabe (volvió a entrar a la sala ya muerto). */
  cause: DamageCause | null;
  headshot: boolean;
}

export interface HudState {
  hp: number;
  weaponName: string;
  mag: number;
  magazine: number;
  /** null = reserva infinita. */
  reserve: number | null;
  /** 0–1 mientras recarga; -1 si no. */
  reload: number;
  /** Dispersión actual del arma (grados) y campo de visión de la cámara (grados). */
  spreadDeg: number;
  fovDeg: number;
  /** Visor del francotirador puesto. */
  scoped: boolean;
  nvLevel: number;
  nvOn: boolean;
  batteryS: number;
  glare: number;
  /** Lo que hay detrás de la mira es un neón o una luz fuerte. */
  brightBehindCrosshair: boolean;
  /** Muerto: segundos para reaparecer (null = vivo). */
  respawnS: number | null;
  /** Segundos de protección que quedan (0 = ninguna). */
  protectedS: number;
  /** Algo en el piso al alcance que se recoge con E: el texto y el color del arma. */
  pickup: { text: string; color: string } | null;
  /** Interferencia (EMP): la mira se apaga. */
  crosshairOff: boolean;
}

interface HurtIndicator {
  element: HTMLElement;
  x: number;
  z: number;
  ageS: number;
}

interface DamageNumber {
  element: HTMLElement;
  pos: Vector3;
  ageS: number;
}

export class Hud {
  private readonly crosshair = el('crosshair');
  private readonly hitmarker = el('hitmarker');
  private readonly scope = el('scope');
  private readonly glare = el('glare');
  private readonly hpValue = el('hp-value');
  private readonly hpBar = el('hp-bar');
  private readonly nvBar = el('nv-bar');
  private readonly nvLabel = el('nv-label');
  private readonly weaponName = el('weapon-name');
  private readonly ammoMag = el('ammo-mag');
  private readonly ammoReserve = el('ammo-reserve');
  private readonly reloadBar = el('reload-bar');
  private readonly worldLayer = el('world-layer');
  private readonly hint = el('hint');
  private readonly pickupPrompt = el('pickup-prompt');
  private readonly hurtLayer = el('damage-dirs');
  private readonly hurtFlash = el('hurt-flash');
  private readonly death = el('death');
  private readonly deathTitle = el('death-title');
  private readonly deathKiller = el('death-killer');
  private readonly deathCause = el('death-cause');
  private readonly deathTimer = el('death-timer');
  private readonly shield = el('protected');
  private readonly indicators: HurtIndicator[] = [];
  private hurtFlashS = 0;
  private hurtFlashPeak = 0;
  private readonly forward = new Vector3();
  private hitmarkerS = 0;
  private hintS = 0;
  private readonly numbers: DamageNumber[] = [];
  private readonly hpBars: HTMLElement[] = [];
  private readonly projected = new Vector3();

  constructor() {
    const root = document.documentElement.style;
    for (const [key, value] of Object.entries(HUD_STYLE)) root.setProperty(`--hud-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, value);
    for (const bar of [this.hpBar, this.nvBar]) {
      for (let i = 0; i < BAR_SEGMENTS; i++) bar.appendChild(document.createElement('i'));
    }
  }

  /** Marcador de impacto en la mira: blanco al cuerpo, amarillo a la cabeza, rojo si mató. */
  hit(part: HitPart, killed: boolean): void {
    this.hitmarker.dataset['kind'] = killed ? 'kill' : part === 'head' ? 'head' : 'body';
    this.hitmarkerS = HITMARKER_S;
  }

  /** Número de daño que sube desde donde pegó la bala. */
  damageNumber(pos: Vector3, damage: number, part: HitPart, killed: boolean): void {
    const element = document.createElement('div');
    element.className = 'damage-number';
    element.dataset['kind'] = killed ? 'kill' : part;
    element.textContent = String(damage);
    this.worldLayer.appendChild(element);
    this.numbers.push({ element, pos: pos.clone(), ageS: 0 });
  }

  /**
   * Recibió daño: borde rojo y, si vino de alguien (`from` = su posición en m), un arco
   * alrededor de la mira que apunta hacia allá mientras se desvanece.
   */
  hurt(from: { x: number; z: number } | null, damage: number): void {
    this.hurtFlashPeak = Math.min(1, Math.max(this.hurtFlashS > 0 ? this.hurtFlashPeak : 0, (damage / 50) * HURT_FLASH_PER_50));
    this.hurtFlashS = HURT_FLASH_S;
    if (!from) return;
    const element = document.createElement('div');
    element.className = 'damage-dir';
    this.hurtLayer.appendChild(element);
    this.indicators.push({ element, x: from.x, z: from.z, ageS: 0 });
    while (this.indicators.length > MAX_HURT_INDICATORS) this.indicators.shift()!.element.remove();
  }

  /** Pantalla de muerte (null = la quita al reaparecer). */
  showDeath(info: DeathInfo | null): void {
    this.death.hidden = !info;
    if (!info) return;
    const ownGrenade = !info.killer && info.cause !== null && isGrenadeId(info.cause);
    this.deathTitle.textContent = info.killer ? 'ELIMINADO POR' : info.cause === 'fall' ? 'TE CAÍSTE' : ownGrenade ? 'TU PROPIA GRANADA' : 'ELIMINADO';
    this.deathKiller.textContent = info.killer?.name ?? '';
    this.deathKiller.style.color = info.killer?.color ?? '';
    this.deathCause.textContent = (info.killer || ownGrenade) && info.cause ? `[${causeLabel(info.cause)}]${info.headshot ? ' ◎ HEADSHOT' : ''}` : '';
  }

  /** Quita los indicadores de daño (al morir, al reaparecer o al salir de la sala). */
  clearHurt(): void {
    for (const indicator of this.indicators) indicator.element.remove();
    this.indicators.length = 0;
    this.hurtFlashS = 0;
    this.hurtFlash.style.opacity = '0';
  }

  /** Aviso corto en el centro de abajo (p. ej. "Sin batería"). */
  showHint(text: string, seconds = 1.5): void {
    this.hint.textContent = text;
    this.hint.hidden = false;
    this.hintS = seconds;
  }

  update(dt: number, s: HudState, camera: PerspectiveCamera, hpLabels: readonly { pos: Vector3; hp: number; visible: boolean }[]): void {
    const width = window.innerWidth;
    const height = window.innerHeight;

    // Mira: la separación de las líneas es el cono real de dispersión en pantalla.
    const gap = Math.max(CROSSHAIR_MIN_GAP_PX, (Math.tan(MathUtils.degToRad(s.spreadDeg)) / Math.tan(MathUtils.degToRad(s.fovDeg / 2))) * (height / 2));
    this.crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
    this.crosshair.hidden = s.scoped || s.respawnS !== null || s.crosshairOff;
    this.crosshair.dataset['tone'] = s.nvLevel > 0.5 ? 'nv' : s.brightBehindCrosshair ? 'bright' : 'normal';
    this.scope.hidden = !s.scoped;

    this.hitmarkerS = Math.max(0, this.hitmarkerS - dt);
    this.hitmarker.style.opacity = String(this.hitmarkerS / HITMARKER_S);

    // Vida.
    const hp = Math.max(0, Math.round(s.hp));
    this.hpValue.textContent = String(hp);
    this.fillBar(this.hpBar, hp / PLAYER_HP);
    this.hpBar.dataset['low'] = String(hp <= PLAYER_HP * 0.3);

    // Batería de las gafas.
    this.fillBar(this.nvBar, s.batteryS / NV_BATTERY_S);
    this.nvBar.dataset['low'] = String(s.batteryS < NV_BATTERY_S * 0.25);
    this.nvLabel.dataset['on'] = String(s.nvOn);

    // Munición.
    this.weaponName.textContent = s.weaponName;
    this.ammoMag.textContent = String(s.mag);
    this.ammoMag.dataset['low'] = String(s.mag <= Math.ceil(s.magazine * 0.25));
    this.ammoReserve.textContent = s.reserve === null ? '∞' : String(s.reserve);
    this.reloadBar.hidden = s.reload < 0;
    this.reloadBar.style.setProperty('--progress', String(Math.max(0, s.reload)));

    this.glare.style.opacity = String(s.glare);

    // Muerte y protección.
    // Sin reaparición (por rondas: hasta la ronda siguiente), sin cuenta.
    this.deathTimer.textContent = s.respawnS !== null ? `REAPARECES EN ${Math.max(0, s.respawnS).toFixed(1)} s` : '';
    this.shield.hidden = !(s.protectedS > 0 && s.respawnS === null);
    if (!this.shield.hidden) this.shield.textContent = `PROTEGIDO ${s.protectedS.toFixed(1)} s · DISPARAR LA QUITA`;

    // Daño recibido: borde rojo y arcos que apuntan hacia quien disparó.
    this.hurtFlashS = Math.max(0, this.hurtFlashS - dt);
    this.hurtFlash.style.opacity = String(this.hurtFlashPeak * (this.hurtFlashS / HURT_FLASH_S));
    camera.getWorldDirection(this.forward);
    const fx = this.forward.x;
    const fz = this.forward.z;
    const flat = Math.hypot(fx, fz) || 1;
    for (let i = this.indicators.length - 1; i >= 0; i--) {
      const indicator = this.indicators[i]!;
      indicator.ageS += dt;
      if (indicator.ageS >= HURT_INDICATOR_S) {
        indicator.element.remove();
        this.indicators.splice(i, 1);
        continue;
      }
      // Ángulo desde el frente de la cámara, positivo hacia la derecha (como gira el CSS).
      const dx = indicator.x - camera.position.x;
      const dz = indicator.z - camera.position.z;
      const ahead = (dx * fx + dz * fz) / flat;
      const right = (dx * -fz + dz * fx) / flat;
      const angle = Math.atan2(right, ahead);
      indicator.element.style.transform = `rotate(${angle.toFixed(3)}rad) translateY(${-HURT_INDICATOR_RADIUS_PX}px)`;
      indicator.element.style.opacity = String(1 - (indicator.ageS / HURT_INDICATOR_S) ** 2);
    }

    if (this.hintS > 0) {
      this.hintS -= dt;
      if (this.hintS <= 0) this.hint.hidden = true;
    }
    this.pickupPrompt.hidden = s.pickup === null;
    if (s.pickup) {
      if (this.pickupPrompt.textContent !== s.pickup.text) this.pickupPrompt.textContent = s.pickup.text;
      this.pickupPrompt.style.setProperty('--drop-color', s.pickup.color);
    }

    // Números de daño.
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i]!;
      n.ageS += dt;
      if (n.ageS >= DAMAGE_NUMBER_S) {
        n.element.remove();
        this.numbers.splice(i, 1);
        continue;
      }
      const screen = this.toScreen(n.pos, camera, width, height);
      if (!screen) {
        n.element.style.opacity = '0';
        continue;
      }
      const t = n.ageS / DAMAGE_NUMBER_S;
      n.element.style.transform = `translate(${screen.x}px, ${screen.y - t * DAMAGE_NUMBER_RISE_PX}px) translate(-50%, -50%)`;
      n.element.style.opacity = String(1 - t * t);
    }

    // Barras de vida de los muñecos.
    while (this.hpBars.length < hpLabels.length) {
      const bar = document.createElement('div');
      bar.className = 'target-hp';
      bar.appendChild(document.createElement('i'));
      this.worldLayer.appendChild(bar);
      this.hpBars.push(bar);
    }
    hpLabels.forEach((label, i) => {
      const bar = this.hpBars[i]!;
      const screen = label.visible ? this.toScreen(label.pos, camera, width, height) : null;
      bar.hidden = !screen;
      if (!screen) return;
      bar.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -50%)`;
      bar.style.setProperty('--hp', String(label.hp / PLAYER_HP));
    });
  }

  private fillBar(bar: HTMLElement, fraction: number): void {
    const lit = Math.ceil(MathUtils.clamp(fraction, 0, 1) * BAR_SEGMENTS - 1e-6);
    [...bar.children].forEach((segment, i) => segment.classList.toggle('on', i < lit));
  }

  private toScreen(pos: Vector3, camera: PerspectiveCamera, width: number, height: number): { x: number; y: number } | null {
    this.projected.copy(pos).project(camera);
    if (this.projected.z > 1 || Math.abs(this.projected.x) > 1.2 || Math.abs(this.projected.y) > 1.2) return null;
    return { x: (this.projected.x * 0.5 + 0.5) * width, y: (-this.projected.y * 0.5 + 0.5) * height };
  }
}
