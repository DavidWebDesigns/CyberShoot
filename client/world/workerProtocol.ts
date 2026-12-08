import type { ChunkMesh } from './mesher';

// Mensajes entre el hilo principal y el worker del mundo (client/world/meshWorker.ts).

export type WorkerRequest =
  /** Generar el mapa y calcular la luz. Responde con 'ready'. */
  | { type: 'init'; mapId: string }
  /** Construir la malla de un chunk. Responde con 'chunk'. */
  | { type: 'mesh'; key: number };

export interface WorldStats {
  buildMs: number;
  lightMs: number;
  lightSources: number;
  litChunks: number;
  /** Memoria de voxeles + luz en el worker. */
  memoryMB: number;
}

export type WorkerResponse =
  | {
      type: 'ready';
      chunksX: number;
      chunksY: number;
      chunksZ: number;
      /** 1 por cada chunk que tiene algo que no es aire (índice = VoxelGrid.chunkIndex). */
      nonEmpty: Uint8Array;
      stats: WorldStats;
    }
  | { type: 'chunk'; key: number; mesh: ChunkMesh; ms: number }
  | { type: 'error'; message: string };
