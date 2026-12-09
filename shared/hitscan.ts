import { BLOCK_STOPS_BULLETS } from './blocks';
import { HITBOX_MARGIN_M, PLAYER_CROUCH_HEIGHT_M, PLAYER_HEIGHT_M, SOLDIER_BODY } from './constants';
import type { VoxelSource } from './physics';
import { Random } from './random';
import { rayAabb, rayObb, raycastVoxels, type Aabb, type Obb, type Ray, type VoxelHit } from './raycast';
import { damageAt, type WeaponDef } from './weapons';

// Disparo instantáneo (hitscan): la bala viaja en línea recta y pega en lo primero que cruza,
// sea una pared o la hitbox de un jugador. La dispersión sale de un azar con semilla: con la
// misma semilla el servidor (fase 5) reproduce exactamente las mismas balas que vio el cliente.

export type HitPart = 'head' | 'body';

/** Una hitbox: una pieza del cuerpo, orientada como el personaje. */
export interface HitBox {
  part: HitPart;
  box: Obb;
}

/** Hitboxes de un jugador (o de un muñeco de prueba). */
export interface HitTarget {
  id: number;
  /** Caja alineada que envuelve todas las piezas (descarte rápido). */
  bounds: Aabb;
  boxes: HitBox[];
}

const DEG = Math.PI / 180;

/** Matriz 3×3 por filas. */
type Mat3 = [number, number, number, number, number, number, number, number, number];

function mul(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9) as Mat3;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  }
  return out;
}
function rotX(r: number): Mat3 {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}
/** Giro alrededor de y, igual que `rotation.y` de Three.js (yaw 0 = mirando hacia -z). */
function rotY(r: number): Mat3 {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}
function rotZ(r: number): Mat3 {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

/**
 * Hitboxes del soldado con los pies en (x, y, z) metros, girado `yaw` radianes (como el
 * modelo) y de pie o agachado: una caja por pieza de SOLDIER_BODY, apenas más grande.
 */
export function soldierHitboxes(x: number, y: number, z: number, yaw: number, crouching: boolean): Omit<HitTarget, 'id'> {
  const k = crouching ? PLAYER_CROUCH_HEIGHT_M / PLAYER_HEIGHT_M : 1;
  const facing = rotY(yaw);
  const boxes: HitBox[] = [];
  const bounds: Aabb = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  for (const piece of SOLDIER_BODY) {
    const [rx, ry, rz] = piece.rotDeg ?? [0, 0, 0];
    const m = mul(facing, mul(rotX(rx * DEG), mul(rotY(ry * DEG), rotZ(rz * DEG))));
    const [ax, ay, az] = piece.at;
    const ly = ay * k;
    const box: Obb = {
      cx: x + facing[0] * ax + facing[1] * ly + facing[2] * az,
      cy: y + ly,
      cz: z + facing[6] * ax + facing[7] * ly + facing[8] * az,
      hx: piece.size[0] / 2 + HITBOX_MARGIN_M,
      hy: (piece.size[1] * k) / 2 + HITBOX_MARGIN_M,
      hz: piece.size[2] / 2 + HITBOX_MARGIN_M,
      // Los ejes propios son las columnas de la matriz.
      ux: m[0],
      uy: m[3],
      uz: m[6],
      vx: m[1],
      vy: m[4],
      vz: m[7],
      wx: m[2],
      wy: m[5],
      wz: m[8],
    };
    boxes.push({ part: piece.part, box });
    const ex = Math.abs(box.ux) * box.hx + Math.abs(box.vx) * box.hy + Math.abs(box.wx) * box.hz;
    const ey = Math.abs(box.uy) * box.hx + Math.abs(box.vy) * box.hy + Math.abs(box.wy) * box.hz;
    const ez = Math.abs(box.uz) * box.hx + Math.abs(box.vz) * box.hy + Math.abs(box.wz) * box.hz;
    bounds.minX = Math.min(bounds.minX, box.cx - ex);
    bounds.maxX = Math.max(bounds.maxX, box.cx + ex);
    bounds.minY = Math.min(bounds.minY, box.cy - ey);
    bounds.maxY = Math.max(bounds.maxY, box.cy + ey);
    bounds.minZ = Math.min(bounds.minZ, box.cz - ez);
    bounds.maxZ = Math.max(bounds.maxZ, box.cz + ez);
  }
  return { bounds, boxes };
}

/** Lo que hizo una bala (o un perdigón). */
export interface BulletResult {
  /** Dirección final, ya con la dispersión. */
  dx: number;
  dy: number;
  dz: number;
  /** Hasta dónde llegó: el impacto, o el alcance del arma si no tocó nada (m). */
  distanceM: number;
  /** A quién le pegó, dónde y cuánto daño hizo. */
  target: { id: number; part: HitPart; damage: number } | null;
  /** Si pegó en el mapa: la celda y la cara. */
  wall: VoxelHit | null;
}

export interface ShotRequest {
  /** Desde los ojos, hacia donde apunta la mira (retroceso incluido). */
  ray: Ray;
  weapon: WeaponDef;
  /** Radio del cono de dispersión en este disparo (grados), de spreadDeg(). */
  spreadDeg: number;
  seed: number;
}

/** Desvía `ray` al azar dentro de un cono de `coneDeg` grados (reparto uniforme en el disco). */
function deviate(dir: readonly [number, number, number], coneDeg: number, rng: Random): [number, number, number] {
  const [dx, dy, dz] = dir;
  if (coneDeg <= 0) return [dx, dy, dz];
  // Base ortonormal alrededor de la dirección: "derecha" horizontal y "arriba".
  let rx = -dz;
  let rz = dx;
  let rlen = Math.hypot(rx, rz);
  if (rlen < 1e-6) {
    rx = 1;
    rz = 0;
    rlen = 1;
  }
  rx /= rlen;
  rz /= rlen;
  const ux = -rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy;
  const radius = Math.tan(coneDeg * DEG) * Math.sqrt(rng.next());
  const angle = rng.next() * 2 * Math.PI;
  const a = Math.cos(angle) * radius;
  const b = Math.sin(angle) * radius;
  const ox = dx + rx * a + ux * b;
  const oy = dy + uy * b;
  const oz = dz + rz * a + uz * b;
  const len = Math.hypot(ox, oy, oz);
  return [ox / len, oy / len, oz / len];
}

/** Dispara: calcula cada bala (los perdigones de la escopeta por separado) contra el mapa y los blancos. */
export function fireShot(world: VoxelSource, shot: ShotRequest, targets: readonly HitTarget[]): BulletResult[] {
  const { ray, weapon } = shot;
  const rng = new Random(shot.seed);
  const center = deviate([ray.dx, ray.dy, ray.dz], shot.spreadDeg, rng);
  const results: BulletResult[] = [];
  for (let i = 0; i < weapon.pellets; i++) {
    const [dx, dy, dz] = weapon.pellets > 1 ? deviate(center, weapon.spread.pelletDeg, rng) : center;
    const bullet: Ray = { ox: ray.ox, oy: ray.oy, oz: ray.oz, dx, dy, dz };
    const wall = raycastVoxels(world, bullet, weapon.rangeM, BLOCK_STOPS_BULLETS);
    let distanceM = wall ? wall.distanceM : weapon.rangeM;
    let target: BulletResult['target'] = null;
    for (const t of targets) {
      if (rayAabb(bullet, t.bounds, distanceM) === null) continue;
      for (const { part, box } of t.boxes) {
        const d = rayObb(bullet, box, distanceM);
        if (d !== null && d < distanceM) {
          distanceM = d;
          target = { id: t.id, part, damage: damageAt(weapon, d, part === 'head') };
        }
      }
    }
    results.push({ dx, dy, dz, distanceM, target, wall: target ? null : wall });
  }
  return results;
}
