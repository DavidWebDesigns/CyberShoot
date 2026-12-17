import { JOYSTICK_DEADZONE, JOYSTICK_RADIUS_PX, JOYSTICK_WALK_MAX } from '@cybershoot/shared/constants';
import type { MoveAxes } from './actions';

// Joystick flotante (docs/hud-movil-ajustes.md → Controles): aparece donde se pone el pulgar.
// Moverlo poco = caminar en silencio; llevarlo al borde = velocidad normal.

export interface StickState extends MoveAxes {
  walk: boolean;
}

/** Estado del joystick con el pulgar a (dx, dy) px del centro (dy positivo = hacia abajo en la pantalla). */
export function stickState(dx: number, dy: number, radiusPx = JOYSTICK_RADIUS_PX): StickState {
  const dist = Math.hypot(dx, dy);
  const tilt = dist / radiusPx;
  if (tilt < JOYSTICK_DEADZONE) return { forward: 0, strafe: 0, walk: false };
  // La velocidad la decide "caminar": los ejes van siempre completos, solo con la dirección.
  return { forward: -dy / dist + 0, strafe: dx / dist, walk: tilt < JOYSTICK_WALK_MAX };
}

/** Si el pulgar se pasa del borde, el centro lo sigue: así dar la vuelta siempre cuesta lo mismo. */
export function followStick(baseX: number, baseY: number, x: number, y: number, radiusPx = JOYSTICK_RADIUS_PX): { x: number; y: number } {
  const dx = x - baseX;
  const dy = y - baseY;
  const dist = Math.hypot(dx, dy);
  if (dist <= radiusPx) return { x: baseX, y: baseY };
  const k = (dist - radiusPx) / dist;
  return { x: baseX + dx * k, y: baseY + dy * k };
}
