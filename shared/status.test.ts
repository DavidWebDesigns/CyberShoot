import { describe, expect, it } from 'vitest';
import { BURN_DPS, BURN_S, POISON_DPS_AFTER, POISON_DPS_IN_CLOUD, POISON_LINGER_S } from './constants';
import { applyStatus, cureStatuses, findStatus, statusSpeedMult, stepStatuses, touchHazard, type StatusEffect } from './status';

// Estados alterados (fase 7).

const DT = 1 / 30;

/** Corre `seconds` y suma el daño; `inSource` = pisa el charco todo ese tiempo. */
function run(list: StatusEffect[], seconds: number, options: { inSource?: 'poisoned' | 'burning'; inWater?: boolean } = {}): number {
  let total = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    if (options.inSource) touchHazard(list, options.inSource, 7);
    for (const d of stepStatuses(list, DT, { inWater: options.inWater ?? false })) total += d.amount;
  }
  return total;
}

describe('estados alterados', () => {
  it('veneno: 5 por segundo en el charco, 3 por segundo al salir durante POISON_LINGER_S', () => {
    const list: StatusEffect[] = [];
    expect(run(list, 2, { inSource: 'poisoned' })).toBe(2 * POISON_DPS_IN_CLOUD);
    // Mientras pisa el charco el tiempo no corre.
    expect(findStatus(list, 'poisoned')!.remainingS).toBeCloseTo(POISON_LINGER_S, 6);
    expect(run(list, POISON_LINGER_S + 1)).toBe(POISON_LINGER_S * POISON_DPS_AFTER);
    expect(list).toHaveLength(0);
  });

  it('la baja del veneno es de quien lanzó la granada', () => {
    const list: StatusEffect[] = [];
    touchHazard(list, 'poisoned', 7);
    const damage = stepStatuses(list, 1, { inWater: false });
    expect(damage).toEqual([{ amount: POISON_DPS_IN_CLOUD, status: 'poisoned', sourceId: 7 }]);
  });

  it('dos charcos no suman veneno: se renueva la duración, no se duplica el daño', () => {
    const list: StatusEffect[] = [];
    touchHazard(list, 'poisoned', 1);
    touchHazard(list, 'poisoned', 2);
    expect(list).toHaveLength(1);
    expect(stepStatuses(list, 1, { inWater: false })).toEqual([{ amount: POISON_DPS_IN_CLOUD, status: 'poisoned', sourceId: 2 }]);
  });

  it('quemado: BURN_DPS por segundo durante BURN_S; meterse al agua lo apaga', () => {
    const list: StatusEffect[] = [];
    applyStatus(list, 'burning', BURN_S, 3);
    expect(run(list, BURN_S + 1)).toBe(BURN_S * BURN_DPS);
    applyStatus(list, 'burning', BURN_S, 3);
    expect(run(list, 1, { inWater: true })).toBe(0);
    expect(list).toHaveLength(0);
  });

  it('el mismo estado se renueva con lo más largo y lo más fuerte; distintos se combinan', () => {
    const list: StatusEffect[] = [];
    applyStatus(list, 'slowed', 4, 1, 0.6);
    applyStatus(list, 'slowed', 2, 2, 0.4);
    applyStatus(list, 'stunned', 3, 1);
    expect(list).toHaveLength(2);
    expect(findStatus(list, 'slowed')).toMatchObject({ remainingS: 4, strength: 0.4, sourceId: 2 });
    expect(statusSpeedMult(list)).toBe(0.4);
    run(list, 4.1);
    expect(list).toHaveLength(0);
    expect(statusSpeedMult(list)).toBe(1);
  });

  it('el botiquín quita todo menos el encandilado', () => {
    const list: StatusEffect[] = [];
    for (const id of ['poisoned', 'blinded', 'dazzled', 'stunned', 'interference', 'revealed', 'burning', 'slowed'] as const) applyStatus(list, id, 3, 1);
    cureStatuses(list);
    expect(list.map((s) => s.id)).toEqual(['dazzled']);
  });
});
