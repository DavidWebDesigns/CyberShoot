import { Group, Mesh, type BufferGeometry, type ShaderMaterial } from 'three';
import { isGrenadeId, isWeaponId, type LootKind, type WeaponId } from '@cybershoot/shared/weapons';
import { setActorUniform, type ActorMaterials } from './actorMaterial';
import { GRENADE_PARTS, MEDKIT_PARTS } from './grenadeModels';
import { allPieceSets, GUN_MODELS, type GunTone } from './gunModels';
import { buildParts, type Part } from './lowPoly';
import { ACTOR_LIGHT, DROP_STYLE, GRENADE_STYLE, MEDKIT_STYLE, WEAPON_STYLE } from './style';

// Modelos de lo que hay en el piso (docs/arte.md → Armas): una base hexagonal de metal con un
// anillo de neón del color del arma, y encima el arma (los mismos modelos de gunModels.ts) o la
// caja de munición, la granada o el botiquín, flotando. Las geometrías y los materiales se comparten entre todos los drops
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
  private readonly solid: Record<
    Lit,
    Record<SolidTone, ShaderMaterial> & {
      base: ShaderMaterial;
      ammoBox: ShaderMaterial;
      ammoLid: ShaderMaterial;
      grenade: ShaderMaterial;
      medkitBox: ShaderMaterial;
      medkitLid: ShaderMaterial;
    }
  >;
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
        grenade: materials.create({ color: GRENADE_STYLE.body }),
        medkitBox: materials.create({ color: MEDKIT_STYLE.box }),
        medkitLid: materials.create({ color: MEDKIT_STYLE.lid }),
      };
      for (const material of Object.values(set)) setActorUniform(material, 'uLight', light);
      return set;
    };
    this.solid = { lit: make(ACTOR_LIGHT.lit), dark: make(ACTOR_LIGHT.dark) };
  }

  /** Color de neón de cada tipo: el del arma, la caja de munición, el tipo de granada o el botiquín. */
  static color(kind: LootKind): string {
    if (kind === 'ammo') return DROP_STYLE.ammo;
    if (kind === 'medkit') return MEDKIT_STYLE.neon;
    if (isGrenadeId(kind)) return GRENADE_STYLE.neon[kind];
    return WEAPON_STYLE.neon[kind];
  }

  /** Materiales de una granada en vuelo (con luz ambiental) y su franja de neón. */
  grenadeMaterials(kind: LootKind): { body: ShaderMaterial; dark: ShaderMaterial; neon: ShaderMaterial } {
    return { body: this.solid.lit.grenade, dark: this.solid.lit.dark, neon: this.neonMaterial(kind) };
  }

  /** Geometrías de la granada por tono (las mismas que la del piso). */
  grenadeGeometries(): [GunTone, BufferGeometry][] {
    return this.geometries('frag');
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
      let material: ShaderMaterial;
      if (tone === 'neon') material = neon;
      else if (kind === 'ammo') material = tone === 'metal' ? solid.ammoBox : tone === 'light' ? solid.ammoLid : solid.dark;
      else if (kind === 'medkit') material = tone === 'light' ? solid.medkitBox : tone === 'metal' ? solid.medkitLid : solid.dark;
      else if (isGrenadeId(kind)) material = tone === 'metal' ? solid.grenade : solid.dark;
      else material = solid[tone];
      float.add(new Mesh(geometry, material));
    }
    if (isWeaponId(kind)) float.scale.setScalar(DROP_STYLE.gunScale);
    else if (isGrenadeId(kind)) float.scale.setScalar(DROP_STYLE.grenadeScale);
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
    // Todas las granadas comparten la geometría (cambia solo el color de la franja).
    const key: LootKind = isGrenadeId(kind) ? 'frag' : kind;
    let list = this.floating.get(key);
    if (!list) {
      const fromParts = (set: Partial<Record<GunTone, Part[]>>): [GunTone, BufferGeometry][] =>
        (Object.entries(set) as [GunTone, Part[]][]).map(([tone, parts]) => [tone, buildParts(parts)]);
      if (key === 'ammo') list = centered(fromParts(AMMO_BOX));
      else if (key === 'medkit') list = centered(fromParts(MEDKIT_PARTS));
      else if (isGrenadeId(key)) list = fromParts(GRENADE_PARTS); // con la base en y = 0: en vuelo se apoya en el piso
      else list = gunGeometries(key as WeaponId);
      this.floating.set(key, list);
    }
    return list;
  }
}
