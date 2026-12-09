import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';
import { Random } from './random';
import { cleanRoomCodeInput, isRoomCode, randomRoomCode, roomCodeFromHash } from './roomCode';

describe('códigos de sala', () => {
  it('el alfabeto no tiene letras que se confunden', () => {
    for (const ch of 'O0I1') expect(ROOM_CODE_ALPHABET).not.toContain(ch);
  });

  it('genera códigos válidos de 6 caracteres', () => {
    const rng = new Random(42);
    for (let i = 0; i < 200; i++) {
      const code = randomRoomCode(() => rng.next());
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(isRoomCode(code)).toBe(true);
    }
  });

  it('valida el largo y los caracteres', () => {
    expect(isRoomCode('K7XQ2M')).toBe(true);
    expect(isRoomCode('K7XQ2')).toBe(false);
    expect(isRoomCode('K7XQ2MM')).toBe(false);
    expect(isRoomCode('K7XQ0M')).toBe(false);
    expect(isRoomCode('k7xq2m')).toBe(false);
  });

  it('limpia lo que escribe una persona', () => {
    expect(cleanRoomCodeInput(' k7x-q2m ')).toBe('K7XQ2M');
    expect(cleanRoomCodeInput('K7XQ2MABC')).toBe('K7XQ2M');
  });

  it('lee el código del #hash', () => {
    expect(roomCodeFromHash('#K7XQ2M')).toBe('K7XQ2M');
    expect(roomCodeFromHash('#/k7xq2m')).toBe('K7XQ2M');
    expect(roomCodeFromHash('')).toBeNull();
    expect(roomCodeFromHash('#hola')).toBeNull();
  });
});
