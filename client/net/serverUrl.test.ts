import { describe, expect, it } from 'vitest';
import { serverSocketUrl } from './serverUrl';

describe('dirección del servidor del juego', () => {
  const local = { protocol: 'http:', host: 'localhost:3000' };
  const pages = { protocol: 'https:', host: 'usuario.github.io' };

  it('sin configurar, el mismo host de la página (ws o wss según la página)', () => {
    expect(serverSocketUrl(undefined, local)).toBe('ws://localhost:3000/ws');
    expect(serverSocketUrl('', pages)).toBe('wss://usuario.github.io/ws');
    expect(serverSocketUrl('   ', pages)).toBe('wss://usuario.github.io/ws');
  });

  it('con un servidor aparte (GitHub Pages + Render): https pasa a wss y se agrega /ws', () => {
    expect(serverSocketUrl('https://cybershoot.onrender.com', pages)).toBe('wss://cybershoot.onrender.com/ws');
    expect(serverSocketUrl('https://cybershoot.onrender.com/', pages)).toBe('wss://cybershoot.onrender.com/ws');
    expect(serverSocketUrl('cybershoot.onrender.com', pages)).toBe('wss://cybershoot.onrender.com/ws');
    expect(serverSocketUrl('wss://juego.example.com', pages)).toBe('wss://juego.example.com/ws');
    expect(serverSocketUrl('http://192.168.1.20:3000', local)).toBe('ws://192.168.1.20:3000/ws');
  });
});
