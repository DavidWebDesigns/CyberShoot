// Servidor de producción (npm run build && npm start): sirve client/dist y abre el
// WebSocket del juego en el mismo puerto.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';
import { createApp } from './app';
import { printBanner } from './banner';
import { readPort } from './config';

// Este archivo solo corre empaquetado como server/dist/main.js,
// así que client/dist queda dos carpetas más arriba.
const clientDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
if (!existsSync(join(clientDist, 'index.html'))) {
  console.error(`No encuentro el cliente compilado en ${clientDist}. Corre "npm run build" primero.`);
  process.exit(1);
}

const serveClient = sirv(clientDist, {
  single: true, // rutas desconocidas → index.html
  etag: true,
  setHeaders(res, pathname) {
    // Los archivos de /assets llevan hash en el nombre: se pueden guardar para siempre.
    res.setHeader(
      'Cache-Control',
      pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
  },
});

const app = createApp();
app.setRequestHandler(serveClient);

const port = await app.listen(readPort());
printBanner('producción', port);

async function shutdown(): Promise<void> {
  await app.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
