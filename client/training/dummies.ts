import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, Vector3, type BufferGeometry, type ShaderMaterial } from 'three';
import { BLOCK_SOLID } from '@cybershoot/shared/blocks';
import { PLAYER_CROUCH_HEIGHT_M, PLAYER_HEIGHT_M, PLAYER_HP, RESPAWN_S, SOLDIER_BODY, VOXEL_SIZE_M, type SoldierPart } from '@cybershoot/shared/constants';
import { soldierHitboxes, type HitPart, type HitTarget } from '@cybershoot/shared/hitscan';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { setActorUniform, type ActorMaterials } from '../render/actorMaterial';
import { buildParts, type Part } from '../render/lowPoly';
import { ACTOR_LIGHT, DUMMY_STYLE } from '../render/style';
import { inDarkZone } from '../world/darkness';

// Muñecos de prueba de la fase 3: blancos con la misma vida y las mismas hitboxes que un
// jugador, repartidos por la bodega para probar las armas a distintas distancias, moviéndose,
// agachados y en las zonas oscuras. Se curan solos a los pocos segundos y, si mueren,
// reaparecen a los RESPAWN_S. Son contenido de prueba: no hay muñecos en las partidas.

type Facing = 'west' | 'east' | 'north' | 'south';

interface DummySpec {
  /** Posición en voxeles; `y` es desde dónde se busca el piso hacia abajo. */
  x: number;
  y: number;
  z: number;
  facing: Facing;
  crouch?: boolean;
  /** Va y viene por un eje: amplitud (m) y velocidad (m/s). */
  patrol?: { axis: 'x' | 'z'; amplitudeM: number; speedMS: number };
}

/**
 * Línea de tiro por el pasillo transversal de la bodega, mirando desde el portón oeste
 * (x = 910): blancos a 5, 10, 15 (moviéndose), 18 (agachado), 20, 35, 50 y 75 m. Más tres en
 * el pasillo oscuro bajo la pasarela y dos en el sótano, para probar la visión nocturna.
 */
const TRAINING_DUMMIES: readonly DummySpec[] = [
  { x: 920, y: 20, z: 996, facing: 'west' },
  { x: 930, y: 20, z: 1006, facing: 'west' },
  { x: 940, y: 20, z: 1000, facing: 'west', patrol: { axis: 'z', amplitudeM: 5, speedMS: 3 } },
  { x: 946, y: 20, z: 1012, facing: 'west', crouch: true },
  { x: 950, y: 20, z: 990, facing: 'west' },
  { x: 980, y: 20, z: 1010, facing: 'west' },
  { x: 1010, y: 20, z: 1000, facing: 'west' },
  { x: 1060, y: 20, z: 994, facing: 'west' },
  { x: 990, y: 17, z: 935, facing: 'north' },
  { x: 1030, y: 17, z: 935, facing: 'north', patrol: { axis: 'x', amplitudeM: 4, speedMS: 2 } },
  { x: 1060, y: 17, z: 935, facing: 'north' },
  { x: 990, y: 9, z: 1055, facing: 'east' },
  { x: 960, y: 9, z: 1054, facing: 'east' },
];

/** Sin recibir daño este tiempo, el muñeco vuelve a la vida completa (s). */
const DUMMY_HEAL_S = 3;
/** Animación de muerte: cae hacia atrás en este tiempo y queda en el piso hasta reaparecer (s). */
const DEATH_FALL_S = 0.45;
const DEATH_VISIBLE_S = 1.2;

const FACING_YAW: Record<Facing, number> = { north: Math.PI, south: 0, east: -Math.PI / 2, west: Math.PI / 2 };

const HELPER_BASIS = new Matrix4();
const HELPER_AXES = [new Vector3(), new Vector3(), new Vector3()] as const;

// ── Modelo: maniquí low poly (de pie, 1.8 m; el frente mira hacia -z) ──
// Las piezas grandes salen de SOLDIER_BODY (shared), las mismas cajas que las hitboxes; aquí
// solo se eligen colores y se suman detalles finos (cuello, cinturón y neones) que quedan
// dentro del margen de las hitboxes.
const DARK_PIECES = new Set(['leftBoot', 'rightBoot']);
const toPart = ({ size, at, rotDeg }: SoldierPart): Part => (rotDeg ? { size, at, rotDeg } : { size, at });
const ARMOR: Part[] = SOLDIER_BODY.filter((p) => !DARK_PIECES.has(p.name)).map(toPart);
const DARK: Part[] = [
  { size: [0.3, 0.06, 0.06], at: [0, 1.5, 0] },
  { size: [0.44, 0.06, 0.26], at: [0, 0.99, 0] },
  ...SOLDIER_BODY.filter((p) => DARK_PIECES.has(p.name)).map(toPart),
];
const NEON: Part[] = [
  // Visor, líneas del pecho, columna en la espalda y bandas de los brazos.
  { size: [0.2, 0.05, 0.02], at: [0, 1.67, -0.135] },
  { size: [0.03, 0.4, 0.02], at: [-0.13, 1.24, -0.145] },
  { size: [0.03, 0.4, 0.02], at: [0.13, 1.24, -0.145] },
  { size: [0.04, 0.48, 0.02], at: [0, 1.24, 0.145] },
  { size: [0.13, 0.03, 0.15], at: [-0.335, 1.33, 0] },
  { size: [0.13, 0.03, 0.15], at: [0.335, 1.33, 0] },
  { size: [0.18, 0.03, 0.21], at: [-0.12, 0.55, 0] },
  { size: [0.18, 0.03, 0.21], at: [0.12, 0.55, 0] },
];

interface DummyGeometries {
  armor: BufferGeometry;
  dark: BufferGeometry;
  neon: BufferGeometry;
}

interface Dummy {
  id: number;
  spec: DummySpec;
  base: Vector3;
  pos: Vector3;
  root: Group;
  materials: { armor: ShaderMaterial; dark: ShaderMaterial; neon: ShaderMaterial; outline: ShaderMaterial };
  hitboxHelpers: Group;
  hp: number;
  sinceHitS: number;
  hitFlashS: number;
  /** -1 = vivo; si no, segundos desde que murió. */
  deadS: number;
  light: number;
  phase: number;
}

/** Lo que pasó al pegarle a un muñeco. */
export interface DummyHit {
  damage: number;
  part: HitPart;
  killed: boolean;
  /** Vida que le quedó. */
  hp: number;
}

export interface DummyLabel {
  /** Sobre la cabeza (m). */
  pos: Vector3;
  hp: number;
  /** Mostrar la barra (recibió daño hace poco). */
  visible: boolean;
}

export class TrainingDummies {
  readonly root = new Group();
  private readonly dummies: Dummy[] = [];
  private showHitboxes = false;

  constructor(
    private readonly map: MapDef,
    grid: VoxelSource,
    materials: ActorMaterials,
  ) {
    this.root.name = 'training-dummies';
    const geometries: DummyGeometries = { armor: buildParts(ARMOR), dark: buildParts(DARK), neon: buildParts(NEON) };
    TRAINING_DUMMIES.forEach((spec, i) => this.dummies.push(this.create(i + 1, spec, grid, geometries, materials)));
  }

  private create(id: number, spec: DummySpec, grid: VoxelSource, g: DummyGeometries, factory: ActorMaterials): Dummy {
    let y = spec.y;
    while (y > 0 && !BLOCK_SOLID[grid.get(spec.x, y - 1, spec.z)]) y--;
    const base = new Vector3((spec.x + 0.5) * VOXEL_SIZE_M, y * VOXEL_SIZE_M, (spec.z + 0.5) * VOXEL_SIZE_M);
    const materials = {
      armor: factory.create({ color: DUMMY_STYLE.armor }),
      dark: factory.create({ color: DUMMY_STYLE.armorDark }),
      neon: factory.create({ color: DUMMY_STYLE.neon, emissive: 1 }),
      outline: factory.create({ color: DUMMY_STYLE.neon, emissive: 0.8, outline: true }),
    };
    const root = new Group();
    root.name = `dummy-${id}`;
    const body = new Group();
    body.name = 'body';
    body.add(new Mesh(g.armor, materials.armor), new Mesh(g.dark, materials.dark), new Mesh(g.neon, materials.neon), new Mesh(g.armor, materials.outline));
    // Agachado: el mismo maniquí aplastado a la altura agachada.
    if (spec.crouch) body.scale.y = PLAYER_CROUCH_HEIGHT_M / PLAYER_HEIGHT_M;
    body.rotation.y = FACING_YAW[spec.facing];
    root.add(body);
    const hitboxHelpers = new Group();
    hitboxHelpers.visible = false;
    root.add(hitboxHelpers);
    this.root.add(root);
    const dummy: Dummy = {
      id,
      spec,
      base,
      pos: base.clone(),
      root,
      materials,
      hitboxHelpers,
      hp: PLAYER_HP,
      sinceHitS: Infinity,
      hitFlashS: 0,
      deadS: -1,
      light: 1,
      phase: id * 1.7,
    };
    this.place(dummy);
    dummy.light = this.ambientAt(dummy.pos);
    return dummy;
  }

  private ambientAt(pos: Vector3): number {
    return inDarkZone(this.map, pos.x, pos.y + 1.2, pos.z) ? ACTOR_LIGHT.dark : ACTOR_LIGHT.lit;
  }

  private place(d: Dummy): void {
    d.root.position.copy(d.pos);
    d.root.updateMatrixWorld(true);
  }

  private hitboxes(d: Dummy): Omit<HitTarget, 'id'> {
    return soldierHitboxes(d.pos.x, d.pos.y, d.pos.z, FACING_YAW[d.spec.facing], d.spec.crouch ?? false);
  }

  /** Blancos vivos, con sus hitboxes, para el disparo. */
  targets(): HitTarget[] {
    return this.dummies.filter((d) => d.deadS < 0).map((d) => ({ id: d.id, ...this.hitboxes(d) }));
  }

  /** Aplica el daño de una bala. */
  damage(id: number, amount: number, part: HitPart): DummyHit | null {
    const d = this.dummies.find((x) => x.id === id);
    if (!d || d.deadS >= 0) return null;
    d.hp = Math.max(0, d.hp - amount);
    d.sinceHitS = 0;
    d.hitFlashS = DUMMY_STYLE.hitFlashS;
    const killed = d.hp === 0;
    if (killed) d.deadS = 0;
    return { damage: amount, part, killed, hp: d.hp };
  }

  update(dt: number, elapsedS: number): void {
    for (const d of this.dummies) {
      d.sinceHitS += dt;
      d.hitFlashS = Math.max(0, d.hitFlashS - dt);
      const body = d.root.children[0]!;
      if (d.deadS >= 0) {
        d.deadS += dt;
        const fall = Math.min(1, d.deadS / DEATH_FALL_S);
        body.rotation.x = (fall * fall * Math.PI) / 2;
        d.root.visible = d.deadS < DEATH_VISIBLE_S;
        if (d.deadS >= RESPAWN_S) {
          d.deadS = -1;
          d.hp = PLAYER_HP;
          d.sinceHitS = Infinity;
          body.rotation.x = 0;
          d.root.visible = true;
        }
      } else if (d.sinceHitS >= DUMMY_HEAL_S) {
        d.hp = PLAYER_HP;
      }
      const patrol = d.spec.patrol;
      if (patrol && d.deadS < 0) {
        const offset = Math.sin((elapsedS * patrol.speedMS) / patrol.amplitudeM + d.phase) * patrol.amplitudeM;
        d.pos.copy(d.base);
        if (patrol.axis === 'x') d.pos.x += offset;
        else d.pos.z += offset;
        const target = this.ambientAt(d.pos);
        d.light += (target - d.light) * (1 - Math.exp(-ACTOR_LIGHT.fade * dt));
      }
      this.place(d);
      const flash = d.hitFlashS / DUMMY_STYLE.hitFlashS;
      setActorUniform(d.materials.armor, 'uLight', d.light);
      setActorUniform(d.materials.dark, 'uLight', d.light);
      for (const m of Object.values(d.materials)) setActorUniform(m, 'uHit', flash);
      if (this.showHitboxes) this.updateHitboxHelpers(d);
    }
  }

  /** Barras de vida sobre los muñecos que recibieron daño hace poco. */
  labels(): DummyLabel[] {
    return this.dummies.map((d) => {
      const height = d.spec.crouch ? PLAYER_CROUCH_HEIGHT_M : PLAYER_HEIGHT_M;
      return {
        pos: new Vector3(d.pos.x, d.pos.y + height + 0.25, d.pos.z),
        hp: d.hp,
        visible: d.deadS < 0 && d.sinceHitS < DUMMY_HEAL_S,
      };
    });
  }

  /** Herramienta de desarrollo: dibuja las hitboxes (cabeza en amarillo, cuerpo en turquesa). */
  setHitboxesVisible(visible: boolean): void {
    this.showHitboxes = visible;
    for (const d of this.dummies) {
      d.hitboxHelpers.visible = visible;
      if (visible) this.updateHitboxHelpers(d);
    }
  }

  private updateHitboxHelpers(d: Dummy): void {
    const { boxes } = this.hitboxes(d);
    if (d.hitboxHelpers.children.length === 0) {
      const edges = new EdgesGeometry(new BoxGeometry(1, 1, 1));
      for (const { part } of boxes) {
        d.hitboxHelpers.add(new LineSegments(edges, new LineBasicMaterial({ color: part === 'head' ? 0xffd23b : 0x3bffd2 })));
      }
    }
    boxes.forEach(({ box }, i) => {
      const helper = d.hitboxHelpers.children[i]!;
      helper.position.set(box.cx - d.pos.x, box.cy - d.pos.y, box.cz - d.pos.z);
      helper.quaternion.setFromRotationMatrix(
        HELPER_BASIS.makeBasis(
          HELPER_AXES[0].set(box.ux, box.uy, box.uz),
          HELPER_AXES[1].set(box.vx, box.vy, box.vz),
          HELPER_AXES[2].set(box.wx, box.wy, box.wz),
        ),
      );
      helper.scale.set(box.hx * 2, box.hy * 2, box.hz * 2);
    });
  }

  /** Estado para pruebas en desarrollo. */
  debugState(): { id: number; hp: number; dead: boolean; x: number; y: number; z: number }[] {
    return this.dummies.map((d) => ({ id: d.id, hp: d.hp, dead: d.deadS >= 0, x: d.pos.x, y: d.pos.y, z: d.pos.z }));
  }
}
