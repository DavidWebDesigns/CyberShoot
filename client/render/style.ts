import { Block, BLOCK_TABLE_SIZE, type BlockId } from '@cybershoot/shared/blocks';
import { ENV_EMISSIVE_MAX, VIEW_DISTANCE_LOW_M, VIEW_DISTANCE_M } from '@cybershoot/shared/constants';
import type { LightTint } from '@cybershoot/shared/maps/mapDef';

// Todo el estilo visual del juego: colores, neones, luz, niebla, cielo, agua, armas, efectos
// y HUD (docs/arte.md). Se ajusta aquí sin tocar la lógica. Este archivo es solo datos (sin
// Three.js) porque también lo usa el Web Worker que calcula la luz.
//
// Dos temas: NIGHT_THEME (cyberpunk nocturno) y NIGHT_VISION_THEME (verde sobre negro, tecla V).

// ── Paleta del mundo (docs/arte.md → "Paleta del mundo") ───────────

export const PALETTE = {
  skyZenith: '#0B0D1F',
  skyHorizon: '#2A1745',
  concreteDark: '#1C2030',
  concreteMid: '#262B3D',
  concreteLight: '#30364A',
  metal: '#2B3245',
  wetFloor: '#151826',
  neonMagenta: '#FF2BD6',
  neonTurquoise: '#19F5E1',
  neonAcid: '#E6FF3B',
  neonViolet: '#8A5CFF',
  ambient: '#3A3F7A',
  fog: '#1A1630',
} as const;

/** Color de cada tinte de luz del escenario (los neones tiñen la luz por voxel). */
export const LIGHT_TINTS: Record<LightTint, string> = {
  magenta: PALETTE.neonMagenta,
  turquoise: PALETTE.neonTurquoise,
  acid: PALETTE.neonAcid,
  violet: PALETTE.neonViolet,
  cold: '#C8D2F0',
};

// ── Bloques ─────────────────────────────────────────────────────────

/** Patrones que el shader del mundo dibuja sobre las caras (por posición en el mundo). */
export const BlockPattern = {
  NONE: 0,
  /** Juntas de paneles cada `panel` voxeles (concreto prefabricado, losas). */
  PANELS: 1,
  /** Grid holográfico tenue en cada borde de voxel (pisos y paredes técnicas). */
  GRID: 2,
  /** Nervaduras verticales (contenedores, chapa). */
  RIBS: 3,
  /** Anillos cada `panel` voxeles (tubos). */
  RINGS: 4,
  /** Malla de alambre en rombos (recortado). */
  FENCE: 5,
  /** Rejilla de huecos cuadrados (recortado). */
  GRATE: 6,
  /** Baranda: barra arriba y postes (recortado). */
  RAILING: 7,
  /** Escalera de mano: peldaños y largueros (recortado). */
  LADDER: 8,
  /** Pantalla con líneas de escaneo animadas (emisivo). */
  SCREEN: 9,
  /** Tubo de neón: núcleo más claro en el centro de la cara (emisivo). */
  NEON: 10,
} as const;

export interface BlockStyle {
  color: string;
  pattern?: (typeof BlockPattern)[keyof typeof BlockPattern];
  /** Tamaño de panel o anillo, en voxeles. */
  panel?: number;
  /** Brillo propio de 0 a 1 (se multiplica por ENV_EMISSIVE_MAX). */
  emissive?: number;
  /** Luz que emite hacia el cálculo por voxel. */
  light?: { level: number; tint: LightTint };
  /** Piso mojado: charcos que reflejan la luz de los neones (0–1). */
  wet?: number;
  /** Probabilidad (0–1) de que cada voxel de este bloque parpadee de vez en cuando. */
  flicker?: number;
}

export const BLOCK_STYLES: Partial<Record<BlockId, BlockStyle>> = {
  [Block.DIRT]: { color: '#1B1A24' },
  [Block.GRAVEL]: { color: '#23232F' },
  [Block.ASPHALT]: { color: '#16171F', wet: 0.6 },
  [Block.ROAD_LINE]: { color: '#5A5E3A', wet: 0.4 },
  [Block.FLOOR_WET]: { color: PALETTE.wetFloor, pattern: BlockPattern.PANELS, panel: 8, wet: 1 },
  [Block.TECH_FLOOR]: { color: '#181B2B', pattern: BlockPattern.GRID, wet: 0.5 },

  [Block.CONCRETE_DARK]: { color: PALETTE.concreteDark, pattern: BlockPattern.PANELS, panel: 4 },
  [Block.CONCRETE_MID]: { color: PALETTE.concreteMid, pattern: BlockPattern.PANELS, panel: 4 },
  [Block.CONCRETE_LIGHT]: { color: PALETTE.concreteLight, pattern: BlockPattern.PANELS, panel: 4 },
  [Block.TECH_WALL]: { color: '#1E2236', pattern: BlockPattern.GRID },
  [Block.ROOF]: { color: '#1A1D2B', pattern: BlockPattern.PANELS, panel: 6 },
  [Block.METAL]: { color: PALETTE.metal },
  [Block.METAL_PLATE]: { color: '#262C3E', pattern: BlockPattern.PANELS, panel: 2 },
  [Block.PIPE]: { color: '#2E3448', pattern: BlockPattern.RINGS, panel: 4 },
  [Block.TANK]: { color: '#2A3044', pattern: BlockPattern.RIBS },

  [Block.SHELF]: { color: '#323A52' },
  [Block.CRATE]: { color: '#3A3346', pattern: BlockPattern.PANELS, panel: 2 },
  [Block.CRATE_DARK]: { color: '#262434', pattern: BlockPattern.PANELS, panel: 2 },
  [Block.PALLET]: { color: '#3B3530' },
  [Block.CONTAINER_RUST]: { color: '#4A2A2C', pattern: BlockPattern.RIBS },
  [Block.CONTAINER_TEAL]: { color: '#1F3D44', pattern: BlockPattern.RIBS },
  [Block.CONTAINER_OCHRE]: { color: '#4A3F24', pattern: BlockPattern.RIBS },
  [Block.CONTAINER_SLATE]: { color: '#2C3350', pattern: BlockPattern.RIBS },
  [Block.VEHICLE]: { color: '#3A3F55' },
  [Block.VEHICLE_DARK]: { color: '#191B26' },
  [Block.ROCK]: { color: '#2A2833' },
  [Block.RUBBLE]: { color: '#2C2E3A' },

  [Block.FENCE]: { color: '#4A5068', pattern: BlockPattern.FENCE },
  [Block.GRATE]: { color: '#3A4058', pattern: BlockPattern.GRATE },
  [Block.RAILING]: { color: '#4A5068', pattern: BlockPattern.RAILING },
  [Block.LADDER]: { color: '#596079', pattern: BlockPattern.LADDER },

  [Block.WATER]: { color: '#0A1A2A' },

  [Block.NEON_MAGENTA]: { color: PALETTE.neonMagenta, pattern: BlockPattern.NEON, emissive: 1, light: { level: 12, tint: 'magenta' } },
  [Block.NEON_TURQUOISE]: { color: PALETTE.neonTurquoise, pattern: BlockPattern.NEON, emissive: 1, light: { level: 12, tint: 'turquoise' } },
  [Block.NEON_ACID]: { color: PALETTE.neonAcid, pattern: BlockPattern.NEON, emissive: 1, light: { level: 11, tint: 'acid' } },
  [Block.NEON_VIOLET]: { color: PALETTE.neonViolet, pattern: BlockPattern.NEON, emissive: 1, light: { level: 12, tint: 'violet' } },
  [Block.LAMP_COLD]: { color: '#D8E6FF', pattern: BlockPattern.NEON, emissive: 1, light: { level: 14, tint: 'cold' }, flicker: 0.12 },
  [Block.LABEL_LIGHT]: { color: PALETTE.neonTurquoise, emissive: 0.8, light: { level: 6, tint: 'turquoise' } },
  [Block.SCREEN]: { color: '#5A3CFF', pattern: BlockPattern.SCREEN, emissive: 0.9, light: { level: 9, tint: 'violet' } },
};

/** Color de un bloque sin estilo definido (rosa chillón para que se note el olvido). */
export const MISSING_BLOCK_COLOR = '#FF00FF';

// ── Tema nocturno ───────────────────────────────────────────────────

export interface WorldTheme {
  sky: { zenith: string; horizon: string; below: string; horizonBand: number };
  fog: {
    color: string;
    /** Inicio y fin de la niebla como fracción de la distancia de visión. */
    start: number;
    end: number;
    /** Cuánto resisten la niebla los neones (0 = nada, 1 = la ignoran). */
    emissiveResist: number;
  };
  /** Luz ambiental: `tint` = cuánto tiñe del color (0 = blanca, 1 = color puro). */
  ambient: { color: string; tint: number; strength: number };
  /** Luz por voxel: brillo = (nivel / 15) ^ gamma × strength. */
  voxelLight: { strength: number; gamma: number };
  /** Sombreado facetado por cara: +X, −X, +Y, −Y, +Z, −Z. */
  faceShade: readonly [number, number, number, number, number, number];
  /** Oscurecimiento máximo por oclusión ambiental (0–1). */
  aoStrength: number;
  /** Variación de brillo de cada voxel (efecto facetado). */
  cellJitter: number;
  /** Cuánto oscurecen las juntas de paneles. */
  seamDarken: number;
  /** Grid holográfico de pisos y paredes técnicas. */
  grid: { color: string; strength: number };
  /** Reflejo falso de los neones en pisos mojados. */
  wet: { reflect: number; puddleScale: number };
  /** Brillo máximo de los neones del escenario (docs/constantes.md). */
  emissiveMax: number;
  water: { deep: string; shallow: string; alpha: number; reflect: number; ripple: number };
}

export const NIGHT_THEME: WorldTheme = {
  sky: { zenith: PALETTE.skyZenith, horizon: PALETTE.skyHorizon, below: PALETTE.fog, horizonBand: 0.18 },
  fog: { color: PALETTE.fog, start: 0.08, end: 0.95, emissiveResist: 0.35 },
  ambient: { color: PALETTE.ambient, tint: 0.55, strength: 1.0 },
  voxelLight: { strength: 1.7, gamma: 1.8 },
  faceShade: [0.78, 0.72, 1.0, 0.5, 0.86, 0.66],
  aoStrength: 0.55,
  cellJitter: 0.1,
  seamDarken: 0.35,
  grid: { color: '#7A5CFF', strength: 0.45 },
  wet: { reflect: 0.9, puddleScale: 0.09 },
  emissiveMax: ENV_EMISSIVE_MAX,
  water: { deep: '#050B18', shallow: '#123049', alpha: 0.82, reflect: 1.1, ripple: 1 },
};

// ── Letrero faro y siluetas de ciudad ─────────────────────────────

/** Letreros de neón gigantes (MapDef.beaconSigns): se ven desde todo el mapa para orientarse. */
export const BEACON_STYLE = {
  /** Tamaño de cada píxel del letrero (m) y grosor de la placa. */
  pixelM: 1.25,
  pixelFill: 0.86,
  depthM: 0.5,
  /** Margen de la placa oscura alrededor del texto (en píxeles). */
  plateMarginPx: 1,
  plateColor: '#0B0A16',
  /** Giro lento para que se lea desde cualquier lado (rad/s). */
  spinRadS: 0.12,
  /** Pulso suave del brillo. */
  pulse: 0.12,
  pulseHz: 0.35,
  /** Niebla: llega a `fogMax` a `fogDistanceM`; nunca lo tapa del todo. */
  fogDistanceM: 900,
  fogMax: 0.55,
} as const;

/** Ciudad lejana alrededor del mapa: solo siluetas con ventanas, sin colisión. */
export const SKYLINE_STYLE = {
  seed: 4242,
  count: 230,
  /** Distancia al centro del mapa (m). */
  ringMinM: 1300,
  ringMaxM: 2100,
  widthM: [30, 110] as const,
  heightM: [50, 300] as const,
  /** Los edificios más lejanos tienden a ser más altos. */
  heightByDistance: 0.6,
  color: '#0D0A1A',
  /** Bruma: la base se funde con la niebla hasta esta altura (m). */
  hazeHeightM: 140,
  /** Ventanas: celda (ancho × alto en m), fracción encendida y brillo. */
  windowCellM: [5, 4] as const,
  windowLit: 0.09,
  windowBrightness: 0.45,
  windowColors: ['#C8D2F0', '#FF2BD6', '#19F5E1', '#FFB45C', '#8A5CFF'] as const,
  /** Fracción de edificios con una franja de neón cerca de la azotea. */
  accentChance: 0.3,
  accentBrightness: 0.5,
} as const;

// ── Cámara en primera persona ──────────────────────────────────────

/** Sensación de la cámara del jugador (solo visual: no cambia la física ni la puntería real). */
export const CAMERA_FEEL = {
  /** Qué tan rápido la cámara alcanza la altura de los ojos al agacharse o subir un escalón (1/s). */
  eyeSmoothing: 14,
  /** Golpe al aterrizar: velocidad inicial del hundimiento por m/s de impacto, su tope y la rigidez del resorte. */
  landingKick: 0.27,
  landingMaxSpeed: 5.4,
  landingSpring: 120,
  /** Balanceo al correr: altura (m) y metros recorridos por cada ciclo de dos pasos. */
  bobAmplitudeM: 0.03,
  bobStrideM: 4,
  /** Qué tan rápido aparece y se apaga el balanceo (1/s). */
  bobFade: 10,
} as const;

// ── Visión nocturna (tema nightVision) ────────────────────────────

export interface NightVisionTheme {
  /** Rampa del fósforo según el brillo: negro → verde `#39FF6A` → casi blanco. */
  ramp: { dark: string; mid: string; bright: string };
  /** Brillo a partir del cual se llega a `mid` y a `bright` (0–1). */
  rampMid: number;
  exposure: number;
  vignette: number;
  grain: number;
  scanlines: number;
  /** Parpadeo del fósforo mientras se encienden (0–1). */
  powerOnFlicker: number;
  /** En el mundo: iluminador infrarrojo de las gafas (fuerza y alcance en m). */
  irStrength: number;
  irRangeM: number;
  /** Cuánto amplifican la luz que ya había (lo iluminado se lava a blanco) y los neones. */
  gain: number;
  emissiveGain: number;
  /** Grid brillante en los bordes de los voxeles; se apaga con la distancia. */
  grid: { strength: number; fadeM: number };
  /** Jugadores y muñecos: resaltados casi blancos. */
  actorBoost: number;
}

export const NIGHT_VISION_THEME: NightVisionTheme = {
  ramp: { dark: '#000000', mid: '#39FF6A', bright: '#E6FFEC' },
  rampMid: 0.5,
  exposure: 1.1,
  vignette: 0.75,
  grain: 0.09,
  scanlines: 0.14,
  powerOnFlicker: 0.35,
  irStrength: 0.42,
  irRangeM: 32,
  gain: 2.6,
  emissiveGain: 3,
  grid: { strength: 0.55, fadeM: 26 },
  actorBoost: 2.4,
};

/**
 * Cómo de brillante "ven" las gafas lo que se mira, para el encandilamiento (los tiempos y el
 * umbral están en shared/constants.ts). Se lanzan rayos en un cono alrededor de la mira.
 */
export const GLARE_SAMPLING = {
  /** Radio del cono (grados), rayos en el anillo (más uno al centro, que pesa doble) y alcance (m). */
  coneDeg: 7,
  ringRays: 8,
  rangeM: 40,
  /** Brillo de lo que toca cada rayo: neón o lámpara, superficie iluminada, cielo abierto o lejos. */
  emissive: 1,
  litSurface: 0.55,
  openAir: 0.5,
  /** Cada cuánto se vuelve a medir (s). */
  intervalS: 1 / 20,
} as const;

// ── Jugador, armas y efectos ──────────────────────────────────────

/** Color de neón con que empieza un jugador nuevo (el primero de la paleta). */
export const PLAYER_DEFAULT_NEON = '#00E5FF';

/**
 * Paleta de 16 colores de la pantalla de nombre (docs/personajes.md). Todos dentro del rango de
 * luminosidad permitido y bien distintos entre sí (más que PLAYER_COLOR_MIN_DISTANCE), así dos
 * jugadores que eligen colores distintos de la paleta nunca necesitan ajuste.
 */
export const PLAYER_PALETTE = [
  '#00E5FF',
  '#5CC8FF',
  '#2B7BFF',
  '#7A5CFF',
  '#C04DFF',
  '#FF2BD6',
  '#FF7DBA',
  '#FF3B8B',
  '#FF3B3B',
  '#FF7A1F',
  '#FFB300',
  '#E6FF3B',
  '#8DFF2B',
  '#2BFF6E',
  '#19F5C8',
  '#12B5A6',
] as const;

/** Maniquí de los jugadores (client/render/soldier.ts) y modelo de Blender (materiales Body, Accent, Visor). */
export const SOLDIER_STYLE = {
  /** Armadura gris metálico medio (borrador-2.jpg) y piezas oscuras (cuello, cinturón, manos, suelas). */
  armor: '#6C7486',
  armorDark: '#2E3442',
  /** Visor con las gafas de visión nocturna puestas: verde y más brillante (delata al que las usa). */
  visorNightVision: '#39FF6A',
  visorNightVisionEmissive: 1.8,
  /** Brillo del contorno (del color del jugador). */
  outlineEmissive: 0.8,
  /** Animación procedural: metros por ciclo de paso, giro de piernas y brazos (rad) al correr. */
  strideM: 1.7,
  legSwing: 0.62,
  kneeBend: 0.95,
  armSwing: 0.45,
  /** Codos un poco doblados en reposo (rad) e inclinación hacia adelante al correr. */
  elbowRest: 0.25,
  runLean: 0.12,
  /** Cuánto del ángulo de la cámara (pitch) se ve en el pecho y en la cabeza. */
  pitchChest: 0.35,
  pitchHead: 0.55,
  /** Suavizado de la velocidad, de agacharse y del giro de piernas (1/s). */
  smoothing: 10,
} as const;

/**
 * Combate en red: destello al recibir un impacto, brillo de la protección al reaparecer
 * (pulsos por segundo y fuerza 0–1) y cuánto se ve el cuerpo tras la baja antes de desaparecer.
 */
export const COMBAT_FEEL = {
  hitFlashS: 0.12,
  protectedPulseHz: 2.5,
  protectedGlow: { min: 0.15, max: 0.45 },
  /** Cámara al morir: sube y se aleja un poco del cuerpo, mirando al que te eliminó (m, 1/s). */
  deathCam: { riseM: 2.2, backM: 2.5, ease: 2.5 },
  /**
   * Espectador (modos por rondas): pasados `delayS` de la cámara de muerte, la cámara sigue a un
   * compañero vivo desde atrás (`backM`) y arriba de sus ojos (`upM`), mirando `lookM` por delante
   * de su mira; se acerca a esa posición con `ease` (1/s) y nunca atraviesa una pared.
   */
  spectator: { delayS: 2, backM: 2.6, upM: 0.45, lookM: 8, ease: 10 },
} as const;

/** Nombres sobre los demás jugadores: hasta qué distancia se ven (m) y altura sobre la cabeza. */
export const NAME_TAG_STYLE = {
  maxDistanceM: 45,
  aboveHeadM: 0.35,
} as const;

/** Vista previa del personaje en la pantalla de nombre. */
export const PREVIEW_STYLE = {
  /** Vueltas por segundo (rad/s). */
  spinRadS: 0.7,
  /** Fondo detrás del maniquí y luz ambiental. */
  background: '#0B0D1F',
  light: 1.8,
} as const;

/**
 * Corrección de la predicción: si el servidor corrige la posición propia, la diferencia se
 * absorbe de a poco (1/s) en vez de saltar; más de `snapM` se toma como teletransporte.
 */
export const NET_SMOOTHING = {
  correctionDecay: 12,
  snapM: 2,
} as const;

/** Franja de neón de cada arma: identifica el tipo de arma, no al jugador (docs/arte.md → Armas). */
export const WEAPON_STYLE = {
  neon: { pistol: '#C8D6FF', smg: '#3BE8FF', rifle: '#B45CFF', shotgun: '#FFC23B', sniper: '#FF3B6B' },
  /** Metal oscuro facetado del arma, un tono más claro para piezas y uno casi negro (empuñaduras, cargadores). */
  metal: '#30364A',
  metalLight: '#4C5570',
  dark: '#232837',
  /** Luz de presentación del arma en primera persona (color e intensidad juntos). */
  keyLight: '#6A7598',
  /** Brillo extra de los neones del arma en cada disparo (se suma a 1 y se apaga en ~0.1 s). */
  shotGlow: 1.2,
  /**
   * Tope de triángulos de cada arma en primera persona: el triple de los primeros modelos de
   * cajas (4, 7, 8, 7 y 9 cajas de 12 triángulos), para que sigan siendo baratas en celular.
   */
  triangleBudget: { pistol: 144, smg: 252, rifle: 288, shotgun: 252, sniper: 324 },
  /** Campo de visión de la cámara del arma en primera persona (grados). */
  viewmodelFov: 58,
} as const;

/**
 * Lo que hay en el piso (docs/arte.md → Armas): el arma (o la caja de munición) flota y gira
 * sobre una base hexagonal con un anillo de neón del color del arma (WEAPON_STYLE.neon), para
 * reconocerla de lejos. Medidas en m.
 */
export const DROP_STYLE = {
  /** Base hexagonal: radio hasta las puntas, alto y color (metal oscuro). */
  baseRadiusM: 0.46,
  baseHeightM: 0.07,
  base: '#2A3042',
  /** Anillo de neón sobre el borde de la base: ancho, alto y brillo. */
  ringWidthM: 0.05,
  ringHeightM: 0.025,
  ringEmissive: 1,
  /** Lo que flota: altura de su centro sobre el piso, cuánto sube y baja (a qué ritmo) y cuánto gira. */
  floatM: 0.7,
  bobM: 0.06,
  bobHz: 0.45,
  spinRadS: 1.1,
  /** El arma flotando, un poco más grande que la real para leerla de lejos (la granada, mucho más). */
  gunScale: 1.25,
  grenadeScale: 2.4,
  /** Caja de munición: color del anillo y de la franja, y de la caja. */
  ammo: '#B8FF3B',
  ammoBox: '#3B4636',
  ammoLid: '#56634E',
  /** Lo que soltó un jugador parpadea sus últimos segundos antes de desaparecer. */
  blinkS: 5,
  blinkHz: 4,
  /** Más lejos que esto no se dibuja (la niebla ya lo tapa). */
  drawDistanceM: 150,
} as const;

/** Muñecos de prueba de la fase 3 (mismo estilo de maniquí que tendrán los jugadores). */
export const DUMMY_STYLE = {
  armor: '#5A6273',
  armorDark: '#363C4C',
  neon: '#FF5A1F',
  /** Contorno de 2 px (casco invertido): ancho en m por cada m de distancia, y mínimo. */
  outlinePerM: 0.0028,
  outlineMinM: 0.012,
  /** Destello blanco al recibir un impacto (s). */
  hitFlashS: 0.12,
} as const;

/** Iluminación de personajes y arma (que no usan la luz por voxel). */
export const ACTOR_LIGHT = {
  /** Brillo con luz ambiental (fuera de zonas oscuras) y dentro de una zona oscura. */
  lit: 1,
  dark: 0.05,
  /** Cómo se suaviza el cambio al entrar o salir de una zona oscura (1/s). */
  fade: 6,
} as const;

export const EFFECTS_STYLE = {
  /** Trazadoras: duran 80 ms y se ven con el color del que dispara. */
  tracerS: 0.08,
  tracerWidthM: 0.018,
  tracerBrightness: 1.6,
  /** Fogonazo: cuánto dura y la luz que da al lugar (color, fuerza, alcance en m). */
  muzzleFlashS: 0.05,
  muzzleLight: { color: '#FFD9A0', intensity: 2.4, rangeM: 9, durationS: 0.07 },
  /** Chispas de triángulos al pegar en una pared, y destello en la superficie. */
  sparks: { count: 7, speed: 5, lifeS: 0.35, sizeM: 0.05, color: '#FFE3B0', gravity: 14 },
  impactFlash: { sizeM: 0.35, lifeS: 0.12, color: '#FFF2D8' },
  /** Impacto en un muñeco: chispas de su color. */
  bodySparks: { count: 5, color: '#FF8A4A' },
  /** Baja: estallido de triángulos del color de los neones del jugador. */
  deathBurst: { count: 46, speed: 4.5, lifeS: 0.9, sizeM: 0.09, gravity: 6, heightM: 1.0 },
} as const;

/**
 * Granadas (docs/jugador-y-armas.md → Granadas y docs/arte.md → Efectos): poliedros low poly con
 * una franja de luz del color de su tipo que parpadea más rápido antes de explotar, el arco al
 * apuntar y lo que deja cada una. Medidas en m, tiempos en s.
 */
export const GRENADE_STYLE = {
  /** Color de cada tipo (franja, anillo del drop, arco, explosión e icono del HUD). */
  neon: {
    frag: '#FF7A1F',
    flash: '#F4F8FF',
    smoke: '#9AA3B8',
    poison: '#A24DFF',
    incendiary: '#FF3B1F',
    emp: '#3B8BFF',
    sensor: '#FF2E4D',
    cryo: '#7FE9FF',
  },
  /** Letra del icono del HUD. */
  letter: { frag: 'F', flash: 'C', smoke: 'H', poison: 'V', incendiary: 'I', emp: 'P', sensor: 'S', cryo: 'R' },
  /** Cuerpo de metal oscuro; en vuelo se dibuja más grande para verla. */
  body: '#3A4154',
  flyingScale: 1.6,
  /** Parpadeo de la franja: de `blinkHz` a `blinkFastHz` en el último segundo. */
  blinkHz: 2,
  blinkFastHz: 9,
  /** Arco al preparar: color de la línea (el del tipo) y brillo, y el anillo del radio de efecto. */
  arcBrightness: 1.4,
  /** El arco sale de la mano: a la derecha y abajo de los ojos (m), y se junta con la trayectoria en blendM. */
  arcHand: { rightM: 0.35, downM: 0.35, blendM: 5 },
  ringWidthM: 0.12,
  /** Explosión: esfera de wireframe que crece hasta el radio, luz y lluvia de triángulos. */
  blastS: 0.45,
  blastLight: { intensity: 6, rangeM: 18, durationS: 0.25 },
  shards: { count: 70, speed: 11, lifeS: 1.1, sizeM: 0.12, gravity: 12 },
  /** Onda en el piso. */
  waveS: 0.6,
  /** Humo: cubitos grises, cuántos, de qué tamaño, cuánto tardan en llenarse y en irse. */
  smoke: { color: '#5E6577', cubes: 150, sizeM: [0.7, 1.5] as const, inS: 1.2, outS: 2.5, driftMS: 0.25, heightM: 1.6 },
  /** Charco venenoso: violeta, brillo y burbujas de vapor por segundo. */
  poison: { color: '#8A2BFF', brightness: 0.42, vaporPerS: 14 },
  /** Fuego del piso. */
  fire: { color: '#FF6A1F', hot: '#FFD23B', brightness: 0.75, flamesPerS: 55 },
  /** Pulso EMP: onda azul. */
  emp: { color: '#3B8BFF', sparks: 40 },
  /** Sensor: pulso rojo y cuánto se ve el sensor pegado después del último pulso. */
  sensor: { color: '#FF2E4D', pulseS: 0.8, lingerS: 0.6 },
  /** Criogénica: escarcha en el piso que se derrite. */
  cryo: { color: '#BDF6FF', frostS: 3 },
  /** Indicador de granada cerca en el HUD: se muestra hasta su radio + esto. */
  warnMarginM: 2,
} as const;

/** Botiquines (docs/jugador-y-armas.md → Botiquines): caja clara con una cruz de neón verde azulada (nunca la cruz roja). */
export const MEDKIT_STYLE = {
  neon: '#2FD3B0',
  box: '#D9E2EC',
  lid: '#AEB9C8',
} as const;

/**
 * Estados alterados en pantalla (docs/jugador-y-armas.md → Estados alterados): color del icono de
 * cada uno y de su efecto, y la fuerza de los efectos de cámara.
 */
export const STATUS_STYLE = {
  color: {
    poisoned: '#B04DFF',
    blinded: '#FFFFFF',
    dazzled: '#F4FFF6',
    stunned: '#FFD23B',
    interference: '#3B8BFF',
    revealed: '#FF2E4D',
    burning: '#FF6A1F',
    slowed: '#7FE9FF',
  },
  /** Texto corto del icono. */
  label: {
    poisoned: 'VENENO',
    blinded: 'CEGADO',
    dazzled: 'ENCANDILADO',
    stunned: 'ATURDIDO',
    interference: 'INTERFERENCIA',
    revealed: 'DETECTADO',
    burning: 'QUEMADO',
    slowed: 'RALENTIZADO',
  },
  /** Cegado: la pantalla queda blanca entera hasta que le queda esto (s) y luego se desvanece. */
  blindFadeS: 1.2,
  /** Aturdido: temblor de la cámara (rad) y a qué ritmo (Hz). */
  stunShakeRad: 0.012,
  stunShakeHz: 9,
  /** Veneno: borde violeta que late (Hz). */
  poisonPulseHz: 1.6,
  /** Humo con la cámara adentro: color del velo. */
  smokeVeil: '#4A5061',
  /** Lo que se ve de los demás: brasas (quemado), hielo (ralentizado), curándose y revelado. */
  embersPerS: 18,
  icePerS: 8,
  healPerS: 10,
  heal: '#2FD3B0',
  revealed: '#FF2E4D',
} as const;

/** Colores del HUD (docs/arte.md → Interfaz). El CSS los toma como variables. */
export const HUD_STYLE = {
  text: '#D8E4FF',
  dim: '#8A93B8',
  accent: '#19F5E1',
  plate: 'rgba(8, 10, 24, 0.62)',
  /** Fondo de paneles grandes sobre el juego (marcador): casi opaco para leer bien. */
  plateSolid: 'rgba(6, 8, 20, 0.9)',
  health: '#2BFFB0',
  healthLow: '#FF3B5C',
  ammoLow: '#FFB43B',
  battery: '#39FF6A',
  batteryLow: '#FF3B5C',
  /** Mira: clara sobre fondo oscuro, oscura sobre un neón, verde con visión nocturna. */
  crosshair: '#F2FBFF',
  crosshairOnBright: '#10142A',
  crosshairNv: '#39FF6A',
  hit: '#FFFFFF',
  headshot: '#FFD23B',
  kill: '#FF3B5C',
  /** Encandilamiento: blanco con un toque verde. */
  glare: '#F4FFF6',
  /** Daño recibido: indicador de dirección y borde rojo de la pantalla. */
  hurt: '#FF2E4D',
  /** Protección al reaparecer. */
  shield: '#7FE9FF',
  /** Aviso "E · RECOGER" (el borde va del color del arma). */
  pickup: '#E9F2FF',
  /** Equipos de los modos por equipos (docs/arte.md): azul eléctrico y naranja, aptos para daltónicos. */
  teamBlue: '#1F5CFF',
  teamOrange: '#FF5A1F',
  /** MVP y ganador en la pantalla de fin de partida. */
  mvp: '#FFD23B',
} as const;

/**
 * Colores de los equipos (docs/arte.md → Prioridad número uno): en los modos por equipos los neones de todos
 * los soldados de un equipo van de su color, sin importar el que eligió cada uno. [azul, naranja].
 */
export const TEAM_COLORS: [string, string] = [HUD_STYLE.teamBlue, HUD_STYLE.teamOrange];
export const TEAM_NAMES: [string, string] = ['AZUL', 'NARANJA'];

/**
 * Modo daltónico (Ajustes → Interfaz): otra pareja de colores para los equipos. Violeta oscuro y
 * amarillo claro se distinguen por el brillo, no solo por el tono.
 */
const COLORBLIND_TEAMS = { colors: ['#8A4DFF', '#FFE14A'], names: ['VIOLETA', 'AMARILLO'] } as const;

/** Cambia la pareja de colores de los equipos; quien ya pintó con ella tiene que repintar. */
export function setColorblindTeams(on: boolean): void {
  [TEAM_COLORS[0], TEAM_COLORS[1]] = on ? COLORBLIND_TEAMS.colors : [HUD_STYLE.teamBlue, HUD_STYLE.teamOrange];
  [TEAM_NAMES[0], TEAM_NAMES[1]] = on ? COLORBLIND_TEAMS.names : ['AZUL', 'NARANJA'];
}

/** Minimapa (client/hud/minimap.ts): el plano es un corte del mundo a `cutM` metros del piso. */
export const MINIMAP_STYLE = {
  cutM: 1.5,
  background: 'rgba(7, 4, 15, 0.62)',
  border: 'rgba(0, 229, 255, 0.45)',
  wallRgba: [150, 170, 215, 165],
  waterRgba: [0, 120, 170, 120],
  zone: '#FF3B3B',
  nextZone: '#FFFFFF',
} as const;

/** Colores de la mira que ofrece Ajustes → Interfaz (el primero es el normal). */
export const CROSSHAIR_COLORS = [
  { name: 'Blanca', color: HUD_STYLE.crosshair },
  { name: 'Cian', color: '#19F5E1' },
  { name: 'Verde', color: '#5CFF6A' },
  { name: 'Amarilla', color: '#FFE14A' },
  { name: 'Magenta', color: '#FF5CF0' },
  { name: 'Roja', color: '#FF4B5C' },
] as const;

/** Calidad de gráficos (Ajustes → Gráficos). En móvil la de fábrica es Baja; en PC, Alta. */
export interface GraphicsPreset {
  viewDistanceM: number;
  /** Resolución interna: fracción de la normal (la de la pantalla con tope MAX_PIXEL_RATIO). */
  resolution: number;
  /** Sombra de contacto bajo los personajes. */
  shadows: boolean;
  /** Reflejos falsos en el piso mojado y el agua. */
  reflections: boolean;
  /** Visión nocturna con grano, líneas, viñeta y suavizado; si no, solo el cambio de color. */
  fullNightVision: boolean;
}

export const GRAPHICS_PRESETS: Readonly<Record<'low' | 'medium' | 'high', GraphicsPreset>> = {
  low: { viewDistanceM: VIEW_DISTANCE_LOW_M, resolution: 0.75, shadows: false, reflections: false, fullNightVision: false },
  medium: { viewDistanceM: 150, resolution: 0.9, shadows: true, reflections: true, fullNightVision: true },
  high: { viewDistanceM: VIEW_DISTANCE_M, resolution: 1, shadows: true, reflections: true, fullNightVision: true },
};

/**
 * Borde del área jugable (docs/mapa.md → Áreas jugables): donde el borde corta un paso abierto
 * (portones, puertas, los pasillos al subnivel) se ve una pared de grid translúcida que se puede
 * mirar pero no cruzar. Líneas cada `cellM`, una franja que sube cada `scanS` segundos.
 */
export const PLAY_AREA_WALL_STYLE = {
  color: '#19F5E1',
  opacity: 0.32,
  cellM: 0.5,
  lineWidth: 0.06,
  scanS: 3,
  /** Se separa así de la cara del borde (m), hacia adentro, para no pelear con la pared real. */
  insetM: 0.01,
} as const;

/**
 * Zona de Rey de la Colina (docs/arte.md → Efectos): cuadro holográfico en el piso con un borde
 * que sube un poco, y una columna de luz en el centro que llega hasta el techo (se ve desde toda
 * la bodega). Ámbar si está libre; del color de quien suma (su equipo, o el neón del jugador sin
 * equipos); blanca y parpadeando si está disputada. Durante el aviso, la siguiente se asoma tenue.
 */
export const HILL_STYLE = {
  neutral: '#FFB400',
  contested: '#FFFFFF',
  /** Parpadeo de la zona disputada (veces por segundo). */
  contestedBlinkHz: 3,
  /** Piso: grilla cada `cellM`, líneas de `lineWidth` y borde de `borderM` (m); relleno tenue. */
  floorOpacity: 0.55,
  cellM: 1,
  lineWidth: 0.05,
  borderM: 0.3,
  /** Borde que sube del piso alrededor de la zona (m). */
  rimHeightM: 0.8,
  /** Columna: radio (m), alto como mucho (m; si antes hay techo, llega al techo) y opacidad. */
  columnRadiusM: 1.1,
  columnMaxM: 30,
  columnOpacity: 0.5,
  /** Franjas que suben por la columna y el borde: una cada `scanS` segundos. */
  scanS: 2.2,
  /** La siguiente zona durante el aviso: así de tenue, latiendo. */
  nextOpacity: 0.35,
  /** Se separa del piso (m) para no pelear con él. */
  liftM: 0.03,
  /** HUD: la zona está arriba o abajo de uno desde esta diferencia de altura (m). */
  hudLevelM: 2.5,
} as const;

/**
 * Zona que se cierra de Último en pie (docs/modos.md → "el mundo se des-renderiza"): una pared de
 * escaneo roja en el borde (grid translúcido con franjas que suben), el borde del próximo círculo
 * tenue y, en el shader del mundo, lo de afuera en wireframe gris parpadeante (con una franja de
 * `bandM` donde los bloques se van desconectando de a uno: al avanzar el borde, unos 2 s).
 */
export const ZONE_STYLE = {
  wall: '#FF3B3B',
  wallOpacity: 0.42,
  /** La pared va de `baseM` a `heightM` (m, alturas del mundo). */
  baseM: -12,
  heightM: 120,
  /** Grid de la pared cada `cellM` (m) y franjas que suben cada `scanS` segundos. */
  cellM: 4,
  lineWidth: 0.08,
  scanS: 2.5,
  /** Lados del cilindro (con 500 m de radio, cada uno mide unos 20 m). */
  segments: 160,
  /** De cerca se ve más (a menos de `nearM` m, pleno; a `farM` m, `farOpacity`). */
  nearM: 30,
  farM: 400,
  farOpacity: 0.45,
  /** El próximo círculo: blanco, tenue. */
  next: '#FFFFFF',
  nextOpacity: 0.16,
  /** Fuera de la zona, en el shader del mundo. */
  wire: '#9AA0AE',
  edgeGlow: '#FF3B3B',
  bandM: 6.7,
  /** Fuera de la zona, la pantalla se tiñe de rojo así. */
  outsideTint: 0.16,
} as const;

/**
 * Sonidos generados con Web Audio (docs/hud-movil-ajustes.md → Sonido). Volúmenes 0–1.
 * Pasos: uno cada `strideM` recorridos; se oyen de lejos hasta FOOTSTEP_HEAR_RADIUS_M
 * (shared/constants.ts) y a máximo volumen dentro de `fullVolumeM`.
 */
export const AUDIO_STYLE = {
  master: 0.8,
  footstep: { strideM: 2, volume: 0.55, ownVolume: 0.22, fullVolumeM: 2, lengthS: 0.09, lowpassHz: 900, thumpHz: 75 },
  waterStep: { volume: 0.5, bandpassHz: 1600, lengthS: 0.16 },
  /** Aterrizaje: suena desde una caída de `minFallM` y `boost` veces más fuerte que un paso. */
  landing: { minFallM: 0.6, boost: 1.4 },
  hitmarker: { volume: 0.35, bodyHz: 1900, headHz: 2600, killHz: 1300, lengthS: 0.07 },
  hurt: { volume: 0.4, hz: 120, lengthS: 0.12 },
  /** Explosiones de granada: se oyen hasta `hearM`, a pleno dentro de `fullVolumeM`. */
  blast: { volume: 0.9, hearM: 140, fullVolumeM: 6, lengthS: 0.9, lowpassHz: 700 },
  /** Aturdido: el resto del sonido se apaga a `muffleHz` y suena un zumbido agudo. */
  stun: { muffleHz: 500, ringHz: 3300, ringVolume: 0.05 },
  /** Botiquín terminado. */
  heal: { volume: 0.25, hz: 880 },
  /** Último en pie: "glitch" digital cuando el borde de la zona empieza a cerrarse. */
  glitch: { volume: 0.3, hz: 220, steps: 7, stepS: 0.045 },
} as const;

// ── Bajo el agua ───────────────────────────────────────────────────

/** Velo de pantalla cuando los ojos quedan bajo el agua (pozo, canal). */
export const UNDERWATER_STYLE = { color: '#04202E', opacity: 0.72 } as const;

// ── Tablas para el shader y el worker ──────────────────────────────

/** Luz que emite cada id de bloque (R4 G4 B4 empaquetado; 0 = no emite). */
export function blockEmissionTable(tintToPacked: (hex: string, level: number) => number): Uint16Array {
  const table = new Uint16Array(BLOCK_TABLE_SIZE);
  for (const [id, style] of Object.entries(BLOCK_STYLES)) {
    if (style.light) table[Number(id)] = tintToPacked(LIGHT_TINTS[style.light.tint], style.light.level);
  }
  return table;
}

/** Sombra de contacto bajo los personajes (gráficos en Media y Alta). */
export const CONTACT_SHADOW = { sizeM: 1.3, opacity: 0.6, maxHeightM: 3 };
