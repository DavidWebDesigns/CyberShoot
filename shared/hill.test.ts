import { beforeAll, describe, expect, it } from 'vitest';
import { HILL_POINTS_PER_S, HILL_SPAWN_CLEAR_M, VOXEL_SIZE_M } from './constants';
import { hillCenter, hillControl, hillDistance, hillPoints, insideHill, nextHill, wholeSeconds } from './hill';
import { industrialComplex as map } from './maps/industrialComplex';
import type { HillZone } from './maps/mapDef';
import { spawnBody } from './physics';
import { BoundedWorld, insidePlayArea } from './playArea';
import { Random } from './random';
import { VoxelGrid } from './voxelGrid';

// La zona de Rey de la Colina (docs/modos.md): quién está dentro, quién la controla, adónde rota,
// cómo se cuentan los puntos, y las zonas del mapa 1 (dentro de la bodega, con piso y lejos de
// algún spawn).

const V = VOXEL_SIZE_M;
const zone: HillZone = { id: 'z', label: 'Z', box: { min: { x: 10, y: 4, z: 20 }, max: { x: 30, y: 12, z: 30 } } };

describe('la zona', () => {
  it('cuenta como dentro con los pies sobre su piso y dentro de la caja (semiabierta)', () => {
    expect(insideHill(zone, 10 * V, 4 * V, 20 * V)).toBe(true);
    expect(insideHill(zone, 29.9 * V, 4 * V, 29.9 * V)).toBe(true);
    expect(insideHill(zone, 30 * V, 4 * V, 25 * V)).toBe(false);
    expect(insideHill(zone, 9.9 * V, 4 * V, 25 * V)).toBe(false);
    // Saltando adentro sigue contando; bajo el piso (otro nivel) o por encima de la caja, no.
    expect(insideHill(zone, 20 * V, 7 * V, 25 * V)).toBe(true);
    expect(insideHill(zone, 20 * V, 3 * V, 25 * V)).toBe(false);
    expect(insideHill(zone, 20 * V, 12 * V, 25 * V)).toBe(false);
  });

  it('centro sobre el piso y distancia en horizontal al borde', () => {
    expect(hillCenter(zone)).toEqual({ x: 20 * V, y: 4 * V, z: 25 * V });
    expect(hillDistance(zone, 20 * V, 25 * V)).toBe(0);
    expect(hillDistance(zone, 40 * V, 25 * V)).toBeCloseTo(10 * V, 9);
    expect(hillDistance(zone, 33 * V, 34 * V)).toBeCloseTo(5 * V, 9);
  });

  it('sin equipos suma el único jugador dentro; con dos, disputada', () => {
    expect(hillControl([], false)).toEqual({ team: null, playerId: 0, contested: false });
    expect(hillControl([{ id: 4, team: null }], false)).toEqual({ team: null, playerId: 4, contested: false });
    expect(hillControl([{ id: 4, team: null }, { id: 5, team: null }], false)).toEqual({ team: null, playerId: 0, contested: true });
  });

  it('por equipos suma el único equipo dentro (con varios de los suyos); con los dos, disputada', () => {
    expect(hillControl([{ id: 1, team: 1 }, { id: 2, team: 1 }], true)).toEqual({ team: 1, playerId: 0, contested: false });
    expect(hillControl([{ id: 1, team: 0 }], true)).toEqual({ team: 0, playerId: 0, contested: false });
    expect(hillControl([{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 0 }], true)).toEqual({ team: null, playerId: 0, contested: true });
  });

  it('la siguiente zona nunca es la actual y salen todas', () => {
    const rng = new Random(7);
    const seen = new Set<number>();
    let current = 0;
    for (let i = 0; i < 200; i++) {
      const next = nextHill(6, current, () => rng.next());
      expect(next).not.toBe(current);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(6);
      seen.add(next);
      current = next;
    }
    expect(seen.size).toBe(6);
    expect(nextHill(1, 0, () => 0.5)).toBe(0);
    expect(nextHill(2, 0, () => 0.999999)).toBe(1);
    expect(nextHill(2, 1, () => 0)).toBe(0);
  });

  it(`${HILL_POINTS_PER_S} punto por segundo entero (sin perder el segundo por sumar de a 1/30)`, () => {
    let s = 0;
    for (let i = 0; i < 30; i++) s += 1 / 30;
    expect(wholeSeconds(s)).toBe(1);
    expect(hillPoints(s)).toBe(HILL_POINTS_PER_S);
    expect(hillPoints(0.99)).toBe(0);
    expect(hillPoints(150.5)).toBe(150 * HILL_POINTS_PER_S);
  });
});

describe('zonas de la colina del mapa 1', () => {
  const zones = map.hillZones ?? [];
  let world: BoundedWorld;
  beforeAll(() => {
    const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
    map.build(grid);
    world = new BoundedWorld(grid, map.playAreas!.warehouse!.boxes);
  });

  it('hay 5 o 6, con nombre y sin repetir', () => {
    expect(zones.length).toBeGreaterThanOrEqual(5);
    expect(zones.length).toBeLessThanOrEqual(6);
    expect(new Set(zones.map((z) => z.id)).size).toBe(zones.length);
    for (const z of zones) expect(z.label.length).toBeGreaterThan(0);
  });

  it('quedan dentro del núcleo de la bodega y ninguna toca a otra', () => {
    const area = map.playAreas!.warehouse!.boxes;
    for (const z of zones) {
      const { min, max } = z.box;
      for (const [x, zz] of [
        [min.x, min.z],
        [max.x - 1, min.z],
        [min.x, max.z - 1],
        [max.x - 1, max.z - 1],
      ] as const) {
        expect(insidePlayArea(area, (x + 0.5) * V, (min.y + 0.5) * V, (zz + 0.5) * V), z.id).toBe(true);
      }
    }
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i]!.box;
        const b = zones[j]!.box;
        const overlap = a.min.x < b.max.x && b.min.x < a.max.x && a.min.y < b.max.y && b.min.y < a.max.y && a.min.z < b.max.z && b.min.z < a.max.z;
        expect(overlap, `${zones[i]!.id} y ${zones[j]!.id}`).toBe(false);
      }
    }
  });

  it('el centro de cada una se pisa: el jugador queda parado en su piso, dentro de la zona', () => {
    for (const z of zones) {
      const c = hillCenter(z);
      const body = spawnBody(world, c.x, c.y + 0.2, c.z);
      expect(body.onGround, z.id).toBe(true);
      expect(Math.abs(body.y - c.y), z.id).toBeLessThan(0.3);
      expect(insideHill(z, body.x, body.y, body.z), z.id).toBe(true);
    }
  });

  it('la primera (donde empieza cada partida) queda a la misma distancia de las dos bases', () => {
    const c = hillCenter(zones[0]!);
    const base = (team: 0 | 1): number => {
      const points = map.teamSpawns![team].filter((s) => s.pos.y === map.groundLevel);
      return points.reduce((sum, s) => sum + Math.hypot((s.pos.x + 0.5) * V - c.x, (s.pos.z + 0.5) * V - c.z), 0) / points.length;
    };
    expect(Math.abs(base(0) - base(1))).toBeLessThan(5);
  });

  it(`con cualquier zona activa quedan spawns lejos de ella (${HILL_SPAWN_CLEAR_M} m), también en cada base`, () => {
    const spawns = [...map.spawns, ...(map.ffaSpawns ?? [])];
    const far = (points: readonly { pos: { x: number; z: number } }[], z: HillZone): number =>
      points.filter((s) => hillDistance(z, (s.pos.x + 0.5) * V, (s.pos.z + 0.5) * V) >= HILL_SPAWN_CLEAR_M).length;
    for (const z of zones) {
      expect(far(spawns, z), z.id).toBeGreaterThanOrEqual(8);
      for (const team of map.teamSpawns!) expect(far(team, z), z.id).toBeGreaterThanOrEqual(2);
    }
  });
});
