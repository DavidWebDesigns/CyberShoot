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
  /** Disparar (mantener con armas automáticas). */
  'fire',
  /** Apuntar con el arma a la cara (francotirador: visor). */
  'aim',
  'reload',
  /** Sacar el arma principal (1) o la pistola (2). */
  'weaponPrimary',
  'weaponSecondary',
  /** Rueda del mouse: alterna entre las dos armas. */
  'weaponNext',
  'weaponPrev',
  /** Gafas de visión nocturna. */
  'nightVision',
  /** Marcador (mantener). */
  'scoreboard',
  /** Herramienta de prueba: ir al siguiente lugar del mapa. */
  'nextPlace',
  /** Herramientas de prueba de la fase 3 (hasta que haya drops): poner un arma principal. */
  'testWeapon1',
  'testWeapon2',
  'testWeapon3',
  'testWeapon4',
  /** Herramienta de desarrollo: alterna entre el jugador y la cámara libre. */
  'toggleFly',
] as const;

export type ButtonAction = (typeof BUTTON_ACTIONS)[number];

/** Armero de prueba: cada acción pone una de las armas principales (SMG, rifle, escopeta, francotirador). */
export const TEST_WEAPON_ACTIONS: readonly ButtonAction[] = ['testWeapon1', 'testWeapon2', 'testWeapon3', 'testWeapon4'];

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
  /** Llamar al final de cada cuadro. */
  endFrame(): void;
}
