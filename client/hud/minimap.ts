import { MINIMAP_RANGE_M, MINIMAP_RANGE_ROYALE_M, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { BLOCK_LIQUID, BLOCK_SOLID } from '@cybershoot/shared/blocks';
import type { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import type { ZoneCircle } from '@cybershoot/shared/zone';
import { MINIMAP_STYLE } from '../render/style';

// Minimapa (docs/hud-movil-ajustes.md → Minimapa): tu posición, la zona y los aliados; nunca los
// enemigos. El plano es un corte del mundo a la altura del pecho (así el techo de la bodega no tapa
// lo de adentro), a 1 px por metro; se calcula de a pocas filas por cuadro la primera vez que se ve.

const VOXELS_PER_M = Math.round(1 / VOXEL_SIZE_M);
/** Filas del plano que se calculan en cada dibujo (con 1000 filas, unos 2 s). */
const ROWS_PER_DRAW = 24;
const DRAW_EVERY_MS = 50;

export interface MinimapPoint {
  x: number;
  z: number;
  color: string;
}

export interface MinimapView {
  x: number;
  z: number;
  /** Hacia dónde se mira (rad): queda hacia arriba. */
  yaw: number;
  color: string;
  royale: boolean;
  allies: readonly MinimapPoint[];
  hill: { x: number; z: number; color: string; next: { x: number; z: number } | null } | null;
  circle: ZoneCircle | null;
  nextCircle: ZoneCircle | null;
}

/**
 * Punto del mundo → píxeles desde el centro del minimapa, con la mirada hacia arriba. En el juego,
 * con yaw 0 se mira hacia −Z y al girar a la izquierda el yaw crece.
 */
export function toMinimap(dx: number, dz: number, yaw: number, pxPerM: number): { x: number; y: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: (dx * c - dz * s) * pxPerM, y: (dx * s + dz * c) * pxPerM };
}

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly plan = document.createElement('canvas');
  private readonly planCtx: CanvasRenderingContext2D;
  /** Filas del plano ya calculadas, contando desde `firstRow` (y dando la vuelta al llegar al borde). */
  private rowsDone = 0;
  private firstRow = 0;
  private lastDrawMs = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly grid: VoxelGrid,
    /** Altura del piso (voxel donde se paran los pies). */
    private readonly floorY: number,
  ) {
    this.canvas = root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.plan.width = Math.ceil(grid.sizeX / VOXELS_PER_M);
    this.plan.height = Math.ceil(grid.sizeZ / VOXELS_PER_M);
    this.planCtx = this.plan.getContext('2d')!;
  }

  set visible(on: boolean) {
    if (this.root.hidden === on) this.root.hidden = !on;
  }

  set open(on: boolean) {
    this.root.classList.toggle('open', on);
    document.body.classList.toggle('map-open', on);
  }

  get open(): boolean {
    return this.root.classList.contains('open');
  }

  update(view: MinimapView, nowMs: number): void {
    if (this.root.hidden || nowMs - this.lastDrawMs < DRAW_EVERY_MS) return;
    const width = this.canvas.clientWidth;
    if (width === 0) return;
    this.lastDrawMs = nowMs;
    this.buildPlan(view.z);
    const size = Math.round(width * Math.min(window.devicePixelRatio, 2));
    if (this.canvas.width !== size) this.canvas.width = this.canvas.height = size;
    this.draw(view, size);
  }

  /** Empieza por lo que rodea al jugador, para que el mapa no se abra vacío. */
  private buildPlan(playerZ: number): void {
    const { width, height } = this.plan;
    if (this.rowsDone >= height) return;
    if (this.rowsDone === 0) this.firstRow = Math.min(height - 1, Math.max(0, Math.floor(playerZ - MINIMAP_RANGE_M)));
    const first = (this.firstRow + this.rowsDone) % height;
    const rows = Math.min(ROWS_PER_DRAW, height - this.rowsDone, height - first);
    const image = this.planCtx.createImageData(width, rows);
    const wall = MINIMAP_STYLE.wallRgba;
    const water = MINIMAP_STYLE.waterRgba;
    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < width; x++) {
        const rgba = this.isWall(x, first + r) ? wall : this.isWater(x, first + r) ? water : null;
        if (rgba) image.data.set(rgba, (r * width + x) * 4);
      }
    }
    this.planCtx.putImageData(image, 0, first);
    this.rowsDone += rows;
  }

  /** ¿Hay algo que tape el paso a la altura del pecho en este metro cuadrado? */
  private isWall(x: number, z: number): boolean {
    const y = this.floorY + Math.round(MINIMAP_STYLE.cutM * VOXELS_PER_M);
    for (let i = 0; i < VOXELS_PER_M; i++) {
      for (let j = 0; j < VOXELS_PER_M; j++) if (BLOCK_SOLID[this.grid.get(x * VOXELS_PER_M + i, y, z * VOXELS_PER_M + j)]) return true;
    }
    return false;
  }

  private isWater(x: number, z: number): boolean {
    for (let y = this.floorY; y >= this.floorY - 4 * VOXELS_PER_M; y--) {
      const block = this.grid.get(x * VOXELS_PER_M, y, z * VOXELS_PER_M);
      if (BLOCK_LIQUID[block]) return true;
      if (BLOCK_SOLID[block]) return false;
    }
    return false;
  }

  private draw(view: MinimapView, size: number): void {
    const { ctx } = this;
    const half = size / 2;
    const pxPerM = half / (view.royale ? MINIMAP_RANGE_ROYALE_M : MINIMAP_RANGE_M);
    const unit = size / 150;
    const at = (x: number, z: number): { x: number; y: number } => toMinimap(x - view.x, z - view.z, view.yaw, pxPerM);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = MINIMAP_STYLE.background;
    ctx.fillRect(0, 0, size, size);
    ctx.translate(half, half);

    ctx.save();
    ctx.rotate(view.yaw);
    ctx.scale(pxPerM, pxPerM);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.plan, -view.x, -view.z);
    ctx.restore();

    const ring = (circle: ZoneCircle, color: string, dashed: boolean): void => {
      const p = at(circle.x, circle.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, circle.r * pxPerM, 0, Math.PI * 2);
      ctx.setLineDash(dashed ? [4 * unit, 4 * unit] : []);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 * unit;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (view.nextCircle) ring(view.nextCircle, MINIMAP_STYLE.nextZone, true);
    if (view.circle) ring(view.circle, MINIMAP_STYLE.zone, false);

    // Lo que queda fuera del cuadro se marca en el borde, hacia donde está.
    const edge = half - 8 * unit;
    const mark = (x: number, z: number): { x: number; y: number } => {
      const p = at(x, z);
      const k = Math.max(1, Math.abs(p.x) / edge, Math.abs(p.y) / edge);
      return { x: p.x / k, y: p.y / k };
    };
    if (view.hill) {
      const diamond = (p: { x: number; y: number }, color: string, fill: boolean): void => {
        const r = 6 * unit;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r, p.y);
        ctx.closePath();
        ctx.lineWidth = 1.5 * unit;
        ctx.strokeStyle = ctx.fillStyle = color;
        if (fill) ctx.fill();
        else ctx.stroke();
      };
      if (view.hill.next) diamond(mark(view.hill.next.x, view.hill.next.z), MINIMAP_STYLE.nextZone, false);
      diamond(mark(view.hill.x, view.hill.z), view.hill.color, true);
    }
    for (const ally of view.allies) {
      const p = mark(ally.x, ally.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2 * unit, 0, Math.PI * 2);
      ctx.fillStyle = ally.color;
      ctx.fill();
    }

    // Tú: una flecha en el centro, siempre hacia arriba.
    ctx.beginPath();
    ctx.moveTo(0, -7 * unit);
    ctx.lineTo(5 * unit, 6 * unit);
    ctx.lineTo(0, 3 * unit);
    ctx.lineTo(-5 * unit, 6 * unit);
    ctx.closePath();
    ctx.fillStyle = view.color;
    ctx.fill();
    ctx.lineWidth = unit;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = MINIMAP_STYLE.border;
    ctx.lineWidth = 2 * unit;
    ctx.strokeRect(0, 0, size, size);
  }
}
