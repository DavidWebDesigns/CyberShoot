import { Group, Mesh, type BufferGeometry, type ShaderMaterial } from 'three';
import type { LootKind, WeaponId } from '@cybershoot/shared/weapons';
import { setActorUniform, type ActorMaterials } from './actorMaterial';
import { allPieceSets, GUN_MODELS, type GunTone } from './gunModels';
import { buildParts, type Part } from './lowPoly';
import { ACTOR_LIGHT, DROP_STYLE, WEAPON_STYLE } from './style';

// Modelos de lo que hay en el piso (docs/arte.md → Armas): una base hexagonal de metal con un
// anillo de neón del color del arma, y encima el arma (los mismos modelos de gunModels.ts) o la
// caja de munición, flotando. Las geometrías y los materiales se comparten entre todos los drops
// del mismo tipo; los de una zona oscura usan los materiales sin luz ambiental (se ven los neones).

const DEG = Math.PI / 180;
type Lit = 'lit' | 'dark';
type SolidTone = Exclude<GunTone, 'neon'>;

/** Un drop dibujado: `float` es lo que flota y gira. */
export interface DropMesh {
  root: Group;
  float: Group;
}

/** Caja de munición low poly: caja, tapa, manija y una franja de neón alrededor. */
const AMMO_BOX: Partial<Record<GunTone, Part[]>> = {
  metal: [{ size: [0.4, 0.2, 0.24], at: [0, 0, 0] }],
  light: [{ size: [0.42, 0.05, 0.26], at: [0, 0.12, 0] }],
  dark: [{ size: [0.14, 0.03, 0.04], at: [0, 0.16, 0] }],
  neon: [{ size: [0.41, 0.035, 0.25], at: [0, 0.01, 0] }],
};

function baseParts(): Part[] {
  const r = DROP_STYLE.baseRadiusM;
  const hex: [number, number][] = [];
  for (let i = 0; i < 6; i++) hex.push([r * Math.cos(i * 60 * DEG), r * Math.sin(i * 60 * DEG)]);
  return [{ profile: hex, depth: DROP_STYLE.baseHeightM, axis: 'y', at: [0, DROP_STYLE.baseHeightM / 2, 0] }];
}

/** El anillo: una barra por lado del hexágono, sobre el borde de la base. */
function ringParts(): Part[] {
  const r = DROP_STYLE.baseRadiusM;
  const apothem = r * Math.cos(30 * DEG) - DROP_STYLE.ringWidthM / 2;
  const y = DROP_STYLE.baseHeightM + DROP_STYLE.ringHeightM / 2;
  const parts: Part[] = [];
  for (let i = 0; i < 6; i++) {
    const theta = 30 + 60 * i;
    parts.push({
      size: [r + DROP_STYLE.ringWidthM * 0.6, DROP_STYLE.ringHeightM, DROP_STYLE.ringWidthM],
      at: [apothem * Math.cos(theta * DEG), y, apothem * Math.sin(theta * DEG)],
      rotDeg: [0, -(theta + 90), 0],
    });
  }
  return parts;
}

/** Junta las piezas de cada tono de un arma (fijas y móviles, en su lugar) y la centra. */
function gunGeometries(weapon: WeaponId): [GunTone, BufferGeometry][] {
  const byTone = new Map<GunTone, Part[]>();
  for (const set of allPieceSets(GUN_MODELS[weapon])) {
    for (const [tone, parts] of Object.entries(set) as [GunTone, Part[]][]) byTone.set(tone, [...(byTone.get(tone) ?? []), ...parts]);
  }
  return centered([...byTone].map(([tone, parts]) => [tone, buildParts(parts)]));
}

function centered(list: [GunTone, BufferGeometry][]): [GunTone, BufferGeometry][] {
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [, g] of list) {
    g.computeBoundingBox();
    const box = g.boundingBox!;
    minY = Math.min(minY, box.min.y);
    maxY = Math.max(maxY, box.max.y);
    minZ = Math.min(minZ, box.min.z);
    maxZ = Math.max(maxZ, box.max.z);
  }
  for (const [, g] of list) g.translate(0, -(minY + maxY) / 2, -(minZ + maxZ) / 2);
  return list;
}

export class DropModels {
  private readonly base = buildParts(baseParts());
  private readonly ring = buildParts(ringParts());
  private readonly floating = new Map<LootKind, [GunTone, BufferGeometry][]>();
  private readonly solid: Record<Lit, Record<SolidTone, ShaderMaterial> & { base: ShaderMaterial; ammoBox: ShaderMaterial; ammoLid: ShaderMaterial }>;
  private readonly neon = new Map<LootKind, ShaderMaterial>();

  constructor(private readonly materials: ActorMaterials) {
    const make = (light: number) => {
      const set = {
        metal: materials.create({ color: WEAPON_STYLE.metal }),
        light: materials.create({ color: WEAPON_STYLE.metalLight }),
        dark: materials.create({ color: WEAPON_STYLE.dark }),
        base: materials.create({ color: DROP_STYLE.base }),
        ammoBox: materials.create({ color: DROP_STYLE.ammoBox }),
        ammoLid: materials.create({ color: DROP_STYLE.ammoLid }),
      };
      for (const material of Object.values(set)) setActorUniform(material, 'uLight', light);
      return set;
    };
    this.solid = { lit: make(ACTOR_LIGHT.lit), dark: make(ACTOR_LIGHT.dark) };
  }

  /** Color de neón de cada tipo: el del arma, o el de la caja de munición. */
  static color(kind: LootKind): string {
    return kind === 'ammo' ? DROP_STYLE.ammo : WEAPON_STYLE.neon[kind];
  }

  create(kind: LootKind, dark: boolean): DropMesh {
    const solid = this.solid[dark ? 'dark' : 'lit'];
    const neon = this.neonMaterial(kind);
    const root = new Group();
    root.name = `drop-${kind}`;
    root.add(new Mesh(this.base, solid.base), new Mesh(this.ring, neon));
    const float = new Group();
    float.position.y = DROP_STYLE.floatM;
    for (const [tone, geometry] of this.geometries(kind)) {
      const material =
        tone === 'neon' ? neon : kind === 'ammo' ? (tone === 'metal' ? solid.ammoBox : tone === 'light' ? solid.ammoLid : solid.dark) : solid[tone];
      float.add(new Mesh(geometry, material));
    }
    if (kind !== 'ammo') float.scale.setScalar(DROP_STYLE.gunScale);
    root.add(float);
    return { root, float };
  }

  private neonMaterial(kind: LootKind): ShaderMaterial {
    let material = this.neon.get(kind);
    if (!material) {
      material = this.materials.create({ color: DropModels.color(kind), emissive: DROP_STYLE.ringEmissive });
      this.neon.set(kind, material);
    }
    return material;
  }

  private geometries(kind: LootKind): [GunTone, BufferGeometry][] {
    let list = this.floating.get(kind);
    if (!list) {
      list =
        kind === 'ammo'
          ? centered((Object.entries(AMMO_BOX) as [GunTone, Part[]][]).map(([tone, parts]) => [tone, buildParts(parts)]))
          : gunGeometries(kind);
      this.floating.set(kind, list);
    }
    return list;
  }
}
