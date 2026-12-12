import { describe, expect, it } from 'vitest';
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
import { Random } from './random';
import {
  lerpCircle,
  nextZoneCircle,
  outsideZone,
  planZone,
  shrinkStartS,
  zoneCircleAt,
  zoneDistanceOutside,
  zoneDps,
  zoneRadii,
  zoneStages,
  zoneTiming,
  ZONE_MIN_RADIUS_M,
  type ZoneCircle,
} from './zone';

// La zona que se cierra de Último en pie (docs/modos.md): radio de cada etapa, calendario,
// movimiento del borde, daño fuera según la etapa y los círculos de una partida (anidados, hacia
// el centro final).

const START: ZoneCircle = { x: 500, z: 500, r: ZONE_START_RADIUS_M };

describe('radios de la zona', () => {
  it(`empieza en ${ZONE_START_RADIUS_M} m, baja ${ZONE_SHRINK_STEP_M} m por etapa y termina en ${ZONE_MIN_AREA_M2} m²`, () => {
    const radii = zoneRadii();
    expect(radii[0]).toBe(ZONE_START_RADIUS_M);
    for (let k = 1; k < radii.length - 1; k++) expect(radii[k - 1]! - radii[k]!).toBe(ZONE_SHRINK_STEP_M);
    expect(Math.PI * radii.at(-1)! ** 2).toBeCloseTo(ZONE_MIN_AREA_M2, 6);
    // 500 → 400 → 300 → 200 → 100 → mínimo (≈ 5.64 m).
    expect(radii.slice(0, -1)).toEqual([500, 400, 300, 200, 100]);
    expect(ZONE_MIN_RADIUS_M).toBeCloseTo(5.642, 3);
    expect(zoneStages()).toBe(5);
  });
});

describe('calendario de la zona', () => {
  it(`queda quieta ${ZONE_INITIAL_WAIT_S} s con cuenta regresiva`, () => {
    expect(zoneTiming(0)).toEqual({ phase: 'wait', stage: 0, leftS: ZONE_INITIAL_WAIT_S, progress: 0, finalS: 0 });
    expect(zoneTiming(ZONE_INITIAL_WAIT_S - 15)).toMatchObject({ phase: 'wait', stage: 0, leftS: 15 });
  });

  it(`cada ${ZONE_PHASE_INTERVAL_S} s el borde avanza durante ${ZONE_SHRINK_DURATION_S} s y queda quieto el resto`, () => {
    for (let k = 1; k <= zoneStages(); k++) {
      const start = ZONE_INITIAL_WAIT_S + (k - 1) * ZONE_PHASE_INTERVAL_S;
      expect(shrinkStartS(k)).toBe(start);
      expect(zoneTiming(start)).toMatchObject({ phase: 'shrink', stage: k, leftS: ZONE_SHRINK_DURATION_S, progress: 0 });
      expect(zoneTiming(start + ZONE_SHRINK_DURATION_S / 2)).toMatchObject({ phase: 'shrink', stage: k, progress: 0.5 });
      const after = zoneTiming(start + ZONE_SHRINK_DURATION_S + 1);
      if (k < zoneStages()) expect(after).toMatchObject({ phase: 'hold', stage: k, leftS: ZONE_PHASE_INTERVAL_S - ZONE_SHRINK_DURATION_S - 1 });
      else expect(after).toMatchObject({ phase: 'final', stage: k, leftS: 0, finalS: 1 });
    }
  });

  it('en el mínimo se queda para siempre', () => {
    const end = shrinkStartS(zoneStages()) + ZONE_SHRINK_DURATION_S;
    expect(zoneTiming(end + 1000)).toMatchObject({ phase: 'final', stage: zoneStages(), finalS: 1000 });
  });
});

describe('borde de la zona', () => {
  const rng = new Random(7);
  const circles = planZone(START, { x: 620, z: 440 }, () => rng.next());

  it('quieta, el radio es el de la etapa; cerrándose, avanza parejo hasta el siguiente', () => {
    expect(zoneCircleAt(circles, 10)).toEqual(circles[0]);
    for (let k = 1; k <= zoneStages(); k++) {
      const start = shrinkStartS(k);
      const from = circles[k - 1]!;
      const to = circles[k]!;
      expect(zoneCircleAt(circles, start)).toEqual(from);
      const mid = zoneCircleAt(circles, start + ZONE_SHRINK_DURATION_S / 2);
      expect(mid.r).toBeCloseTo((from.r + to.r) / 2, 9);
      expect(mid.x).toBeCloseTo((from.x + to.x) / 2, 9);
      expect(mid.z).toBeCloseTo((from.z + to.z) / 2, 9);
      expect(zoneCircleAt(circles, start + ZONE_SHRINK_DURATION_S)).toEqual(to);
      expect(zoneCircleAt(circles, start + ZONE_SHRINK_DURATION_S + 5)).toEqual(to);
    }
  });

  it(`el borde avanza ${ZONE_SHRINK_STEP_M} m en ${ZONE_SHRINK_DURATION_S} s (más rápido no, nunca para atrás)`, () => {
    let prev = zoneCircleAt(circles, 0).r;
    for (let t = 0; t < shrinkStartS(zoneStages()) + ZONE_SHRINK_DURATION_S + 10; t += 0.5) {
      const r = zoneCircleAt(circles, t).r;
      expect(r).toBeLessThanOrEqual(prev + 1e-9);
      expect(prev - r).toBeLessThanOrEqual((ZONE_SHRINK_STEP_M / ZONE_SHRINK_DURATION_S) * 0.5 + 1e-9);
      prev = r;
    }
  });

  it('el siguiente círculo: el de la próxima etapa (cerrándose, al que va); en el mínimo, ninguno', () => {
    expect(nextZoneCircle(circles, 0)).toEqual(circles[1]);
    expect(nextZoneCircle(circles, shrinkStartS(2) + 1)).toEqual(circles[2]);
    expect(nextZoneCircle(circles, shrinkStartS(2) + ZONE_SHRINK_DURATION_S + 1)).toEqual(circles[3]);
    expect(nextZoneCircle(circles, shrinkStartS(zoneStages()) + ZONE_SHRINK_DURATION_S + 1)).toBeNull();
  });

  it('afuera y adentro', () => {
    const c = { x: 10, z: 20, r: 5 };
    expect(zoneDistanceOutside(c, 10, 20)).toBe(-5);
    expect(zoneDistanceOutside(c, 18, 20)).toBe(3);
    expect(outsideZone(c, 14.9, 20)).toBe(false);
    expect(outsideZone(c, 15.1, 20)).toBe(true);
    expect(lerpCircle(c, { x: 20, z: 20, r: 1 }, 2)).toEqual({ x: 20, z: 20, r: 1 });
  });
});

describe('daño fuera de la zona', () => {
  it('sube con la etapa', () => {
    expect(zoneDps(0)).toBe(ZONE_DPS_BY_PHASE[0]);
    for (let k = 1; k <= zoneStages(); k++) {
      expect(zoneDps(shrinkStartS(k) + 1)).toBe(ZONE_DPS_BY_PHASE[k]);
      expect(zoneDps(shrinkStartS(k))).toBeGreaterThan(zoneDps(shrinkStartS(k) - 1));
    }
  });

  it(`en el mínimo sigue subiendo ${ZONE_FINAL_DPS_PER_S} por segundo`, () => {
    const end = shrinkStartS(zoneStages()) + ZONE_SHRINK_DURATION_S;
    const base = ZONE_DPS_BY_PHASE[zoneStages()]!;
    expect(zoneDps(end)).toBe(base);
    expect(zoneDps(end + 10)).toBe(base + 10 * ZONE_FINAL_DPS_PER_S);
    expect(zoneDps(end + 60)).toBe(base + 60 * ZONE_FINAL_DPS_PER_S);
  });
});

describe('círculos de una partida', () => {
  it('cada uno entero dentro del anterior y el último centrado en el centro final, con cualquier semilla', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = new Random(seed);
      const final = { x: 500 + (rng.next() - 0.5) * 700, z: 500 + (rng.next() - 0.5) * 700 };
      const circles = planZone(START, final, () => rng.next());
      expect(circles).toHaveLength(zoneStages() + 1);
      expect(circles[0]).toEqual(START);
      for (let k = 1; k < circles.length; k++) {
        const a = circles[k - 1]!;
        const b = circles[k]!;
        expect(b.r).toBe(zoneRadii()[k]);
        expect(Math.hypot(b.x - a.x, b.z - a.z) + b.r).toBeLessThanOrEqual(a.r + 1e-6);
      }
      const last = circles.at(-1)!;
      const reach = START.r - ZONE_MIN_RADIUS_M;
      if (Math.hypot(final.x - START.x, final.z - START.z) <= reach) {
        expect(last.x).toBeCloseTo(final.x, 6);
        expect(last.z).toBeCloseTo(final.z, 6);
      } else {
        expect(Math.hypot(last.x - START.x, last.z - START.z)).toBeCloseTo(reach, 6);
      }
    }
  });

  it('con la misma semilla, los mismos círculos', () => {
    const a = new Random(42);
    const b = new Random(42);
    expect(planZone(START, { x: 600, z: 600 }, () => a.next())).toEqual(planZone(START, { x: 600, z: 600 }, () => b.next()));
  });
});
