import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WS_PATH, encodeMessage, parseServerMessage, type ClientMessage, type ServerMessage } from '@cybershoot/shared/protocol';
import { createApp, type App } from './app';
import { DEFAULT_PORT, readAllowedOrigins, readPort } from './config';

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function startApp(): Promise<number> {
  app = createApp({ log: () => {} });
  app.setRequestHandler((_req, res) => res.end('página'));
  return app.listen(0);
}

function openSocket(url: string, origin?: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin === undefined ? {} : { origin });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws: WebSocket): Promise<string> {
  return new Promise((resolve) => ws.once('message', (data) => resolve(data.toString())));
}

/** Cliente de prueba: guarda todo lo que llega y espera mensajes que cumplan una condición. */
class TestClient {
  readonly received: ServerMessage[] = [];
  private waiters: { test: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = [];

  constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      const message = parseServerMessage(data.toString());
      if (!message) return;
      this.received.push(message);
      this.waiters = this.waiters.filter((w) => {
        if (!w.test(message)) return true;
        w.resolve(message);
        return false;
      });
    });
  }

  send(message: ClientMessage): void {
    this.ws.send(encodeMessage(message));
  }

  waitFor<T extends ServerMessage['t']>(t: T, test: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true): Promise<Extract<ServerMessage, { t: T }>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no llegó ${t}`)), 8000);
      this.waiters.push({
        test: (m) => m.t === t && test(m as Extract<ServerMessage, { t: T }>),
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as Extract<ServerMessage, { t: T }>);
        },
      });
    });
  }
}

describe('servidor', () => {
  it('sirve HTTP y el WebSocket del juego en el mismo puerto', async () => {
    const port = await startApp();

    const response = await fetch(`http://127.0.0.1:${port}/`);
    expect(await response.text()).toBe('página');

    const ws = await openSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    const reply = nextMessage(ws);
    ws.send(encodeMessage({ t: 'ping', sentAt: 42 }));
    expect(parseServerMessage(await reply)).toMatchObject({ t: 'pong', sentAt: 42 });
    ws.close();
  });

  it('ignora mensajes inválidos sin cortar la conexión', async () => {
    const port = await startApp();
    const ws = await openSocket(`ws://127.0.0.1:${port}${WS_PATH}`);

    ws.send('esto no es JSON');
    ws.send('{"t":"ping","sentAt":"no es número"}');
    const reply = nextMessage(ws);
    ws.send(encodeMessage({ t: 'ping', sentAt: 7 }));
    expect(parseServerMessage(await reply)).toMatchObject({ t: 'pong', sentAt: 7 });
    ws.close();
  });

  it('rechaza WebSocket en otras rutas', async () => {
    const port = await startApp();
    await expect(openSocket(`ws://127.0.0.1:${port}/otra-ruta`)).rejects.toThrow();
  });
});

describe('salas', () => {
  it('dos clientes entran a la misma sala por código y uno ve moverse al otro', async () => {
    const port = await startApp();
    const url = `ws://127.0.0.1:${port}${WS_PATH}`;
    const a = new TestClient(await openSocket(url));
    const b = new TestClient(await openSocket(url));

    a.send({ t: 'createRoom', mode: 'practice', bots: 0 });
    const { code } = await a.waitFor('roomCreated');
    a.send({ t: 'joinRoom', code, name: 'Ana', color: '#00E5FF', token: null });
    const welcomeA = await a.waitFor('welcome');
    b.send({ t: 'joinRoom', code, name: 'Beto', color: '#FF2BD6', token: null });
    const welcomeB = await b.waitFor('welcome');
    expect(welcomeA.roomCode).toBe(code);
    expect(welcomeB.playerId).not.toBe(welcomeA.playerId);

    // B ve a A en sus snapshots; A camina hacia donde mira y B lo ve avanzar.
    const before = (await b.waitFor('snapshot', (s) => s.players.some((p) => p.id === welcomeA.playerId))).players.find((p) => p.id === welcomeA.playerId)!;
    // Como un cliente real: 2 pasos de física cada 1/30 s.
    for (let seq = 1; seq <= 40; seq += 2) {
      a.send({
        t: 'input',
        commands: [seq, seq + 1].map((s) => ({ seq: s, forward: 1, strafe: 0, yaw: welcomeA.yaw, pitch: 0, buttons: 0, speedMult: 1 })),
      });
      await new Promise((resolve) => setTimeout(resolve, 1000 / 30));
    }
    const acked = await a.waitFor('snapshot', (s) => s.ack === 40);
    const after = (await b.waitFor('snapshot', (s) => s.tick >= acked.tick)).players.find((p) => p.id === welcomeA.playerId)!;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(2);
    a.ws.close();
    b.ws.close();
  });

  it('avisa si la sala no existe', async () => {
    const port = await startApp();
    const c = new TestClient(await openSocket(`ws://127.0.0.1:${port}${WS_PATH}`));
    c.send({ t: 'joinRoom', code: 'ZZZZZZ', name: 'Ana', color: '#00E5FF', token: null });
    expect(await c.waitFor('error')).toMatchObject({ code: 'roomNotFound' });
    c.ws.close();
  });

  it('limita las salas creadas por IP por minuto', async () => {
    app = createApp({ log: () => {}, rooms: { roomsPerIpPerMinute: 2 } });
    const port = await app.listen(0);
    const c = new TestClient(await openSocket(`ws://127.0.0.1:${port}${WS_PATH}`));
    for (let i = 0; i < 2; i++) {
      c.send({ t: 'createRoom', mode: 'practice', bots: 0 });
      await c.waitFor('roomCreated');
    }
    c.send({ t: 'createRoom', mode: 'practice', bots: 0 });
    expect(await c.waitFor('error')).toMatchObject({ code: 'rateLimited' });
    expect(app.rooms.size).toBe(2);
    c.ws.close();
  });
});

describe('orígenes permitidos (página en GitHub Pages, servidor aparte)', () => {
  async function startWithOrigins(allowedOrigins: string[] | null): Promise<string> {
    app = createApp({ log: () => {}, allowedOrigins });
    const port = await app.listen(0);
    return `ws://127.0.0.1:${port}${WS_PATH}`;
  }

  it('acepta la página de la lista y la que sirve el mismo servidor, y rechaza otras', async () => {
    const url = await startWithOrigins(['https://usuario.github.io']);
    const pages = await openSocket(url, 'https://usuario.github.io');
    const self = await openSocket(url, url.replace('ws:', 'http:').replace(WS_PATH, ''));
    const sinOrigen = await openSocket(url);
    await expect(openSocket(url, 'https://otro-sitio.example')).rejects.toThrow(/403/);
    for (const ws of [pages, self, sinOrigen]) ws.close();
  });

  it('sin lista, cualquier origen puede (desarrollo)', async () => {
    const url = await startWithOrigins(null);
    const ws = await openSocket(url, 'https://otro-sitio.example');
    ws.close();
  });

  it('lee ALLOWED_ORIGINS separada por comas, sin barra final y en minúsculas', () => {
    expect(readAllowedOrigins({})).toBeNull();
    expect(readAllowedOrigins({ ALLOWED_ORIGINS: ' ' })).toBeNull();
    expect(readAllowedOrigins({ ALLOWED_ORIGINS: 'https://Usuario.github.io/, http://localhost:5173' })).toEqual([
      'https://usuario.github.io',
      'http://localhost:5173',
    ]);
  });
});

describe('readPort', () => {
  it('usa PORT si es válido y 3000 si no viene', () => {
    expect(readPort({ PORT: '8080' })).toBe(8080);
    expect(readPort({})).toBe(DEFAULT_PORT);
  });

  it('falla con un PORT inválido', () => {
    expect(() => readPort({ PORT: 'abc' })).toThrow();
    expect(() => readPort({ PORT: '70000' })).toThrow();
  });
});
