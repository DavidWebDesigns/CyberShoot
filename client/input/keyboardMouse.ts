import { normalizeCode } from '../settings/keys';
import type { ButtonAction, InputSource, LookDelta, MoveAxes } from './actions';

// Entrada de PC: teclado + mouse. El teclado funciona siempre que la página tenga el foco.
// Para mirar: clic en el juego captura el mouse (Pointer Lock, Esc lo suelta); ese primer clic
// no dispara. Con el mouse capturado, clic izquierdo dispara y clic derecho apunta.
// Si el navegador no deja capturarlo (p. ej. dentro de un iframe o un panel embebido, o justo
// después de soltarlo con Esc), la cámara igual sigue al mouse sin apretar nada: el cursor se
// esconde sobre el juego y, cerca del borde izquierdo o derecho, la cámara sigue girando para
// poder dar la vuelta entera. Esc deja de seguirlo; cada clic vuelve a intentar capturarlo.
// Se usa `event.code`, que es la posición física de la tecla: WASD queda igual en teclados en
// español, inglés o francés.
// Las teclas se eligen en Ajustes → Controles (client/settings/keys.ts).
//
// Granadas: una tecla elige el tipo y mantener la de lanzar prepara (se ve el arco); al soltarla
// se lanza, y con el clic derecho apretado sale corta y suave.

/** Botones del mouse: 0 = izquierdo, 2 = derecho. */
const MOUSE_BINDINGS: Readonly<Record<number, ButtonAction>> = { 0: 'fire', 2: 'aim' };

/** Radianes por píxel de mouse con la sensibilidad en 1. */
const MOUSE_SENSITIVITY = 0.0022;
/** Sin captura del mouse: franja de cada borde (fracción del ancho) donde la cámara sigue girando. */
export const EDGE_TURN_MARGIN = 0.1;
/** Giro en el mismo borde (rad/s); crece de 0 a esto a lo largo de la franja. */
export const EDGE_TURN_RAD_S = 2.6;
/** Tope del tiempo entre lecturas para el giro de borde (s), por si la pestaña estuvo en pausa. */
const EDGE_TURN_MAX_DT_S = 0.1;

/**
 * Giro de borde sin captura del mouse (rad, positivo = a la derecha, como mover el mouse a la
 * derecha): `cursorX` es la posición del cursor en el ancho de la ventana (0 a 1).
 */
export function edgeTurnRad(cursorX: number, dt: number): number {
  const left = (EDGE_TURN_MARGIN - cursorX) / EDGE_TURN_MARGIN;
  const right = (cursorX - (1 - EDGE_TURN_MARGIN)) / EDGE_TURN_MARGIN;
  if (left > 0) return -Math.min(1, left) * EDGE_TURN_RAD_S * dt;
  if (right > 0) return Math.min(1, right) * EDGE_TURN_RAD_S * dt;
  return 0;
}

/** true si el evento viene de un campo de texto (el nombre o el código del menú): no es para el juego. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

/** Cómo se mira con el mouse: capturado, siguiéndolo sin captura, o todavía sin entrar al juego. */
export type MouseLookMode = 'locked' | 'follow' | 'idle';

export class KeyboardMouseInput implements InputSource {
  private readonly down = new Set<ButtonAction>();
  private readonly pressed = new Set<ButtonAction>();
  private look: LookDelta = { yaw: 0, pitch: 0 };
  /** Sin captura del mouse: la cámara sigue al mouse (después de un clic en el juego). */
  private following = false;
  /** Posición del cursor en el ancho de la ventana (0 a 1), o null si está fuera. */
  private cursorX: number | null = null;
  private lastLookAt = performance.now();
  private keys = new Map<string, ButtonAction>();
  private sensitivity = 1;
  private pitchSign = 1;
  /** En modo táctil el mouse no captura ni apunta: los toques son de los controles táctiles. */
  mouseEnabled = true;
  /** Hay un menú abierto: las teclas (Tab, Espacio…) son para moverse por él. */
  blocked = false;
  /** El jugador soltó el mouse (Esc o cambiar de ventana) mientras miraba con él. */
  onRelease: (() => void) | null = null;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Escape' && this.following) this.release();
      // En los menús (y escribiendo en un campo de texto) las teclas son de la página.
      if (this.blocked || isTypingTarget(event.target)) return;
      const action = this.keys.get(normalizeCode(event.code));
      if (!action) return;
      event.preventDefault();
      this.press(action);
    });
    window.addEventListener('keyup', (event) => {
      const action = this.keys.get(normalizeCode(event.code));
      if (action) this.down.delete(action);
    });
    // Al perder el foco no llegan los keyup: soltar todo para que la cámara no siga sola.
    window.addEventListener('blur', () => {
      this.down.clear();
      if (this.following) this.release();
    });

    target.addEventListener('mousedown', (event) => {
      if (!this.mouseEnabled) return;
      const action = MOUSE_BINDINGS[event.button];
      // Con el mouse capturado, o siguiéndolo, los clics son del juego.
      if (this.pointerLocked || this.following) {
        if (action) this.press(action);
      }
      if (this.pointerLocked || event.button !== 0) return;
      this.capture();
    });
    window.addEventListener('mouseup', (event) => {
      const action = MOUSE_BINDINGS[event.button];
      if (action) this.down.delete(action);
    });
    document.addEventListener('pointerlockerror', () => this.setFollowing(true));
    document.addEventListener('pointerlockchange', () => {
      if (this.pointerLocked) {
        this.setFollowing(false);
      } else {
        // Al soltar el mouse (Esc) no queda el gatillo apretado.
        this.down.delete('fire');
        this.down.delete('aim');
        this.onRelease?.();
      }
    });
    // Clic derecho apunta: sin menú contextual sobre el juego.
    target.addEventListener('contextmenu', (event) => event.preventDefault());
    target.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        if (event.deltaY !== 0) this.pressed.add(event.deltaY > 0 ? 'weaponNext' : 'weaponPrev');
      },
      { passive: false },
    );
    document.addEventListener('mousemove', (event) => {
      this.cursorX = event.clientX / Math.max(1, window.innerWidth);
      if (!this.pointerLocked && !this.following) return;
      this.look.yaw += event.movementX * MOUSE_SENSITIVITY * this.sensitivity;
      this.look.pitch -= event.movementY * MOUSE_SENSITIVITY * this.sensitivity * this.pitchSign;
    });
    // El cursor salió de la ventana: no hay borde que seguir.
    document.documentElement.addEventListener('mouseleave', () => (this.cursorX = null));
  }

  /** Teclas y sensibilidad de Ajustes. */
  configure(options: { keys: Map<string, ButtonAction>; sensitivity: number; invertY: boolean }): void {
    this.keys = options.keys;
    this.sensitivity = options.sensitivity;
    this.pitchSign = options.invertY ? -1 : 1;
    this.down.clear();
  }

  /**
   * Captura el mouse (necesita un clic del jugador). Si el navegador se niega, la cámara sigue al
   * mouse igual. requestPointerLock devuelve una promesa en los navegadores nuevos.
   */
  capture(): void {
    if (!this.mouseEnabled || this.pointerLocked) return;
    try {
      const request = this.target.requestPointerLock() as Promise<void> | undefined;
      request?.catch(() => this.setFollowing(true));
    } catch {
      this.setFollowing(true);
    }
  }

  /** Deja de mirar con el mouse sin avisar (al salir al menú o abrir la pausa). */
  letGo(): void {
    this.setFollowing(false);
    if (this.pointerLocked) document.exitPointerLock();
  }

  private release(): void {
    this.setFollowing(false);
    this.onRelease?.();
  }

  /** Cómo se está mirando con el mouse (para avisos en el HUD). */
  get mouseLook(): MouseLookMode {
    return this.pointerLocked ? 'locked' : this.following ? 'follow' : 'idle';
  }

  private setFollowing(on: boolean): void {
    if (this.following === on) return;
    this.following = on;
    this.target.style.cursor = on ? 'none' : '';
    if (!on) {
      this.down.delete('fire');
      this.down.delete('aim');
    }
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.target;
  }

  private press(action: ButtonAction): void {
    if (!this.down.has(action)) this.pressed.add(action);
    this.down.add(action);
  }

  moveAxes(): MoveAxes {
    const axis = (plus: ButtonAction, minus: ButtonAction): number => (this.down.has(plus) ? 1 : 0) - (this.down.has(minus) ? 1 : 0);
    return { forward: axis('moveForward', 'moveBack'), strafe: axis('moveRight', 'moveLeft') };
  }

  isDown(action: ButtonAction): boolean {
    return this.down.has(action);
  }

  wasPressed(action: ButtonAction): boolean {
    return this.pressed.has(action);
  }

  consumeLook(): LookDelta {
    const now = performance.now();
    const dt = Math.min(EDGE_TURN_MAX_DT_S, Math.max(0, (now - this.lastLookAt) / 1000));
    this.lastLookAt = now;
    // Siguiendo al mouse sin captura, el cursor choca con el borde de la pantalla: ahí se sigue girando.
    if (this.following && this.cursorX !== null) this.look.yaw += edgeTurnRad(this.cursorX, dt);
    const look = this.look;
    this.look = { yaw: 0, pitch: 0 };
    return look;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
