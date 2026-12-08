/**
 * '#RRGGBB' → [r, g, b] en 0–1, sin conversión de espacio de color: los shaders del mundo
 * trabajan directo con los valores de la paleta, así un color se ve tal como está en style.ts.
 */
export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
