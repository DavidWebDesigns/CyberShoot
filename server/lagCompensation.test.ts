import { describe, expect, it } from 'vitest';
import { PoseHistory, type Pose } from './lagCompensation';

function pose(x: number, extra: Partial<Pose> = {}): Pose {
  return { x, y: 2, z: 0, yaw: 0, crouching: false, alive: true, ...extra };
}

function frame(entries: [number, Pose][]): Map<number, Pose> {
  return new Map(entries);
}

describe('historial de posiciones (compensación de lag)', () => {
  it('interpola entre los dos ticks que rodean el momento pedido, como el cliente', () => {
    const h = new PoseHistory(30);
    h.record(10, frame([[1, pose(0, { yaw: 3 })]]));
    h.record(11, frame([[1, pose(2, { yaw: -3, crouching: true })]]));
    const mid = h.sample(1, 10.25)!;
    expect(mid.x).toBeCloseTo(0.5, 9);
    // El giro va por el camino corto (cruza ±π) y el estado es el del tick más cercano.
    expect(mid.yaw).toBeCloseTo(3 + (2 * Math.PI - 6) * 0.25, 9);
    expect(mid.crouching).toBe(false);
    expect(h.sample(1, 10.75)!.crouching).toBe(true);
  });

  it('fuera del historial usa el extremo; un jugador que no aparece da null', () => {
    const h = new PoseHistory(30);
    h.record(5, frame([[1, pose(1)]]));
    h.record(6, frame([[1, pose(3)]]));
    expect(h.sample(1, 2)!.x).toBe(1);
    expect(h.sample(1, 9)!.x).toBe(3);
    expect(h.sample(2, 5.5)).toBeNull();
    expect(new PoseHistory(30).sample(1, 0)).toBeNull();
  });

  it('si el jugador falta en uno de los ticks (recién entró), usa el que hay', () => {
    const h = new PoseHistory(30);
    h.record(1, frame([]));
    h.record(2, frame([[7, pose(4)]]));
    expect(h.sample(7, 1.5)!.x).toBe(4);
  });

  it('guarda solo los últimos ticks y no acepta ticks repetidos', () => {
    const h = new PoseHistory(3);
    for (let t = 1; t <= 5; t++) h.record(t, frame([[1, pose(t)]]));
    h.record(5, frame([[1, pose(99)]]));
    expect(h.oldestTick).toBe(3);
    expect(h.latestTick).toBe(5);
    expect(h.sample(1, 5)!.x).toBe(5);
  });

  it('muerto en el tick más cercano = no se le puede pegar', () => {
    const h = new PoseHistory(30);
    h.record(1, frame([[1, pose(0)]]));
    h.record(2, frame([[1, pose(0, { alive: false })]]));
    expect(h.sample(1, 1.4)!.alive).toBe(true);
    expect(h.sample(1, 1.6)!.alive).toBe(false);
  });
});
