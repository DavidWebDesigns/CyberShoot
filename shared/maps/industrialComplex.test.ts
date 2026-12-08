import { beforeAll, describe, expect, it } from 'vitest';
import { BLOCK_OPAQUE, Block } from '../blocks';
import { MAP_HEIGHT_VOXELS, MAP_SIZE_VOXELS } from '../constants';
import { VoxelGrid } from '../voxelGrid';
import { CANAL, G, ROADS, TOWER, TUNNEL, TUNNEL_Y0, WELL } from './industrial/layout';
import { industrialComplex as map } from './industrialComplex';
import type { Box3, Vec3 } from './mapDef';

function buildMap(): VoxelGrid {
  const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
  map.build(grid);
  return grid;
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
});
