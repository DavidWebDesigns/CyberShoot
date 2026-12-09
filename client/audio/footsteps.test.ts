import { describe, expect, it } from 'vitest';
import { FootstepTracker, type StepSample } from './footsteps';

const STRIDE = 2;
const LANDING = 0.6;

function walk(tracker: FootstepTracker, from: number, to: number, step: number, extra: Partial<StepSample> = {}): number {
  let sounds = 0;
  for (let x = from; x <= to + 1e-9; x += step) {
    if (tracker.update({ x, y: 0, z: 0, onGround: true, inWater: false, silent: false, ...extra })) sounds++;
  }
  return sounds;
}

describe('FootstepTracker', () => {
  it('suena un paso cada strideM por el piso', () => {
    const tracker = new FootstepTracker(STRIDE, LANDING);
    expect(walk(tracker, 0, 10, 0.25)).toBe(5);
  });

  it('caminar con Shift o agachado no hace ruido', () => {
    const tracker = new FootstepTracker(STRIDE, LANDING);
    expect(walk(tracker, 0, 10, 0.25, { silent: true })).toBe(0);
  });

  it('en el agua chapotea', () => {
    const tracker = new FootstepTracker(STRIDE, LANDING);
    tracker.update({ x: 0, y: 0, z: 0, onGround: true, inWater: true, silent: false });
    tracker.update({ x: 1, y: 0, z: 0, onGround: true, inWater: true, silent: false });
    expect(tracker.update({ x: 2.1, y: 0, z: 0, onGround: true, inWater: true, silent: false })).toEqual({ surface: 'water', landing: false });
  });

  it('suena al aterrizar de una caída, no al bajar un escalón', () => {
    const tracker = new FootstepTracker(STRIDE, LANDING);
    tracker.update({ x: 0, y: 2, z: 0, onGround: true, inWater: false, silent: false });
    tracker.update({ x: 0, y: 1.5, z: 0, onGround: false, inWater: false, silent: false });
    tracker.update({ x: 0, y: 0.5, z: 0, onGround: false, inWater: false, silent: false });
    expect(tracker.update({ x: 0, y: 0, z: 0, onGround: true, inWater: false, silent: false })).toEqual({ surface: 'ground', landing: true });

    tracker.update({ x: 0, y: -0.3, z: 0, onGround: false, inWater: false, silent: false });
    expect(tracker.update({ x: 0, y: -0.5, z: 0, onGround: true, inWater: false, silent: false })).toBeNull();
  });

  it('un teletransporte o una reaparición no suena', () => {
    const tracker = new FootstepTracker(STRIDE, LANDING);
    tracker.update({ x: 0, y: 0, z: 0, onGround: true, inWater: false, silent: false });
    tracker.update({ x: 1.9, y: 0, z: 0, onGround: true, inWater: false, silent: false });
    expect(tracker.update({ x: 50, y: 0, z: 0, onGround: true, inWater: false, silent: false })).toBeNull();
    expect(tracker.update({ x: 50.5, y: 0, z: 0, onGround: true, inWater: false, silent: false })).toBeNull();
  });
});
