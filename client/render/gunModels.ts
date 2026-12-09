import type { WeaponId } from '@cybershoot/shared/weapons';
import type { Part } from './lowPoly';

// Modelos de las armas en primera persona (los de Blender llegan en la fase 13): cajas y
// perfiles en ángulo (prismas), en cuatro tonos, con piezas que se mueven: corredera o
// manija de carga, gatillo, cargador, corredera de bombeo, cerrojo y cartuchos.
// Espacio del arma: x a la derecha, y arriba, el cañón hacia -z; en metros.
// Cada arma respeta WEAPON_STYLE.triangleBudget (lo revisa gunModels.test.ts).

type Vec3 = [number, number, number];

/** Tonos del arma: metal oscuro, metal claro, casi negro y neón (el color del arma). */
export type GunTone = 'metal' | 'light' | 'dark' | 'neon';
export type PieceSet = Partial<Record<GunTone, Part[]>>;

/** Una pieza móvil: se mueve o gira alrededor de `pivot`; sus piezas van en el espacio del arma. */
export interface MovingPiece {
  pivot: Vec3;
  parts: PieceSet;
}

export interface GunModel {
  /** Lo que no se mueve. */
  body: PieceSet;
  /** Corredera (pistola) o manija de carga: va hacia atrás `travel` m en cada disparo. */
  slide?: MovingPiece & { travel: number; /** Queda abierta con el cargador vacío (pistola). */ lockOpen?: boolean };
  /** Gatillo: gira hacia atrás al disparar. */
  trigger?: MovingPiece;
  /** Cargador: al recargar sale en la dirección `drop` (m) y entra otro. */
  mag?: MovingPiece & { drop: Vec3 };
  /** Corredera de bombeo de la escopeta: atrás y adelante después de cada disparo. */
  pump?: MovingPiece & { travel: number };
  /** Cerrojo del francotirador: la manija sube (`liftRad`, alrededor de z), va atrás, adelante y baja. */
  bolt?: MovingPiece & { travel: number; liftRad: number };
  /** Cartucho que se mete por abajo al recargar la escopeta. */
  shell?: MovingPiece;
  /** Boca del cañón (fogonazo y trazadoras). */
  muzzle: Vec3;
  /** Al apuntar: altura de la línea de mira (m) y distancia del arma al ojo (m). */
  sight: { y: number; z: number };
}

// ── Ayudas para escribir las piezas ──────────────────────────────────
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rotDeg?: Vec3): Part =>
  rotDeg ? { size: [w, h, d], at: [x, y, z], rotDeg } : { size: [w, h, d], at: [x, y, z] };

/** Perfil de costado: puntos (z, y) extruidos a lo ancho `w`, centrados en x. */
const side = (w: number, profile: [number, number][], x = 0): Part => ({ profile, depth: w, axis: 'x', at: [x, 0, 0] });

/** Tubo de `sides` caras planas (con una cara arriba), radio `r` y largo `len`, a lo largo de z. */
const tube = (sides: number, r: number, len: number, x: number, y: number, z: number): Part => {
  const profile: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = Math.PI / 2 - Math.PI / sides + (i * 2 * Math.PI) / sides;
    profile.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return { profile, depth: len, axis: 'z', at: [x, y, z] };
};

export const GUN_MODELS: Record<WeaponId, GunModel> = {
  // Pistola: corredera con miras, armazón, empuñadura inclinada y guardamonte en ángulo.
  pistol: {
    body: {
      metal: [side(0.028, [[-0.012, -0.036], [-0.06, -0.036], [-0.072, -0.012], [-0.082, -0.012], [-0.066, -0.046], [-0.006, -0.046]])],
      light: [side(0.04, [[0.03, 0.013], [-0.165, 0.013], [-0.165, -0.004], [-0.02, -0.012], [0.03, -0.006]])],
      dark: [side(0.038, [[0.036, -0.004], [-0.012, -0.004], [0.004, -0.115], [0.054, -0.108]])],
      neon: [box(0.04, 0.06, 0.006, 0, -0.06, 0.036, [-9, 0, 0])],
    },
    slide: {
      pivot: [0, 0, 0],
      travel: 0.032,
      lockOpen: true,
      parts: {
        metal: [side(0.044, [[0.034, 0.012], [0.034, 0.052], [0.028, 0.067], [0.014, 0.067], [0.01, 0.062], [-0.14, 0.062], [-0.168, 0.048], [-0.168, 0.012]])],
        // Mira delantera de neón, un poco más alta que la trasera: al apuntar asoma justo encima.
        neon: [box(0.006, 0.012, 0.008, 0, 0.068, -0.13), box(0.046, 0.005, 0.12, 0, 0.04, -0.07)],
      },
    },
    trigger: { pivot: [0, -0.012, -0.036], parts: { light: [box(0.008, 0.026, 0.008, 0, -0.026, -0.04, [10, 0, 0])] } },
    mag: { pivot: [0, 0, 0], drop: [0, -0.22, 0.035], parts: { light: [box(0.032, 0.12, 0.044, 0, -0.068, 0.026, [-9, 0, 0])] } },
    muzzle: [0, 0.04, -0.175],
    sight: { y: 0.071, z: 0.36 },
  },

  // Subfusil: receptor en ángulo, mira holográfica, culata corta y cargador recto.
  smg: {
    body: {
      metal: [
        side(0.058, [[0.06, 0.02], [0.06, 0.062], [0.03, 0.075], [-0.17, 0.075], [-0.2, 0.06], [-0.24, 0.06], [-0.24, 0.02]]),
        box(0.018, 0.018, 0.07, 0, 0.042, -0.36),
        box(0.026, 0.008, 0.1, 0, -0.046, -0.06),
        box(0.03, 0.01, 0.05, 0, 0.08, -0.06),
        // Mira holográfica: un marco hueco (se apunta a través) con la barra de arriba de neón.
        box(0.005, 0.03, 0.045, -0.0145, 0.1, -0.06),
        box(0.005, 0.03, 0.045, 0.0145, 0.1, -0.06),
      ],
      light: [
        side(0.054, [[0.05, 0.022], [-0.2, 0.022], [-0.2, -0.005], [-0.165, -0.02], [-0.09, -0.02], [0.05, -0.012]]),
        tube(6, 0.022, 0.1, 0, 0.042, -0.29),
      ],
      dark: [
        side(0.04, [[0.03, -0.01], [-0.015, -0.01], [0.01, -0.12], [0.055, -0.112]]),
        side(0.04, [[0.06, 0.058], [0.2, 0.045], [0.215, 0.0], [0.205, -0.065], [0.18, -0.065], [0.06, 0.0]]),
      ],
      neon: [box(0.034, 0.006, 0.045, 0, 0.118, -0.06), box(0.004, 0.004, 0.002, 0, 0.099, -0.08), box(0.06, 0.006, 0.16, 0, 0.045, -0.09)],
    },
    slide: { pivot: [0, 0, 0], travel: 0.035, parts: { light: [box(0.012, 0.014, 0.022, 0.034, 0.052, -0.03)] } },
    trigger: { pivot: [0, -0.02, -0.04], parts: { light: [box(0.008, 0.024, 0.008, 0, -0.03, -0.042, [10, 0, 0])] } },
    mag: {
      pivot: [0, 0, 0],
      drop: [0, -0.25, -0.02],
      parts: {
        dark: [side(0.036, [[-0.105, -0.02], [-0.145, -0.02], [-0.16, -0.19], [-0.12, -0.19]])],
        neon: [box(0.038, 0.012, 0.044, 0, -0.15, -0.136)],
      },
    },
    muzzle: [0, 0.042, -0.4],
    sight: { y: 0.099, z: 0.3 },
  },

  // Rifle: guardamanos octogonal con líneas de neón, freno de boca, cargador curvo y culata.
  rifle: {
    body: {
      metal: [
        side(0.06, [[0.09, 0.02], [0.09, 0.07], [0.075, 0.08], [-0.13, 0.08], [-0.13, 0.02]]),
        tube(8, 0.034, 0.24, 0, 0.045, -0.25),
        box(0.03, 0.012, 0.06, 0, 0.086, -0.04),
        box(0.005, 0.036, 0.05, -0.0175, 0.11, -0.04),
        box(0.005, 0.036, 0.05, 0.0175, 0.11, -0.04),
        box(0.028, 0.008, 0.075, 0, -0.05, -0.0425),
        side(0.05, [[0.09, 0.07], [0.25, 0.055], [0.31, 0.06], [0.32, -0.07], [0.29, -0.075], [0.24, -0.02], [0.13, -0.01], [0.09, 0.0]]),
      ],
      light: [
        side(0.056, [[0.08, 0.022], [-0.13, 0.022], [-0.13, 0.0], [-0.1, -0.025], [-0.02, -0.025], [0.02, -0.012], [0.08, -0.012]]),
        box(0.02, 0.02, 0.12, 0, 0.045, -0.43),
      ],
      dark: [
        side(0.042, [[0.04, -0.01], [-0.005, -0.01], [0.02, -0.125], [0.065, -0.115]]),
        box(0.03, 0.03, 0.05, 0, 0.045, -0.51),
        box(0.054, 0.13, 0.014, 0, -0.005, 0.322),
      ],
      neon: [
        box(0.072, 0.006, 0.18, 0, 0.035, -0.25),
        box(0.052, 0.006, 0.12, 0, 0.03, 0.2),
        box(0.04, 0.006, 0.05, 0, 0.131, -0.04),
        box(0.004, 0.004, 0.002, 0, 0.108, -0.064),
      ],
    },
    slide: { pivot: [0, 0, 0], travel: 0.04, parts: { light: [box(0.014, 0.014, 0.03, 0.036, 0.055, -0.02)] } },
    trigger: { pivot: [0, -0.025, -0.04], parts: { light: [box(0.008, 0.026, 0.008, 0, -0.036, -0.042, [10, 0, 0])] } },
    mag: {
      pivot: [0, 0, 0],
      drop: [0, -0.26, -0.06],
      parts: { dark: [side(0.04, [[-0.075, -0.02], [-0.125, -0.02], [-0.14, -0.095], [-0.17, -0.17], [-0.115, -0.18], [-0.085, -0.1]])] },
    },
    muzzle: [0, 0.045, -0.54],
    sight: { y: 0.108, z: 0.4 },
  },

  // Escopeta de bombeo: cañón y tubo hexagonales, corredera octogonal, portacartuchos al costado.
  shotgun: {
    body: {
      metal: [
        side(0.064, [[0.1, -0.01], [0.1, 0.068], [0.085, 0.085], [-0.17, 0.085], [-0.19, 0.07], [-0.19, 0.0], [-0.05, -0.015]]),
        tube(6, 0.02, 0.48, 0, 0.064, -0.43),
        box(0.046, 0.07, 0.02, 0, 0.042, -0.6),
        box(0.026, 0.008, 0.09, 0, -0.045, 0.01),
      ],
      light: [tube(6, 0.017, 0.4, 0, 0.02, -0.39)],
      dark: [
        side(0.05, [[0.1, 0.068], [0.32, 0.055], [0.335, -0.085], [0.3, -0.09], [0.15, -0.035], [0.09, -0.13], [0.05, -0.125], [0.06, -0.01]]),
        box(0.054, 0.15, 0.014, 0, -0.015, 0.338),
        box(0.01, 0.035, 0.09, 0.036, 0.04, -0.06),
      ],
      neon: [box(0.008, 0.008, 0.008, 0, 0.088, -0.655), box(0.012, 0.008, 0.08, 0.039, 0.04, -0.06), box(0.066, 0.006, 0.2, 0, 0.06, -0.06)],
    },
    pump: {
      pivot: [0, 0.022, -0.34],
      travel: 0.08,
      parts: { dark: [tube(8, 0.032, 0.15, 0, 0.022, -0.34)], neon: [box(0.07, 0.008, 0.12, 0, 0.022, -0.34)] },
    },
    trigger: { pivot: [0, -0.015, -0.005], parts: { light: [box(0.008, 0.026, 0.008, 0, -0.028, -0.008, [10, 0, 0])] } },
    shell: { pivot: [0, 0, 0], parts: { light: [box(0.018, 0.018, 0.05, 0, -0.03, -0.12)], neon: [box(0.02, 0.02, 0.008, 0, -0.03, -0.093)] } },
    muzzle: [0, 0.064, -0.68],
    sight: { y: 0.088, z: 0.36 },
  },

  // Francotirador: visor de tres tramos sobre montura, cerrojo con manija, culata con apoyo de mejilla.
  sniper: {
    body: {
      metal: [
        side(0.056, [[0.12, 0.0], [0.12, 0.06], [-0.06, 0.06], [-0.08, 0.05], [-0.08, 0.0]]),
        tube(6, 0.013, 0.32, 0, 0.035, -0.58),
        box(0.026, 0.008, 0.07, 0, -0.05, 0.01),
        side(0.05, [[0.12, 0.058], [0.36, 0.05], [0.38, 0.04], [0.385, -0.09], [0.355, -0.095], [0.3, -0.04], [0.2, -0.035], [0.14, -0.02], [0.12, -0.02]]),
        tube(6, 0.022, 0.24, 0, 0.105, -0.1),
        tube(6, 0.032, 0.07, 0, 0.105, -0.245),
        tube(6, 0.027, 0.05, 0, 0.105, 0.04),
      ],
      light: [
        side(0.06, [[-0.06, 0.058], [-0.4, 0.058], [-0.42, 0.04], [-0.42, 0.002], [-0.08, 0.0], [-0.06, 0.01]]),
        box(0.046, 0.02, 0.12, 0, 0.068, 0.24),
        box(0.026, 0.035, 0.14, 0, 0.075, -0.1),
      ],
      dark: [
        side(0.042, [[0.075, 0.0], [0.03, 0.0], [0.05, -0.125], [0.095, -0.115]]),
        box(0.036, 0.03, 0.06, 0, 0.035, -0.76),
        box(0.054, 0.145, 0.014, 0, -0.022, 0.39),
      ],
      neon: [box(0.048, 0.004, 0.16, 0, 0.105, -0.1), box(0.058, 0.006, 0.16, 0, 0.03, 0.03)],
    },
    bolt: {
      pivot: [0, 0.062, 0.08],
      travel: 0.07,
      liftRad: 1.2,
      parts: {
        light: [box(0.022, 0.022, 0.1, 0, 0.062, 0.06)],
        metal: [box(0.05, 0.01, 0.012, 0.035, 0.062, 0.09)],
        dark: [box(0.018, 0.018, 0.018, 0.064, 0.058, 0.09)],
      },
    },
    trigger: { pivot: [0, -0.005, 0.005], parts: { light: [box(0.008, 0.026, 0.008, 0, -0.02, 0.002, [10, 0, 0])] } },
    mag: {
      pivot: [0, 0, 0],
      drop: [0, -0.22, 0],
      parts: { dark: [box(0.04, 0.09, 0.07, 0, -0.045, -0.06)], neon: [box(0.042, 0.008, 0.072, 0, -0.088, -0.06)] },
    },
    muzzle: [0, 0.035, -0.79],
    sight: { y: 0.105, z: 0.32 },
  },
};

const MOVING = ['slide', 'trigger', 'mag', 'pump', 'bolt', 'shell'] as const;
export type MovingKind = (typeof MOVING)[number];

/** Todas las piezas de un arma (las fijas y las móviles), para contarlas o recorrerlas. */
export function allPieceSets(model: GunModel): PieceSet[] {
  const sets = [model.body];
  for (const kind of MOVING) {
    const piece = model[kind];
    if (piece) sets.push(piece.parts);
  }
  return sets;
}

export function movingPieces(model: GunModel): [MovingKind, MovingPiece][] {
  return MOVING.flatMap((kind) => {
    const piece = model[kind];
    return piece ? [[kind, piece] as [MovingKind, MovingPiece]] : [];
  });
}
