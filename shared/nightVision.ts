import {
  NV_BATTERY_S,
  NV_GLARE_BUILDUP_S,
  NV_GLARE_MAX_S,
  NV_GLARE_MIN_S,
  NV_GLARE_THRESHOLD,
  NV_MIN_BATTERY_S,
  NV_RECHARGE_S,
  NV_TOGGLE_S,
} from './constants';

// Gafas de visión nocturna (docs/arte.md → "Zonas oscuras y visión nocturna"): todos las
// tienen, se prenden y apagan con V, gastan batería mientras están puestas y se recargan solas
// apagadas. Con las gafas puestas, mirar algo iluminado encandila (pantalla blanca 0.5–1 s).
// El efecto visual es del cliente; el estado prendido/apagado viajará al servidor (fase 4)
// para que los demás vean el visor verde.

export interface NightVisionState {
  /** Pedido: prendidas o apagadas. */
  on: boolean;
  /** Batería que queda (s de uso). */
  batteryS: number;
  /** Cuánto se ve el efecto (0–1): sube y baja en NV_TOGGLE_S. */
  level: number;
}

export interface NightVisionEvents {
  turnedOn: boolean;
  turnedOff: boolean;
  /** Se apagaron solas por falta de batería. */
  depleted: boolean;
  /** Se pidió prenderlas pero no hay batería suficiente. */
  denied: boolean;
}

export function createNightVision(): NightVisionState {
  return { on: false, batteryS: NV_BATTERY_S, level: 0 };
}

/** Avanza `dt` segundos; `toggle` = se apretó V en este paso. */
export function stepNightVision(nv: NightVisionState, toggle: boolean, dt: number): NightVisionEvents {
  const events: NightVisionEvents = { turnedOn: false, turnedOff: false, depleted: false, denied: false };
  if (toggle) {
    if (nv.on) {
      nv.on = false;
      events.turnedOff = true;
    } else if (nv.batteryS >= NV_MIN_BATTERY_S) {
      nv.on = true;
      events.turnedOn = true;
    } else {
      events.denied = true;
    }
  }
  if (nv.on) {
    nv.batteryS = Math.max(0, nv.batteryS - dt);
    if (nv.batteryS === 0) {
      nv.on = false;
      events.turnedOff = true;
      events.depleted = true;
    }
  } else {
    nv.batteryS = Math.min(NV_BATTERY_S, nv.batteryS + (NV_BATTERY_S / NV_RECHARGE_S) * dt);
  }
  nv.level = Math.min(1, Math.max(0, nv.level + ((nv.on ? 1 : -1) * dt) / NV_TOGGLE_S));
  return events;
}

// ── Encandilamiento ─────────────────────────────────────────────────

export interface GlareState {
  /** Exposición acumulada a la luz (0–1): al llegar a 1, encandila. */
  exposure: number;
  /** Tiempo que le queda a la pantalla blanca (s) y cuánto duraba en total. */
  timerS: number;
  durationS: number;
}

export function createGlare(): GlareState {
  return { exposure: 0, timerS: 0, durationS: 0 };
}

/**
 * Avanza `dt` segundos. `brightness` (0–1) = qué tan iluminado está lo que se mira;
 * `nvLevel` = cuánto están puestas las gafas. Devuelve true si encandiló en este paso.
 */
export function stepGlare(glare: GlareState, brightness: number, nvLevel: number, dt: number): boolean {
  glare.timerS = Math.max(0, glare.timerS - dt);
  // Lo que pasa del umbral, de 0 a 1, escalado por lo puestas que están las gafas.
  const excess = (Math.max(0, brightness - NV_GLARE_THRESHOLD) / (1 - NV_GLARE_THRESHOLD)) * nvLevel;
  if (glare.timerS > 0 || excess <= 0) {
    // Mientras dura la pantalla blanca, o mirando algo oscuro, la exposición baja.
    glare.exposure = Math.max(0, glare.exposure - dt / NV_GLARE_BUILDUP_S);
    return false;
  }
  glare.exposure += (excess * dt) / NV_GLARE_BUILDUP_S;
  if (glare.exposure < 1) return false;
  glare.exposure = 0;
  glare.durationS = NV_GLARE_MIN_S + (NV_GLARE_MAX_S - NV_GLARE_MIN_S) * Math.min(1, excess);
  glare.timerS = glare.durationS;
  return true;
}

/** Cuánto blanco hay en pantalla (0–1): entra de golpe y se desvanece. */
export function glareAmount(glare: GlareState): number {
  return glare.durationS > 0 ? Math.min(1, glare.timerS / glare.durationS) : 0;
}
