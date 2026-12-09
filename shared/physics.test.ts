import { describe, expect, it } from 'vitest';
import { Block } from './blocks';
import {
  COYOTE_TIME_S,
  JUMP_BUFFER_S,
  JUMP_HEIGHT_M,
  PHYSICS_HZ,
  PLAYER_CROUCH_HEIGHT_M,
  PLAYER_WIDTH_M,
  SPEED_CROUCH,
  SPEED_RUN,
  SPEED_WALK,
  VOXEL_SIZE_M,
  WATER_FLOAT_DEPTH_M,
  WATER_SPEED_FACTOR,
} from './constants';
import { bodyHeightM, createBody, spawnBody, stepBody, type MoveInput, type PlayerBody, type StepEvents } from './physics';
import { Random } from './random';
import { VoxelGrid } from './voxelGrid';

const V = VOXEL_SIZE_M;
/** Piso del mundo de prueba: voxeles y < 4, superficie a 2 m. */
const FLOOR = 4;
const FLOOR_M = FLOOR * V;

function flatWorld(): VoxelGrid {
  const grid = new VoxelGrid(64, 32, 64);
  grid.fill(0, 0, 0, 64, FLOOR, 64, Block.CONCRETE_DARK);
  return grid;
}

const IDLE: MoveInput = { forward: 0, strafe: 0, yaw: 0, jump: false, crouch: false, walk: false };

function run(body: PlayerBody, world: VoxelGrid, seconds: number, input: Partial<MoveInput> = {}): StepEvents[] {
  const events: StepEvents[] = [];
  for (let i = 0; i < Math.round(seconds * PHYSICS_HZ); i++) events.push(stepBody(body, { ...IDLE, ...input }, world));
  return events;
}

describe('física del jugador', () => {
  it('cae por gravedad, aterriza en el piso y reporta la altura de la caída', () => {
    const world = flatWorld();
    const body = createBody(16, FLOOR_M + 3, 16);
    const events = run(body, world, 2);
    expect(body.y).toBeCloseTo(FLOOR_M, 6);
    expect(body.onGround).toBe(true);
    const landing = events.find((e) => e.landed);
    expect(landing?.fallM).toBeCloseTo(3, 1);
    expect(landing?.intoWater).toBe(false);
  });

  it('corre, camina y se agacha a la velocidad de las constantes, hacia donde mira', () => {
    for (const [input, speed] of [
      [{}, SPEED_RUN],
      [{ walk: true }, SPEED_WALK],
      [{ crouch: true }, SPEED_CROUCH],
    ] as const) {
      const world = flatWorld();
      const body = spawnBody(world, 16, FLOOR_M, 30);
      run(body, world, 0.5, { forward: 1, ...input });
      expect(Math.hypot(body.vx, body.vz)).toBeCloseTo(speed, 5);
      expect(body.vz).toBeLessThan(0); // yaw 0 = mirar hacia -z
    }
    // Mirando a la izquierda (yaw = 90°) avanza hacia -x; diagonal no es más rápido.
    const world = flatWorld();
    const body = spawnBody(world, 16, FLOOR_M, 16);
    run(body, world, 0.5, { forward: 1, strafe: 1, yaw: Math.PI / 2 });
    expect(Math.hypot(body.vx, body.vz)).toBeCloseTo(SPEED_RUN, 5);
    expect(body.vx).toBeLessThan(0);
  });

  it('choca contra una pared y no la atraviesa', () => {
    const world = flatWorld();
    world.fill(0, FLOOR, 20, 64, FLOOR + 6, 21, Block.CONCRETE_MID); // pared en z = 10–10.5 m
    const body = spawnBody(world, 16, FLOOR_M, 14);
    run(body, world, 3, { forward: 1 });
    expect(body.z).toBeCloseTo(21 * V + PLAYER_WIDTH_M / 2, 5);
    expect(body.vz).toBe(0);
  });

  it('sube solo un escalón de 1 voxel, pero no uno de 2', () => {
    const world = flatWorld();
    world.fill(0, FLOOR, 0, 30, FLOOR + 1, 20, Block.CRATE); // escalón bajo (x < 15 m)
    world.fill(34, FLOOR, 0, 64, FLOOR + 2, 20, Block.CRATE); // escalón doble (x > 17 m)
    const low = spawnBody(world, 8, FLOOR_M, 14);
    const lowEvents = run(low, world, 2, { forward: 1 });
    expect(low.y).toBeCloseTo(FLOOR_M + V, 5);
    expect(low.z).toBeLessThan(5);
    expect(lowEvents.some((e) => e.steppedUpM > 0)).toBe(true);

    const high = spawnBody(world, 24, FLOOR_M, 14);
    run(high, world, 2, { forward: 1 });
    expect(high.y).toBeCloseTo(FLOOR_M, 5);
    expect(high.z).toBeCloseTo(20 * V + PLAYER_WIDTH_M / 2, 5);
  });

  it('el salto llega a JUMP_HEIGHT_M y alcanza para subir a una caja de 2 voxeles', () => {
    const world = flatWorld();
    const body = spawnBody(world, 16, FLOOR_M, 16);
    let top = body.y;
    for (let i = 0; i < PHYSICS_HZ; i++) {
      stepBody(body, { ...IDLE, jump: i === 0 }, world);
      top = Math.max(top, body.y);
    }
    expect(top - FLOOR_M).toBeGreaterThan(JUMP_HEIGHT_M - 0.05);
    expect(top - FLOOR_M).toBeLessThan(JUMP_HEIGHT_M + 0.01);

    world.fill(0, FLOOR, 0, 64, FLOOR + 2, 20, Block.CRATE);
    const climber = spawnBody(world, 16, FLOOR_M, 11);
    run(climber, world, 0.8, { forward: 1, jump: true });
    run(climber, world, 1.5);
    expect(climber.y).toBeCloseTo(FLOOR_M + 2 * V, 5);
  });

  it('salta poco después de dejar un borde, pero no mucho después', () => {
    for (const [delayS, jumps] of [
      [COYOTE_TIME_S * 0.5, true],
      [COYOTE_TIME_S * 3, false],
    ] as const) {
      const world = flatWorld();
      world.fill(0, FLOOR, 0, 64, FLOOR + 12, 20, Block.CRATE); // plataforma de 6 m (z < 10 m)
      const body = spawnBody(world, 16, (FLOOR + 12) * V, 9);
      // Camina hacia +z, cae por el borde y aprieta el salto `delayS` después de dejar de estar apoyado.
      let airborne = 0;
      let jumped = false;
      for (let i = 0; i < 2 * PHYSICS_HZ; i++) {
        if (!body.onGround) airborne += 1 / PHYSICS_HZ;
        stepBody(body, { ...IDLE, forward: -1, jump: airborne > 0 && airborne >= delayS }, world);
        if (body.vy > 0) {
          jumped = true;
          break;
        }
        if (airborne > 0 && body.onGround) break; // aterrizó abajo sin saltar
      }
      expect(jumped).toBe(jumps);
    }
  });

  it('un salto apretado justo antes de aterrizar sale al tocar el piso', () => {
    const world = flatWorld();
    const body = createBody(16, FLOOR_M + 1, 16);
    // Cae; aprieta y suelta el salto un poco antes de tocar el piso.
    let pressedAt = -1;
    for (let i = 0; i < PHYSICS_HZ; i++) {
      const timeToGround = (body.y - FLOOR_M) / Math.max(0.01, -body.vy);
      const press = pressedAt < 0 && body.vy < 0 && timeToGround < JUMP_BUFFER_S * 0.6;
      if (press) pressedAt = i;
      stepBody(body, { ...IDLE, jump: press }, world);
      if (pressedAt >= 0 && body.vy > 0) break;
    }
    expect(pressedAt).toBeGreaterThanOrEqual(0);
    expect(body.vy).toBeGreaterThan(0);
  });

  it('en el agua no se puede saltar', () => {
    const world = flatWorld();
    world.fill(0, FLOOR, 0, 64, FLOOR + 1, 64, Block.WATER); // agua a los tobillos
    const body = spawnBody(world, 16, FLOOR_M, 16);
    run(body, world, 1, { jump: true });
    expect(body.y).toBeCloseTo(FLOOR_M, 5);
    expect(body.inWater).toBe(true);
  });

  it('agachado mide 1.2 m y no se para bajo un techo bajo', () => {
    const world = flatWorld();
    world.fill(0, FLOOR + 3, 0, 64, FLOOR + 4, 20, Block.METAL); // techo a 1.5 m sobre el piso (z < 10 m)
    const body = spawnBody(world, 16, FLOOR_M, 14);
    run(body, world, 0.2, { crouch: true });
    expect(bodyHeightM(body)).toBe(PLAYER_CROUCH_HEIGHT_M);
    run(body, world, 4, { crouch: true, forward: 1 }); // se mete bajo el techo
    expect(body.z).toBeLessThan(8);
    run(body, world, 0.5); // suelta Ctrl: no hay lugar para pararse
    expect(body.crouching).toBe(true);
    run(body, world, 3, { forward: -1 }); // sale de abajo del techo y se para
    expect(body.crouching).toBe(false);
  });

  it('no sale del mapa por los costados', () => {
    const world = flatWorld();
    const body = spawnBody(world, 2, FLOOR_M, 16);
    run(body, world, 2, { forward: 1, yaw: Math.PI / 2 });
    expect(body.x).toBeCloseTo(PLAYER_WIDTH_M / 2, 5);
  });

  it('en el agua flota con los ojos afuera, va al 50 % y se sumerge con Ctrl', () => {
    const world = flatWorld();
    world.fill(10, 1, 10, 54, FLOOR + 6, 54, Block.AIR); // pileta: fondo en y = 1, borde a y = 10
    world.fill(10, 1, 10, 54, FLOOR + 3, 54, Block.WATER); // agua de y = 1 a 6 (3 m)
    const body = createBody(16, FLOOR_M + 6, 16);
    const events = run(body, world, 3);
    const splash = events.find((e) => e.landed);
    expect(splash?.intoWater).toBe(true);
    expect(body.swimming).toBe(true);
    expect(body.waterDepthM).toBeCloseTo(WATER_FLOAT_DEPTH_M, 1);
    expect(body.headUnderwater).toBe(false);

    const floatY = body.y;
    run(body, world, 1, { jump: true });
    expect(body.y).toBeCloseTo(floatY, 1);

    run(body, world, 1, { forward: 1 });
    expect(Math.hypot(body.vx, body.vz)).toBeCloseTo(SPEED_RUN * WATER_SPEED_FACTOR, 1);

    run(body, world, 2, { crouch: true });
    expect(body.headUnderwater).toBe(true);
    expect(body.y).toBeLessThan(1.2);

    run(body, world, 3);
    expect(body.headUnderwater).toBe(false);
  });

  it('sale del agua por una orilla baja, pero no trepa una pared alta', () => {
    const world = flatWorld();
    world.fill(0, 1, 0, 64, FLOOR + 3, 64, Block.CONCRETE_DARK); // suelo a y = 7 (3.5 m)
    world.fill(10, 1, 10, 54, FLOOR + 3, 54, Block.AIR);
    world.fill(10, 1, 10, 54, FLOOR + 3, 54, Block.WATER); // la superficie del agua queda al ras del suelo
    world.fill(54, FLOOR + 3, 0, 64, FLOOR + 10, 64, Block.CONCRETE_MID); // pared alta al este
    const exit = createBody(12, 3, 16);
    run(exit, world, 3);
    run(exit, world, 4, { forward: 1, yaw: Math.PI / 2 }); // nada hacia -x, a la orilla baja
    expect(exit.inWater).toBe(false);
    expect(exit.y).toBeCloseTo((FLOOR + 3) * V, 5);

    const wall = createBody(24, 3, 16);
    run(wall, world, 3);
    run(wall, world, 4, { forward: 1, yaw: -Math.PI / 2 }); // nada hacia +x, a la pared alta
    expect(wall.swimming).toBe(true);
  });

  it('trepa una escalera de mano hasta arriba', () => {
    const world = flatWorld();
    world.fill(0, FLOOR, 0, 64, FLOOR + 10, 20, Block.CONCRETE_MID); // bloque de 5 m (z < 10 m)
    world.fill(30, FLOOR, 20, 32, FLOOR + 10, 21, Block.LADDER); // escalera pegada a su cara norte
    const body = spawnBody(world, 15.5, FLOOR_M, 11);
    run(body, world, 5, { forward: 1 });
    expect(body.y).toBeCloseTo((FLOOR + 10) * V, 5);
    expect(body.z).toBeLessThan(10);
    expect(body.onGround).toBe(true);
  });

  it('es determinista: la misma entrada da exactamente el mismo resultado', () => {
    const world = flatWorld();
    world.fill(20, FLOOR, 20, 30, FLOOR + 1, 30, Block.CRATE);
    world.fill(40, FLOOR, 10, 44, FLOOR + 2, 50, Block.CRATE);
    const a = spawnBody(world, 16, FLOOR_M, 16);
    const b = spawnBody(world, 16, FLOOR_M, 16);
    const rng = new Random(99);
    for (let i = 0; i < 600; i++) {
      const input: MoveInput = {
        forward: rng.range(-1, 1),
        strafe: rng.range(-1, 1),
        yaw: rng.range(-Math.PI, Math.PI),
        jump: rng.chance(0.1),
        crouch: rng.chance(0.2),
        walk: rng.chance(0.3),
      };
      stepBody(a, input, world);
      stepBody(b, input, world);
    }
    expect(a).toEqual(b);
  });
});
