import type { ButtonAction, InputSource, LookDelta, MoveAxes } from './actions';

// Entrada de PC: teclado + mouse con Pointer Lock (clic en el juego para capturar el mouse,
// Esc para soltarlo). Se usa `event.code`, que es la posición física de la tecla: WASD queda
// igual en teclados en español, inglés o francés.
//
// Agacharse va en Ctrl y también en C: fuera de pantalla completa el navegador se reserva
// Ctrl+W (cerrar pestaña) y Ctrl+D, así que C es la alternativa segura mientras se camina.

const KEY_BINDINGS: Readonly<Record<string, ButtonAction>> = {
  KeyW: 'moveForward',
  ArrowUp: 'moveForward',
  KeyS: 'moveBack',
  ArrowDown: 'moveBack',
  KeyA: 'moveLeft',
  ArrowLeft: 'moveLeft',
  KeyD: 'moveRight',
  ArrowRight: 'moveRight',
  Space: 'jump',
  ControlLeft: 'crouch',
  ControlRight: 'crouch',
  KeyC: 'crouch',
  ShiftLeft: 'walk',
  ShiftRight: 'walk',
  KeyF: 'toggleFly',
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
  Digit4: 'slot4',
  Digit5: 'slot5',
  Digit6: 'slot6',
  Digit7: 'slot7',
  Digit8: 'slot8',
  Digit9: 'slot9',
};

/** Radianes por píxel de mouse (el ajuste de sensibilidad llega con el menú de ajustes). */
const MOUSE_SENSITIVITY = 0.0022;

export class KeyboardMouseInput implements InputSource {
  private readonly down = new Set<ButtonAction>();
  private readonly pressed = new Set<ButtonAction>();
  private look: LookDelta = { yaw: 0, pitch: 0 };

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (event) => {
      const action = KEY_BINDINGS[event.code];
      if (!action) return;
      event.preventDefault();
      if (!this.down.has(action)) this.pressed.add(action);
      this.down.add(action);
    });
    window.addEventListener('keyup', (event) => {
      const action = KEY_BINDINGS[event.code];
      if (action) this.down.delete(action);
    });
    // Al perder el foco no llegan los keyup: soltar todo para que la cámara no siga sola.
    window.addEventListener('blur', () => this.down.clear());
    target.addEventListener('click', () => {
      if (!this.pointerLocked) void target.requestPointerLock();
    });
    document.addEventListener('mousemove', (event) => {
      if (!this.pointerLocked) return;
      this.look.yaw += event.movementX * MOUSE_SENSITIVITY;
      this.look.pitch -= event.movementY * MOUSE_SENSITIVITY;
    });
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.target;
  }

  get active(): boolean {
    return this.pointerLocked;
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
    const look = this.look;
    this.look = { yaw: 0, pitch: 0 };
    return look;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
