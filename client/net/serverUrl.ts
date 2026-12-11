import { WS_PATH } from '@cybershoot/shared/protocol';

// Dónde está el servidor del juego (docs/red-y-salas.md → Publicar). Normalmente es el mismo que
// sirve la página (npm run dev, npm start). Si la página se publica aparte (GitHub Pages), se
// compila con VITE_SERVER_URL = la dirección del servidor (por ejemplo https://cybershoot.onrender.com).

/**
 * URL del WebSocket del juego. `configured` puede venir con http(s):// o ws(s)://, con o sin
 * barra final; vacío o ausente = el mismo host de la página.
 */
export function serverSocketUrl(configured: string | undefined, page: { protocol: string; host: string }): string {
  const base = configured?.trim().replace(/\/+$/, '');
  if (!base) return `${page.protocol === 'https:' ? 'wss:' : 'ws:'}//${page.host}${WS_PATH}`;
  const url = new URL(base.includes('://') ? base : `https://${base}`);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:') url.protocol = 'ws:';
  url.pathname = `${url.pathname.replace(/\/+$/, '')}${WS_PATH}`;
  url.search = '';
  url.hash = '';
  return url.toString();
}
