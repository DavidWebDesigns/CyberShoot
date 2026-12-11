import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { BotWaypoint } from '@cybershoot/shared/maps/mapDef';

// Navegación de los bots (fase 8): el grafo `botWaypoints` del mapa, el camino más corto (A*) y el
// "volante": qué avance y qué lateral pedir para ir hacia un punto mirando hacia otro lado. Lo
// usan server/bots.ts y la prueba que recorre cada enlace del grafo con la física compartida.

export type Point3 = readonly [number, number, number];

/** Posición de un punto del grafo en metros: centro del voxel, pies apoyados en su capa. */
export function waypointPos(waypoint: BotWaypoint): [number, number, number] {
  const V = VOXEL_SIZE_M;
  return [(waypoint.pos.x + 0.5) * V, waypoint.pos.y * V, (waypoint.pos.z + 0.5) * V];
}

/** Hacia dónde mirar (yaw, rad) para ver desde (x, z) hacia (tx, tz): 0 = hacia -z. */
export function yawTo(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(-(tx - x), -(tz - z));
}

/**
 * Avance y lateral (de -1 a 1) para moverse en la dirección (dx, dz) mirando con `yaw`. Es la
 * inversa de shared/physics.ts: adelante = (-sin yaw, -cos yaw), derecha = (cos yaw, -sin yaw).
 */
export function steer(yaw: number, dx: number, dz: number): { forward: number; strafe: number } {
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return { forward: 0, strafe: 0 };
  const mx = dx / length;
  const mz = dz / length;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { forward: -sin * mx - cos * mz, strafe: cos * mx - sin * mz };
}

/** El punto del grafo más cercano a (x, y, z) en metros (la altura pesa el doble: otro piso). */
export function nearestWaypoint(waypoints: readonly BotWaypoint[], x: number, y: number, z: number): number {
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const [wx, wy, wz] = waypointPos(waypoints[i]!);
    const cost = Math.hypot(wx - x, wz - z) + 2 * Math.abs(wy - y);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

function distance(a: BotWaypoint, b: BotWaypoint): number {
  return Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) * VOXEL_SIZE_M;
}

/**
 * Camino más corto (A*) entre dos puntos del grafo: la lista de índices desde `from` (incluido)
 * hasta `to` (incluido), o null si no hay camino. `blocked` evita un enlace (el bot se atascó ahí).
 */
export function findPath(waypoints: readonly BotWaypoint[], from: number, to: number, blocked?: (a: number, b: number) => boolean): number[] | null {
  if (from === to) return [from];
  const goal = waypoints[to]!;
  const cost = new Map<number, number>([[from, 0]]);
  const cameFrom = new Map<number, number>();
  const open = new Set<number>([from]);
  const score = new Map<number, number>([[from, distance(waypoints[from]!, goal)]]);
  while (open.size > 0) {
    let current = -1;
    let currentScore = Infinity;
    for (const i of open) {
      const s = score.get(i)!;
      if (s < currentScore) {
        currentScore = s;
        current = i;
      }
    }
    if (current === to) {
      const path = [to];
      let at = to;
      while (cameFrom.has(at)) {
        at = cameFrom.get(at)!;
        path.push(at);
      }
      return path.reverse();
    }
    open.delete(current);
    const here = waypoints[current]!;
    for (const next of here.links) {
      if (blocked?.(current, next)) continue;
      const tentative = cost.get(current)! + distance(here, waypoints[next]!);
      if (tentative < (cost.get(next) ?? Infinity)) {
        cameFrom.set(next, current);
        cost.set(next, tentative);
        score.set(next, tentative + distance(waypoints[next]!, goal));
        open.add(next);
      }
    }
  }
  return null;
}
