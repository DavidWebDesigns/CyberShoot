import { beforeAll, describe, expect, it } from 'vitest';
import { BLOCK_OPAQUE, BLOCK_SOLID, Block } from '../blocks';
import { DROP_MIN_DIST_SPAWN_M, MAP_HEIGHT_VOXELS, MAP_SIZE_VOXELS, PHYSICS_HZ, VOXEL_SIZE_M } from '../constants';
import { spawnBody, stepBody, type MoveInput, type PlayerBody } from '../physics';
import { floorBelow, inPickupRange } from '../pickup';
import { VoxelGrid } from '../voxelGrid';
import { CANAL, G, ROADS, TOWER, TUNNEL, TUNNEL_Y0, WATER_TOP, WELL } from './industrial/layout';
import { industrialComplex as map } from './industrialComplex';
import type { Box3, Vec3 } from './mapDef';

function buildMap(): VoxelGrid {
  const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
  map.build(grid);
  return grid;
}

const V = VOXEL_SIZE_M;
/** Yaw para mirar hacia cada lado (0 = -z). */
const FACE = { west: Math.PI / 2, east: -Math.PI / 2, north: Math.PI, south: 0 } as const;

/** Jugador en (x, y, z) en voxeles, apoyado en lo que haya debajo. */
function spawnAt(grid: VoxelGrid, x: number, y: number, z: number): PlayerBody {
  return spawnBody(grid, x * V, y * V, z * V);
}

/** Simula `seconds` con la misma entrada; corta antes si `until` se cumple. */
function walk(grid: VoxelGrid, body: PlayerBody, seconds: number, input: Partial<MoveInput>, until?: (b: PlayerBody) => boolean): void {
  const move: MoveInput = { forward: 0, strafe: 0, yaw: 0, jump: false, crouch: false, walk: false, ...input };
  for (let i = 0; i < seconds * PHYSICS_HZ; i++) {
    stepBody(body, move, grid);
    if (until?.(body)) return;
  }
}

function inBox(p: Vec3, b: Box3): boolean {
  return p.x >= b.min.x && p.x < b.max.x && p.y >= b.min.y && p.y < b.max.y && p.z >= b.min.z && p.z < b.max.z;
}

function solid(grid: VoxelGrid, x: number, y: number, z: number): boolean {
  return BLOCK_OPAQUE[grid.get(Math.floor(x), Math.floor(y), Math.floor(z))] === 1;
}

describe('mapa 1: complejo industrial', () => {
  let grid: VoxelGrid;
  beforeAll(() => {
    grid = buildMap();
  });

  it('mide 1 km² y 64 voxeles de alto', () => {
    expect(map.size).toEqual({ x: MAP_SIZE_VOXELS, y: MAP_HEIGHT_VOXELS, z: MAP_SIZE_VOXELS });
    expect(map.groundLevel).toBe(G);
  });

  it('el suelo de los caminos está justo debajo de groundLevel, con aire encima', () => {
    for (const road of ROADS.slice(-4)) {
      const x = Math.floor((road.x0 + road.x1) / 2) + 3;
      const z = Math.floor((road.z0 + road.z1) / 2) + 3;
      expect(grid.get(x, G - 1, z)).toBe(Block.ASPHALT);
      for (let y = G; y < G + 6; y++) expect(grid.get(x, y, z)).toBe(Block.AIR);
    }
  });

  it('hay agua en el pozo y en el canal', () => {
    expect(grid.get(WELL.x, 4, WELL.z)).toBe(Block.WATER);
    expect(grid.get((CANAL.x0 + CANAL.x1) >> 1, 4, 1150)).toBe(Block.WATER);
    for (const p of [
      { x: WELL.x, y: 4, z: WELL.z },
      { x: (CANAL.x0 + CANAL.x1) >> 1, y: 4, z: 1150 },
    ]) {
      expect(map.water.some((b) => inBox(p, b))).toBe(true);
    }
  });

  it('el túnel secreto es un pasaje de aire del pozo al canal, y es zona oscura', () => {
    for (const segment of TUNNEL) {
      const cx = Math.floor((segment.x0 + segment.x1) / 2);
      const cz = Math.floor((segment.z0 + segment.z1) / 2);
      for (let x = segment.x0; x < segment.x1; x++) {
        for (let z = segment.z0; z < segment.z1; z++) {
          if (x !== cx && z !== cz) continue; // eje central del tramo
          for (let y = TUNNEL_Y0; y < TUNNEL_Y0 + 3; y++) expect(solid(grid, x, y, z)).toBe(false);
        }
      }
      const middle = { x: cx, y: TUNNEL_Y0 + 1, z: cz };
      expect(map.darkZones.some((b) => inBox(middle, b))).toBe(true);
    }
  });

  it('la torre de agua llega hasta arriba y el letrero faro está sobre ella', () => {
    expect(solid(grid, TOWER.x, MAP_HEIGHT_VOXELS - 1, TOWER.z)).toBe(true);
    const beacon = map.beaconSigns[0]!;
    expect(Math.floor(beacon.pos.x)).toBe(TOWER.x);
    expect(Math.floor(beacon.pos.z)).toBe(TOWER.z);
    expect(beacon.pos.y).toBeGreaterThan(MAP_HEIGHT_VOXELS);
  });

  it('los lugares de la cámara están en el aire y dentro del mapa', () => {
    expect(map.pointsOfInterest.length).toBeGreaterThanOrEqual(9);
    for (const poi of map.pointsOfInterest) {
      expect(grid.inBounds(Math.floor(poi.pos.x), 0, Math.floor(poi.pos.z)), poi.id).toBe(true);
      if (poi.pos.y < MAP_HEIGHT_VOXELS) expect(solid(grid, poi.pos.x, poi.pos.y, poi.pos.z), poi.id).toBe(false);
    }
  });

  it('las zonas oscuras y las luces están dentro del mapa', () => {
    for (const b of map.darkZones) {
      expect(b.min.x).toBeGreaterThanOrEqual(0);
      expect(b.min.y).toBeGreaterThanOrEqual(0);
      expect(b.min.z).toBeGreaterThanOrEqual(0);
      expect(b.max.x).toBeLessThanOrEqual(map.size.x);
      expect(b.max.y).toBeLessThanOrEqual(map.size.y);
      expect(b.max.z).toBeLessThanOrEqual(map.size.z);
      expect(b.max.x > b.min.x && b.max.y > b.min.y && b.max.z > b.min.z).toBe(true);
    }
    for (const light of map.lights) {
      expect(grid.inBounds(light.pos.x, light.pos.y, light.pos.z)).toBe(true);
      expect(light.level).toBeGreaterThan(0);
    }
  });

  // Recorridos con la física compartida: que cada lugar se pueda alcanzar caminando.
  it('se sube a la pasarela de la bodega por la escalera oeste', () => {
    const body = spawnAt(grid, 933, G, 942.5);
    walk(grid, body, 6, { forward: 1, yaw: FACE.west }, (b) => b.x / V <= 915.5);
    walk(grid, body, 1.5, { forward: 1, yaw: FACE.south });
    expect(body.y / V).toBeCloseTo(G + 10, 5);
    expect(body.z / V).toBeLessThan(940);
  });

  it('se sube a la torre de agua por la escalera de mano', () => {
    const body = spawnAt(grid, TOWER.x + 15, G, TOWER.z);
    walk(grid, body, 15, { forward: 1, yaw: FACE.west }, (b) => b.onGround && b.y / V > TOWER.legTop);
    walk(grid, body, 0.5, { forward: 1, yaw: FACE.west });
    expect(body.y / V).toBeCloseTo(TOWER.legTop + 1, 5);
    expect(body.x / V).toBeLessThan(TOWER.x + TOWER.walkR - 1);
  });

  it('del agua del pozo se sale al túnel secreto', () => {
    const body = spawnAt(grid, WELL.x + 4, WATER_TOP, WELL.z + 0.5);
    walk(grid, body, 2, {});
    expect(body.swimming).toBe(true);
    walk(grid, body, 8, { forward: 1, yaw: FACE.east }, (b) => b.x / V > WELL.x + WELL.r + 3);
    expect(body.inWater).toBe(false);
    expect(body.y / V).toBeCloseTo(TUNNEL_Y0, 5);
  });

  it('del canal se sale por una escalera de mano', () => {
    const body = spawnAt(grid, CANAL.x0 + 5, WATER_TOP, 1080.5);
    walk(grid, body, 2, {});
    expect(body.swimming).toBe(true);
    walk(grid, body, 10, { forward: 1, yaw: FACE.west }, (b) => b.onGround && b.y / V >= G);
    walk(grid, body, 1, { forward: 1, yaw: FACE.west });
    expect(body.y / V).toBeCloseTo(G, 5);
    expect(body.x / V).toBeLessThan(CANAL.x0 - 1);
  });

  it('se genera igual siempre (cliente y servidor ven el mismo mapa)', () => {
    const again = buildMap();
    let differentLayers = 0;
    grid.forEachChunk((chunk, index) => {
      const other = again.getChunkByIndex(index);
      expect(other).toBeDefined();
      chunk.layers.forEach((layer, ly) => {
        const otherLayer = other!.layers[ly]!;
        if (layer === otherLayer) return;
        for (let i = 0; i < layer.length; i++) {
          if (layer[i] !== otherLayer[i]) {
            differentLayers++;
            break;
          }
        }
      });
    });
    expect(differentLayers).toBe(0);
  });

  it('los puntos de drops (40+) quedan en el piso, con lugar arriba y lejos de los spawns', () => {
    expect(map.weaponSpawnPoints.length).toBeGreaterThanOrEqual(40);
    const problems: string[] = [];
    for (const p of map.weaponSpawnPoints) {
      const where = `(${p.x}, ${p.y}, ${p.z})`;
      const cx = (p.x + 0.5) * V;
      const cz = (p.z + 0.5) * V;
      // Apoyado justo donde dice: lo de abajo es sólido y desde el punto hasta 1.5 m arriba hay aire o agua.
      const floor = floorBelow(grid, cx, (p.y + 0.5) * V, cz);
      if (Math.abs(floor / V - p.y) > 0.01) problems.push(`${where}: el piso está en y ${floor / V}`);
      for (let dy = 0; dy < 3; dy++) if (BLOCK_SOLID[grid.get(p.x, p.y + dy, p.z)]) problems.push(`${where}: sólido en y + ${dy}`);
      // Un jugador parado ahí lo alcanza.
      const body = spawnAt(grid, p.x + 0.5, p.y, p.z + 0.5);
      if (!inPickupRange(body, { x: cx, y: floor, z: cz })) problems.push(`${where}: fuera de alcance de un jugador parado encima`);
      for (const s of map.spawns) {
        const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z) * V;
        if (d < DROP_MIN_DIST_SPAWN_M) problems.push(`${where}: a ${d.toFixed(1)} m de un spawn`);
      }
    }
    expect(problems).toEqual([]);
    // Más de un tercio en la bodega: los modos rápidos se juegan ahí.
    const inWarehouse = map.weaponSpawnPoints.filter((p) => p.x >= 900 && p.x < 1100 && p.z >= 930 && p.z < 1070);
    expect(inWarehouse.length).toBeGreaterThanOrEqual(15);
  });

  it('los botiquines (15+) quedan en el piso, al alcance, lejos de los spawns y muchos escondidos fuera de la bodega', () => {
    expect(map.medkitPoints.length).toBeGreaterThanOrEqual(15);
    const problems: string[] = [];
    for (const p of map.medkitPoints) {
      const where = `(${p.x}, ${p.y}, ${p.z})`;
      const cx = (p.x + 0.5) * V;
      const cz = (p.z + 0.5) * V;
      const floor = floorBelow(grid, cx, (p.y + 0.5) * V, cz);
      if (Math.abs(floor / V - p.y) > 0.01) problems.push(`${where}: el piso está en y ${floor / V}`);
      for (let dy = 0; dy < 3; dy++) if (BLOCK_SOLID[grid.get(p.x, p.y + dy, p.z)]) problems.push(`${where}: sólido en y + ${dy}`);
      const body = spawnAt(grid, p.x + 0.5, p.y, p.z + 0.5);
      if (!inPickupRange(body, { x: cx, y: floor, z: cz })) problems.push(`${where}: fuera de alcance de un jugador parado encima`);
      for (const s of map.spawns) {
        const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z) * V;
        if (d < DROP_MIN_DIST_SPAWN_M) problems.push(`${where}: a ${d.toFixed(1)} m de un spawn`);
      }
    }
    expect(problems).toEqual([]);
    const outside = map.medkitPoints.filter((p) => !(p.x >= 900 && p.x < 1100 && p.z >= 930 && p.z < 1070));
    expect(outside.length).toBeGreaterThanOrEqual(8);
  });

  it('los puntos de aparición quedan en el piso de la bodega, con lugar para pararse y caminar', () => {
    expect(map.spawns.length).toBeGreaterThanOrEqual(8);
    for (const spawn of map.spawns) {
      const body = spawnAt(grid, spawn.pos.x + 0.5, spawn.pos.y, spawn.pos.z + 0.5);
      expect(body.y).toBeCloseTo(G * V, 5);
      expect(body.onGround).toBe(true);
      // Camina 1 s hacia donde mira sin chocar con nada.
      const start = { x: body.x, z: body.z };
      walk(grid, body, 1, { forward: 1, yaw: spawn.yaw });
      expect(Math.hypot(body.x - start.x, body.z - start.z)).toBeGreaterThan(5);
    }
  });
});
