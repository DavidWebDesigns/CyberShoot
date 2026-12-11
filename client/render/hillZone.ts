import { AdditiveBlending, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';
import { BLOCK_SOLID } from '@cybershoot/shared/blocks';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { hillCenter } from '@cybershoot/shared/hill';
import type { HillZone } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { HILL_STYLE } from './style';

// La zona de Rey de la Colina en el mundo (docs/arte.md → Efectos; docs/modos.md): un cuadro
// holográfico en el piso (grilla y borde brillante), un borde bajo que sube alrededor y una
// columna de luz en el centro hasta el techo. Todo aditivo, sin escribir profundidad y sin niebla:
// se ve desde lejos y no tapa a nadie. Solo dibuja: quién está dentro lo decide el servidor.

/** Alto (m) de la columna sobre el centro de la zona: hasta el primer sólido de arriba, o el tope. */
export function columnHeightM(world: VoxelSource, zone: HillZone): number {
  const V = VOXEL_SIZE_M;
  const cx = Math.floor((zone.box.min.x + zone.box.max.x) / 2);
  const cz = Math.floor((zone.box.min.z + zone.box.max.z) / 2);
  const maxVoxels = Math.ceil(HILL_STYLE.columnMaxM / V);
  for (let dy = 1; dy <= maxVoxels; dy++) {
    const y = zone.box.min.y + dy;
    if (y >= world.sizeY) return dy * V;
    if (BLOCK_SOLID[world.get(cx, y, cz)] === 1) return dy * V;
  }
  return HILL_STYLE.columnMaxM;
}

const FLOOR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform vec2 uSize;
  uniform float uCell;
  uniform float uLine;
  uniform float uBorder;
  uniform float uTime;
  uniform float uScan;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * uSize;
    // Grilla cada uCell (m) y borde brillante.
    vec2 d = abs(fract(p / uCell + 0.5) - 0.5) * uCell;
    float line = 1.0 - smoothstep(0.0, uLine, min(d.x, d.y));
    float edge = min(min(p.x, uSize.x - p.x), min(p.y, uSize.y - p.y));
    float border = 1.0 - smoothstep(0.0, uBorder, edge);
    // Un pulso que va del centro hacia el borde.
    vec2 c = (vUv - 0.5) * 2.0;
    float r = max(abs(c.x), abs(c.y));
    float pulse = smoothstep(0.85, 1.0, fract(r - uTime / uScan)) * 0.5;
    float alpha = uOpacity * (0.12 + line * 0.55 + border * 1.4 + pulse);
    gl_FragColor = vec4(uColor * alpha, 1.0);
  }
`;

const RISE_VERTEX = /* glsl */ `
  attribute float rise;
  varying float vRise;
  varying float vHeight;
  uniform float uHeight;
  void main() {
    vRise = rise;
    vHeight = rise * uHeight;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Borde y columna: más fuerte abajo, se apaga hacia arriba, con franjas que suben. */
const RISE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uScan;
  varying float vRise;
  varying float vHeight;
  void main() {
    float fade = pow(1.0 - vRise, 1.6);
    float band = smoothstep(0.8, 1.0, fract(vHeight / 3.0 - uTime / uScan)) * 0.6;
    float alpha = uOpacity * (fade * 0.9 + band * (1.0 - vRise));
    gl_FragColor = vec4(uColor * alpha, 1.0);
  }
`;

/** Una zona dibujada: cuadro en el piso, borde que sube y columna de luz. */
export class HillZoneView {
  readonly root = new Group();
  private readonly color = { value: new Color(HILL_STYLE.neutral) };
  private readonly time = { value: 0 };
  private readonly scan = { value: HILL_STYLE.scanS };
  private readonly floorMaterial: ShaderMaterial;
  private readonly rimMaterial: ShaderMaterial;
  private readonly columnMaterial: ShaderMaterial;
  private readonly column: Mesh;
  private floor: Mesh | null = null;
  private rim: Mesh | null = null;
  private zoneId: string | null = null;

  constructor(private readonly world: VoxelSource) {
    this.root.name = 'hill-zone';
    this.root.visible = false;
    const common = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false } as const;
    this.floorMaterial = new ShaderMaterial({
      ...common,
      vertexShader: FLOOR_VERTEX,
      fragmentShader: FLOOR_FRAGMENT,
      uniforms: {
        uColor: this.color,
        uOpacity: { value: 0 },
        uSize: { value: new Vector2(1, 1) },
        uCell: { value: HILL_STYLE.cellM },
        uLine: { value: HILL_STYLE.lineWidth },
        uBorder: { value: HILL_STYLE.borderM },
        uTime: this.time,
        uScan: this.scan,
      },
    });
    const rise = (height: number): ShaderMaterial =>
      new ShaderMaterial({
        ...common,
        vertexShader: RISE_VERTEX,
        fragmentShader: RISE_FRAGMENT,
        uniforms: { uColor: this.color, uOpacity: { value: 0 }, uTime: this.time, uScan: this.scan, uHeight: { value: height } },
      });
    this.rimMaterial = rise(HILL_STYLE.rimHeightM);
    this.columnMaterial = rise(1);
    // Columna: cilindro abierto de alto 1 con la base en 0; se estira en y al alto de cada zona.
    const columnGeometry = new CylinderGeometry(HILL_STYLE.columnRadiusM, HILL_STYLE.columnRadiusM, 1, 24, 1, true);
    columnGeometry.translate(0, 0.5, 0);
    const riseAttr: number[] = [];
    const pos = columnGeometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) riseAttr.push(pos.getY(i));
    columnGeometry.setAttribute('rise', new Float32BufferAttribute(riseAttr, 1));
    this.column = new Mesh(columnGeometry, this.columnMaterial);
    this.column.renderOrder = 11;
    this.column.frustumCulled = false;
    this.root.add(this.column);
  }

  /** Pone el dibujo en la zona (null = no se ve). */
  setZone(zone: HillZone | null): void {
    if (!zone) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    if (zone.id === this.zoneId) return;
    this.zoneId = zone.id;
    const V = VOXEL_SIZE_M;
    const { min, max } = zone.box;
    const width = (max.x - min.x) * V;
    const depth = (max.z - min.z) * V;
    const center = hillCenter(zone);
    const y = center.y + HILL_STYLE.liftM;

    if (this.floor) {
      this.root.remove(this.floor);
      this.floor.geometry.dispose();
    }
    const floorGeometry = new PlaneGeometry(width, depth);
    floorGeometry.rotateX(-Math.PI / 2);
    this.floor = new Mesh(floorGeometry, this.floorMaterial);
    this.floor.position.set(center.x, y, center.z);
    this.floor.renderOrder = 11;
    (this.floorMaterial.uniforms['uSize']!.value as Vector2).set(width, depth);
    this.root.add(this.floor);

    if (this.rim) {
      this.root.remove(this.rim);
      this.rim.geometry.dispose();
    }
    this.rim = new Mesh(rimGeometry(min.x * V, min.z * V, max.x * V, max.z * V, y, HILL_STYLE.rimHeightM), this.rimMaterial);
    this.rim.renderOrder = 11;
    this.root.add(this.rim);

    const height = columnHeightM(this.world, zone);
    this.column.position.set(center.x, y, center.z);
    this.column.scale.set(1, height, 1);
    this.columnMaterial.uniforms['uHeight']!.value = height;
  }

  /** Color y brillo (0–1) de este cuadro. */
  setLook(color: string, intensity: number): void {
    this.color.value.set(color);
    this.floorMaterial.uniforms['uOpacity']!.value = HILL_STYLE.floorOpacity * intensity;
    this.rimMaterial.uniforms['uOpacity']!.value = intensity;
    this.columnMaterial.uniforms['uOpacity']!.value = HILL_STYLE.columnOpacity * intensity;
  }

  update(timeS: number): void {
    this.time.value = timeS;
  }
}

/** Las cuatro caras del borde que sube alrededor de la zona (m), con `rise` de 0 abajo a 1 arriba. */
function rimGeometry(x0: number, z0: number, x1: number, z1: number, y: number, height: number): BufferGeometry {
  const corners: [number, number][] = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  const positions: number[] = [];
  const rise: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!;
    const [bx, bz] = corners[(i + 1) % 4]!;
    const quad: [number, number, number][] = [
      [ax, az, 0],
      [bx, bz, 0],
      [bx, bz, 1],
      [ax, az, 0],
      [bx, bz, 1],
      [ax, az, 1],
    ];
    for (const [x, z, r] of quad) {
      positions.push(x, y + r * height, z);
      rise.push(r);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('rise', new Float32BufferAttribute(rise, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
