import { describe, expect, it } from 'vitest';
import { INTERP_DELAY_MS, TICK_MS } from '@cybershoot/shared/constants';
import type { RemotePlayerState } from '@cybershoot/shared/protocol';
import { RemoteTrack, ServerClock, shortestAngle } from './interpolation';

function state(x: number, yaw = 0, flags = 0): RemotePlayerState {
  return { id: 1, x, y: 0, z: 0, yaw, pitch: 0, flags };
}

describe('reloj del servidor', () => {
  it('dibuja INTERP_DELAY_MS en el pasado del último snapshot', () => {
    const clock = new ServerClock();
    expect(clock.renderTick(1000)).toBeNull();
    clock.onSnapshot(100, 5000);
    expect(clock.renderTick(5000)).toBeCloseTo(100 - INTERP_DELAY_MS / TICK_MS, 6);
    expect(clock.renderTick(5000 + TICK_MS)).toBeCloseTo(101 - INTERP_DELAY_MS / TICK_MS, 6);
  });

  it('una llegada atrasada lo mueve poco; una temprana, más (dice más del reloj real)', () => {
    const late = new ServerClock();
    late.onSnapshot(0, 0);
    late.onSnapshot(1, TICK_MS + 40);
    const early = new ServerClock();
    early.onSnapshot(0, 0);
    early.onSnapshot(1, TICK_MS - 40);
    const shiftLate = Math.abs(late.renderTick(0)! - -INTERP_DELAY_MS / TICK_MS) * TICK_MS;
    const shiftEarly = Math.abs(early.renderTick(0)! - -INTERP_DELAY_MS / TICK_MS) * TICK_MS;
    expect(shiftLate).toBeGreaterThan(0);
    expect(shiftLate).toBeLessThan(5);
    expect(shiftEarly).toBeGreaterThan(shiftLate * 2);
  });

  it('si el reloj salta mucho (pestaña dormida, reconexión) vuelve a empezar', () => {
    const clock = new ServerClock();
    clock.onSnapshot(0, 0);
    clock.onSnapshot(1, 10_000);
    expect(clock.renderTick(10_000)).toBeCloseTo(1 - INTERP_DELAY_MS / TICK_MS, 6);
  });
});

describe('historial de un jugador remoto', () => {
  it('interpola entre los dos snapshots que rodean el momento dibujado', () => {
    const track = new RemoteTrack();
    track.push(10, state(0));
    track.push(11, state(1));
    track.push(12, state(3));
    expect(track.sample(10.5)!.x).toBeCloseTo(0.5, 6);
    expect(track.sample(11.25)!.x).toBeCloseTo(1.5, 6);
  });

  it('fuera del historial se queda en el extremo, sin adivinar', () => {
    const track = new RemoteTrack();
    expect(track.sample(5)).toBeNull();
    track.push(10, state(2));
    track.push(11, state(4));
    expect(track.sample(3)!.x).toBe(2);
    expect(track.sample(50)!.x).toBe(4);
  });

  it('gira por el camino corto al cruzar ±π', () => {
    const track = new RemoteTrack();
    track.push(0, state(0, Math.PI - 0.1));
    track.push(1, state(0, -Math.PI + 0.1));
    const yaw = track.sample(0.5)!.yaw;
    expect(Math.abs(Math.abs(yaw) - Math.PI)).toBeLessThan(1e-6);
    expect(shortestAngle(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 6);
    expect(shortestAngle(0.3, -0.2)).toBeCloseTo(-0.5, 6);
  });

  it('ignora snapshots viejos o repetidos y guarda ~1 s', () => {
    const track = new RemoteTrack();
    track.push(5, state(5));
    track.push(5, state(99));
    track.push(4, state(99));
    expect(track.lastTick).toBe(5);
    expect(track.sample(5)!.x).toBe(5);
    for (let t = 6; t < 100; t++) track.push(t, state(t));
    expect(track.sample(0)!.x).toBeGreaterThan(60);
  });

  it('los estados (agachado, en el aire...) cambian a mitad de camino', () => {
    const track = new RemoteTrack();
    track.push(0, state(0, 0, 0));
    track.push(1, state(1, 0, 4));
    expect(track.sample(0.4)!.flags).toBe(0);
    expect(track.sample(0.6)!.flags).toBe(4);
  });
});
