// Configuración del proceso del servidor. No son números de gameplay
// (esos van en shared/constants.ts, según docs/constantes.md).

export const DEFAULT_PORT = 3000;

/** Tamaño máximo de un mensaje WebSocket entrante. Los del juego son mucho más chicos. */
export const WS_MAX_PAYLOAD_BYTES = 16 * 1024;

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
