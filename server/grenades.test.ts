import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import {
  GRENADE_MAX_CARRY,
  GRENADE_THROW_COOLDOWN_S,
  MEDKIT_HEAL,
  MEDKIT_MAX_CARRY,
  MEDKIT_USE_S,
  PHYSICS_HZ,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HP,
  SPAWN_PROTECTION_S,
  SPEED_RUN,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
} from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { PlayerFlag, type ServerMessage } from '@cybershoot/shared/protocol';
import type { InputCommand } from '@cybershoot/shared/playerCommand';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { GRENADES, isGrenadeId, WEAPONS, type GrenadeId } from '@cybershoot/shared/weapons';
import { Room, type PlayerLink } from './room';

// Granadas, estados alterados y botiquines en la sala (fase 7): el servidor simula la granada,
// revisa las paredes, aplica el daño y los estados, y cura con el botiquín.

const V = VOXEL_SIZE_M;
const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;

// Mundo: 120 × 32 × 64 voxeles (60 × 16 × 32 m), piso hasta y = 4 (2 m) y una pared de 4 m en
// x = 21.5–22 m (z 12–20 m). Un solo punto de botiquín y ningún punto de armas.
const SIZE = { x: 120, y: 32, z: 64 };
const FLOOR_Y = 4;
const FLOOR_M = FLOOR_Y * V;
const world = new VoxelGrid(SIZE.x, SIZE.y, SIZE.z);
world.fill(0, 0, 0, SIZE.x, FLOOR_Y, SIZE.z, Block.CONCRETE_DARK);
world.fill(43, FLOOR_Y, 24, 44, FLOOR_Y + 8, 40, Block.CONCRETE_DARK);
const testMap: MapDef = {
  id: 'test',
  name: 'Prueba',
  size: SIZE,
  groundLevel: FLOOR_Y,
  build: () => {},
  lights: [],
  darkZones: [],
  water: [],
  pointsOfInterest: [],
  beaconSigns: [],
  spawns: [
    { pos: { x: 10, y: FLOOR_Y, z: 8 }, yaw: 0 },
    { pos: { x: 100, y: FLOOR_Y, z: 56 }, yaw: 0 },
    { pos: { x: 100, y: FLOOR_Y, z: 8 }, yaw: 0 },
  ],
  weaponSpawnPoints: [],
  medkitPoints: [{ x: 60, y: FLOOR_Y, z: 60 }],
};

class FakeLink implements PlayerLink {
  readonly messages: ServerMessage[] = [];
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  all<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }>[] {
    return this.messages.filter((m) => m.t === t) as Extract<ServerMessage, { t: T }>[];
  }
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.all(t).at(-1);
  }
}

class TestPlayer {
  readonly link = new FakeLink();
  readonly id: number;
  seq = 0;
  seed = 0;
  /** Lo que manda en cada comando (caminar hacia adelante, por ejemplo). */
  input: Partial<InputCommand> = {};

  constructor(
    private readonly room: Room,
    name: string,
    color: string,
  ) {
    const result = room.join(this.link, { name, color, token: null });
    if (!result.ok) throw new Error(result.message);
    this.id = result.playerId;
  }

  get state() {
    return this.room.debugPlayer(this.id)!;
  }

  get eye(): [number, number, number] {
    const b = this.state.body;
    return [b.x, b.y + PLAYER_EYE_HEIGHT_M, b.z];
  }

  send(count: number, input: Partial<InputCommand> = {}): void {
    const commands = Array.from({ length: count }, () => ({ seq: ++this.seq, forward: 0, strafe: 0, yaw: 0, pitch: 0, buttons: 0, speedMult: 1, ...this.input, ...input }));
    this.room.receiveInput(this.id, commands);
  }

  teleport(x: number, z: number): void {
    this.send(1, { teleport: [x, FLOOR_M + 0.05, z] });
  }

  give(kind: GrenadeId | 'medkit', count = 1): void {
    for (let i = 0; i < count; i++) this.room.devGive(this.id, kind);
  }

  /** Lanza hacia abajo, suave: cae a sus pies. */
  throwAtFeet(kind: GrenadeId): void {
    this.room.receiveCombat(this.id, { t: 'throw', seq: this.seq, kind, origin: this.eye, yaw: 0, pitch: -Math.PI / 2, soft: true });
  }

  medkit(): void {
    this.room.receiveCombat(this.id, { t: 'medkit', seq: this.seq });
  }

  shoot(target: TestPlayer): void {
    const [ex, ey, ez] = this.eye;
    const b = target.state.body;
    const dx = b.x - ex;
    const dy = b.y + 1.24 - ey;
    const dz = b.z - ez;
    this.room.receiveCombat(this.id, {
      t: 'fire',
      seq: this.seq,
      tick: this.room.tick,
      origin: this.eye,
      yaw: Math.atan2(-dx, -dz),
      pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      weapon: 'pistol',
      spread: 0,
      seed: this.seed++,
    });
  }
}

function setup(count = 3) {
  const clock = { t: 0 };
  let tokens = 0;
  const room = new Room({
    code: 'K7XQ2M',
    map: testMap,
    world,
    now: () => clock.t,
    newToken: () => (++tokens).toString(16).padStart(32, '0'),
    practiceTools: true,
    lootSeed: 1,
  });
  const players = ['Ana', 'Beto', 'Cata'].slice(0, count).map((name, i) => new TestPlayer(room, name, ['#00E5FF', '#FF2BD6', '#FFE14D'][i]!));
  const pump = (ticks: number): void => {
    const tick = (): void => {
      room.step();
      clock.t += TICK_MS;
    };
    for (let i = 0; i < ticks; i++) {
      for (const p of players) if (p.state.alive) p.send(STEPS_PER_TICK);
      tick();
    }
    for (let guard = 0; guard < 30 && players.some((p) => p.state.queued > 0); guard++) tick();
  };
  const seconds = (s: number): void => pump(Math.ceil(s * TICK_RATE));
  seconds(SPAWN_PROTECTION_S + 0.1);
  return { room, clock, pump, seconds, players };
}

/** Ticks entre dos disparos de pistola (con margen). */
const PISTOL_GAP_S = 1 / WEAPONS.pistol.fireRate + 0.05;

describe('granadas en la sala', () => {
  it('fragmentación: daño según la distancia, aturde, la pared protege y también daña a quien la lanzó', () => {
    const { seconds, players } = setup();
    const [a, b, c] = players as [TestPlayer, TestPlayer, TestPlayer];
    a.teleport(20, 16);
    b.teleport(17, 16); // a 3 m, sin nada en medio
    c.teleport(23, 16); // a 3 m, detrás de la pared
    seconds(0.2);
    a.give('frag');
    a.throwAtFeet('frag');
    expect(a.state.grenades).toEqual([]);
    expect(b.link.last('grenade')).toMatchObject({ kind: 'frag', thrower: a.id, ageS: 0 });
    seconds(GRENADES.frag.fuseS! + 0.2);
    const blast = b.link.last('blast')!;
    expect(blast).toMatchObject({ kind: 'frag', thrower: a.id });
    // B: a unos 3 m de un radio de 6 m → cerca de la mitad, y aturdido.
    const lost = PLAYER_HP - b.state.hp;
    expect(lost).toBeGreaterThan(30);
    expect(lost).toBeLessThan(70);
    expect(b.link.last('hurt')).toMatchObject({ attacker: a.id, cause: 'frag' });
    expect(b.link.last('hurt')!.x).toBeCloseTo(blast.x, 3); // el indicador apunta a la explosión
    expect(b.state.status.map((s) => s.id)).toContain('stunned');
    // C: la pared lo tapa entero.
    expect(c.state.hp).toBe(PLAYER_HP);
    expect(c.state.status).toEqual([]);
    // A: estaba encima.
    expect(a.state.hp).toBeLessThan(20);
  });

  it('veneno: el charco envenena a quien lo pisa, después sigue un rato, y la baja es de quien lo lanzó', () => {
    const { seconds, players } = setup(2);
    const [a, b] = players as [TestPlayer, TestPlayer];
    a.teleport(10, 10);
    b.teleport(14, 10);
    seconds(0.2);
    // A le baja vida a B con la pistola, tira la venenosa a sus pies y se va; B se para en el charco.
    for (let i = 0; i < 3; i++) {
      a.shoot(b);
      seconds(PISTOL_GAP_S);
    }
    expect(b.state.hp).toBe(PLAYER_HP - 3 * WEAPONS.pistol.damage);
    a.give('poison');
    a.throwAtFeet('poison');
    a.teleport(30, 4);
    seconds(0.5);
    const blast = b.link.last('blast')!;
    expect(blast).toMatchObject({ kind: 'poison', water: false });
    b.teleport(blast.x, blast.z);
    seconds(2);
    expect(b.state.status.find((s) => s.id === 'poisoned')).toBeTruthy();
    expect(b.link.last('hurt')).toMatchObject({ attacker: a.id, cause: 'poison' });
    // 25 de vida a 5 por segundo: muere en el charco (y reaparece a los RESPAWN_S).
    seconds(5.5);
    expect(b.state.stats.deaths).toBe(1);
    expect(b.link.last('kill')).toMatchObject({ killer: a.id, victim: b.id, cause: 'poison' });
    expect(a.state.stats.kills).toBe(1);
  });

  it('no se puede lanzar una granada que no tiene, ni más seguido que GRENADE_THROW_COOLDOWN_S', () => {
    const { room, seconds, players } = setup(1);
    const [a] = players as [TestPlayer];
    a.throwAtFeet('frag');
    expect(room.debugGrenades().live).toBe(0);
    a.give('smoke', 2);
    a.throwAtFeet('smoke');
    a.throwAtFeet('smoke');
    expect(room.debugGrenades().live).toBe(1);
    expect(a.state.grenades).toEqual(['smoke']);
    seconds(GRENADE_THROW_COOLDOWN_S);
    a.throwAtFeet('smoke');
    expect(a.state.grenades).toEqual([]);
  });

  it(`carga hasta ${GRENADE_MAX_CARRY} granadas y ${MEDKIT_MAX_CARRY} botiquines, y al morir los suelta alrededor`, () => {
    const { room, seconds, players } = setup(2);
    const [a, b] = players as [TestPlayer, TestPlayer];
    a.teleport(10, 10);
    b.teleport(14, 10);
    seconds(0.2);
    b.give('frag', 5);
    b.give('medkit', 5);
    expect(b.state.grenades).toHaveLength(GRENADE_MAX_CARRY);
    expect(b.state.medkits).toBe(MEDKIT_MAX_CARRY);
    for (let i = 0; i < 4; i++) {
      a.shoot(b);
      seconds(PISTOL_GAP_S);
    }
    expect(b.state.alive).toBe(false);
    const dropped = room.debugLoot().items.filter((i) => i.pool === -1);
    expect(dropped.filter((i) => isGrenadeId(i.kind))).toHaveLength(GRENADE_MAX_CARRY);
    expect(dropped.filter((i) => i.kind === 'medkit')).toHaveLength(MEDKIT_MAX_CARRY);
    for (const item of dropped) expect(Math.hypot(item.x - 14, item.z - 10)).toBeLessThan(1.5);
  });

  it('el revelado solo se le envía a quien lanzó el sensor', () => {
    const { room, seconds, players } = setup();
    const [a, b, c] = players as [TestPlayer, TestPlayer, TestPlayer];
    room.debugApplyStatus(b.id, 'revealed', 5, a.id);
    seconds(0.1);
    const flagsFor = (viewer: TestPlayer) => viewer.link.last('snapshot')!.players.find((p) => p.id === b.id)!.flags;
    expect(flagsFor(a) & PlayerFlag.revealed).not.toBe(0);
    expect(flagsFor(c) & PlayerFlag.revealed).toBe(0);
  });
});

describe('estados en la sala', () => {
  it('ralentizado: el servidor limita la velocidad aunque el cliente pida más', () => {
    const { room, seconds, players } = setup(1);
    const [a] = players as [TestPlayer];
    a.teleport(10, 10);
    seconds(0.2);
    room.debugApplyStatus(a.id, 'slowed', 4, 0, 0.5);
    a.input = { forward: 1 };
    const z0 = a.state.body.z;
    seconds(1);
    const moved = z0 - a.state.body.z;
    expect(moved).toBeGreaterThan(SPEED_RUN * 0.3);
    expect(moved).toBeLessThan(SPEED_RUN * 0.55);
  });
});

describe('botiquín', () => {
  it(`H: a los ${MEDKIT_USE_S} s cura ${MEDKIT_HEAL} (sin pasar de ${PLAYER_HP}) y quita los estados; el veneno no lo interrumpe`, () => {
    const { room, seconds, players } = setup(2);
    const [a, b] = players as [TestPlayer, TestPlayer];
    a.teleport(10, 10);
    b.teleport(14, 10);
    seconds(0.2);
    for (let i = 0; i < 3; i++) {
      a.shoot(b);
      seconds(PISTOL_GAP_S);
    }
    room.debugApplyStatus(b.id, 'poisoned', 30, a.id);
    room.debugApplyStatus(b.id, 'slowed', 30, a.id, 0.5);
    b.give('medkit', 2);
    b.medkit();
    expect(b.state.healing).toBe(true);
    seconds(MEDKIT_USE_S - 0.3);
    expect(b.state.medkits).toBe(2);
    const before = b.state.hp;
    seconds(0.5);
    expect(b.state).toMatchObject({ healing: false, medkits: 1, status: [] });
    expect(b.state.hp).toBeGreaterThan(before);
    expect(b.state.hp).toBeLessThanOrEqual(Math.min(PLAYER_HP, before + MEDKIT_HEAL));
    // Con la vida llena y sin estados no lo gasta.
    b.medkit();
    seconds(MEDKIT_USE_S + 0.2);
    b.medkit();
    seconds(MEDKIT_USE_S + 0.2);
    expect(b.state.hp).toBe(PLAYER_HP);
    expect(b.state.medkits).toBe(0);
    b.give('medkit');
    b.medkit();
    expect(b.state.healing).toBe(false);
    expect(b.state.medkits).toBe(1);
  });

  it('un golpe lo interrumpe y no se gasta', () => {
    const { seconds, players } = setup(2);
    const [a, b] = players as [TestPlayer, TestPlayer];
    a.teleport(10, 10);
    b.teleport(14, 10);
    seconds(0.2);
    a.shoot(b);
    seconds(PISTOL_GAP_S);
    b.give('medkit');
    b.medkit();
    seconds(0.5);
    a.shoot(b);
    expect(b.state.healing).toBe(false);
    seconds(MEDKIT_USE_S);
    expect(b.state).toMatchObject({ medkits: 1, hp: PLAYER_HP - 2 * WEAPONS.pistol.damage });
  });

  it('los botiquines del mapa aparecen en sus puntos y se recogen con E', () => {
    const { room, seconds, players } = setup(1);
    const [a] = players as [TestPlayer];
    const medkits = room.debugLoot().items.filter((i) => i.kind === 'medkit');
    expect(medkits).toHaveLength(1); // MEDKITS_ACTIVE, pero el mapa tiene un solo punto
    const item = medkits[0]!;
    expect(item.x).toBeCloseTo(60.5 * V, 5);
    a.teleport(item.x, item.z);
    seconds(0.2);
    room.receiveCombat(a.id, { t: 'pickup', seq: a.seq, id: item.id });
    expect(a.state.medkits).toBe(1);
    expect(room.debugLoot().items.some((i) => i.id === item.id)).toBe(false);
  });
});
