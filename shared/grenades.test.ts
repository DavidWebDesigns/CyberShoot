import { describe, expect, it } from 'vitest';
import { Block } from './blocks';
import { FLASH_BLIND_MAX_S, FLASH_NV_MULT, FLASH_RANGE_M, FRAG_WATER_MULT, PHYSICS_DT, STUN_FAR_M, STUN_MAX_S, STUN_MIN_S, VOXEL_SIZE_M } from './constants';
import {
  blastCenter,
  blastExposure,
  bodySamplePoints,
  cryoSpeedMult,
  flashBlindSeconds,
  fragDamage,
  launchGrenade,
  predictGrenadePath,
  Puddle,
  shouldDetonate,
  spreadPuddle,
  stepGrenade,
  stunSeconds,
  type GrenadeBody,
} from './grenades';
import { VoxelGrid } from './voxelGrid';
import { GRENADES } from './weapons';

// Granadas (fase 7): daño por distancia, paredes que protegen, física de rebote y el charco.

const V = VOXEL_SIZE_M;
// Mundo: 80 × 24 × 40 voxeles (40 × 12 × 20 m), piso hasta y = 4 (2 m). Una pared alta en x = 20 m,
// un escalón de 0.5 m hacia abajo en x 30–40 m y una pileta de agua de 1 m en z 15–20 m.
const FLOOR = 4;
const world = new VoxelGrid(80, 24, 40);
world.fill(0, 0, 0, 80, FLOOR, 40, Block.CONCRETE_DARK);
world.fill(40, FLOOR, 0, 42, FLOOR + 10, 30, Block.CONCRETE_DARK); // pared de 5 m
world.fill(60, FLOOR - 1, 0, 80, FLOOR, 30, Block.AIR); // escalón hacia abajo (0.5 m)
world.fill(0, FLOOR - 2, 30, 80, FLOOR, 40, Block.WATER); // pileta de 1 m de hondo
const floorY = FLOOR * V;

function run(g: GrenadeBody, seconds: number, sticky = false): void {
  for (let i = 0; i < seconds / PHYSICS_DT; i++) stepGrenade(g, world, sticky);
}

describe('daño de las granadas', () => {
  it('fragmentación: 100 en el centro, baja hasta 0 en el radio; bajo el agua la mitad', () => {
    expect(fragDamage(0, false)).toBe(GRENADES.frag.damage);
    expect(fragDamage(GRENADES.frag.radiusM / 2, false)).toBe(50);
    expect(fragDamage(GRENADES.frag.radiusM, false)).toBe(0);
    expect(fragDamage(GRENADES.frag.radiusM + 1, false)).toBe(0);
    expect(fragDamage(0, true)).toBe(GRENADES.frag.damage * FRAG_WATER_MULT);
    // Siempre baja al alejarse.
    for (let d = 0; d < 6; d += 0.5) expect(fragDamage(d + 0.5, false)).toBeLessThanOrEqual(fragDamage(d, false));
  });

  it('aturdido: STUN_MAX_S de cerca, STUN_MIN_S en STUN_FAR_M, nada más lejos', () => {
    expect(stunSeconds(1)).toBe(STUN_MAX_S);
    expect(stunSeconds(STUN_FAR_M)).toBeCloseTo(STUN_MIN_S, 6);
    expect(stunSeconds(STUN_FAR_M + 0.1)).toBe(0);
  });

  it('cegadora: de frente ciega de lleno, de espaldas casi nada, y con visión nocturna el doble', () => {
    expect(flashBlindSeconds(3, 1, false)).toBeCloseTo(FLASH_BLIND_MAX_S, 6);
    expect(flashBlindSeconds(3, -1, false)).toBeLessThan(0.1 * FLASH_BLIND_MAX_S);
    expect(flashBlindSeconds(3, 1, true)).toBeCloseTo(FLASH_BLIND_MAX_S * FLASH_NV_MULT, 6);
    expect(flashBlindSeconds(FLASH_RANGE_M, 1, false)).toBe(0);
  });

  it('criogénica: más lento cuanto más cerca (40 % al lado, 60 % en el borde)', () => {
    expect(cryoSpeedMult(0)).toBeCloseTo(0.4, 6);
    expect(cryoSpeedMult(GRENADES.cryo.radiusM)).toBeCloseTo(0.6, 6);
  });

  it('las paredes protegen: detrás de la pared no llega, al costado sí', () => {
    const center = blastCenter(world, { x: 19, y: floorY, z: 10 });
    // A 3 m, al otro lado de la pared (x = 20–21): tapado entero.
    const behind = bodySamplePoints(22, floorY, 10, false);
    expect(blastExposure(world, center, behind, 6)).toBeNull();
    // A 3 m, sin nada en medio.
    const open = bodySamplePoints(16, floorY, 10, false);
    const dist = blastExposure(world, center, open, 6)!;
    expect(dist).toBeGreaterThan(2.9);
    expect(dist).toBeLessThan(3.2);
    // Más lejos que el alcance: nada.
    expect(blastExposure(world, center, bodySamplePoints(10, floorY, 10, false), 6)).toBeNull();
  });
});

describe('física de la granada', () => {
  it('cae, rebota perdiendo energía y se queda quieta justo sobre el piso', () => {
    const g = launchGrenade([5, floorY + 1.6, 10], -Math.PI / 2, 0, false); // hacia +x
    let bounces = 0;
    let lastVy = 0;
    for (let i = 0; i < 4 / PHYSICS_DT; i++) {
      stepGrenade(g, world, false);
      if (lastVy < -2 && g.vy > 0) bounces++;
      lastVy = g.vy;
    }
    expect(bounces).toBeGreaterThanOrEqual(1);
    expect(g.resting).toBe(true);
    expect(g.y).toBeCloseTo(floorY, 6);
    // No atravesó la pared de x = 20 m.
    expect(g.x).toBeLessThan(20);
  });

  it('contra una pared rebota hacia atrás', () => {
    const g = launchGrenade([17, floorY + 1, 10], -Math.PI / 2, 0, false);
    run(g, 0.5);
    expect(g.impacted).toBe(true);
    expect(g.x).toBeLessThan(20);
    expect(g.vx).toBeLessThanOrEqual(0);
  });

  it('el sensor se pega en el primer impacto y no se mueve más', () => {
    const g = launchGrenade([17, floorY + 1, 10], -Math.PI / 2, 0, false);
    run(g, 0.5, true);
    expect(g.stuck).toBe(true);
    const x = g.x;
    run(g, 1, true);
    expect(g.x).toBe(x);
  });

  it('en el agua frena y se hunde hasta el fondo', () => {
    const g = launchGrenade([10, floorY + 0.5, 17.5], 0, -Math.PI / 2, true);
    run(g, 0.12);
    expect(g.inWater).toBe(true);
    const entry = Math.abs(g.vy);
    stepGrenade(g, world, false);
    expect(Math.abs(g.vy)).toBeLessThan(entry); // frena (en el agua no hay gravedad que la acelere)
    run(g, 3);
    expect(g.inWater).toBe(true);
    expect(g.resting).toBe(true);
    expect(g.y).toBeCloseTo((FLOOR - 2) * V, 6);
  });

  it('la venenosa se rompe al impactar; las demás esperan su mecha', () => {
    const g = launchGrenade([5, floorY + 1.6, 10], -Math.PI / 2, 0, false);
    let age = 0;
    while (!shouldDetonate(GRENADES.poison, g, age, null) && age < 5) {
      stepGrenade(g, world, false);
      age += PHYSICS_DT;
    }
    expect(g.impacted).toBe(true);
    expect(age).toBeLessThan(1);
    expect(shouldDetonate(GRENADES.frag, g, age, null)).toBe(false);
    expect(shouldDetonate(GRENADES.frag, g, GRENADES.frag.fuseS!, null)).toBe(true);
  });

  it('el arco predicho termina donde termina la granada simulada', () => {
    const start = launchGrenade([5, floorY + 1.6, 10], -Math.PI / 2, 0.3, false);
    const path = predictGrenadePath(world, 'frag', start, 5);
    const g = { ...start };
    run(g, GRENADES.frag.fuseS!);
    expect(path.end.x).toBeCloseTo(g.x, 3);
    expect(path.end.z).toBeCloseTo(g.z, 3);
  });
});

describe('charco de la venenosa', () => {
  it('se extiende por el piso hasta su radio y no sube por la pared', () => {
    const cells = spreadPuddle(world, { x: 19.5, y: floorY, z: 10 }, GRENADES.poison.radiusM);
    expect(cells.length).toBeGreaterThan(50);
    for (const c of cells) {
      expect(c.distM).toBeLessThanOrEqual(GRENADES.poison.radiusM);
      expect(c.x).toBeLessThan(40); // la pared empieza en x = 40 voxeles
      expect(c.y).toBe(FLOOR);
    }
    const puddle = new Puddle(cells);
    expect(puddle.touches(18, floorY, 10, 4)).toBe(true);
    expect(puddle.touches(18, floorY + 1, 10, 4)).toBe(false); // saltando por encima
    expect(puddle.touches(18, floorY, 10, 0.5)).toBe(false); // todavía no se extendió hasta ahí
  });

  it('baja por un escalón', () => {
    const cells = spreadPuddle(world, { x: 29.25, y: floorY, z: 10 }, GRENADES.poison.radiusM);
    expect(cells.some((c) => c.x >= 60 && c.y === FLOOR - 1)).toBe(true);
  });

  it('en el agua se diluye: no hay charco', () => {
    expect(spreadPuddle(world, { x: 10, y: (FLOOR - 2) * V, z: 17.5 }, 4)).toEqual([]);
    expect(spreadPuddle(world, { x: 10, y: floorY, z: 17.5 }, 4)).toEqual([]);
  });
});
