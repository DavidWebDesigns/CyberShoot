import { Vector3 } from 'three';
import { BLOCK_OPAQUE, BLOCK_TABLE_SIZE } from '@cybershoot/shared/blocks';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import {
  createGlare,
  createNightVision,
  glareAmount,
  stepGlare,
  stepNightVision,
  type NightVisionEvents,
} from '@cybershoot/shared/nightVision';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { BLOCK_STYLES, GLARE_SAMPLING } from '../render/style';
import { inDarkZone } from '../world/darkness';

// Gafas de visión nocturna del jugador local: el estado (shared/nightVision.ts) más la medición
// de cuánta luz hay en lo que se mira, para el encandilamiento. La medición lanza unos pocos
// rayos en un cono alrededor de la mira: un neón o una lámpara brillan a pleno, una superficie
// fuera de las zonas oscuras (luz ambiental) bastante, y una zona oscura nada.

/** Bloques que detienen la mirada (los recortados dejan ver a través). */
const STOPS_SIGHT = BLOCK_OPAQUE;
/** Brillo propio de cada bloque (neones, lámparas, pantallas). */
const BLOCK_EMISSIVE = new Float32Array(BLOCK_TABLE_SIZE);
for (const [id, style] of Object.entries(BLOCK_STYLES)) BLOCK_EMISSIVE[Number(id)] = style.emissive ?? 0;

const DEG = Math.PI / 180;

export class Goggles {
  readonly state = createNightVision();
  private readonly glare = createGlare();
  private brightness = 0;
  private sinceSampleS = Infinity;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly dir = new Vector3();

  constructor(
    private readonly map: MapDef,
    private readonly world: VoxelSource,
  ) {}

  /** Avanza un cuadro. `toggle` = se apretó V. Devuelve los eventos de prender/apagar y si encandiló. */
  update(dt: number, toggle: boolean, eye: Vector3, forward: Vector3): NightVisionEvents & { glared: boolean } {
    const events = stepNightVision(this.state, toggle, dt);
    if (this.state.level > 0) {
      this.sinceSampleS += dt;
      if (this.sinceSampleS >= GLARE_SAMPLING.intervalS) {
        this.sinceSampleS = 0;
        this.brightness = this.sample(eye, forward);
      }
    } else {
      this.brightness = 0;
      this.sinceSampleS = Infinity;
    }
    const glared = stepGlare(this.glare, this.brightness, this.state.level, dt);
    return { ...events, glared };
  }

  /** Visión nocturna puesta (0–1, con la transición). */
  get level(): number {
    return this.state.level;
  }

  /** Blanco del encandilamiento en pantalla (0–1). */
  get glareAmount(): number {
    return glareAmount(this.glare);
  }

  /** ¿Lo que hay justo detrás de la mira es un neón o una lámpara? (para el color de la mira). */
  lookingAtLight(eye: Vector3, dir: Vector3, rangeM: number): boolean {
    const hit = raycastVoxels(this.world, { ox: eye.x, oy: eye.y, oz: eye.z, dx: dir.x, dy: dir.y, dz: dir.z }, rangeM, STOPS_SIGHT);
    return hit !== null && (BLOCK_EMISSIVE[hit.block] ?? 0) > 0;
  }

  /** Brillo medido de lo que se mira (0–1), para pruebas. */
  get lastBrightness(): number {
    return this.brightness;
  }

  private sample(eye: Vector3, forward: Vector3): number {
    this.right.set(-forward.z, 0, forward.x);
    if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0);
    this.right.normalize();
    this.up.crossVectors(this.right, forward).normalize();
    const spread = Math.tan(GLARE_SAMPLING.coneDeg * DEG);
    let total = this.ray(eye, forward) * 2;
    for (let i = 0; i < GLARE_SAMPLING.ringRays; i++) {
      const a = (i / GLARE_SAMPLING.ringRays) * Math.PI * 2;
      this.dir
        .copy(forward)
        .addScaledVector(this.right, Math.cos(a) * spread)
        .addScaledVector(this.up, Math.sin(a) * spread)
        .normalize();
      total += this.ray(eye, this.dir);
    }
    return total / (GLARE_SAMPLING.ringRays + 2);
  }

  private ray(eye: Vector3, dir: Vector3): number {
    const range = GLARE_SAMPLING.rangeM;
    const hit = raycastVoxels(this.world, { ox: eye.x, oy: eye.y, oz: eye.z, dx: dir.x, dy: dir.y, dz: dir.z }, range, STOPS_SIGHT);
    if (hit) {
      const emissive = BLOCK_EMISSIVE[hit.block] ?? 0;
      if (emissive > 0) return GLARE_SAMPLING.emissive * emissive;
      // La celda de aire delante de la cara que tocó: ¿tiene luz ambiental?
      const x = (hit.x + hit.nx + 0.5) * VOXEL_SIZE_M;
      const y = (hit.y + hit.ny + 0.5) * VOXEL_SIZE_M;
      const z = (hit.z + hit.nz + 0.5) * VOXEL_SIZE_M;
      return inDarkZone(this.map, x, y, z) ? 0 : GLARE_SAMPLING.litSurface;
    }
    const end = this.dir.copy(dir).multiplyScalar(range).add(eye);
    return inDarkZone(this.map, end.x, end.y, end.z) ? 0 : GLARE_SAMPLING.openAir;
  }
}
