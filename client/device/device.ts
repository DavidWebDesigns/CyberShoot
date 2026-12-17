import { MOBILE_MAX_SHORT_SIDE_PX } from '@cybershoot/shared/constants';
import type { DeviceChoice } from '../settings/settings';

// PC o móvil (docs/hud-movil-ajustes.md → Dispositivo y pantalla). Se detecta solo por la pantalla
// táctil y el tamaño, y en Ajustes → Dispositivo se puede forzar. Un portátil con pantalla táctil
// es PC: su puntero principal es el mouse.

export type DeviceKind = 'pc' | 'mobile';

export interface DeviceSignals {
  /** navigator.maxTouchPoints. */
  touchPoints: number;
  /** El puntero principal es el dedo (media query `pointer: coarse`). */
  coarsePointer: boolean;
  /** El navegador dice ser de un celular o una tableta. */
  mobileAgent: boolean;
  /** Lado corto de la pantalla (px CSS). */
  shortSidePx: number;
}

export function detectDevice(s: DeviceSignals): DeviceKind {
  const touch = s.touchPoints > 0 && (s.coarsePointer || s.mobileAgent);
  return touch && s.shortSidePx <= MOBILE_MAX_SHORT_SIDE_PX ? 'mobile' : 'pc';
}

export function resolveDevice(choice: DeviceChoice, signals: DeviceSignals): DeviceKind {
  return choice === 'auto' ? detectDevice(signals) : choice;
}

export function readDeviceSignals(): DeviceSignals {
  return {
    touchPoints: navigator.maxTouchPoints,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    mobileAgent: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent),
    shortSidePx: Math.min(window.screen.width, window.screen.height),
  };
}
