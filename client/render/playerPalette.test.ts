import { describe, expect, it } from 'vitest';
import { PLAYER_COLOR_MAX_LIGHTNESS, PLAYER_COLOR_MIN_DISTANCE, PLAYER_COLOR_MIN_LIGHTNESS } from '@cybershoot/shared/constants';
import { colorDistance, normalizePlayerColor, parseHexColor, rgbToHsl } from '@cybershoot/shared/identity';
import { PLAYER_DEFAULT_NEON, PLAYER_PALETTE } from './style';

describe('paleta de colores del jugador', () => {
  it('tiene 16 colores distintos en formato #RRGGBB', () => {
    expect(PLAYER_PALETTE).toHaveLength(16);
    expect(new Set(PLAYER_PALETTE).size).toBe(16);
    for (const c of PLAYER_PALETTE) expect(c).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('el servidor no cambia ningún color de la paleta (luminosidad dentro del rango)', () => {
    for (const c of PLAYER_PALETTE) {
      const [, , l] = rgbToHsl(...parseHexColor(c));
      expect(l).toBeGreaterThanOrEqual(PLAYER_COLOR_MIN_LIGHTNESS);
      expect(l).toBeLessThanOrEqual(PLAYER_COLOR_MAX_LIGHTNESS);
      expect(normalizePlayerColor(c)).toBe(c);
    }
  });

  it('dos colores de la paleta nunca son "casi iguales" (el servidor no los separa)', () => {
    for (let i = 0; i < PLAYER_PALETTE.length; i++) {
      for (let j = i + 1; j < PLAYER_PALETTE.length; j++) {
        expect(colorDistance(PLAYER_PALETTE[i]!, PLAYER_PALETTE[j]!)).toBeGreaterThanOrEqual(PLAYER_COLOR_MIN_DISTANCE);
      }
    }
  });

  it('el color por defecto es el primero de la paleta', () => {
    expect(PLAYER_PALETTE[0]).toBe(PLAYER_DEFAULT_NEON);
  });
});
