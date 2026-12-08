import { Block } from './blocks';
import { CHUNK_SIZE } from './constants';

// Grilla voxel dispersa por chunks de 32³.
//
// - Un chunk que nunca recibió nada no existe (el aire no ocupa memoria).
// - Cada chunk guarda sus 32 capas horizontales (32 × 32) por separado. Una capa uniforme
//   (todo aire, todo tierra...) es un arreglo compartido de solo lectura; al escribir en
//   ella se copia primero (copy-on-write). Así el terreno casi plano de 1 km² cuesta unos
//   pocos MB en vez de cientos.
// - Índice dentro de una capa: (z * 32) + x. Fuera del mapa todo es aire.

const SHIFT = Math.log2(CHUNK_SIZE);
const MASK = CHUNK_SIZE - 1;
const LAYER_AREA = CHUNK_SIZE * CHUNK_SIZE;

if (!Number.isInteger(SHIFT)) throw new Error('CHUNK_SIZE debe ser potencia de 2');

/** Capas uniformes compartidas, una por id de bloque. Nunca se escriben. */
const uniformLayers: (Uint8Array | undefined)[] = [];

function uniformLayer(id: number): Uint8Array {
  let layer = uniformLayers[id];
  if (!layer) {
    layer = new Uint8Array(LAYER_AREA).fill(id);
    uniformLayers[id] = layer;
  }
  return layer;
}

export class Chunk {
  /** Capas de abajo hacia arriba; índice de celda = (z * CHUNK_SIZE) + x. */
  readonly layers: Uint8Array[] = [];
  /** 1 si la capa es propia (se puede escribir); 0 si es una capa uniforme compartida. */
  private readonly owned = new Uint8Array(CHUNK_SIZE);

  constructor() {
    const air = uniformLayer(Block.AIR);
    for (let i = 0; i < CHUNK_SIZE; i++) this.layers.push(air);
  }

  /** Devuelve la capa lista para escribir (la copia si era compartida). */
  writableLayer(ly: number): Uint8Array {
    const layer = this.layers[ly]!;
    if (this.owned[ly]) return layer;
    const copy = layer.slice();
    this.layers[ly] = copy;
    this.owned[ly] = 1;
    return copy;
  }

  /** Llena toda una capa con un id (vuelve a la capa compartida, sin memoria propia). */
  setLayerUniform(ly: number, id: number): void {
    this.layers[ly] = uniformLayer(id);
    this.owned[ly] = 0;
  }

  /** Si la capa es uniforme, su id; si no, -1. */
  layerUniformId(ly: number): number {
    const layer = this.layers[ly]!;
    if (!this.owned[ly]) return layer[0]!;
    const first = layer[0]!;
    for (let i = 1; i < LAYER_AREA; i++) if (layer[i] !== first) return -1;
    return first;
  }

  isEmpty(): boolean {
    for (let ly = 0; ly < CHUNK_SIZE; ly++) if (this.layerUniformId(ly) !== Block.AIR) return false;
    return true;
  }

  /** Bytes propios (las capas compartidas no cuentan). */
  ownedBytes(): number {
    let bytes = 0;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) if (this.owned[ly]) bytes += LAYER_AREA;
    return bytes;
  }
}

export class VoxelGrid {
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  private readonly chunksXZ: number;
  private readonly chunks: (Chunk | undefined)[];

  constructor(
    readonly sizeX: number,
    readonly sizeY: number,
    readonly sizeZ: number,
  ) {
    this.chunksX = Math.ceil(sizeX / CHUNK_SIZE);
    this.chunksY = Math.ceil(sizeY / CHUNK_SIZE);
    this.chunksZ = Math.ceil(sizeZ / CHUNK_SIZE);
    this.chunksXZ = this.chunksX * this.chunksZ;
    this.chunks = new Array<Chunk | undefined>(this.chunksXZ * this.chunksY).fill(undefined);
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sizeX && y < this.sizeY && z < this.sizeZ;
  }

  /** Índice único de un chunk (clave para el worker y el streaming). */
  chunkIndex(cx: number, cy: number, cz: number): number {
    return cx + cz * this.chunksX + cy * this.chunksXZ;
  }

  chunkCoords(index: number): { cx: number; cy: number; cz: number } {
    const cy = Math.floor(index / this.chunksXZ);
    const rest = index - cy * this.chunksXZ;
    const cz = Math.floor(rest / this.chunksX);
    return { cx: rest - cz * this.chunksX, cy, cz };
  }

  getChunkByIndex(index: number): Chunk | undefined {
    return this.chunks[index];
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.sizeX || y >= this.sizeY || z >= this.sizeZ) return Block.AIR;
    const chunk = this.chunks[(x >> SHIFT) + (z >> SHIFT) * this.chunksX + (y >> SHIFT) * this.chunksXZ];
    if (!chunk) return Block.AIR;
    return chunk.layers[y & MASK]![((z & MASK) << SHIFT) | (x & MASK)]!;
  }

  set(x: number, y: number, z: number, id: number): void {
    if (!this.inBounds(x, y, z)) return;
    const index = (x >> SHIFT) + (z >> SHIFT) * this.chunksX + (y >> SHIFT) * this.chunksXZ;
    let chunk = this.chunks[index];
    if (!chunk) {
      if (id === Block.AIR) return;
      chunk = new Chunk();
      this.chunks[index] = chunk;
    }
    const cell = ((z & MASK) << SHIFT) | (x & MASK);
    const layer = chunk.layers[y & MASK]!;
    if (layer[cell] === id) return;
    chunk.writableLayer(y & MASK)[cell] = id;
  }

  /**
   * Llena la caja [x0, x1) × [y0, y1) × [z0, z1) con `id` (se recorta al mapa).
   * Con `onlyReplace`, solo cambia las celdas que tenían ese id.
   * Las capas completas de un chunk se resuelven sin recorrer celdas.
   */
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number, onlyReplace?: number): void {
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    z0 = Math.max(0, Math.floor(z0));
    x1 = Math.min(this.sizeX, Math.floor(x1));
    y1 = Math.min(this.sizeY, Math.floor(y1));
    z1 = Math.min(this.sizeZ, Math.floor(z1));
    if (x0 >= x1 || y0 >= y1 || z0 >= z1) return;

    for (let cy = y0 >> SHIFT; cy <= (y1 - 1) >> SHIFT; cy++) {
      for (let cz = z0 >> SHIFT; cz <= (z1 - 1) >> SHIFT; cz++) {
        for (let cx = x0 >> SHIFT; cx <= (x1 - 1) >> SHIFT; cx++) {
          const index = this.chunkIndex(cx, cy, cz);
          let chunk = this.chunks[index];
          if (!chunk) {
            // Sin chunk todo es aire: escribir aire (o reemplazar algo que no sea aire) no cambia nada.
            if (id === Block.AIR || (onlyReplace !== undefined && onlyReplace !== Block.AIR)) continue;
            chunk = new Chunk();
            this.chunks[index] = chunk;
          }
          const ox = cx << SHIFT;
          const oy = cy << SHIFT;
          const oz = cz << SHIFT;
          const lx0 = Math.max(x0, ox) - ox;
          const lx1 = Math.min(x1, ox + CHUNK_SIZE) - ox;
          const ly0 = Math.max(y0, oy) - oy;
          const ly1 = Math.min(y1, oy + CHUNK_SIZE) - oy;
          const lz0 = Math.max(z0, oz) - oz;
          const lz1 = Math.min(z1, oz + CHUNK_SIZE) - oz;
          // Una capa cuenta como completa si cubre todo lo que está dentro del mapa.
          const fullLayer =
            onlyReplace === undefined &&
            lx0 === 0 &&
            lz0 === 0 &&
            lx1 >= Math.min(CHUNK_SIZE, this.sizeX - ox) &&
            lz1 >= Math.min(CHUNK_SIZE, this.sizeZ - oz);

          for (let ly = ly0; ly < ly1; ly++) {
            if (fullLayer) {
              chunk.setLayerUniform(ly, id);
              continue;
            }
            const current = chunk.layers[ly]!;
            if (onlyReplace !== undefined && chunk.layerUniformId(ly) !== -1 && current[0] !== onlyReplace) continue;
            const layer = chunk.writableLayer(ly);
            for (let lz = lz0; lz < lz1; lz++) {
              const row = lz << SHIFT;
              if (onlyReplace === undefined) {
                layer.fill(id, row + lx0, row + lx1);
              } else {
                for (let lx = lx0; lx < lx1; lx++) if (layer[row + lx] === onlyReplace) layer[row + lx] = id;
              }
            }
          }
        }
      }
    }
  }

  /**
   * Copia la caja que empieza en (x0, y0, z0) con tamaño sx × sy × sz a `out`
   * (índice ((y * sz) + z) * sx + x). Fuera del mapa: aire, salvo debajo del piso (y < 0),
   * que vale `belowFloorId`.
   */
  readBox(
    x0: number,
    y0: number,
    z0: number,
    sx: number,
    sy: number,
    sz: number,
    out: Uint8Array,
    belowFloorId: number = Block.AIR,
  ): void {
    out.fill(Block.AIR, 0, sx * sy * sz);
    if (y0 < 0 && belowFloorId !== Block.AIR) out.fill(belowFloorId, 0, Math.min(sy, -y0) * sz * sx);

    const bx0 = Math.max(0, x0);
    const by0 = Math.max(0, y0);
    const bz0 = Math.max(0, z0);
    const bx1 = Math.min(this.sizeX, x0 + sx);
    const by1 = Math.min(this.sizeY, y0 + sy);
    const bz1 = Math.min(this.sizeZ, z0 + sz);
    if (bx0 >= bx1 || by0 >= by1 || bz0 >= bz1) return;

    for (let cy = by0 >> SHIFT; cy <= (by1 - 1) >> SHIFT; cy++) {
      for (let cz = bz0 >> SHIFT; cz <= (bz1 - 1) >> SHIFT; cz++) {
        for (let cx = bx0 >> SHIFT; cx <= (bx1 - 1) >> SHIFT; cx++) {
          const chunk = this.chunks[this.chunkIndex(cx, cy, cz)];
          if (!chunk) continue;
          const ox = cx << SHIFT;
          const oy = cy << SHIFT;
          const oz = cz << SHIFT;
          const gx0 = Math.max(bx0, ox);
          const gx1 = Math.min(bx1, ox + CHUNK_SIZE);
          const gy0 = Math.max(by0, oy);
          const gy1 = Math.min(by1, oy + CHUNK_SIZE);
          const gz0 = Math.max(bz0, oz);
          const gz1 = Math.min(bz1, oz + CHUNK_SIZE);
          for (let y = gy0; y < gy1; y++) {
            const layer = chunk.layers[y - oy]!;
            for (let z = gz0; z < gz1; z++) {
              const src = ((z - oz) << SHIFT) + (gx0 - ox);
              const dst = ((y - y0) * sz + (z - z0)) * sx + (gx0 - x0);
              out.set(layer.subarray(src, src + (gx1 - gx0)), dst);
            }
          }
        }
      }
    }
  }

  /** Recorre los chunks que existen. */
  forEachChunk(callback: (chunk: Chunk, index: number) => void): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (chunk) callback(chunk, i);
    }
  }

  /** Bytes usados por las capas propias de todos los chunks. */
  ownedBytes(): number {
    let bytes = 0;
    this.forEachChunk((chunk) => (bytes += chunk.ownedBytes()));
    return bytes;
  }
}
