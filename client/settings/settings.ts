import {
  FOV_DEFAULT_DEG,
  FOV_MAX_DEG,
  FOV_MIN_DEG,
  TOUCH_OPACITY_MAX,
  TOUCH_OPACITY_MIN,
  TOUCH_OPACITY_REST,
} from '@cybershoot/shared/constants';
import { EMOTE_FAVORITES, EMOTE_IDS, EMOTE_WHEEL_SIZE, type EmoteId } from '@cybershoot/shared/emotes';
import { CROSSHAIR_COLORS } from '../render/style';
import { cleanBindings, DEFAULT_KEYS, type KeyBindings } from './keys';

// Ajustes del jugador (docs/hud-movil-ajustes.md → Menú de Ajustes). Todo se guarda en el
// navegador. Lo que se lee de ahí se revisa campo por campo: un valor roto o de una versión
// vieja vuelve al de fábrica sin perder el resto.

export type DeviceChoice = 'auto' | 'pc' | 'mobile';
/** 'auto' = según el dispositivo: Baja en móvil, Alta en PC. */
export type QualityChoice = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  device: DeviceChoice;
  keys: KeyBindings;
  /** Sensibilidades: 1 = la normal. */
  mouseSensitivity: number;
  touchSensitivity: number;
  zoomSensitivity: number;
  invertY: boolean;
  aimAssist: boolean;
  autoFire: boolean;
  /** Táctil: segundo botón de disparo a la izquierda, y botón de mira con todas las armas. */
  leftFire: boolean;
  aimButton: boolean;
  vibration: boolean;
  buttonScale: number;
  buttonOpacity: number;
  quality: QualityChoice;
  fovDeg: number;
  showFps: boolean;
  /** Volúmenes, de 0 a 1. */
  volumeMaster: number;
  volumeEffects: number;
  volumeMusic: number;
  volumeAmbience: number;
  volumeUi: number;
  emoteWheel: EmoteId[];
  emoteFavorites: EmoteId[];
  crosshair: string;
  hudScale: number;
  colorblind: boolean;
}

type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type BooleanKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** Rango y paso de cada ajuste numérico (los usan la validación y los deslizadores del menú). */
export const SETTING_RANGES: Readonly<Record<NumberKey, { min: number; max: number; step: number }>> = {
  mouseSensitivity: { min: 0.1, max: 3, step: 0.05 },
  touchSensitivity: { min: 0.1, max: 3, step: 0.05 },
  zoomSensitivity: { min: 0.2, max: 2, step: 0.05 },
  buttonScale: { min: 1, max: 1.5, step: 0.05 },
  buttonOpacity: { min: TOUCH_OPACITY_MIN, max: TOUCH_OPACITY_MAX, step: 0.05 },
  fovDeg: { min: FOV_MIN_DEG, max: FOV_MAX_DEG, step: 1 },
  volumeMaster: { min: 0, max: 1, step: 0.05 },
  volumeEffects: { min: 0, max: 1, step: 0.05 },
  volumeMusic: { min: 0, max: 1, step: 0.05 },
  volumeAmbience: { min: 0, max: 1, step: 0.05 },
  volumeUi: { min: 0, max: 1, step: 0.05 },
  hudScale: { min: 0.8, max: 1.5, step: 0.05 },
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  device: 'auto',
  keys: DEFAULT_KEYS,
  mouseSensitivity: 1,
  touchSensitivity: 1,
  zoomSensitivity: 1,
  invertY: false,
  aimAssist: true,
  autoFire: false,
  leftFire: false,
  aimButton: false,
  vibration: true,
  buttonScale: 1,
  buttonOpacity: TOUCH_OPACITY_REST,
  quality: 'auto',
  fovDeg: FOV_DEFAULT_DEG,
  showFps: false,
  volumeMaster: 1,
  volumeEffects: 1,
  volumeMusic: 0.7,
  volumeAmbience: 0.7,
  volumeUi: 1,
  emoteWheel: [...EMOTE_IDS],
  emoteFavorites: EMOTE_IDS.slice(0, EMOTE_FAVORITES),
  crosshair: CROSSHAIR_COLORS[0].color,
  hudScale: 1,
  colorblind: false,
};

const BOOLEAN_KEYS = (Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).filter((k): k is BooleanKey => typeof DEFAULT_SETTINGS[k] === 'boolean');
const NUMBER_KEYS = Object.keys(SETTING_RANGES) as NumberKey[];

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

/** `size` gestos distintos: los guardados que sirvan y, si faltan, los de fábrica que no estén. */
function cleanEmotes(value: unknown, size: number, fallback: readonly EmoteId[]): EmoteId[] {
  const picked: EmoteId[] = [];
  for (const id of [...(Array.isArray(value) ? value : []), ...fallback, ...EMOTE_IDS]) {
    if (picked.length < size && EMOTE_IDS.includes(id as EmoteId) && !picked.includes(id as EmoteId)) picked.push(id as EmoteId);
  }
  return picked;
}

/** Ajustes válidos a partir de cualquier cosa (lo guardado en el navegador o un cambio del menú). */
export function cleanSettings(raw: unknown): Settings {
  const from = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const key of BOOLEAN_KEYS) if (typeof from[key] === 'boolean') out[key] = from[key];
  for (const key of NUMBER_KEYS) {
    const value = from[key];
    const { min, max } = SETTING_RANGES[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, value));
  }
  out.device = oneOf(from.device, ['auto', 'pc', 'mobile'], DEFAULT_SETTINGS.device);
  out.quality = oneOf(from.quality, ['auto', 'low', 'medium', 'high'], DEFAULT_SETTINGS.quality);
  out.crosshair = oneOf(from.crosshair, CROSSHAIR_COLORS.map((c) => c.color), DEFAULT_SETTINGS.crosshair);
  out.keys = cleanBindings(from.keys);
  out.emoteWheel = cleanEmotes(from.emoteWheel, EMOTE_WHEEL_SIZE, DEFAULT_SETTINGS.emoteWheel);
  out.emoteFavorites = cleanEmotes(from.emoteFavorites, EMOTE_FAVORITES, DEFAULT_SETTINGS.emoteFavorites);
  return out;
}

const STORAGE_KEY = 'cybershoot.settings';

export class SettingsStore {
  private value: Settings;
  private readonly listeners: ((settings: Readonly<Settings>) => void)[] = [];

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      // Guardado ilegible o sin permiso para leerlo: los de fábrica.
    }
    this.value = cleanSettings(raw);
  }

  get current(): Readonly<Settings> {
    return this.value;
  }

  set(change: Partial<Settings>): void {
    this.value = cleanSettings({ ...this.value, ...change });
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.value));
    } catch {
      // Navegación privada o sin espacio: valen hasta cerrar la página.
    }
    for (const listener of this.listeners) listener(this.value);
  }

  /** Avisa de cada cambio; también llama ya mismo con los ajustes actuales. */
  subscribe(listener: (settings: Readonly<Settings>) => void): void {
    this.listeners.push(listener);
    listener(this.value);
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Los ajustes de esta página. */
export const settings = new SettingsStore(browserStorage());
