import { Block } from '@cybershoot/shared/blocks';
import { CHUNK_SIZE } from '@cybershoot/shared/constants';
import { getMap } from '@cybershoot/shared/maps/index';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { LIGHT_TINTS, blockEmissionTable } from '../render/style';
import { DarkZoneIndex, LightGrid, findEmissiveSeeds, propagateLight, tintLight, type LightSeed } from './lighting';
import { PADDED, PADDED_VOLUME, meshChunk, type ChunkMesh, type MeshBuffers } from './mesher';
import type { WorkerRequest, WorkerResponse } from './workerProtocol';

// Web Worker del mundo: genera el mapa, calcula la luz por voxel y arma las mallas de los
// chunks que pide el hilo principal. Así el juego no se congela mientras tanto.

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

interface World {
  map: MapDef;
  grid: VoxelGrid;
  light: LightGrid;
  dark: DarkZoneIndex;
}

let world: World | null = null;

// Volúmenes reutilizables para el mesher.
const volume = {
  blocks: new Uint8Array(PADDED_VOLUME),
  light: new Uint16Array(PADDED_VOLUME),
  ambient: new Uint8Array(PADDED_VOLUME),
};

const AMBIENT_FULL = 15;

function init(mapId: string): void {
  const map = getMap(mapId);
  const t0 = performance.now();
  const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
  map.build(grid);
  const t1 = performance.now();

  const dark = new DarkZoneIndex(grid, map.darkZones);
  const light = new LightGrid(grid);
  const seeds: LightSeed[] = findEmissiveSeeds(grid, blockEmissionTable(tintLight));
  for (const l of map.lights) seeds.push({ ...l.pos, value: tintLight(LIGHT_TINTS[l.tint], l.level) });
  propagateLight(grid, light, dark, seeds);
  const t2 = performance.now();

  world = { map, grid, light, dark };

  const nonEmpty = new Uint8Array(grid.chunkCount);
  grid.forEachChunk((chunk, index) => {
    if (!chunk.isEmpty()) nonEmpty[index] = 1;
  });

  scope.postMessage(
    {
      type: 'ready',
      chunksX: grid.chunksX,
      chunksY: grid.chunksY,
      chunksZ: grid.chunksZ,
      nonEmpty,
      stats: {
        buildMs: t1 - t0,
        lightMs: t2 - t1,
        lightSources: seeds.length,
        litChunks: light.litChunkCount,
        memoryMB: (grid.ownedBytes() + light.bytes()) / (1024 * 1024),
      },
    },
    [nonEmpty.buffer],
  );
}

function meshKey(key: number): void {
  if (!world) throw new Error('El worker recibió "mesh" antes de "init"');
  const { grid, light, dark } = world;
  const t0 = performance.now();
  const { cx, cy, cz } = grid.chunkCoords(key);
  const x0 = cx * CHUNK_SIZE - 1;
  const y0 = cy * CHUNK_SIZE - 1;
  const z0 = cz * CHUNK_SIZE - 1;

  // Debajo del mapa cuenta como roca, para no dibujar la cara de abajo del suelo.
  grid.readBox(x0, y0, z0, PADDED, PADDED, PADDED, volume.blocks, Block.ROCK);
  light.readBox(x0, y0, z0, PADDED, PADDED, PADDED, volume.light);
  if (dark.touchesBox(x0, y0, z0, PADDED, PADDED, PADDED)) {
    let i = 0;
    for (let y = y0; y < y0 + PADDED; y++)
      for (let z = z0; z < z0 + PADDED; z++)
        for (let x = x0; x < x0 + PADDED; x++) volume.ambient[i++] = dark.isDark(x, y, z) ? 0 : AMBIENT_FULL;
  } else {
    volume.ambient.fill(AMBIENT_FULL);
  }

  const mesh = meshChunk(volume);
  scope.postMessage({ type: 'chunk', key, mesh, ms: performance.now() - t0 }, transferables(mesh));
}

function transferables(mesh: ChunkMesh): Transferable[] {
  const list: Transferable[] = [];
  const add = (buffers: MeshBuffers | null): void => {
    if (!buffers) return;
    list.push(buffers.positions.buffer, buffers.light.buffer, buffers.info.buffer, buffers.indices.buffer);
  };
  add(mesh.solid);
  add(mesh.water);
  return list;
}

scope.onmessage = (event) => {
  const request = event.data;
  try {
    if (request.type === 'init') init(request.mapId);
    else meshKey(request.key);
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  }
};
