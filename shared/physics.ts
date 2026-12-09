import { BLOCK_LIQUID, BLOCK_SOLID, Block } from './blocks';
import {
  AIR_ACCEL,
  COYOTE_TIME_S,
  GRAVITY,
  GROUND_ACCEL,
  JUMP_BUFFER_S,
  JUMP_HEIGHT_M,
  LADDER_CLIMB_SPEED,
  MAX_FALL_SPEED,
  PHYSICS_DT,
  PLAYER_CROUCH_EYE_HEIGHT_M,
  PLAYER_CROUCH_HEIGHT_M,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HEIGHT_M,
  PLAYER_WIDTH_M,
  SPEED_CROUCH,
  SPEED_RUN,
  SPEED_WALK,
  STEP_HEIGHT_M,
  SWIM_DIVE_SPEED,
  SWIM_RISE_SPEED,
  VOXEL_SIZE_M,
  WATER_DRAG,
  WATER_EXIT_STEP_M,
  WATER_FLOAT_DEPTH_M,
  WATER_SPEED_FACTOR,
  WATER_SWIM_DEPTH_M,
} from './constants';

// Física del jugador, idéntica en el cliente (predicción) y en el servidor (autoridad):
// caja AABB contra la grilla de voxeles, gravedad, salto, agacharse, escalones automáticos de
// 1 voxel, agua y escaleras de mano. El cuerpo está en metros (posición = centro de los pies);
// las colisiones se calculan en voxeles. Sin Three.js ni nada del navegador.

/** Lo único que la física necesita del mapa (VoxelGrid lo cumple). */
export interface VoxelSource {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  get(x: number, y: number, z: number): number;
}

/** Entrada de un paso de física, ya traducida desde el teclado, el mouse o el táctil. */
export interface MoveInput {
  /** Avance de -1 (atrás) a 1 (adelante); analógico para el joystick táctil. */
  forward: number;
  /** Lateral de -1 (izquierda) a 1 (derecha). */
  strafe: number;
  /** Hacia dónde mira (rad): 0 = hacia -z, positivo gira a la izquierda (como la cámara de Three.js). */
  yaw: number;
  jump: boolean;
  /** Agacharse; en el agua, sumergirse; en una escalera de mano, bajar. */
  crouch: boolean;
  /** Caminar silencioso (más lento). */
  walk: boolean;
  /** Multiplicador de velocidad por el arma en la mano (francotirador 0.9). Por defecto 1. */
  speedMult?: number;
}

export interface PlayerBody {
  /** Centro de los pies, en metros. */
  x: number;
  y: number;
  z: number;
  /** Velocidad en m/s. */
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
  crouching: boolean;
  /** Los pies están en el agua. */
  inWater: boolean;
  /** Agua más honda que WATER_SWIM_DEPTH_M: se nada en vez de caminar. */
  swimming: boolean;
  /** Los ojos están bajo el agua. */
  headUnderwater: boolean;
  onLadder: boolean;
  /** Metros de agua sobre los pies (0 si no hay). */
  waterDepthM: number;
  /** Punto más alto desde que dejó de estar apoyado (para el daño por caída). */
  fallStartY: number;
  /** Tiempo que queda para saltar después de dejar el borde (s). */
  coyoteS: number;
  /** Tiempo que queda de un salto apretado en el aire, que sale al aterrizar (s). */
  jumpBufferS: number;
  /** El salto estaba apretado en el paso anterior (para detectar cuándo se aprieta). */
  jumpHeld: boolean;
}

/** Lo que pasó en un paso (la fase 5 usa la caída para el daño; el cliente, el escalón para la cámara). */
export interface StepEvents {
  /** Volvió a apoyarse (suelo, agua o escalera) después de estar en el aire. */
  landed: boolean;
  /** Altura de esa caída en metros. */
  fallM: number;
  /** La caída terminó en el agua (no hace daño). */
  intoWater: boolean;
  /** Metros que subió por un escalón automático en este paso. */
  steppedUpM: number;
}

const V = VOXEL_SIZE_M;
const EPS = 1e-6;
const HALF_WIDTH = PLAYER_WIDTH_M / 2 / V;
/** Margen para agarrarse de una escalera de mano sin estar metido en ella (voxeles). */
const LADDER_REACH = 0.3;
/** Fuerza con la que el agua lleva al jugador a la altura de flote (1/s). */
const FLOAT_SPRING = 4;
/** Velocidad de salto para llegar a JUMP_HEIGHT_M. */
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT_M);

export function createBody(x: number, y: number, z: number): PlayerBody {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    onGround: false,
    crouching: false,
    inWater: false,
    swimming: false,
    headUnderwater: false,
    onLadder: false,
    waterDepthM: 0,
    fallStartY: y,
    coyoteS: 0,
    jumpBufferS: 0,
    jumpHeld: false,
  };
}

export function bodyHeightM(body: PlayerBody): number {
  return body.crouching ? PLAYER_CROUCH_HEIGHT_M : PLAYER_HEIGHT_M;
}

export function eyeHeightM(body: PlayerBody): number {
  return body.crouching ? PLAYER_CROUCH_EYE_HEIGHT_M : PLAYER_EYE_HEIGHT_M;
}

// ── Cajas en voxeles ────────────────────────────────────────────────

/** Eje: 0 = x, 1 = y, 2 = z. */
type Axis = 0 | 1 | 2;
const NEXT_AXIS: readonly [Axis, Axis, Axis] = [1, 2, 0];
const PREV_AXIS: readonly [Axis, Axis, Axis] = [2, 0, 1];

/** Caja alineada a los ejes, en voxeles: [x, y, z]. */
interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

function bodyBox(body: PlayerBody, heightM: number): Box {
  const x = body.x / V;
  const y = body.y / V;
  const z = body.z / V;
  return { min: [x - HALF_WIDTH, y, z - HALF_WIDTH], max: [x + HALF_WIDTH, y + heightM / V, z + HALF_WIDTH] };
}

function copyBox(box: Box): Box {
  return { min: [...box.min], max: [...box.max] };
}

/** Celdas que toca el intervalo [min, max) (ignora roces de menos de EPS). */
function cellFrom(min: number): number {
  return Math.floor(min + EPS);
}
function cellTo(max: number): number {
  return Math.ceil(max - EPS) - 1;
}

/** Fuera del mapa por los costados o por debajo es sólido; por arriba, aire. */
function isSolid(world: VoxelSource, x: number, y: number, z: number): boolean {
  if (y < 0 || x < 0 || z < 0 || x >= world.sizeX || z >= world.sizeZ) return true;
  if (y >= world.sizeY) return false;
  return BLOCK_SOLID[world.get(x, y, z)] === 1;
}

function boxHitsSolid(world: VoxelSource, box: Box): boolean {
  for (let y = cellFrom(box.min[1]); y <= cellTo(box.max[1]); y++) {
    for (let z = cellFrom(box.min[2]); z <= cellTo(box.max[2]); z++) {
      for (let x = cellFrom(box.min[0]); x <= cellTo(box.max[0]); x++) {
        if (isSolid(world, x, y, z)) return true;
      }
    }
  }
  return false;
}

/** ¿Hay algo sólido en la capa de celdas `c` del eje `axis`, dentro de la sección de la caja? */
function layerHasSolid(world: VoxelSource, box: Box, axis: Axis, c: number): boolean {
  const a1 = NEXT_AXIS[axis];
  const a2 = PREV_AXIS[axis];
  const cell: [number, number, number] = [0, 0, 0];
  cell[axis] = c;
  for (let i = cellFrom(box.min[a1]); i <= cellTo(box.max[a1]); i++) {
    cell[a1] = i;
    for (let j = cellFrom(box.min[a2]); j <= cellTo(box.max[a2]); j++) {
      cell[a2] = j;
      if (isSolid(world, cell[0], cell[1], cell[2])) return true;
    }
  }
  return false;
}

/**
 * Mueve la caja `d` voxeles por un eje, barriendo todas las celdas del camino (no atraviesa
 * nada aunque `d` sea grande). Devuelve cuánto se movió de verdad.
 */
function moveAxis(world: VoxelSource, box: Box, axis: Axis, d: number): number {
  if (d === 0) return 0;
  let moved = d;
  if (d > 0) {
    const lead = box.max[axis];
    for (let c = Math.ceil(lead - EPS); c <= Math.ceil(lead + d) - 1; c++) {
      if (layerHasSolid(world, box, axis, c)) {
        moved = Math.max(0, c - lead);
        break;
      }
    }
  } else {
    const lead = box.min[axis];
    for (let c = Math.floor(lead + EPS) - 1; c >= Math.floor(lead + d); c--) {
      if (layerHasSolid(world, box, axis, c)) {
        moved = Math.min(0, c + 1 - lead);
        break;
      }
    }
  }
  box.min[axis] += moved;
  box.max[axis] += moved;
  return moved;
}

function isSupported(world: VoxelSource, box: Box): boolean {
  const below = copyBox(box);
  return moveAxis(world, below, 1, -0.02) > -0.02;
}

function touchesLadder(world: VoxelSource, box: Box): boolean {
  for (let y = cellFrom(box.min[1]); y <= cellTo(box.max[1]); y++) {
    for (let z = cellFrom(box.min[2] - LADDER_REACH); z <= cellTo(box.max[2] + LADDER_REACH); z++) {
      for (let x = cellFrom(box.min[0] - LADDER_REACH); x <= cellTo(box.max[0] + LADDER_REACH); x++) {
        if (world.get(x, y, z) === Block.LADDER) return true;
      }
    }
  }
  return false;
}

function isLiquid(world: VoxelSource, x: number, y: number, z: number): boolean {
  return BLOCK_LIQUID[world.get(x, y, z)] === 1;
}

/** Actualiza agua y escalera según dónde está el cuerpo ahora. */
function sense(body: PlayerBody, world: VoxelSource): void {
  const cx = Math.floor(body.x / V);
  const cz = Math.floor(body.z / V);
  let cy = Math.floor(body.y / V + 0.05);
  body.waterDepthM = 0;
  if (isLiquid(world, cx, cy, cz)) {
    while (isLiquid(world, cx, cy + 1, cz)) cy++;
    body.waterDepthM = (cy + 1) * V - body.y;
  }
  body.inWater = body.waterDepthM > 0;
  body.swimming = body.waterDepthM > WATER_SWIM_DEPTH_M;
  body.headUnderwater = isLiquid(world, cx, Math.floor((body.y + eyeHeightM(body)) / V), cz);
  body.onLadder = touchesLadder(world, bodyBox(body, bodyHeightM(body)));
}

function writeBack(body: PlayerBody, box: Box): void {
  body.x = (box.min[0] + HALF_WIDTH) * V;
  body.y = box.min[1] * V;
  body.z = (box.min[2] + HALF_WIDTH) * V;
}

/** Acerca la velocidad horizontal a (tx, tz) cambiando como mucho `maxDelta` m/s. */
function approach(body: PlayerBody, tx: number, tz: number, maxDelta: number): void {
  const dx = tx - body.vx;
  const dz = tz - body.vz;
  const len = Math.hypot(dx, dz);
  if (len <= maxDelta) {
    body.vx = tx;
    body.vz = tz;
  } else {
    body.vx += (dx / len) * maxDelta;
    body.vz += (dz / len) * maxDelta;
  }
}

// ── Paso de simulación ──────────────────────────────────────────────

/** Avanza el cuerpo un paso de física (PHYSICS_DT). Determinista: misma entrada, mismo resultado. */
export function stepBody(body: PlayerBody, input: MoveInput, world: VoxelSource, dt = PHYSICS_DT): StepEvents {
  const events: StepEvents = { landed: false, fallM: 0, intoWater: false, steppedUpM: 0 };
  const wasGrounded = body.onGround;
  const wasSupported = body.onGround || body.onLadder || body.swimming;
  sense(body, world);

  // Agacharse (en el agua Ctrl sumerge y en la escalera baja: ahí no se agacha).
  if (input.crouch && !body.swimming && !body.onLadder) {
    body.crouching = true;
  } else if (body.crouching && !boxHitsSolid(world, bodyBox(body, PLAYER_HEIGHT_M))) {
    body.crouching = false; // solo se para si hay lugar para la cabeza
  }

  // Velocidad horizontal deseada, relativa a donde mira.
  let forward = Math.max(-1, Math.min(1, input.forward));
  let strafe = Math.max(-1, Math.min(1, input.strafe));
  const amount = Math.hypot(forward, strafe);
  if (amount > 1) {
    forward /= amount;
    strafe /= amount;
  }
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  let speed = (body.crouching ? SPEED_CROUCH : input.walk ? SPEED_WALK : SPEED_RUN) * (input.speedMult ?? 1);
  if (body.inWater) speed *= WATER_SPEED_FACTOR;
  const targetX = (-sin * forward + cos * strafe) * speed;
  const targetZ = (-cos * forward - sin * strafe) * speed;
  if (body.onGround || body.onLadder) approach(body, targetX, targetZ, GROUND_ACCEL * dt);
  else if (body.swimming || amount > 0) approach(body, targetX, targetZ, AIR_ACCEL * dt);

  // Salto que perdona: unos instantes después de dejar un borde, o apretado justo antes de caer.
  const jumpPressed = input.jump && !body.jumpHeld;
  body.jumpHeld = input.jump;
  body.jumpBufferS = jumpPressed ? JUMP_BUFFER_S : Math.max(0, body.jumpBufferS - dt);
  body.coyoteS = body.onGround ? COYOTE_TIME_S : Math.max(0, body.coyoteS - dt);

  // Velocidad vertical (y cuánto se mueve en este paso).
  let jumped = false;
  let rise = 0;
  if (body.onLadder) {
    if (forward > 0 || input.jump) body.vy = LADDER_CLIMB_SPEED;
    else if (input.crouch || forward < 0) body.vy = -LADDER_CLIMB_SPEED;
    else body.vy = 0;
    rise = body.vy * dt;
  } else if (body.swimming) {
    const target = input.crouch
      ? -SWIM_DIVE_SPEED
      : Math.max(-SWIM_DIVE_SPEED, Math.min(SWIM_RISE_SPEED, (body.waterDepthM - WATER_FLOAT_DEPTH_M) * FLOAT_SPRING));
    body.vy += (target - body.vy) * (1 - Math.exp(-WATER_DRAG * dt));
    rise = body.vy * dt;
  } else {
    if ((body.onGround || body.coyoteS > 0) && (input.jump || body.jumpBufferS > 0) && !body.inWater) {
      body.vy = JUMP_SPEED;
      body.coyoteS = 0;
      body.jumpBufferS = 0;
      jumped = true;
    }
    // Promedio de la velocidad al empezar y al terminar el paso: la parábola sale exacta
    // (el salto llega justo a JUMP_HEIGHT_M sin importar el dt).
    const before = body.vy;
    body.vy = Math.max(body.vy - GRAVITY * dt, -MAX_FALL_SPEED);
    rise = ((before + body.vy) / 2) * dt;
  }

  // Movimiento vertical.
  const box = bodyBox(body, bodyHeightM(body));
  const dy = rise / V;
  if (moveAxis(world, box, 1, dy) !== dy) body.vy = 0;

  // Movimiento horizontal, con escalón automático si choca.
  const dx = (body.vx * dt) / V;
  const dz = (body.vz * dt) / V;
  const start = copyBox(box);
  const mx = moveAxis(world, box, 0, dx);
  const mz = moveAxis(world, box, 2, dz);
  let blockedX = mx !== dx;
  let blockedZ = mz !== dz;
  const canStep = wasGrounded || body.onLadder || body.swimming;
  if ((blockedX || blockedZ) && canStep) {
    const stepVox = (body.swimming ? WATER_EXIT_STEP_M : STEP_HEIGHT_M) / V;
    const raised = copyBox(start);
    const up = moveAxis(world, raised, 1, stepVox);
    const sx = moveAxis(world, raised, 0, dx);
    const sz = moveAxis(world, raised, 2, dz);
    moveAxis(world, raised, 1, -up);
    const lift = raised.min[1] - start.min[1];
    if (lift > EPS && Math.hypot(sx, sz) > Math.hypot(mx, mz) + 1e-4) {
      box.min = raised.min;
      box.max = raised.max;
      blockedX = sx !== dx;
      blockedZ = sz !== dz;
      events.steppedUpM = lift * V;
      if (body.vy < 0) body.vy = 0;
    }
  }
  if (blockedX) body.vx = 0;
  if (blockedZ) body.vz = 0;

  // Pegarse al piso al bajar escalones (si venía caminando y no saltó).
  if (wasGrounded && !jumped && body.vy <= 0 && !body.swimming && !body.onLadder) {
    const probe = copyBox(box);
    const down = moveAxis(world, probe, 1, -STEP_HEIGHT_M / V);
    if (down < -EPS && isSupported(world, probe)) {
      box.min = probe.min;
      box.max = probe.max;
    }
  }

  writeBack(body, box);
  body.onGround = isSupported(world, box);
  if (body.onGround && body.vy < 0) body.vy = 0;
  sense(body, world);

  // Caídas: desde el último punto alto sin apoyo hasta volver a apoyarse.
  const supported = body.onGround || body.onLadder || body.swimming;
  if (supported && !wasSupported) {
    events.landed = true;
    events.fallM = Math.max(0, body.fallStartY - body.y);
    events.intoWater = body.inWater;
  }
  body.fallStartY = supported ? body.y : Math.max(body.fallStartY, body.y);
  return events;
}

/**
 * Pone un cuerpo nuevo en (x, y, z): si ahí hay algo sólido lo sube hasta que quepa, y lo deja
 * apoyado en lo primero que haya debajo (para aparecer y para teletransportarse).
 */
export function spawnBody(world: VoxelSource, x: number, y: number, z: number): PlayerBody {
  const body = createBody(x, y, z);
  const box = bodyBox(body, PLAYER_HEIGHT_M);
  while (boxHitsSolid(world, box) && box.min[1] < world.sizeY) {
    box.min[1] += 1;
    box.max[1] += 1;
  }
  moveAxis(world, box, 1, -box.min[1]);
  writeBack(body, box);
  sense(body, world);
  // En el agua honda aparece flotando, no en el fondo.
  if (body.swimming) {
    body.y += body.waterDepthM - WATER_FLOAT_DEPTH_M;
    sense(body, world);
  }
  body.onGround = isSupported(world, bodyBox(body, PLAYER_HEIGHT_M));
  body.fallStartY = body.y;
  return body;
}
