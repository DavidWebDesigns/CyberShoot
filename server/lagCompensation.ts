// Historial de posiciones para la compensación de lag (docs/red-y-salas.md → Disparos): el
// servidor guarda dónde estaba cada jugador en cada tick (LAG_COMP_HISTORY_S) y, al llegar un
// disparo, pone a los demás donde los veía el tirador. El cliente dibuja a los demás
// interpolando entre snapshots (client/net/interpolation.ts): aquí se interpola igual, así la
// hitbox rebobinada queda donde estaba el personaje en la pantalla del que disparó.

/** Lo que hace falta de un jugador para armar sus hitboxes. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  crouching: boolean;
  alive: boolean;
}

interface Frame {
  tick: number;
  poses: Map<number, Pose>;
}

export class PoseHistory {
  private readonly frames: Frame[] = [];

  constructor(private readonly maxFrames: number) {}

  /** Guarda dónde quedó cada jugador al terminar el tick `tick`. */
  record(tick: number, poses: Map<number, Pose>): void {
    const last = this.frames.at(-1);
    if (last && tick <= last.tick) return;
    this.frames.push({ tick, poses });
    if (this.frames.length > this.maxFrames) this.frames.shift();
  }

  /** Último tick guardado (-Infinity si no hay ninguno). */
  get latestTick(): number {
    return this.frames.at(-1)?.tick ?? -Infinity;
  }

  /** Primer tick guardado (Infinity si no hay ninguno). */
  get oldestTick(): number {
    return this.frames[0]?.tick ?? Infinity;
  }

  /**
   * Pose de `id` en `tick` (con decimales), interpolada entre los dos ticks que lo rodean como
   * la dibuja el cliente: posición y giro en línea, estados (agachado, vivo) del más cercano.
   * Fuera del historial se usa el extremo; null si el jugador no aparece.
   */
  sample(id: number, tick: number): Pose | null {
    const frames = this.frames;
    if (frames.length === 0) return null;
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > tick) i--;
    const a = frames[i]!;
    const b = frames[i + 1];
    const pa = a.poses.get(id);
    const pb = b?.poses.get(id);
    if (!b || tick <= a.tick) return pa ? { ...pa } : pb ? { ...pb } : null;
    if (!pa || !pb) return pa ? { ...pa } : pb ? { ...pb } : null;
    const t = (tick - a.tick) / (b.tick - a.tick);
    const near = t < 0.5 ? pa : pb;
    return {
      x: pa.x + (pb.x - pa.x) * t,
      y: pa.y + (pb.y - pa.y) * t,
      z: pa.z + (pb.z - pa.z) * t,
      yaw: pa.yaw + shortestAngle(pa.yaw, pb.yaw) * t,
      crouching: near.crouching,
      alive: near.alive,
    };
  }
}

/** Diferencia de ángulo de `from` a `to` por el camino más corto (rad). */
function shortestAngle(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}
