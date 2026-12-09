import { describe, expect, it } from 'vitest';
import { aimDirection, fallDamage } from './combat';
import { FALL_DAMAGE_MIN_M, FALL_DEATH_M, PLAYER_HP } from './constants';

describe('daño por caída', () => {
  it('nada hasta FALL_DAMAGE_MIN_M, crece en línea recta y desde FALL_DEATH_M mata', () => {
    expect(fallDamage(0)).toBe(0);
    expect(fallDamage(FALL_DAMAGE_MIN_M)).toBe(0);
    expect(fallDamage(FALL_DAMAGE_MIN_M + 0.01)).toBeGreaterThan(0);
    expect(fallDamage((FALL_DAMAGE_MIN_M + FALL_DEATH_M) / 2)).toBe(PLAYER_HP / 2);
    expect(fallDamage(FALL_DEATH_M - 0.01)).toBeLessThan(PLAYER_HP);
    expect(fallDamage(FALL_DEATH_M)).toBe(PLAYER_HP);
    expect(fallDamage(40)).toBe(PLAYER_HP);
    expect(fallDamage(Number.NaN)).toBe(0);
  });
});

describe('dirección de la mira', () => {
  it('yaw 0 mira hacia -z, yaw -π/2 hacia +x, pitch positivo hacia arriba', () => {
    const close = (v: number[], w: number[]): void => v.forEach((x, i) => expect(x).toBeCloseTo(w[i]!, 9));
    close(aimDirection(0, 0), [0, 0, -1]);
    close(aimDirection(-Math.PI / 2, 0), [1, 0, 0]);
    close(aimDirection(0, Math.PI / 2), [0, 1, 0]);
  });
});
