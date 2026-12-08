// Servidor de desarrollo (npm run dev): Vite corre como middleware dentro de nuestro
// servidor HTTP, así la página, el HMR de Vite y el WebSocket del juego usan un solo puerto.
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createApp } from './app';
import { printBanner } from './banner';
import { readPort } from './config';

const clientRoot = fileURLToPath(new URL('../client/', import.meta.url));

const app = createApp({ shareUpgrades: true });

const vite = await createViteServer({
  configFile: fileURLToPath(new URL('../client/vite.config.ts', import.meta.url)),
  root: clientRoot,
  appType: 'spa',
  server: {
    middlewareMode: true,
    hmr: { server: app.httpServer },
  },
});
app.setRequestHandler(vite.middlewares);

const port = await app.listen(readPort());
printBanner('desarrollo', port);

async function shutdown(): Promise<void> {
  await vite.close();
  await app.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
