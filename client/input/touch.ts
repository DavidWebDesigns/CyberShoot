import { JOYSTICK_RADIUS_PX, TOUCH_GRENADE_HOLD_S, TOUCH_OPACITY_REST, TOUCH_VIBRATE_MS } from '@cybershoot/shared/constants';
import type { ButtonAction, InputSource, LookDelta, MoveAxes } from './actions';
import { followStick, stickState, type StickState } from './joystick';
import { touchLayout } from './touchLayout';

// Entrada táctil (docs/hud-movil-ajustes.md → Controles). Mitad izquierda: joystick flotante que
// aparece donde se pone el pulgar. Mitad derecha: arrastrar para apuntar. Los botones están en
// index.html (#touch) y su distribución en el CSS.
//
// Granada: un toque corto cambia de tipo; mantener prepara (se ve el arco) y al soltar se lanza.
// Agacharse, la mira y el marcador quedan puestos hasta el siguiente toque.

/** Radianes por píxel con la sensibilidad en 1: medio celular de lado a lado es casi media vuelta. */
const TOUCH_LOOK_RAD_PX = 0.0065;

type TouchButton =
  | 'fire'
  | 'fireLeft'
  | 'aim'
  | 'weapon'
  | 'jump'
  | 'crouch'
  | 'reload'
  | 'grenade'
  | 'medkit'
  | 'pickup'
  | 'nightVision'
  | 'scoreboard'
  | 'emotes'
  | 'map'
  | 'settings';

/** Botones que además apuntan si se arrastra el dedo desde ellos. */
const DRAG_BUTTONS: ReadonlySet<TouchButton> = new Set(['fire', 'fireLeft', 'grenade']);
/** Botones que aprietan una acción mientras se tocan. */
const HOLD: Partial<Record<TouchButton, ButtonAction>> = {
  fire: 'fire',
  fireLeft: 'fire',
  jump: 'jump',
  weapon: 'weaponNext',
  reload: 'reload',
  medkit: 'medkit',
  pickup: 'pickup',
  nightVision: 'nightVision',
};
/** Botones que prenden y apagan una acción. */
const TOGGLE: Partial<Record<TouchButton, ButtonAction>> = { crouch: 'crouch', aim: 'aim', scoreboard: 'scoreboard' };

interface Finger {
  kind: 'stick' | 'look' | 'button';
  button: TouchButton | null;
  element: HTMLElement | null;
  x: number;
  y: number;
  /** Solo la granada: cuándo se apoyó (ms) y si ya se está preparando. */
  startedAt: number;
}

export interface TouchOptions {
  sensitivity: number;
  invertY: boolean;
  vibration: boolean;
  buttonScale: number;
  buttonOpacity: number;
  leftFire: boolean;
}

export interface TouchCallbacks {
  openMenu(): void;
  emotes(): void;
  /** Abre o cierra el minimapa. */
  map(): void;
  /** Toque corto en la granada (cambia de tipo). */
  grenadeTap(): void;
}

/** Lo que el juego les cuenta a los botones en cada cuadro. */
export interface TouchView {
  /** Puede moverse y disparar (muerto o mirando, solo quedan los botones de arriba). */
  alive: boolean;
  /** Sigue a un compañero: un toque pasa al siguiente. */
  spectating: boolean;
  weapon: string;
  /** El arma tiene mira telescópica, o el jugador pidió el botón de mira en Ajustes. */
  aimButton: boolean;
  grenades: number;
  grenadeLetter: string;
  grenadeColor: string;
  medkits: number;
  /** Hay algo que recoger con el botón (cambiar de arma). */
  pickup: boolean;
  nightVision: boolean;
  /** Algo le quita la mira de las manos: recargar, cambiar de arma, curarse… */
  aimBlocked: boolean;
}

export class TouchInput implements InputSource {
  /** Freno de la asistencia de puntería (1 = sin freno). */
  slowdown = 1;
  /** Disparo automático: la mira está sobre un enemigo. */
  autoTrigger = false;

  private readonly fingers = new Map<number, Finger>();
  private readonly down = new Map<ButtonAction, number>();
  private readonly toggled = new Set<ButtonAction>();
  private readonly pressed = new Set<ButtonAction>();
  private readonly buttons = new Map<TouchButton, HTMLElement>();
  private look: LookDelta = { yaw: 0, pitch: 0 };
  private stick: StickState = { forward: 0, strafe: 0, walk: false };
  private readonly stickEl: HTMLElement;
  private readonly knobEl: HTMLElement;
  private readonly grenadeCount: HTMLElement;
  private readonly medkitCount: HTMLElement;
  private options: TouchOptions = { sensitivity: 1, invertY: false, vibration: true, buttonScale: 1, buttonOpacity: TOUCH_OPACITY_REST, leftFire: false };
  private view: TouchView | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly callbacks: TouchCallbacks,
  ) {
    for (const el of root.querySelectorAll<HTMLElement>('[data-touch]')) this.buttons.set(el.dataset['touch'] as TouchButton, el);
    this.stickEl = root.querySelector<HTMLElement>('#touch-stick')!;
    this.knobEl = this.stickEl.querySelector<HTMLElement>('i')!;
    this.grenadeCount = this.buttons.get('grenade')!.querySelector<HTMLElement>('b')!;
    this.medkitCount = this.buttons.get('medkit')!.querySelector<HTMLElement>('b')!;
    this.stickEl.style.setProperty('--r', `${JOYSTICK_RADIUS_PX}px`);

    root.addEventListener('pointerdown', (event) => this.start(event));
    root.addEventListener('pointermove', (event) => this.move(event));
    root.addEventListener('pointerup', (event) => this.end(event, false));
    root.addEventListener('pointercancel', (event) => this.end(event, true));
    root.addEventListener('contextmenu', (event) => event.preventDefault());
    // iPhone: sin esto, mantener el dedo selecciona o hace zoom.
    root.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
    // Al girar el celular (o al cambiar la muesca de lado) cambia el área útil, no solo la ventana.
    new ResizeObserver(() => this.layout()).observe(this.root.querySelector('.touch-pad')!);
    window.addEventListener('blur', () => this.releaseAll());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    if (on) this.layout();
    else this.releaseAll();
  }

  configure(options: TouchOptions): void {
    this.options = options;
    this.root.style.setProperty('--touch-rest', String(options.buttonOpacity));
    this.buttons.get('fireLeft')!.hidden = !options.leftFire;
    this.layout();
  }

  /** Suelta todo (al abrir un menú, morir o salir). */
  releaseAll(): void {
    for (const finger of this.fingers.values()) finger.element?.classList.remove('on');
    this.fingers.clear();
    this.down.clear();
    this.toggled.clear();
    this.look = { yaw: 0, pitch: 0 };
    this.autoTrigger = false;
    this.releaseStick();
    this.paintToggles();
  }

  /** Cierra el marcador (su botón de cerrar está encima de los controles). */
  closeScoreboard(): void {
    if (this.toggled.delete('scoreboard')) this.paintToggles();
  }

  /** Muestra solo los botones que sirven ahora. Barato: escribe en la página solo lo que cambió. */
  update(view: TouchView): void {
    const before = this.view;
    this.view = { ...view };
    if (view.aimBlocked || !view.aimButton || !view.alive) {
      if (this.toggled.delete('aim')) this.paintToggles();
    }
    if (!view.alive && this.toggled.delete('crouch')) this.paintToggles();
    if (before?.alive !== view.alive) {
      this.root.classList.toggle('dead', !view.alive);
      if (!view.alive) this.dropCombatFingers();
    }
    if (before?.weapon !== view.weapon) this.buttons.get('weapon')!.dataset['weapon'] = view.weapon;
    if (before?.aimButton !== view.aimButton) this.buttons.get('aim')!.hidden = !view.aimButton;
    if (before?.pickup !== view.pickup) this.buttons.get('pickup')!.hidden = !view.pickup;
    if (before?.nightVision !== view.nightVision) this.buttons.get('nightVision')!.classList.toggle('active', view.nightVision);
    if (before?.medkits !== view.medkits) {
      this.buttons.get('medkit')!.hidden = view.medkits === 0;
      this.medkitCount.textContent = String(view.medkits);
    }
    if (before?.grenades !== view.grenades || before.grenadeLetter !== view.grenadeLetter || before.grenadeColor !== view.grenadeColor) {
      const button = this.buttons.get('grenade')!;
      button.classList.toggle('empty', view.grenades === 0);
      button.style.setProperty('--c', view.grenades === 0 ? '' : view.grenadeColor);
      button.querySelector('text')!.textContent = view.grenadeLetter;
      this.grenadeCount.textContent = String(view.grenades);
    }
  }

  // ── Dedos ─────────────────────────────────────────────────────────
  private start(event: PointerEvent): void {
    event.preventDefault();
    try {
      this.root.setPointerCapture(event.pointerId);
    } catch {
      // Puntero que ya se fue: sus eventos siguen llegando mientras esté encima.
    }
    const element = (event.target as Element).closest<HTMLElement>('[data-touch]');
    const button = (element?.dataset['touch'] ?? null) as TouchButton | null;
    const finger: Finger = { kind: 'look', button, element, x: event.clientX, y: event.clientY, startedAt: performance.now() };
    if (button) {
      finger.kind = 'button';
      element!.classList.add('on');
      this.pressButton(button);
    } else if (this.view?.spectating) {
      this.pressed.add('fire');
    } else if (event.clientX < window.innerWidth / 2 && !this.hasStick()) {
      finger.kind = 'stick';
      this.stickEl.hidden = false;
      this.moveStickBase(finger.x, finger.y);
    }
    this.fingers.set(event.pointerId, finger);
  }

  private move(event: PointerEvent): void {
    const finger = this.fingers.get(event.pointerId);
    if (!finger) return;
    if (finger.kind === 'stick') {
      const base = followStick(finger.x, finger.y, event.clientX, event.clientY);
      finger.x = base.x;
      finger.y = base.y;
      this.moveStickBase(base.x, base.y);
      const dx = event.clientX - base.x;
      const dy = event.clientY - base.y;
      this.stick = stickState(dx, dy);
      this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stickEl.classList.toggle('walk', this.stick.walk);
      return;
    }
    if (finger.kind === 'look' || (finger.button && DRAG_BUTTONS.has(finger.button))) {
      const k = TOUCH_LOOK_RAD_PX * this.options.sensitivity;
      this.look.yaw += (event.clientX - finger.x) * k;
      this.look.pitch -= (event.clientY - finger.y) * k * (this.options.invertY ? -1 : 1);
    }
    finger.x = event.clientX;
    finger.y = event.clientY;
  }

  private end(event: PointerEvent, cancelled: boolean): void {
    const finger = this.fingers.get(event.pointerId);
    if (!finger) return;
    this.fingers.delete(event.pointerId);
    if (finger.kind === 'stick') this.releaseStick();
    if (!finger.button) return;
    finger.element?.classList.remove('on');
    const action = HOLD[finger.button];
    if (action) this.lift(action);
    if (finger.button === 'grenade' && !cancelled && performance.now() - finger.startedAt < TOUCH_GRENADE_HOLD_S * 1000) {
      this.pressed.add('grenadeNext');
      this.callbacks.grenadeTap();
    }
  }

  private pressButton(button: TouchButton): void {
    if (button !== 'fire' && button !== 'fireLeft') this.vibrate();
    const action = HOLD[button];
    if (action) {
      if (!this.down.has(action)) this.pressed.add(action);
      this.down.set(action, (this.down.get(action) ?? 0) + 1);
    }
    // Saltar también levanta al que está agachado.
    if (button === 'jump' && this.toggled.delete('crouch')) this.paintToggles();
    const toggle = TOGGLE[button];
    if (toggle) {
      if (!this.toggled.delete(toggle)) {
        this.toggled.add(toggle);
        this.pressed.add(toggle);
      }
      this.paintToggles();
    }
    if (button === 'settings') this.callbacks.openMenu();
    if (button === 'emotes') this.callbacks.emotes();
    if (button === 'map') this.callbacks.map();
  }

  private lift(action: ButtonAction): void {
    const left = (this.down.get(action) ?? 1) - 1;
    if (left > 0) this.down.set(action, left);
    else this.down.delete(action);
  }

  /** Al morir con los dedos puestos, los botones de combate quedan sueltos (los menús no). */
  private dropCombatFingers(): void {
    for (const [id, finger] of this.fingers) {
      finger.element?.classList.remove('on');
      this.fingers.delete(id);
    }
    this.down.clear();
    this.releaseStick();
  }

  private hasStick(): boolean {
    for (const finger of this.fingers.values()) if (finger.kind === 'stick') return true;
    return false;
  }

  private moveStickBase(x: number, y: number): void {
    this.stickEl.style.left = `${x}px`;
    this.stickEl.style.top = `${y}px`;
  }

  private releaseStick(): void {
    this.stick = { forward: 0, strafe: 0, walk: false };
    this.stickEl.hidden = true;
    this.stickEl.classList.remove('walk');
    this.knobEl.style.transform = '';
  }

  private paintToggles(): void {
    for (const [button, action] of Object.entries(TOGGLE)) {
      this.buttons.get(button as TouchButton)!.classList.toggle('active', this.toggled.has(action));
    }
  }

  private vibrate(): void {
    if (this.options.vibration) navigator.vibrate?.(TOUCH_VIBRATE_MS);
  }

  private layout(): void {
    const pad = this.root.querySelector<HTMLElement>('.touch-pad')!.getBoundingClientRect();
    if (pad.width === 0) return;
    const { scale, edge } = touchLayout(pad.width, pad.height, this.options.buttonScale);
    // En <body>: el HUD se acomoda entre los botones (styles/touch.css).
    document.body.style.setProperty('--touch-scale', scale.toFixed(3));
    document.body.style.setProperty('--touch-edge', `${edge}px`);
  }

  // ── InputSource ───────────────────────────────────────────────────
  isDown(action: ButtonAction): boolean {
    if (action === 'walk') return this.stick.walk;
    if (action === 'fire' && this.autoTrigger) return true;
    if (action === 'grenadeThrow') {
      const now = performance.now();
      for (const f of this.fingers.values()) if (f.button === 'grenade' && now - f.startedAt >= TOUCH_GRENADE_HOLD_S * 1000) return true;
      return false;
    }
    return this.down.has(action) || this.toggled.has(action);
  }

  wasPressed(action: ButtonAction): boolean {
    return this.pressed.has(action);
  }

  moveAxes(): MoveAxes {
    return { forward: this.stick.forward, strafe: this.stick.strafe };
  }

  consumeLook(): LookDelta {
    const look = { yaw: this.look.yaw * this.slowdown, pitch: this.look.pitch * this.slowdown };
    this.look = { yaw: 0, pitch: 0 };
    return look;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
