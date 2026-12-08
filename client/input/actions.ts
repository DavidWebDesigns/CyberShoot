// Acciones del jugador, independientes del dispositivo. La lógica del juego solo habla en
// acciones y ejes; cada fuente de entrada (teclado+mouse, y en la fase 12 la táctil) las traduce.

export const BUTTON_ACTIONS = [
  'moveForward',
  'moveBack',
  'moveLeft',
  'moveRight',
  'jump',
  /** Agacharse; en el agua, sumergirse; en una escalera de mano, bajar. */
  'crouch',
  /** Caminar silencioso. */
  'walk',
  /** Herramienta de desarrollo: alterna entre el jugador y la cámara libre. */
  'toggleFly',
  'slot1',
  'slot2',
  'slot3',
  'slot4',
  'slot5',
  'slot6',
  'slot7',
  'slot8',
  'slot9',
] as const;

export type ButtonAction = (typeof BUTTON_ACTIONS)[number];

export const SLOT_ACTIONS: readonly ButtonAction[] = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8', 'slot9'];

export interface LookDelta {
  /** Giro horizontal en radianes (positivo = a la derecha). */
  yaw: number;
  /** Giro vertical en radianes (positivo = hacia arriba). */
  pitch: number;
}

/** Movimiento pedido, de -1 a 1 en cada eje (analógico: el joystick táctil da valores intermedios). */
export interface MoveAxes {
  /** Positivo = adelante. */
  forward: number;
  /** Positivo = a la derecha. */
  strafe: number;
}

export interface InputSource {
  /** true mientras la acción está apretada. */
  isDown(action: ButtonAction): boolean;
  /** true solo en el cuadro en que se apretó. */
  wasPressed(action: ButtonAction): boolean;
  /** Ejes de movimiento de este momento. */
  moveAxes(): MoveAxes;
  /** Giro de cámara acumulado desde el cuadro anterior (lo vacía). */
  consumeLook(): LookDelta;
  /** true cuando el juego tiene el control (mouse capturado, o pantalla táctil activa). */
  readonly active: boolean;
  /** Llamar al final de cada cuadro. */
  endFrame(): void;
}
