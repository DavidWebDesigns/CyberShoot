import { NAME_MAX_LENGTH } from '@cybershoot/shared/constants';
import { normalizePlayerColor, sanitizeName } from '@cybershoot/shared/identity';
import { isModeId, MODE_IDS, MODES, type ModeId } from '@cybershoot/shared/modes';
import type { LobbyPlayer } from '@cybershoot/shared/protocol';
import { cleanRoomCodeInput, isRoomCode } from '@cybershoot/shared/roomCode';
import type { Profile } from '../net/session';
import { PLAYER_DEFAULT_NEON, PLAYER_PALETTE } from '../render/style';

// Menú inicial de la fase 4 (docs/red-y-salas.md → Salas, docs/personajes.md → Elegir color):
// nombre, color de los neones (16 colores + personalizado) con vista previa 3D, el modo de la
// partida (fase 8), "Crear partida" y "Unirse con código". Dentro de una sala, la tarjeta de la
// sala con el link para compartir, el modo y quién está (los bots de prueba marcados).
// Nombre y color se guardan en el navegador para la próxima vez. Todo nombre se muestra como
// texto (textContent), nunca como HTML.

const NAME_KEY = 'cybershoot.name';
const COLOR_KEY = 'cybershoot.color';
const MODE_KEY = 'cybershoot.mode';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id} en index.html`);
  return element as T;
}

export interface MenuActions {
  create(profile: Profile, mode: ModeId): void;
  join(code: string, profile: Profile): void;
  leave(): void;
}

/** Link de una sala: la página con el código en el #hash. */
export function roomLink(code: string): string {
  return `${location.origin}${location.pathname}#${code}`;
}

export class Menu {
  private readonly root = el('menu');
  private readonly nameInput = el<HTMLInputElement>('name-input');
  private readonly palette = el('palette');
  private readonly customColor = el<HTMLInputElement>('custom-color');
  private readonly colorNote = el('color-note');
  private readonly preview = el('preview');
  private readonly enterRoom = el<HTMLButtonElement>('enter-room');
  private readonly createRoom = el<HTMLButtonElement>('create-room');
  private readonly joinCode = el<HTMLInputElement>('join-code');
  private readonly joinRoom = el<HTMLButtonElement>('join-room');
  private readonly error = el('menu-error');
  private readonly status = el('menu-status');
  private readonly roomCard = el('room-card');
  private readonly roomCode = el('room-code');
  private readonly roomLinkInput = el<HTMLInputElement>('room-link');
  private readonly copyLink = el<HTMLButtonElement>('copy-link');
  private readonly shareLink = el<HTMLButtonElement>('share-link');
  private readonly roomPlayers = el('room-players');
  private readonly roomMode = el('room-mode');
  private readonly modePicker = el('mode-picker');
  private readonly modeNote = el('mode-note');
  private readonly modeButtons: HTMLButtonElement[] = [];
  private modeValue: ModeId;
  private readonly leaveRoom = el<HTMLButtonElement>('leave-room');
  private readonly swatches: HTMLButtonElement[] = [];
  private colorValue: string;
  /** Código del link con el que se abrió la página (o null). */
  private linkCode: string | null = null;
  private busy = false;

  constructor(private readonly actions: MenuActions) {
    this.nameInput.maxLength = NAME_MAX_LENGTH;
    this.nameInput.value = localStorage.getItem(NAME_KEY) ?? '';
    this.colorValue = normalizePlayerColor(localStorage.getItem(COLOR_KEY) ?? '') ?? PLAYER_DEFAULT_NEON;
    const savedMode = localStorage.getItem(MODE_KEY);
    this.modeValue = isModeId(savedMode) ? savedMode : 'deathmatch';

    for (const id of MODE_IDS) {
      const info = MODES[id];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mode-option';
      button.setAttribute('role', 'radio');
      button.dataset['mode'] = id;
      const name = document.createElement('b');
      // En el celular va el nombre corto (menus.css y touch.css muestran uno u otro).
      for (const [kind, text] of [['full', info.name], ['short', info.shortName]] as const) {
        const span = document.createElement('span');
        span.className = `mode-${kind}`;
        span.textContent = text.toUpperCase();
        name.append(span);
      }
      const description = document.createElement('span');
      description.textContent = info.description;
      button.append(name, description);
      button.addEventListener('click', () => this.setMode(id));
      this.modePicker.appendChild(button);
      this.modeButtons.push(button);
    }
    this.setMode(this.modeValue);

    for (const color of PLAYER_PALETTE) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch';
      swatch.style.setProperty('--c', color);
      swatch.setAttribute('role', 'radio');
      swatch.setAttribute('aria-label', `Color ${color}`);
      swatch.dataset['color'] = color;
      swatch.addEventListener('click', () => this.setColor(color));
      this.palette.appendChild(swatch);
      this.swatches.push(swatch);
    }
    this.customColor.addEventListener('input', () => this.setColor(this.customColor.value, true));
    this.setColor(this.colorValue);

    this.nameInput.addEventListener('input', () => this.validate());
    this.nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') (this.linkCode ? this.enterRoom : this.createRoom).click();
    });
    this.joinCode.addEventListener('input', () => {
      this.joinCode.value = cleanRoomCodeInput(this.joinCode.value);
      this.validate();
    });
    this.joinCode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.joinRoom.click();
    });
    this.createRoom.addEventListener('click', () => {
      const profile = this.takeProfile();
      if (profile) this.actions.create(profile, this.modeValue);
    });
    this.enterRoom.addEventListener('click', () => {
      const profile = this.takeProfile();
      if (profile && this.linkCode) this.actions.join(this.linkCode, profile);
    });
    this.joinRoom.addEventListener('click', () => {
      const profile = this.takeProfile();
      const code = cleanRoomCodeInput(this.joinCode.value);
      if (!isRoomCode(code)) {
        this.showError('El código tiene 6 caracteres, por ejemplo K7XQ2M.');
        return;
      }
      if (profile) this.actions.join(code, profile);
    });
    this.copyLink.addEventListener('click', () => void this.copy());
    this.shareLink.hidden = typeof navigator.share !== 'function';
    this.shareLink.addEventListener('click', () => {
      navigator.share?.({ title: 'Cybershoot', text: 'Entra a mi partida de Cybershoot', url: this.roomLinkInput.value }).catch(() => {});
    });
    this.leaveRoom.addEventListener('click', () => this.actions.leave());
    this.validate();
  }

  // ── Perfil ───────────────────────────────────────────────────────

  /** Nombre y color guardados, si ya hay un nombre (para entrar directo con un link). */
  savedProfile(): Profile | null {
    const name = sanitizeName(localStorage.getItem(NAME_KEY) ?? '');
    return name ? { name, color: this.colorValue } : null;
  }

  get color(): string {
    return this.colorValue;
  }

  get mode(): ModeId {
    return this.modeValue;
  }

  private setMode(id: ModeId): void {
    this.modeValue = id;
    localStorage.setItem(MODE_KEY, id);
    for (const button of this.modeButtons) button.setAttribute('aria-checked', String(button.dataset['mode'] === id));
    this.modeNote.textContent = MODES[id].description;
  }

  private setColor(hex: string, custom = false): void {
    const normalized = normalizePlayerColor(hex.toUpperCase());
    if (!normalized) return;
    this.colorValue = normalized;
    for (const swatch of this.swatches) swatch.setAttribute('aria-checked', String(swatch.dataset['color'] === normalized));
    this.customColor.value = normalized.toLowerCase();
    // El selector libre no deja colores casi blancos ni casi negros: se ajustan solos.
    this.colorNote.textContent = custom && normalized !== hex.toUpperCase() ? 'Ajustado para que se vea en el mapa' : '';
  }

  private takeProfile(): Profile | null {
    const name = sanitizeName(this.nameInput.value);
    if (!name) {
      this.showError('Escribe un nombre para entrar.');
      this.nameInput.focus();
      return null;
    }
    localStorage.setItem(NAME_KEY, name);
    localStorage.setItem(COLOR_KEY, this.colorValue);
    this.nameInput.value = name;
    return { name, color: this.colorValue };
  }

  private validate(): void {
    const hasName = sanitizeName(this.nameInput.value) !== '';
    this.createRoom.disabled = this.busy || !hasName;
    this.enterRoom.disabled = this.busy || !hasName;
    this.joinRoom.disabled = this.busy || !hasName || !isRoomCode(this.joinCode.value);
  }

  // ── Pantallas ────────────────────────────────────────────────────

  /** Muestra el menú. Con `code` (se abrió un link), el botón principal es entrar a esa sala. */
  show(code: string | null = null): void {
    this.linkCode = code;
    this.root.hidden = false;
    this.roomCard.hidden = true;
    document.body.classList.add('in-menu');
    this.enterRoom.hidden = code === null;
    this.enterRoom.textContent = code ? `ENTRAR A LA SALA ${code}` : '';
    this.createRoom.textContent = code ? 'CREAR OTRA PARTIDA' : 'CREAR PARTIDA';
    this.createRoom.classList.toggle('primary', code === null);
    this.setBusy(null);
    this.root.classList.toggle('has-link', code !== null);
    // En pantallas táctiles no: abriría el teclado encima del menú.
    if (!this.nameInput.value && !matchMedia('(pointer: coarse)').matches) this.nameInput.focus();
  }

  hide(): void {
    this.root.hidden = true;
    document.body.classList.remove('in-menu');
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Mensaje de espera ("Creando la sala…") con los botones apagados, o null para volver. */
  setBusy(text: string | null): void {
    this.busy = text !== null;
    this.status.textContent = text ?? '';
    if (text) this.error.hidden = true;
    this.validate();
  }

  setConnection(text: string): void {
    if (!this.busy) this.status.textContent = text;
  }

  showError(message: string): void {
    this.error.textContent = message;
    this.error.hidden = false;
  }

  /** Rectángulo de la vista previa en pantalla (px), o null si no se ve. */
  previewRect(): DOMRect | null {
    if (this.root.hidden) return null;
    const rect = this.preview.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  }

  // ── Sala ─────────────────────────────────────────────────────────

  showRoom(code: string, mode: ModeId): void {
    this.hide();
    this.roomCard.hidden = false;
    this.roomCode.textContent = code;
    this.roomMode.textContent = MODES[mode].name.toUpperCase();
    this.roomLinkInput.value = roomLink(code);
    this.copyLink.textContent = 'COPIAR LINK';
  }

  /** Quién está en la sala; `colorOf` = el color con que se ve cada uno (el del equipo, por equipos). */
  setPlayers(players: readonly LobbyPlayer[], hostId: number, localId: number, colorOf: (p: LobbyPlayer) => string = (p) => p.color): void {
    this.roomPlayers.replaceChildren(
      ...players.map((p) => {
        const item = document.createElement('li');
        item.style.setProperty('--c', colorOf(p));
        item.textContent = p.name;
        if (p.id === localId) item.classList.add('me');
        if (p.bot) item.classList.add('bot');
        if (p.id === hostId) item.title = 'Anfitrión';
        // "(tú)" y la estrella son de CSS: el lector de pantalla los recibe aquí.
        item.setAttribute('aria-label', `${p.name}${p.id === localId ? ' (tú)' : ''}${p.id === hostId ? ', anfitrión' : ''}`);
        return item;
      }),
    );
  }

  private async copy(): Promise<void> {
    const link = this.roomLinkInput.value;
    let copied = false;
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {
      // Sin HTTPS (p. ej. por la IP de la red local) no hay portapapeles: se copia a la antigua.
      this.roomLinkInput.select();
      copied = document.execCommand('copy');
    }
    this.copyLink.textContent = copied ? '¡COPIADO!' : 'SELECCIÓNALO Y CÓPIALO';
  }
}
