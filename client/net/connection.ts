import { WS_PATH, encodeMessage, parseServerMessage, type ClientMessage } from '@cybershoot/shared/protocol';

// Infraestructura de red del cliente (no son números de gameplay).
const PING_INTERVAL_MS = 2000;
const RECONNECT_DELAY_MS = 2000;

export type ConnectionStatus =
  | { state: 'connecting' }
  | { state: 'open'; pingMs: number | null }
  | { state: 'closed' };

/**
 * Abre el WebSocket del juego en el mismo host y puerto que sirvió la página,
 * mide el ping y reconecta solo si se corta. Devuelve una función para cerrar.
 */
export function connectToServer(onStatus: (status: ConnectionStatus) => void): () => void {
  const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${WS_PATH}`;
  let socket: WebSocket | null = null;
  let pingTimer: number | undefined;
  let reconnectTimer: number | undefined;
  let stopped = false;

  const send = (message: ClientMessage): void => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(encodeMessage(message));
  };
  const ping = (): void => send({ t: 'ping', sentAt: performance.now() });

  function open(): void {
    onStatus({ state: 'connecting' });
    const ws = new WebSocket(url);
    socket = ws;

    ws.addEventListener('open', () => {
      console.info(`[net] conectado a ${url}`);
      onStatus({ state: 'open', pingMs: null });
      ping();
      pingTimer = window.setInterval(ping, PING_INTERVAL_MS);
    });

    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      const message = parseServerMessage(event.data);
      if (message?.t === 'pong') {
        onStatus({ state: 'open', pingMs: performance.now() - message.sentAt });
      }
    });

    // Un error siempre llega seguido de 'close', así que todo se maneja aquí.
    ws.addEventListener('close', () => {
      window.clearInterval(pingTimer);
      if (socket === ws) socket = null;
      if (stopped) return;
      onStatus({ state: 'closed' });
      reconnectTimer = window.setTimeout(open, RECONNECT_DELAY_MS);
    });
  }

  open();

  return () => {
    stopped = true;
    window.clearTimeout(reconnectTimer);
    window.clearInterval(pingTimer);
    socket?.close();
  };
}
