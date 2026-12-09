import { NAME_MAX_LENGTH, ROOM_CODE_LENGTH } from './constants';
import { isHexColor } from './identity';
import type { PlayerBody } from './physics';
import { COMMAND_BUTTONS_MASK, PITCH_LIMIT_RAD, SPEED_MULT_MIN, wrapAngle, type InputCommand } from './playerCommand';
import { isRoomCode } from './roomCode';

// Mensajes cliente ↔ servidor. Por ahora JSON; binario después si hace falta.
// Todo lo que llega por la red se valida aquí antes de usarse: nunca confiar en el otro lado.
// Los mensajes frecuentes (input y snapshot) usan arreglos cortos en vez de objetos.

/** Ruta del WebSocket del juego. Comparte puerto con la página. */
export const WS_PATH = '/ws';

/** Máximo de comandos (pasos de física) en un mensaje `input`. */
export const MAX_COMMANDS_PER_MESSAGE = 30;
/** Largo del token de reconexión (hexadecimal). */
export const TOKEN_LENGTH = 32;
/** Límite generoso para el texto crudo de un nombre antes de limpiarlo. */
const RAW_NAME_MAX = NAME_MAX_LENGTH * 4;

// ── Cliente → servidor ──────────────────────────────────────────────

/** Medición de latencia: el servidor responde con un `pong` que repite `sentAt`. */
export interface PingMessage {
  t: 'ping';
  /** Hora del cliente (ms) al enviar. */
  sentAt: number;
}

/** Crear una sala privada. Quien la crea después entra con `joinRoom` como cualquiera. */
export interface CreateRoomMessage {
  t: 'createRoom';
}

export interface JoinRoomMessage {
  t: 'joinRoom';
  code: string;
  name: string;
  /** '#RRGGBB'; el servidor ajusta luminosidad y colores repetidos. */
  color: string;
  /** Token de una conexión anterior a esta sala (reconexión), o null. */
  token: string | null;
}

export interface LeaveRoomMessage {
  t: 'leaveRoom';
}

/** Comandos de movimiento nuevos desde el último `input`, en orden. */
export interface InputMessage {
  t: 'input';
  commands: InputCommand[];
}

/** Gafas de visión nocturna encendidas o apagadas (los demás ven el visor verde). */
export interface NightVisionMessage {
  t: 'nightVision';
  on: boolean;
}

export type ClientMessage = PingMessage | CreateRoomMessage | JoinRoomMessage | LeaveRoomMessage | InputMessage | NightVisionMessage;

// ── Servidor → cliente ──────────────────────────────────────────────

export interface PongMessage {
  t: 'pong';
  /** Copia del `sentAt` del ping, para que el cliente calcule el ida y vuelta. */
  sentAt: number;
  /** Hora del servidor (ms) al responder. */
  serverTime: number;
}

export interface RoomCreatedMessage {
  t: 'roomCreated';
  code: string;
}

export interface WelcomeMessage {
  t: 'welcome';
  playerId: number;
  roomCode: string;
  mapId: string;
  /** Para volver a la misma sala con el mismo jugador si se corta la conexión. */
  token: string;
  name: string;
  /** Color final (ajustado por luminosidad o por parecerse al de otro). */
  color: string;
  /** El color se cambió porque otro jugador tenía uno casi igual: se le avisa. */
  colorAdjusted: boolean;
  /** Volvió al mismo jugador de antes (reconexión). */
  resumed: boolean;
  /** Hacia dónde mira al aparecer (rad). */
  yaw: number;
  tick: number;
}

export interface LobbyPlayer {
  id: number;
  name: string;
  color: string;
}

/** Lista de jugadores de la sala; llega al entrar y cada vez que alguien entra o sale. */
export interface LobbyMessage {
  t: 'lobby';
  hostId: number;
  players: LobbyPlayer[];
}

/** Bits de `RemotePlayerState.flags`. */
export const PlayerFlag = {
  crouching: 1,
  onGround: 2,
  swimming: 4,
  onLadder: 8,
  nightVision: 16,
  inWater: 32,
} as const;

/** Lo que un cliente necesita de otro jugador para dibujarlo. */
export interface RemotePlayerState {
  id: number;
  /** Centro de los pies (m). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flags: number;
}

/** Estado del mundo en un tick, armado para cada cliente. */
export interface SnapshotMessage {
  t: 'snapshot';
  tick: number;
  /** Último comando del jugador que el servidor ya aplicó (para la reconciliación). */
  ack: number;
  /** El cuerpo propio completo, con toda la precisión (el cliente reprograma desde aquí). */
  you: PlayerBody;
  /** Los demás jugadores cercanos (radio de interés). */
  players: RemotePlayerState[];
}

export type ErrorCode = 'roomNotFound' | 'roomFull' | 'badName' | 'badColor' | 'tooManyRooms' | 'rateLimited' | 'notInRoom';

export interface ErrorMessage {
  t: 'error';
  code: ErrorCode;
  message: string;
}

export type ServerMessage =
  | PongMessage
  | RoomCreatedMessage
  | WelcomeMessage
  | LobbyMessage
  | SnapshotMessage
  | ErrorMessage;

// ── Codificar ───────────────────────────────────────────────────────

/** Comando → arreglo [seq, forward, strafe, yaw, pitch, buttons, speedMult, teleport?]. */
type WireCommand = [number, number, number, number, number, number, number, ([number, number, number] | undefined)?];
const BODY_NUMBERS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'waterDepthM', 'fallStartY', 'coyoteS', 'jumpBufferS'] as const;
const BODY_BOOLEANS = ['onGround', 'crouching', 'inWater', 'swimming', 'headUnderwater', 'onLadder', 'jumpHeld'] as const;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function commandToWire(c: InputCommand): WireCommand {
  const wire: WireCommand = [c.seq, c.forward, c.strafe, c.yaw, c.pitch, c.buttons, c.speedMult];
  if (c.teleport) wire.push(c.teleport);
  return wire;
}

export function encodeMessage(message: ClientMessage | ServerMessage): string {
  switch (message.t) {
    case 'input':
      return JSON.stringify({ t: 'input', c: message.commands.map(commandToWire) });
    case 'snapshot':
      return JSON.stringify({
        t: 'snapshot',
        k: message.tick,
        a: message.ack,
        y: message.you,
        // Los demás solo se dibujan: con milímetros alcanza.
        p: message.players.map((p) => [p.id, round3(p.x), round3(p.y), round3(p.z), round3(p.yaw), round3(p.pitch), p.flags]),
      });
    default:
      return JSON.stringify(message);
  }
}

// ── Validar lo que llega al servidor ────────────────────────────────

/** Valida un mensaje recibido por el servidor. Devuelve `null` si no es válido. */
export function parseClientMessage(raw: string): ClientMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'ping': {
      const sentAt = data['sentAt'];
      return isFiniteNumber(sentAt) ? { t: 'ping', sentAt } : null;
    }
    case 'createRoom':
      return { t: 'createRoom' };
    case 'joinRoom': {
      const { code, name, color, token } = data;
      if (typeof code !== 'string' || code.length !== ROOM_CODE_LENGTH || !isRoomCode(code)) return null;
      if (typeof name !== 'string' || name.length > RAW_NAME_MAX) return null;
      if (typeof color !== 'string' || !isHexColor(color)) return null;
      if (token !== null && token !== undefined && !isToken(token)) return null;
      return { t: 'joinRoom', code, name, color, token: typeof token === 'string' ? token : null };
    }
    case 'leaveRoom':
      return { t: 'leaveRoom' };
    case 'input': {
      const list = data['c'];
      if (!Array.isArray(list) || list.length > MAX_COMMANDS_PER_MESSAGE) return null;
      const commands: InputCommand[] = [];
      for (const item of list) {
        const command = parseWireCommand(item);
        if (!command) return null;
        commands.push(command);
      }
      return { t: 'input', commands };
    }
    case 'nightVision': {
      const on = data['on'];
      return typeof on === 'boolean' ? { t: 'nightVision', on } : null;
    }
    default:
      return null;
  }
}

/** Un comando del cliente: lo que se sale de rango se recorta (nunca se confía en el cliente). */
function parseWireCommand(item: unknown): InputCommand | null {
  if (!Array.isArray(item) || item.length < 7 || item.length > 8) return null;
  const [seq, forward, strafe, yaw, pitch, buttons, speedMult, teleport] = item as unknown[];
  if (!isNonNegativeInt(seq) || !isFiniteNumber(forward) || !isFiniteNumber(strafe)) return null;
  if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isNonNegativeInt(buttons) || !isFiniteNumber(speedMult)) return null;
  const command: InputCommand = {
    seq,
    forward: clamp(forward, -1, 1),
    strafe: clamp(strafe, -1, 1),
    yaw: wrapAngle(yaw),
    pitch: clamp(pitch, -PITCH_LIMIT_RAD, PITCH_LIMIT_RAD),
    buttons: buttons & COMMAND_BUTTONS_MASK,
    speedMult: clamp(speedMult, SPEED_MULT_MIN, 1),
  };
  if (teleport !== undefined && teleport !== null) {
    if (!Array.isArray(teleport) || teleport.length !== 3) return null;
    const [tx, ty, tz] = teleport as unknown[];
    if (!isFiniteNumber(tx) || !isFiniteNumber(ty) || !isFiniteNumber(tz)) return null;
    command.teleport = [tx, ty, tz];
  }
  return command;
}

// ── Validar lo que llega al cliente ─────────────────────────────────

/** Valida un mensaje recibido por el cliente. Devuelve `null` si no es válido. */
export function parseServerMessage(raw: string): ServerMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'pong': {
      const sentAt = data['sentAt'];
      const serverTime = data['serverTime'];
      return isFiniteNumber(sentAt) && isFiniteNumber(serverTime) ? { t: 'pong', sentAt, serverTime } : null;
    }
    case 'roomCreated': {
      const code = data['code'];
      return typeof code === 'string' && isRoomCode(code) ? { t: 'roomCreated', code } : null;
    }
    case 'welcome': {
      const { playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick } = data;
      if (!isNonNegativeInt(playerId) || typeof roomCode !== 'string' || !isRoomCode(roomCode)) return null;
      if (typeof mapId !== 'string' || typeof token !== 'string' || !isToken(token)) return null;
      if (typeof name !== 'string' || typeof color !== 'string' || !isHexColor(color)) return null;
      if (typeof colorAdjusted !== 'boolean' || typeof resumed !== 'boolean' || !isFiniteNumber(yaw) || !isNonNegativeInt(tick)) return null;
      return { t: 'welcome', playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick };
    }
    case 'lobby': {
      const { hostId, players } = data;
      if (!isNonNegativeInt(hostId) || !Array.isArray(players)) return null;
      const list: LobbyPlayer[] = [];
      for (const p of players) {
        if (typeof p !== 'object' || p === null) return null;
        const { id, name, color } = p as Record<string, unknown>;
        if (!isNonNegativeInt(id) || typeof name !== 'string' || typeof color !== 'string' || !isHexColor(color)) return null;
        list.push({ id, name, color });
      }
      return { t: 'lobby', hostId, players: list };
    }
    case 'snapshot': {
      const { k: tick, a: ack, y: you, p: players } = data;
      if (!isNonNegativeInt(tick) || !isFiniteNumber(ack) || !Array.isArray(players)) return null;
      const body = parseBody(you);
      if (!body) return null;
      const list: RemotePlayerState[] = [];
      for (const p of players) {
        if (!Array.isArray(p) || p.length !== 7) return null;
        const [id, x, y, z, yaw, pitch, flags] = p as unknown[];
        if (!isNonNegativeInt(id) || !isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
        if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isNonNegativeInt(flags)) return null;
        list.push({ id, x, y, z, yaw, pitch, flags });
      }
      return { t: 'snapshot', tick, ack, you: body, players: list };
    }
    case 'error': {
      const { code, message } = data;
      if (typeof code !== 'string' || !isErrorCode(code) || typeof message !== 'string') return null;
      return { t: 'error', code, message };
    }
    default:
      return null;
  }
}

function parseBody(value: unknown): PlayerBody | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const body: Partial<PlayerBody> = {};
  for (const key of BODY_NUMBERS) {
    const v = data[key];
    if (!isFiniteNumber(v)) return null;
    body[key] = v;
  }
  for (const key of BODY_BOOLEANS) {
    const v = data[key];
    if (typeof v !== 'boolean') return null;
    body[key] = v;
  }
  return body as PlayerBody;
}

const ERROR_CODES: readonly ErrorCode[] = ['roomNotFound', 'roomFull', 'badName', 'badColor', 'tooManyRooms', 'rateLimited', 'notInRoom'];

function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.length === TOKEN_LENGTH && /^[0-9a-f]+$/.test(value);
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
