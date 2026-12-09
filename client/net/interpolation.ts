import { INTERP_DELAY_MS, TICK_MS } from '@cybershoot/shared/constants';
import type { RemotePlayerState } from '@cybershoot/shared/protocol';

// Interpolación de los demás jugadores (docs/red-y-salas.md): se dibujan INTERP_DELAY_MS en el
// pasado, entre los dos snapshots que rodean ese momento. Así se mueven fluido aunque los
// snapshots lleguen a 30 por segundo y a destiempo.

/** Si la llegada de un snapshot se aparta más que esto de lo esperado, el reloj se reinicia. */
const CLOCK_RESET_MS = 250;
/** Cuánto se corrige el reloj con cada snapshot (0–1): poco, para que no tiemble. */
const CLOCK_GAIN = 0.05;
/** Muestras guardadas por jugador (~1 s). */
const MAX_SAMPLES = 32;

/**
 * Reloj del servidor estimado desde las llegadas de los snapshots: dice qué tick del servidor
 * corresponde a este momento del cliente.
 */
export class ServerClock {
  /** Hora del cliente (ms) que corresponde al tick 0 del servidor. */
  private offsetMs: number | null = null;

  onSnapshot(tick: number, arrivedAtMs: number): void {
    const offset = arrivedAtMs - tick * TICK_MS;
    if (this.offsetMs === null || Math.abs(offset - this.offsetMs) > CLOCK_RESET_MS) {
      this.offsetMs = offset;
      return;
    }
    // Las llegadas tempranas dicen más (menos espera en la red): se les hace más caso.
    const gain = offset < this.offsetMs ? CLOCK_GAIN * 4 : CLOCK_GAIN;
    this.offsetMs += (offset - this.offsetMs) * gain;
  }

  reset(): void {
    this.offsetMs = null;
  }

  /** Tick (con decimales) que se dibuja ahora: el actual menos el retraso de interpolación. */
  renderTick(nowMs: number): number | null {
    if (this.offsetMs === null) return null;
    return (nowMs - this.offsetMs - INTERP_DELAY_MS) / TICK_MS;
  }
}

export interface InterpolatedState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flags: number;
}

/** Historial de un jugador remoto: sus estados por tick, para interpolar entre ellos. */
export class RemoteTrack {
  private readonly samples: { tick: number; state: RemotePlayerState }[] = [];

  push(tick: number, state: RemotePlayerState): void {
    const last = this.samples.at(-1);
    if (last && tick <= last.tick) return;
    this.samples.push({ tick, state });
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
  }

  get lastTick(): number {
    return this.samples.at(-1)?.tick ?? -Infinity;
  }

  /** Estado en `tick` (con decimales): interpolado, o el más cercano si está fuera del historial. */
  sample(tick: number): InterpolatedState | null {
    const samples = this.samples;
    if (samples.length === 0) return null;
    const first = samples[0]!;
    if (tick <= first.tick) return { ...first.state };
    for (let i = samples.length - 1; i >= 0; i--) {
      const a = samples[i]!;
      if (a.tick > tick) continue;
      const b = samples[i + 1];
      // Más allá del último snapshot no se adivina: se queda en el último.
      if (!b) return { ...a.state };
      const t = (tick - a.tick) / (b.tick - a.tick);
      return {
        x: a.state.x + (b.state.x - a.state.x) * t,
        y: a.state.y + (b.state.y - a.state.y) * t,
        z: a.state.z + (b.state.z - a.state.z) * t,
        yaw: a.state.yaw + shortestAngle(a.state.yaw, b.state.yaw) * t,
        pitch: a.state.pitch + (b.state.pitch - a.state.pitch) * t,
        flags: t < 0.5 ? a.state.flags : b.state.flags,
      };
    }
    return { ...first.state };
  }
}

/** Diferencia de ángulo de `from` a `to` por el camino más corto (rad). */
export function shortestAngle(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}
