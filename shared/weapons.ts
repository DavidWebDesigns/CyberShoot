import { HEADSHOT_MULT, MAX_SNIPERS_ON_MAP, SPEED_RUN } from './constants';

// Tabla de armas (docs/jugador-y-armas.md → "Armas"). Todo número de un arma vive aquí;
// docs/constantes.md es la referencia. Ángulos en grados, distancias en metros.
//
// Dispersión: radio del cono en el que sale la bala. Suma lo del arma quieta, lo que agrega
// moverse y estar en el aire, y el "bloom" de los disparos seguidos; agacharse y apuntar la
// achican. Retroceso: un patrón fijo por arma (sube los primeros disparos y luego oscila de
// lado a lado), así se puede aprender a compensarlo bajando el mouse.

export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper';
export type WeaponSlot = 'primary' | 'secondary';

export interface WeaponDef {
  id: WeaponId;
  /** Nombre para el HUD. */
  name: string;
  /** 'secondary' = la pistola inicial; 'primary' = las que se recogen del mapa. */
  slot: WeaponSlot;
  /** Daño de cada bala (o de cada perdigón). */
  damage: number;
  /** Balas por disparo: 1, o los perdigones de la escopeta. */
  pellets: number;
  /** Disparos por segundo. */
  fireRate: number;
  /** true = dispara mientras se mantiene el clic; false = un disparo por clic. */
  automatic: boolean;
  magazine: number;
  reloadS: number;
  /** Cargadores de reserva al recoger el arma (la pistola tiene reserva infinita). */
  reserveMags: number;
  infiniteReserve: boolean;
  /** Alcance máximo de la bala. */
  rangeM: number;
  /** Daño completo hasta startM; baja en línea recta hasta minMult × daño en endM. */
  falloff: { startM: number; endM: number; minMult: number };
  spread: {
    /** Quieto, de pie, desde la cadera. */
    baseDeg: number;
    /** Extra corriendo a SPEED_RUN (proporcional a la velocidad). */
    moveDeg: number;
    /** Extra en el aire. */
    airDeg: number;
    crouchMult: number;
    /** Multiplicador con el arma a la cara (clic derecho). */
    aimMult: number;
    /** Lo que suma cada disparo seguido, su tope y lo rápido que se recupera (°/s). */
    perShotDeg: number;
    maxBloomDeg: number;
    recoverDegS: number;
    /** Escopeta: cono de los perdigones alrededor del disparo. */
    pelletDeg: number;
  };
  recoil: {
    /** Cuánto sube la mira cada disparo. */
    kickDeg: number;
    /** Los primeros disparos suben de lleno; después, kickDeg × settleMult. */
    riseShots: number;
    settleMult: number;
    /** Vaivén lateral del patrón (amplitud) y disparos por ciclo. */
    swayDeg: number;
    swayPeriod: number;
    /** La mira vuelve sola a donde estaba a este ritmo (°/s). */
    recoverDegS: number;
  };
  /** Campo de visión vertical al apuntar (grados). */
  aimFovDeg: number;
  /** Mira telescópica (francotirador): al apuntar se ve el visor. */
  scope: boolean;
  /** Multiplicador de velocidad al moverse con el arma en la mano. */
  moveSpeedMult: number;
}

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  pistol: {
    id: 'pistol',
    name: 'Pistola',
    slot: 'secondary',
    damage: 25,
    pellets: 1,
    fireRate: 4,
    automatic: false,
    magazine: 12,
    reloadS: 1.5,
    reserveMags: 0,
    infiniteReserve: true,
    rangeM: 150,
    falloff: { startM: 20, endM: 50, minMult: 0.6 },
    spread: { baseDeg: 0.5, moveDeg: 1.6, airDeg: 4, crouchMult: 0.8, aimMult: 0.5, perShotDeg: 0.7, maxBloomDeg: 3, recoverDegS: 6, pelletDeg: 0 },
    recoil: { kickDeg: 1.3, riseShots: 1, settleMult: 1, swayDeg: 0.35, swayPeriod: 4, recoverDegS: 9 },
    aimFovDeg: 60,
    scope: false,
    moveSpeedMult: 1,
  },
  smg: {
    id: 'smg',
    name: 'SMG',
    slot: 'primary',
    damage: 20,
    pellets: 1,
    fireRate: 12,
    automatic: true,
    magazine: 30,
    reloadS: 2,
    reserveMags: 2,
    infiniteReserve: false,
    rangeM: 150,
    falloff: { startM: 12, endM: 35, minMult: 0.55 },
    // Buena corriendo: moverse casi no la abre.
    spread: { baseDeg: 1.1, moveDeg: 0.6, airDeg: 3, crouchMult: 0.85, aimMult: 0.6, perShotDeg: 0.22, maxBloomDeg: 3, recoverDegS: 8, pelletDeg: 0 },
    recoil: { kickDeg: 0.45, riseShots: 8, settleMult: 0.35, swayDeg: 0.55, swayPeriod: 10, recoverDegS: 8 },
    aimFovDeg: 62,
    scope: false,
    moveSpeedMult: 1,
  },
  rifle: {
    id: 'rifle',
    name: 'Rifle',
    slot: 'primary',
    damage: 30,
    pellets: 1,
    fireRate: 9,
    automatic: true,
    magazine: 30,
    reloadS: 2.5,
    reserveMags: 2,
    infiniteReserve: false,
    rangeM: 250,
    falloff: { startM: 30, endM: 80, minMult: 0.7 },
    // Todoterreno: preciso quieto, castiga disparar corriendo.
    spread: { baseDeg: 0.35, moveDeg: 3, airDeg: 5, crouchMult: 0.75, aimMult: 0.4, perShotDeg: 0.28, maxBloomDeg: 4, recoverDegS: 7, pelletDeg: 0 },
    recoil: { kickDeg: 0.7, riseShots: 9, settleMult: 0.3, swayDeg: 0.85, swayPeriod: 14, recoverDegS: 7 },
    aimFovDeg: 55,
    scope: false,
    moveSpeedMult: 1,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Escopeta',
    slot: 'primary',
    damage: 8,
    pellets: 10,
    fireRate: 1.2,
    automatic: false,
    magazine: 6,
    reloadS: 3,
    reserveMags: 2,
    infiniteReserve: false,
    rangeM: 40,
    falloff: { startM: 6, endM: 25, minMult: 0.25 },
    spread: { baseDeg: 0.3, moveDeg: 1, airDeg: 2, crouchMult: 0.9, aimMult: 0.85, perShotDeg: 0, maxBloomDeg: 0, recoverDegS: 0, pelletDeg: 5.5 },
    recoil: { kickDeg: 4, riseShots: 1, settleMult: 1, swayDeg: 0.6, swayPeriod: 2, recoverDegS: 12 },
    aimFovDeg: 65,
    scope: false,
    moveSpeedMult: 1,
  },
  sniper: {
    id: 'sniper',
    name: 'Francotirador',
    slot: 'primary',
    damage: 90,
    pellets: 1,
    fireRate: 0.8,
    automatic: false,
    magazine: 5,
    reloadS: 3.5,
    reserveMags: 2,
    infiniteReserve: false,
    rangeM: 400,
    falloff: { startM: 150, endM: 300, minMult: 0.85 },
    // Desde la cadera es muy impreciso; con el visor, exacto si estás quieto.
    spread: { baseDeg: 6, moveDeg: 6, airDeg: 10, crouchMult: 1, aimMult: 0.01, perShotDeg: 0, maxBloomDeg: 0, recoverDegS: 0, pelletDeg: 0 },
    recoil: { kickDeg: 5, riseShots: 1, settleMult: 1, swayDeg: 0.5, swayPeriod: 2, recoverDegS: 6 },
    aimFovDeg: 20,
    scope: true,
    moveSpeedMult: 0.9,
  },
};

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && Object.hasOwn(WEAPONS, value);
}

/** El arma con la que empiezan y reaparecen todos. */
export const STARTING_WEAPON: WeaponId = 'pistol';
/** Armas principales (las que se recogen del mapa), en el orden de la tabla. */
export const PRIMARY_WEAPONS: readonly WeaponId[] = (Object.keys(WEAPONS) as WeaponId[]).filter((id) => WEAPONS[id].slot === 'primary');

// ── Granadas (docs/jugador-y-armas.md → Granadas) ───────────────────
// La física (rebotes, agua) y las reglas de daño están en shared/grenades.ts; los estados que
// aplican, en shared/status.ts. Aquí, lo propio de cada tipo.

export type GrenadeId = 'frag' | 'flash' | 'smoke' | 'poison' | 'incendiary' | 'emp' | 'sensor' | 'cryo';

export interface GrenadeDef {
  id: GrenadeId;
  /** Nombre para el HUD y el kill feed. */
  name: string;
  /** Mecha desde el lanzamiento (s). null = se rompe al impactar (venenosa). Sensor: desde que se pega. */
  fuseS: number | null;
  /** Radio de efecto (m): el que se muestra en el arco al apuntar. */
  radiusM: number;
  /** Cuánto dura lo que deja: nube, charco o fuego (s). 0 = instantánea. */
  durationS: number;
  /** Daño en el centro (fragmentación; baja en línea recta hasta 0 en el radio). */
  damage: number;
  /** Se pega a la superficie donde cae (sensor). */
  sticky: boolean;
}

export const GRENADES: Readonly<Record<GrenadeId, GrenadeDef>> = {
  frag: { id: 'frag', name: 'Fragmentación', fuseS: 3, radiusM: 6, durationS: 0, damage: 100, sticky: false },
  // Ciega de lleno hasta FLASH_FULL_M y menos hasta FLASH_RANGE_M (shared/constants.ts).
  flash: { id: 'flash', name: 'Cegadora', fuseS: 1.5, radiusM: 6, durationS: 0, damage: 0, sticky: false },
  smoke: { id: 'smoke', name: 'Humo', fuseS: 1, radiusM: 5, durationS: 12, damage: 0, sticky: false },
  poison: { id: 'poison', name: 'Venenosa', fuseS: null, radiusM: 4, durationS: 8, damage: 0, sticky: false },
  incendiary: { id: 'incendiary', name: 'Incendiaria', fuseS: 2, radiusM: 4, durationS: 5, damage: 0, sticky: false },
  emp: { id: 'emp', name: 'Pulso EMP', fuseS: 2, radiusM: 7, durationS: 0, damage: 0, sticky: false },
  sensor: { id: 'sensor', name: 'Sensor', fuseS: 1, radiusM: 10, durationS: 0, damage: 0, sticky: true },
  cryo: { id: 'cryo', name: 'Criogénica', fuseS: 2, radiusM: 5, durationS: 0, damage: 0, sticky: false },
};

/** Tipos de granada, en el orden de la tabla (el HUD y el ciclo con G usan este orden). */
export const GRENADE_IDS: readonly GrenadeId[] = Object.keys(GRENADES) as GrenadeId[];

export function isGrenadeId(value: unknown): value is GrenadeId {
  return typeof value === 'string' && Object.hasOwn(GRENADES, value);
}

// ── Drops (docs/jugador-y-armas.md → Drops aleatorios) ──────────────

/** Lo que puede haber en el piso: un arma principal, una caja de munición, una granada o un botiquín. */
export type LootKind = WeaponId | 'ammo' | GrenadeId | 'medkit';

export interface LootEntry {
  kind: LootKind;
  /** Peso en el sorteo (los pesos de la tabla suman 100: son porcentajes). */
  weight: number;
  /** Tope en el mapa a la vez (en el piso y en manos de jugadores); sin tope si falta. */
  maxOnMap?: number;
}

/** Rareza de los drops: qué sale en cada punto activo. Fácil de ajustar. */
export const LOOT_TABLE: readonly LootEntry[] = [
  { kind: 'smg', weight: 35 },
  { kind: 'rifle', weight: 30 },
  { kind: 'shotgun', weight: 20 },
  { kind: 'sniper', weight: 10, maxOnMap: MAX_SNIPERS_ON_MAP },
  { kind: 'ammo', weight: 5 },
];

/**
 * Último en pie (docs/modos.md): las armas no reaparecen, así que salen más cajas de munición.
 * Los pesos suman 100.
 */
export const ROYALE_LOOT_TABLE: readonly LootEntry[] = [
  { kind: 'smg', weight: 30 },
  { kind: 'rifle', weight: 27 },
  { kind: 'shotgun', weight: 17 },
  { kind: 'sniper', weight: 8, maxOnMap: MAX_SNIPERS_ON_MAP },
  { kind: 'ammo', weight: 18 },
];

/** Rareza de los paquetes de granadas (un paquete = 1 granada). Los pesos suman 100. */
export const GRENADE_LOOT_TABLE: readonly LootEntry[] = [
  { kind: 'frag', weight: 22 },
  { kind: 'smoke', weight: 13 },
  { kind: 'flash', weight: 13 },
  { kind: 'poison', weight: 13 },
  { kind: 'incendiary', weight: 12 },
  { kind: 'cryo', weight: 9 },
  { kind: 'emp', weight: 9 },
  { kind: 'sensor', weight: 9 },
];

/** La caja de munición da estos cargadores (del arma principal que se lleve) a la reserva. */
export const AMMO_BOX_MAGS = 2;

/** Daño de una bala que pega a `distanceM`, con caída por distancia y multiplicador de cabeza. */
export function damageAt(def: WeaponDef, distanceM: number, headshot: boolean): number {
  const { startM, endM, minMult } = def.falloff;
  const t = endM > startM ? Math.min(1, Math.max(0, (distanceM - startM) / (endM - startM))) : distanceM > startM ? 1 : 0;
  const mult = 1 + (minMult - 1) * t;
  return Math.round(def.damage * mult * (headshot ? HEADSHOT_MULT : 1));
}

/** Lo que cambia la dispersión en un momento dado. */
export interface SpreadContext {
  /** Velocidad horizontal (m/s). */
  speedMS: number;
  onGround: boolean;
  crouching: boolean;
  /** 0 = desde la cadera, 1 = con el arma a la cara. */
  aim: number;
  /** Bloom acumulado por disparos seguidos (grados). */
  bloomDeg: number;
  /** Dispersión extra por un estado alterado (aturdido: la mira se balancea) (grados). */
  extraDeg?: number;
}

/** Radio del cono de dispersión en grados (sin contar el cono de perdigones de la escopeta). */
export function spreadDeg(def: WeaponDef, ctx: SpreadContext): number {
  const s = def.spread;
  // Lo del arma: apuntar y agacharse lo achican.
  const aim = Math.min(1, Math.max(0, ctx.aim));
  let weapon = (s.baseDeg + ctx.bloomDeg) * (1 + (s.aimMult - 1) * aim);
  if (ctx.crouching && ctx.onGround) weapon *= s.crouchMult;
  // Lo del movimiento: correr y saltar castigan igual, apuntes o no.
  const moving = Math.min(1, ctx.speedMS / SPEED_RUN);
  const movement = s.moveDeg * moving + (ctx.onGround ? 0 : s.airDeg);
  return weapon + movement + (ctx.extraDeg ?? 0);
}

/** Patrón de retroceso: cuánto se mueve la mira con el disparo número `shotIndex` (0 = el primero). */
export function recoilKick(def: WeaponDef, shotIndex: number): { pitchDeg: number; yawDeg: number } {
  const r = def.recoil;
  const pitchDeg = r.kickDeg * (shotIndex < r.riseShots ? 1 : r.settleMult);
  const yawDeg = r.swayDeg * Math.sin(((shotIndex + 0.5) * 2 * Math.PI) / r.swayPeriod);
  return { pitchDeg, yawDeg };
}
