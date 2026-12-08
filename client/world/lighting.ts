import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import { CHUNK_SIZE, LIGHT_LEVEL_MAX } from '@cybershoot/shared/constants';
import type { Box3 } from '@cybershoot/shared/maps/mapDef';
import type { VoxelGrid } from '@cybershoot/shared/voxelGrid';

// Luz por voxel (docs/arte.md): cada celda tiene un nivel 0–15 por canal R, G y B. Se calcula
// una vez al cargar el mapa con un relleno por inundación desde las fuentes (como Minecraft):
// cada paso a una celda vecina resta 1 al nivel. Al llevar un nivel por canal, la luz de un
// neón magenta tiñe de magenta lo que tiene cerca, y dos neones distintos se mezclan.
//
// La luz no atraviesa bloques opacos ni entra a las zonas oscuras. La luz ambiental no se
// guarda: vale LIGHT_LEVEL_MAX en todo el mapa y 0 dentro de las zonas oscuras.

const SHIFT = Math.log2(CHUNK_SIZE);
const MASK = CHUNK_SIZE - 1;
const CHUNK_VOLUME = CHUNK_SIZE ** 3;

/** Empaqueta niveles 0–15 por canal en un número (R en bits 8–11, G en 4–7, B en 0–3). */
export function packLight(r: number, g: number, b: number): number {
  return (clampLevel(r) << 8) | (clampLevel(g) << 4) | clampLevel(b);
}

export function unpackLight(packed: number): { r: number; g: number; b: number } {
  return { r: (packed >> 8) & 15, g: (packed >> 4) & 15, b: packed & 15 };
}

function clampLevel(level: number): number {
  return Math.max(0, Math.min(LIGHT_LEVEL_MAX, Math.round(level)));
}

/** Niveles por canal de una luz de color `hex` con nivel `level` (el canal más fuerte = level). */
export function tintLight(hex: string, level: number): number {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const max = Math.max(r, g, b, 1);
  return packLight((level * r) / max, (level * g) / max, (level * b) / max);
}

function maxPerChannel(a: number, b: number): number {
  return Math.max(a & 0xf00, b & 0xf00) | Math.max(a & 0xf0, b & 0xf0) | Math.max(a & 0xf, b & 0xf);
}

/** Luz guardada solo en los chunks a los que llega alguna fuente. */
export class LightGrid {
  private readonly chunks: (Uint16Array | undefined)[];

  constructor(private readonly grid: VoxelGrid) {
    this.chunks = new Array<Uint16Array | undefined>(grid.chunkCount).fill(undefined);
  }

  get litChunkCount(): number {
    return this.chunks.reduce((count, chunk) => count + (chunk ? 1 : 0), 0);
  }

  get(x: number, y: number, z: number): number {
    if (!this.grid.inBounds(x, y, z)) return 0;
    const chunk = this.chunks[this.grid.chunkIndex(x >> SHIFT, y >> SHIFT, z >> SHIFT)];
    if (!chunk) return 0;
    return chunk[(((y & MASK) << SHIFT) + (z & MASK)) * CHUNK_SIZE + (x & MASK)]!;
  }

  set(x: number, y: number, z: number, value: number): void {
    if (!this.grid.inBounds(x, y, z)) return;
    const index = this.grid.chunkIndex(x >> SHIFT, y >> SHIFT, z >> SHIFT);
    let chunk = this.chunks[index];
    if (!chunk) {
      if (value === 0) return;
      chunk = new Uint16Array(CHUNK_VOLUME);
      this.chunks[index] = chunk;
    }
    chunk[(((y & MASK) << SHIFT) + (z & MASK)) * CHUNK_SIZE + (x & MASK)] = value;
  }

  /** Copia una caja a `out` (mismo orden que VoxelGrid.readBox). */
  readBox(x0: number, y0: number, z0: number, sx: number, sy: number, sz: number, out: Uint16Array): void {
    let i = 0;
    for (let y = y0; y < y0 + sy; y++)
      for (let z = z0; z < z0 + sz; z++) for (let x = x0; x < x0 + sx; x++) out[i++] = this.get(x, y, z);
  }

  /** Bytes usados por la luz. */
  bytes(): number {
    return this.litChunkCount * CHUNK_VOLUME * 2;
  }
}

/** Zonas oscuras indexadas por chunk para consultar rápido "¿esta celda está a oscuras?". */
export class DarkZoneIndex {
  private readonly byChunk: (Box3[] | undefined)[];

  constructor(
    private readonly grid: VoxelGrid,
    zones: readonly Box3[],
  ) {
    this.byChunk = new Array<Box3[] | undefined>(grid.chunkCount).fill(undefined);
    for (const zone of zones) {
      for (let cy = zone.min.y >> SHIFT; cy <= (zone.max.y - 1) >> SHIFT; cy++)
        for (let cz = zone.min.z >> SHIFT; cz <= (zone.max.z - 1) >> SHIFT; cz++)
          for (let cx = zone.min.x >> SHIFT; cx <= (zone.max.x - 1) >> SHIFT; cx++) {
            if (cx < 0 || cy < 0 || cz < 0 || cx >= grid.chunksX || cy >= grid.chunksY || cz >= grid.chunksZ) continue;
            const index = grid.chunkIndex(cx, cy, cz);
            (this.byChunk[index] ??= []).push(zone);
          }
    }
  }

  isDark(x: number, y: number, z: number): boolean {
    if (!this.grid.inBounds(x, y, z)) return false;
    const zones = this.byChunk[this.grid.chunkIndex(x >> SHIFT, y >> SHIFT, z >> SHIFT)];
    if (!zones) return false;
    for (const zone of zones) {
      if (
        x >= zone.min.x &&
        x < zone.max.x &&
        y >= zone.min.y &&
        y < zone.max.y &&
        z >= zone.min.z &&
        z < zone.max.z
      )
        return true;
    }
    return false;
  }

  /** true si alguna zona oscura toca la caja [x0, x0+sx) × ... (para saltarse el chequeo celda a celda). */
  touchesBox(x0: number, y0: number, z0: number, sx: number, sy: number, sz: number): boolean {
    for (let cy = Math.max(0, y0) >> SHIFT; cy <= Math.min(this.grid.sizeY - 1, y0 + sy - 1) >> SHIFT; cy++)
      for (let cz = Math.max(0, z0) >> SHIFT; cz <= Math.min(this.grid.sizeZ - 1, z0 + sz - 1) >> SHIFT; cz++)
        for (let cx = Math.max(0, x0) >> SHIFT; cx <= Math.min(this.grid.sizeX - 1, x0 + sx - 1) >> SHIFT; cx++)
          if (this.byChunk[this.grid.chunkIndex(cx, cy, cz)]) return true;
    return false;
  }
}

export interface LightSeed {
  x: number;
  y: number;
  z: number;
  /** Luz empaquetada con packLight. */
  value: number;
}

/**
 * Busca las fuentes de luz: los bloques con emisión (tabla por id de bloque, 0 = no emite).
 * Solo recorre las capas que no son uniformes (una capa uniforme de neón no existe en la práctica).
 */
export function findEmissiveSeeds(grid: VoxelGrid, emission: Uint16Array): LightSeed[] {
  const seeds: LightSeed[] = [];
  grid.forEachChunk((chunk, index) => {
    const { cx, cy, cz } = grid.chunkCoords(index);
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const uniform = chunk.layerUniformId(ly);
      if (uniform !== -1 && emission[uniform] === 0) continue;
      const layer = chunk.layers[ly]!;
      for (let cell = 0; cell < CHUNK_SIZE * CHUNK_SIZE; cell++) {
        const value = emission[layer[cell]!]!;
        if (value === 0) continue;
        const x = (cx << SHIFT) + (cell & MASK);
        const z = (cz << SHIFT) + (cell >> SHIFT);
        const y = (cy << SHIFT) + ly;
        if (grid.inBounds(x, y, z)) seeds.push({ x, y, z, value });
      }
    }
  });
  return seeds;
}

/** Relleno por inundación desde las fuentes. Devuelve cuántas celdas se procesaron. */
export function propagateLight(grid: VoxelGrid, light: LightGrid, dark: DarkZoneIndex, seeds: readonly LightSeed[]): number {
  if (grid.sizeX > 2048 || grid.sizeZ > 2048 || grid.sizeY > 512) throw new Error('Mapa demasiado grande para la cola de luz');
  let queue = new Int32Array(1 << 16);
  let head = 0;
  let tail = 0;
  const push = (x: number, y: number, z: number): void => {
    if (tail === queue.length) {
      if (head > queue.length / 2) {
        queue.copyWithin(0, head, tail);
        tail -= head;
        head = 0;
      } else {
        const bigger = new Int32Array(queue.length * 2);
        bigger.set(queue);
        queue = bigger;
      }
    }
    queue[tail++] = x | (z << 11) | (y << 22);
  };

  for (const seed of seeds) {
    if (dark.isDark(seed.x, seed.y, seed.z)) continue;
    const current = light.get(seed.x, seed.y, seed.z);
    const merged = maxPerChannel(current, seed.value);
    if (merged === current) continue;
    light.set(seed.x, seed.y, seed.z, merged);
    push(seed.x, seed.y, seed.z);
  }

  let processed = 0;
  while (head < tail) {
    const packed = queue[head++]!;
    const x = packed & 2047;
    const z = (packed >> 11) & 2047;
    const y = packed >> 22;
    processed++;
    const value = light.get(x, y, z);
    const r = (value >> 8) & 15;
    const g = (value >> 4) & 15;
    const b = value & 15;
    if (r <= 1 && g <= 1 && b <= 1) continue;
    const next = (Math.max(r - 1, 0) << 8) | (Math.max(g - 1, 0) << 4) | Math.max(b - 1, 0);
    for (let dir = 0; dir < 6; dir++) {
      const nx = x + (dir === 0 ? 1 : dir === 1 ? -1 : 0);
      const ny = y + (dir === 2 ? 1 : dir === 3 ? -1 : 0);
      const nz = z + (dir === 4 ? 1 : dir === 5 ? -1 : 0);
      if (!grid.inBounds(nx, ny, nz)) continue;
      if (BLOCK_OPAQUE[grid.get(nx, ny, nz)]) continue;
      if (dark.isDark(nx, ny, nz)) continue;
      const current = light.get(nx, ny, nz);
      const merged = maxPerChannel(current, next);
      if (merged === current) continue;
      light.set(nx, ny, nz, merged);
      push(nx, ny, nz);
    }
  }
  return processed;
}
