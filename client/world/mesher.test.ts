import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import { PADDED_VOLUME, meshChunk, paddedIndex, type ChunkVolume, type MeshBuffers } from './mesher';

function emptyVolume(): ChunkVolume {
  return {
    blocks: new Uint8Array(PADDED_VOLUME),
    light: new Uint16Array(PADDED_VOLUME),
    ambient: new Uint8Array(PADDED_VOLUME).fill(15),
  };
}

const quads = (buffers: MeshBuffers | null): number => (buffers ? buffers.indices.length / 6 : 0);

describe('meshChunk', () => {
  it('un chunk vacío no genera malla', () => {
    const mesh = meshChunk(emptyVolume());
    expect(mesh.solid).toBeNull();
    expect(mesh.water).toBeNull();
  });

  it('un cubo suelto da 6 caras', () => {
    const v = emptyVolume();
    v.blocks[paddedIndex(5, 5, 5)] = Block.METAL;
    const mesh = meshChunk(v);
    expect(quads(mesh.solid)).toBe(6);
    expect(mesh.solid?.positions.length).toBe(6 * 4 * 3);
  });

  it('greedy: una barra de 10 cubos iguales también da 6 caras', () => {
    const v = emptyVolume();
    for (let x = 0; x < 10; x++) v.blocks[paddedIndex(x, 3, 3)] = Block.CONCRETE_DARK;
    expect(quads(meshChunk(v).solid)).toBe(6);
  });

  it('un piso de 32 × 32 da una sola cara arriba y cuatro bordes', () => {
    const v = emptyVolume();
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) v.blocks[paddedIndex(x, 0, z)] = Block.DIRT;
    // Debajo del chunk hay roca (como lo arma el worker): la cara de abajo no se dibuja.
    for (let z = -1; z <= 32; z++) for (let x = -1; x <= 32; x++) v.blocks[paddedIndex(x, -1, z)] = Block.ROCK;
    expect(quads(meshChunk(v).solid)).toBe(1 + 4);
  });

  it('no funde caras con distinto bloque ni con distinta luz', () => {
    const v = emptyVolume();
    for (let x = 0; x < 4; x++) v.blocks[paddedIndex(x, 3, 3)] = x < 2 ? Block.METAL : Block.CRATE;
    const twoBlocks = quads(meshChunk(v).solid);
    expect(twoBlocks).toBe(10); // 4 caras largas partidas en 2 + 2 puntas

    const lit = emptyVolume();
    for (let x = 0; x < 4; x++) lit.blocks[paddedIndex(x, 3, 3)] = Block.METAL;
    lit.light[paddedIndex(0, 4, 3)] = 0xf00; // luz roja sobre el primer cubo
    expect(quads(meshChunk(lit).solid)).toBeGreaterThan(6);
  });

  it('los bloques recortados van después de los opacos', () => {
    const v = emptyVolume();
    v.blocks[paddedIndex(1, 1, 1)] = Block.METAL;
    v.blocks[paddedIndex(5, 1, 1)] = Block.FENCE;
    const solid = meshChunk(v).solid!;
    expect(solid.opaqueIndexCount).toBe(6 * 6);
    expect(solid.indices.length).toBe(12 * 6);
  });

  it('el agua solo dibuja las caras que dan al aire, y lo que está bajo el agua se ve', () => {
    const v = emptyVolume();
    for (let z = 0; z < 4; z++)
      for (let x = 0; x < 4; x++) {
        v.blocks[paddedIndex(x, 0, z)] = Block.CONCRETE_DARK;
        v.blocks[paddedIndex(x, 1, z)] = Block.WATER;
      }
    const mesh = meshChunk(v);
    // Agua: arriba + 4 lados (todo lo demás es aire en este volumen de prueba).
    expect(quads(mesh.water)).toBe(5);
    // El piso bajo el agua dibuja su cara de arriba.
    expect(mesh.solid).not.toBeNull();
  });

  it('la AO oscurece la esquina de un piso pegado a una pared', () => {
    const v = emptyVolume();
    v.blocks[paddedIndex(5, 5, 5)] = Block.DIRT;
    v.blocks[paddedIndex(6, 6, 5)] = Block.METAL; // pared arriba a la derecha del piso
    const solid = meshChunk(v).solid!;
    const aos = new Set<number>();
    for (let i = 0; i < solid.info.length; i += 4) if (solid.info[i] === Block.DIRT && solid.info[i + 1] === 2) aos.add(solid.info[i + 2]!);
    expect([...aos].sort()).toEqual([2, 3]);
  });
});
