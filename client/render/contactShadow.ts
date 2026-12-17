import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { CONTACT_SHADOW } from './style';

// Sombra de contacto: una mancha oscura bajo los pies de los demás jugadores, para que se vea
// dónde pisan. Es el único tipo de sombra del juego (la luz del mundo va horneada por voxel) y se
// apaga con los gráficos en Baja (docs/hud-movil-ajustes.md → Rendimiento móvil).

let shared: { geometry: PlaneGeometry; texture: CanvasTexture } | null = null;

function assets(): { geometry: PlaneGeometry; texture: CanvasTexture } {
  if (shared) return shared;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.45, 'rgba(0,0,0,0.7)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  const geometry = new PlaneGeometry(CONTACT_SHADOW.sizeM, CONTACT_SHADOW.sizeM).rotateX(-Math.PI / 2);
  shared = { geometry, texture: new CanvasTexture(canvas) };
  return shared;
}

export function createContactShadow(): Mesh {
  const { geometry, texture } = assets();
  const shadow = new Mesh(geometry, new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
  shadow.visible = false;
  shadow.renderOrder = 1;
  return shadow;
}

/** La pone en el piso debajo de unos pies; se borra con la altura (saltando, en una escalera). */
export function placeContactShadow(shadow: Mesh, world: VoxelSource, x: number, y: number, z: number): void {
  const above = 0.2;
  const hit = raycastVoxels(world, { ox: x, oy: y + above, oz: z, dx: 0, dy: -1, dz: 0 }, CONTACT_SHADOW.maxHeightM + above, BLOCK_OPAQUE);
  const height = hit ? Math.max(0, hit.distanceM - above) : CONTACT_SHADOW.maxHeightM;
  shadow.visible = height < CONTACT_SHADOW.maxHeightM;
  if (!shadow.visible) return;
  shadow.position.set(x, y - height + 0.02, z);
  (shadow.material as MeshBasicMaterial).opacity = CONTACT_SHADOW.opacity * (1 - height / CONTACT_SHADOW.maxHeightM);
}
