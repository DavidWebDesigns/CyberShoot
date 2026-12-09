import { describe, expect, it } from 'vitest';
import { Block, BLOCK_STOPS_BULLETS } from './blocks';
import { HEADSHOT_MULT, HITBOX_MARGIN_M, PLAYER_HP, SOLDIER_BODY, SPEED_RUN, VOXEL_SIZE_M } from './constants';
import { fireShot, soldierHitboxes, type HitTarget } from './hitscan';
import { rayAabb, rayObb, raycastVoxels } from './raycast';
import { damageAt, PRIMARY_WEAPONS, recoilKick, spreadDeg, WEAPONS, type SpreadContext } from './weapons';
import { VoxelGrid } from './voxelGrid';

const V = VOXEL_SIZE_M;
const STILL: SpreadContext = { speedMS: 0, onGround: true, crouching: false, aim: 0, bloomDeg: 0 };

describe('tabla de armas', () => {
  it('coincide con docs/constantes.md', () => {
    const table = Object.values(WEAPONS).map((w) => [w.id, w.damage, w.pellets, w.fireRate, w.magazine, w.reloadS]);
    expect(table).toEqual([
      ['pistol', 25, 1, 4, 12, 1.5],
      ['smg', 20, 1, 12, 30, 2],
      ['rifle', 30, 1, 9, 30, 2.5],
      ['shotgun', 8, 10, 1.2, 6, 3],
      ['sniper', 90, 1, 0.8, 5, 3.5],
    ]);
    expect(PRIMARY_WEAPONS).toEqual(['smg', 'rifle', 'shotgun', 'sniper']);
  });

  it('el daño baja con la distancia y la cabeza multiplica', () => {
    const rifle = WEAPONS.rifle;
    expect(damageAt(rifle, 5, false)).toBe(30);
    expect(damageAt(rifle, rifle.falloff.startM, false)).toBe(30);
    expect(damageAt(rifle, 55, false)).toBe(Math.round(30 * (1 + (rifle.falloff.minMult - 1) * 0.5)));
    expect(damageAt(rifle, 500, false)).toBe(Math.round(30 * rifle.falloff.minMult));
    expect(damageAt(rifle, 5, true)).toBe(Math.round(30 * HEADSHOT_MULT));
  });

  it('el francotirador mata de un tiro a la cabeza, pero no al cuerpo', () => {
    expect(damageAt(WEAPONS.sniper, 100, true)).toBeGreaterThanOrEqual(PLAYER_HP);
    expect(damageAt(WEAPONS.sniper, 10, false)).toBeLessThan(PLAYER_HP);
  });

  it('la escopeta de cerca hace mucho y de lejos casi nada', () => {
    const shotgun = WEAPONS.shotgun;
    expect(damageAt(shotgun, 3, false) * shotgun.pellets).toBe(80);
    expect(damageAt(shotgun, 40, false) * shotgun.pellets).toBeLessThan(25);
  });

  it('moverse, saltar y disparar seguido abren la dispersión; agacharse y apuntar la cierran', () => {
    const rifle = WEAPONS.rifle;
    const still = spreadDeg(rifle, STILL);
    expect(spreadDeg(rifle, { ...STILL, speedMS: SPEED_RUN })).toBeGreaterThan(still);
    expect(spreadDeg(rifle, { ...STILL, onGround: false })).toBeGreaterThan(still);
    expect(spreadDeg(rifle, { ...STILL, bloomDeg: 1 })).toBeGreaterThan(still);
    expect(spreadDeg(rifle, { ...STILL, crouching: true })).toBeLessThan(still);
    expect(spreadDeg(rifle, { ...STILL, aim: 1 })).toBeLessThan(still);
    // La SMG es buena corriendo: corriendo abre menos que el rifle.
    const smgRun = spreadDeg(WEAPONS.smg, { ...STILL, speedMS: SPEED_RUN }) - spreadDeg(WEAPONS.smg, STILL);
    expect(smgRun).toBeLessThan(spreadDeg(rifle, { ...STILL, speedMS: SPEED_RUN }) - still);
    // El francotirador: impreciso desde la cadera, exacto con el visor y quieto.
    expect(spreadDeg(WEAPONS.sniper, STILL)).toBeGreaterThan(3);
    expect(spreadDeg(WEAPONS.sniper, { ...STILL, aim: 1 })).toBeLessThan(0.1);
  });

  it('el retroceso sigue un patrón fijo: sube y después oscila', () => {
    const rifle = WEAPONS.rifle;
    const kicks = Array.from({ length: 30 }, (_, i) => recoilKick(rifle, i));
    expect(kicks).toEqual(Array.from({ length: 30 }, (_, i) => recoilKick(rifle, i)));
    expect(kicks[0]!.pitchDeg).toBe(rifle.recoil.kickDeg);
    expect(kicks[20]!.pitchDeg).toBeCloseTo(rifle.recoil.kickDeg * rifle.recoil.settleMult);
    const yaws = kicks.map((k) => k.yawDeg);
    expect(Math.max(...yaws)).toBeGreaterThan(0);
    expect(Math.min(...yaws)).toBeLessThan(0);
  });
});

describe('rayos', () => {
  const world = new VoxelGrid(64, 32, 64);
  world.fill(0, 0, 0, 64, 4, 64, Block.CONCRETE_DARK); // piso a 2 m
  world.fill(40, 4, 0, 42, 20, 64, Block.CONCRETE_MID); // pared en x = 20 m
  world.fill(30, 4, 0, 31, 20, 64, Block.FENCE); // reja en x = 15 m (deja pasar balas)

  it('la bala atraviesa la reja y se detiene en la pared', () => {
    const hit = raycastVoxels(world, { ox: 5, oy: 3, oz: 10, dx: 1, dy: 0, dz: 0 }, 100, BLOCK_STOPS_BULLETS);
    expect(hit).not.toBeNull();
    expect(hit!.distanceM).toBeCloseTo(15);
    expect([hit!.x, hit!.nx]).toEqual([40, -1]);
  });

  it('pega en el piso mirando hacia abajo, y no pega nada si sale del mapa', () => {
    const down = raycastVoxels(world, { ox: 5, oy: 3, oz: 10, dx: 0, dy: -1, dz: 0 }, 100, BLOCK_STOPS_BULLETS);
    expect(down!.distanceM).toBeCloseTo(1);
    expect(down!.ny).toBe(1);
    const out = raycastVoxels(world, { ox: 5, oy: 3, oz: 10, dx: -1, dy: 0, dz: 0 }, 100, BLOCK_STOPS_BULLETS);
    expect(out).toBeNull();
  });

  it('distancia de entrada a una caja', () => {
    const box = { minX: 9, minY: 0, minZ: -1, maxX: 10, maxY: 2, maxZ: 1 };
    expect(rayAabb({ ox: 0, oy: 1, oz: 0, dx: 1, dy: 0, dz: 0 }, box)).toBeCloseTo(9);
    expect(rayAabb({ ox: 0, oy: 3, oz: 0, dx: 1, dy: 0, dz: 0 }, box)).toBeNull();
    expect(rayAabb({ ox: 0, oy: 1, oz: 0, dx: 1, dy: 0, dz: 0 }, box, 5)).toBeNull();
  });
});

describe('disparo hitscan', () => {
  const world = new VoxelGrid(256, 32, 64);
  world.fill(0, 0, 0, 256, 4, 64, Block.CONCRETE_DARK); // piso a 2 m
  const FLOOR_M = 4 * V;
  const EYE = FLOOR_M + 1.6;
  /** Muñeco con los pies en el piso, en (x, 10), mirando hacia el que dispara (oeste). */
  const WEST = Math.PI / 2;
  const NORTH = Math.PI;
  const dummy = (id: number, x: number, crouching = false, yaw = WEST): HitTarget => ({ id, ...soldierHitboxes(x, FLOOR_M, 10, yaw, crouching) });
  /** Tiro horizontal a la altura `h` (m sobre el piso) y corrido `side` metros en z. */
  const level = (h: number, side = 0) => ({ ox: 2, oy: FLOOR_M + h, oz: 10 + side, dx: 1, dy: 0, dz: 0 });
  const shoot = (ray: ReturnType<typeof level>, target: HitTarget) =>
    fireShot(world, { ray, weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [target])[0]!.target;
  const aim = (x: number, y: number) => ({ ox: 2, oy: EYE, oz: 10, dx: x, dy: y, dz: 0 });
  const unit = (x: number, y: number) => {
    const len = Math.hypot(x, y);
    return aim(x / len, y / len);
  };

  it('a la cabeza es headshot y al pecho es cuerpo', () => {
    const target = dummy(7, 12);
    const head = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [target]);
    expect(head[0]!.target).toEqual({ id: 7, part: 'head', damage: 75 });
    const chest = fireShot(world, { ray: unit(10, -0.5), weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [target]);
    expect(chest[0]!.target).toEqual({ id: 7, part: 'body', damage: 30 });
  });

  it('agachado, la cabeza baja: el mismo tiro le pasa por encima', () => {
    const target = dummy(1, 12, true);
    const shot = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [target]);
    expect(shot[0]!.target).toBeNull();
  });

  it('la pared tapa al que está detrás y el primero tapa al segundo', () => {
    const walled = new VoxelGrid(256, 32, 64);
    walled.fill(0, 0, 0, 256, 4, 64, Block.CONCRETE_DARK);
    walled.fill(16, 4, 0, 17, 20, 64, Block.CONCRETE_MID); // pared en x = 8 m
    const behind = fireShot(walled, { ray: aim(1, 0), weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [dummy(1, 12)]);
    expect(behind[0]!.target).toBeNull();
    expect(behind[0]!.wall).not.toBeNull();
    const both = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.rifle, spreadDeg: 0, seed: 1 }, [dummy(2, 20), dummy(1, 12)]);
    expect(both[0]!.target!.id).toBe(1);
  });

  it('la dispersión es la misma con la misma semilla y queda dentro del cono', () => {
    const a = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.smg, spreadDeg: 3, seed: 42 }, []);
    const b = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.smg, spreadDeg: 3, seed: 42 }, []);
    const c = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.smg, spreadDeg: 3, seed: 43 }, []);
    expect(a).toEqual(b);
    expect(a[0]!.dy).not.toBe(c[0]!.dy);
    for (let seed = 0; seed < 200; seed++) {
      const [bullet] = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.smg, spreadDeg: 3, seed }, []);
      const angle = (Math.acos(Math.min(1, bullet!.dx)) * 180) / Math.PI;
      expect(angle).toBeLessThanOrEqual(3 + 1e-6);
    }
  });

  it('las hitboxes van apenas sobre el modelo: cada pieza, sin huecos de más', () => {
    const target = dummy(1, 12);
    // Torso, piernas, brazo y cabeza pegan; entre las piernas, al lado de la cabeza y más allá del brazo, no.
    expect(shoot(level(1.24), target)?.part).toBe('body');
    expect(shoot(level(0.4, 0.12), target)?.part).toBe('body');
    expect(shoot(level(1.2, 0.36), target)?.part).toBe('body');
    expect(shoot(level(1.65, 0.1), target)?.part).toBe('head');
    expect(shoot(level(0.4), target)).toBeNull();
    expect(shoot(level(1.65, 0.12 + HITBOX_MARGIN_M + 0.02), target)).toBeNull();
    expect(shoot(level(1.2, 0.5), target)).toBeNull();
    expect(shoot(level(1.8 + 0.01), target)).toBeNull();
  });

  it('las hitboxes giran con el personaje', () => {
    // De frente el torso mide 0.5 m de ancho; de costado, 0.28 m.
    expect(shoot(level(1.3, 0.2), dummy(1, 12, false, WEST))?.part).toBe('body');
    expect(shoot(level(1.3, 0.2), dummy(1, 12, false, NORTH))).toBeNull();
  });

  it('cada hitbox es su pieza del modelo más el margen', () => {
    const { boxes } = soldierHitboxes(0, 0, 0, 0, false);
    expect(boxes).toHaveLength(SOLDIER_BODY.length);
    SOLDIER_BODY.forEach((piece, i) => {
      const { box, part } = boxes[i]!;
      expect(part).toBe(piece.part);
      expect([box.cx, box.cy, box.cz]).toEqual(piece.at);
      expect([box.hx * 2, box.hy * 2, box.hz * 2].map((v) => +v.toFixed(6))).toEqual(piece.size.map((v) => +(v + 2 * HITBOX_MARGIN_M).toFixed(6)));
    });
    // Un rayo contra una caja girada 90°: el ancho y el fondo se intercambian.
    const turned = soldierHitboxes(0, 0, 0, Math.PI / 2, false).boxes.find((b) => b.part === 'head')!.box;
    const ray = { ox: -5, oy: 1.65, oz: 0, dx: 1, dy: 0, dz: 0 };
    expect(rayObb(ray, turned)).toBeCloseTo(5 - 0.13 - HITBOX_MARGIN_M);
  });

  it('la escopeta dispara 10 perdigones; de cerca casi todos pegan, de lejos pocos', () => {
    const near = fireShot(world, { ray: unit(10, -1.5), weapon: WEAPONS.shotgun, spreadDeg: 0, seed: 5 }, [dummy(1, 5)]);
    expect(near).toHaveLength(10);
    const nearHits = near.filter((p) => p.target).length;
    expect(nearHits).toBeGreaterThanOrEqual(8);
    const far = fireShot(world, { ray: unit(1, -0.03), weapon: WEAPONS.shotgun, spreadDeg: 0, seed: 5 }, [dummy(1, 32)]);
    const farDamage = far.reduce((sum, p) => sum + (p.target?.damage ?? 0), 0);
    expect(farDamage).toBeLessThan(20);
  });

  it('no pega más allá del alcance del arma', () => {
    const shot = fireShot(world, { ray: aim(1, 0), weapon: WEAPONS.shotgun, spreadDeg: 0, seed: 1 }, [dummy(1, 2 + WEAPONS.shotgun.rangeM + 5)]);
    expect(shot.every((p) => p.target === null)).toBe(true);
  });
});
