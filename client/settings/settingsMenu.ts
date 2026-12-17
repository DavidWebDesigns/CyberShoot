import { EMOTE_IDS, EMOTES, type EmoteId } from '@cybershoot/shared/emotes';
import { CROSSHAIR_COLORS } from '../render/style';
import { bindKey, canBind, codeLabel, KEYS_PER_ACTION, normalizeCode, REMAPPABLE, type RemappableAction } from './keys';
import { DEFAULT_SETTINGS, SETTING_RANGES, type Settings, type SettingsStore } from './settings';

// Menú de Ajustes (docs/hud-movil-ajustes.md → Menú de Ajustes): se abre desde el menú principal,
// la pausa (Esc en PC) y el engranaje en móvil. Cada cambio se aplica y se guarda al momento.

type NumberKey = keyof typeof SETTING_RANGES;
type BooleanKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
type ChoiceKey = 'device' | 'quality' | 'crosshair';

const percent = (v: number): string => `${Math.round(v * 100)} %`;
const times = (v: number): string => `${v.toFixed(2)}×`;

type Row =
  | { kind: 'range'; key: NumberKey; label: string; format: (v: number) => string }
  | { kind: 'toggle'; key: BooleanKey; label: string; note?: string }
  | { kind: 'choice'; key: ChoiceKey; label: string; options: readonly (readonly [value: string, label: string])[]; swatches?: boolean }
  | { kind: 'title'; label: string }
  | { kind: 'note'; text: string }
  | { kind: 'keys' }
  | { kind: 'emotes'; key: 'emoteWheel' | 'emoteFavorites'; label: (slot: number) => string };

const TABS: readonly (readonly [name: string, rows: readonly Row[]])[] = [
  [
    'Dispositivo',
    [
      {
        kind: 'choice',
        key: 'device',
        label: 'Controles e interfaz',
        options: [
          ['auto', 'Automático'],
          ['pc', 'PC (teclado y mouse)'],
          ['mobile', 'Móvil (táctil)'],
        ],
      },
      { kind: 'note', text: 'Automático lo decide por la pantalla táctil y su tamaño. Cámbialo si lo detectó mal.' },
    ],
  ],
  [
    'Controles',
    [
      { kind: 'range', key: 'mouseSensitivity', label: 'Sensibilidad del mouse', format: times },
      { kind: 'range', key: 'touchSensitivity', label: 'Sensibilidad táctil', format: times },
      { kind: 'range', key: 'zoomSensitivity', label: 'Sensibilidad con zoom', format: times },
      { kind: 'toggle', key: 'invertY', label: 'Invertir eje vertical' },
      { kind: 'title', label: 'Táctil' },
      { kind: 'toggle', key: 'aimAssist', label: 'Asistencia de puntería', note: 'La mira frena un poco al pasar sobre un enemigo.' },
      { kind: 'toggle', key: 'autoFire', label: 'Disparo automático', note: 'Dispara solo cuando la mira está sobre un enemigo.' },
      { kind: 'toggle', key: 'leftFire', label: 'Botón de disparo a la izquierda' },
      { kind: 'toggle', key: 'aimButton', label: 'Botón de mira con todas las armas', note: 'Apagado, solo aparece con el francotirador.' },
      { kind: 'range', key: 'buttonScale', label: 'Tamaño de los botones', format: percent },
      { kind: 'range', key: 'buttonOpacity', label: 'Opacidad de los botones', format: percent },
      { kind: 'toggle', key: 'vibration', label: 'Vibración al tocar' },
      { kind: 'title', label: 'Teclas (PC)' },
      { kind: 'note', text: 'Toca una tecla y aprieta la nueva. Esc cancela.' },
      { kind: 'keys' },
    ],
  ],
  [
    'Gráficos',
    [
      {
        kind: 'choice',
        key: 'quality',
        label: 'Calidad',
        options: [
          ['auto', 'Automática'],
          ['low', 'Baja'],
          ['medium', 'Media'],
          ['high', 'Alta'],
        ],
      },
      { kind: 'note', text: 'Cambia la distancia de visión, las sombras, la resolución interna y la visión nocturna. Automática: Baja en celular, Alta en PC.' },
      { kind: 'range', key: 'fovDeg', label: 'Campo de visión (FOV)', format: (v) => `${Math.round(v)}°` },
      { kind: 'toggle', key: 'showFps', label: 'Mostrar FPS' },
    ],
  ],
  [
    'Audio',
    [
      { kind: 'range', key: 'volumeMaster', label: 'General', format: percent },
      { kind: 'range', key: 'volumeEffects', label: 'Efectos', format: percent },
      { kind: 'range', key: 'volumeMusic', label: 'Música', format: percent },
      { kind: 'range', key: 'volumeAmbience', label: 'Ambiente', format: percent },
      { kind: 'range', key: 'volumeUi', label: 'Interfaz', format: percent },
      { kind: 'note', text: 'El juego todavía no tiene música ni ambiente: sus volúmenes quedan guardados para cuando lleguen.' },
    ],
  ],
  [
    'Gestos',
    [
      { kind: 'note', text: 'Los gestos todavía no se pueden usar en la partida. Lo que elijas aquí queda guardado.' },
      { kind: 'title', label: 'Rueda de gestos' },
      { kind: 'emotes', key: 'emoteWheel', label: (slot) => `Lugar ${slot + 1}` },
      { kind: 'title', label: 'Favoritos (teclas 5 a 8)' },
      { kind: 'emotes', key: 'emoteFavorites', label: (slot) => `Tecla ${slot + 5}` },
    ],
  ],
  [
    'Interfaz',
    [
      { kind: 'choice', key: 'crosshair', label: 'Color de la mira', options: CROSSHAIR_COLORS.map((c) => [c.color, c.name] as const), swatches: true },
      { kind: 'range', key: 'hudScale', label: 'Tamaño del HUD', format: percent },
      { kind: 'toggle', key: 'colorblind', label: 'Modo daltónico', note: 'Los equipos se ven violeta y amarillo en vez de azul y naranja.' },
    ],
  ],
];

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** Un gesto puesto en un lugar cambia de sitio con el que estaba ahí, para que ninguno se repita. */
export function swapEmote(list: readonly EmoteId[], slot: number, id: EmoteId): EmoteId[] {
  const out = [...list];
  const other = out.indexOf(id);
  if (other >= 0) out[other] = out[slot]!;
  out[slot] = id;
  return out;
}

export class SettingsMenu {
  private readonly tabButtons: HTMLButtonElement[] = [];
  private readonly panel: HTMLElement;
  private readonly refreshers: ((s: Readonly<Settings>) => void)[] = [];
  private tab = 0;
  private cancelCapture: (() => void) | null = null;
  private onClose: (() => void) | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly store: SettingsStore,
  ) {
    const box = make('div', 'menu-panel settings-panel');
    const head = make('div', 'settings-head');
    const title = make('h2', 'settings-title', 'AJUSTES');
    title.id = 'settings-title';
    const close = make('button', 'btn small', 'CERRAR');
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    head.append(title, close);

    const tabs = make('div', 'settings-tabs');
    tabs.setAttribute('role', 'tablist');
    TABS.forEach(([name], i) => {
      const button = make('button', 'settings-tab', name);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => this.select(i));
      button.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        this.select((i + step + TABS.length) % TABS.length);
        this.tabButtons[this.tab]!.focus();
      });
      this.tabButtons.push(button);
      tabs.append(button);
    });

    this.panel = make('div', 'settings-rows');
    this.panel.setAttribute('role', 'tabpanel');

    const foot = make('div', 'settings-foot');
    const reset = make('button', 'btn small', 'RESTAURAR ESTA PESTAÑA');
    reset.type = 'button';
    reset.addEventListener('click', () => this.resetTab());
    foot.append(reset, make('span', 'note', 'Se guarda solo en este navegador.'));

    box.append(head, tabs, this.panel, foot);
    root.append(box);
    this.select(0);
    store.subscribe((s) => this.refresh(s));
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Está esperando la tecla nueva de una acción. */
  get capturing(): boolean {
    return this.cancelCapture !== null;
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.root.hidden = false;
    this.tabButtons[this.tab]!.focus();
  }

  close(): void {
    if (!this.visible) return;
    this.cancelCapture?.();
    this.root.hidden = true;
    const done = this.onClose;
    this.onClose = null;
    done?.();
  }

  private select(index: number): void {
    this.cancelCapture?.();
    this.tab = index;
    this.tabButtons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    this.refreshers.length = 0;
    this.panel.replaceChildren(...TABS[index]![1].flatMap((row) => this.build(row)));
    this.panel.setAttribute('aria-label', TABS[index]![0]);
    this.panel.scrollTop = 0;
    this.refresh(this.store.current);
  }

  private refresh(s: Readonly<Settings>): void {
    for (const refresher of this.refreshers) refresher(s);
  }

  private resetTab(): void {
    this.cancelCapture?.();
    const change: Partial<Record<keyof Settings, unknown>> = {};
    for (const row of TABS[this.tab]![1]) {
      if (row.kind === 'keys') change.keys = DEFAULT_SETTINGS.keys;
      else if ('key' in row) change[row.key] = DEFAULT_SETTINGS[row.key];
    }
    this.store.set(change as Partial<Settings>);
  }

  // ── Filas ─────────────────────────────────────────────────────────
  private build(row: Row): HTMLElement[] {
    switch (row.kind) {
      case 'title':
        return [make('h3', 'settings-group', row.label)];
      case 'note':
        return [make('p', 'note settings-note', row.text)];
      case 'range':
        return [this.range(row)];
      case 'toggle':
        return [this.toggle(row)];
      case 'choice':
        return [this.choice(row)];
      case 'keys':
        return REMAPPABLE.map(([action, label]) => this.keyRow(action, label));
      case 'emotes':
        return this.store.current[row.key].map((_, slot) => this.emoteRow(row.key, slot, row.label(slot)));
    }
  }

  private range(row: Extract<Row, { kind: 'range' }>): HTMLElement {
    const { min, max, step } = SETTING_RANGES[row.key];
    const el = make('label', 'settings-row');
    const input = make('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const value = make('output');
    input.addEventListener('input', () => this.store.set({ [row.key]: Number(input.value) }));
    this.refreshers.push((s) => {
      input.value = String(s[row.key]);
      value.textContent = row.format(s[row.key]);
      input.setAttribute('aria-valuetext', value.textContent);
    });
    const control = make('span', 'settings-control');
    control.append(input, value);
    el.append(make('span', '', row.label), control);
    return el;
  }

  private toggle(row: Extract<Row, { kind: 'toggle' }>): HTMLElement {
    const el = make('label', 'settings-row');
    const text = make('span', '', row.label);
    if (row.note) text.append(make('small', 'note', row.note));
    const input = make('input', 'switch');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => this.store.set({ [row.key]: input.checked }));
    this.refreshers.push((s) => (input.checked = s[row.key]));
    el.append(text, input);
    return el;
  }

  private choice(row: Extract<Row, { kind: 'choice' }>): HTMLElement {
    const el = make('div', 'settings-row column');
    el.setAttribute('role', 'radiogroup');
    el.setAttribute('aria-label', row.label);
    const options = make('div', 'settings-options');
    for (const [value, label] of row.options) {
      const option = make('button', 'settings-option', label);
      option.type = 'button';
      option.setAttribute('role', 'radio');
      if (row.swatches) {
        option.style.setProperty('--c', value);
        option.classList.add('swatch-option');
      }
      option.addEventListener('click', () => this.store.set({ [row.key]: value } as Partial<Settings>));
      this.refreshers.push((s) => option.setAttribute('aria-checked', String(s[row.key] === value)));
      options.append(option);
    }
    el.append(make('span', '', row.label), options);
    return el;
  }

  private emoteRow(key: 'emoteWheel' | 'emoteFavorites', slot: number, label: string): HTMLElement {
    const el = make('label', 'settings-row');
    const select = make('select');
    for (const id of EMOTE_IDS) {
      const option = make('option', '', EMOTES[id].name);
      option.value = id;
      select.append(option);
    }
    select.addEventListener('change', () => this.store.set({ [key]: swapEmote(this.store.current[key], slot, select.value as EmoteId) }));
    this.refreshers.push((s) => (select.value = s[key][slot]!));
    el.append(make('span', '', label), select);
    return el;
  }

  private keyRow(action: RemappableAction, label: string): HTMLElement {
    const el = make('div', 'settings-row');
    const keys = make('span', 'settings-control');
    for (let slot = 0; slot < KEYS_PER_ACTION; slot++) {
      const button = make('button', 'key-btn');
      button.type = 'button';
      button.addEventListener('click', () => this.capture(button, action, slot));
      this.refreshers.push((s) => {
        const code = s.keys[action][slot];
        button.textContent = code ? codeLabel(code) : '—';
        button.setAttribute('aria-label', `${label}, tecla ${slot + 1}: ${code ? codeLabel(code) : 'sin asignar'}`);
      });
      keys.append(button);
    }
    el.append(make('span', '', label), keys);
    return el;
  }

  /** Espera la próxima tecla y la pone en ese lugar. */
  private capture(button: HTMLButtonElement, action: RemappableAction, slot: number): void {
    this.cancelCapture?.();
    button.classList.add('waiting');
    button.textContent = 'APRIETA…';
    const stop = (): void => {
      window.removeEventListener('keydown', onKey, true);
      button.removeEventListener('blur', stop);
      button.classList.remove('waiting');
      this.cancelCapture = null;
      this.refresh(this.store.current);
    };
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const code = normalizeCode(event.code);
      if (event.code !== 'Escape' && !canBind(code)) return;
      stop();
      if (event.code !== 'Escape') this.store.set({ keys: bindKey(this.store.current.keys, action, slot, code) });
    };
    window.addEventListener('keydown', onKey, true);
    button.addEventListener('blur', stop);
    this.cancelCapture = stop;
  }
}
