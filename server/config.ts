// Configuración del proceso del servidor y límites contra abusos. No son números de gameplay
// (esos van en shared/constants.ts); igual están listados en docs/constantes.md.

export const DEFAULT_PORT = 3000;

/** Tamaño máximo de un mensaje WebSocket entrante. Los del juego son mucho más chicos. */
export const WS_MAX_PAYLOAD_BYTES = 16 * 1024;

/** Salas abiertas a la vez en todo el servidor. */
export const MAX_ROOMS = 500;
/** Salas que una misma IP puede crear por minuto. */
export const ROOMS_PER_IP_PER_MINUTE = 10;
/**
 * Mensajes por segundo por conexión (balde de fichas): un cliente envía ~60 `input` por
 * segundo; lo que pase de esto se descarta.
 */
export const MESSAGES_PER_SECOND = 120;
export const MESSAGE_BURST = 240;
/** Cada cuánto revisa el servidor si a alguna sala le toca un tick (ms). */
export const ROOM_SCHEDULER_MS = 4;

/** Puerto desde la variable de entorno PORT (la usan Render, Railway y Fly.io), o 3000. */
export function readPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['PORT'];
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT inválido: "${raw}"`);
  }
  return port;
}

/**
 * Detrás de un proxy (Render, Railway, Fly.io) todas las conexiones llegan desde la IP del
 * proxy: con TRUST_PROXY=1 se usa la última IP de X-Forwarded-For, la que agregó el proxy
 * (las anteriores las puede inventar el cliente).
 */
export function readTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  return env['TRUST_PROXY'] === '1' || env['TRUST_PROXY'] === 'true';
}

/**
 * Páginas de otros sitios que pueden abrir el WebSocket del juego, separadas por coma (por
 * ejemplo la de GitHub Pages: https://usuario.github.io). La página que sirve este mismo
 * servidor siempre puede. Sin ALLOWED_ORIGINS, null: cualquiera puede (desarrollo).
 */
export function readAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const raw = env['ALLOWED_ORIGINS'];
  if (raw === undefined || raw.trim() === '') return null;
  return raw
    .split(',')
    .map((origin) => normalizeOrigin(origin))
    .filter((origin) => origin !== '');
}

/** "https://Usuario.github.io/" → "https://usuario.github.io" (el Origin no lleva ruta). */
export function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '').toLowerCase();
}
