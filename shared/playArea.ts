import { Block } from './blocks';
import { VOXEL_SIZE_M } from './constants';
import type { Box3 } from './maps/mapDef';
import type { VoxelSource } from './physics';

// Área jugable de un modo (docs/mapa.md → Áreas jugables): los modos rápidos se juegan solo en el
// núcleo de la bodega. En vez de construir paredes en la grilla (que comparten todas las salas
// del mapa), el mundo se envuelve: fuera de las cajas del área cada voxel es un bloque BOUNDARY,
// sólido y que detiene las balas. Cliente y servidor envuelven igual su grilla, así la física, las
// balas y las granadas chocan con el borde exactamente en el mismo lugar.

/** true si el voxel (x, y, z) está dentro de alguna caja (semiabiertas: incluyen min, excluyen max). */
export function insideBoxes(boxes: readonly Box3[], x: number, y: number, z: number): boolean {
  for (const b of boxes) {
    if (x >= b.min.x && x < b.max.x && y >= b.min.y && y < b.max.y && z >= b.min.z && z < b.max.z) return true;
  }
  return false;
}

/** true si el punto (m) está dentro del área (sin área, siempre). */
export function insidePlayArea(boxes: readonly Box3[] | null, xM: number, yM: number, zM: number): boolean {
  if (!boxes) return true;
  const V = VOXEL_SIZE_M;
  return insideBoxes(boxes, Math.floor(xM / V), Math.floor(yM / V), Math.floor(zM / V));
}

/**
 * El mundo visto desde un modo: igual a `inner` dentro del área y BOUNDARY fuera. Sin área
 * (null), es `inner` tal cual. El área se puede cambiar (el cliente cambia de sala).
 */
export class BoundedWorld implements VoxelSource {
  private boxes: readonly Box3[] | null;

  constructor(
    private readonly inner: VoxelSource,
    boxes: readonly Box3[] | null = null,
  ) {
    this.boxes = boxes && boxes.length > 0 ? boxes : null;
  }

  get sizeX(): number {
    return this.inner.sizeX;
  }

  get sizeY(): number {
    return this.inner.sizeY;
  }

  get sizeZ(): number {
    return this.inner.sizeZ;
  }

  get area(): readonly Box3[] | null {
    return this.boxes;
  }

  setArea(boxes: readonly Box3[] | null): void {
    this.boxes = boxes && boxes.length > 0 ? boxes : null;
  }

  get(x: number, y: number, z: number): number {
    if (this.boxes && !insideBoxes(this.boxes, x, y, z)) return Block.BOUNDARY;
    return this.inner.get(x, y, z);
  }
}
