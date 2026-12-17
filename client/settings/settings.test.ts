import { describe, expect, it } from 'vitest';
import { EMOTE_IDS } from '@cybershoot/shared/emotes';
import { bindKey, cleanBindings, codeLabel, DEFAULT_KEYS, keyTable, normalizeCode } from './keys';
import { cleanSettings, DEFAULT_SETTINGS, SettingsStore } from './settings';
import { swapEmote } from './settingsMenu';

function fakeStorage(initial: string | null = null): { data: string | null; getItem(): string | null; setItem(key: string, value: string): void } {
  return {
    data: initial,
    getItem() {
      return this.data;
    },
    setItem(_key, value) {
      this.data = value;
    },
  };
}

describe('ajustes guardados', () => {
  it('sin nada guardado, o con algo roto, valen los de fábrica', () => {
    expect(new SettingsStore(fakeStorage()).current).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(fakeStorage('{no es json')).current).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(null).current).toEqual(DEFAULT_SETTINGS);
  });

  it('un valor malo no se lleva los demás, y los números quedan en su rango', () => {
    const s = cleanSettings({ device: 'tostadora', quality: 'low', fovDeg: 400, hudScale: 'grande', invertY: true, buttonOpacity: 0 });
    expect(s.device).toBe('auto');
    expect(s.quality).toBe('low');
    expect(s.fovDeg).toBe(110);
    expect(s.hudScale).toBe(1);
    expect(s.invertY).toBe(true);
    expect(s.buttonOpacity).toBe(0.2);
  });

  it('guarda los cambios y avisa', () => {
    const storage = fakeStorage();
    const store = new SettingsStore(storage);
    const seen: number[] = [];
    store.subscribe((s) => seen.push(s.fovDeg));
    store.set({ fovDeg: 90 });
    expect(seen).toEqual([75, 90]);
    expect(new SettingsStore(storage).current.fovDeg).toBe(90);
  });

  it('la rueda tiene 8 gestos distintos y los favoritos 4', () => {
    const s = cleanSettings({ emoteWheel: ['glitch', 'glitch', 'nada'], emoteFavorites: ['clap'] });
    expect(s.emoteWheel[0]).toBe('glitch');
    expect(new Set(s.emoteWheel).size).toBe(EMOTE_IDS.length);
    expect(s.emoteFavorites[0]).toBe('clap');
    expect(new Set(s.emoteFavorites).size).toBe(4);
  });

  it('elegir un gesto que ya está en la rueda los cambia de lugar, sin repetirlo', () => {
    const wheel = [...EMOTE_IDS];
    const next = swapEmote(wheel, 0, wheel[3]!);
    expect([next[0], next[3]]).toEqual([wheel[3], wheel[0]]);
    expect(new Set(next).size).toBe(wheel.length);
    expect(swapEmote(['wave', 'clap'], 1, 'glitch')).toEqual(['wave', 'glitch']);
  });
});

describe('teclas', () => {
  it('de fábrica ninguna tecla está en dos acciones', () => {
    const codes = Object.values(DEFAULT_KEYS).flat();
    expect(new Set(codes).size).toBe(codes.length);
    expect(cleanBindings(undefined)).toEqual(DEFAULT_KEYS);
  });

  it('cambiar una tecla la quita de la acción que la tenía', () => {
    const keys = bindKey(DEFAULT_KEYS, 'reload', 0, 'KeyE');
    expect(keys.reload).toEqual(['KeyE']);
    expect(keys.pickup).toEqual([]);
    expect(keyTable(keys).get('KeyE')).toBe('reload');
    // Una acción que el jugador dejó sin tecla sigue sin tecla al volver a cargar.
    expect(cleanBindings(JSON.parse(JSON.stringify(keys)))).toEqual(keys);
  });

  it('la segunda tecla se suma, y repetir una de la misma acción no la duplica', () => {
    expect(bindKey(DEFAULT_KEYS, 'reload', 1, 'KeyT').reload).toEqual(['KeyR', 'KeyT']);
    expect(bindKey(DEFAULT_KEYS, 'crouch', 0, 'KeyC').crouch).toEqual(['KeyC']);
  });

  it('Esc y las F no se pueden usar; Ctrl derecho es Ctrl', () => {
    expect(bindKey(DEFAULT_KEYS, 'reload', 0, 'Escape')).toEqual(DEFAULT_KEYS);
    expect(bindKey(DEFAULT_KEYS, 'reload', 0, 'F5')).toEqual(DEFAULT_KEYS);
    expect(normalizeCode('ControlRight')).toBe('ControlLeft');
  });

  it('una tecla de prueba se puede usar para otra acción', () => {
    expect(keyTable(DEFAULT_KEYS).get('KeyF')).toBe('toggleFly');
    expect(keyTable(bindKey(DEFAULT_KEYS, 'grenadeThrow', 0, 'KeyF')).get('KeyF')).toBe('grenadeThrow');
  });

  it('los nombres se leen bien', () => {
    expect(['KeyW', 'Digit1', 'Space', 'ControlLeft', 'Numpad4'].map(codeLabel)).toEqual(['W', '1', 'ESPACIO', 'CTRL', 'NUM 4']);
  });
});
