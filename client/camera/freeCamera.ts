import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { InputSource } from '../input/actions';

// Cámara libre para recorrer el mapa (herramienta de desarrollo, no es el movimiento del
// jugador: ese llega en la fase 2 con la física compartida).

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
    this.camera.position.copy(pos);
    const dir = target.clone().sub(pos).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(MathUtils.clamp(dir.y, -1, 1));
    this.apply();
  }

  update(dt: number, input: InputSource): void {
    const look = input.consumeLook();
    this.yaw -= look.yaw;
    this.pitch = MathUtils.clamp(this.pitch + look.pitch, -PITCH_LIMIT, PITCH_LIMIT);
    this.apply();

    this.camera.getWorldDirection(this.forward);
    this.right.crossVectors(this.forward, this.camera.up).normalize();
    this.move.set(0, 0, 0);
    if (input.isDown('moveForward')) this.move.add(this.forward);
    if (input.isDown('moveBack')) this.move.sub(this.forward);
    if (input.isDown('moveRight')) this.move.add(this.right);
    if (input.isDown('moveLeft')) this.move.sub(this.right);
    if (input.isDown('moveUp')) this.move.y += 1;
    if (input.isDown('moveDown')) this.move.y -= 1;
    if (this.move.lengthSq() === 0) return;
    const speed = SPEED_MPS * (input.isDown('sprint') ? SPRINT_FACTOR : 1);
    this.camera.position.addScaledVector(this.move.normalize(), speed * dt);
  }

  private apply(): void {
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
