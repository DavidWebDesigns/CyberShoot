import type { ButtonAction, InputSource, LookDelta, MoveAxes } from './actions';

const clampAxis = (value: number): number => Math.min(1, Math.max(-1, value));

/**
 * Suma varias fuentes de entrada (teclado + mouse y táctil) en una sola. Con `enabled` en false
 * (pausa o ajustes abiertos) el juego no recibe nada, aunque siga corriendo.
 */
export class CombinedInput implements InputSource {
  enabled = true;

  constructor(private readonly sources: readonly InputSource[]) {}

  isDown(action: ButtonAction): boolean {
    return this.enabled && this.sources.some((s) => s.isDown(action));
  }

  wasPressed(action: ButtonAction): boolean {
    return this.enabled && this.sources.some((s) => s.wasPressed(action));
  }

  moveAxes(): MoveAxes {
    const sum: MoveAxes = { forward: 0, strafe: 0 };
    if (!this.enabled) return sum;
    for (const source of this.sources) {
      const axes = source.moveAxes();
      sum.forward = clampAxis(sum.forward + axes.forward);
      sum.strafe = clampAxis(sum.strafe + axes.strafe);
    }
    return sum;
  }

  consumeLook(): LookDelta {
    const sum: LookDelta = { yaw: 0, pitch: 0 };
    // Se vacían siempre, para que al volver de la pausa la cámara no salte.
    for (const source of this.sources) {
      const look = source.consumeLook();
      if (!this.enabled) continue;
      sum.yaw += look.yaw;
      sum.pitch += look.pitch;
    }
    return sum;
  }

  endFrame(): void {
    for (const source of this.sources) source.endFrame();
  }
}
