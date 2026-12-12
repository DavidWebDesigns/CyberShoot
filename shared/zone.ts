import {
  ZONE_DPS_BY_PHASE,
  ZONE_FINAL_DPS_PER_S,
  ZONE_INITIAL_WAIT_S,
  ZONE_MIN_AREA_M2,
  ZONE_PHASE_INTERVAL_S,
  ZONE_SHRINK_DURATION_S,
  ZONE_SHRINK_STEP_M,
  ZONE_START_RADIUS_M,
} from './constants';

// La zona que se cierra de Último en pie (docs/modos.md → Último en pie). Todo puro: el servidor
// arma el plan al empezar la partida (los círculos de cada etapa) y con él sabe en cada momento
// dónde está el borde y cuánto daño hace afuera; el cliente recibe el círculo de la etapa y el
// siguiente, y mueve el borde con las mismas funciones. Distancias en metros, tiempos en segundos
// desde que empezó la partida, posiciones en el plano (x, z): la zona es un cilindro.
//
// Calendario: el primer círculo (ZONE_START_RADIUS_M, centrado en el mapa) queda quieto
// ZONE_INITIAL_WAIT_S (saqueo). Después, cada ZONE_PHASE_INTERVAL_S el borde avanza
// ZONE_SHRINK_STEP_M hacia el círculo siguiente durante ZONE_SHRINK_DURATION_S y queda quieto el
// resto, hasta el círculo mínimo (ZONE_MIN_AREA_M2), donde el daño sigue subiendo.

/** Un círculo de la zona (m). */
export interface ZoneCircle {
  x: number;
  z: number;
  r: number;
}

/**
 * Momento de la zona: `wait` = quieta al empezar (saqueo); `shrink` = el borde avanza;
 * `hold` = quieta entre dos cierres (con el siguiente círculo a la vista); `final` = en el mínimo.
 */
export type ZonePhase = 'wait' | 'shrink' | 'hold' | 'final';
export const ZONE_PHASES: readonly ZonePhase[] = ['wait', 'shrink', 'hold', 'final'];

/** Los tiempos de la zona (s). Las pruebas usan unos más cortos; el juego, los de constants.ts. */
export interface ZoneSchedule {
  initialWaitS: number;
  intervalS: number;
  shrinkS: number;
}

export const ZONE_SCHEDULE: Readonly<ZoneSchedule> = {
  initialWaitS: ZONE_INITIAL_WAIT_S,
  intervalS: ZONE_PHASE_INTERVAL_S,
  shrinkS: ZONE_SHRINK_DURATION_S,
};

/** Radio del círculo mínimo (m): ZONE_MIN_AREA_M2 = π r² (≈ 5.64 m). */
export const ZONE_MIN_RADIUS_M = Math.sqrt(ZONE_MIN_AREA_M2 / Math.PI);

/** Radios de cada etapa: el primero, uno ZONE_SHRINK_STEP_M menor cada vez y al final el mínimo. */
export function zoneRadii(): number[] {
  const radii: number[] = [];
  for (let r = ZONE_START_RADIUS_M; r > ZONE_MIN_RADIUS_M + 1e-9; r -= ZONE_SHRINK_STEP_M) radii.push(r);
  radii.push(ZONE_MIN_RADIUS_M);
  return radii;
}

/** Cuántas veces se cierra (etapas después de la primera). */
export function zoneStages(): number {
  return zoneRadii().length - 1;
}

/** Dónde está la zona en el calendario a los `t` s. */
export interface ZoneTiming {
  phase: ZonePhase;
  /**
   * Etapa: cuántos cierres empezaron (0 = el primer círculo). Quieta (`wait`, `hold`, `final`), el
   * círculo es el de la etapa; cerrándose, va del círculo `stage - 1` al `stage`.
   */
  stage: number;
  /** Segundos que le quedan a esta fase (en `final`, 0: no termina). */
  leftS: number;
  /** Cerrándose: cuánto avanzó el borde (0–1). Si no, 0. */
  progress: number;
  /** En `final`: segundos que lleva en el círculo mínimo. Si no, 0. */
  finalS: number;
}

/** Cuándo empieza el cierre `k` (1 = el primero), en s desde el comienzo. */
export function shrinkStartS(k: number, schedule: ZoneSchedule = ZONE_SCHEDULE): number {
  return schedule.initialWaitS + (k - 1) * schedule.intervalS;
}

export function zoneTiming(t: number, schedule: ZoneSchedule = ZONE_SCHEDULE, stages = zoneStages()): ZoneTiming {
  const time = Math.max(0, t);
  if (time < schedule.initialWaitS) return { phase: 'wait', stage: 0, leftS: schedule.initialWaitS - time, progress: 0, finalS: 0 };
  const k = Math.min(stages, Math.floor((time - schedule.initialWaitS) / schedule.intervalS) + 1);
  const start = shrinkStartS(k, schedule);
  const end = start + schedule.shrinkS;
  if (time < end) return { phase: 'shrink', stage: k, leftS: end - time, progress: (time - start) / schedule.shrinkS, finalS: 0 };
  if (k >= stages) return { phase: 'final', stage: k, leftS: 0, progress: 0, finalS: time - end };
  return { phase: 'hold', stage: k, leftS: shrinkStartS(k + 1, schedule) - time, progress: 0, finalS: 0 };
}

/** Daño por segundo fuera de la zona a los `t` s: el de la etapa y, en el mínimo, cada vez más. */
export function zoneDps(t: number, schedule: ZoneSchedule = ZONE_SCHEDULE): number {
  const timing = zoneTiming(t, schedule);
  const base = ZONE_DPS_BY_PHASE[Math.min(timing.stage, ZONE_DPS_BY_PHASE.length - 1)]!;
  return base + ZONE_FINAL_DPS_PER_S * timing.finalS;
}

/**
 * Los círculos de una partida: el primero es `start` y el último, del radio mínimo, está centrado
 * en `final`. Cada uno queda entero dentro del anterior y su centro se corre hacia `final` (en
 * proporción a lo que se achica, así llega justo); a los intermedios se les suma un desvío al azar
 * que nunca los saca del anterior ni deja el final fuera de alcance. `final` tiene que estar a
 * menos de `start.r - ZONE_MIN_RADIUS_M` del centro de `start` (si no, se acerca hasta ahí).
 */
export function planZone(start: ZoneCircle, final: { x: number; z: number }, random: () => number, jitter = 0.5): ZoneCircle[] {
  const radii = zoneRadii();
  radii[0] = start.r;
  const last = radii.length - 1;
  const rMin = radii[last]!;
  // El centro final, dentro de lo alcanzable.
  let fx = final.x;
  let fz = final.z;
  const reach = start.r - rMin;
  const far = Math.hypot(fx - start.x, fz - start.z);
  if (far > reach) {
    fx = start.x + ((fx - start.x) * reach) / far;
    fz = start.z + ((fz - start.z) * reach) / far;
  }
  const circles: ZoneCircle[] = [{ x: start.x, z: start.z, r: start.r }];
  for (let k = 1; k <= last; k++) {
    const prev = circles[k - 1]!;
    const r = radii[k]!;
    const step = prev.r - r;
    const budget = prev.r - rMin;
    const dx = fx - prev.x;
    const dz = fz - prev.z;
    const dist = Math.hypot(dx, dz);
    const share = budget > 1e-9 ? step / budget : 1;
    let x = prev.x + dx * share;
    let z = prev.z + dz * share;
    if (k < last && jitter > 0) {
      // Lo que queda de holgura: el círculo nuevo no sale del anterior y el final sigue alcanzable.
      const moved = dist * share;
      const nextBudget = r - rMin;
      const room = Math.max(0, Math.min(step - moved, nextBudget * (1 - (budget > 1e-9 ? dist / budget : 0))));
      const angle = random() * Math.PI * 2;
      const length = random() * room * jitter;
      x += Math.cos(angle) * length;
      z += Math.sin(angle) * length;
    }
    circles.push({ x, z, r });
  }
  return circles;
}

/** El círculo de la zona a los `t` s, con el borde a medio camino si se está cerrando. */
export function zoneCircleAt(circles: readonly ZoneCircle[], t: number, schedule: ZoneSchedule = ZONE_SCHEDULE): ZoneCircle {
  const timing = zoneTiming(t, schedule, circles.length - 1);
  const to = circles[timing.stage]!;
  if (timing.phase !== 'shrink') return { ...to };
  return lerpCircle(circles[timing.stage - 1]!, to, timing.progress);
}

/** El círculo hacia el que va la zona (el que se ve "siguiente"), o null en el mínimo. */
export function nextZoneCircle(circles: readonly ZoneCircle[], t: number, schedule: ZoneSchedule = ZONE_SCHEDULE): ZoneCircle | null {
  const timing = zoneTiming(t, schedule, circles.length - 1);
  if (timing.phase === 'final') return null;
  const next = circles[timing.phase === 'shrink' ? timing.stage : timing.stage + 1];
  return next ? { ...next } : null;
}

/** De `a` a `b` en línea recta (centro y radio), con `p` de 0 a 1. */
export function lerpCircle(a: ZoneCircle, b: ZoneCircle, p: number): ZoneCircle {
  const k = Math.min(1, Math.max(0, p));
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, r: a.r + (b.r - a.r) * k };
}

/** Cuánto está (x, z) fuera del círculo (m): negativo = adentro. */
export function zoneDistanceOutside(circle: ZoneCircle, x: number, z: number): number {
  return Math.hypot(x - circle.x, z - circle.z) - circle.r;
}

export function outsideZone(circle: ZoneCircle, x: number, z: number): boolean {
  return zoneDistanceOutside(circle, x, z) > 0;
}
