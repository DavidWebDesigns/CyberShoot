import { TOUCH_BUTTON_PX, TOUCH_FIRE_PX, TOUCH_FREE_CENTER, TOUCH_ICON_PX } from '@cybershoot/shared/constants';

// Cuánto caben los botones táctiles (docs/hud-movil-ajustes.md → Distribución de pantalla). El
// grupo de la derecha sale de la esquina del disparo en tres filas de hasta tres botones; arriba
// va la fila de iconos de los menús. Con las barras del navegador puestas, un celular acostado
// deja unos 280 px de alto: ahí tiene que caber todo sin encoger los botones.

/** Separación entre botones (px, con los botones en tamaño 1). */
export const TOUCH_GAP_PX = 8;
/** Aire entre los botones y el borde de la pantalla (px), y cuánto queda en pantallas de poco alto. */
export const TOUCH_EDGE_PX = 14;
export const TOUCH_EDGE_LOW_PX = 10;
/** Alto (px) desde el que se usa el margen normal. */
const LOW_HEIGHT_PX = 320;
/** Lo mínimo que se encogen los botones en una pantalla diminuta. */
const MIN_SCALE = 0.75;

export interface TouchLayout {
  /** Tamaño de los botones: el de Ajustes, o menos si no cabe. */
  scale: number;
  /** Margen hasta el borde (px). */
  edge: number;
}

/** Tres botones seguidos: lo que se mete hacia el centro la fila más ancha a su altura (px, tamaño 1). */
export const TOUCH_ROW_WIDTH = 3 * TOUCH_BUTTON_PX + 2 * TOUCH_GAP_PX;
/** Disparo, dos filas de botones y los iconos de arriba, con sus separaciones (px, tamaño 1). */
export const TOUCH_COLUMN_HEIGHT = TOUCH_FIRE_PX + 2 * (TOUCH_BUTTON_PX + TOUCH_GAP_PX) + TOUCH_GAP_PX + TOUCH_ICON_PX;

/**
 * Tamaño de los botones en una pantalla de `width` × `height` px (sin los bordes seguros).
 * El centro libre es un círculo con TOUCH_FREE_CENTER del alto.
 */
export function touchLayout(width: number, height: number, wanted: number): TouchLayout {
  const edge = height < LOW_HEIGHT_PX ? TOUCH_EDGE_LOW_PX : TOUCH_EDGE_PX;
  const side = width / 2 - (height * TOUCH_FREE_CENTER) / 2 - edge;
  const scale = Math.min(wanted, (height - 2 * edge) / TOUCH_COLUMN_HEIGHT, side / TOUCH_ROW_WIDTH);
  return { scale: Math.max(MIN_SCALE, scale), edge };
}
