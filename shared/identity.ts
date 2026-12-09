import {
  NAME_MAX_LENGTH,
  PLAYER_COLOR_HUE_STEP_DEG,
  PLAYER_COLOR_MAX_LIGHTNESS,
  PLAYER_COLOR_MIN_DISTANCE,
  PLAYER_COLOR_MIN_LIGHTNESS,
} from './constants';

// Nombre y color de un jugador (docs/personajes.md → Elegir color, docs/red-y-salas.md →
// Seguridad). El cliente los usa para avisar antes de enviar; el servidor los vuelve a aplicar
// siempre, porque lo que llega por la red no es de confianza.

/**
 * Limpia un nombre: sin caracteres de control ni `<` `>`, espacios juntados y recortado a
 * NAME_MAX_LENGTH caracteres. Devuelve '' si no queda nada (nombre inválido). El nombre igual
 * se muestra siempre como texto, nunca como HTML.
 */
export function sanitizeName(raw: string): string {
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return Array.from(cleaned).slice(0, NAME_MAX_LENGTH).join('').trim();
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

/** '#RRGGBB' → [r, g, b] de 0 a 1. */
export function parseHexColor(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export function toHexColor(r: number, g: number, b: number): string {
  const byte = (v: number): string =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`.toUpperCase();
}

/** RGB (0–1) → HSL: tono en grados (0–360), saturación y luminosidad de 0 a 1. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}

/**
 * Lleva un color al rango de luminosidad permitido (el neón casi negro no se vería y el casi
 * blanco se perdería en el mapa), sin cambiar su tono. Devuelve null si no es '#RRGGBB'.
 */
export function normalizePlayerColor(hex: string): string | null {
  if (!isHexColor(hex)) return null;
  const [h, s, l] = rgbToHsl(...parseHexColor(hex));
  const clamped = Math.min(PLAYER_COLOR_MAX_LIGHTNESS, Math.max(PLAYER_COLOR_MIN_LIGHTNESS, l));
  return toHexColor(...hslToRgb(h, s, clamped));
}

/** Distancia entre dos colores en RGB de 0 a 1 (0 = iguales, √3 = negro contra blanco). */
export function colorDistance(a: string, b: string): number {
  const [ar, ag, ab] = parseHexColor(a);
  const [br, bg, bb] = parseHexColor(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

/**
 * Si el color es casi igual al de otro jugador de la sala, le gira un poco el tono (alternando
 * a un lado y al otro, cada vez más) hasta que se distinga de todos. `adjusted` dice si cambió,
 * para avisarle al jugador. Si no hay forma de separarlo (sala llena de colores), lo deja igual.
 */
export function separatePlayerColor(hex: string, taken: readonly string[]): { color: string; adjusted: boolean } {
  const farEnough = (candidate: string): boolean => taken.every((other) => colorDistance(candidate, other) >= PLAYER_COLOR_MIN_DISTANCE);
  if (farEnough(hex)) return { color: hex, adjusted: false };
  const [h, s, l] = rgbToHsl(...parseHexColor(hex));
  for (let step = 1; step * PLAYER_COLOR_HUE_STEP_DEG <= 180; step++) {
    for (const sign of [1, -1]) {
      const candidate = toHexColor(...hslToRgb(h + sign * step * PLAYER_COLOR_HUE_STEP_DEG, s, l));
      if (farEnough(candidate)) return { color: candidate, adjusted: true };
    }
  }
  return { color: hex, adjusted: false };
}
