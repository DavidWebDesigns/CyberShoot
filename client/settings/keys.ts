import type { ButtonAction } from '../input/actions';

// Teclas del juego (docs/hud-movil-ajustes.md → Ajustes → Controles). Cada acción tiene hasta dos
// teclas y una tecla sirve para una sola acción. Se guardan como `event.code` (la posición física):
// WASD queda igual en teclados en español, inglés o francés.
//
// Agacharse va en Ctrl y también en C: fuera de pantalla completa el navegador se reserva
// Ctrl+W (cerrar pestaña) y Ctrl+D, así que C es la alternativa segura mientras se camina.

/** Acciones que se pueden cambiar en Ajustes, en el orden del menú. */
export const REMAPPABLE = [
  ['moveForward', 'Avanzar'],
  ['moveBack', 'Retroceder'],
  ['moveLeft', 'Izquierda'],
  ['moveRight', 'Derecha'],
  ['jump', 'Saltar / nadar hacia arriba'],
  ['crouch', 'Agacharse / sumergirse'],
  ['walk', 'Caminar en silencio'],
  ['reload', 'Recargar'],
  ['weaponPrimary', 'Arma principal'],
  ['weaponSecondary', 'Pistola'],
  ['pickup', 'Recoger / cambiar arma'],
  ['grenadeThrow', 'Lanzar granada (mantener)'],
  ['grenadeNext', 'Cambiar de granada'],
  ['medkit', 'Usar botiquín'],
  ['nightVision', 'Visión nocturna'],
  ['scoreboard', 'Marcador (mantener)'],
] as const satisfies readonly (readonly [ButtonAction, string])[];

export type RemappableAction = (typeof REMAPPABLE)[number][0];
export type KeyBindings = Readonly<Record<RemappableAction, readonly string[]>>;

export const KEYS_PER_ACTION = 2;

export const DEFAULT_KEYS: KeyBindings = {
  moveForward: ['KeyW', 'ArrowUp'],
  moveBack: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  crouch: ['ControlLeft', 'KeyC'],
  walk: ['ShiftLeft'],
  reload: ['KeyR'],
  weaponPrimary: ['Digit1'],
  weaponSecondary: ['Digit2'],
  pickup: ['KeyE'],
  grenadeThrow: ['KeyQ'],
  grenadeNext: ['KeyG'],
  medkit: ['KeyH'],
  nightVision: ['KeyV'],
  scoreboard: ['Tab'],
};

/** Herramientas de prueba: fijas, salvo que el jugador ponga esa tecla en otra acción. */
const TOOL_KEYS: Readonly<Record<string, ButtonAction>> = { KeyP: 'nextPlace', KeyF: 'toggleFly' };

/** Teclas que se quedan el navegador, el sistema o la pausa. */
const RESERVED = /^(Escape|F\d+|Meta.*|OS.*|ContextMenu|PrintScreen|Power.*|Unidentified|)$/;

/** Las dos teclas Ctrl (o Mayús, o Alt) cuentan como la misma. */
export function normalizeCode(code: string): string {
  return code.replace(/^(Control|Shift|Alt)Right$/, '$1Left');
}

export function canBind(code: string): boolean {
  return /^\w+$/.test(code) && !RESERVED.test(code);
}

/** Teclas válidas a partir de lo guardado: sin reservadas ni repetidas; lo que falte, de fábrica. */
export function cleanBindings(raw: unknown): KeyBindings {
  const from = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const used = new Set<string>();
  const out = {} as Record<RemappableAction, string[]>;
  for (const [action] of REMAPPABLE) {
    const saved = from[action];
    out[action] = [];
    for (const code of Array.isArray(saved) ? saved : DEFAULT_KEYS[action]) {
      if (typeof code !== 'string' || !canBind(code) || used.has(code) || out[action].length >= KEYS_PER_ACTION) continue;
      used.add(code);
      out[action].push(code);
    }
  }
  return out;
}

/** Pone `code` en el lugar `slot` de una acción y la quita de la acción que la tenía. */
export function bindKey(bindings: KeyBindings, action: RemappableAction, slot: number, code: string): KeyBindings {
  const key = normalizeCode(code);
  if (!canBind(key)) return bindings;
  const out = {} as Record<RemappableAction, string[]>;
  for (const [other] of REMAPPABLE) out[other] = bindings[other].filter((c) => c !== key);
  const keys = bindings[action].filter((c, i) => c !== key || i === slot);
  if (slot < keys.length) keys[slot] = key;
  else keys.push(key);
  out[action] = keys.slice(0, KEYS_PER_ACTION);
  return out;
}

/** Tabla de tecla → acción para la entrada de teclado. */
export function keyTable(bindings: KeyBindings): Map<string, ButtonAction> {
  const table = new Map<string, ButtonAction>(Object.entries(TOOL_KEYS));
  for (const [action] of REMAPPABLE) for (const code of bindings[action]) table.set(code, action);
  return table;
}

const LABELS: Readonly<Record<string, string>> = {
  Space: 'ESPACIO',
  ControlLeft: 'CTRL',
  ShiftLeft: 'MAYÚS',
  AltLeft: 'ALT',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Tab: 'TAB',
  Enter: 'ENTER',
  Backspace: 'RETROCESO',
  CapsLock: 'BLOQ MAYÚS',
};

/** Nombre de una tecla para mostrar: "KeyW" → "W", "Digit1" → "1". */
export function codeLabel(code: string): string {
  return LABELS[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'NUM ').toUpperCase();
}
