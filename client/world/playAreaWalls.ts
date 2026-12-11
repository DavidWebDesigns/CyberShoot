import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial } from 'three';
import { BLOCK_SOLID } from '@cybershoot/shared/blocks';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { Box3 } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { insideBoxes } from '@cybershoot/shared/playArea';
import { PLAY_AREA_WALL_STYLE } from '../render/style';

// Paredes del área jugable (docs/mapa.md → Áreas jugables): el borde no se ve en las paredes de
// verdad, solo donde corta un paso abierto (un portón, una puerta, un pasillo al subnivel). Ahí se
// dibuja una pared de grid translúcida, como el "borde del sistema" de la estética cyberpunk.
// La física y las balas no dependen de esto: chocan con el mundo acotado (shared/playArea.ts).

/** Un rectángulo vertical del borde, en voxeles: el plano (eje y posición) y su extensión. */
export interface BoundaryQuad {
  /** 'x' = el plano es x = `at` (se extiende en z); 'z' = el plano es z = `at` (se extiende en x). */
  axis: 'x' | 'z';
  at: number;
  /** Hacia dónde queda adentro (+1 o -1 en el eje del plano). */
  inward: 1 | -1;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/**
 * Los huecos del borde: las celdas de las caras verticales de cada caja donde adentro y afuera
 * hay aire (y afuera no es de otra caja), unidas en rectángulos.
 */
export function boundaryOpenings(world: VoxelSource, boxes: readonly Box3[]): BoundaryQuad[] {
  const open = (x: number, y: number, z: number): boolean => BLOCK_SOLID[world.get(x, y, z)] !== 1;
  const quads: BoundaryQuad[] = [];
  for (const b of boxes) {
    const height = b.max.y - b.min.y;
    const faces = [
      { axis: 'x' as const, at: b.min.x, inner: b.min.x, outer: b.min.x - 1, inward: 1 as const, u0: b.min.z, u1: b.max.z },
      { axis: 'x' as const, at: b.max.x, inner: b.max.x - 1, outer: b.max.x, inward: -1 as const, u0: b.min.z, u1: b.max.z },
      { axis: 'z' as const, at: b.min.z, inner: b.min.z, outer: b.min.z - 1, inward: 1 as const, u0: b.min.x, u1: b.max.x },
      { axis: 'z' as const, at: b.max.z, inner: b.max.z - 1, outer: b.max.z, inward: -1 as const, u0: b.min.x, u1: b.max.x },
    ];
    for (const face of faces) {
      const width = face.u1 - face.u0;
      const cells = new Uint8Array(width * height);
      for (let v = 0; v < height; v++) {
        const y = b.min.y + v;
        for (let i = 0; i < width; i++) {
          const u = face.u0 + i;
          const [ix, iz, ox, oz] = face.axis === 'x' ? [face.inner, u, face.outer, u] : [u, face.inner, u, face.outer];
          if (insideBoxes(boxes, ox, y, oz)) continue;
          if (open(ix, y, iz) && open(ox, y, oz)) cells[v * width + i] = 1;
        }
      }
      // Rectángulos: de abajo hacia arriba, cada tira horizontal crece hacia arriba mientras pueda.
      for (let v = 0; v < height; v++) {
        for (let i = 0; i < width; i++) {
          if (!cells[v * width + i]) continue;
          let w = 1;
          while (i + w < width && cells[v * width + i + w]) w++;
          let h = 1;
          grow: while (v + h < height) {
            for (let k = 0; k < w; k++) if (!cells[(v + h) * width + i + k]) break grow;
            h++;
          }
          for (let dv = 0; dv < h; dv++) cells.fill(0, (v + dv) * width + i, (v + dv) * width + i + w);
          quads.push({ axis: face.axis, at: face.at, inward: face.inward, u0: face.u0 + i, u1: face.u0 + i + w, y0: b.min.y + v, y1: b.min.y + v + h });
        }
      }
    }
  }
  return quads;
}

const VERTEX = /* glsl */ `
  attribute vec2 plane;
  varying vec2 vPlane;
  void main() {
    vPlane = plane;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uCell;
  uniform float uLine;
  uniform float uTime;
  uniform float uScan;
  varying vec2 vPlane;
  void main() {
    // Distancia (m) a la línea de la grilla más cercana.
    vec2 d = abs(fract(vPlane / uCell + 0.5) - 0.5) * uCell;
    float line = 1.0 - smoothstep(0.0, uLine, min(d.x, d.y));
    // Una franja que sube como un escáner.
    float band = fract(vPlane.y / 6.0 - uTime / uScan);
    float scan = smoothstep(0.9, 1.0, band) * 0.6;
    float alpha = uOpacity * (0.18 + line + scan);
    gl_FragColor = vec4(uColor * alpha, 1.0);
  }
`;

export class PlayAreaWalls {
  readonly root = new Group();
  private readonly material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uColor: { value: new Color(PLAY_AREA_WALL_STYLE.color) },
      uOpacity: { value: PLAY_AREA_WALL_STYLE.opacity },
      uCell: { value: PLAY_AREA_WALL_STYLE.cellM },
      uLine: { value: PLAY_AREA_WALL_STYLE.lineWidth },
      uTime: { value: 0 },
      uScan: { value: PLAY_AREA_WALL_STYLE.scanS },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  private mesh: Mesh | null = null;
  private areaKey = '';

  constructor(private readonly world: VoxelSource) {
    this.root.name = 'play-area-walls';
  }

  /** Dibuja los huecos del borde de `boxes` (null = sin área: nada). */
  setArea(boxes: readonly Box3[] | null): void {
    const key = boxes ? JSON.stringify(boxes) : '';
    if (key === this.areaKey) return;
    this.areaKey = key;
    if (this.mesh) {
      this.root.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    if (!boxes) return;
    const quads = boundaryOpenings(this.world, boxes);
    if (quads.length === 0) return;
    const V = VOXEL_SIZE_M;
    const inset = PLAY_AREA_WALL_STYLE.insetM;
    const positions: number[] = [];
    const planes: number[] = [];
    for (const q of quads) {
      const at = q.at * V + q.inward * inset;
      const corners: [number, number][] = [
        [q.u0, q.y0],
        [q.u1, q.y0],
        [q.u1, q.y1],
        [q.u0, q.y0],
        [q.u1, q.y1],
        [q.u0, q.y1],
      ];
      for (const [u, y] of corners) {
        if (q.axis === 'x') positions.push(at, y * V, u * V);
        else positions.push(u * V, y * V, at);
        planes.push(u * V, y * V);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('plane', new Float32BufferAttribute(planes, 2));
    geometry.computeBoundingSphere();
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.renderOrder = 10;
    this.root.add(this.mesh);
  }

  update(timeS: number): void {
    this.material.uniforms['uTime']!.value = timeS;
  }
}
