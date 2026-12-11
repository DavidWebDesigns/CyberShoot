import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { WS_PATH } from '@cybershoot/shared/protocol';
import { WS_MAX_PAYLOAD_BYTES, normalizeOrigin, readAllowedOrigins, readTrustProxy } from './config';
import { handleConnection } from './connection';
import { RoomRegistry, type RegistryOptions } from './rooms';

export type RequestHandler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

export interface AppOptions {
  /**
   * true: los WebSocket que no van a WS_PATH se dejan pasar para que los atienda otro
   * (el HMR de Vite en desarrollo). false: se cierran.
   */
  shareUpgrades?: boolean;
  log?: (message: string) => void;
  /** Usar la IP de X-Forwarded-For (detrás de un proxy). Por defecto, la variable TRUST_PROXY. */
  trustProxy?: boolean;
  /**
   * Orígenes de otros sitios que pueden abrir el WebSocket (la página en GitHub Pages); null =
   * cualquiera. La página servida por este mismo servidor siempre puede. Por defecto, la
   * variable ALLOWED_ORIGINS.
   */
  allowedOrigins?: readonly string[] | null;
  /** Opciones del registro de salas (para las pruebas). */
  rooms?: RegistryOptions;
}

export interface App {
  readonly httpServer: Server;
  readonly rooms: RoomRegistry;
  /** Quién responde las peticiones HTTP (la página). Sin handler, todo da 404. */
  setRequestHandler(handler: RequestHandler): void;
  /** Empieza a escuchar. Con puerto 0 elige uno libre; devuelve el puerto real. */
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

/** Un solo servidor HTTP: sirve la página y abre el WebSocket del juego en WS_PATH. */
export function createApp(options: AppOptions = {}): App {
  const log = options.log ?? ((message: string) => console.log(message));
  const trustProxy = options.trustProxy ?? readTrustProxy();
  const allowedOrigins = options.allowedOrigins === undefined ? readAllowedOrigins() : options.allowedOrigins;
  const rooms = new RoomRegistry({ log, ...options.rooms });
  let requestHandler: RequestHandler | null = null;

  const httpServer = createServer((req, res) => {
    const notFound = (): void => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('No encontrado');
    };
    if (requestHandler) requestHandler(req, res, notFound);
    else notFound();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });
  wss.on('connection', (ws, req: IncomingMessage) => {
    log(`[ws] cliente conectado (${wss.clients.size} en línea)`);
    ws.on('close', () => log(`[ws] cliente desconectado (${wss.clients.size} en línea)`));
    handleConnection(ws, { registry: rooms, ip: clientIp(req, trustProxy), log });
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (pathnameOf(req) === WS_PATH) {
      if (!originAllowed(req, allowedOrigins)) {
        log(`[ws] rechazado: origen ${req.headers.origin ?? '?'} no está en ALLOWED_ORIGINS`);
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } else if (!options.shareUpgrades) {
      socket.destroy();
    }
  });

  return {
    httpServer,
    rooms,

    setRequestHandler(handler) {
      requestHandler = handler;
    },

    listen(port) {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, () => {
          httpServer.off('error', reject);
          rooms.start();
          const address = httpServer.address();
          resolve(typeof address === 'object' && address !== null ? address.port : port);
        });
      });
    },

    async close() {
      rooms.stop();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      if (!httpServer.listening) return;
      httpServer.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (trustProxy && typeof forwarded === 'string' && forwarded.trim() !== '') {
    return forwarded.split(',').at(-1)!.trim();
  }
  return req.socket.remoteAddress ?? 'desconocida';
}

/**
 * El navegador manda Origin con la página que abre el WebSocket. Pasa si no hay lista, si no
 * viene Origin (no es un navegador), si es la página de este mismo servidor o si está en la lista.
 */
function originAllowed(req: IncomingMessage, allowed: readonly string[] | null): boolean {
  const origin = req.headers.origin;
  if (allowed === null || origin === undefined) return true;
  const normalized = normalizeOrigin(origin);
  if (allowed.includes(normalized)) return true;
  try {
    return new URL(normalized).host === req.headers.host?.toLowerCase();
  } catch {
    return false;
  }
}

function pathnameOf(req: IncomingMessage): string {
  try {
    return new URL(req.url ?? '/', 'http://localhost').pathname;
  } catch {
    return '';
  }
}
