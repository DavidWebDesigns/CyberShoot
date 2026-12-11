import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { GRAVITY, PHYSICS_DT, SPEED_RUN } from '@cybershoot/shared/constants';
import { eyeHeightM, spawnBody, type MoveInput, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import { applyCommand, CommandButton, PITCH_LIMIT_RAD, quantizeCommand, type InputCommand } from '@cybershoot/shared/playerCommand';
import type { InputSource } from '../input/actions';
import { reconcile } from '../net/prediction';
import { CAMERA_FEEL, NET_SMOOTHING } from '../render/style';

// Jugador local en primera persona: lee las acciones de client/input/, arma un comando por paso
// de física (PHYSICS_DT, igual que el servidor), lo aplica enseguida (predicción) y lo deja listo
// para enviar. Cuando llega el estado del servidor, se reconcilia (client/net/prediction.ts).
// Pone la cámara en sus ojos, interpolando entre pasos para que se vea fluido a cualquier FPS.

const PITCH_LIMIT = PITCH_LIMIT_RAD;
/** Tras una pausa larga (pestaña oculta) no se intenta recuperar todo el tiempo perdido. */
const MAX_STEPS_PER_FRAME = 8;
/** Sin respuesta del servidor (conexión cortada), no se guardan más de 4 s de comandos para repetir. */
const MAX_PENDING = 240;

export class LocalPlayer {
  body: PlayerBody;
  yaw = 0;
  pitch = 0;
  /** Número del último comando creado. */
  private seq = 0;
  /** Comandos aplicados que el servidor todavía no confirmó, y los que faltan enviar. */
  private pending: InputCommand[] = [];
  private outbox: InputCommand[] = [];
  /** Teletransporte de prueba: va en el próximo comando, así el servidor hace lo mismo. */
  private teleportTo: [number, number, number] | null = null;
  /** Diferencia visual que queda de una corrección del servidor; se apaga de a poco. */
  private readonly correction = new Vector3();
  private accumulator = 0;
  private readonly previous = new Vector3();
  private readonly current = new Vector3();
  private eyeHeight: number;
  /** Desfase de la cámara tras subir un escalón: baja a 0 suave (la cámara no salta 0.5 m). */
  private stepOffset = 0;
  /** Hundimiento de la cámara al aterrizar (resorte) y su velocidad. */
  private landingDip = 0;
  private landingDipSpeed = 0;
  /** Balanceo al correr: fase y cuánto se nota ahora (0–1). */
  private bobPhase = 0;
  private bobAmount = 0;
  /** Un toque de salto más corto que un cuadro se guarda hasta el próximo paso de física. */
  private jumpTapped = false;
  private walkHeld = false;

  constructor(private readonly world: VoxelSource, position: Vector3) {
    this.body = spawnBody(world, position.x, position.y, position.z);
    this.eyeHeight = eyeHeightM(this.body);
    this.syncPositions();
  }

  /**
   * Lleva al jugador a `position` en el próximo paso de física (lo deja apoyado en lo primero
   * que haya debajo). Viaja en el comando, así el servidor lo lleva al mismo lugar.
   */
  teleport(position: Vector3, yaw = this.yaw, pitch = this.pitch): void {
    this.teleportTo = [position.x, position.y, position.z];
    this.yaw = yaw;
    this.pitch = MathUtils.clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
  }

  /** Pone el cuerpo tal cual (al entrar a una sala: el primer estado que manda el servidor). */
  setBody(body: PlayerBody, yaw = this.yaw, pitch = 0): void {
    this.body = { ...body };
    this.yaw = yaw;
    this.pitch = pitch;
    this.resetView();
  }

  /**
   * Reapareció (lo decide el servidor): el cuerpo nuevo tal cual. Los comandos sin confirmar
   * eran de antes de morir y el servidor ya no los aplica.
   */
  respawn(body: PlayerBody, yaw: number): void {
    this.pending = [];
    this.outbox = [];
    this.teleportTo = null;
    this.jumpTapped = false;
    this.setBody(body, yaw, 0);
  }

  /** Cada conexión a una sala numera sus comandos desde 1. */
  resetNetwork(): void {
    this.seq = 0;
    this.pending = [];
    this.outbox = [];
    this.teleportTo = null;
  }

  /** Comandos nuevos para enviar al servidor (los entrega una sola vez). */
  takeCommands(): InputCommand[] {
    const commands = this.outbox;
    this.outbox = [];
    return commands;
  }

  /** Número del último comando creado: los disparos y recargas de este cuadro van con él. */
  get lastSeq(): number {
    return this.seq;
  }

  /** El último comando iba caminando con Shift (pasos silenciosos). */
  get walking(): boolean {
    return this.walkHeld;
  }

  /** Comandos esperando la confirmación del servidor (para el HUD de prueba). */
  get unconfirmed(): number {
    return this.pending.length;
  }

  /**
   * Llegó el cuerpo calculado por el servidor hasta el comando `ack`: se parte de él y se
   * vuelven a aplicar los comandos sin confirmar. Si el resultado difiere de lo predicho, la
   * cámara absorbe la diferencia de a poco (o salta, si es un teletransporte).
   */
  reconcile(serverBody: PlayerBody, ack: number): number {
    const result = reconcile(serverBody, ack, this.pending, this.world);
    this.pending = result.pending;
    this.body = result.body;
    const before = this.current.clone();
    this.current.set(this.body.x, this.body.y, this.body.z);
    const delta = this.current.clone().sub(before);
    const error = delta.length();
    if (error > NET_SMOOTHING.snapM) {
      this.correction.set(0, 0, 0);
      this.previous.copy(this.current);
    } else if (error > 0) {
      this.previous.add(delta);
      this.correction.sub(delta);
    }
    return error;
  }

  /** Cámara sin efectos pendientes (al aparecer o teletransportarse). */
  private resetView(resetClock = true): void {
    this.eyeHeight = eyeHeightM(this.body);
    this.stepOffset = 0;
    this.landingDip = 0;
    this.landingDipSpeed = 0;
    this.bobAmount = 0;
    if (resetClock) this.accumulator = 0;
    this.correction.set(0, 0, 0);
    this.syncPositions();
  }

  /** Mira hacia un punto (desde los ojos, o desde `from` si se va a teletransportar ahí). */
  lookAt(target: Vector3, from?: Vector3): void {
    const eye = from ?? this.eyePosition(new Vector3());
    const dir = target.clone().sub(eye).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(dir.y, -1, 1)), -PITCH_LIMIT, PITCH_LIMIT);
  }

  /**
   * Avanza un cuadro. `speedMult` viene del arma en la mano; `lookScale` achica el giro al
   * apuntar con zoom; `override` reemplaza la entrada (pruebas en desarrollo, y la congelación de
   * las rondas: sin caminar ni saltar).
   */
  update(frameDt: number, input: InputSource, options: { speedMult?: number; lookScale?: number; override?: Partial<MoveInput> } = {}): void {
    const { speedMult = 1, lookScale = 1, override } = options;
    const look = input.consumeLook();
    this.yaw -= look.yaw * lookScale;
    this.pitch = MathUtils.clamp(this.pitch + look.pitch * lookScale, -PITCH_LIMIT, PITCH_LIMIT);

    if (input.wasPressed('jump') && override?.jump !== false) this.jumpTapped = true;
    const axes = input.moveAxes();
    const move: MoveInput = {
      forward: axes.forward,
      strafe: axes.strafe,
      yaw: this.yaw,
      jump: input.isDown('jump'),
      crouch: input.isDown('crouch'),
      walk: input.isDown('walk'),
      speedMult,
      ...override,
    };
    this.walkHeld = move.walk;

    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= PHYSICS_DT && steps < MAX_STEPS_PER_FRAME) {
      const raw: InputCommand = {
        seq: ++this.seq,
        forward: move.forward,
        strafe: move.strafe,
        yaw: this.yaw,
        pitch: this.pitch,
        buttons:
          (move.jump || this.jumpTapped ? CommandButton.jump : 0) |
          (move.crouch ? CommandButton.crouch : 0) |
          (move.walk ? CommandButton.walk : 0),
        speedMult: move.speedMult ?? 1,
      };
      if (this.teleportTo) raw.teleport = this.teleportTo;
      // Se simula con el comando ya redondeado: exactamente lo que recibe el servidor.
      const command = quantizeCommand(raw);
      this.jumpTapped = false;
      const result = applyCommand(this.body, command, this.world);
      this.body = result.body;
      this.pending.push(command);
      if (this.pending.length > MAX_PENDING) this.pending.shift();
      this.outbox.push(command);
      if (command.teleport) {
        this.teleportTo = null;
        this.resetView(false);
      }
      this.previous.copy(this.current);
      const events = result.events;
      if (events.steppedUpM > 0) this.stepOffset -= events.steppedUpM;
      if (events.landed && events.fallM > 0.2) {
        const impact = Math.sqrt(2 * GRAVITY * events.fallM) * (events.intoWater ? 0.5 : 1);
        this.landingDipSpeed -= Math.min(impact * CAMERA_FEEL.landingKick, CAMERA_FEEL.landingMaxSpeed);
      }
      this.current.set(this.body.x, this.body.y, this.body.z);
      this.accumulator -= PHYSICS_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;

    // Lo que quedó de una corrección del servidor se apaga de a poco.
    this.correction.multiplyScalar(Math.exp(-NET_SMOOTHING.correctionDecay * frameDt));
    const smooth = 1 - Math.exp(-CAMERA_FEEL.eyeSmoothing * frameDt);
    this.eyeHeight += (eyeHeightM(this.body) - this.eyeHeight) * smooth;
    this.stepOffset -= this.stepOffset * smooth;

    // Golpe al aterrizar: resorte con amortiguación crítica (baja y vuelve sin rebotar).
    // Se integra en pasitos de ≤ 1/120 s para que sea estable aunque el cuadro sea largo.
    const k = CAMERA_FEEL.landingSpring;
    const substeps = Math.max(1, Math.ceil(frameDt * 120));
    const h = frameDt / substeps;
    for (let i = 0; i < substeps; i++) {
      this.landingDipSpeed += (-k * this.landingDip - 2 * Math.sqrt(k) * this.landingDipSpeed) * h;
      this.landingDip += this.landingDipSpeed * h;
    }

    // Balanceo suave al correr por el piso (proporcional a la velocidad).
    const b = this.body;
    const speed = this.horizontalSpeed;
    const bobTarget = b.onGround && !b.swimming && !b.onLadder ? Math.min(speed / SPEED_RUN, 1) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * (1 - Math.exp(-CAMERA_FEEL.bobFade * frameDt));
    this.bobPhase += ((speed * frameDt) / CAMERA_FEEL.bobStrideM) * Math.PI * 2;
  }

  /** Posición de los ojos para dibujar este cuadro (interpolada entre pasos de física). */
  eyePosition(out: Vector3): Vector3 {
    out.lerpVectors(this.previous, this.current, this.accumulator / PHYSICS_DT).add(this.correction);
    const bob = Math.sin(this.bobPhase * 2) * CAMERA_FEEL.bobAmplitudeM * this.bobAmount;
    out.y += this.eyeHeight + this.stepOffset + this.landingDip + bob;
    return out;
  }

  /** Pone la cámara en los ojos. `kick` = desvío extra de la mira por el retroceso (rad). */
  applyToCamera(camera: PerspectiveCamera, kick: { pitch: number; yaw: number } = { pitch: 0, yaw: 0 }): void {
    this.eyePosition(camera.position);
    camera.rotation.set(MathUtils.clamp(this.pitch + kick.pitch, -PITCH_LIMIT, PITCH_LIMIT), this.yaw + kick.yaw, 0, 'YXZ');
  }

  /** Balanceo al caminar, para que el arma en la mano se mueva con el paso. */
  get bob(): { phase: number; amount: number } {
    return { phase: this.bobPhase, amount: this.bobAmount };
  }

  /** Hundimiento actual por el aterrizaje (m, negativo = abajo). */
  get dip(): number {
    return this.landingDip;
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
