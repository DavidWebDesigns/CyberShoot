import { connectToServer, type ConnectionStatus } from './net/connection';
import { createDemoScene } from './render/demoScene';

function getElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id} en index.html`);
  return element;
}

const appEl = getElement('app');
const statusEl = getElement('server-status');
const fpsEl = getElement('fps');

// ── Render ──────────────────────────────────────────────────────────
const FPS_REFRESH_S = 0.5;
let fpsFrames = 0;
let fpsTime = 0;

createDemoScene(appEl, (dtSeconds) => {
  fpsFrames += 1;
  fpsTime += dtSeconds;
  if (fpsTime >= FPS_REFRESH_S) {
    fpsEl.textContent = `FPS ${Math.round(fpsFrames / fpsTime)}`;
    fpsFrames = 0;
    fpsTime = 0;
  }
});

// ── Red ─────────────────────────────────────────────────────────────
function showStatus(status: ConnectionStatus): void {
  statusEl.dataset['state'] = status.state;
  switch (status.state) {
    case 'connecting':
      statusEl.textContent = 'Servidor: conectando…';
      break;
    case 'open':
      statusEl.textContent =
        status.pingMs === null ? 'Servidor: conectado' : `Servidor: conectado · ping ${Math.round(status.pingMs)} ms`;
      break;
    case 'closed':
      statusEl.textContent = 'Servidor: desconectado, reintentando…';
      break;
  }
}

connectToServer(showStatus);
