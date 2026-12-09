// Cuándo suena un paso (docs/jugador-y-armas.md → Sonido de pasos): uno cada `strideM`
// recorridos por el piso, y uno al aterrizar de una caída. Caminar con Shift, agacharse, nadar,
// trepar una escalera o estar muerto no hace ruido. Sirve igual para el jugador propio y para
// los demás (con lo que dicen sus snapshots).

export type StepSurface = 'ground' | 'water';

export interface StepSample {
  x: number;
  y: number;
  z: number;
  onGround: boolean;
  /** Pisa agua poco profunda (los pasos chapotean). */
  inWater: boolean;
  /** No hace ruido: camina con Shift, agachado, nadando, en una escalera o muerto. */
  silent: boolean;
}

export interface StepSound {
  surface: StepSurface;
  /** Aterrizaje: suena más fuerte que un paso. */
  landing: boolean;
}

/** Un salto más largo que esto entre muestras es un teletransporte o una reaparición: no suena. */
const TELEPORT_M = 3;

export class FootstepTracker {
  private distanceM = 0;
  private last: { x: number; y: number; z: number } | null = null;
  private airborne = false;
  /** Altura donde empezó la caída actual (para no sonar al bajar un escalón). */
  private airborneFromY = 0;

  constructor(
    private readonly strideM: number,
    private readonly landingMinFallM: number,
  ) {}

  reset(): void {
    this.distanceM = 0;
    this.last = null;
    this.airborne = false;
  }

  /** Avanza con la posición de este cuadro; devuelve el sonido si en este cuadro suena un paso. */
  update(s: StepSample): StepSound | null {
    const last = this.last;
    this.last = { x: s.x, y: s.y, z: s.z };
    if (!last) {
      this.airborne = !s.onGround;
      this.airborneFromY = s.y;
      return null;
    }
    const moved = Math.hypot(s.x - last.x, s.z - last.z);
    if (moved > TELEPORT_M || Math.abs(s.y - last.y) > TELEPORT_M) {
      this.distanceM = 0;
      this.airborne = !s.onGround;
      this.airborneFromY = s.y;
      return null;
    }
    const surface: StepSurface = s.inWater ? 'water' : 'ground';
    if (!s.onGround) {
      if (!this.airborne) this.airborneFromY = last.y;
      this.airborne = true;
      this.airborneFromY = Math.max(this.airborneFromY, s.y);
      return null;
    }
    if (this.airborne) {
      this.airborne = false;
      this.distanceM = 0;
      const fallM = this.airborneFromY - s.y;
      if (!s.silent && fallM >= this.landingMinFallM) return { surface, landing: true };
      return null;
    }
    if (s.silent) {
      this.distanceM = 0;
      return null;
    }
    this.distanceM += moved;
    if (this.distanceM < this.strideM) return null;
    this.distanceM %= this.strideM;
    return { surface, landing: false };
  }
}
