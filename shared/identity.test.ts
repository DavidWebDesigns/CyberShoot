import { describe, expect, it } from 'vitest';
import { NAME_MAX_LENGTH, PLAYER_COLOR_MAX_LIGHTNESS, PLAYER_COLOR_MIN_DISTANCE, PLAYER_COLOR_MIN_LIGHTNESS } from './constants';
import { colorDistance, normalizePlayerColor, parseHexColor, rgbToHsl, sanitizeName, separatePlayerColor } from './identity';

const lightness = (hex: string): number => rgbToHsl(...parseHexColor(hex))[2];
const hue = (hex: string): number => rgbToHsl(...parseHexColor(hex))[0];

describe('sanitizeName', () => {
  it('recorta, junta espacios y limita a NAME_MAX_LENGTH', () => {
    expect(sanitizeName('  Neo   Rider  ')).toBe('Neo Rider');
    expect(sanitizeName('x'.repeat(40))).toHaveLength(NAME_MAX_LENGTH);
  });

  it('quita HTML y caracteres de control', () => {
    expect(sanitizeName('<b>Ana</b>')).toBe('bAna/b');
    expect(sanitizeName('Ana\u0000​\n')).toBe('Ana');
  });

  it('cuenta emojis como un carácter y no los corta a la mitad', () => {
    const name = sanitizeName('🔥'.repeat(20));
    expect(Array.from(name)).toHaveLength(NAME_MAX_LENGTH);
    expect(name).toBe('🔥'.repeat(NAME_MAX_LENGTH));
  });

  it('un nombre vacío o solo de espacios queda vacío (inválido)', () => {
    expect(sanitizeName('   ')).toBe('');
    expect(sanitizeName('<>')).toBe('');
  });
});

describe('normalizePlayerColor', () => {
  it('deja igual un color dentro del rango', () => {
    expect(normalizePlayerColor('#00E5FF')).toBe('#00E5FF');
  });

  it('aclara un neón casi negro y oscurece uno casi blanco sin cambiar el tono', () => {
    const dark = normalizePlayerColor('#100020')!;
    const light = normalizePlayerColor('#F0E8FF')!;
    expect(lightness(dark)).toBeCloseTo(PLAYER_COLOR_MIN_LIGHTNESS, 2);
    expect(lightness(light)).toBeCloseTo(PLAYER_COLOR_MAX_LIGHTNESS, 2);
    expect(hue(dark)).toBeCloseTo(hue('#100020'), 0);
  });

  it('rechaza lo que no es #RRGGBB', () => {
    for (const bad of ['red', '#FFF', '#GGGGGG', '00E5FF', '#00E5FF00']) expect(normalizePlayerColor(bad), bad).toBeNull();
  });
});

describe('separatePlayerColor', () => {
  it('no toca un color distinto de los demás', () => {
    expect(separatePlayerColor('#FF2BD6', ['#00E5FF'])).toEqual({ color: '#FF2BD6', adjusted: false });
  });

  it('gira el tono de un color casi igual hasta distinguirlo de todos', () => {
    const taken = ['#00E5FF', '#2BFF88'];
    const { color, adjusted } = separatePlayerColor('#05E0FA', taken);
    expect(adjusted).toBe(true);
    for (const other of taken) expect(colorDistance(color, other)).toBeGreaterThanOrEqual(PLAYER_COLOR_MIN_DISTANCE);
    expect(lightness(color)).toBeCloseTo(lightness('#05E0FA'), 1);
  });
});
