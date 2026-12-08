import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { PHYSICS_DT } from '@cybershoot/shared/constants';
import { eyeHeightM, spawnBody, stepBody, type MoveInput, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import type { InputSource } from '../input/actions';

// Jugador local en primera persona: lee las acciones de client/input/, corre la física
// compartida a paso fijo (PHYSICS_DT, igual que el servidor) y pone la cámara en sus ojos,
// interpolando entre pasos para que se vea fluido a cualquier tasa de cuadros.

const PITCH_LIMIT = MathUtils.degToRad(89);
/** Tras una pausa larga (pestaña oculta) no se intenta recuperar todo el tiempo perdido. */
const MAX_STEPS_PER_FRAME = 8;
/** Qué tan rápido la cámara alcanza la altura de los ojos al agacharse o subir un escalón (1/s). */
const EYE_SMOOTHING = 14;

export class LocalPlayer {
  body: PlayerBody;
  yaw = 0;
  pitch = 0;
  private accumulator = 0;
  private readonly previous = new Vector3();
  private readonly current = new Vector3();
  private eyeHeight: number;
  /** Desfase de la cámara tras subir un escalón: baja a 0 suave (la cámara no salta 0.5 m). */
  private stepOffset = 0;

  constructor(private readonly world: VoxelSource, position: Vector3) {
    this.body = spawnBody(world, position.x, position.y, position.z);
    this.eyeHeight = eyeHeightM(this.body);
    this.syncPositions();
  }

  /** Lleva al jugador a `position` (lo deja apoyado en lo primero que haya debajo). */
  teleport(position: Vector3, yaw = this.yaw, pitch = this.pitch): void {
    this.body = spawnBody(this.world, position.x, position.y, position.z);
    this.yaw = yaw;
    this.pitch = MathUtils.clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
    this.eyeHeight = eyeHeightM(this.body);
    this.stepOffset = 0;
    this.accumulator = 0;
    this.syncPositions();
  }

  /** Mira hacia un punto. */
  lookAt(target: Vector3): void {
    const eye = this.eyePosition(new Vector3());
    const dir = target.clone().sub(eye).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(dir.y, -1, 1)), -PITCH_LIMIT, PITCH_LIMIT);
  }

  /**
   * Avanza un cuadro. `override` reemplaza la entrada (solo para pruebas en desarrollo).
   * Sin el mouse capturado el jugador no se mueve (la gravedad sigue).
   */
  update(frameDt: number, input: InputSource, override?: Partial<MoveInput>): void {
    const look = input.consumeLook();
    this.yaw -= look.yaw;
    this.pitch = MathUtils.clamp(this.pitch + look.pitch, -PITCH_LIMIT, PITCH_LIMIT);

    const active = input.active;
    const axes = input.moveAxes();
    const move: MoveInput = {
      forward: active ? axes.forward : 0,
      strafe: active ? axes.strafe : 0,
      yaw: this.yaw,
      jump: active && input.isDown('jump'),
      crouch: active && input.isDown('crouch'),
      walk: active && input.isDown('walk'),
      ...override,
    };

    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= PHYSICS_DT && steps < MAX_STEPS_PER_FRAME) {
      this.previous.copy(this.current);
      const events = stepBody(this.body, move, this.world);
      if (events.steppedUpM > 0) this.stepOffset -= events.steppedUpM;
      this.current.set(this.body.x, this.body.y, this.body.z);
      this.accumulator -= PHYSICS_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;

    const smooth = 1 - Math.exp(-EYE_SMOOTHING * frameDt);
    this.eyeHeight += (eyeHeightM(this.body) - this.eyeHeight) * smooth;
    this.stepOffset -= this.stepOffset * smooth;
  }

  /** Posición de los ojos para dibujar este cuadro (interpolada entre pasos de física). */
  eyePosition(out: Vector3): Vector3 {
    out.lerpVectors(this.previous, this.current, this.accumulator / PHYSICS_DT);
    out.y += this.eyeHeight + this.stepOffset;
    return out;
  }

  applyToCamera(camera: PerspectiveCamera): void {
    this.eyePosition(camera.position);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  /** Velocidad horizontal en m/s (para el HUD de prueba). */
  get horizontalSpeed(): number {
    return Math.hypot(this.body.vx, this.body.vz);
  }

  private syncPositions(): void {
    this.current.set(this.body.x, this.body.y, this.body.z);
    this.previous.copy(this.current);
  }
}
