// Pantalla completa, bloqueo horizontal y los avisos del celular (docs/hud-movil-ajustes.md →
// Dispositivo y pantalla). Todo es "si se puede": el navegador exige que lo pida un toque del
// jugador y no todos lo tienen (en iPhone no hay pantalla completa en la página: ahí sirve
// agregar el juego a la pantalla de inicio, que lo abre sin barras).

import { FOV_REF_ASPECT } from '@cybershoot/shared/constants';

type LockableOrientation = ScreenOrientation & { lock?: (orientation: 'landscape') => Promise<void> };

function isIphone(): boolean {
  return /iPhone|iPod/.test(navigator.userAgent);
}

const IOS_TIP_KEY = 'cybershoot.iosTip';

/** Se abrió desde la pantalla de inicio (PWA). */
function isInstalled(): boolean {
  return window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function canFullscreen(): boolean {
  return document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function';
}

/** Llamar desde un toque o un clic. Primero pantalla completa: sin ella Android no deja bloquear el giro. */
export async function enterFullscreen(): Promise<void> {
  if (canFullscreen() && !document.fullscreenElement) {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // Sin un toque reciente o no permitido: se juega igual, con las barras del navegador.
    }
  }
  try {
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
  } catch {
    // iPhone y PC no bloquean el giro: queda el aviso "Gira tu teléfono".
  }
}

/**
 * Los botones "Pantalla completa" (menú, pausa y aviso de girar) y `body.offer-fullscreen`, que los
 * muestra solo cuando sirven. `onExit`: el jugador (o el sistema) sacó el juego de pantalla completa.
 */
export function wireFullscreen(onExit: () => void): void {
  const refresh = (): void => {
    document.body.classList.toggle('offer-fullscreen', canFullscreen() && !document.fullscreenElement && !isInstalled());
  };
  for (const button of document.querySelectorAll('.fullscreen-btn')) button.addEventListener('click', () => void enterFullscreen());
  document.addEventListener('fullscreenchange', () => {
    refresh();
    if (!document.fullscreenElement) onExit();
  });
  refresh();
  if (isIphone()) document.getElementById('rotate-help')!.textContent = '¿No gira? Abre el Centro de control y apaga el bloqueo de orientación.';
}

/**
 * Campo de visión vertical (°) en un celular: el elegido hasta FOV_REF_ASPECT; en pantallas más
 * anchas se conserva lo que se ve hacia los lados en esa proporción.
 */
export function mobileFov(fovDeg: number, aspect: number): number {
  if (aspect <= FOV_REF_ASPECT) return fovDeg;
  const half = Math.tan((fovDeg * Math.PI) / 360) * (FOV_REF_ASPECT / aspect);
  return (Math.atan(half) * 360) / Math.PI;
}

/** Sin zoom de dos dedos en iPhone (los demás lo resuelven con touch-action: none). */
export function blockPinchZoom(): void {
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

/** La primera vez en un iPhone sin pantalla completa, explica cómo agregar el juego a la pantalla de inicio. */
export function showIosTipOnce(): void {
  const tip = document.getElementById('ios-tip')!;
  if (!isIphone() || canFullscreen() || isInstalled()) return;
  try {
    if (localStorage.getItem(IOS_TIP_KEY)) return;
    localStorage.setItem(IOS_TIP_KEY, '1');
  } catch {
    // Sin almacenamiento se muestra siempre.
  }
  tip.hidden = false;
  tip.querySelector('button')!.addEventListener('click', () => (tip.hidden = true), { once: true });
}
