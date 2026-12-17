import { describe, expect, it } from 'vitest';
import { toMinimap } from './minimap';

describe('minimapa', () => {
  const close = (p: { x: number; y: number }, x: number, y: number): void => {
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
  };

  it('lo que está al frente sale arriba, mires a donde mires', () => {
    close(toMinimap(0, -10, 0, 2), 0, -20); // yaw 0 mira a −Z
    close(toMinimap(10, 0, -Math.PI / 2, 2), 0, -20); // yaw −π/2 mira a +X
    close(toMinimap(-10, 0, Math.PI / 2, 2), 0, -20);
  });

  it('lo que está a la derecha sale a la derecha', () => {
    close(toMinimap(10, 0, 0, 1), 10, 0);
    close(toMinimap(0, 10, -Math.PI / 2, 1), 10, 0);
  });
});
