// Mensajes cliente ↔ servidor. Por ahora JSON; binario después si hace falta.
// Todo lo que llega por la red se valida aquí antes de usarse: nunca confiar en el otro lado.

/** Ruta del WebSocket del juego. Comparte puerto con la página. */
export const WS_PATH = '/ws';

// ── Cliente → servidor ──────────────────────────────────────────────

/** Medición de latencia: el servidor responde con un `pong` que repite `sentAt`. */
export interface PingMessage {
  t: 'ping';
  /** Hora del cliente (ms) al enviar. */
  sentAt: number;
}

export type ClientMessage = PingMessage;

// ── Servidor → cliente ──────────────────────────────────────────────

export interface PongMessage {
  t: 'pong';
  /** Copia del `sentAt` del ping, para que el cliente calcule el ida y vuelta. */
  sentAt: number;
  /** Hora del servidor (ms) al responder. */
  serverTime: number;
}

export type ServerMessage = PongMessage;

// ── Codificar y validar ─────────────────────────────────────────────

export function encodeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

/** Valida un mensaje recibido por el servidor. Devuelve `null` si no es válido. */
export function parseClientMessage(raw: string): ClientMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'ping': {
      const sentAt = data['sentAt'];
      return isFiniteNumber(sentAt) ? { t: 'ping', sentAt } : null;
    }
    default:
      return null;
  }
}

/** Valida un mensaje recibido por el cliente. Devuelve `null` si no es válido. */
export function parseServerMessage(raw: string): ServerMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'pong': {
      const sentAt = data['sentAt'];
      const serverTime = data['serverTime'];
      return isFiniteNumber(sentAt) && isFiniteNumber(serverTime)
        ? { t: 'pong', sentAt, serverTime }
        : null;
    }
    default:
      return null;
  }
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
