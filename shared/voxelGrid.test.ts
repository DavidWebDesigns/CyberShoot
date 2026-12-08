import { describe, expect, it } from 'vitest';
import { Block } from './blocks';
import { CHUNK_SIZE } from './constants';
import { VoxelGrid } from './voxelGrid';

describe('VoxelGrid', () => {
  it('empieza vacía: todo es aire y no hay chunks', () => {
    const grid = new VoxelGrid(100, 64, 100);
    expect(grid.get(10, 10, 10)).toBe(Block.AIR);
    let count = 0;
    grid.forEachChunk(() => count++);
    expect(count).toBe(0);
  });

  it('guarda y lee voxeles, y fuera del mapa devuelve aire', () => {
    const grid = new VoxelGrid(100, 64, 100);
    grid.set(5, 6, 7, Block.METAL);
    grid.set(99, 63, 99, Block.CRATE);
    expect(grid.get(5, 6, 7)).toBe(Block.METAL);
    expect(grid.get(99, 63, 99)).toBe(Block.CRATE);
    expect(grid.get(5, 6, 8)).toBe(Block.AIR);
    grid.set(-1, 0, 0, Block.METAL);
    grid.set(100, 0, 0, Block.METAL);
    expect(grid.get(-1, 0, 0)).toBe(Block.AIR);
    expect(grid.get(100, 0, 0)).toBe(Block.AIR);
  });

  it('escribir aire donde no hay chunk no crea chunks', () => {
    const grid = new VoxelGrid(64, 64, 64);
    grid.set(1, 1, 1, Block.AIR);
    grid.fill(0, 0, 0, 64, 64, 64, Block.AIR);
    let count = 0;
    grid.forEachChunk(() => count++);
    expect(count).toBe(0);
  });

  it('fill da el mismo resultado que set celda por celda, incluso en chunks del borde', () => {
    const a = new VoxelGrid(70, 40, 70);
    const b = new VoxelGrid(70, 40, 70);
    const boxes: [number, number, number, number, number, number, number][] = [
      [0, 0, 0, 70, 12, 70, Block.DIRT],
      [3, 11, 5, 40, 12, 66, Block.ASPHALT],
      [10, 12, 10, 50, 30, 12, Block.CONCRETE_DARK],
      [20, 12, 20, 21, 40, 60, Block.METAL],
      [15, 5, 15, 25, 15, 25, Block.AIR],
    ];
    for (const [x0, y0, z0, x1, y1, z1, id] of boxes) {
      a.fill(x0, y0, z0, x1, y1, z1, id);
      for (let y = y0; y < y1; y++)
        for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) b.set(x, y, z, id);
    }
    for (let y = 0; y < 40; y++)
      for (let z = 0; z < 70; z++)
        for (let x = 0; x < 70; x++) expect(a.get(x, y, z), `${x},${y},${z}`).toBe(b.get(x, y, z));
  });

  it('fill con onlyReplace solo cambia las celdas con ese id', () => {
    const grid = new VoxelGrid(64, 64, 64);
    grid.fill(0, 0, 0, 64, 10, 64, Block.DIRT);
    grid.set(5, 5, 5, Block.METAL);
    grid.fill(0, 0, 0, 64, 10, 64, Block.WATER, Block.DIRT);
    expect(grid.get(5, 5, 5)).toBe(Block.METAL);
    expect(grid.get(6, 5, 5)).toBe(Block.WATER);
    grid.fill(0, 20, 0, 64, 30, 64, Block.WATER, Block.AIR);
    expect(grid.get(40, 25, 40)).toBe(Block.WATER);
  });

  it('las capas uniformes se comparten y se copian al escribir (copy-on-write)', () => {
    const grid = new VoxelGrid(CHUNK_SIZE * 4, CHUNK_SIZE, CHUNK_SIZE * 4);
    grid.fill(0, 0, 0, CHUNK_SIZE * 4, 4, CHUNK_SIZE * 4, Block.DIRT);
    expect(grid.ownedBytes()).toBe(0);
    grid.set(1, 2, 1, Block.ROCK);
    expect(grid.ownedBytes()).toBe(CHUNK_SIZE * CHUNK_SIZE);
    // El cambio no se filtra a los otros chunks que compartían la capa.
    expect(grid.get(CHUNK_SIZE + 1, 2, 1)).toBe(Block.DIRT);
    expect(grid.get(1, 2, 1)).toBe(Block.ROCK);
  });

  it('readBox copia una caja con borde, con aire fuera del mapa y un id debajo del piso', () => {
    const grid = new VoxelGrid(64, 64, 64);
    grid.fill(0, 0, 0, 64, 2, 64, Block.DIRT);
    grid.set(0, 2, 0, Block.CRATE);
    grid.set(33, 2, 33, Block.METAL);
    const size = 36;
    const out = new Uint8Array(size * size * size);
    grid.readBox(-1, -1, -1, size, size, size, out, Block.ROCK);
    const at = (x: number, y: number, z: number): number => out[((y + 1) * size + (z + 1)) * size + (x + 1)]!;
    expect(at(-1, -1, 5)).toBe(Block.ROCK);
    expect(at(-1, 0, 5)).toBe(Block.AIR);
    expect(at(0, 0, 0)).toBe(Block.DIRT);
    expect(at(0, 2, 0)).toBe(Block.CRATE);
    expect(at(33, 2, 33)).toBe(Block.METAL);
    expect(at(10, 5, 10)).toBe(Block.AIR);
  });

  it('isEmpty detecta chunks que quedaron solo con aire', () => {
    const grid = new VoxelGrid(64, 64, 64);
    grid.set(3, 3, 3, Block.METAL);
    grid.set(3, 3, 3, Block.AIR);
    const chunk = grid.getChunkByIndex(grid.chunkIndex(0, 0, 0));
    expect(chunk?.isEmpty()).toBe(true);
  });
});
