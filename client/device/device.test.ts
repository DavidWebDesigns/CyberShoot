import { describe, expect, it } from 'vitest';
import { detectDevice, resolveDevice, type DeviceSignals } from './device';
import { mobileFov } from './screen';

const phone: DeviceSignals = { touchPoints: 5, coarsePointer: true, mobileAgent: true, shortSidePx: 390 };
const tablet: DeviceSignals = { touchPoints: 5, coarsePointer: true, mobileAgent: false, shortSidePx: 1024 };
const desktop: DeviceSignals = { touchPoints: 0, coarsePointer: false, mobileAgent: false, shortSidePx: 1080 };

describe('detección del dispositivo', () => {
  it('celulares y tabletas van en móvil; un PC, no', () => {
    expect(detectDevice(phone)).toBe('mobile');
    expect(detectDevice(tablet)).toBe('mobile');
    expect(detectDevice(desktop)).toBe('pc');
  });

  it('un portátil con pantalla táctil y mouse, o un televisor táctil, siguen siendo PC', () => {
    expect(detectDevice({ ...desktop, touchPoints: 10 })).toBe('pc');
    expect(detectDevice({ ...tablet, shortSidePx: 2160 })).toBe('pc');
  });

  it('lo que se fuerza en Ajustes le gana a la detección', () => {
    expect(resolveDevice('auto', phone)).toBe('mobile');
    expect(resolveDevice('pc', phone)).toBe('pc');
    expect(resolveDevice('mobile', desktop)).toBe('mobile');
  });
});

describe('campo de visión en pantallas anchas', () => {
  /** Lo que se ve hacia los lados (°) con ese campo de visión vertical. */
  const horizontal = (fov: number, aspect: number): number => (Math.atan(Math.tan((fov * Math.PI) / 360) * aspect) * 360) / Math.PI;

  it('hasta 16:9 es el elegido; más ancho, se acerca y conserva lo que se ve a los lados', () => {
    expect(mobileFov(75, 4 / 3)).toBe(75);
    expect(mobileFov(75, 16 / 9)).toBe(75);
    const fov = mobileFov(75, 740 / 300);
    expect(fov).toBeLessThan(60);
    expect(horizontal(fov, 740 / 300)).toBeCloseTo(horizontal(75, 16 / 9), 6);
  });
});
