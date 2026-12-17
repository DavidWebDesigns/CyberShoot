import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from 'three';
import { CHUNK_SIZE, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { WorldMaterials } from '../render/worldMaterial';
import type { ChunkMesh, MeshBuffers } from './mesher';
import type { WorkerRequest, WorkerResponse, WorldStats } from './workerProtocol';

// Mundo voxel del lado del hilo principal: arranca el worker, pide las mallas de los chunks
// que están dentro de la distancia de visión (los más cercanos y los de enfrente primero) y
// descarga los que quedaron lejos.

/** Mallas pedidas al worker a la vez: pocas, para poder cambiar de prioridad al moverse. */
const MAX_IN_FLIGHT = 4;
/** Margen extra antes de descargar un chunk (evita cargar y descargar en el borde). */
const UNLOAD_MARGIN_M = 24;
/** Recalcular qué chunks hacen falta cuando la cámara se movió esto, o cada REPLAN_S. */
const REPLAN_MOVE_M = 4;
const REPLAN_S = 0.5;
/** Los chunks detrás de la cámara cuentan como si estuvieran este factor más lejos. */
const BEHIND_PRIORITY_FACTOR = 1.6;

const CHUNK_M = CHUNK_SIZE * VOXEL_SIZE_M;
const CHUNK_BOUNDS = new Sphere(new Vector3(CHUNK_SIZE / 2, CHUNK_SIZE / 2, CHUNK_SIZE / 2), (CHUNK_SIZE / 2) * Math.sqrt(3) + 1);

interface LoadedChunk {
  meshes: Mesh[];
  triangles: number;
}

export interface WorldStreamStats {
  loaded: number;
  inFlight: number;
  queued: number;
  triangles: number;
  meshMsAvg: number;
}

export class VoxelWorld {
  readonly root = new Group();
  stats: WorldStats | null = null;

  private readonly worker: Worker;
  private info: { chunksX: number; chunksY: number; chunksZ: number; nonEmpty: Uint8Array } | null = null;
  private readonly loaded = new Map<number, LoadedChunk>();
  private readonly inFlight = new Set<number>();
  private queue: number[] = [];
  private queueHead = 0;
  private triangles = 0;
  private meshMsTotal = 0;
  private meshCount = 0;
  private lastPlanPos = new Vector3(Infinity, 0, 0);
  private lastPlanTime = -Infinity;
  private viewDistanceM: number;
  private readonly forward = new Vector3();

  constructor(
    mapId: string,
    private readonly materials: WorldMaterials,
    viewDistanceM: number,
    private readonly onReady: (stats: WorldStats) => void,
  ) {
    this.viewDistanceM = viewDistanceM;
    this.root.name = 'voxel-world';
    this.worker = new Worker(new URL('./meshWorker.ts', import.meta.url), { type: 'module', name: 'world' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.handle(event.data);
    this.worker.onerror = (event) => console.error('[world] error en el worker', event.message);
    this.send({ type: 'init', mapId });
  }

  /** Cambia la distancia de visión (Ajustes → Gráficos): se vuelve a decidir qué chunks cargar. */
  setViewDistance(viewDistanceM: number): void {
    this.viewDistanceM = viewDistanceM;
    this.lastPlanPos.set(Infinity, 0, 0);
  }

  get ready(): boolean {
    return this.info !== null;
  }

  streamStats(): WorldStreamStats {
    return {
      loaded: this.loaded.size,
      inFlight: this.inFlight.size,
      queued: this.queue.length - this.queueHead,
      triangles: this.triangles,
      meshMsAvg: this.meshCount ? this.meshMsTotal / this.meshCount : 0,
    };
  }

  /** Llamar cada cuadro con la posición y dirección de la cámara (en metros). */
  update(cameraPos: Vector3, cameraDir: Vector3, timeSeconds: number): void {
    if (!this.info) return;
    if (cameraPos.distanceTo(this.lastPlanPos) >= REPLAN_MOVE_M || timeSeconds - this.lastPlanTime >= REPLAN_S) {
      this.lastPlanPos.copy(cameraPos);
      this.lastPlanTime = timeSeconds;
      this.forward.set(cameraDir.x, 0, cameraDir.z).normalize();
      this.plan(cameraPos);
    }
    this.pump();
  }

  dispose(): void {
    this.worker.terminate();
    for (const key of [...this.loaded.keys()]) this.unload(key);
  }

  private send(request: WorkerRequest): void {
    this.worker.postMessage(request);
  }

  private handle(message: WorkerResponse): void {
    switch (message.type) {
      case 'ready':
        this.info = message;
        this.stats = message.stats;
        this.onReady(message.stats);
        break;
      case 'chunk':
        this.inFlight.delete(message.key);
        this.meshMsTotal += message.ms;
        this.meshCount++;
        if (this.isWanted(message.key, this.lastPlanPos, this.viewDistanceM + UNLOAD_MARGIN_M)) this.load(message.key, message.mesh);
        this.pump();
        break;
      case 'error':
        console.error('[world] el worker falló:\n' + message.message);
        break;
    }
  }

  private coords(key: number): { cx: number; cy: number; cz: number } {
    const { chunksX, chunksZ } = this.info!;
    const perLayer = chunksX * chunksZ;
    const cy = Math.floor(key / perLayer);
    const rest = key - cy * perLayer;
    const cz = Math.floor(rest / chunksX);
    return { cx: rest - cz * chunksX, cy, cz };
  }

  /** Distancia horizontal (m) de la cámara al chunk; vertical aparte. */
  private distances(cx: number, cy: number, cz: number, pos: Vector3): { horizontal: number; vertical: number } {
    const dx = Math.max(cx * CHUNK_M - pos.x, 0, pos.x - (cx + 1) * CHUNK_M);
    const dz = Math.max(cz * CHUNK_M - pos.z, 0, pos.z - (cz + 1) * CHUNK_M);
    const dy = Math.max(cy * CHUNK_M - pos.y, 0, pos.y - (cy + 1) * CHUNK_M);
    return { horizontal: Math.hypot(dx, dz), vertical: dy };
  }

  private isWanted(key: number, pos: Vector3, maxDistanceM: number): boolean {
    const { cx, cy, cz } = this.coords(key);
    return this.distances(cx, cy, cz, pos).horizontal <= maxDistanceM;
  }

  private plan(pos: Vector3): void {
    const { chunksX, chunksY, chunksZ, nonEmpty } = this.info!;
    const viewM = this.viewDistanceM;

    for (const key of [...this.loaded.keys()]) if (!this.isWanted(key, pos, viewM + UNLOAD_MARGIN_M)) this.unload(key);

    const radius = Math.ceil(viewM / CHUNK_M) + 1;
    const ccx = Math.floor(pos.x / CHUNK_M);
    const ccz = Math.floor(pos.z / CHUNK_M);
    const candidates: { key: number; priority: number }[] = [];
    for (let cz = Math.max(0, ccz - radius); cz <= Math.min(chunksZ - 1, ccz + radius); cz++) {
      for (let cx = Math.max(0, ccx - radius); cx <= Math.min(chunksX - 1, ccx + radius); cx++) {
        for (let cy = 0; cy < chunksY; cy++) {
          const key = cx + cz * chunksX + cy * chunksX * chunksZ;
          if (!nonEmpty[key] || this.loaded.has(key) || this.inFlight.has(key)) continue;
          const { horizontal, vertical } = this.distances(cx, cy, cz, pos);
          if (horizontal > viewM) continue;
          const toChunkX = (cx + 0.5) * CHUNK_M - pos.x;
          const toChunkZ = (cz + 0.5) * CHUNK_M - pos.z;
          const behind = toChunkX * this.forward.x + toChunkZ * this.forward.z < -CHUNK_M;
          const priority = Math.hypot(horizontal, vertical) * (behind ? BEHIND_PRIORITY_FACTOR : 1);
          candidates.push({ key, priority });
        }
      }
    }
    candidates.sort((a, b) => a.priority - b.priority);
    this.queue = candidates.map((c) => c.key);
    this.queueHead = 0;
  }

  private pump(): void {
    while (this.inFlight.size < MAX_IN_FLIGHT && this.queueHead < this.queue.length) {
      const key = this.queue[this.queueHead++]!;
      if (this.loaded.has(key) || this.inFlight.has(key)) continue;
      this.inFlight.add(key);
      this.send({ type: 'mesh', key });
    }
  }

  private load(key: number, mesh: ChunkMesh): void {
    if (this.loaded.has(key)) this.unload(key);
    const { cx, cy, cz } = this.coords(key);
    const meshes: Mesh[] = [];
    let triangles = 0;
    const add = (buffers: MeshBuffers | null, water: boolean): void => {
      if (!buffers) return;
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(buffers.positions, 3));
      geometry.setAttribute('aLight', new BufferAttribute(buffers.light, 4, true));
      geometry.setAttribute('aInfo', new BufferAttribute(buffers.info, 4));
      geometry.setIndex(new BufferAttribute(buffers.indices, 1));
      geometry.boundingSphere = CHUNK_BOUNDS.clone();
      let object: Mesh;
      if (water) {
        object = new Mesh(geometry, this.materials.water);
      } else if (buffers.opaqueIndexCount < buffers.indices.length) {
        geometry.addGroup(0, buffers.opaqueIndexCount, 0);
        geometry.addGroup(buffers.opaqueIndexCount, buffers.indices.length - buffers.opaqueIndexCount, 1);
        object = new Mesh(geometry, [this.materials.solid, this.materials.cutout]);
      } else {
        object = new Mesh(geometry, this.materials.solid);
      }
      object.name = `chunk-${cx}-${cy}-${cz}${water ? '-water' : ''}`;
      object.position.set(cx * CHUNK_M, cy * CHUNK_M, cz * CHUNK_M);
      object.scale.setScalar(VOXEL_SIZE_M);
      object.matrixAutoUpdate = false;
      object.updateMatrix();
      this.root.add(object);
      meshes.push(object);
      triangles += buffers.indices.length / 3;
    };
    add(mesh.solid, false);
    add(mesh.water, true);
    this.loaded.set(key, { meshes, triangles });
    this.triangles += triangles;
  }

  private unload(key: number): void {
    const chunk = this.loaded.get(key);
    if (!chunk) return;
    for (const mesh of chunk.meshes) {
      this.root.remove(mesh);
      mesh.geometry.dispose();
    }
    this.triangles -= chunk.triangles;
    this.loaded.delete(key);
  }
}
