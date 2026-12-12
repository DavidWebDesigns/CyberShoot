import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, ShaderMaterial } from 'three';
import type { ZoneCircle } from '@cybershoot/shared/zone';
import { ZONE_STYLE } from './style';

// Zona que se cierra de Último en pie (docs/modos.md → "el mundo se des-renderiza", capa 1): un
// cilindro de grid rojo translúcido en el borde, con franjas horizontales que suben como un
// escáner, que se ve desde lejos (no lo tapa la niebla). El borde del próximo círculo se asoma
// tenue en blanco. Lo de afuera en wireframe lo hace el shader del mundo (worldMaterial.ts). Es
// solo dibujo: el daño lo decide el servidor con el centro y el radio.

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying float vAngle;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vAngle = atan(position.z, position.x);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uRadius;
  uniform float uCell;
  uniform float uLine;
  uniform float uScan;
  uniform float uNear;
  uniform float uFar;
  uniform float uFarOpacity;
  uniform float uBase;
  uniform float uHeight;
  uniform float uShake;
  varying vec3 vWorld;
  varying float vAngle;

  float grid(vec2 p) {
    vec2 q = abs(fract(p / uCell + 0.5) - 0.5) * uCell;
    vec2 aa = fwidth(p) * 1.2;
    vec2 l = 1.0 - smoothstep(vec2(uLine), vec2(uLine) + aa, q);
    return max(l.x, l.y);
  }

  void main() {
    // Coordenadas sobre la pared: a lo largo del borde (m) y altura.
    vec2 p = vec2(vAngle * uRadius, vWorld.y);
    // En la fase final el borde vibra: las líneas tiemblan un poco.
    p.x += sin(uTime * 37.0 + vWorld.y * 0.7) * uShake;
    float lines = grid(p);
    // Franja de escaneo que sube.
    float h = (vWorld.y - uBase) / (uHeight - uBase);
    float scan = fract(h * 4.0 - uTime / uScan);
    float band = smoothstep(0.0, 0.04, scan) * (1.0 - smoothstep(0.04, 0.14, scan));
    float fill = 0.10 + 0.9 * lines + 0.7 * band;
    // Se apaga hacia arriba y de lejos queda más tenue (pero se ve: no hay niebla).
    float top = 1.0 - smoothstep(0.55, 1.0, h);
    float dist = length(cameraPosition - vWorld);
    float near = mix(1.0, uFarOpacity, smoothstep(uNear, uFar, dist));
    float a = fill * top * near * uOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function wallMaterial(color: string, opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uColor: { value: new Color(color) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uRadius: { value: 1 },
      uCell: { value: ZONE_STYLE.cellM },
      uLine: { value: ZONE_STYLE.lineWidth },
      uScan: { value: ZONE_STYLE.scanS },
      uNear: { value: ZONE_STYLE.nearM },
      uFar: { value: ZONE_STYLE.farM },
      uFarOpacity: { value: ZONE_STYLE.farOpacity },
      uBase: { value: ZONE_STYLE.baseM },
      uHeight: { value: ZONE_STYLE.heightM },
      uShake: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
}

export class ZoneView {
  readonly root = new Group();
  private readonly wall: Mesh<CylinderGeometry, ShaderMaterial>;
  private readonly next: Mesh<CylinderGeometry, ShaderMaterial>;

  constructor() {
    // Cilindro de radio 1 y alto 1 sin tapas: se escala al radio y la altura de la pared.
    const geometry = new CylinderGeometry(1, 1, 1, ZONE_STYLE.segments, 1, true);
    geometry.translate(0, 0.5, 0);
    this.wall = new Mesh(geometry, wallMaterial(ZONE_STYLE.wall, ZONE_STYLE.wallOpacity));
    this.next = new Mesh(geometry, wallMaterial(ZONE_STYLE.next, ZONE_STYLE.nextOpacity));
    for (const mesh of [this.wall, this.next]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.root.add(mesh);
    }
    this.root.visible = false;
  }

  /**
   * El borde ahora (null = sin zona: no se dibuja nada), el próximo círculo (null en la fase
   * final) y si el borde vibra (fase final).
   */
  update(circle: ZoneCircle | null, next: ZoneCircle | null, timeS: number, final: boolean): void {
    this.root.visible = circle !== null;
    if (!circle) return;
    this.place(this.wall, circle, timeS, final ? 0.08 : 0);
    this.next.visible = next !== null && Math.abs(next.r - circle.r) > 0.5;
    if (next) this.place(this.next, next, timeS, 0);
  }

  private place(mesh: Mesh<CylinderGeometry, ShaderMaterial>, circle: ZoneCircle, timeS: number, shake: number): void {
    const height = ZONE_STYLE.heightM - ZONE_STYLE.baseM;
    mesh.position.set(circle.x, ZONE_STYLE.baseM, circle.z);
    mesh.scale.set(circle.r, height, circle.r);
    const u = mesh.material.uniforms;
    u['uTime']!.value = timeS;
    u['uRadius']!.value = circle.r;
    u['uShake']!.value = shake;
  }
}
