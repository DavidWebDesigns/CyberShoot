import { beforeAll, describe, expect, it } from 'vitest';
import { BLOCK_OPAQUE, BLOCK_SOLID, BLOCK_STOPS_BULLETS, Block } from './blocks';
import { PHYSICS_HZ, VOXEL_SIZE_M } from './constants';
import { industrialComplex as map } from './maps/industrialComplex';
import type { Box3 } from './maps/mapDef';
import { spawnBody, stepBody, type VoxelSource } from './physics';
import { BoundedWorld, insideBoxes, insidePlayArea } from './playArea';
import { raycastVoxels } from './raycast';
import { VoxelGrid } from './voxelGrid';

// Área jugable de los modos (docs/mapa.md → Áreas jugables): fuera de las cajas el mundo es una
// pared (BOUNDARY) para la física y las balas. En el mapa 1, Deathmatch se juega solo en el núcleo
// de la bodega: los portones, las puertas y los pasillos al laberinto del subnivel quedan cerrados.

const V = VOXEL_SIZE_M;

describe('mundo acotado', () => {
  const grid = new VoxelGrid(40, 16, 40);
  grid.fill(0, 0, 0, 40, 4, 40, Block.CONCRETE_DARK);
  const area: Box3[] = [
    { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 16, z: 40 } },
    { min: { x: 20, y: 0, z: 10 }, max: { x: 30, y: 16, z: 12 } },
  ];

  it('dentro es el mundo tal cual; fuera, BOUNDARY (sólido, opaco y detiene las balas)', () => {
    const world = new BoundedWorld(grid, area);
    expect(world.get(5, 2, 5)).toBe(Block.CONCRETE_DARK);
    expect(world.get(5, 8, 5)).toBe(Block.AIR);
    expect(world.get(25, 8, 11)).toBe(Block.AIR);
    expect(world.get(25, 8, 20)).toBe(Block.BOUNDARY);
    expect(world.get(35, 2, 5)).toBe(Block.BOUNDARY);
    expect([BLOCK_SOLID[Block.BOUNDARY], BLOCK_OPAQUE[Block.BOUNDARY], BLOCK_STOPS_BULLETS[Block.BOUNDARY]]).toEqual([1, 1, 1]);
    expect(insideBoxes(area, 19, 5, 39)).toBe(true);
    expect(insideBoxes(area, 20, 5, 39)).toBe(false);
    expect(insidePlayArea(null, 1e6, 0, 0)).toBe(true);
    expect(insidePlayArea(area, 25.5 * V, 5 * V, 11 * V)).toBe(true);
  });

  it('sin área (o al quitarla) es el mundo entero', () => {
    const world = new BoundedWorld(grid, area);
    world.setArea(null);
    expect(world.get(35, 8, 5)).toBe(Block.AIR);
    expect(new BoundedWorld(grid, []).area).toBeNull();
  });

  it('una bala se detiene en el borde', () => {
    const world = new BoundedWorld(grid, area);
    const hit = raycastVoxels(world, { ox: 5 * V, oy: 8 * V, oz: 5 * V, dx: 1, dy: 0, dz: 0 }, 100, BLOCK_STOPS_BULLETS);
    expect(hit).toMatchObject({ x: 20, block: Block.BOUNDARY });
  });
});

describe('núcleo de la bodega (mapa 1)', () => {
  let grid: VoxelGrid;
  let bounded: BoundedWorld;
  beforeAll(() => {
    grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
    map.build(grid);
    bounded = new BoundedWorld(grid, map.playAreas!.warehouse!.boxes);
  });

  /** Camina `seconds` hacia `yaw` desde el voxel (x, y, z); devuelve dónde quedó (voxeles). */
  function walk(world: VoxelSource, x: number, y: number, z: number, yaw: number, seconds: number): { x: number; y: number; z: number } {
    const body = spawnBody(world, (x + 0.5) * V, y * V, (z + 0.5) * V);
    for (let i = 0; i < seconds * PHYSICS_HZ; i++) stepBody(body, { forward: 1, strafe: 0, yaw, jump: false, crouch: false, walk: false }, world);
    return { x: body.x / V, y: body.y / V, z: body.z / V };
  }

  it('el portón oeste está abierto en el mapa, pero cerrado para Deathmatch', () => {
    const G = map.groundLevel;
    expect(walk(grid, 907, G, 1000, Math.PI / 2, 3).x).toBeLessThan(895);
    expect(walk(bounded, 907, G, 1000, Math.PI / 2, 3).x).toBeGreaterThan(900);
  });

  it('la puerta norte está cerrada para Deathmatch', () => {
    const G = map.groundLevel;
    expect(walk(grid, 936, G, 1062, Math.PI, 3).z).toBeGreaterThan(1072);
    expect(walk(bounded, 936, G, 1062, Math.PI, 3).z).toBeLessThan(1070); // el borde: la cara de afuera de la pared
  });

  it('los dos pasillos del sótano al laberinto del subnivel quedan cerrados', () => {
    for (const x of [944, 1040]) {
      expect(walk(grid, x, 4, 1054, 0, 3).z, `x ${x}`).toBeLessThan(1048);
      expect(walk(bounded, x, 4, 1054, 0, 3).z, `x ${x}`).toBeGreaterThan(1052);
    }
  });

  it('los spawns repartidos, los de cada equipo y los puntos de los drops dentro de la bodega están en el área', () => {
    const area = map.playAreas!.warehouse!.boxes;
    const inside = (p: { x: number; y: number; z: number }): boolean => insidePlayArea(area, (p.x + 0.5) * V, (p.y + 0.5) * V, (p.z + 0.5) * V);
    for (const s of map.ffaSpawns!) expect(inside(s.pos), JSON.stringify(s.pos)).toBe(true);
    for (const team of map.teamSpawns!) for (const s of team) expect(inside(s.pos), JSON.stringify(s.pos)).toBe(true);
    // Los de equipo: azul al oeste y naranja al este.
    expect(map.teamSpawns![0].every((s) => s.pos.x < 1000)).toBe(true);
    expect(map.teamSpawns![1].every((s) => s.pos.x > 1000)).toBe(true);
    expect(map.weaponSpawnPoints.filter(inside).length).toBeGreaterThanOrEqual(15);
    expect(map.medkitPoints.filter(inside).length).toBeGreaterThanOrEqual(4);
  });

  it('cada spawn repartido apoya los pies en el piso, sin nada sólido encima', () => {
    for (const s of map.ffaSpawns!) {
      const body = spawnBody(bounded, (s.pos.x + 0.5) * V, s.pos.y * V, (s.pos.z + 0.5) * V);
      expect(Math.abs(body.y / V - s.pos.y), JSON.stringify(s.pos)).toBeLessThan(0.6);
    }
  });
});
