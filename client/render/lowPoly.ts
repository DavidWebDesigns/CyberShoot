import { BoxGeometry, BufferAttribute, Euler, ExtrudeGeometry, Matrix4, Quaternion, Shape, Vector2, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Piezas low poly para el maniquí de prueba y las armas en primera persona (los modelos de
// Blender llegan en la fase 13): cajas y prismas (un perfil 2D extruido), siempre con caras
// planas. Un prisma de N puntas cuesta 4N - 4 triángulos (una caja, 12): un perfil de 4 puntas
// da una silueta en ángulo al mismo costo que una caja. Cada pieza guarda su centro (`at`) en
// el atributo `aCenter`, que usa el contorno de casco invertido para inflarla desde su centro
// (pensado para cajas: los prismas no se usan con contorno).

export interface BoxPart {
  /** Tamaño (m). */
  size: [number, number, number];
  /** Centro (m). */
  at: [number, number, number];
  /** Giro en grados (x, y, z). */
  rotDeg?: [number, number, number];
}

export interface PrismPart {
  /**
   * Perfil (m), relativo a `at`: puntos (z, y) si se extruye a lo ancho (`axis` x, un perfil de
   * costado), o (x, y) si se extruye a lo largo (`axis` z, un corte: cañones y tubos).
   */
  profile: readonly (readonly [number, number])[];
  /** Grosor de la extrusión (m), centrado en `at`. */
  depth: number;
  axis: 'x' | 'z';
  at: [number, number, number];
  rotDeg?: [number, number, number];
}

export type Part = BoxPart | PrismPart;

const DEG = Math.PI / 180;

function prismGeometry(part: PrismPart): BufferGeometry {
  // De costado: el perfil (z, y) se dibuja como (-z, y) y al girar 90° en y queda en su lugar.
  const flip = part.axis === 'x' ? -1 : 1;
  const shape = new Shape(part.profile.map(([u, v]) => new Vector2(u * flip, v)));
  const geometry = new ExtrudeGeometry(shape, { depth: part.depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geometry.translate(0, 0, -part.depth / 2);
  if (part.axis === 'x') geometry.rotateY(Math.PI / 2);
  return geometry;
}

function partGeometry(part: Part): BufferGeometry {
  // Sin índice: cada triángulo con sus propios vértices (caras planas, y se pueden unir cajas y prismas).
  const geometry = 'size' in part ? new BoxGeometry(...part.size).toNonIndexed() : prismGeometry(part);
  const [rx, ry, rz] = part.rotDeg ?? [0, 0, 0];
  const matrix = new Matrix4().compose(
    new Vector3(...part.at),
    new Quaternion().setFromEuler(new Euler(rx * DEG, ry * DEG, rz * DEG)),
    new Vector3(1, 1, 1),
  );
  geometry.applyMatrix4(matrix);
  const count = geometry.getAttribute('position').count;
  const centers = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) centers.set(part.at, i * 3);
  geometry.setAttribute('aCenter', new BufferAttribute(centers, 3));
  geometry.deleteAttribute('uv');
  geometry.clearGroups();
  return geometry;
}

/** Une varias piezas en una sola geometría (un solo draw call por material). */
export function buildParts(parts: readonly Part[]): BufferGeometry {
  const merged = mergeGeometries(parts.map(partGeometry));
  if (!merged) throw new Error('no se pudieron unir las piezas');
  return merged;
}

/** Triángulos de una geometría hecha con buildParts. */
export function triangleCount(geometry: BufferGeometry): number {
  return geometry.getAttribute('position').count / 3;
}
