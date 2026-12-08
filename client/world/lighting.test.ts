import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import { LIGHT_LEVEL_MAX } from '@cybershoot/shared/constants';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { DarkZoneIndex, LightGrid, findEmissiveSeeds, packLight, propagateLight, tintLight, unpackLight } from './lighting';

function setup(zones: ConstructorParameters<typeof DarkZoneIndex>[1] = []) {
  const grid = new VoxelGrid(64, 64, 64);
  grid.fill(0, 0, 0, 64, 10, 64, Block.DIRT);
  return { grid, light: new LightGrid(grid), dark: new DarkZoneIndex(grid, zones) };
}

describe('luz por voxel', () => {
  it('baja 1 nivel por cada voxel de distancia (relleno por inundación)', () => {
    const { grid, light, dark } = setup();
    propagateLight(grid, light, dark, [{ x: 30, y: 20, z: 30, value: packLight(15, 15, 15) }]);
    expect(unpackLight(light.get(30, 20, 30))).toEqual({ r: 15, g: 15, b: 15 });
    expect(unpackLight(light.get(33, 20, 30)).r).toBe(12);
    expect(unpackLight(light.get(32, 22, 31)).r).toBe(10);
    expect(light.get(30, 20, 46)).toBe(0); // a 16 voxeles ya no llega
  });

  it('no atraviesa bloques opacos: rodea las paredes', () => {
    const { grid, light, dark } = setup();
    // Pared en x = 32 desde el suelo hasta arriba, sin huecos.
    grid.fill(32, 10, 0, 33, 64, 64, Block.CONCRETE_DARK);
    propagateLight(grid, light, dark, [{ x: 31, y: 12, z: 30, value: packLight(15, 0, 0) }]);
    expect(light.get(33, 12, 30)).toBe(0);
    expect(unpackLight(light.get(31, 13, 30)).r).toBe(14);
  });

  it('cada canal se propaga solo: un neón tiñe la luz con su color', () => {
    const { grid, light, dark } = setup();
    const magenta = tintLight('#FF2BD6', 12);
    expect(unpackLight(magenta)).toEqual({ r: 12, g: 2, b: 10 });
    propagateLight(grid, light, dark, [{ x: 20, y: 20, z: 20, value: magenta }]);
    expect(unpackLight(light.get(22, 20, 20))).toEqual({ r: 10, g: 0, b: 8 });
  });

  it('dos fuentes: cada celda se queda con el máximo de cada canal', () => {
    const { grid, light, dark } = setup();
    propagateLight(grid, light, dark, [
      { x: 20, y: 20, z: 20, value: packLight(15, 0, 0) },
      { x: 24, y: 20, z: 20, value: packLight(0, 0, 15) },
    ]);
    expect(unpackLight(light.get(22, 20, 20))).toEqual({ r: 13, g: 0, b: 13 });
  });

  it('la luz no entra a las zonas oscuras', () => {
    const { grid, light, dark } = setup([{ min: { x: 25, y: 10, z: 0 }, max: { x: 40, y: 30, z: 64 } }]);
    propagateLight(grid, light, dark, [{ x: 22, y: 15, z: 30, value: packLight(LIGHT_LEVEL_MAX, LIGHT_LEVEL_MAX, LIGHT_LEVEL_MAX) }]);
    expect(light.get(24, 15, 30)).not.toBe(0);
    expect(light.get(25, 15, 30)).toBe(0);
    expect(light.get(30, 15, 30)).toBe(0);
    expect(dark.isDark(30, 15, 30)).toBe(true);
    expect(dark.isDark(30, 31, 30)).toBe(false);
  });

  it('encuentra los bloques emisivos del mapa como fuentes', () => {
    const { grid } = setup();
    grid.set(5, 12, 5, Block.NEON_MAGENTA);
    grid.set(40, 50, 40, Block.LAMP_COLD);
    const emission = new Uint16Array(64);
    emission[Block.NEON_MAGENTA] = packLight(12, 2, 10);
    emission[Block.LAMP_COLD] = packLight(13, 13, 15);
    const seeds = findEmissiveSeeds(grid, emission);
    expect(seeds.map((s) => [s.x, s.y, s.z]).sort()).toEqual([
      [40, 50, 40],
      [5, 12, 5],
    ]);
  });
});
