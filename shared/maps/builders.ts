import { Block } from '../blocks';
import type { VoxelGrid } from '../voxelGrid';

// Piezas para construir mapas por código. Todas las coordenadas en voxeles;
// las cajas son semiabiertas [x0, x1).

/** Caja maciza. */
export function box(g: VoxelGrid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number): void {
  g.fill(x0, y0, z0, x1, y1, z1, id);
}

/** Paredes de una caja (sin piso ni techo), con grosor `t`. */
export function walls(
  g: VoxelGrid,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  id: number,
  t = 1,
): void {
  g.fill(x0, y0, z0, x1, y1, z0 + t, id);
  g.fill(x0, y0, z1 - t, x1, y1, z1, id);
  g.fill(x0, y0, z0, x0 + t, y1, z1, id);
  g.fill(x1 - t, y0, z0, x1, y1, z1, id);
}

/** Recorre las columnas (x, z) de un disco de radio r (centro en el medio de la celda). */
export function forEachInDisk(cx: number, cz: number, r: number, callback: (x: number, z: number, dist: number) => void): void {
  const ri = Math.ceil(r);
  for (let z = Math.floor(cz - ri); z <= Math.ceil(cz + ri); z++) {
    for (let x = Math.floor(cx - ri); x <= Math.ceil(cx + ri); x++) {
      const dist = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (dist < r) callback(x, z, dist);
    }
  }
}

/** Cilindro vertical macizo (o anillo si rInner > 0). */
export function cylinder(
  g: VoxelGrid,
  cx: number,
  cz: number,
  r: number,
  y0: number,
  y1: number,
  id: number,
  rInner = 0,
  onlyReplace?: number,
): void {
  forEachInDisk(cx, cz, r, (x, z, dist) => {
    if (dist >= rInner) g.fill(x, y0, z, x + 1, y1, z + 1, id, onlyReplace);
  });
}

export type Dir = '+x' | '-x' | '+z' | '-z';

/**
 * Escalera maciza que sube en dirección `dir`, empezando en (x, z) sobre un piso cuya
 * primera capa de aire es `y`. Cada escalón sube 1 voxel y avanza `run` voxeles; `across`
 * es el ancho (hacia +x o +z, perpendicular a `dir`). Despeja el aire sobre cada escalón
 * hasta `clearTo` (exclusivo), útil para escaleras que bajan a través de un piso.
 */
export function stairs(
  g: VoxelGrid,
  opts: { x: number; y: number; z: number; dir: Dir; rise: number; run: number; width: number; id: number; fillFrom?: number; clearTo?: number },
): void {
  const { x, y, z, dir, rise, run, width, id } = opts;
  const fillFrom = opts.fillFrom ?? y;
  for (let k = 0; k < rise; k++) {
    const top = y + k + 1; // primera capa de aire sobre este escalón
    const a = k * run;
    let bx0: number, bx1: number, bz0: number, bz1: number;
    switch (dir) {
      case '+x':
        [bx0, bx1, bz0, bz1] = [x + a, x + a + run, z, z + width];
        break;
      case '-x':
        [bx0, bx1, bz0, bz1] = [x - a - run + 1, x - a + 1, z, z + width];
        break;
      case '+z':
        [bx0, bx1, bz0, bz1] = [x, x + width, z + a, z + a + run];
        break;
      case '-z':
        [bx0, bx1, bz0, bz1] = [x, x + width, z - a - run + 1, z - a + 1];
        break;
    }
    g.fill(bx0, fillFrom, bz0, bx1, top, bz1, id);
    if (opts.clearTo !== undefined && opts.clearTo > top) g.fill(bx0, top, bz0, bx1, opts.clearTo, bz1, Block.AIR);
  }
}

// ── Texto de neón con una fuente de voxeles de 3 × 5 ────────────────

const GLYPHS: Record<string, readonly string[]> = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['110', '101', '101', '101', '101'],
  O: ['111', '101', '101', '101', '111'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '110', '011'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '0': ['010', '101', '101', '101', '010'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '6': ['011', '100', '110', '101', '010'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['010', '101', '010', '101', '010'],
  '9': ['010', '101', '011', '001', '110'],
  '-': ['000', '000', '111', '000', '000'],
  '.': ['000', '000', '000', '000', '010'],
  '/': ['001', '001', '010', '100', '100'],
  ' ': ['000', '000', '000', '000', '000'],
};

export const GLYPH_WIDTH = 3;
export const GLYPH_HEIGHT = 5;

/** Ancho en voxeles de un texto (letras de 3 + 1 de espacio). */
export function textWidth(text: string): number {
  return text.length * (GLYPH_WIDTH + 1) - 1;
}

/** Píxeles encendidos de un texto: x hacia la derecha, y hacia arriba (0 = fila de abajo). */
export function textPixels(text: string): { x: number; y: number }[] {
  const pixels: { x: number; y: number }[] = [];
  [...text.toUpperCase()].forEach((char, i) => {
    const glyph = GLYPHS[char] ?? GLYPHS[' ']!;
    glyph.forEach((row, r) => {
      for (let c = 0; c < GLYPH_WIDTH; c++) {
        if (row[c] === '1') pixels.push({ x: i * (GLYPH_WIDTH + 1) + c, y: GLYPH_HEIGHT - 1 - r });
      }
    });
  });
  return pixels;
}

/**
 * Escribe un texto con voxeles. (x, y, z) es la esquina de abajo a la izquierda (vista por
 * quien lo lee) y `advance` la dirección en que avanzan las letras:
 * - quien mira hacia +z lee hacia -x; hacia -z lee hacia +x;
 * - quien mira hacia +x lee hacia +z; hacia -x lee hacia -z.
 * Si `center` es true, (x, z) es el centro del texto en vez de su comienzo.
 */
export function voxelText(g: VoxelGrid, text: string, x: number, y: number, z: number, advance: Dir, id: number, center = false): void {
  const width = textWidth(text);
  const shift = center ? Math.floor(width / 2) : 0;
  for (const p of textPixels(text)) {
    const along = p.x - shift;
    switch (advance) {
      case '+x':
        g.set(x + along, y + p.y, z, id);
        break;
      case '-x':
        g.set(x - along, y + p.y, z, id);
        break;
      case '+z':
        g.set(x, y + p.y, z + along, id);
        break;
      case '-z':
        g.set(x, y + p.y, z - along, id);
        break;
    }
  }
}
