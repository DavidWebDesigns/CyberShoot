import { describe, expect, it } from 'vitest';
import { NV_BATTERY_S, NV_GLARE_BUILDUP_S, NV_GLARE_MAX_S, NV_GLARE_MIN_S, NV_MIN_BATTERY_S, NV_RECHARGE_S, NV_TOGGLE_S } from './constants';
import { createGlare, createNightVision, glareAmount, stepGlare, stepNightVision, type NightVisionState } from './nightVision';

const DT = 1 / 60;

function run(nv: NightVisionState, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepNightVision(nv, false, DT);
}

describe('visión nocturna', () => {
  it('se prende y apaga con V, con una transición de NV_TOGGLE_S', () => {
    const nv = createNightVision();
    expect(stepNightVision(nv, true, DT).turnedOn).toBe(true);
    run(nv, NV_TOGGLE_S / 2);
    expect(nv.level).toBeGreaterThan(0.3);
    expect(nv.level).toBeLessThan(0.7);
    run(nv, NV_TOGGLE_S);
    expect(nv.level).toBe(1);
    expect(stepNightVision(nv, true, DT).turnedOff).toBe(true);
    run(nv, NV_TOGGLE_S);
    expect(nv.level).toBe(0);
  });

  it('la batería dura NV_BATTERY_S y al acabarse se apagan solas', () => {
    const nv = createNightVision();
    stepNightVision(nv, true, DT);
    run(nv, NV_BATTERY_S - 1);
    expect(nv.on).toBe(true);
    let depleted = false;
    for (let i = 0; i < 2 / DT; i++) depleted ||= stepNightVision(nv, false, DT).depleted;
    expect(depleted).toBe(true);
    expect(nv.on).toBe(false);
  });

  it('apagadas se recargan solas, y sin batería suficiente no prenden', () => {
    const nv = createNightVision();
    nv.batteryS = NV_MIN_BATTERY_S / 2;
    expect(stepNightVision(nv, true, DT).denied).toBe(true);
    expect(nv.on).toBe(false);
    run(nv, NV_RECHARGE_S / 2);
    expect(nv.batteryS).toBeCloseTo(NV_BATTERY_S / 2 + NV_MIN_BATTERY_S / 2, 1);
    run(nv, NV_RECHARGE_S);
    expect(nv.batteryS).toBe(NV_BATTERY_S);
    expect(stepNightVision(nv, true, DT).turnedOn).toBe(true);
  });
});

describe('encandilamiento', () => {
  it('mirar algo oscuro con las gafas no encandila', () => {
    const glare = createGlare();
    for (let i = 0; i < 10 / DT; i++) expect(stepGlare(glare, 0.1, 1, DT)).toBe(false);
  });

  it('sin las gafas la luz no encandila', () => {
    const glare = createGlare();
    for (let i = 0; i < 10 / DT; i++) expect(stepGlare(glare, 1, 0, DT)).toBe(false);
  });

  it('mirar un neón fuerte con las gafas encandila enseguida, de 0.5 a 1 s', () => {
    const glare = createGlare();
    let t = 0;
    while (!stepGlare(glare, 1, 1, DT)) t += DT;
    expect(t).toBeLessThanOrEqual(NV_GLARE_BUILDUP_S + DT);
    expect(glare.durationS).toBeCloseTo(NV_GLARE_MAX_S);
    expect(glareAmount(glare)).toBe(1);
    // Algo apenas iluminado tarda más y encandila menos tiempo.
    const dim = createGlare();
    let tDim = 0;
    while (!stepGlare(dim, 0.5, 1, DT)) tDim += DT;
    expect(tDim).toBeGreaterThan(t);
    expect(dim.durationS).toBeGreaterThanOrEqual(NV_GLARE_MIN_S);
    expect(dim.durationS).toBeLessThan(NV_GLARE_MAX_S);
  });

  it('la pantalla blanca se desvanece y vuelve a encandilar si se sigue mirando', () => {
    const glare = createGlare();
    while (!stepGlare(glare, 1, 1, DT));
    let flashes = 0;
    for (let i = 0; i < 4 / DT; i++) if (stepGlare(glare, 1, 1, DT)) flashes++;
    expect(flashes).toBeGreaterThanOrEqual(2);
    // Al apagar las gafas, el blanco termina y no vuelve.
    for (let i = 0; i < 2 / DT; i++) stepGlare(glare, 1, 0, DT);
    expect(glareAmount(glare)).toBe(0);
  });
});
