import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import {
  AIM_ASSIST_CONE_DEG,
  AIM_ASSIST_SLOWDOWN,
  JOYSTICK_RADIUS_PX,
  TOUCH_BUTTON_PX,
  TOUCH_FIRE_PX,
  TOUCH_FREE_CENTER,
} from '@cybershoot/shared/constants';
import { soldierHitboxes, type HitTarget } from '@cybershoot/shared/hitscan';
import type { Ray } from '@cybershoot/shared/raycast';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { aimSlowdown, onTarget } from './aimAssist';
import { followStick, stickState } from './joystick';
import { TOUCH_COLUMN_HEIGHT, TOUCH_GAP_PX, touchLayout } from './touchLayout';

describe('joystick flotante', () => {
  it('poco = caminar en silencio, al borde = velocidad normal, y quieto en la zona muerta', () => {
    expect(stickState(2, -3)).toEqual({ forward: 0, strafe: 0, walk: false });
    expect(stickState(0, -JOYSTICK_RADIUS_PX * 0.5)).toEqual({ forward: 1, strafe: 0, walk: true });
    expect(stickState(JOYSTICK_RADIUS_PX, 0)).toEqual({ forward: 0, strafe: 1, walk: false });
  });

  it('en diagonal no se va más rápido', () => {
    const s = stickState(40, 40);
    expect(Math.hypot(s.forward, s.strafe)).toBeCloseTo(1, 9);
    expect(s.forward).toBeLessThan(0);
  });

  it('si el pulgar se pasa del borde, el centro lo sigue', () => {
    expect(followStick(100, 100, 100 + JOYSTICK_RADIUS_PX, 100)).toEqual({ x: 100, y: 100 });
    expect(followStick(100, 100, 130 + JOYSTICK_RADIUS_PX, 100)).toEqual({ x: 130, y: 100 });
  });
});

describe('distribución de los botones', () => {
  // Acostados, en px CSS. Con las barras del navegador puestas: Android pequeño y común, iPhone SE
  // y 15 Pro. En pantalla completa: los mismos, un Galaxy S23 Ultra y un iPad.
  const screens: [number, number][] = [
    [640, 280], [740, 284], [667, 331], [734, 343],
    [640, 360], [740, 360], [667, 375], [852, 393], [915, 412], [1024, 768],
  ];
  const { b, f, g } = { b: TOUCH_BUTTON_PX, f: TOUCH_FIRE_PX, g: TOUCH_GAP_PX };
  /** Centro (desde la esquina de abajo a la derecha, sin el margen) y radio de cada botón de combate. */
  const buttons: [x: number, y: number, r: number][] = [
    [f / 2, f / 2, f / 2],
    ...[0, 1].map((i): [number, number, number] => [f + g + i * (b + g) + b / 2, b / 2, b / 2]),
    ...[0, 1].flatMap((row) => [0, 1, 2].map((i): [number, number, number] => [i * (b + g) + b / 2, f + g + row * (b + g) + b / 2, b / 2])),
  ];

  it('en cualquier pantalla acostada caben sin encogerse y dejan libre el centro', () => {
    for (const [w, h] of screens) {
      const { scale, edge } = touchLayout(w, h, 1);
      expect(TOUCH_BUTTON_PX * scale, `${w}×${h}`).toBeGreaterThanOrEqual(56);
      expect(TOUCH_COLUMN_HEIGHT * scale + 2 * edge, `${w}×${h}`).toBeLessThanOrEqual(h);
      for (const [x, y, r] of buttons) {
        const toCenter = Math.hypot(w / 2 - edge - x * scale, h / 2 - edge - y * scale);
        expect(toCenter - r * scale, `${w}×${h} botón en ${x}, ${y}`).toBeGreaterThanOrEqual((h * TOUCH_FREE_CENTER) / 2);
      }
    }
  });

  it('el tamaño pedido en Ajustes se respeta solo hasta donde cabe', () => {
    expect(touchLayout(1024, 768, 1.5).scale).toBeGreaterThan(1);
    expect(touchLayout(740, 300, 1.5).scale).toBeLessThan(1.1);
    expect(touchLayout(480, 200, 1).scale).toBeGreaterThanOrEqual(0.75);
  });
});

describe('ayudas de puntería', () => {
  const world = new VoxelGrid(64, 16, 64);
  const enemy: HitTarget = { id: 1, ...soldierHitboxes(16, 0, 6, 0, false) };
  /** Mira desde (16, 1.2, 26), a 20 m del enemigo, girada `deg` grados a la derecha. */
  const aim = (deg: number): Ray => {
    const a = (deg * Math.PI) / 180;
    return { ox: 16, oy: 1.2, oz: 26, dx: Math.sin(a), dy: 0, dz: -Math.cos(a) };
  };

  it('frena encima de un enemigo, menos en el borde y nada lejos de él', () => {
    expect(aimSlowdown(world, aim(0), [enemy])).toBeCloseTo(AIM_ASSIST_SLOWDOWN, 6);
    const near = aimSlowdown(world, aim(AIM_ASSIST_CONE_DEG * 0.9), [enemy]);
    expect(near).toBeGreaterThan(AIM_ASSIST_SLOWDOWN);
    expect(near).toBeLessThan(1);
    expect(aimSlowdown(world, aim(15), [enemy])).toBe(1);
    expect(aimSlowdown(world, aim(180), [enemy])).toBe(1);
  });

  it('ni frena ni dispara sola a través de una pared o del humo', () => {
    const wall = new VoxelGrid(64, 16, 64);
    wall.fill(0, 0, 32, 64, 16, 33, Block.CONCRETE_DARK);
    expect(onTarget(world, aim(0), [enemy], 100)).toBe(true);
    expect(onTarget(world, aim(15), [enemy], 100)).toBe(false);
    expect(onTarget(world, aim(0), [enemy], 10)).toBe(false);
    expect(onTarget(wall, aim(0), [enemy], 100)).toBe(false);
    expect(aimSlowdown(wall, aim(0), [enemy])).toBe(1);
    const smoke = (): boolean => true;
    expect(onTarget(world, aim(0), [enemy], 100, smoke)).toBe(false);
    expect(aimSlowdown(world, aim(0), [enemy], smoke)).toBe(1);
  });
});
