import { BLOCK_LIQUID, BLOCK_OPAQUE, BLOCK_SOLID } from './blocks';
import { aimDirection } from './combat';
import {
  CRYO_SLOW_FAR,
  CRYO_SLOW_NEAR,
  FLASH_BLIND_MAX_S,
  FLASH_FULL_M,
  FLASH_NV_MULT,
  FLASH_RANGE_M,
  FRAG_WATER_MULT,
  GRENADE_BOUNCE,
  GRENADE_FRICTION,
  GRENADE_GRAVITY,
  GRENADE_REST_SPEED,
  GRENADE_ROLL_DRAG,
  GRENADE_SINK_SPEED,
  GRENADE_SOFT_THROW_SPEED,
  GRENADE_THROW_LIFT_DEG,
  GRENADE_THROW_SPEED,
  GRENADE_WATER_DRAG,
  PHYSICS_DT,
  PLAYER_CROUCH_EYE_HEIGHT_M,
  PLAYER_CROUCH_HEIGHT_M,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HEIGHT_M,
  PUDDLE_MAX_DROP_M,
  STUN_FAR_M,
  STUN_MAX_S,
  STUN_MIN_S,
  STUN_NEAR_M,
  VOXEL_SIZE_M,
} from './constants';
import type { VoxelSource } from './physics';
import { raycastVoxels } from './raycast';
import { GRENADES, type GrenadeDef, type GrenadeId } from './weapons';

// Granadas (docs/jugador-y-armas.md → Granadas): la física del proyectil, igual en el servidor
// (que decide dónde explota) y en el cliente (que la dibuja fluida y muestra el arco al apuntar),
// y las reglas de lo que hace cada explosión: daño por distancia, paredes que protegen, aturdido,
// ceguera, y el charco que se extiende por el piso. Sin Three.js ni navegador. Metros y segundos.

const V = VOXEL_SIZE_M;
/** Paso máximo dentro de un paso de física (m): menos que medio voxel, así nunca atraviesa una pared. */
const MAX_SUBSTEP_M = 0.2;
/** Cuánto debajo se busca el piso para saber si está apoyada (m). */
const SUPPORT_PROBE_M = 0.03;
/** Apoyada y cayendo más lento que esto: se queda en el piso en vez de rebotar (m/s). */
const SETTLE_SPEED = 1.5;
/** Desde dónde se revisa qué alcanza una explosión: un poco sobre la granada (que está en el piso) (m). */
const BLAST_LIFT_M = 0.25;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Una granada en vuelo. Su punto es la base: apoyada, queda justo sobre el piso. */
export interface GrenadeBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Ya tocó algo sólido (la venenosa se rompe; el sensor se pega). */
  impacted: boolean;
  /** Pegada a una superficie (sensor): no se mueve más. */
  stuck: boolean;
  /** Quieta en el piso. */
  resting: boolean;
  /** Está dentro del agua. */
  inWater: boolean;
}

/** Velocidad de salida (m/s) hacia donde apunta la mira (un poco más arriba): normal o corta y suave. */
export function throwVelocity(yaw: number, pitch: number, soft: boolean): [number, number, number] {
  const lift = (GRENADE_THROW_LIFT_DEG * Math.PI) / 180;
  const [dx, dy, dz] = aimDirection(yaw, Math.min(Math.PI / 2, pitch + lift));
  const speed = soft ? GRENADE_SOFT_THROW_SPEED : GRENADE_THROW_SPEED;
  return [dx * speed, dy * speed, dz * speed];
}

/** Una granada recién lanzada desde `origin` (los ojos). */
export function launchGrenade(origin: readonly [number, number, number], yaw: number, pitch: number, soft: boolean): GrenadeBody {
  const [vx, vy, vz] = throwVelocity(yaw, pitch, soft);
  return { x: origin[0], y: origin[1], z: origin[2], vx, vy, vz, impacted: false, stuck: false, resting: false, inWater: false };
}

function cell(v: number): number {
  return Math.floor(v / V);
}

/** Sólido en (x, y, z) en metros. Fuera del mapa por los costados o por debajo es sólido; arriba, aire. */
function solidAt(world: VoxelSource, x: number, y: number, z: number): boolean {
  const ix = cell(x);
  const iy = cell(y);
  const iz = cell(z);
  if (iy < 0 || ix < 0 || iz < 0 || ix >= world.sizeX || iz >= world.sizeZ) return true;
  if (iy >= world.sizeY) return false;
  return BLOCK_SOLID[world.get(ix, iy, iz)] === 1;
}

function liquidAt(world: VoxelSource, x: number, y: number, z: number): boolean {
  const ix = cell(x);
  const iy = cell(y);
  const iz = cell(z);
  if (iy < 0 || ix < 0 || iz < 0 || ix >= world.sizeX || iy >= world.sizeY || iz >= world.sizeZ) return false;
  return BLOCK_LIQUID[world.get(ix, iy, iz)] === 1;
}

/**
 * Avanza la granada un paso de física: gravedad, rebotes contra los voxeles (pierde energía y roza),
 * rueda por el piso hasta quedarse quieta, y en el agua frena y se hunde despacio. `sticky` = se
 * pega en el primer impacto (sensor). Devuelve si chocó contra algo en este paso.
 */
export function stepGrenade(g: GrenadeBody, world: VoxelSource, sticky: boolean, dt = PHYSICS_DT): boolean {
  if (g.stuck) return false;
  g.inWater = liquidAt(world, g.x, g.y, g.z);
  const supported = solidAt(world, g.x, g.y - SUPPORT_PROBE_M, g.z);
  if (g.resting) {
    if (supported) return false;
    g.resting = false;
  }
  if (g.inWater) {
    const drag = Math.exp(-GRENADE_WATER_DRAG * dt);
    g.vx *= drag;
    g.vz *= drag;
    g.vy += (-GRENADE_SINK_SPEED - g.vy) * (1 - drag);
  }
  if (supported && g.vy <= 0 && g.vy > -SETTLE_SPEED) {
    // En el piso: queda justo sobre él (sin flotar), rueda frenando y, lenta, se queda quieta.
    g.y = (cell(g.y - SUPPORT_PROBE_M) + 1) * V;
    g.vy = 0;
    const roll = Math.exp(-GRENADE_ROLL_DRAG * dt);
    g.vx *= roll;
    g.vz *= roll;
    if (Math.hypot(g.vx, g.vz) < GRENADE_REST_SPEED) {
      g.vx = 0;
      g.vz = 0;
      g.resting = true;
      return false;
    }
  } else if (!g.inWater) {
    g.vy -= GRENADE_GRAVITY * dt;
  }

  let impacted = false;
  const fastest = Math.max(Math.abs(g.vx), Math.abs(g.vy), Math.abs(g.vz));
  const substeps = Math.max(1, Math.ceil((fastest * dt) / MAX_SUBSTEP_M));
  const h = dt / substeps;
  for (let i = 0; i < substeps; i++) {
    // Vertical primero: así rebota en el piso antes de chocar de costado con el escalón de al lado.
    for (const axis of ['y', 'x', 'z'] as const) {
      const v = axis === 'x' ? g.vx : axis === 'y' ? g.vy : g.vz;
      if (v === 0) continue;
      const next = g[axis] + v * h;
      const blocked = solidAt(world, axis === 'x' ? next : g.x, axis === 'y' ? next : g.y, axis === 'z' ? next : g.z);
      if (!blocked) {
        g[axis] = next;
        continue;
      }
      // Queda pegada a la cara que tocó (así descansa justo sobre el piso, sin flotar).
      g[axis] = v < 0 ? (cell(next) + 1) * V + (axis === 'y' ? 0 : 1e-4) : cell(next) * V - 1e-4;
      impacted = true;
      if (sticky) {
        g.stuck = true;
        g.vx = 0;
        g.vy = 0;
        g.vz = 0;
        g.impacted = true;
        return true;
      }
      // Rebote: el eje del choque se invierte y pierde energía; los otros rozan.
      if (axis === 'x') g.vx = -g.vx * GRENADE_BOUNCE;
      else g.vx *= GRENADE_FRICTION;
      if (axis === 'y') g.vy = -g.vy * GRENADE_BOUNCE;
      else g.vy *= GRENADE_FRICTION;
      if (axis === 'z') g.vz = -g.vz * GRENADE_BOUNCE;
      else g.vz *= GRENADE_FRICTION;
    }
  }
  if (impacted) g.impacted = true;
  return impacted;
}

/** Copia de una granada (para predecir sin tocar la original). */
export function cloneGrenade(g: GrenadeBody): GrenadeBody {
  return { ...g };
}

/** La granada explota (o se activa) ya: por mecha, o la venenosa al impactar o caer al agua. */
export function shouldDetonate(def: GrenadeDef, g: GrenadeBody, ageS: number, armedAtS: number | null): boolean {
  if (def.fuseS === null) return g.impacted || g.inWater;
  if (def.sticky) return armedAtS !== null && ageS >= armedAtS + def.fuseS;
  return ageS >= def.fuseS;
}

/** Trayectoria predicha (el arco al apuntar): puntos del camino y dónde explota. */
export interface GrenadePath {
  points: Vec3[];
  end: Vec3;
  /** Termina en el agua (la venenosa se diluye). */
  inWater: boolean;
}

/**
 * Simula el lanzamiento hasta que explota (o hasta `maxS`), con la misma física que el servidor.
 * Guarda un punto cada `every` pasos.
 */
export function predictGrenadePath(world: VoxelSource, kind: GrenadeId, start: GrenadeBody, maxS: number, every = 2): GrenadePath {
  const def = GRENADES[kind];
  const g = cloneGrenade(start);
  const points: Vec3[] = [{ x: g.x, y: g.y, z: g.z }];
  let armedAt: number | null = null;
  const steps = Math.ceil(maxS / PHYSICS_DT);
  for (let i = 1; i <= steps; i++) {
    stepGrenade(g, world, def.sticky);
    const age = i * PHYSICS_DT;
    if (def.sticky && g.stuck && armedAt === null) armedAt = age;
    if (i % every === 0) points.push({ x: g.x, y: g.y, z: g.z });
    if (shouldDetonate(def, g, age, armedAt) || (g.stuck && def.sticky) || (g.resting && def.fuseS !== null && !def.sticky)) break;
  }
  const end = { x: g.x, y: g.y, z: g.z };
  points.push(end);
  return { points, end, inWater: g.inWater };
}

// ── Lo que hace cada explosión ──────────────────────────────────────

/** Daño de fragmentación a `distM` del centro: GRENADES.frag.damage en el centro, 0 en el radio. Bajo el agua, la mitad. */
export function fragDamage(distM: number, inWater: boolean): number {
  const def = GRENADES.frag;
  if (!(distM < def.radiusM)) return 0;
  const damage = def.damage * (1 - Math.max(0, distM) / def.radiusM) * (inWater ? FRAG_WATER_MULT : 1);
  return Math.round(damage);
}

/** Aturdido por fragmentación a `distM` (s): STUN_MAX_S de cerca, STUN_MIN_S en STUN_FAR_M, 0 más lejos. */
export function stunSeconds(distM: number): number {
  if (!(distM <= STUN_FAR_M)) return 0;
  const t = Math.min(1, Math.max(0, (distM - STUN_NEAR_M) / (STUN_FAR_M - STUN_NEAR_M)));
  return STUN_MAX_S + (STUN_MIN_S - STUN_MAX_S) * t;
}

/**
 * Ceguera de la cegadora (s): según qué tan de frente la mira (`facing` = coseno entre la mirada
 * y la dirección a la granada: 1 de frente, -1 de espaldas) y qué tan cerca está. Con las gafas de
 * visión nocturna puestas, el doble.
 */
export function flashBlindSeconds(distM: number, facing: number, nightVision: boolean): number {
  if (!(distM < FLASH_RANGE_M)) return 0;
  const near = distM <= FLASH_FULL_M ? 1 : 1 - (distM - FLASH_FULL_M) / (FLASH_RANGE_M - FLASH_FULL_M);
  // De frente ciega de lleno; de costado, un tercio; de espaldas casi nada.
  const front = (Math.min(1, Math.max(-1, facing)) + 1) / 2;
  const look = 0.08 + 0.92 * front * front;
  return FLASH_BLIND_MAX_S * near * look * (nightVision ? FLASH_NV_MULT : 1);
}

/** Velocidad que le queda a quien alcanza la criogénica a `distM` (fracción): más lento cuanto más cerca. */
export function cryoSpeedMult(distM: number): number {
  const t = Math.min(1, Math.max(0, distM / GRENADES.cryo.radiusM));
  return CRYO_SLOW_NEAR + (CRYO_SLOW_FAR - CRYO_SLOW_NEAR) * t;
}

/** Puntos del cuerpo que revisa una explosión: pies, pecho y ojos (de pie o agachado). */
export function bodySamplePoints(x: number, y: number, z: number, crouching: boolean): Vec3[] {
  const height = crouching ? PLAYER_CROUCH_HEIGHT_M : PLAYER_HEIGHT_M;
  const eye = crouching ? PLAYER_CROUCH_EYE_HEIGHT_M : PLAYER_EYE_HEIGHT_M;
  return [
    { x, y: y + 0.2, z },
    { x, y: y + height * 0.6, z },
    { x, y: y + eye, z },
  ];
}

/** Centro desde el que se mide una explosión: un poco sobre la granada (si ahí no hay nada sólido). */
export function blastCenter(world: VoxelSource, at: Vec3): Vec3 {
  const lifted = { x: at.x, y: at.y + BLAST_LIFT_M, z: at.z };
  return solidAt(world, lifted.x, lifted.y, lifted.z) ? { ...at } : lifted;
}

/** Nada opaco entre los dos puntos (las rejas y barandas dejan pasar; las paredes no). */
export function clearLine(world: VoxelSource, from: Vec3, to: Vec3): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (!(dist > 1e-6)) return true;
  const ray = { ox: from.x, oy: from.y, oz: from.z, dx: dx / dist, dy: dy / dist, dz: dz / dist };
  return raycastVoxels(world, ray, dist, BLOCK_OPAQUE) === null;
}

/**
 * Qué tan expuesto está un cuerpo a una explosión en `center`: la distancia a la parte más cercana
 * que la explosión alcanza sin paredes en medio (el servidor revisa los voxeles entre los dos), o
 * null si las paredes lo tapan entero o está más lejos que `maxM`.
 */
export function blastExposure(world: VoxelSource, center: Vec3, points: readonly Vec3[], maxM: number): number | null {
  let best: number | null = null;
  for (const p of points) {
    const dist = Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z);
    if (dist > maxM || (best !== null && dist >= best)) continue;
    if (clearLine(world, center, p)) best = dist;
  }
  return best;
}

// ── Charco (venenosa) y fuego en el piso (incendiaria) ──────────────

/** Una celda del charco: la de aire justo sobre el piso (voxeles) y su distancia al centro (m). */
export interface PuddleCell {
  x: number;
  y: number;
  z: number;
  distM: number;
}

function voxelSolid(world: VoxelSource, x: number, y: number, z: number): boolean {
  if (y < 0 || x < 0 || z < 0 || x >= world.sizeX || z >= world.sizeZ) return true;
  if (y >= world.sizeY) return false;
  return BLOCK_SOLID[world.get(x, y, z)] === 1;
}

function voxelLiquid(world: VoxelSource, x: number, y: number, z: number): boolean {
  if (y < 0 || x < 0 || z < 0 || x >= world.sizeX || y >= world.sizeY || z >= world.sizeZ) return false;
  return BLOCK_LIQUID[world.get(x, y, z)] === 1;
}

/**
 * El charco que deja una granada que se rompe en `at`: se extiende por el piso hasta `radiusM`,
 * sigue la forma del suelo y baja por escalones de hasta PUDDLE_MAX_DROP_M, pero no sube por las
 * paredes ni entra al agua (ahí se diluye). Lista vacía si cayó en el agua. Una celda por columna.
 */
export function spreadPuddle(world: VoxelSource, at: Vec3, radiusM: number): PuddleCell[] {
  const sx = cell(at.x);
  const sz = cell(at.z);
  let sy = Math.floor(at.y / V + 1e-6);
  // Si quedó dentro de algo sólido (pegada a un borde), sube hasta salir; después baja hasta el piso.
  for (let guard = 0; guard < 4 && voxelSolid(world, sx, sy, sz); guard++) sy++;
  while (sy > 0 && !voxelSolid(world, sx, sy - 1, sz) && !voxelLiquid(world, sx, sy, sz)) sy--;
  if (voxelLiquid(world, sx, sy, sz) || voxelLiquid(world, sx, sy - 1, sz) || voxelSolid(world, sx, sy, sz)) return [];
  const maxDrop = Math.round(PUDDLE_MAX_DROP_M / V);
  const key = (x: number, z: number): number => x * 65536 + z;
  const cells: PuddleCell[] = [{ x: sx, y: sy, z: sz, distM: 0 }];
  const taken = new Set<number>([key(sx, sz)]);
  for (let i = 0; i < cells.length; i++) {
    const from = cells[i]!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const x = from.x + dx;
      const z = from.z + dz;
      if (taken.has(key(x, z))) continue;
      const distM = Math.hypot((x + 0.5) * V - at.x, (z + 0.5) * V - at.z);
      if (distM > radiusM) continue;
      // Una pared al lado: no sube.
      if (voxelSolid(world, x, from.y, z) || voxelLiquid(world, x, from.y, z)) continue;
      // Baja hasta el piso (escalones de hasta maxDrop); si cae al agua o a un pozo hondo, no sigue.
      let y = from.y;
      let ok = true;
      while (!voxelSolid(world, x, y - 1, z)) {
        if (voxelLiquid(world, x, y - 1, z) || from.y - (y - 1) > maxDrop || y <= 0) {
          ok = false;
          break;
        }
        y--;
      }
      if (!ok) continue;
      taken.add(key(x, z));
      cells.push({ x, y, z, distM });
    }
  }
  return cells;
}

/** Un charco (o el fuego del piso) listo para preguntar quién lo pisa. */
export class Puddle {
  private readonly byColumn = new Map<number, PuddleCell>();

  constructor(readonly cells: readonly PuddleCell[]) {
    for (const c of cells) this.byColumn.set(c.x * 65536 + c.z, c);
  }

  /**
   * ¿Unos pies en (x, y, z) pisan el charco, ya extendido hasta `reachM`? Hay que estar parado
   * sobre esa celda (saltar por encima no cuenta).
   */
  touches(x: number, y: number, z: number, reachM: number): boolean {
    const c = this.byColumn.get(cell(x) * 65536 + cell(z));
    if (!c || c.distM > reachM) return false;
    const floor = c.y * V;
    return y >= floor - 0.1 && y <= floor + 0.35;
  }
}
