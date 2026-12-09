import { VOXEL_SIZE_M } from './constants';
import type { VoxelSource } from './physics';

// Rayos contra la grilla de voxeles y contra cajas: los usan las balas (hitscan), y en el
// cliente la mira y el encandilamiento de la visión nocturna. Todo en metros salvo las celdas.

export interface Ray {
  /** Origen (m). */
  ox: number;
  oy: number;
  oz: number;
  /** Dirección (vector unitario). */
  dx: number;
  dy: number;
  dz: number;
}

export interface VoxelHit {
  /** Distancia desde el origen hasta la cara que tocó (m). */
  distanceM: number;
  /** Celda que tocó (voxeles). */
  x: number;
  y: number;
  z: number;
  /** Normal de la cara que tocó (un eje: -1, 0 o 1). */
  nx: number;
  ny: number;
  nz: number;
  block: number;
}

const V = VOXEL_SIZE_M;

/**
 * Recorre las celdas que cruza el rayo (algoritmo de Amanatides y Woo) hasta `maxM` y devuelve
 * la primera cuyo bloque marca `stops` (tabla por id de bloque). Fuera del mapa no hay nada.
 */
export function raycastVoxels(world: VoxelSource, ray: Ray, maxM: number, stops: Uint8Array): VoxelHit | null {
  const ox = ray.ox / V;
  const oy = ray.oy / V;
  const oz = ray.oz / V;
  const { dx, dy, dz } = ray;
  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  // Distancia (en voxeles a lo largo del rayo) para cruzar una celda en cada eje, y hasta el primer borde.
  const deltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const deltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? x + 1 - ox : ox - x) * deltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? y + 1 - oy : oy - y) * deltaY : Infinity;
  let tMaxZ = dz !== 0 ? (dz > 0 ? z + 1 - oz : oz - z) * deltaZ : Infinity;
  const maxT = maxM / V;
  let t = 0;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  while (t <= maxT) {
    if (x >= 0 && y >= 0 && z >= 0 && x < world.sizeX && y < world.sizeY && z < world.sizeZ) {
      const block = world.get(x, y, z);
      if (stops[block]) return { distanceM: t * V, x, y, z, nx, ny, nz, block };
    } else if ((x < 0 && stepX < 0) || (z < 0 && stepZ < 0) || (y < 0 && stepY < 0)) {
      return null; // salió del mapa y se aleja
    } else if ((x >= world.sizeX && stepX > 0) || (z >= world.sizeZ && stepZ > 0) || (y >= world.sizeY && stepY > 0)) {
      return null;
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += deltaX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += deltaY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += deltaZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
  }
  return null;
}

/** Caja alineada a los ejes, en metros. */
export interface Aabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** Distancia (m) a la que el rayo entra en la caja, o null si no la toca. Desde adentro, 0. */
export function rayAabb(ray: Ray, box: Aabb, maxM = Infinity): number | null {
  let tMin = 0;
  let tMax = maxM;
  const axes: [number, number, number, number][] = [
    [ray.ox, ray.dx, box.minX, box.maxX],
    [ray.oy, ray.dy, box.minY, box.maxY],
    [ray.oz, ray.dz, box.minZ, box.maxZ],
  ];
  for (const [o, d, min, max] of axes) {
    if (Math.abs(d) < 1e-12) {
      if (o < min || o > max) return null;
      continue;
    }
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/**
 * Caja orientada: centro, mitad del tamaño en cada eje propio y los tres ejes propios
 * (vectores unitarios perpendiculares, en coordenadas del mundo).
 */
export interface Obb {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  /** Eje x propio. */
  ux: number;
  uy: number;
  uz: number;
  /** Eje y propio. */
  vx: number;
  vy: number;
  vz: number;
  /** Eje z propio. */
  wx: number;
  wy: number;
  wz: number;
}

/** Distancia hasta donde el rayo entra en la caja orientada (0 si sale de adentro), o null. */
export function rayObb(ray: Ray, box: Obb, maxM = Infinity): number | null {
  // Se pasa el rayo a los ejes de la caja (girar no cambia las distancias) y queda una caja alineada.
  const px = ray.ox - box.cx;
  const py = ray.oy - box.cy;
  const pz = ray.oz - box.cz;
  const local: Ray = {
    ox: px * box.ux + py * box.uy + pz * box.uz,
    oy: px * box.vx + py * box.vy + pz * box.vz,
    oz: px * box.wx + py * box.wy + pz * box.wz,
    dx: ray.dx * box.ux + ray.dy * box.uy + ray.dz * box.uz,
    dy: ray.dx * box.vx + ray.dy * box.vy + ray.dz * box.vz,
    dz: ray.dx * box.wx + ray.dy * box.wy + ray.dz * box.wz,
  };
  return rayAabb(local, { minX: -box.hx, minY: -box.hy, minZ: -box.hz, maxX: box.hx, maxY: box.hy, maxZ: box.hz }, maxM);
}
