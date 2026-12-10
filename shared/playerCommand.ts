import { PHYSICS_DT } from './constants';
import { spawnBody, stepBody, type MoveInput, type PlayerBody, type StepEvents, type VoxelSource } from './physics';

// Un comando = la entrada de UN paso de física (PHYSICS_DT) del jugador. El cliente lo aplica
// enseguida (predicción) y lo envía; el servidor aplica los mismos comandos en el mismo orden
// con el mismo código, así los dos llegan al mismo cuerpo. El cliente envía entradas, nunca
// posiciones (docs/red-y-salas.md).

/** Botones de un comando (máscara de bits). */
export const CommandButton = {
  jump: 1,
  crouch: 2,
  walk: 4,
} as const;
export const COMMAND_BUTTONS_MASK = 7;

/** Límites que el servidor impone a lo que llega (con valores fuera de rango se recorta). */
export const PITCH_LIMIT_RAD = (89 * Math.PI) / 180;
/** El más lento: criogénica cerca (0.4) × botiquín (0.5) × francotirador (0.9) = 0.18. */
export const SPEED_MULT_MIN = 0.1;

export interface InputCommand {
  /** Número de secuencia, creciente: el servidor confirma hasta cuál aplicó. */
  seq: number;
  /** -1 a 1 (analógico en el táctil). */
  forward: number;
  strafe: number;
  /** Hacia dónde mira (rad); pitch solo sirve para que los demás vean hacia dónde apunta. */
  yaw: number;
  pitch: number;
  /** CommandButton combinados. */
  buttons: number;
  /** Velocidad por el arma en la mano (francotirador 0.9). El servidor solo acepta ≤ 1. */
  speedMult: number;
  /**
   * Herramienta de prueba (tecla P, cámara libre): antes del paso, aparecer en este punto (m).
   * El servidor solo la acepta en salas de práctica.
   */
  teleport?: [number, number, number];
}

/**
 * Redondea un comando como viaja por la red (menos bytes en el JSON). El cliente simula con el
 * comando ya redondeado, así su predicción usa exactamente lo mismo que recibe el servidor.
 */
export function quantizeCommand(cmd: InputCommand): InputCommand {
  const q = (v: number, step: number): number => Math.round(v / step) * step;
  const out: InputCommand = {
    seq: cmd.seq,
    forward: q(cmd.forward, 1e-3),
    strafe: q(cmd.strafe, 1e-3),
    yaw: q(wrapAngle(cmd.yaw), 1e-4),
    pitch: q(cmd.pitch, 1e-4),
    buttons: cmd.buttons & COMMAND_BUTTONS_MASK,
    speedMult: q(cmd.speedMult, 1e-3),
  };
  if (cmd.teleport) out.teleport = [q(cmd.teleport[0], 1e-3), q(cmd.teleport[1], 1e-3), q(cmd.teleport[2], 1e-3)];
  return out;
}

/** Ángulo llevado a (-π, π]. */
export function wrapAngle(rad: number): number {
  const wrapped = rad - 2 * Math.PI * Math.floor((rad + Math.PI) / (2 * Math.PI));
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

export function commandToMoveInput(cmd: InputCommand): MoveInput {
  return {
    forward: cmd.forward,
    strafe: cmd.strafe,
    yaw: cmd.yaw,
    jump: (cmd.buttons & CommandButton.jump) !== 0,
    crouch: (cmd.buttons & CommandButton.crouch) !== 0,
    walk: (cmd.buttons & CommandButton.walk) !== 0,
    speedMult: cmd.speedMult,
  };
}

/**
 * Aplica un comando: teletransporte de prueba si trae uno, y un paso de física. Devuelve el
 * cuerpo (uno nuevo si hubo teletransporte) y lo que pasó en el paso. Ojo: sin teletransporte
 * modifica `body` en el lugar (como stepBody); quien necesite conservarlo, que pase una copia.
 */
export function applyCommand(body: PlayerBody, cmd: InputCommand, world: VoxelSource): { body: PlayerBody; events: StepEvents } {
  const current = cmd.teleport ? spawnBody(world, cmd.teleport[0], cmd.teleport[1], cmd.teleport[2]) : body;
  const events = stepBody(current, commandToMoveInput(cmd), world, PHYSICS_DT);
  return { body: current, events };
}
