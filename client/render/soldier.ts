import { Bone, type BufferGeometry } from 'three';
import { buildSkinnedParts, type Part } from './lowPoly';

// Maniquí low poly procedural del soldado (fases 4 a 12, hasta el modelo de Blender): la forma
// sigue a la referencia (tools/blender/reference/MeshGuy.jpg, borrador-2.jpg): armadura facetada
// gris, hombreras grandes, brazaletes, rodilleras, casco con visor en franja horizontal y
// neones gruesos en hombros, pecho, cintura, brazos, rodillas, tobillos y columna en la espalda.
// Cada pieza cabe dentro de su caja de SOLDIER_BODY (shared/constants.ts), que son las hitboxes.
//
// De pie, 1.8 m, pies en 0, el frente hacia -z, +x a su derecha. Cada pieza va pegada a un hueso
// con peso 1 (un SkinnedMesh por material): 12 huesos, ~1000 triángulos, 5 draw calls.

/** Huesos del maniquí, con los mismos nombres que el esqueleto de Blender (docs/personajes.md). */
interface BoneSpec {
  name: string;
  /** Índice del hueso padre (-1 = raíz). */
  parent: number;
  /** Posición de la articulación en la pose de descanso (m, del modelo). */
  at: [number, number, number];
}

export const SOLDIER_BONES = [
  { name: 'root', parent: -1, at: [0, 0, 0] },
  { name: 'hips', parent: 0, at: [0, 0.9, 0] },
  { name: 'chest', parent: 1, at: [0, 1.0, 0] },
  { name: 'head', parent: 2, at: [0, 1.52, 0] },
  { name: 'upperarm.L', parent: 2, at: [-0.302, 1.468, 0] },
  { name: 'forearm.L', parent: 4, at: [-0.33, 1.2, 0] },
  { name: 'upperarm.R', parent: 2, at: [0.302, 1.468, 0] },
  { name: 'forearm.R', parent: 6, at: [0.33, 1.2, 0] },
  { name: 'thigh.L', parent: 1, at: [-0.12, 0.84, 0] },
  { name: 'shin.L', parent: 8, at: [-0.12, 0.46, 0] },
  { name: 'thigh.R', parent: 1, at: [0.12, 0.84, 0] },
  { name: 'shin.R', parent: 10, at: [0.12, 0.46, 0] },
] as const satisfies readonly BoneSpec[];

export type SoldierBoneName = (typeof SOLDIER_BONES)[number]['name'];
const BONE_SPECS: readonly BoneSpec[] = SOLDIER_BONES.map((b) => ({ name: b.name, parent: b.parent, at: [b.at[0], b.at[1], b.at[2]] }));

const B = Object.fromEntries(SOLDIER_BONES.map((b, i) => [b.name, i])) as Record<SoldierBoneName, number>;

type BonePart = Part & { bone: number };

/** Corte octogonal (x, z) de ancho `w`, fondo `d` y esquinas cortadas `c` (piernas, brazos, torso). */
function octagon(w: number, d: number, c: number): [number, number][] {
  const x = w / 2;
  const z = d / 2;
  return [
    [-x + c, -z],
    [x - c, -z],
    [x, -z + c],
    [x, z - c],
    [x - c, z],
    [-x + c, z],
    [-x, z - c],
    [-x, -z + c],
  ];
}

/** Prisma vertical octogonal centrado en `at`, de alto `h`. */
function column(bone: number, at: [number, number, number], w: number, d: number, h: number, c: number, rotDeg?: [number, number, number]): BonePart {
  const part: BonePart = { bone, profile: octagon(w, d, c), depth: h, axis: 'y', at };
  if (rotDeg) part.rotDeg = rotDeg;
  return part;
}

function box(bone: number, size: [number, number, number], at: [number, number, number], rotDeg?: [number, number, number]): BonePart {
  return rotDeg ? { bone, size, at, rotDeg } : { bone, size, at };
}

// ── Brazos: inclinados 6° hacia afuera abajo, como las cajas leftArm/rightArm ──
const ARM_TILT_DEG = 6;
/** Punto del eje del brazo a `t` m del centro (positivo = hacia el hombro). */
function armPoint(side: -1 | 1, t: number): [number, number, number] {
  const tilt = (ARM_TILT_DEG * Math.PI) / 180;
  return [side * 0.33 - side * Math.sin(tilt) * t, 1.2 + Math.cos(tilt) * t, 0];
}

function arm(side: -1 | 1): { armor: BonePart[]; dark: BonePart[]; neon: BonePart[] } {
  const upper = side < 0 ? B['upperarm.L'] : B['upperarm.R'];
  const fore = side < 0 ? B['forearm.L'] : B['forearm.R'];
  const rot: [number, number, number] = [0, 0, side * ARM_TILT_DEG];
  return {
    armor: [column(upper, armPoint(side, 0.14), 0.11, 0.12, 0.24, 0.03, rot), column(fore, armPoint(side, -0.11), 0.12, 0.13, 0.2, 0.035, rot)],
    dark: [box(upper, [0.09, 0.07, 0.1], armPoint(side, 0.0), rot), box(fore, [0.08, 0.09, 0.1], armPoint(side, -0.255), rot)],
    neon: [
      box(upper, [0.12, 0.02, 0.13], armPoint(side, 0.18), rot),
      box(fore, [0.13, 0.025, 0.14], armPoint(side, -0.025), rot),
      box(fore, [0.125, 0.022, 0.135], armPoint(side, -0.2), rot),
    ],
  };
}

function leg(side: -1 | 1): { armor: BonePart[]; dark: BonePart[]; neon: BonePart[] } {
  const thigh = side < 0 ? B['thigh.L'] : B['thigh.R'];
  const shin = side < 0 ? B['shin.L'] : B['shin.R'];
  const x = side * 0.12;
  return {
    armor: [
      column(thigh, [x, 0.66, 0], 0.16, 0.19, 0.32, 0.045),
      column(shin, [x, 0.29, 0], 0.15, 0.18, 0.34, 0.045),
      // Rodillera.
      box(shin, [0.13, 0.11, 0.05], [x, 0.47, -0.085]),
      // Caña de la bota.
      column(shin, [x, 0.11, -0.01], 0.16, 0.2, 0.1, 0.045),
    ],
    dark: [
      box(thigh, [0.12, 0.06, 0.14], [x, 0.49, 0]),
      // Suela con la punta en ángulo.
      {
        bone: shin,
        profile: [
          [-0.12, -0.04],
          [0.1, -0.04],
          [0.1, 0.04],
          [-0.04, 0.04],
          [-0.12, 0.0],
        ],
        depth: 0.18,
        axis: 'x',
        at: [x, 0.04, -0.02],
      },
    ],
    neon: [box(thigh, [0.165, 0.022, 0.195], [x, 0.515, 0]), box(shin, [0.16, 0.025, 0.19], [x, 0.425, 0]), box(shin, [0.165, 0.022, 0.205], [x, 0.165, -0.01])],
  };
}

function shoulderPad(side: -1 | 1): BonePart {
  // Hombrera facetada (corte de frente, extruida de adelante hacia atrás), más alta adentro.
  const profile: [number, number][] = [
    [-0.075, -0.05],
    [0.065, -0.06],
    [0.065, 0.015],
    [0.02, 0.06],
    [-0.075, 0.055],
  ];
  return { bone: B.chest, profile: profile.map(([px, py]) => [px * side, py]), depth: 0.18, axis: 'z', at: [side * 0.315, 1.45, 0] };
}

const ARMS = [arm(-1), arm(1)];
const LEGS = [leg(-1), leg(1)];

const ARMOR: BonePart[] = [
  // Pecho: corte de costado con el pecho saliente adelante y la espalda recta.
  {
    bone: B.chest,
    profile: [
      [-0.1, -0.17],
      [-0.135, -0.06],
      [-0.14, 0.07],
      [-0.1, 0.16],
      [0.09, 0.17],
      [0.13, 0.08],
      [0.13, -0.1],
      [0.09, -0.17],
    ],
    depth: 0.46,
    axis: 'x',
    at: [0, 1.33, 0],
  },
  column(B.chest, [0, 1.08, 0], 0.34, 0.22, 0.18, 0.05),
  box(B.chest, [0.26, 0.04, 0.2], [0, 1.5, 0]),
  shoulderPad(-1),
  shoulderPad(1),
  // Cadera y placa delantera.
  column(B.hips, [0, 0.9, 0], 0.38, 0.22, 0.16, 0.05),
  box(B.hips, [0.12, 0.12, 0.04], [0, 0.86, -0.11]),
  // Casco: corte de costado facetado, con placas a los lados.
  {
    bone: B.head,
    profile: [
      [-0.125, -0.07],
      [-0.13, 0.04],
      [-0.085, 0.125],
      [0.06, 0.13],
      [0.125, 0.07],
      [0.125, -0.06],
      [0.06, -0.12],
      [-0.07, -0.12],
    ],
    depth: 0.22,
    axis: 'x',
    at: [0, 1.65, 0],
  },
  box(B.head, [0.03, 0.1, 0.12], [-0.115, 1.64, 0.01]),
  box(B.head, [0.03, 0.1, 0.12], [0.115, 1.64, 0.01]),
  ...ARMS.flatMap((a) => a.armor),
  ...LEGS.flatMap((l) => l.armor),
];

const DARK: BonePart[] = [
  box(B.head, [0.12, 0.06, 0.12], [0, 1.51, 0]),
  box(B.hips, [0.4, 0.045, 0.235], [0, 0.985, 0]),
  ...ARMS.flatMap((a) => a.dark),
  ...LEGS.flatMap((l) => l.dark),
];

const NEON: BonePart[] = [
  // Pecho: línea bajo los pectorales que sube hacia afuera, y dos líneas a los costados del abdomen.
  box(B.chest, [0.2, 0.025, 0.02], [-0.1, 1.205, -0.12], [0, 0, -12]),
  box(B.chest, [0.2, 0.025, 0.02], [0.1, 1.205, -0.12], [0, 0, 12]),
  box(B.chest, [0.025, 0.2, 0.02], [-0.13, 1.06, -0.115]),
  box(B.chest, [0.025, 0.2, 0.02], [0.13, 1.06, -0.115]),
  box(B.chest, [0.1, 0.02, 0.02], [0, 1.49, -0.105]),
  // Borde de las hombreras.
  box(B.chest, [0.15, 0.022, 0.19], [-0.31, 1.395, 0]),
  box(B.chest, [0.15, 0.022, 0.19], [0.31, 1.395, 0]),
  // Columna vertebral en la espalda (identifica al jugador de espaldas).
  box(B.chest, [0.035, 0.37, 0.02], [0, 1.265, 0.135]),
  ...[1.12, 1.21, 1.3, 1.39].map((y) => box(B.chest, [0.09, 0.018, 0.02], [0, y, 0.137])),
  // Cintura.
  box(B.hips, [0.3, 0.025, 0.02], [0, 0.985, -0.12]),
  ...ARMS.flatMap((a) => a.neon),
  ...LEGS.flatMap((l) => l.neon),
];

/** Visor: franja horizontal en el frente del casco (verde brillante con visión nocturna). */
const VISOR: BonePart[] = [box(B.head, [0.19, 0.045, 0.03], [0, 1.665, -0.125])];

export interface SoldierGeometries {
  armor: BufferGeometry;
  dark: BufferGeometry;
  neon: BufferGeometry;
  visor: BufferGeometry;
}

let geometries: SoldierGeometries | null = null;

/** Geometrías del maniquí, compartidas por todos los jugadores (se arman una sola vez). */
export function soldierGeometries(): SoldierGeometries {
  geometries ??= {
    armor: buildSkinnedParts(ARMOR),
    dark: buildSkinnedParts(DARK),
    neon: buildSkinnedParts(NEON),
    visor: buildSkinnedParts(VISOR),
  };
  return geometries;
}

/** Huesos nuevos en su pose de descanso (cada jugador tiene los suyos); el primero es la raíz. */
export function createSoldierBones(): Bone[] {
  const bones = BONE_SPECS.map((spec) => {
    const bone = new Bone();
    bone.name = spec.name;
    return bone;
  });
  BONE_SPECS.forEach((spec, i) => {
    const bone = bones[i]!;
    if (spec.parent < 0) {
      bone.position.set(...spec.at);
      return;
    }
    const parent = BONE_SPECS[spec.parent]!;
    bone.position.set(spec.at[0] - parent.at[0], spec.at[1] - parent.at[1], spec.at[2] - parent.at[2]);
    bones[spec.parent]!.add(bone);
  });
  return bones;
}
