import { AdditiveBlending, DoubleSide, Group, MathUtils, Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3 } from 'three';
import { WEAPONS, type WeaponId } from '@cybershoot/shared/weapons';
import { setActorUniform, type ActorMaterials } from './actorMaterial';
import { GUN_MODELS, movingPieces, type GunModel, type GunTone, type MovingKind, type PieceSet } from './gunModels';
import { buildParts } from './lowPoly';
import { WEAPON_STYLE } from './style';

// Arma en primera persona (modelos en gunModels.ts; los de Blender llegan en la fase 13),
// dibujada en su propia escena con su propia cámara encima del mundo, así nunca se mete
// dentro de las paredes. Se anima con el paso, la respiración, el giro de la mira, el
// retroceso, la recarga y el cambio de arma, y con sus piezas: la corredera o la manija de
// carga van atrás en cada disparo (la de la pistola queda abierta con el cargador vacío), el
// gatillo se aprieta, la escopeta bombea, el cerrojo del francotirador sube y va atrás, el
// cargador sale y entra otro y la escopeta mete cartuchos de a uno. Con el visor se esconde.

/** Cadera: dónde va el arma sin apuntar (espacio de la cámara del arma). */
const HIP = new Vector3(0.2, -0.215, -0.5);
/** Resortes del retroceso (rigidez, 1/s²) y cuánto patea cada disparo. */
const KICK_SPRING = 260;
const KICK_BACK_M = 0.045;
const KICK_UP_RAD = 0.09;
/** Balanceo al caminar y retraso al girar. */
const BOB_X_M = 0.012;
const BOB_Y_M = 0.009;
const SWAY_PER_RAD = 0.35;
const SWAY_MAX_RAD = 0.08;
const SWAY_RETURN = 10;
/** Respiración quieto: altura (m) y giro (rad), y sus ritmos (rad/s). */
const BREATH_Y_M = 0.0015;
const BREATH_ROLL_RAD = 0.006;
const BREATH_RATE = 1.8;
/** Piezas: el gatillo vuelve en este tiempo (s) y gira tanto (rad); la corredera hace su ida y vuelta en a lo sumo esto (s). */
const TRIGGER_S = 0.07;
const TRIGGER_RAD = 0.45;
const SLIDE_CYCLE_S = 0.09;
/** Escopeta: el bombeo empieza tras el disparo y dura (s). Francotirador: el cerrojo, igual. */
const PUMP_DELAY_S = 0.12;
const PUMP_S = 0.42;
const BOLT_DELAY_S = 0.18;
const BOLT_S = 0.85;
/** Cartuchos que mete la escopeta durante la recarga (la animación; el juego carga todo junto). */
const SHELL_INSERTS = 4;

const smooth = (u: number): number => {
  const x = MathUtils.clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};
/** Ida rápida y vuelta más lenta: 0 → 1 → 0 mientras u va de 0 a 1. */
const kickBack = (u: number): number => (u < 0 || u > 1 ? 0 : u < 0.3 ? u / 0.3 : 1 - smooth((u - 0.3) / 0.7));
/** Ida y vuelta pareja: 0 → 1 → 0 mientras u va de 0 a 1. */
const there = (u: number): number => (u < 0 || u > 1 ? 0 : Math.sin(u * Math.PI));
/** u de 0 a 1 mientras x va de a a b (fuera de eso, menos de 0 o más de 1). */
const span = (x: number, a: number, b: number): number => (x - a) / (b - a);

/** Un arma armada: su grupo, sus piezas móviles y su neón. */
interface GunRig {
  root: Group;
  parts: Partial<Record<MovingKind, Group>>;
  neon: ShaderMaterial | null;
}

export interface ViewmodelState {
  weapon: WeaponId;
  /** 0 = cadera, 1 = a la cara. */
  aim: number;
  /** Visor del francotirador puesto: el arma se esconde. */
  scoped: boolean;
  /** 0–1 mientras recarga; -1 si no. */
  reload: number;
  /** 0–1 mientras saca el arma; -1 si no. */
  draw: number;
  /** Disparos en este cuadro. */
  shots: number;
  /** El cargador está vacío (la corredera de la pistola queda abierta; al recargar se arma el arma). */
  empty: boolean;
  bob: { phase: number; amount: number };
  /** Hacia dónde mira el jugador (rad), para el retraso al girar. */
  yaw: number;
  pitch: number;
  /** Luz ambiental donde está el jugador (0 en zona oscura). */
  light: number;
}

export class Viewmodel {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  private readonly holder = new Group();
  private readonly rigs = new Map<WeaponId, GunRig>();
  private readonly lit: ShaderMaterial[] = [];
  private readonly flash: Mesh;
  private readonly flashMaterial: ShaderMaterial;
  private current: WeaponId | null = null;
  private kick = 0;
  private kickSpeed = 0;
  private flashS = 0;
  private selfLight = 0;
  private glow = 0;
  private sinceShotS = Infinity;
  private timeS = 0;
  private swayYaw = 0;
  private swayPitch = 0;
  private lastYaw: number | null = null;
  private lastPitch = 0;
  /** Herramienta de desarrollo: muestra el arma de costado, centrada, para revisar el modelo. */
  inspect = false;

  constructor(materials: ActorMaterials, aspect: number) {
    this.camera = new PerspectiveCamera(WEAPON_STYLE.viewmodelFov, aspect, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.holder);
    for (const [id, model] of Object.entries(GUN_MODELS) as [WeaponId, GunModel][]) {
      const tones: Record<GunTone, ShaderMaterial> = {
        metal: materials.create({ color: WEAPON_STYLE.metal, viewmodel: true }),
        light: materials.create({ color: WEAPON_STYLE.metalLight, viewmodel: true }),
        dark: materials.create({ color: WEAPON_STYLE.dark, viewmodel: true }),
        neon: materials.create({ color: WEAPON_STYLE.neon[id], emissive: 1, viewmodel: true }),
      };
      this.lit.push(tones.metal, tones.light, tones.dark);
      const root = new Group();
      root.name = `viewmodel-${id}`;
      addPieces(root, model.body, tones, [0, 0, 0]);
      const parts: GunRig['parts'] = {};
      for (const [kind, piece] of movingPieces(model)) {
        const group = new Group();
        group.name = kind;
        group.position.set(...piece.pivot);
        addPieces(group, piece.parts, tones, piece.pivot);
        root.add(group);
        parts[kind] = group;
      }
      root.visible = false;
      this.holder.add(root);
      this.rigs.set(id, { root, parts, neon: tones.neon });
    }
    // Fogonazo: dos planos cruzados que brillan un instante en la boca del cañón.
    this.flashMaterial = new ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uOpacity;
        void main() {
          vec2 p = abs(vUv - 0.5) * 2.0;
          // Estrella de 4 puntas con centro blanco.
          float star = max(0.0, 1.0 - (p.x * 4.0 + p.y) ) + max(0.0, 1.0 - (p.y * 4.0 + p.x));
          float core = max(0.0, 1.0 - length(p) * 1.6);
          vec3 color = vec3(1.0, 0.82, 0.55) * star + vec3(1.0) * core;
          gl_FragColor = vec4(color * uOpacity * 2.0, 1.0);
        }
      `,
      uniforms: { uOpacity: { value: 0 } },
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: DoubleSide,
    });
    const plane = new PlaneGeometry(0.16, 0.16);
    this.flash = new Mesh(plane, this.flashMaterial);
    this.flash.add(new Mesh(plane, this.flashMaterial).rotateY(Math.PI / 2));
    this.flash.visible = false;
    this.holder.add(this.flash);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, s: ViewmodelState): void {
    if (s.weapon !== this.current) {
      if (this.current) this.rigs.get(this.current)!.root.visible = false;
      this.rigs.get(s.weapon)!.root.visible = true;
      this.current = s.weapon;
      this.sinceShotS = Infinity;
    }
    const model = GUN_MODELS[s.weapon];
    const rig = this.rigs.get(s.weapon)!;
    this.timeS += dt;

    // Retroceso: un resorte que patea hacia atrás y hacia arriba con cada disparo.
    if (s.shots > 0) {
      this.kickSpeed += s.shots * 9;
      this.flashS = 0.05;
      this.selfLight = 1.6;
      this.glow = 1;
      this.sinceShotS = 0;
      this.flash.rotation.z = Math.random() * Math.PI;
      this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
    } else {
      this.sinceShotS += dt;
    }
    const k = KICK_SPRING;
    this.kickSpeed += (-k * this.kick - 2 * Math.sqrt(k) * this.kickSpeed) * dt;
    this.kick = Math.max(-0.2, Math.min(1.5, this.kick + this.kickSpeed * dt));

    // Retraso al girar: el arma se queda un poco atrás y vuelve.
    if (this.lastYaw !== null) {
      this.swayYaw = MathUtils.clamp(this.swayYaw + (s.yaw - this.lastYaw) * SWAY_PER_RAD, -SWAY_MAX_RAD, SWAY_MAX_RAD);
      this.swayPitch = MathUtils.clamp(this.swayPitch + (s.pitch - this.lastPitch) * SWAY_PER_RAD, -SWAY_MAX_RAD, SWAY_MAX_RAD);
    }
    this.lastYaw = s.yaw;
    this.lastPitch = s.pitch;
    const back = Math.exp(-SWAY_RETURN * dt);
    this.swayYaw *= back;
    this.swayPitch *= back;

    const pump = this.animateParts(rig, model, s);

    // Apuntar: la línea de mira de cada arma queda justo en el centro de la pantalla.
    const aim = s.aim * s.aim * (3 - 2 * s.aim);
    const pos = new Vector3().lerpVectors(HIP, new Vector3(0, -model.sight.y, -model.sight.z), aim);
    const bobScale = 1 - aim * 0.8;
    pos.x += Math.sin(s.bob.phase) * BOB_X_M * s.bob.amount * bobScale;
    pos.y -= Math.abs(Math.sin(s.bob.phase)) * BOB_Y_M * s.bob.amount * bobScale;
    pos.y += Math.sin(this.timeS * BREATH_RATE) * BREATH_Y_M * (1 - aim);
    pos.z += this.kick * KICK_BACK_M + pump * 0.012;
    let rotX = this.kick * KICK_UP_RAD * (1 - aim * 0.5) + this.swayPitch - pump * 0.05;
    const rotY = this.swayYaw;
    let rotZ = Math.sin(this.timeS * BREATH_RATE * 0.5) * BREATH_ROLL_RAD * (1 - aim);
    // Recarga: baja el arma y la inclina para mostrar el cargador (la escopeta, la ventana de carga), y vuelve.
    if (s.reload >= 0) {
      const dip = Math.sin(Math.min(1, s.reload) * Math.PI);
      pos.y -= 0.08 * dip;
      rotX -= 0.25 * dip;
      rotZ += (model.shell ? 0.75 : 0.5) * dip;
    }
    // Sacar el arma: sube desde abajo.
    if (s.draw >= 0) {
      const down = 1 - smooth(s.draw);
      pos.y -= 0.28 * down;
      rotX -= 0.7 * down;
    }
    this.holder.position.copy(pos);
    this.holder.rotation.set(rotX, rotY, rotZ);
    if (this.inspect) {
      // De costado (lado derecho), con el cañón hacia la derecha y a una distancia según el largo.
      const center = (model.muzzle[2] + 0.3) / 2;
      this.holder.position.set(center, -0.02, -Math.max(0.45, (0.4 - model.muzzle[2]) * 0.95));
      this.holder.rotation.set(0.05, -Math.PI / 2 + 0.12, 0);
    }
    this.holder.visible = !s.scoped;

    this.flash.position.set(...model.muzzle);
    this.flashS = Math.max(0, this.flashS - dt);
    this.flash.visible = this.flashS > 0;
    this.flashMaterial.uniforms['uOpacity']!.value = this.flashS / 0.05;
    this.selfLight = Math.max(0, this.selfLight - dt * 20);
    this.glow *= Math.exp(-dt * 14);
    if (rig.neon) setActorUniform(rig.neon, 'uEmissive', 1 + WEAPON_STYLE.shotGlow * this.glow);
    for (const m of this.lit) {
      setActorUniform(m, 'uLight', s.light);
      setActorUniform(m, 'uSelfLight', this.selfLight);
    }
  }

  /** Mueve las piezas del arma; devuelve cuánto bombea la escopeta (0–1) para mover el arma con eso. */
  private animateParts(rig: GunRig, model: GunModel, s: ViewmodelState): number {
    const t = this.sinceShotS;
    const r = s.reload;
    const reloading = r >= 0;
    const interval = 1 / WEAPONS[s.weapon].fireRate;

    const slide = rig.parts.slide;
    if (slide && model.slide) {
      let off = kickBack(t / Math.min(SLIDE_CYCLE_S, interval * 0.8));
      // Pistola vacía: la corredera queda abierta y se cierra al final de la recarga.
      if (s.empty && model.slide.lockOpen) off = reloading ? 1 - smooth(span(r, 0.86, 0.92)) : 1;
      // Recarga desde vacío: tirar de la manija de carga al final.
      else if (s.empty && reloading) off = Math.max(off, there(span(r, 0.84, 0.96)));
      slide.position.z = model.slide.pivot[2] + off * model.slide.travel;
    }

    const trigger = rig.parts.trigger;
    if (trigger) trigger.rotation.x = t < TRIGGER_S ? -TRIGGER_RAD * (1 - t / TRIGGER_S) : 0;

    let pumped = 0;
    const pump = rig.parts.pump;
    if (pump && model.pump) {
      pumped = there((t - PUMP_DELAY_S) / PUMP_S);
      if (s.empty && reloading) pumped = Math.max(pumped, there(span(r, 0.86, 1)));
      pump.position.z = model.pump.pivot[2] + pumped * model.pump.travel;
    }

    const bolt = rig.parts.bolt;
    if (bolt && model.bolt) {
      let u = (t - BOLT_DELAY_S) / BOLT_S;
      if (s.empty && reloading) u = span(r, 0.72, 0.98);
      // Sube la manija, atrás, adelante y baja.
      let lift = 0;
      let travel = 0;
      if (u >= 0 && u <= 1) {
        lift = u < 0.2 ? smooth(u / 0.2) : u < 0.8 ? 1 : 1 - smooth((u - 0.8) / 0.2);
        travel = u < 0.2 || u > 0.8 ? 0 : u < 0.5 ? smooth((u - 0.2) / 0.3) : 1 - smooth((u - 0.5) / 0.3);
      }
      bolt.rotation.z = lift * model.bolt.liftRad;
      bolt.position.z = model.bolt.pivot[2] + travel * model.bolt.travel;
    }

    const mag = rig.parts.mag;
    if (mag && model.mag) {
      // Sale (0.08–0.3), afuera (0.3–0.5), entra otro (0.5–0.75).
      let out = 0;
      if (reloading) {
        if (r >= 0.08 && r < 0.3) out = smooth(span(r, 0.08, 0.3)) ** 2;
        else if (r >= 0.3 && r < 0.5) out = 1;
        else if (r >= 0.5 && r < 0.75) out = 1 - smooth(span(r, 0.5, 0.75));
      }
      const [px, py, pz] = model.mag.pivot;
      const [dx, dy, dz] = model.mag.drop;
      mag.position.set(px + dx * out, py + dy * out, pz + dz * out);
      mag.visible = out < 0.98;
    }

    const shell = rig.parts.shell;
    if (shell && model.shell) {
      // Cartuchos de a uno por abajo, entre 0.1 y 0.86 de la recarga.
      const k = reloading ? span(r, 0.1, 0.86) * SHELL_INSERTS : -1;
      const f = k - Math.floor(k);
      shell.visible = k >= 0 && k < SHELL_INSERTS && f < 0.7;
      const push = smooth(f / 0.7);
      shell.position.set(model.shell.pivot[0], model.shell.pivot[1] - 0.07 + push * 0.09, model.shell.pivot[2] + 0.03 - push * 0.03);
    }
    return pumped;
  }

  /** Punto de la boca del cañón, en el espacio de la cámara del mundo (aproximado), para las trazadoras. */
  muzzleOffset(out: Vector3): Vector3 {
    const model = GUN_MODELS[this.current ?? 'pistol'];
    out.set(...model.muzzle).applyEuler(this.holder.rotation).add(this.holder.position);
    return out;
  }
}

/** Agrega las piezas de cada tono como una malla por tono, corridas para que `pivot` sea el origen del grupo. */
function addPieces(group: Group, set: PieceSet, tones: Record<GunTone, ShaderMaterial>, pivot: readonly [number, number, number]): void {
  for (const [tone, parts] of Object.entries(set) as [GunTone, NonNullable<PieceSet[GunTone]>][]) {
    if (parts.length === 0) continue;
    const mesh = new Mesh(buildParts(parts), tones[tone]);
    mesh.position.set(-pivot[0], -pivot[1], -pivot[2]);
    group.add(mesh);
  }
}
