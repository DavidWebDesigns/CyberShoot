// Acciones del jugador, independientes del dispositivo. La lógica del juego solo habla en
// acciones; cada fuente de entrada (teclado+mouse, y en la fase 12 la táctil) las traduce.

export const BUTTON_ACTIONS = [
  'moveForward',
  'moveBack',
  'moveLeft',
  'moveRight',
  'moveUp',
  'moveDown',
  'sprint',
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

export interface InputSource {
  /** true mientras la acción está apretada. */
  isDown(action: ButtonAction): boolean;
  /** true solo en el cuadro en que se apretó. */
  wasPressed(action: ButtonAction): boolean;
  /** Giro de cámara acumulado desde el cuadro anterior (lo vacía). */
  consumeLook(): LookDelta;
  /** Llamar al final de cada cuadro. */
  endFrame(): void;
}
