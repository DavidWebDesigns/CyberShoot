import {
  AnimationMixer,
  Group,
  MathUtils,
  Mesh,
  Skeleton,
  SkinnedMesh,
  type AnimationAction,
  type Bone,
  type BufferGeometry,
  type Object3D,
  type ShaderMaterial,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER_CROUCH_HEIGHT_M, PLAYER_EMISSIVE, PLAYER_HEIGHT_M, SPEED_RUN } from '@cybershoot/shared/constants';
import { setActorColor, setActorUniform, type ActorMaterials } from './actorMaterial';
import { createSoldierBones, soldierGeometries, type SoldierBoneName } from './soldier';
import { SOLDIER_STYLE } from './style';

// Personajes de los jugadores (docs/personajes.md → En el juego). El cargador busca primero
// client/public/models/player.glb (el modelo de Blender, fase 13): si existe, lo clona para cada
// jugador con SkeletonUtils y le pinta los materiales Accent y Visor con su color. Si no existe,
// usa el maniquí procedural de client/render/soldier.ts. Los dos cumplen la misma interfaz.

/** Lo que el personaje necesita saber en cada cuadro para ponerse en pose. */
export interface CharacterPose {
  /** Hacia dónde mira (rad, como la cámara) y cuánto arriba o abajo. */
  yaw: number;
  pitch: number;
  /** Velocidad horizontal (m/s) y vertical. */
  speed: number;
  vy: number;
  onGround: boolean;
  crouching: boolean;
  swimming: boolean;
  onLadder: boolean;
  nightVision: boolean;
  /** Luz ambiental del lugar (0 en una zona oscura, 1 iluminado). */
  light: number;
}

export interface Character {
  /** Se pone en la posición de los pies del jugador. */
  readonly root: Group;
  setColor(hex: string): void;
  /** Destello blanco de un impacto (0–1). */
  setHit(amount: number): void;
  update(dt: number, pose: CharacterPose): void;
  dispose(): void;
}

// BASE_URL es '/' con el servidor del juego y '/<repo>/' en GitHub Pages (vite.config.ts).
const MODELS_URL = `${import.meta.env.BASE_URL}models/`;
const MODEL_URL = `${MODELS_URL}player.glb`;

export class CharacterFactory {
  private constructor(
    private readonly materials: ActorMaterials,
    private readonly gltf: GLTF | null,
  ) {}

  /**
   * Busca player.glb; si no está (o no es un glTF: el servidor responde la página para rutas
   * desconocidas), se queda con el maniquí procedural. Nunca falla.
   */
  static async load(materials: ActorMaterials): Promise<CharacterFactory> {
    let gltf: GLTF | null = null;
    try {
      const response = await fetch(MODEL_URL);
      const buffer = response.ok ? await response.arrayBuffer() : null;
      // Un .glb empieza con los bytes "glTF".
      if (buffer && buffer.byteLength > 12 && new TextDecoder().decode(buffer.slice(0, 4)) === 'glTF') {
        gltf = await new GLTFLoader().parseAsync(buffer, MODELS_URL);
        console.info(`[personajes] usando ${MODEL_URL} (${gltf.animations.length} animaciones)`);
      }
    } catch (error) {
      console.warn(`[personajes] no se pudo cargar ${MODEL_URL}; uso el maniquí procedural`, error);
    }
    if (!gltf) console.info('[personajes] sin player.glb: uso el maniquí procedural');
    return new CharacterFactory(materials, gltf);
  }

  /** Para probar un modelo sin servirlo: un .glb ya leído (herramienta de desarrollo). */
  static fromGltf(materials: ActorMaterials, gltf: GLTF): CharacterFactory {
    return new CharacterFactory(materials, gltf);
  }

  get source(): 'glb' | 'procedural' {
    return this.gltf ? 'glb' : 'procedural';
  }

  create(color: string): Character {
    return this.gltf ? new GltfCharacter(this.gltf, this.materials, color) : new ProceduralCharacter(this.materials, color);
  }
}

// ── Materiales de un personaje ─────────────────────────────────────

interface CharacterMaterials {
  armor: ShaderMaterial;
  dark: ShaderMaterial;
  neon: ShaderMaterial;
  visor: ShaderMaterial;
  outline: ShaderMaterial;
}

function createMaterials(factory: ActorMaterials, color: string, outline: 'center' | 'normal'): CharacterMaterials {
  return {
    armor: factory.create({ color: SOLDIER_STYLE.armor }),
    dark: factory.create({ color: SOLDIER_STYLE.armorDark }),
    neon: factory.create({ color, emissive: PLAYER_EMISSIVE }),
    visor: factory.create({ color, emissive: PLAYER_EMISSIVE }),
    outline: factory.create({ color, emissive: SOLDIER_STYLE.outlineEmissive, outline }),
  };
}

/** Luz, visor y destello: lo común a los dos tipos de personaje. */
class CharacterLook {
  private color: string;
  private nightVision = false;

  constructor(
    readonly materials: CharacterMaterials,
    color: string,
  ) {
    this.color = color;
  }

  setColor(hex: string): void {
    this.color = hex;
    setActorColor(this.materials.neon, hex);
    setActorColor(this.materials.outline, hex);
    if (!this.nightVision) setActorColor(this.materials.visor, hex);
  }

  apply(pose: CharacterPose): void {
    setActorUniform(this.materials.armor, 'uLight', pose.light);
    setActorUniform(this.materials.dark, 'uLight', pose.light);
    if (pose.nightVision !== this.nightVision) {
      this.nightVision = pose.nightVision;
      setActorColor(this.materials.visor, pose.nightVision ? SOLDIER_STYLE.visorNightVision : this.color);
      setActorUniform(this.materials.visor, 'uEmissive', pose.nightVision ? SOLDIER_STYLE.visorNightVisionEmissive : PLAYER_EMISSIVE);
    }
  }

  setHit(amount: number): void {
    for (const m of Object.values(this.materials)) setActorUniform(m, 'uHit', amount);
  }

  dispose(): void {
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

/** Suavizado exponencial hacia un valor (independiente de los FPS). */
function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

// ── Maniquí procedural ─────────────────────────────────────────────

class ProceduralCharacter implements Character {
  readonly root = new Group();
  private readonly look: CharacterLook;
  private readonly bones: Record<SoldierBoneName, Bone>;
  private readonly hipsRestY: number;
  private phase = 0;
  private run = 0;
  private crouch = 0;
  private air = 0;

  constructor(factory: ActorMaterials, color: string) {
    this.root.name = 'player';
    this.look = new CharacterLook(createMaterials(factory, color, 'center'), color);
    const list = createSoldierBones();
    this.bones = Object.fromEntries(list.map((b) => [b.name, b])) as Record<SoldierBoneName, Bone>;
    this.hipsRestY = this.bones.hips.position.y;
    const skeleton = new Skeleton(list);
    const g = soldierGeometries();
    const m = this.look.materials;
    this.root.add(list[0]!);
    this.root.updateMatrixWorld(true);
    const meshes: [BufferGeometry, ShaderMaterial][] = [
      [g.armor, m.armor],
      [g.dark, m.dark],
      [g.neon, m.neon],
      [g.visor, m.visor],
      [g.armor, m.outline],
    ];
    for (const [geometry, material] of meshes) {
      const mesh = new SkinnedMesh(geometry, material);
      this.root.add(mesh);
      mesh.bind(skeleton);
      // El volumen para no dibujarlo fuera de cámara se calcula una vez, con margen para las poses.
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius *= 1.4;
    }
  }

  setColor(hex: string): void {
    this.look.setColor(hex);
  }

  setHit(amount: number): void {
    this.look.setHit(amount);
  }

  update(dt: number, pose: CharacterPose): void {
    const s = SOLDIER_STYLE;
    const b = this.bones;
    this.look.apply(pose);
    this.root.rotation.y = pose.yaw;

    const moving = pose.onLadder ? Math.abs(pose.vy) : pose.speed;
    const inAir = !pose.onGround && !pose.swimming && !pose.onLadder;
    this.run = approach(this.run, Math.min(moving / SPEED_RUN, 1), s.smoothing, dt);
    this.crouch = approach(this.crouch, pose.crouching ? 1 : 0, s.smoothing, dt);
    this.air = approach(this.air, inAir ? 1 : 0, s.smoothing, dt);
    this.phase += ((moving * dt) / s.strideM) * Math.PI * 2;

    // Agachado: el mismo maniquí aplastado a la altura agachada, igual que las hitboxes.
    this.root.scale.y = MathUtils.lerp(1, PLAYER_CROUCH_HEIGHT_M / PLAYER_HEIGHT_M, this.crouch);

    // Paso: piernas y brazos opuestos; la rodilla se dobla cuando la pierna va hacia adelante.
    const walk = this.run * (1 - this.air);
    const swing = Math.sin(this.phase);
    const forwardL = Math.max(0, Math.cos(this.phase));
    const forwardR = Math.max(0, -Math.cos(this.phase));
    b['thigh.L'].rotation.x = swing * s.legSwing * walk + this.air * 0.55;
    b['thigh.R'].rotation.x = -swing * s.legSwing * walk - this.air * 0.1;
    b['shin.L'].rotation.x = -forwardL * s.kneeBend * walk - this.air * 0.7;
    b['shin.R'].rotation.x = -forwardR * s.kneeBend * walk - this.air * 0.35;
    b['upperarm.L'].rotation.x = -swing * s.armSwing * walk;
    b['upperarm.R'].rotation.x = swing * s.armSwing * walk;
    b['forearm.L'].rotation.x = s.elbowRest + this.run * 0.35 + this.air * 0.3;
    b['forearm.R'].rotation.x = s.elbowRest + this.run * 0.35 + this.air * 0.3;
    // Brazos un poco abiertos en el aire.
    b['upperarm.L'].rotation.z = -this.air * 0.25;
    b['upperarm.R'].rotation.z = this.air * 0.25;
    b.hips.position.y = this.hipsRestY - Math.abs(Math.cos(this.phase)) * 0.03 * walk;

    // Hacia dónde apunta: el pecho y la cabeza siguen el pitch de la cámara.
    b.chest.rotation.x = pose.pitch * s.pitchChest - this.run * s.runLean;
    b.head.rotation.x = pose.pitch * s.pitchHead;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.look.dispose();
  }
}

// ── Modelo de Blender (player.glb) ─────────────────────────────────

/** Animaciones de docs/personajes.md que usa el juego por ahora. */
type ClipName = 'idle' | 'walk' | 'run' | 'crouch_idle' | 'crouch_walk' | 'jump' | 'fall' | 'swim';
const CROSSFADE_S = 0.2;

class GltfCharacter implements Character {
  readonly root = new Group();
  private readonly look: CharacterLook;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<string, AnimationAction>();
  private current: AnimationAction | null = null;
  private readonly spine: Object3D | undefined;
  private readonly head: Object3D | undefined;
  /** Inclinación por el pitch sumada en el cuadro anterior (se quita antes de animar). */
  private pitchOffset = { spine: 0, head: 0 };

  constructor(gltf: GLTF, factory: ActorMaterials, color: string) {
    this.root.name = 'player';
    this.look = new CharacterLook(createMaterials(factory, color, 'normal'), color);
    const model = cloneSkinned(gltf.scene);
    const m = this.look.materials;
    const outlines: Mesh[] = [];
    model.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      // Los materiales se buscan por nombre (docs/personajes.md): Body, Accent y Visor.
      const name = Array.isArray(object.material) ? '' : (object.material as { name?: string }).name;
      object.material = name === 'Accent' ? m.neon : name === 'Visor' ? m.visor : m.armor;
      if (name === 'Body' || name === '') outlines.push(object);
    });
    // Contorno: una copia de la armadura con el material de casco invertido.
    for (const mesh of outlines) {
      const copy = mesh instanceof SkinnedMesh ? new SkinnedMesh(mesh.geometry, m.outline) : new Mesh(mesh.geometry, m.outline);
      if (copy instanceof SkinnedMesh && mesh instanceof SkinnedMesh) copy.bind(mesh.skeleton, mesh.bindMatrix);
      copy.position.copy(mesh.position);
      copy.quaternion.copy(mesh.quaternion);
      copy.scale.copy(mesh.scale);
      mesh.parent?.add(copy);
    }
    this.root.add(model);
    this.mixer = new AnimationMixer(model);
    for (const clip of gltf.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.spine = model.getObjectByName('spine');
    this.head = model.getObjectByName('head');
    this.play('idle');
  }

  private play(name: ClipName): void {
    const next = this.actions.get(name) ?? this.actions.get('idle');
    if (!next || next === this.current) return;
    next.reset().play();
    if (this.current) next.crossFadeFrom(this.current, CROSSFADE_S, false);
    this.current = next;
  }

  setColor(hex: string): void {
    this.look.setColor(hex);
  }

  setHit(amount: number): void {
    this.look.setHit(amount);
  }

  update(dt: number, pose: CharacterPose): void {
    this.look.apply(pose);
    this.root.rotation.y = pose.yaw;
    const moving = pose.onLadder ? Math.abs(pose.vy) : pose.speed;
    let clip: ClipName;
    if (pose.swimming) clip = 'swim';
    else if (!pose.onGround && !pose.onLadder) clip = pose.vy > 0 ? 'jump' : 'fall';
    else if (pose.crouching) clip = moving > 0.3 ? 'crouch_walk' : 'crouch_idle';
    else clip = moving > SPEED_RUN * 0.6 ? 'run' : moving > 0.3 ? 'walk' : 'idle';
    this.play(clip);
    // La inclinación al apuntar la pone el código (docs/personajes.md), encima de la animación.
    // Se quita la del cuadro anterior por si la animación no mueve esos huesos.
    if (this.spine) this.spine.rotation.x -= this.pitchOffset.spine;
    if (this.head) this.head.rotation.x -= this.pitchOffset.head;
    this.mixer.update(dt);
    this.pitchOffset = { spine: pose.pitch * SOLDIER_STYLE.pitchChest, head: pose.pitch * SOLDIER_STYLE.pitchHead };
    if (this.spine) this.spine.rotation.x += this.pitchOffset.spine;
    if (this.head) this.head.rotation.x += this.pitchOffset.head;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.mixer.stopAllAction();
    this.look.dispose();
  }
}
