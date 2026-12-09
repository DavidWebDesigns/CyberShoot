import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';

// Códigos de sala: 6 caracteres fáciles de dictar (sin O/0 ni I/1), p. ej. K7XQ2M. El link de
// una sala es la página con el código en el #hash: https://tujuego.com/#K7XQ2M.

export function isRoomCode(value: string): boolean {
  if (value.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of value) if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/**
 * Lo que escribe o pega una persona → código: pasa a mayúsculas y descarta lo que no puede ir
 * en un código (espacios, guiones, O, 0, I, 1...). Devuelve hasta ROOM_CODE_LENGTH caracteres.
 */
export function cleanRoomCodeInput(value: string): string {
  let out = '';
  for (const ch of value.toUpperCase()) {
    if (ROOM_CODE_ALPHABET.includes(ch)) out += ch;
    if (out.length === ROOM_CODE_LENGTH) break;
  }
  return out;
}

/** Código del #hash de la URL ('#K7XQ2M' o '#/K7XQ2M'), o null si no hay uno válido. */
export function roomCodeFromHash(hash: string): string | null {
  const code = hash.replace(/^#\/?/, '').trim().toUpperCase();
  return isRoomCode(code) ? code : null;
}

/** Código nuevo al azar. `random` devuelve números en [0, 1) (Math.random o uno con semilla). */
export function randomRoomCode(random: () => number): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[Math.floor(random() * ROOM_CODE_ALPHABET.length)]!;
  return code;
}
