import { beforeAll, describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import { ROYALE_SPAWN_MAX_R_M, ROYALE_SPAWN_MIN_R_M, VOXEL_SIZE_M, ZONE_START_RADIUS_M } from '@cybershoot/shared/constants';
import { insideBoxes } from '@cybershoot/shared/playArea';
import { Random } from '@cybershoot/shared/random';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { ZONE_MIN_RADIUS_M } from '@cybershoot/shared/zone';
import { NavGraph } from './botNav';
import { loadMap, type LoadedMap } from './maps';
import { buildSurfaceGraph, royaleNav } from './navGrid';

// El grafo de caminos automático de Último en pie (server/navGrid.ts): en un mundo de prueba (se
// rodea una pared, no se cruza el agua, se sube un escalón pero no un muro) y en el mapa 1 (todo
// el primer círculo conectado en un solo grafo, los spawns en el anillo y los centros finales de
// la zona alcanzables).

const V = VOXEL_SIZE_M;
const G = 4;

/** 96 × 24 × 64 voxeles: piso, una pared con un hueco, un foso de agua al este y un escalón. */
function testWorld(): VoxelGrid {
  const w = new VoxelGrid(96, 24, 64);
  w.fill(0, 0, 0, 96, G, 64, Block.CONCRETE_DARK);
  // Pared norte-sur en x = 30 con un hueco en z 28–36.
  w.fill(30, G, 0, 32, G + 10, 28, Block.CONCRETE_DARK);
  w.fill(30, G, 36, 32, G + 10, 64, Block.CONCRETE_DARK);
  // Foso de agua de lado a lado en x 70–78: la otra orilla queda aparte.
  w.fill(70, 1, 0, 78, G, 64, Block.WATER);
  // Una plataforma de un voxel (se sube caminando) y una caja de 6 (no).
  w.fill(40, G, 4, 56, G + 1, 20, Block.CONCRETE_DARK);
  w.fill(40, G, 44, 56, G + 6, 60, Block.CONCRETE_DARK);
  return w;
}

describe('grafo automático en un mundo de prueba', () => {
  const graph = new NavGraph(buildSurfaceGraph(testWorld(), { groundY: G }));
  const near = (x: number, z: number) => graph.nearest(x * V, G * V, z * V);

  it('se rodea la pared por el hueco', () => {
    const path = graph.findPath(near(10, 10), near(50, 30));
    expect(path).not.toBeNull();
    // Cruza la pared (x = 31) una vez, y por el hueco (z 28–36).
    const crossings: number[] = [];
    for (let k = 1; k < path!.length; k++) {
      const [ax, , az] = graph.pos(path![k - 1]!);
      const [bx, , bz] = graph.pos(path![k]!);
      if ((ax - 31 * V) * (bx - 31 * V) < 0) crossings.push((az + bz) / 2 / V);
    }
    expect(crossings).toHaveLength(1);
    expect(crossings[0]).toBeGreaterThan(28);
    expect(crossings[0]).toBeLessThan(36);
  });

  it('se sube a la plataforma de un voxel; la caja alta no tiene puntos encima', () => {
    const top = graph.nearest(48 * V, (G + 1) * V, 12 * V);
    expect(graph.pos(top)[1]).toBeCloseTo((G + 1) * V, 5);
    expect(graph.findPath(near(10, 10), top)).not.toBeNull();
    for (let i = 0; i < graph.size; i++) {
      const [x, y, z] = graph.pos(i);
      if (x > 40 * V && x < 56 * V && z > 44 * V && z < 60 * V) expect(y).toBeLessThan((G + 2) * V);
    }
  });

  it('se queda con la parte conectada más grande: la orilla al otro lado del agua queda afuera', () => {
    expect(graph.size).toBeGreaterThan(40);
    for (let i = 0; i < graph.size; i++) expect(graph.pos(i)[0]).toBeLessThan(70 * V);
  });
});

describe('grafo de Último en pie en el mapa 1', () => {
  let map: LoadedMap;
  let nav: ReturnType<typeof royaleNav>;
  beforeAll(() => {
    map = loadMap('industrial-complex');
    nav = royaleNav(map.def, map.grid);
  });
  const center = () => ({ x: (map.def.size.x * V) / 2, z: (map.def.size.z * V) / 2 });

  it('cubre el primer círculo de la zona en un solo grafo (se arma en menos de unos segundos)', () => {
    expect(nav.nav.size).toBeGreaterThan(35_000);
    expect(nav.buildMs).toBeLessThan(5_000);
    const c = center();
    for (let i = 0; i < nav.nav.size; i += 97) {
      const [x, , z] = nav.nav.pos(i);
      expect(Math.hypot(x - c.x, z - c.z)).toBeLessThanOrEqual(ZONE_START_RADIUS_M + 12);
    }
    // Caminos entre puntos al azar, también lejanos (cruzando el canal).
    const rng = new Random(9);
    for (let n = 0; n < 25; n++) {
      const a = rng.int(0, nav.nav.size - 1);
      const b = rng.int(0, nav.nav.size - 1);
      expect(nav.nav.findPath(a, b)).not.toBeNull();
    }
  });

  it('se usa el mismo grafo en todas las salas del mapa', () => {
    expect(royaleNav(map.def, map.grid)).toBe(nav);
  });

  it(`los spawns (muchos, para ${ROYALE_SPAWN_MIN_R_M}–${ROYALE_SPAWN_MAX_R_M} m del centro) quedan en el piso, a la luz y mirando al centro`, () => {
    expect(nav.spawns.length).toBeGreaterThanOrEqual(300);
    const c = center();
    for (const s of nav.spawns) {
      const x = (s.pos.x + 0.5) * V;
      const z = (s.pos.z + 0.5) * V;
      const d = Math.hypot(x - c.x, z - c.z);
      expect(d).toBeGreaterThanOrEqual(ROYALE_SPAWN_MIN_R_M - 1);
      expect(d).toBeLessThanOrEqual(ROYALE_SPAWN_MAX_R_M + 1);
      expect(s.pos.y).toBeGreaterThanOrEqual(map.def.groundLevel);
      expect(insideBoxes(map.def.darkZones, s.pos.x, s.pos.y, s.pos.z)).toBe(false);
      expect(map.grid.get(s.pos.x, s.pos.y, s.pos.z)).toBe(0);
      expect(map.grid.get(s.pos.x, s.pos.y + 3, s.pos.z)).toBe(0);
      // Mirando hacia el centro (yaw 0 = -z).
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      expect((fx * (c.x - x) + fz * (c.z - z)) / d).toBeGreaterThan(0.99);
    }
  });

  it('los centros finales de la zona quedan en el piso, a la luz, dentro de lo alcanzable y cerca del grafo', () => {
    const centers = map.def.zoneCenterCandidates ?? [];
    expect(centers.length).toBeGreaterThanOrEqual(6);
    const c = center();
    for (const p of centers) {
      const x = (p.x + 0.5) * V;
      const z = (p.z + 0.5) * V;
      expect(Math.hypot(x - c.x, z - c.z)).toBeLessThanOrEqual(ZONE_START_RADIUS_M - ZONE_MIN_RADIUS_M);
      expect(insideBoxes(map.def.darkZones, p.x, p.y, p.z)).toBe(false);
      expect(map.grid.get(p.x, p.y, p.z)).toBe(0);
      expect(map.grid.get(p.x, p.y + 3, p.z)).toBe(0);
      expect(map.grid.get(p.x, p.y - 1, p.z)).not.toBe(0);
      const [nx, , nz] = nav.nav.pos(nav.nav.nearest(x, p.y * V, z));
      expect(Math.hypot(nx - x, nz - z)).toBeLessThan(ZONE_MIN_RADIUS_M);
    }
  });
});
