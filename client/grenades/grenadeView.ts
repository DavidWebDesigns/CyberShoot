import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Line,
  Matrix4,
  Mesh,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { GRENADE_MAX_LIFE_S, PHYSICS_DT, PUDDLE_SPREAD_S, SENSOR_PULSE_INTERVAL_S, SENSOR_PULSES, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { predictGrenadePath, spreadPuddle, stepGrenade, type GrenadeBody, type GrenadePath, type PuddleCell } from '@cybershoot/shared/grenades';
import type { VoxelSource } from '@cybershoot/shared/physics';
import type { BlastMessage, GrenadeMessage } from '@cybershoot/shared/protocol';
import type { Ray } from '@cybershoot/shared/raycast';
import { GRENADES, type GrenadeId } from '@cybershoot/shared/weapons';
import { hexToRgb } from '../render/color';
import type { DropModels } from '../render/dropModels';
import type { Effects, SparkStyle } from '../render/effects';
import type { SceneLighting } from '../render/sceneUniforms';
import { GRENADE_STYLE } from '../render/style';

// Las granadas en pantalla (docs/jugador-y-armas.md → Granadas, docs/arte.md → Efectos): las que
// vuelan (las simula el cliente con la misma física que el servidor: shared/grenades.ts), el arco
// con el radio de efecto al preparar, y lo que hace cada una al explotar: esfera de wireframe,
// lluvia de triángulos, luz y onda en el piso; humo de cubitos, charco violeta, fuego, pulso
// azul, pulsos rojos del sensor y escarcha. El daño y los estados los decide el servidor.

const V = VOXEL_SIZE_M;
/** Puntos del arco (uno cada 2 pasos de física: hasta ~5 s). */
const ARC_MAX_POINTS = 160;
/** El arco empieza a esta distancia de los ojos (m). */
const ARC_SKIP_M = 1.2;
/** Hasta cuándo se dibuja el arco (s de vuelo). */
const ARC_MAX_S = 4.5;
/** Una granada propia que el servidor no confirmó en este tiempo se descarta (ms). */
const LOCAL_TIMEOUT_MS = 1500;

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

function additive(colorHex: string, brightness = 1, wireframe = false): ShaderMaterial {
  const [r, g, b] = hexToRgb(colorHex);
  return new ShaderMaterial({
    vertexShader: ADDITIVE_VERTEX,
    fragmentShader: ADDITIVE_FRAGMENT,
    uniforms: { uColor: { value: new Vector3(r, g, b).multiplyScalar(brightness) }, uOpacity: { value: 1 } },
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
    side: DoubleSide,
    wireframe,
  });
}

function setOpacity(material: ShaderMaterial, value: number): void {
  material.uniforms['uOpacity']!.value = value;
}

const SPHERE = new IcosahedronGeometry(1, 1);
const FLAT_RING = new RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
const FLAT_DISK = new CircleGeometry(1, 32).rotateX(-Math.PI / 2);
const UP = new Vector3(0, 1, 0);

/** Algo que dura un rato y se anima solo. `update` devuelve false cuando terminó. */
interface Fx {
  root: Object3D;
  update(dt: number, timeS: number): boolean;
  dispose(): void;
}

/** Una esfera de wireframe que crece hasta `radius` y se apaga (explosión, pulso, escarcha). */
function expandingSphere(at: Vector3, radius: number, colorHex: string, lifeS: number): Fx {
  const material = additive(colorHex, 1.3, true);
  const mesh = new Mesh(SPHERE, material);
  mesh.position.copy(at);
  let age = 0;
  return {
    root: mesh,
    update(dt) {
      age += dt;
      const t = Math.min(1, age / lifeS);
      mesh.scale.setScalar(0.2 + (radius - 0.2) * (1 - (1 - t) ** 3));
      setOpacity(material, (1 - t) ** 1.5);
      return age < lifeS;
    },
    dispose: () => material.dispose(),
  };
}

/** Onda en el piso: un anillo plano que se abre. */
function groundWave(at: Vector3, radius: number, colorHex: string, lifeS: number): Fx {
  const material = additive(colorHex, 1.2);
  const mesh = new Mesh(FLAT_RING, material);
  mesh.position.set(at.x, at.y + 0.04, at.z);
  let age = 0;
  return {
    root: mesh,
    update(dt) {
      age += dt;
      const t = Math.min(1, age / lifeS);
      mesh.scale.setScalar(Math.max(0.01, radius * t));
      setOpacity(material, 1 - t);
      return age < lifeS;
    },
    dispose: () => material.dispose(),
  };
}

/** Disco plano que se apaga de a poco (escarcha de la criogénica). */
function groundGlow(at: Vector3, radius: number, colorHex: string, lifeS: number): Fx {
  const material = additive(colorHex, 0.5);
  const mesh = new Mesh(FLAT_DISK, material);
  mesh.position.set(at.x, at.y + 0.03, at.z);
  mesh.scale.setScalar(radius);
  let age = 0;
  return {
    root: mesh,
    update(dt) {
      age += dt;
      setOpacity(material, Math.max(0, 1 - age / lifeS) * (0.6 + 0.4 * Math.sin(age * 3)));
      return age < lifeS;
    },
    dispose: () => material.dispose(),
  };
}

/** Nube de humo: cubitos grises opacos que tapan la vista (también con visión nocturna). */
class SmokeCloud implements Fx {
  readonly root: InstancedMesh;
  private readonly cubes: { pos: Vector3; drift: Vector3; size: number; spin: Vector3 }[] = [];
  private readonly matrix = new Matrix4();
  private readonly quat = new Quaternion();
  private readonly scale = new Vector3();
  private readonly axis = new Vector3();

  constructor(
    readonly center: Vector3,
    readonly radius: number,
    private ageS: number,
    private readonly lifeS: number,
  ) {
    const style = GRENADE_STYLE.smoke;
    const [r, g, b] = hexToRgb(style.color);
    const material = new ShaderMaterial({
      vertexShader: /* glsl */ `
        varying float vShade;
        void main() {
          vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vShade = 0.55 + 0.35 * max(n.y, 0.0) + 0.1 * n.x;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vShade;
        void main() { gl_FragColor = vec4(uColor * vShade, 1.0); }
      `,
      uniforms: { uColor: { value: new Vector3(r, g, b) } },
    });
    this.root = new InstancedMesh(new BoxGeometry(1, 1, 1), material, style.cubes);
    this.root.frustumCulled = false;
    // Repartidos en una media esfera apoyada en el piso (más densa al centro).
    for (let i = 0; i < style.cubes; i++) {
      const dir = new Vector3(Math.random() * 2 - 1, Math.random() * 0.9, Math.random() * 2 - 1).normalize();
      const dist = radius * Math.cbrt(Math.random()) * 0.92;
      const pos = center.clone().addScaledVector(dir, dist);
      pos.y = Math.max(center.y + 0.3, pos.y + style.heightM * 0.4);
      const size = style.sizeM[0] + Math.random() * (style.sizeM[1] - style.sizeM[0]);
      const drift = new Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).multiplyScalar(style.driftMS);
      const spin = new Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(0.6);
      this.cubes.push({ pos, drift, size, spin });
    }
  }

  /** Cuánto llena la nube ahora (0–1): crece al principio y se va al final. */
  get fill(): number {
    const style = GRENADE_STYLE.smoke;
    return Math.max(0, Math.min(1, this.ageS / style.inS, (this.lifeS - this.ageS) / style.outS));
  }

  update(dt: number): boolean {
    this.ageS += dt;
    const fill = this.fill;
    this.cubes.forEach((c, i) => {
      c.pos.addScaledVector(c.drift, dt);
      this.axis.copy(c.spin).normalize();
      this.quat.setFromAxisAngle(this.axis, c.spin.length() * this.ageS);
      this.matrix.compose(c.pos, this.quat, this.scale.setScalar(c.size * fill));
      this.root.setMatrixAt(i, this.matrix);
    });
    this.root.instanceMatrix.needsUpdate = true;
    return this.ageS < this.lifeS;
  }

  dispose(): void {
    this.root.geometry.dispose();
    (this.root.material as ShaderMaterial).dispose();
  }
}

/** Charco venenoso o fuego del piso: celdas planas que se extienden y titilan. */
class FloorHazard implements Fx {
  readonly root: InstancedMesh;
  private readonly material: ShaderMaterial;
  private readonly matrix = new Matrix4();
  private readonly pos = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly zero = new Vector3(0, 0, 0);
  private readonly quat = new Quaternion();
  private emitAcc = 0;

  constructor(
    private readonly kind: 'poison' | 'incendiary',
    private readonly cells: readonly PuddleCell[],
    private readonly radius: number,
    private ageS: number,
    private readonly lifeS: number,
    private readonly effects: Effects,
  ) {
    const fire = kind === 'incendiary';
    const base = hexToRgb(fire ? GRENADE_STYLE.fire.color : GRENADE_STYLE.poison.color);
    const hot = hexToRgb(fire ? GRENADE_STYLE.fire.hot : GRENADE_STYLE.neon.poison);
    const brightness = fire ? GRENADE_STYLE.fire.brightness : GRENADE_STYLE.poison.brightness;
    this.material = new ShaderMaterial({
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying float vPulse;
        void main() {
          vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vPulse = 0.5 + 0.5 * sin(uTime * ${fire ? '9.0' : '2.5'} + world.x * 3.1 + world.z * 2.3);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uHot;
        uniform float uOpacity;
        varying float vPulse;
        void main() { gl_FragColor = vec4(mix(uColor, uHot, vPulse * 0.6) * uOpacity * (0.6 + 0.4 * vPulse), 1.0); }
      `,
      uniforms: {
        uColor: { value: new Vector3(...base).multiplyScalar(brightness) },
        uHot: { value: new Vector3(...hot).multiplyScalar(brightness) },
        uOpacity: { value: 1 },
        uTime: { value: 0 },
      },
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: DoubleSide,
    });
    this.root = new InstancedMesh(new PlaneGeometry(V * 0.96, V * 0.96).rotateX(-Math.PI / 2), this.material, Math.max(1, cells.length));
    this.root.frustumCulled = false;
  }

  update(dt: number, timeS: number): boolean {
    this.ageS += dt;
    const reach = this.radius * Math.min(1, this.ageS / PUDDLE_SPREAD_S);
    this.cells.forEach((c, i) => {
      this.pos.set((c.x + 0.5) * V, c.y * V + 0.03, (c.z + 0.5) * V);
      this.matrix.compose(this.pos, this.quat, c.distM <= reach ? this.one : this.zero);
      this.root.setMatrixAt(i, this.matrix);
    });
    this.root.instanceMatrix.needsUpdate = true;
    const fade = Math.min(1, (this.lifeS - this.ageS) / 1);
    this.material.uniforms['uOpacity']!.value = Math.max(0, fade);
    this.material.uniforms['uTime']!.value = timeS;
    // Vapor que sube (veneno) o llamas (fuego) desde celdas al azar ya alcanzadas.
    const fire = this.kind === 'incendiary';
    this.emitAcc += dt * (fire ? GRENADE_STYLE.fire.flamesPerS : GRENADE_STYLE.poison.vaporPerS) * fade;
    const style: SparkStyle = fire ? { speed: 1.8, lifeS: 0.6, sizeM: 0.22, gravity: -6 } : { speed: 0.5, lifeS: 1.4, sizeM: 0.1, gravity: -1.2 };
    while (this.emitAcc >= 1 && this.cells.length > 0) {
      this.emitAcc -= 1;
      const c = this.cells[Math.floor(Math.random() * this.cells.length)]!;
      if (c.distM > reach) continue;
      this.pos.set((c.x + Math.random()) * V, c.y * V + 0.05, (c.z + Math.random()) * V);
      this.effects.burst(this.pos, UP, 1, fire ? (Math.random() < 0.5 ? GRENADE_STYLE.fire.hot : GRENADE_STYLE.fire.color) : GRENADE_STYLE.neon.poison, style);
    }
    return this.ageS < this.lifeS;
  }

  dispose(): void {
    this.root.geometry.dispose();
    this.material.dispose();
  }
}

/** Una granada en vuelo (o quieta en el piso, o el sensor pegado). */
interface Flying {
  /** Id del servidor; negativo = lanzada por mí y todavía sin confirmar. */
  id: number;
  kind: GrenadeId;
  thrower: number;
  body: GrenadeBody;
  steps: number;
  armedStep: number | null;
  mesh: Group;
  neon: Mesh[];
  bornMs: number;
}

/** Una granada cerca del jugador (para el aviso del HUD). */
export interface GrenadeWarning {
  kind: GrenadeId;
  x: number;
  z: number;
}

export class GrenadeView {
  readonly root = new Group();
  private readonly flying: Flying[] = [];
  private readonly fx: Fx[] = [];
  private readonly smokes: SmokeCloud[] = [];
  /** Sensores pegados que siguen escaneando: id → dónde. */
  private readonly sensors = new Map<number, { at: Vector3; fx: Fx }>();
  private nextLocalId = -1;
  private accumulator = 0;
  private timeS = 0;
  // Arco al preparar.
  private readonly arc: Line;
  private readonly arcMaterial: ShaderMaterial;
  private readonly arcPositions: BufferAttribute;
  private readonly arcRing: Mesh;
  private readonly arcRingMaterial: ShaderMaterial;
  private arcKind: GrenadeId | null = null;

  constructor(
    private readonly world: VoxelSource,
    private readonly models: DropModels,
    private readonly effects: Effects,
    private readonly lighting: SceneLighting,
  ) {
    this.root.name = 'grenades';
    const geometry = new BufferGeometry();
    this.arcPositions = new BufferAttribute(new Float32Array(ARC_MAX_POINTS * 3), 3);
    geometry.setAttribute('position', this.arcPositions);
    this.arcMaterial = additive('#FFFFFF');
    this.arc = new Line(geometry, this.arcMaterial);
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.arcRingMaterial = additive('#FFFFFF');
    this.arcRing = new Mesh(new RingGeometry(1 - GRENADE_STYLE.ringWidthM, 1, 48).rotateX(-Math.PI / 2), this.arcRingMaterial);
    this.arcRing.visible = false;
    this.root.add(this.arc, this.arcRing);
  }

  /** Fuera de la sala (o al entrar a otra): no queda nada. */
  clear(): void {
    for (const g of this.flying) this.root.remove(g.mesh);
    this.flying.length = 0;
    for (const fx of this.fx) {
      this.root.remove(fx.root);
      fx.dispose();
    }
    this.fx.length = 0;
    this.smokes.length = 0;
    this.sensors.clear();
    this.showArc(null, 'frag');
  }

  // ── Arco al preparar ──────────────────────────────────────────────

  /** Muestra el arco de un lanzamiento desde `start` (null = lo esconde). Devuelve la trayectoria. */
  previewThrow(start: GrenadeBody | null, kind: GrenadeId): GrenadePath | null {
    if (!start) {
      this.showArc(null, kind);
      return null;
    }
    const path = predictGrenadePath(this.world, kind, start, Math.min(ARC_MAX_S, GRENADES[kind].fuseS ?? ARC_MAX_S));
    this.showArc(path, kind);
    return path;
  }

  private showArc(path: GrenadePath | null, kind: GrenadeId): void {
    this.arc.visible = path !== null;
    this.arcRing.visible = path !== null;
    if (!path) return;
    if (this.arcKind !== kind) {
      this.arcKind = kind;
      const [r, g, b] = hexToRgb(GRENADE_STYLE.neon[kind]);
      (this.arcMaterial.uniforms['uColor']!.value as Vector3).set(r, g, b).multiplyScalar(GRENADE_STYLE.arcBrightness);
      (this.arcRingMaterial.uniforms['uColor']!.value as Vector3).set(r, g, b).multiplyScalar(GRENADE_STYLE.arcBrightness);
    }
    // Desde un poco adelante de los ojos: el primer tramo, pegado a la cámara, se vería como una raya.
    const s0 = path.points[0]!;
    let first = 0;
    while (first < path.points.length - 2 && Math.hypot(path.points[first]!.x - s0.x, path.points[first]!.y - s0.y, path.points[first]!.z - s0.z) < ARC_SKIP_M) first++;
    const available = path.points.length - first;
    const count = Math.min(ARC_MAX_POINTS, available);
    // El arco sale de la mano (abajo a la derecha) y se junta con la trayectoria real: así se ve curvo.
    const flat = Math.hypot((path.points[1]?.x ?? s0.x) - s0.x, (path.points[1]?.z ?? s0.z) - s0.z) || 1;
    const fx = ((path.points[1]?.x ?? s0.x) - s0.x) / flat;
    const fz = ((path.points[1]?.z ?? s0.z) - s0.z) / flat;
    const hand = GRENADE_STYLE.arcHand;
    for (let i = 0; i < count; i++) {
      const p = path.points[first + Math.floor((i / Math.max(1, count - 1)) * (available - 1))]!;
      const blend = Math.max(0, 1 - Math.hypot(p.x - s0.x, p.z - s0.z) / hand.blendM);
      this.arcPositions.setXYZ(i, p.x - fz * hand.rightM * blend, p.y - hand.downM * blend, p.z + fx * hand.rightM * blend);
    }
    this.arcPositions.needsUpdate = true;
    this.arc.geometry.setDrawRange(0, count);
    this.arcRing.position.set(path.end.x, path.end.y + 0.05, path.end.z);
    this.arcRing.scale.setScalar(GRENADES[kind].radiusM);
    // El anillo late un poco: es el radio de efecto (si estás adentro, te alcanza).
    setOpacity(this.arcRingMaterial, 0.65 + 0.35 * Math.sin(this.timeS * 6));
  }

  // ── Granadas en vuelo ─────────────────────────────────────────────

  /** Lancé una: se dibuja ya (predicción) hasta que el servidor la confirma. */
  throwLocal(kind: GrenadeId, body: GrenadeBody, thrower: number): void {
    this.flying.push(this.createFlying(this.nextLocalId--, kind, thrower, { ...body }, 0, null));
  }

  /** El servidor avisa una granada en vuelo: si es mía, confirma la que ya dibujaba. */
  onGrenade(message: GrenadeMessage, localId: number): void {
    if (this.flying.some((g) => g.id === message.id)) return;
    const steps = Math.round(message.ageS / PHYSICS_DT);
    const armedStep = message.armedS === null ? null : Math.round(message.armedS / PHYSICS_DT);
    if (message.thrower === localId) {
      const own = this.flying.find((g) => g.id < 0 && g.kind === message.kind);
      if (own) {
        // La del servidor, adelantada hasta donde va la mía (misma física: deberían coincidir).
        const body = { ...message.body };
        let armed = armedStep;
        for (let i = steps; i < own.steps; i++) {
          stepGrenade(body, this.world, GRENADES[own.kind].sticky);
          if (GRENADES[own.kind].sticky && body.stuck && armed === null) armed = i + 1;
        }
        own.id = message.id;
        own.body = body;
        own.armedStep = armed;
        own.steps = Math.max(own.steps, steps);
        return;
      }
    }
    this.flying.push(this.createFlying(message.id, message.kind, message.thrower, { ...message.body }, steps, armedStep));
  }

  /** Explotó (o se activó): fuera la granada y el efecto de su tipo. `ageS` > 0 = al entrar a la sala. */
  onBlast(message: BlastMessage): void {
    const index = this.flying.findIndex((g) => g.id === message.id);
    if (index >= 0) {
      this.root.remove(this.flying[index]!.mesh);
      this.flying.splice(index, 1);
    }
    const at = new Vector3(message.x, message.y, message.z);
    const def = GRENADES[message.kind];
    const color = GRENADE_STYLE.neon[message.kind];
    const fresh = message.ageS <= 0;
    switch (message.kind) {
      case 'frag':
      case 'incendiary':
      case 'emp':
      case 'cryo':
      case 'flash':
        if (fresh) this.explosion(message.kind, at, def.radiusM, color, message.water);
        if (message.kind === 'incendiary' && !message.water) this.floorHazard('incendiary', at, def.radiusM, message.ageS, def.durationS);
        break;
      case 'smoke': {
        if (fresh) this.effects.burst(at, UP, 24, GRENADE_STYLE.smoke.color, { speed: 3, lifeS: 0.8, sizeM: 0.25, gravity: 1 });
        const cloud = new SmokeCloud(at, def.radiusM, message.ageS, def.durationS);
        this.addFx(cloud);
        this.smokes.push(cloud);
        break;
      }
      case 'poison':
        if (fresh) this.effects.burst(at, UP, 18, color, { speed: 3, lifeS: 0.5, sizeM: 0.06, gravity: 10 });
        if (!message.water) this.floorHazard('poison', at, def.radiusM, message.ageS, def.durationS);
        break;
      case 'sensor':
        this.sensorPulse(message.id, at, message.pulse);
        break;
    }
  }

  private explosion(kind: GrenadeId, at: Vector3, radius: number, color: string, water: boolean): void {
    const light = GRENADE_STYLE.blastLight;
    const big = kind === 'frag' || kind === 'incendiary';
    const flash = kind === 'flash';
    this.lighting.flash(at, color, flash ? light.intensity * 2 : light.intensity, flash ? light.rangeM * 1.5 : light.rangeM, light.durationS);
    this.addFx(expandingSphere(at, water ? radius * 0.5 : flash ? 1.2 : radius, color, flash ? 0.18 : GRENADE_STYLE.blastS));
    if (!flash) this.addFx(groundWave(at, radius * 1.2, color, GRENADE_STYLE.waveS));
    const shards = GRENADE_STYLE.shards;
    if (water) {
      this.effects.burst(at, UP, 30, '#BFE9FF', { speed: 6, lifeS: 0.9, sizeM: 0.08, gravity: 14 });
    } else if (big) {
      this.effects.burst(at, UP, shards.count, color, shards);
      this.effects.burst(at, UP, shards.count / 2, '#FFE3B0', { ...shards, speed: shards.speed * 0.6 });
    } else if (kind === 'emp') {
      this.effects.burst(at, UP, GRENADE_STYLE.emp.sparks, color, { speed: 9, lifeS: 0.5, sizeM: 0.07, gravity: 0 });
    } else if (kind === 'cryo') {
      this.effects.burst(at, UP, 50, GRENADE_STYLE.cryo.color, { speed: 7, lifeS: 0.9, sizeM: 0.1, gravity: 8 });
      this.addFx(groundGlow(at, radius, GRENADE_STYLE.cryo.color, GRENADE_STYLE.cryo.frostS));
    }
  }

  private floorHazard(kind: 'poison' | 'incendiary', at: Vector3, radius: number, ageS: number, lifeS: number): void {
    // Las mismas celdas que calcula el servidor (shared/grenades.ts).
    const cells = spreadPuddle(this.world, at, radius);
    if (cells.length === 0 || ageS >= lifeS) return;
    this.addFx(new FloorHazard(kind, cells, radius, ageS, lifeS, this.effects));
  }

  /** Un pulso del sensor: onda roja; el sensor queda pegado hasta después del último. */
  private sensorPulse(id: number, at: Vector3, pulse: number): void {
    const style = GRENADE_STYLE.sensor;
    const radius = GRENADES.sensor.radiusM;
    this.addFx(expandingSphere(at, radius, style.color, style.pulseS));
    this.addFx(groundWave(at, radius, style.color, style.pulseS));
    this.lighting.flash(at, style.color, 2, 8, 0.2);
    if (!this.sensors.has(id)) {
      // El sensor pegado, con su luz parpadeando, hasta un rato después del último pulso.
      const mesh = this.grenadeMesh('sensor');
      mesh.group.position.copy(at);
      let age = pulse * SENSOR_PULSE_INTERVAL_S;
      const life = (SENSOR_PULSES - 1) * SENSOR_PULSE_INTERVAL_S + style.lingerS;
      const fx: Fx = {
        root: mesh.group,
        update: (dt) => {
          age += dt;
          for (const n of mesh.neon) n.visible = Math.sin(age * Math.PI * 2 * 3) > -0.2;
          if (age >= life) this.sensors.delete(id);
          return age < life;
        },
        dispose: () => {},
      };
      this.sensors.set(id, { at, fx });
      this.addFx(fx);
    }
  }

  private addFx(fx: Fx): void {
    this.fx.push(fx);
    this.root.add(fx.root);
  }

  private grenadeMesh(kind: GrenadeId): { group: Group; neon: Mesh[] } {
    const group = new Group();
    const materials = this.models.grenadeMaterials(kind);
    const neon: Mesh[] = [];
    for (const [tone, geometry] of this.models.grenadeGeometries()) {
      const mesh = new Mesh(geometry, tone === 'neon' ? materials.neon : tone === 'metal' ? materials.body : materials.dark);
      if (tone === 'neon') neon.push(mesh);
      group.add(mesh);
    }
    group.scale.setScalar(GRENADE_STYLE.flyingScale);
    return { group, neon };
  }

  /** `body` es como está ahora (`steps` pasos después de lanzarla): el mensaje trae la granada al día. */
  private createFlying(id: number, kind: GrenadeId, thrower: number, body: GrenadeBody, steps: number, armedStep: number | null): Flying {
    const { group, neon } = this.grenadeMesh(kind);
    group.position.set(body.x, body.y, body.z);
    this.root.add(group);
    return { id, kind, thrower, body, steps, armedStep, mesh: group, neon, bornMs: performance.now() };
  }

  /** Un cuadro: física (a paso fijo), animación de lo que vuela y de los efectos. */
  update(dt: number, nowMs: number): void {
    this.timeS += dt;
    this.accumulator = Math.min(this.accumulator + dt, 0.25);
    while (this.accumulator >= PHYSICS_DT) {
      this.accumulator -= PHYSICS_DT;
      for (const g of this.flying) {
        const def = GRENADES[g.kind];
        stepGrenade(g.body, this.world, def.sticky);
        g.steps++;
        if (def.sticky && g.body.stuck && g.armedStep === null) g.armedStep = g.steps;
      }
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const g = this.flying[i]!;
      const ageS = g.steps * PHYSICS_DT;
      // Sin confirmar (el servidor la rechazó) o sin explosión que llegue (se perdió): fuera.
      if ((g.id < 0 && nowMs - g.bornMs > LOCAL_TIMEOUT_MS) || ageS > GRENADE_MAX_LIFE_S + 2) {
        this.root.remove(g.mesh);
        this.flying.splice(i, 1);
        continue;
      }
      g.mesh.position.set(g.body.x, g.body.y, g.body.z);
      if (!g.body.resting && !g.body.stuck) {
        g.mesh.rotation.x += dt * 9;
        g.mesh.rotation.z += dt * 5;
      } else {
        g.mesh.rotation.x *= 0.8;
        g.mesh.rotation.z *= 0.8;
      }
      // La franja parpadea, más rápido en el último segundo antes de explotar.
      const def = GRENADES[g.kind];
      const fuseLeft = def.fuseS === null ? Infinity : def.sticky ? (g.armedStep === null ? Infinity : def.fuseS - (g.steps - g.armedStep) * PHYSICS_DT) : def.fuseS - ageS;
      const hz = fuseLeft < 1 ? GRENADE_STYLE.blinkFastHz : GRENADE_STYLE.blinkHz;
      const on = def.fuseS === null || Math.sin(ageS * Math.PI * 2 * hz) > -0.3;
      for (const n of g.neon) n.visible = on;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const fx = this.fx[i]!;
      if (fx.update(dt, this.timeS)) continue;
      this.root.remove(fx.root);
      fx.dispose();
      this.fx.splice(i, 1);
      const smoke = this.smokes.indexOf(fx as SmokeCloud);
      if (smoke >= 0) this.smokes.splice(smoke, 1);
    }
  }

  /** Granadas que van a explotar cerca de `feet` (aviso del HUD). */
  warnings(feet: { x: number; y: number; z: number }): GrenadeWarning[] {
    const list: GrenadeWarning[] = [];
    for (const g of this.flying) {
      const reach = GRENADES[g.kind].radiusM + GRENADE_STYLE.warnMarginM;
      if (Math.hypot(g.body.x - feet.x, g.body.y - feet.y, g.body.z - feet.z) < reach) list.push({ kind: g.kind, x: g.body.x, z: g.body.z });
    }
    return list;
  }

  /** Cuánto humo hay en `eye` (0–1): con la cámara dentro de una nube, la vista se tapa. */
  smokeAt(eye: Vector3): number {
    let amount = 0;
    for (const cloud of this.smokes) {
      const dx = eye.x - cloud.center.x;
      const dy = (eye.y - cloud.center.y - GRENADE_STYLE.smoke.heightM * 0.5) * 1.3;
      const dz = eye.z - cloud.center.z;
      const inside = 1 - Math.hypot(dx, dy, dz) / (cloud.radius * 0.95);
      amount = Math.max(amount, Math.min(1, Math.max(0, inside) * 2.2) * cloud.fill);
    }
    return amount;
  }

  /** ¿Hay humo entre el ojo y un punto a `distM` en esa dirección? (ayudas de puntería táctiles). */
  smokeBlocks(ray: Ray, distM: number): boolean {
    for (const { center, radius, fill } of this.smokes) {
      if (fill < 0.3) continue;
      const along = (center.x - ray.ox) * ray.dx + (center.y - ray.oy) * ray.dy + (center.z - ray.oz) * ray.dz;
      const t = Math.min(distM, Math.max(0, along));
      if (Math.hypot(ray.ox + ray.dx * t - center.x, ray.oy + ray.dy * t - center.y, ray.oz + ray.dz * t - center.z) < radius * 0.8) return true;
    }
    return false;
  }

  /** Estado para pruebas en desarrollo. */
  debugState(): { flying: { id: number; kind: GrenadeId; x: number; y: number; z: number; resting: boolean }[]; effects: number; smokes: number } {
    return {
      flying: this.flying.map((g) => ({ id: g.id, kind: g.kind, x: g.body.x, y: g.body.y, z: g.body.z, resting: g.body.resting })),
      effects: this.fx.length,
      smokes: this.smokes.length,
    };
  }
}
