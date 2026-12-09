import { describe, expect, it } from 'vitest';
import { WEAPONS, type WeaponId } from '@cybershoot/shared/weapons';
import { allPieceSets, GUN_MODELS } from './gunModels';
import { buildParts, triangleCount } from './lowPoly';
import { WEAPON_STYLE } from './style';

function triangles(id: WeaponId): number {
  let total = 0;
  for (const set of allPieceSets(GUN_MODELS[id])) {
    for (const parts of Object.values(set)) if (parts.length > 0) total += triangleCount(buildParts(parts));
  }
  return total;
}

describe('armas en primera persona', () => {
  it('hay un modelo por arma', () => {
    expect(Object.keys(GUN_MODELS).sort()).toEqual(Object.keys(WEAPONS).sort());
  });

  it('cada arma queda dentro de su tope de triángulos', () => {
    for (const id of Object.keys(GUN_MODELS) as WeaponId[]) {
      const count = triangles(id);
      expect(count, id).toBeLessThanOrEqual(WEAPON_STYLE.triangleBudget[id]);
      // Más detalle que los primeros modelos de cajas (un tercio del tope).
      expect(count, id).toBeGreaterThan(WEAPON_STYLE.triangleBudget[id] / 3);
    }
  });

  it('un prisma de N puntas cuesta 4N - 4 triángulos', () => {
    const hexagon = buildParts([{ profile: [[1, 0], [0.5, 1], [-0.5, 1], [-1, 0], [-0.5, -1], [0.5, -1]], depth: 1, axis: 'z', at: [0, 0, 0] }]);
    expect(triangleCount(hexagon)).toBe(20);
    expect(triangleCount(buildParts([{ size: [1, 1, 1], at: [0, 0, 0] }]))).toBe(12);
  });
});
