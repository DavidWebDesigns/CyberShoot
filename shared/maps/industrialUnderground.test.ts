import { beforeAll, describe, expect, it } from 'vitest';
import { BLOCK_SOLID, Block } from '../blocks';
import { PHYSICS_HZ, VOXEL_SIZE_M } from '../constants';
import { spawnBody, stepBody, type MoveInput, type PlayerBody } from '../physics';
import { VoxelGrid } from '../voxelGrid';
import {
  CANALS,
  CANAL_CROSSINGS,
  G,
  ROADS,
  SUB_CELL,
  SUB_CELLS,
  SUB_CHANNEL,
  SUB_FLOOR,
  SUB_LANE,
  SUB_STAIRWELLS,
  SUB_TOP,
  SUB_WIDE,
  WATER_TOP,
  canalRect,
  stairwellHole,
  type Canal,
} from './industrial/layout';
import { SUB_PLAN, isCollectorCol, isCollectorRow, subCellIndex, subEntrances, subNodeRect, type SubPassage } from './industrial/underground';
import { BASEMENT_CORRIDOR } from './industrial/warehouse';
import { industrialComplex as map } from './industrialComplex';
import type { Box3, Vec3 } from './mapDef';

// Subnivel (laberinto de drenaje) y canales del mapa 1: que todo se pueda recorrer con la física
// del jugador y que no haya partes del laberinto sin salida a la superficie.

const V = VOXEL_SIZE_M;
const N = SUB_CELLS;
const FACE = { west: Math.PI / 2, east: -Math.PI / 2, north: Math.PI, south: 0 } as const;

function buildMap(): VoxelGrid {
  const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
  map.build(grid);
  return grid;
}

function spawnAt(grid: VoxelGrid, x: number, y: number, z: number): PlayerBody {
  return spawnBody(grid, x * V, y * V, z * V);
}

function walk(grid: VoxelGrid, body: PlayerBody, seconds: number, input: Partial<MoveInput>, until?: (b: PlayerBody) => boolean): void {
  const move: MoveInput = { forward: 0, strafe: 0, yaw: 0, jump: false, crouch: false, walk: false, ...input };
  for (let i = 0; i < seconds * PHYSICS_HZ; i++) {
    stepBody(body, move, grid);
    if (until?.(body)) return;
  }
}

const solidAt = (grid: VoxelGrid, x: number, y: number, z: number): boolean => BLOCK_SOLID[grid.get(Math.floor(x), Math.floor(y), Math.floor(z))] === 1;

function overlaps(a: Box3, b: Box3): boolean {
  return a.min.x < b.max.x && b.min.x < a.max.x && a.min.y < b.max.y && b.min.y < a.max.y && a.min.z < b.max.z && b.min.z < a.max.z;
}

function inBox(p: Vec3, b: Box3): boolean {
  return p.x >= b.min.x && p.x < b.max.x && p.y >= b.min.y && p.y < b.max.y && p.z >= b.min.z && p.z < b.max.z;
}

/** Yaw para recorrer un pasaje desde el nodo hacia su destino (o al revés). */
function passageYaw(p: SubPassage, outward: boolean): number {
  const toFar = Math.sign(p.far - p.near) * (outward ? 1 : -1);
  if (p.axis === 'x') return toFar > 0 ? FACE.east : FACE.west;
  return toFar > 0 ? FACE.north : FACE.south;
}

describe('mapa 1: subnivel y canales', () => {
  let grid: VoxelGrid;
  beforeAll(() => {
    grid = buildMap();
  });

  it('el laberinto cubre todo el mapa salvo los canales, el pozo y el sótano', () => {
    let cells = 0;
    for (let c = 0; c < N * N; c++) cells += SUB_PLAN.included[c]!;
    expect(cells).toBeGreaterThan(0.8 * N * N);
    // Hay laberinto en las cuatro esquinas y en el centro.
    for (const [i, j] of [
      [2, 2],
      [N - 3, 2],
      [2, N - 3],
      [N - 3, N - 3],
      [30, 30],
    ] as const)
      expect(SUB_PLAN.included[subCellIndex(i, j)], `celda (${i}, ${j})`).toBe(1);
  });

  it('cada nodo y cada pasillo es aire caminable con piso, 3 m de alto', () => {
    const problems: string[] = [];
    const check = (x: number, z: number, where: string): void => {
      if (!solidAt(grid, x, SUB_FLOOR - 1, z) && grid.get(x, SUB_FLOOR - 1, z) !== Block.WATER) problems.push(`${where}: sin piso en (${x}, ${z})`);
      for (let y = SUB_FLOOR; y < SUB_TOP; y++) if (solidAt(grid, x, y, z)) problems.push(`${where}: sólido en (${x}, ${y}, ${z})`);
      if (!solidAt(grid, x, SUB_TOP, z)) problems.push(`${where}: sin techo en (${x}, ${z})`);
    };
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const c = subCellIndex(i, j);
        if (!SUB_PLAN.included[c]) continue;
        const node = subNodeRect(i, j);
        // Cerca de una esquina del nodo (sin el caño de las galerías), salvo en las alcantarillas
        // (que no tienen techo).
        const isManhole = SUB_PLAN.manholes.some((m) => m.i === i && m.j === j);
        if (!isManhole) check(node.x0 + 1, node.z0 + 1, `nodo (${i}, ${j})`);
        const wideE = isCollectorRow(j);
        const wideN = isCollectorCol(i);
        // A mitad del pasillo, por la vereda en las galerías (el centro es el canal de agua).
        if (SUB_PLAN.edgeE[c]) check((i + 1) * SUB_CELL, j * SUB_CELL + (wideE ? SUB_WIDE.a + 1 : SUB_LANE.a + 3), `pasillo E (${i}, ${j})`);
        if (SUB_PLAN.edgeN[c]) check(i * SUB_CELL + (wideN ? SUB_WIDE.a + 1 : SUB_LANE.a + 3), (j + 1) * SUB_CELL, `pasillo N (${i}, ${j})`);
      }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('las galerías colectoras tienen un canal de agua de 1.5 m con rejas para cruzarlo', () => {
    const j = 31;
    const i = 22;
    expect(SUB_PLAN.edgeE[subCellIndex(i, j)]).toBe(1);
    const z = j * SUB_CELL + SUB_CHANNEL.a + 1;
    for (let y = 1; y < SUB_FLOOR; y++) expect(grid.get(i * SUB_CELL + SUB_CELL, y, z)).toBe(Block.WATER);
    expect(grid.get(i * SUB_CELL + SUB_LANE.a + 2, SUB_FLOOR - 1, z)).toBe(Block.GRATE);
    expect(map.water.some((b) => inBox({ x: i * SUB_CELL + SUB_CELL, y: 2, z }, b))).toBe(true);
  });

  it('ninguna parte del laberinto queda sin salida, y cada franja entre canales tiene escaleras o alcantarillas', () => {
    const entrances = subEntrances();
    const withExit = new Set(entrances.map((e) => SUB_PLAN.component[subCellIndex(e.i, e.j)]));
    const withSurface = new Set(entrances.filter((e) => e.kind === 'stairwell' || e.kind === 'manhole').map((e) => SUB_PLAN.component[subCellIndex(e.i, e.j)]));
    const sizes = new Map<number, number>();
    for (let c = 0; c < N * N; c++) if (SUB_PLAN.included[c]) sizes.set(SUB_PLAN.component[c]!, (sizes.get(SUB_PLAN.component[c]!) ?? 0) + 1);
    const lost = [...sizes].filter(([comp]) => !withExit.has(comp));
    expect(lost).toEqual([]);
    // Las partes grandes (las franjas entre canales) se pueden dejar sin mojarse.
    const bigWithoutSurface = [...sizes].filter(([comp, size]) => size >= 30 && !withSurface.has(comp));
    expect(bigWithoutSurface).toEqual([]);
  });

  it('hay 18 escaleras de acceso, 20+ alcantarillas y bocas de desagüe en ambos lados de cada canal', () => {
    expect(SUB_PLAN.stairwells.length).toBe(18);
    expect(SUB_PLAN.manholes.length).toBeGreaterThanOrEqual(20);
    for (const canal of CANALS) {
      const outlets = SUB_PLAN.passages.filter((p) => p.canal === canal);
      const mid = (canal.a0 + canal.a1) / 2;
      expect(outlets.filter((p) => p.near < mid).length, `canal ${canal.id}, lado bajo`).toBeGreaterThanOrEqual(3);
      expect(outlets.filter((p) => p.near > mid).length, `canal ${canal.id}, lado alto`).toBeGreaterThanOrEqual(3);
    }
    expect(SUB_PLAN.passages.filter((p) => p.kind === 'tunnel').length).toBe(1);
    expect(SUB_PLAN.passages.filter((p) => p.kind === 'basement').length).toBe(2);
  });

  it('las entradas de la superficie quedan libres: frente a cada escalera y sobre cada alcantarilla', () => {
    const problems: string[] = [];
    for (const s of SUB_STAIRWELLS) {
      const hole = stairwellHole(s);
      for (let x = hole.x0; x < hole.x1; x++)
        for (let z = hole.z1; z < hole.z1 + 4; z++) {
          if (!solidAt(grid, x, G - 1, z)) problems.push(`escalera (${s.i}, ${s.j}): sin piso frente a la entrada en (${x}, ${z})`);
          for (let y = G; y < G + 4; y++) if (solidAt(grid, x, y, z)) problems.push(`escalera (${s.i}, ${s.j}): tapada en (${x}, ${y}, ${z})`);
        }
    }
    for (const m of SUB_PLAN.manholes)
      for (let y = SUB_TOP; y < G + 3; y++) if (solidAt(grid, m.x + 1, y, m.z + 1)) problems.push(`alcantarilla (${m.x}, ${m.z}): tapada en y ${y}`);
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('las zonas oscuras del subnivel no tocan la superficie, los canales ni las entradas', () => {
    const problems: string[] = [];
    const sub = map.darkZones.filter((d) => d.max.y <= SUB_TOP + 1 && d.min.y < SUB_FLOOR);
    expect(sub.length).toBeGreaterThan(20);
    for (const d of sub) {
      if (d.max.y > G - 1) problems.push(`zona hasta y ${d.max.y}`);
      for (const c of CANALS) {
        const r = canalRect(c, 2);
        if (overlaps(d, { min: { x: r.x0, y: 0, z: r.z0 }, max: { x: r.x1, y: G, z: r.z1 } })) problems.push(`zona sobre el canal ${c.id}`);
      }
      for (const s of SUB_STAIRWELLS) {
        const h = stairwellHole(s);
        if (overlaps(d, { min: { x: h.x0, y: 0, z: h.z0 - 8 }, max: { x: h.x1, y: G, z: h.z1 } })) problems.push(`zona sobre la escalera (${s.i}, ${s.j})`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  // ── Recorridos con la física del jugador ──────────────────────────

  it('se baja por una escalera de acceso hasta el subnivel y se vuelve a subir', () => {
    for (const s of [SUB_STAIRWELLS[0]!, SUB_STAIRWELLS[6]!]) {
      const hole = stairwellHole(s);
      const x = (hole.x0 + hole.x1) / 2;
      const body = spawnAt(grid, x, G, hole.z1 + 3);
      walk(grid, body, 6, { forward: 1, yaw: FACE.south }, (b) => b.z / V < hole.z0 - 2);
      expect(body.y / V, `escalera (${s.i}, ${s.j}) bajando`).toBeCloseTo(SUB_FLOOR, 5);
      walk(grid, body, 6, { forward: 1, yaw: FACE.north }, (b) => b.z / V > hole.z1 + 2);
      expect(body.y / V, `escalera (${s.i}, ${s.j}) subiendo`).toBeCloseTo(G, 5);
    }
  });

  it('se sube por una alcantarilla con su escalera de mano', () => {
    for (const m of [SUB_PLAN.manholes[0]!, SUB_PLAN.manholes[SUB_PLAN.manholes.length - 1]!]) {
      const body = spawnAt(grid, m.x + 1.2, SUB_FLOOR, m.z + 1);
      expect(body.y / V).toBeCloseTo(SUB_FLOOR, 5);
      walk(grid, body, 8, { forward: 1, yaw: FACE.west }, (b) => b.onGround && b.y / V >= G);
      walk(grid, body, 0.5, { forward: 1, yaw: FACE.west });
      expect(body.y / V, `alcantarilla (${m.x}, ${m.z})`).toBeCloseTo(G, 5);
    }
  });

  it('desde el agua de cada canal se entra por una boca de desagüe y se llega al laberinto', () => {
    for (const canal of CANALS) {
      const outlet = SUB_PLAN.passages.find((p) => p.canal === canal)!;
      const b = (outlet.b0 + outlet.b1) / 2;
      const t = outlet.far + Math.sign(outlet.far - outlet.near) * 4; // en el agua, frente a la boca
      const body = outlet.axis === 'x' ? spawnAt(grid, t, WATER_TOP, b) : spawnAt(grid, b, WATER_TOP, t);
      walk(grid, body, 2, {});
      expect(body.swimming, `canal ${canal.id}`).toBe(true);
      const nearAxis = (bd: PlayerBody): number => (outlet.axis === 'x' ? bd.x : bd.z) / V;
      walk(grid, body, 10, { forward: 1, yaw: passageYaw(outlet, false) }, (bd) => Math.abs(nearAxis(bd) - outlet.near) < 1);
      expect(body.inWater, `canal ${canal.id}`).toBe(false);
      expect(body.y / V, `canal ${canal.id}`).toBeCloseTo(SUB_FLOOR, 5);
    }
  });

  it('el laberinto se une al túnel del pozo y al sótano de la bodega', () => {
    const tunnel = SUB_PLAN.passages.find((p) => p.kind === 'tunnel')!;
    const body = spawnAt(grid, tunnel.far + 1.5, WATER_TOP, (tunnel.b0 + tunnel.b1) / 2);
    expect(body.y / V).toBeCloseTo(WATER_TOP, 5);
    walk(grid, body, 6, { forward: 1, yaw: FACE.west }, (b) => b.x / V < tunnel.near - 2);
    expect(body.y / V).toBeCloseTo(SUB_FLOOR, 5);

    for (const basement of SUB_PLAN.passages.filter((p) => p.kind === 'basement')) {
      const start = spawnAt(grid, (basement.b0 + basement.b1) / 2, SUB_FLOOR, (BASEMENT_CORRIDOR.z0 + BASEMENT_CORRIDOR.z1) / 2);
      walk(grid, start, 8, { forward: 1, yaw: FACE.south }, (b) => b.z / V < basement.near - 2);
      expect(start.z / V).toBeLessThan(basement.near);
      expect(start.y / V).toBeCloseTo(SUB_FLOOR, 5);
    }
  });

  it('los caminos cruzan los canales nuevos por puentes, y hay pasarelas peatonales', () => {
    const roadCrossings = CANAL_CROSSINGS.filter((x) => x.kind === 'road');
    expect(roadCrossings.length).toBe(4);
    for (const x of roadCrossings) {
      const c: Canal = x.canal;
      const v = (x.v0 + x.v1) / 2;
      const [from, to, yaw] = c.axis === 'z' ? [[c.a0 - 12, v], [c.a1 + 12, v], FACE.east] : [[v, c.a0 - 12], [v, c.a1 + 12], FACE.north];
      const body = spawnAt(grid, from[0]!, G, from[1]!);
      walk(grid, body, 5, { forward: 1, yaw }, (b) => Math.hypot(b.x / V - to[0]!, b.z / V - to[1]!) < 2);
      expect(Math.hypot(body.x / V - to[0]!, body.z / V - to[1]!), `puente sobre ${c.id}`).toBeLessThan(2);
      expect(body.y / V).toBeCloseTo(G, 5);
    }
    expect(CANAL_CROSSINGS.filter((x) => x.kind === 'foot').length).toBeGreaterThanOrEqual(10);
    // Los caminos siguen siendo caminos: asfalto sobre los puentes.
    expect(ROADS.length).toBeGreaterThan(0);
  });

  it('de cada canal nuevo se sale por una escalera de mano', () => {
    for (const c of CANALS.filter((k) => k.id !== 'principal')) {
      // Escalera de mano en v = 40 + 80k del lado bajo (pegada a la pared, dentro del agua).
      let v = 40;
      while (grid.get(c.axis === 'z' ? c.a0 : v, 4, c.axis === 'z' ? v : c.a0) !== Block.LADDER) v += 80;
      const t = c.a0 + 5;
      const body = c.axis === 'z' ? spawnAt(grid, t, WATER_TOP, v + 0.5) : spawnAt(grid, v + 0.5, WATER_TOP, t);
      walk(grid, body, 2, {});
      expect(body.swimming, `canal ${c.id}`).toBe(true);
      const yaw = c.axis === 'z' ? FACE.west : FACE.south;
      walk(grid, body, 10, { forward: 1, yaw }, (b) => b.onGround && b.y / V >= G);
      walk(grid, body, 1, { forward: 1, yaw });
      expect(body.y / V, `canal ${c.id}`).toBeCloseTo(G, 5);
    }
  });

  it('el mapa con el subnivel ocupa menos de 60 MB de grilla', () => {
    expect(grid.ownedBytes()).toBeLessThan(60 * 1024 * 1024);
  });
});
