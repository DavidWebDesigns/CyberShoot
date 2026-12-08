import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Empaqueta el servidor de producción (main.ts → dist/main.js) para Node.
// Las dependencias de node_modules (ws, sirv) quedan externas; @cybershoot/shared,
// que es TypeScript del propio repo, se incluye dentro del paquete.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  build: {
    ssr: 'main.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
  },
});
