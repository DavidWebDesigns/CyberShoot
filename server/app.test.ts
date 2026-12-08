import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WS_PATH, encodeMessage, parseServerMessage } from '@cybershoot/shared/protocol';
import { createApp, type App } from './app';
import { DEFAULT_PORT, readPort } from './config';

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

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws: WebSocket): Promise<string> {
  return new Promise((resolve) => ws.once('message', (data) => resolve(data.toString())));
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
