import { BLOCK_OPAQUE, BLOCK_RENDER_KIND, RenderKind } from '@cybershoot/shared/blocks';
import { CHUNK_SIZE } from '@cybershoot/shared/constants';

// Greedy meshing de un chunk (algoritmo de 0fps.net) con luz suave por vértice y oclusión
// ambiental. Corre en el Web Worker. Dos caras vecinas se funden en un solo rectángulo solo
// si tienen el mismo bloque y exactamente la misma luz y AO en sus 4 esquinas: en zonas sin
// variación de luz (casi todo el mapa) las paredes y pisos quedan en muy pocos triángulos.

const S = CHUNK_SIZE;
/** Lado del volumen con borde de 1 voxel que recibe el mesher. */
export const PADDED = S + 2;
export const PADDED_VOLUME = PADDED * PADDED * PADDED;

/** Índice en un volumen con borde: x, y, z van de -1 a CHUNK_SIZE. */
export function paddedIndex(x: number, y: number, z: number): number {
  return ((y + 1) * PADDED + (z + 1)) * PADDED + (x + 1);
}

/** Datos de entrada: el chunk más un voxel de borde de cada vecino. */
export interface ChunkVolume {
  /** Ids de bloque. */
  blocks: Uint8Array;
  /** Luz de neones R4 G4 B4 (R en bits 8–11, G en 4–7, B en 0–3), niveles 0–15. */
  light: Uint16Array;
  /** Luz ambiental 0–15 (0 dentro de una zona oscura). */
  ambient: Uint8Array;
}

/** Caras del cubo: 0 +X, 1 −X, 2 +Y, 3 −Y, 4 +Z, 5 −Z. */
export const FACE_COUNT = 6;

export interface MeshBuffers {
  /** x, y, z locales del chunk (0–32), en voxeles. */
  positions: Uint8Array;
  /** r, g, b (luz de neones) y a (ambiente), 0–255. */
  light: Uint8Array;
  /** [id de bloque, cara 0–5, AO 0–3 (3 = sin oclusión), 0]. */
  info: Uint8Array;
  indices: Uint16Array | Uint32Array;
  /** Los primeros índices son de bloques opacos; el resto, de bloques recortados. */
  opaqueIndexCount: number;
}

export interface ChunkMesh {
  solid: MeshBuffers | null;
  water: MeshBuffers | null;
}

/** Valor por vértice empaquetado: 6 bits por canal (suma de 4 muestras ×4 / n → 0–60) + AO. */
const CHANNEL_BITS = 6;
const CHANNEL_MASK = (1 << CHANNEL_BITS) - 1;
const CHANNEL_MAX = 60;
const TO_BYTE = new Uint8Array(CHANNEL_MAX + 1).map((_, i) => Math.round((i * 255) / CHANNEL_MAX));

// Pasos en el arreglo con borde para x, y, z.
const STRIDE = [1, PADDED * PADDED, PADDED] as const;

class GrowableBytes {
  data: Uint8Array;
  length = 0;
  constructor(capacity: number) {
    this.data = new Uint8Array(capacity);
  }
  reserve(extra: number): void {
    if (this.length + extra <= this.data.length) return;
    let capacity = this.data.length * 2;
    while (capacity < this.length + extra) capacity *= 2;
    const next = new Uint8Array(capacity);
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }
  slice(): Uint8Array {
    return this.data.slice(0, this.length);
  }
}

class GrowableIndices {
  data: Uint32Array;
  length = 0;
  constructor(capacity: number) {
    this.data = new Uint32Array(capacity);
  }
  push6(a: number, b: number, c: number, d: number, e: number, f: number): void {
    if (this.length + 6 > this.data.length) {
      const next = new Uint32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const o = this.length;
    this.data[o] = a;
    this.data[o + 1] = b;
    this.data[o + 2] = c;
    this.data[o + 3] = d;
    this.data[o + 4] = e;
    this.data[o + 5] = f;
    this.length += 6;
  }
}

class MeshBuilder {
  readonly positions = new GrowableBytes(4096 * 3);
  readonly light = new GrowableBytes(4096 * 4);
  readonly info = new GrowableBytes(4096 * 4);
  readonly opaque = new GrowableIndices(4096);
  readonly cutout = new GrowableIndices(256);
  vertexCount = 0;

  addVertex(x: number, y: number, z: number, packed: number, block: number, face: number): void {
    const p = this.positions;
    p.reserve(3);
    p.data[p.length++] = x;
    p.data[p.length++] = y;
    p.data[p.length++] = z;
    const l = this.light;
    l.reserve(4);
    l.data[l.length++] = TO_BYTE[packed & CHANNEL_MASK]!;
    l.data[l.length++] = TO_BYTE[(packed >>> CHANNEL_BITS) & CHANNEL_MASK]!;
    l.data[l.length++] = TO_BYTE[(packed >>> (CHANNEL_BITS * 2)) & CHANNEL_MASK]!;
    l.data[l.length++] = TO_BYTE[(packed >>> (CHANNEL_BITS * 3)) & CHANNEL_MASK]!;
    const i = this.info;
    i.reserve(4);
    i.data[i.length++] = block;
    i.data[i.length++] = face;
    i.data[i.length++] = (packed >>> (CHANNEL_BITS * 4)) & 3;
    i.data[i.length++] = 0;
    this.vertexCount++;
  }

  finish(): MeshBuffers | null {
    const total = this.opaque.length + this.cutout.length;
    if (total === 0) return null;
    const indices = this.vertexCount <= 0xffff ? new Uint16Array(total) : new Uint32Array(total);
    indices.set(this.opaque.data.subarray(0, this.opaque.length));
    indices.set(this.cutout.data.subarray(0, this.cutout.length), this.opaque.length);
    return {
      positions: this.positions.slice(),
      light: this.light.slice(),
      info: this.info.slice(),
      indices,
      opaqueIndexCount: this.opaque.length,
    };
  }
}

// Máscaras reutilizables (el worker procesa un chunk a la vez).
const maskBlock = new Uint8Array(S * S);
const maskVertex = new Uint32Array(S * S * 4);

/** Calcula luz y AO de la esquina de una cara. `q` es la celda de aire frente a la cara. */
function cornerValue(blocks: Uint8Array, light: Uint16Array, ambient: Uint8Array, q: number, du: number, dv: number): number {
  const s1 = q + du;
  const s2 = q + dv;
  const corner = s1 + dv;
  const o1 = BLOCK_OPAQUE[blocks[s1]!]!;
  const o2 = BLOCK_OPAQUE[blocks[s2]!]!;
  const oc = BLOCK_OPAQUE[blocks[corner]!]!;
  const ao = o1 && o2 ? 0 : 3 - (o1 + o2 + oc);

  let l = light[q]!;
  let r = (l >> 8) & 15;
  let g = (l >> 4) & 15;
  let b = l & 15;
  let a = ambient[q]!;
  let n = 1;
  if (!o1) {
    l = light[s1]!;
    r += (l >> 8) & 15;
    g += (l >> 4) & 15;
    b += l & 15;
    a += ambient[s1]!;
    n++;
  }
  if (!o2) {
    l = light[s2]!;
    r += (l >> 8) & 15;
    g += (l >> 4) & 15;
    b += l & 15;
    a += ambient[s2]!;
    n++;
  }
  if (!oc && !(o1 && o2)) {
    l = light[corner]!;
    r += (l >> 8) & 15;
    g += (l >> 4) & 15;
    b += l & 15;
    a += ambient[corner]!;
    n++;
  }
  const half = n >> 1;
  return (
    (((r * 4 + half) / n) | 0) |
    ((((g * 4 + half) / n) | 0) << CHANNEL_BITS) |
    ((((b * 4 + half) / n) | 0) << (CHANNEL_BITS * 2)) |
    ((((a * 4 + half) / n) | 0) << (CHANNEL_BITS * 3)) |
    (ao << (CHANNEL_BITS * 4))
  );
}

/** Peso de una esquina para decidir por qué diagonal cortar el rectángulo. */
function cornerWeight(packed: number): number {
  return (
    ((packed >>> (CHANNEL_BITS * 4)) & 3) * 256 +
    (packed & CHANNEL_MASK) +
    ((packed >>> CHANNEL_BITS) & CHANNEL_MASK) +
    ((packed >>> (CHANNEL_BITS * 2)) & CHANNEL_MASK) +
    ((packed >>> (CHANNEL_BITS * 3)) & CHANNEL_MASK)
  );
}

function sameFace(a: number, b: number): boolean {
  if (maskBlock[a] !== maskBlock[b]) return false;
  const a4 = a * 4;
  const b4 = b * 4;
  return (
    maskVertex[a4] === maskVertex[b4] &&
    maskVertex[a4 + 1] === maskVertex[b4 + 1] &&
    maskVertex[a4 + 2] === maskVertex[b4 + 2] &&
    maskVertex[a4 + 3] === maskVertex[b4 + 3]
  );
}

export function meshChunk(volume: ChunkVolume): ChunkMesh {
  const { blocks, light, ambient } = volume;
  const solid = new MeshBuilder();
  const water = new MeshBuilder();
  const corner = [0, 0, 0];
  const quad = [0, 0, 0, 0];
  const order = [0, 0, 0, 0];

  for (let face = 0; face < FACE_COUNT; face++) {
    const a = face >> 1;
    const sign = face & 1 ? -1 : 1;
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    const sa = STRIDE[a]!;
    const su = STRIDE[u]!;
    const sv = STRIDE[v]!;
    const toNeighbor = sign * sa;
    // Desde la celda de enfrente: pasos hacia las esquinas (−u −v), (+u −v), (+u +v), (−u +v).
    const cornerU = [-su, su, su, -su];
    const cornerV = [-sv, -sv, sv, sv];

    for (let i = 0; i < S; i++) {
      // 1. Máscara de caras visibles de esta rebanada.
      let n = 0;
      for (let k = 0; k < S; k++) {
        let p = (i + 1) * sa + 1 * su + (k + 1) * sv;
        for (let j = 0; j < S; j++, n++, p += su) {
          const block = blocks[p]!;
          const kind = BLOCK_RENDER_KIND[block]!;
          if (kind === RenderKind.NONE) {
            maskBlock[n] = 0;
            continue;
          }
          const q = p + toNeighbor;
          const neighbor = blocks[q]!;
          let visible: boolean;
          if (kind === RenderKind.OPAQUE) visible = BLOCK_OPAQUE[neighbor] === 0;
          else if (kind === RenderKind.CUTOUT) visible = BLOCK_OPAQUE[neighbor] === 0 && neighbor !== block;
          else visible = BLOCK_RENDER_KIND[neighbor] === RenderKind.NONE;
          if (!visible) {
            maskBlock[n] = 0;
            continue;
          }
          maskBlock[n] = block;
          const n4 = n * 4;
          for (let c = 0; c < 4; c++) maskVertex[n4 + c] = cornerValue(blocks, light, ambient, q, cornerU[c]!, cornerV[c]!);
        }
      }

      // 2. Greedy: fundir rectángulos iguales.
      const plane = i + (sign > 0 ? 1 : 0);
      n = 0;
      for (let k = 0; k < S; k++) {
        for (let j = 0; j < S; ) {
          const block = maskBlock[n]!;
          if (block === 0) {
            j++;
            n++;
            continue;
          }
          let w = 1;
          while (j + w < S && sameFace(n, n + w)) w++;
          let h = 1;
          grow: while (k + h < S) {
            for (let t = 0; t < w; t++) if (!sameFace(n, n + h * S + t)) break grow;
            h++;
          }

          const kind = BLOCK_RENDER_KIND[block]!;
          const builder = kind === RenderKind.LIQUID ? water : solid;
          const base = builder.vertexCount;
          const n4 = n * 4;
          for (let c = 0; c < 4; c++) quad[c] = maskVertex[n4 + c]!;
          // Esquinas en orden antihorario visto desde afuera de la cara.
          if (sign > 0) {
            order[0] = 0;
            order[1] = 1;
            order[2] = 2;
            order[3] = 3;
          } else {
            order[0] = 0;
            order[1] = 3;
            order[2] = 2;
            order[3] = 1;
          }
          for (let o = 0; o < 4; o++) {
            const c = order[o]!;
            corner[a] = plane;
            corner[u] = j + (c === 1 || c === 2 ? w : 0);
            corner[v] = k + (c === 2 || c === 3 ? h : 0);
            builder.addVertex(corner[0]!, corner[1]!, corner[2]!, quad[c]!, block, face);
          }
          // Cortar por la diagonal que evita que la oscuridad de una esquina se estire.
          const flip = cornerWeight(quad[0]!) + cornerWeight(quad[2]!) < cornerWeight(quad[1]!) + cornerWeight(quad[3]!);
          const list = kind === RenderKind.CUTOUT ? builder.cutout : builder.opaque;
          if (flip) list.push6(base + 1, base + 2, base + 3, base + 1, base + 3, base);
          else list.push6(base, base + 1, base + 2, base, base + 2, base + 3);

          for (let hh = 0; hh < h; hh++) maskBlock.fill(0, n + hh * S, n + hh * S + w);
          j += w;
          n += w;
        }
      }
    }
  }

  return { solid: solid.finish(), water: water.finish() };
}
