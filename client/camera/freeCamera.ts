import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { InputSource } from '../input/actions';

// Cámara libre para recorrer el mapa sin chocar (herramienta de desarrollo: tecla F).
// Usa las mismas acciones que el jugador: Espacio sube, Ctrl/C baja y Shift acelera.

const SPEED_MPS = 14;
const SPRINT_FACTOR = 4;
const PITCH_LIMIT = MathUtils.degToRad(89);

export class FreeCamera {
  private yaw = 0;
  private pitch = 0;
  private readonly move = new Vector3();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();

  constructor(private readonly camera: PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  /** Pone la cámara en `pos` mirando a `target` (en metros). */
  setPose(pos: Vector3, target: Vector3): void {
    const dir = target.clone().sub(pos).normalize();
    this.setView(pos, Math.atan2(-dir.x, -dir.z), Math.asin(MathUtils.clamp(dir.y, -1, 1)));
  }

  /** Pone la cámara en `pos` con un giro dado (para pasar del jugador a la cámara libre). */
  setView(pos: Vector3, yaw: number, pitch: number): void {
    this.camera.position.copy(pos);
    this.yaw = yaw;
    this.pitch = pitch;
    this.apply();
  }

  get view(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }

  update(dt: number, input: InputSource): void {
    const look = input.consumeLook();
    this.yaw -= look.yaw;
    this.pitch = MathUtils.clamp(this.pitch + look.pitch, -PITCH_LIMIT, PITCH_LIMIT);
    this.apply();

    this.camera.getWorldDirection(this.forward);
    this.right.crossVectors(this.forward, this.camera.up).normalize();
    const axes = input.moveAxes();
    this.move.set(0, 0, 0).addScaledVector(this.forward, axes.forward).addScaledVector(this.right, axes.strafe);
    if (input.isDown('jump')) this.move.y += 1;
    if (input.isDown('crouch')) this.move.y -= 1;
    if (this.move.lengthSq() === 0) return;
    const speed = SPEED_MPS * (input.isDown('walk') ? SPRINT_FACTOR : 1);
    this.camera.position.addScaledVector(this.move.normalize(), speed * dt);
  }

  private apply(): void {
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
