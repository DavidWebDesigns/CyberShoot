import { beforeAll, describe, expect, it } from 'vitest';
import { BOT_WAYPOINT_REACH_M, PHYSICS_HZ, SPEED_RUN, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { WAREHOUSE_BOT_WAYPOINT_NAMES as NAMES } from '@cybershoot/shared/maps/industrial/botGraph';
import { industrialComplex as map } from '@cybershoot/shared/maps/industrialComplex';
import { BoundedWorld, insidePlayArea } from '@cybershoot/shared/playArea';
import { spawnBody } from '@cybershoot/shared/physics';
import { applyCommand } from '@cybershoot/shared/playerCommand';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { hillCenter } from '@cybershoot/shared/hill';
import { clearWalk } from './bots';
import { findPath, nearestWaypoint, steer, waypointPos, yawTo } from './botNav';

// El grafo de caminos de los bots en la bodega: cada enlace se puede caminar en línea recta en
// los dos sentidos con la física compartida (sin saltar), dentro del área jugable de Deathmatch,
// y todo el grafo está conectado.

const waypoints = map.botWaypoints!;
const area = map.playAreas!.warehouse!.boxes;
let world: BoundedWorld;

beforeAll(() => {
  const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
  map.build(grid);
  world = new BoundedWorld(grid, area);
});

/** Camina de `a` a `b` mirando hacia donde va; devuelve null si llegó, o dónde quedó. */
function walkEdge(a: number, b: number): string | null {
  const [ax, ay, az] = waypointPos(waypoints[a]!);
  const [bx, by, bz] = waypointPos(waypoints[b]!);
  return walk(ax, ay, az, bx, by, bz);
}

/** Camina en línea recta de un punto a otro (m) con la física compartida, como los bots. */
function walk(ax: number, ay: number, az: number, bx: number, by: number, bz: number): string | null {
  const body = spawnBody(world, ax, ay, az);
  if (Math.abs(body.y - ay) > 0.3) return `aparece a ${body.y.toFixed(2)} m y no a ${ay.toFixed(2)} m`;
  const length = Math.hypot(bx - ax, by - ay, bz - az);
  const steps = Math.ceil(((length / SPEED_RUN) * 1.6 + 1.5) * PHYSICS_HZ);
  let seq = 0;
  for (let i = 0; i < steps; i++) {
    const yaw = yawTo(body.x, body.z, bx, bz);
    const { forward, strafe } = steer(yaw, bx - body.x, bz - body.z);
    applyCommand(body, { seq: ++seq, forward, strafe, yaw, pitch: 0, buttons: 0, speedMult: 1 }, world);
    if (Math.hypot(bx - body.x, bz - body.z) < BOT_WAYPOINT_REACH_M && Math.abs(body.y - by) < 0.6) return null;
  }
  const V = VOXEL_SIZE_M;
  return `quedó en (${(body.x / V).toFixed(1)}, ${(body.y / V).toFixed(1)}, ${(body.z / V).toFixed(1)})`;
}

describe('grafo de caminos de los bots en la bodega', () => {
  it('todos los puntos están dentro del área jugable y apoyados en el piso', () => {
    for (let i = 0; i < waypoints.length; i++) {
      const [x, y, z] = waypointPos(waypoints[i]!);
      expect(insidePlayArea(area, x, y + 0.5, z), NAMES[i]).toBe(true);
      const body = spawnBody(world, x, y, z);
      expect(Math.abs(body.y - y), NAMES[i]).toBeLessThan(0.3);
    }
  });

  it('los enlaces van en los dos sentidos y el grafo está conectado', () => {
    for (let i = 0; i < waypoints.length; i++) {
      for (const j of waypoints[i]!.links) expect(waypoints[j]!.links, `${NAMES[i]}–${NAMES[j]}`).toContain(i);
    }
    for (let i = 1; i < waypoints.length; i++) expect(findPath(waypoints, 0, i), NAMES[i]).not.toBeNull();
  });

  it('cada enlace se camina en línea recta en los dos sentidos', { timeout: 60_000 }, () => {
    const failures: string[] = [];
    for (let a = 0; a < waypoints.length; a++) {
      for (const b of waypoints[a]!.links) {
        const problem = walkEdge(a, b);
        if (problem) failures.push(`${NAMES[a]} → ${NAMES[b]}: ${problem}`);
      }
    }
    expect(failures).toEqual([]);
    // Y la prueba sí detecta un enlace imposible: atravesar una fila de estanterías.
    expect(walkEdge(NAMES.indexOf('A1a'), NAMES.indexOf('A2a'))).not.toBeNull();
  });

  it('A*: el camino más corto, y otro si un enlace está bloqueado', () => {
    const idx = (name: string): number => NAMES.indexOf(name);
    const path = findPath(waypoints, idx('W6'), idx('E6'))!.map((i) => NAMES[i]);
    expect(path).toEqual(['W6', 'Ca', 'C0', 'Cb', 'E6']);
    const detour = findPath(waypoints, idx('W6'), idx('E6'), (a, b) => (NAMES[a] === 'C0' && NAMES[b] === 'Cb') || (NAMES[a] === 'Cb' && NAMES[b] === 'C0'))!;
    for (let i = 1; i < detour.length; i++) expect([NAMES[detour[i - 1]!], NAMES[detour[i]!]].sort()).not.toEqual(['C0', 'Cb']);
    expect(detour.at(-1)).toBe(idx('E6'));
    const [x, y, z] = waypointPos(waypoints[idx('K3')]!);
    expect(NAMES[nearestWaypoint(waypoints, x + 1, y, z)]).toBe('K3');
  });

  it('a cada zona de la colina se llega: un punto del grafo ve su centro y se camina derecho hasta él', () => {
    for (const zone of map.hillZones!) {
      const c = hillCenter(zone);
      // Como BotBrain: los puntos más baratos (altura doble), el primero con el camino libre.
      const ranked = waypoints
        .map((w, i) => {
          const [x, y, z] = waypointPos(w);
          return { i, x, y, z, cost: Math.hypot(x - c.x, z - c.z) + 2 * Math.abs(y - c.y) };
        })
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 8);
      const from = ranked.find((w) => clearWalk(world, c.x, c.y, c.z, w.x, w.y, w.z));
      expect(from, zone.id).toBeDefined();
      expect(walk(from!.x, from!.y, from!.z, c.x, c.y, c.z), `${NAMES[from!.i]} → ${zone.id}`).toBeNull();
    }
  });
});
