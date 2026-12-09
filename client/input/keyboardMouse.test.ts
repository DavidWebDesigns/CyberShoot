import { describe, expect, it } from 'vitest';
import { EDGE_TURN_MARGIN, EDGE_TURN_RAD_S, edgeTurnRad } from './keyboardMouse';

describe('mirar sin captura del mouse', () => {
  it('en el centro la cámara no gira sola', () => {
    expect(edgeTurnRad(0.5, 1)).toBe(0);
    expect(edgeTurnRad(EDGE_TURN_MARGIN, 1)).toBe(0);
    expect(edgeTurnRad(1 - EDGE_TURN_MARGIN, 1)).toBe(0);
  });

  it('cerca del borde sigue girando hacia ese lado, más rápido cuanto más cerca', () => {
    expect(edgeTurnRad(1, 1)).toBeCloseTo(EDGE_TURN_RAD_S);
    expect(edgeTurnRad(0, 1)).toBeCloseTo(-EDGE_TURN_RAD_S);
    const half = edgeTurnRad(1 - EDGE_TURN_MARGIN / 2, 1);
    expect(half).toBeCloseTo(EDGE_TURN_RAD_S / 2);
    expect(edgeTurnRad(1, 0.5)).toBeCloseTo(EDGE_TURN_RAD_S / 2);
  });
});
