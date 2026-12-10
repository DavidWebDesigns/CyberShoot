import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import {
  INPUT_DRAIN_TICKS,
  INPUT_JITTER_STEPS,
  INPUT_QUEUE_MAX_STEPS,
  INTEREST_RADIUS_M,
  PHYSICS_HZ,
  PLAYER_COLOR_MIN_DISTANCE,
  RECONNECT_WINDOW_S,
  ROOM_EMPTY_TTL_S,
  ROOM_MAX_PLAYERS,
  SPEED_RUN,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
} from '@cybershoot/shared/constants';
import { colorDistance } from '@cybershoot/shared/identity';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { applyCommand, CommandButton, type InputCommand } from '@cybershoot/shared/playerCommand';
import type { ServerMessage, WelcomeMessage } from '@cybershoot/shared/protocol';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { Room, type PlayerLink } from './room';

const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;

// Mundo de prueba: 1000 × 16 × 64 voxeles con piso (y < 4) y una pared al este.
const SIZE = { x: 1000, y: 16, z: 64 };
const world = new VoxelGrid(SIZE.x, SIZE.y, SIZE.z);
world.fill(0, 0, 0, SIZE.x, 4, SIZE.z, Block.CONCRETE_DARK);
const testMap: MapDef = {
  id: 'test',
  name: 'Prueba',
  size: SIZE,
  groundLevel: 4,
  build: () => {},
  lights: [],
  darkZones: [],
  water: [],
  pointsOfInterest: [],
  beaconSigns: [],
  spawns: [
    { pos: { x: 20, y: 6, z: 32 }, yaw: -Math.PI / 2 },
    { pos: { x: 60, y: 6, z: 32 }, yaw: Math.PI / 2 },
  ],
  weaponSpawnPoints: [],
  medkitPoints: [],
};

class FakeLink implements PlayerLink {
  readonly messages: ServerMessage[] = [];
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (m.t === t) return m as Extract<ServerMessage, { t: T }>;
    }
    return undefined;
  }
}

function makeRoom(options: { practiceTools?: boolean } = {}): { room: Room; clock: { t: number } } {
  const clock = { t: 0 };
  let tokens = 0;
  const room = new Room({
    code: 'K7XQ2M',
    map: testMap,
    world,
    now: () => clock.t,
    newToken: () => (++tokens).toString(16).padStart(32, '0'),
    practiceTools: options.practiceTools ?? true,
  });
  return { room, clock };
}

function join(room: Room, name = 'Ana', color = '#00E5FF', token: string | null = null): { link: FakeLink; welcome: WelcomeMessage } {
  const link = new FakeLink();
  const result = room.join(link, { name, color, token });
  if (!result.ok) throw new Error(result.message);
  return { link, welcome: result.welcome };
}

let seq = 0;
function command(input: Partial<InputCommand> = {}): InputCommand {
  return { seq: ++seq, forward: 0, strafe: 0, yaw: 0, pitch: 0, buttons: 0, speedMult: 1, ...input };
}

describe('sala', () => {
  it('al entrar da la bienvenida, avisa a todos y aparece en el piso', () => {
    const { room } = makeRoom();
    const a = join(room, 'Ana');
    const b = join(room, 'Beto', '#FF2BD6');
    expect(a.welcome).toMatchObject({ playerId: 1, roomCode: 'K7XQ2M', name: 'Ana', resumed: false });
    expect(b.welcome.playerId).toBe(2);
    expect(a.link.last('lobby')?.players.map((p) => p.name)).toEqual(['Ana', 'Beto']);
    expect(room.host).toBe(1);
    room.step();
    const snap = a.link.last('snapshot')!;
    expect(snap.you.y).toBeCloseTo(4 * VOXEL_SIZE_M, 6);
    expect(snap.you.onGround).toBe(true);
    expect(snap.players.map((p) => p.id)).toEqual([2]);
    // El segundo aparece en el otro spawn (el más lejos del primero), mirando hacia el centro.
    expect(b.welcome.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('aplica los mismos comandos que el cliente y llega exactamente al mismo cuerpo', () => {
    const { room } = makeRoom();
    const a = join(room);
    room.step();
    let predicted = a.link.last('snapshot')!.you;
    const commands = Array.from({ length: 30 }, (_, i) =>
      command({ forward: 1, strafe: i % 3 === 0 ? 0.5 : 0, yaw: -Math.PI / 2 + i * 0.01, buttons: i === 5 ? CommandButton.jump : 0 }),
    );
    for (const c of commands) predicted = applyCommand(structuredClone(predicted), c, world).body;
    // Como un cliente real: 2 comandos por tick.
    for (let i = 0; i < commands.length; i += 2) {
      room.receiveInput(a.welcome.playerId, commands.slice(i, i + 2));
      room.step();
    }
    for (let i = 0; i < 5; i++) room.step();
    const snap = a.link.last('snapshot')!;
    expect(snap.ack).toBe(commands.at(-1)!.seq);
    expect(snap.you).toEqual(predicted);
  });

  it('gasta los comandos a ritmo parejo aunque lleguen a tirones', () => {
    const { room } = makeRoom();
    const a = join(room);
    const id = a.welcome.playerId;
    const applied: number[] = [];
    let lastAck = 0;
    for (let tick = 0; tick < 40; tick++) {
      // Llegan 4 comandos cada 2 ticks (lo mismo que 2 por tick, pero juntos).
      if (tick % 2 === 0) room.receiveInput(id, Array.from({ length: 4 }, () => command({ forward: 1 })));
      room.step();
      const ack = a.link.last('snapshot')!.ack;
      if (tick > 4) applied.push(ack - lastAck);
      lastAck = ack;
    }
    expect(new Set(applied)).toEqual(new Set([2]));
  });

  it('un atraso pasajero no lo acelera; una cola larga sostenida se vacía de a un paso extra', () => {
    const { room } = makeRoom();
    const a = join(room);
    const id = a.welcome.playerId;
    const applied: number[] = [];
    // Los seq siguen de las pruebas anteriores: el primer comando de esta define el punto de partida.
    let lastAck = seq;
    const step = (arrivals: number): void => {
      if (arrivals > 0) room.receiveInput(id, Array.from({ length: arrivals }, () => command({ forward: 1 })));
      room.step();
      const ack = a.link.last('snapshot')!.ack;
      applied.push(ack - lastAck);
      lastAck = ack;
    };
    // Primero un colchón de 2 pasos; luego llegadas desparejas que promedian 2 por tick.
    step(4);
    const jitter = [3, 1, 2, 0, 4, 2, 3, 1, 0, 4, 2, 2];
    for (let i = 0; i < 5; i++) for (const arrivals of jitter) step(arrivals);
    expect(new Set(applied)).toEqual(new Set([2]));

    // Un corte: llegan juntos 10 pasos de más. Se ponen al día de a uno extra cada INPUT_DRAIN_TICKS.
    applied.length = 0;
    step(12);
    for (let i = 0; i < INPUT_DRAIN_TICKS * 8; i++) step(2);
    const extras = applied.flatMap((n, i) => (n === STEPS_PER_TICK + 1 ? [i] : []));
    expect(new Set(applied)).toEqual(new Set([2, 3]));
    expect(extras.length).toBeGreaterThan(0);
    for (let i = 1; i < extras.length; i++) expect(extras[i]! - extras[i - 1]!).toBeGreaterThanOrEqual(INPUT_DRAIN_TICKS);
    expect(room.debugPlayer(id)!.queued).toBeLessThanOrEqual(INPUT_JITTER_STEPS);
  });

  it('no deja moverse más rápido que el reloj real (anti-trampa de velocidad)', () => {
    const { room } = makeRoom();
    const a = join(room);
    const id = a.welcome.playerId;
    room.step();
    const startX = a.link.last('snapshot')!.you.x;
    // Un cliente tramposo manda 10 veces más comandos de los que corresponden, corriendo al este.
    for (let tick = 0; tick < TICK_RATE; tick++) {
      room.receiveInput(id, Array.from({ length: 20 }, () => command({ forward: 1, yaw: -Math.PI / 2 })));
      room.step();
      expect(room.debugPlayer(id)!.queued).toBeLessThanOrEqual(INPUT_QUEUE_MAX_STEPS);
    }
    // En 1 s avanza lo que se corre en 1 s (con el margen del 5 % y el crédito guardado), no 10 veces más.
    const ranM = a.link.last('snapshot')!.you.x - startX;
    expect(ranM).toBeGreaterThan(SPEED_RUN * 0.8);
    expect(ranM).toBeLessThan(SPEED_RUN * 1.3);
  });

  it('ignora comandos repetidos o viejos', () => {
    const { room } = makeRoom();
    const a = join(room);
    const c = command({ forward: 1 });
    room.receiveInput(a.welcome.playerId, [c, c, { ...c, seq: c.seq - 1 }]);
    expect(room.debugPlayer(a.welcome.playerId)!.queued).toBe(1);
  });

  it('el teletransporte de prueba solo vale en salas que lo permiten', () => {
    for (const practiceTools of [true, false]) {
      const { room } = makeRoom({ practiceTools });
      const a = join(room);
      room.receiveInput(a.welcome.playerId, [command({ teleport: [200, 10, 16] })]);
      room.step();
      const { x } = a.link.last('snapshot')!.you;
      if (practiceTools) expect(x).toBeCloseTo(200, 3);
      else expect(x).toBeLessThan(40);
    }
  });

  it('solo envía los jugadores dentro del radio de interés', () => {
    const { room } = makeRoom();
    const a = join(room, 'Ana');
    const b = join(room, 'Beto', '#FF2BD6');
    room.receiveInput(b.welcome.playerId, [command({ teleport: [INTEREST_RADIUS_M + 60, 3, 16] })]);
    room.step();
    expect(a.link.last('snapshot')!.players).toEqual([]);
  });

  it('si se corta la conexión, vuelve al mismo jugador con su token dentro de la ventana', () => {
    const { room, clock } = makeRoom();
    const a = join(room, 'Ana');
    const b = join(room, 'Beto', '#FF2BD6');
    room.disconnect(a.welcome.playerId, a.link);
    expect(b.link.last('lobby')!.players.map((p) => p.name)).toEqual(['Beto']);
    clock.t += (RECONNECT_WINDOW_S - 1) * 1000;
    const again = join(room, 'Otro nombre', '#FFFFFF', a.welcome.token);
    expect(again.welcome).toMatchObject({ playerId: a.welcome.playerId, name: 'Ana', color: a.welcome.color, resumed: true });
    expect(b.link.last('lobby')!.players.map((p) => p.name)).toEqual(['Ana', 'Beto']);
  });

  it('pasada la ventana de reconexión, el token ya no sirve y entra como nuevo', () => {
    const { room, clock } = makeRoom();
    const a = join(room, 'Ana');
    join(room, 'Beto', '#FF2BD6');
    room.disconnect(a.welcome.playerId, a.link);
    clock.t += RECONNECT_WINDOW_S * 1000 + 1;
    room.step();
    const again = join(room, 'Ana', '#00E5FF', a.welcome.token);
    expect(again.welcome.resumed).toBe(false);
    expect(again.welcome.playerId).not.toBe(a.welcome.playerId);
  });

  it('otra pestaña con el mismo token de un jugador conectado entra como jugador nuevo', () => {
    const { room } = makeRoom();
    const a = join(room, 'Ana');
    const twin = join(room, 'Ana', '#00E5FF', a.welcome.token);
    expect(twin.welcome.playerId).not.toBe(a.welcome.playerId);
    expect(twin.welcome.resumed).toBe(false);
  });

  it('el anfitrión pasa al siguiente si se va', () => {
    const { room } = makeRoom();
    const a = join(room, 'Ana');
    const b = join(room, 'Beto', '#FF2BD6');
    room.leave(a.welcome.playerId);
    expect(room.host).toBe(b.welcome.playerId);
    expect(b.link.last('lobby')!.hostId).toBe(b.welcome.playerId);
  });

  it('separa colores casi iguales y avisa al que entró después', () => {
    const { room } = makeRoom();
    const a = join(room, 'Ana', '#00E5FF');
    const b = join(room, 'Beto', '#02E2FC');
    expect(a.welcome.colorAdjusted).toBe(false);
    expect(b.welcome.colorAdjusted).toBe(true);
    expect(colorDistance(a.welcome.color, b.welcome.color)).toBeGreaterThanOrEqual(PLAYER_COLOR_MIN_DISTANCE);
  });

  it('rechaza nombres vacíos y salas llenas', () => {
    const { room } = makeRoom();
    expect(room.join(new FakeLink(), { name: '  <> ', color: '#00E5FF', token: null })).toMatchObject({ ok: false, code: 'badName' });
    for (let i = 0; i < ROOM_MAX_PLAYERS; i++) join(room, `J${i}`, '#00E5FF');
    expect(room.join(new FakeLink(), { name: 'Uno más', color: '#00E5FF', token: null })).toMatchObject({ ok: false, code: 'roomFull' });
  });

  it('se borra ROOM_EMPTY_TTL_S después de quedar vacía', () => {
    const { room, clock } = makeRoom();
    const a = join(room);
    clock.t += ROOM_EMPTY_TTL_S * 1000 * 2;
    expect(room.isExpired(clock.t)).toBe(false);
    room.leave(a.welcome.playerId);
    clock.t += ROOM_EMPTY_TTL_S * 1000 - 1;
    expect(room.isExpired(clock.t)).toBe(false);
    clock.t += 1;
    expect(room.isExpired(clock.t)).toBe(true);
  });

  it('corre TICK_RATE ticks por segundo según el reloj', () => {
    const { room, clock } = makeRoom();
    room.update(clock.t);
    for (let ms = 0; ms <= 1000; ms += 16) {
      clock.t = ms;
      room.update(clock.t);
    }
    expect(room.tick).toBeGreaterThanOrEqual(Math.floor(1000 / TICK_MS));
    expect(room.tick).toBeLessThanOrEqual(Math.floor(1000 / TICK_MS) + 2);
  });
});
