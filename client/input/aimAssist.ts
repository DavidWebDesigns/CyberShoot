import { BLOCK_OPAQUE, BLOCK_STOPS_BULLETS } from '@cybershoot/shared/blocks';
import { AIM_ASSIST_CONE_DEG, AIM_ASSIST_RANGE_M, AIM_ASSIST_SLOWDOWN } from '@cybershoot/shared/constants';
import type { HitTarget } from '@cybershoot/shared/hitscan';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { rayAabb, rayObb, raycastVoxels, type Ray } from '@cybershoot/shared/raycast';

// Ayudas de puntería del modo táctil (docs/hud-movil-ajustes.md → Ayudas táctiles), las dos se
// activan en Ajustes. La asistencia solo frena el giro cerca de un enemigo a la vista: nunca mueve
// la mira sola. El disparo automático aprieta el gatillo con la mira encima de un enemigo.

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Punto de la caja del enemigo más cercano a la línea de la mira, con su distancia y su ángulo. */
function nearestPoint(ray: Ray, target: HitTarget): { dx: number; dy: number; dz: number; distM: number; angleDeg: number } | null {
  const b = target.bounds;
  const along = ((b.minX + b.maxX) / 2 - ray.ox) * ray.dx + ((b.minY + b.maxY) / 2 - ray.oy) * ray.dy + ((b.minZ + b.maxZ) / 2 - ray.oz) * ray.dz;
  if (along <= 0) return null; // detrás
  const x = clamp(ray.ox + ray.dx * along, b.minX, b.maxX) - ray.ox;
  const y = clamp(ray.oy + ray.dy * along, b.minY, b.maxY) - ray.oy;
  const z = clamp(ray.oz + ray.dz * along, b.minZ, b.maxZ) - ray.oz;
  const distM = Math.hypot(x, y, z);
  if (distM < 1e-3) return null;
  const cos = (x * ray.dx + y * ray.dy + z * ray.dz) / distM;
  return { dx: x / distM, dy: y / distM, dz: z / distM, distM, angleDeg: (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI };
}

/**
 * Fracción del giro que queda (1 = sin freno, AIM_ASSIST_SLOWDOWN = encima de un enemigo). Solo
 * cuentan los enemigos a la vista: ni paredes ni humo de por medio (`hidden`).
 */
export function aimSlowdown(world: VoxelSource, ray: Ray, targets: readonly HitTarget[], hidden: (ray: Ray, distM: number) => boolean = () => false): number {
  let factor = 1;
  for (const target of targets) {
    const near = nearestPoint(ray, target);
    if (!near || near.distM > AIM_ASSIST_RANGE_M || near.angleDeg >= AIM_ASSIST_CONE_DEG) continue;
    const slowed = AIM_ASSIST_SLOWDOWN + (1 - AIM_ASSIST_SLOWDOWN) * (near.angleDeg / AIM_ASSIST_CONE_DEG);
    if (slowed >= factor) continue;
    const sight: Ray = { ox: ray.ox, oy: ray.oy, oz: ray.oz, dx: near.dx, dy: near.dy, dz: near.dz };
    if (raycastVoxels(world, sight, near.distM, BLOCK_OPAQUE) || hidden(sight, near.distM)) continue;
    factor = slowed;
  }
  return factor;
}

/** ¿La mira está justo encima de un enemigo al que le llegaría la bala? */
export function onTarget(world: VoxelSource, ray: Ray, targets: readonly HitTarget[], rangeM: number, hidden: (ray: Ray, distM: number) => boolean = () => false): boolean {
  let maxM = -1;
  for (const target of targets) {
    if (rayAabb(ray, target.bounds, rangeM) === null) continue;
    if (maxM < 0) maxM = raycastVoxels(world, ray, rangeM, BLOCK_STOPS_BULLETS)?.distanceM ?? rangeM;
    for (const box of target.boxes) {
      const dist = rayObb(ray, box.box, maxM);
      if (dist !== null && !hidden(ray, dist)) return true;
    }
  }
  return false;
}
