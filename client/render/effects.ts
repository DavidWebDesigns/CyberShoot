import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import { hexToRgb } from './color';
import type { SceneLighting } from './sceneUniforms';
import { EFFECTS_STYLE } from './style';

// Efectos de los disparos (docs/arte.md → Efectos): trazadoras de neón finas del color del que
// dispara, chispas de triángulos y un destello al pegar en una pared, chispas de color al pegar
// en un cuerpo, y la luz del fogonazo. Todo con piezas reutilizadas (sin crear objetos al disparar).
// Los colores van directo, sin gestión de color, como el resto de los shaders del juego.

const TRACER_POOL = 32;
const FLASH_POOL = 24;
const SPARK_POOL = 320;

const ADDITIVE_VERTEX = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const ADDITIVE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  gl_FragColor = vec4(uColor * uOpacity, 1.0);
}
`;

function additiveMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: ADDITIVE_VERTEX,
    fragmentShader: ADDITIVE_FRAGMENT,
    uniforms: { uColor: { value: new Vector3(1, 1, 1) }, uOpacity: { value: 0 } },
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
    side: DoubleSide,
  });
}

interface Timed {
  mesh: Mesh;
  material: ShaderMaterial;
  lifeS: number;
  ageS: number;
}

interface Spark {
  pos: Vector3;
  vel: Vector3;
  spin: Vector3;
  ageS: number;
  lifeS: number;
  sizeM: number;
  gravity: number;
}

export interface SparkStyle {
  speed: number;
  lifeS: number;
  sizeM: number;
  gravity: number;
}

export class Effects {
  readonly root = new Group();
  private readonly tracers: Timed[] = [];
  private readonly flashes: Timed[] = [];
  private nextTracer = 0;
  private nextFlash = 0;
  private readonly sparks: InstancedMesh;
  private readonly sparkState: (Spark | null)[] = new Array<Spark | null>(SPARK_POOL).fill(null);
  private readonly sparkColor: InstancedBufferAttribute;
  private nextSpark = 0;
  private readonly matrix = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly scale = new Vector3();

  constructor(private readonly lighting: SceneLighting) {
    this.root.name = 'effects';
    // Trazadora: caja fina de 1 m que va de z = 0 a z = 1; se estira y se orienta con lookAt.
    const tracerGeometry = new BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    for (let i = 0; i < TRACER_POOL; i++) {
      const material = additiveMaterial();
      const mesh = new Mesh(tracerGeometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.tracers.push({ mesh, material, lifeS: 0, ageS: 0 });
    }
    const flashGeometry = new PlaneGeometry(1, 1);
    for (let i = 0; i < FLASH_POOL; i++) {
      const material = additiveMaterial();
      const mesh = new Mesh(flashGeometry, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.flashes.push({ mesh, material, lifeS: 0, ageS: 0 });
    }
    // Chispas: un triángulo por instancia, con su color.
    const triangle = new BufferGeometry();
    triangle.setAttribute('position', new Float32BufferAttribute([0, 0.6, 0, -0.5, -0.4, 0, 0.5, -0.4, 0], 3));
    this.sparkColor = new InstancedBufferAttribute(new Float32Array(SPARK_POOL * 3), 3);
    triangle.setAttribute('aColor', this.sparkColor);
    this.sparks = new InstancedMesh(
      triangle,
      new ShaderMaterial({
        vertexShader: /* glsl */ `
          attribute vec3 aColor;
          varying vec3 vColor;
          void main() {
            vColor = aColor;
            gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          void main() { gl_FragColor = vec4(vColor, 1.0); }
        `,
        blending: AdditiveBlending,
        depthWrite: false,
        transparent: true,
        side: DoubleSide,
      }),
      SPARK_POOL,
    );
    this.sparks.frustumCulled = false;
    this.matrix.makeScale(0, 0, 0);
    for (let i = 0; i < SPARK_POOL; i++) this.sparks.setMatrixAt(i, this.matrix);
    this.root.add(this.sparks);
  }

  /** Trazadora de `from` a `to` del color del que dispara. */
  tracer(from: Vector3, to: Vector3, colorHex: string): void {
    const length = from.distanceTo(to);
    if (length < 0.5) return;
    const t = this.tracers[this.nextTracer]!;
    this.nextTracer = (this.nextTracer + 1) % TRACER_POOL;
    t.mesh.position.copy(from);
    t.mesh.lookAt(to);
    t.mesh.scale.set(EFFECTS_STYLE.tracerWidthM, EFFECTS_STYLE.tracerWidthM, length);
    const [r, g, b] = hexToRgb(colorHex);
    (t.material.uniforms['uColor']!.value as Vector3).set(r, g, b).multiplyScalar(EFFECTS_STYLE.tracerBrightness);
    t.lifeS = EFFECTS_STYLE.tracerS;
    t.ageS = 0;
    t.mesh.visible = true;
  }

  /** Bala que pega en una pared: chispas de triángulos y un destello sobre la superficie. */
  wallImpact(point: Vector3, normal: Vector3): void {
    const f = this.flashes[this.nextFlash]!;
    this.nextFlash = (this.nextFlash + 1) % FLASH_POOL;
    f.mesh.position.copy(point).addScaledVector(normal, 0.01);
    f.mesh.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
    f.mesh.scale.setScalar(EFFECTS_STYLE.impactFlash.sizeM);
    (f.material.uniforms['uColor']!.value as Vector3).set(...hexToRgb(EFFECTS_STYLE.impactFlash.color));
    f.lifeS = EFFECTS_STYLE.impactFlash.lifeS;
    f.ageS = 0;
    f.mesh.visible = true;
    this.burst(point, normal, EFFECTS_STYLE.sparks.count, EFFECTS_STYLE.sparks.color);
  }

  /** Bala que pega en un cuerpo: chispas de su color. */
  bodyImpact(point: Vector3, from: Vector3): void {
    const back = from.clone().sub(point).normalize();
    this.burst(point, back, EFFECTS_STYLE.bodySparks.count, EFFECTS_STYLE.bodySparks.color);
  }

  /** Baja: estallido de triángulos del color de los neones del jugador, desde el torso. */
  deathBurst(feet: Vector3, colorHex: string): void {
    const style = EFFECTS_STYLE.deathBurst;
    const center = feet.clone();
    center.y += style.heightM;
    this.burst(center, new Vector3(0, 0.6, 0), style.count, colorHex, style);
  }

  /** Luz del fogonazo en el mundo: ilumina un instante alrededor de quien dispara. */
  muzzleLight(pos: Vector3): void {
    const light = EFFECTS_STYLE.muzzleLight;
    this.lighting.flash(pos, light.color, light.intensity, light.rangeM, light.durationS);
  }

  /**
   * Lluvia de triángulos de un color desde `point`, hacia `normal` (con desvío al azar). La usan
   * también las granadas (gravedad negativa = suben: vapor, llamas, brasas).
   */
  burst(point: Vector3, normal: Vector3, count: number, colorHex: string, style: SparkStyle = EFFECTS_STYLE.sparks): void {
    const [r, g, b] = hexToRgb(colorHex);
    for (let i = 0; i < count; i++) {
      const index = this.nextSpark;
      this.nextSpark = (this.nextSpark + 1) % SPARK_POOL;
      const dir = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.4).add(normal).normalize();
      this.sparkState[index] = {
        pos: point.clone().addScaledVector(normal, 0.03),
        vel: dir.multiplyScalar(style.speed * (0.4 + Math.random() * 0.8)),
        spin: new Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20),
        ageS: 0,
        lifeS: style.lifeS * (0.6 + Math.random() * 0.6),
        sizeM: style.sizeM,
        gravity: style.gravity,
      };
      const k = 1.5 + Math.random();
      this.sparkColor.setXYZ(index, r * k, g * k, b * k);
    }
    this.sparkColor.needsUpdate = true;
  }

  update(dt: number): void {
    for (const t of [...this.tracers, ...this.flashes]) {
      if (!t.mesh.visible) continue;
      t.ageS += dt;
      if (t.ageS >= t.lifeS) {
        t.mesh.visible = false;
        continue;
      }
      t.material.uniforms['uOpacity']!.value = 1 - t.ageS / t.lifeS;
    }
    let changed = false;
    for (let i = 0; i < SPARK_POOL; i++) {
      const s = this.sparkState[i];
      if (!s) continue;
      changed = true;
      s.ageS += dt;
      if (s.ageS >= s.lifeS) {
        this.sparkState[i] = null;
        this.matrix.makeScale(0, 0, 0);
        this.sparks.setMatrixAt(i, this.matrix);
        continue;
      }
      s.vel.y -= s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      const size = s.sizeM * (1 - s.ageS / s.lifeS);
      this.quat.setFromAxisAngle(this.scale.copy(s.spin).normalize(), s.spin.length() * s.ageS);
      this.matrix.compose(s.pos, this.quat, this.scale.setScalar(size));
      this.sparks.setMatrixAt(i, this.matrix);
    }
    if (changed) this.sparks.instanceMatrix.needsUpdate = true;
  }
}
