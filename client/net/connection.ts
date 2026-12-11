import { encodeMessage, parseServerMessage, type ClientMessage, type ServerMessage } from '@cybershoot/shared/protocol';
import { serverSocketUrl } from './serverUrl';

// Infraestructura de red del cliente (no son números de gameplay).
const PING_INTERVAL_MS = 2000;
const RECONNECT_DELAY_MS = 2000;

export type ConnectionStatus =
  | { state: 'connecting' }
  | { state: 'open'; pingMs: number | null }
  | { state: 'closed' };

export interface ConnectionHandlers {
  onStatus(status: ConnectionStatus): void;
  /** Se abrió (o se volvió a abrir) la conexión. */
  onOpen(): void;
  onMessage(message: ServerMessage): void;
}

/**
 * WebSocket del juego: en el mismo host y puerto que sirvió la página, o en VITE_SERVER_URL si
 * la página se publicó aparte (GitHub Pages). Mide el ping y reconecta solo si se corta (la
 * sesión vuelve a entrar a su sala con el token).
 */
export class ServerConnection {
  private socket: WebSocket | null = null;
  private pingTimer: number | undefined;
  private reconnectTimer: number | undefined;
  private stopped = false;
  private readonly url = serverSocketUrl(import.meta.env.VITE_SERVER_URL, location);
  /** Último ping medido (ms), o null. */
  pingMs: number | null = null;

  constructor(private readonly handlers: ConnectionHandlers) {
    this.open();
  }

  get isOpen(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(encodeMessage(message));
  }

  close(): void {
    this.stopped = true;
    window.clearTimeout(this.reconnectTimer);
    window.clearInterval(this.pingTimer);
    this.socket?.close();
  }

  /** El ping lleva el último ida y vuelta medido: el servidor lo muestra en el marcador. */
  private ping = (): void => this.send(this.pingMs === null ? { t: 'ping', sentAt: performance.now() } : { t: 'ping', sentAt: performance.now(), rttMs: this.pingMs });

  private open(): void {
    this.handlers.onStatus({ state: 'connecting' });
    const ws = new WebSocket(this.url);
    this.socket = ws;

    ws.addEventListener('open', () => {
      console.info(`[net] conectado a ${this.url}`);
      this.handlers.onStatus({ state: 'open', pingMs: this.pingMs });
      this.ping();
      this.pingTimer = window.setInterval(this.ping, PING_INTERVAL_MS);
      this.handlers.onOpen();
    });

    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      const message = parseServerMessage(event.data);
      if (!message) return;
      if (message.t === 'pong') {
        this.pingMs = performance.now() - message.sentAt;
        this.handlers.onStatus({ state: 'open', pingMs: this.pingMs });
        return;
      }
      this.handlers.onMessage(message);
    });

    // Un error siempre llega seguido de 'close', así que todo se maneja aquí.
    ws.addEventListener('close', () => {
      window.clearInterval(this.pingTimer);
      if (this.socket === ws) this.socket = null;
      if (this.stopped) return;
      this.handlers.onStatus({ state: 'closed' });
      this.reconnectTimer = window.setTimeout(() => this.open(), RECONNECT_DELAY_MS);
    });
  }
}
