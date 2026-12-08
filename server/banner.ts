import { networkInterfaces } from 'node:os';
import { WS_PATH } from '@cybershoot/shared/protocol';

/** Imprime dónde abrir el juego, incluida la IP de la red local (para probar en el celular). */
export function printBanner(mode: 'desarrollo' | 'producción', port: number): void {
  const lines = ['', `  CYBERSHOOT · ${mode}`, `  ➜ Local:  http://localhost:${port}/`];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) {
        lines.push(`  ➜ Red:    http://${address.address}:${port}/`);
      }
    }
  }
  lines.push(`  ➜ WebSocket del juego en ${WS_PATH} (mismo puerto)`, '');
  console.log(lines.join('\n'));
}
