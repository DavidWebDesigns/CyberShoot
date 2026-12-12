import { beforeAll, describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import {
  BOTS_MAX,
  DM_MAX_PLAYERS,
  DUEL_ROUND_S,
  DUEL_ROUNDS_TO_WIN,
  DM_SCORE_LIMIT,
  HEADSHOT_MULT,
  HILL_ROTATE_S,
  HILL_SPAWN_CLEAR_M,
  KOTH_RESPAWN_S,
  KOTH_SCORE_LIMIT,
  MATCH_END_SCREEN_S,
  PHYSICS_HZ,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HP,
  RESPAWN_S,
  ROOM_EMPTY_TTL_S,
  ROYALE_MAX_PLAYERS,
  ROYALE_SPAWN_GAP_M,
  ROYALE_SPAWN_MAX_R_M,
  ZONE_START_RADIUS_M,
  ROUND_END_S,
  ROUND_FREEZE_S,
  SPAWN_PROTECTION_S,
  SUICIDE_PENALTY,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
  WEAPON_SWITCH_S,
} from '@cybershoot/shared/constants';
import { hillCenter, hillDistance, insideHill } from '@cybershoot/shared/hill';
import type { HillZone, MapDef } from '@cybershoot/shared/maps/mapDef';
import { MODES, sideSwapRound, type ModeId } from '@cybershoot/shared/modes';
import { insidePlayArea } from '@cybershoot/shared/playArea';
import type { InputCommand } from '@cybershoot/shared/playerCommand';
import type { ServerMessage } from '@cybershoot/shared/protocol';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { zoneDps, type ZoneSchedule } from '@cybershoot/shared/zone';
import { damageAt, WEAPONS, type LootKind, type WeaponId } from '@cybershoot/shared/weapons';
import { loadMap, type LoadedMap } from './maps';
import { Room, type PlayerLink } from './room';

// Fase 8 en la sala: una partida de Deathmatch completa (bajas para ganar, fin, marcador final,
// MVP y reinicio), el suicidio que resta, los equipos sin fuego amigo, el daño y los headshots de
// cada arma, el área jugable y los bots de prueba (?bots=N). Fase 9: Rey de la Colina (la zona,
// sus puntos, la rotación, dónde se reaparece, el fin de partida y los bots que van a la zona).
// Fase 10: las rondas (congelación, sin reaparecer, pausa, ronda nueva en la base con drops nuevos,
// cambio de lado, espectador al entrar a mitad de ronda) y el Duelo y la Eliminación con bots.
// Fase 11: Último en pie en el mapa completo (spawns al azar, daño de la zona según la etapa, el
// espectador que ve a todos y una partida completa con 23 bots que termina con un ganador).

const V = VOXEL_SIZE_M;
const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;

// Mundo de prueba: 200 × 48 × 64 voxeles con piso (y < 4), una torre de 14 m (mata al caer) y una
// pared. El área jugable "warehouse" deja afuera el extremo este (x ≥ 180).
const SIZE = { x: 200, y: 48, z: 64 };
const FLOOR_Y = 4;
const world = new VoxelGrid(SIZE.x, SIZE.y, SIZE.z);
world.fill(0, 0, 0, SIZE.x, FLOOR_Y, SIZE.z, Block.CONCRETE_DARK);
world.fill(150, FLOOR_Y, 4, 154, FLOOR_Y + 28, 8, Block.CONCRETE_DARK);
world.fill(100, FLOOR_Y, 50, 102, FLOOR_Y + 8, 60, Block.CONCRETE_DARK);
const AREA_X = 180;
const spawn = (x: number, z: number, yaw: number) => ({ pos: { x, y: FLOOR_Y, z }, yaw });
const hillZone = (id: string, x: number, z: number): HillZone => ({ id, label: id, box: { min: { x, y: FLOOR_Y, z }, max: { x: x + 10, y: FLOOR_Y + 8, z: z + 8 } } });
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
  spawns: [spawn(20, 32, -Math.PI / 2), spawn(60, 32, Math.PI / 2), spawn(40, 10, Math.PI)],
  ffaSpawns: [spawn(40, 50, 0), spawn(190, 32, Math.PI / 2)],
  teamSpawns: [[spawn(20, 32, -Math.PI / 2)], [spawn(60, 32, Math.PI / 2)]],
  playAreas: { warehouse: { label: 'Prueba', boxes: [{ min: { x: 0, y: 0, z: 0 }, max: { x: AREA_X, y: SIZE.y, z: SIZE.z } }] } },
  weaponSpawnPoints: [110, 120, 130, 140].flatMap((x) => [20, 40].map((z) => ({ x, y: FLOOR_Y, z }))),
  medkitPoints: [],
  hillZones: [hillZone('a', 30, 28), hillZone('b', 120, 28), hillZone('c', 70, 2)],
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

  constructor(
    readonly room: Room,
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
    const commands = Array.from({ length: count }, () => ({ seq: ++this.seq, forward: 0, strafe: 0, yaw: 0, pitch: 0, buttons: 0, speedMult: 1, ...input }));
    this.room.receiveInput(this.id, commands);
  }

  teleport(x: number, y: number, z: number): void {
    this.send(1, { teleport: [x, y, z] });
  }

  aimAt([x, y, z]: [number, number, number]): { yaw: number; pitch: number } {
    const [ex, ey, ez] = this.eye;
    const dx = x - ex;
    const dz = z - ez;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(y - ey, Math.hypot(dx, dz)) };
  }

  grab(kind: LootKind): void {
    const b = this.state.body;
    const id = this.room.debugPlaceDrop(kind, b.x, b.y + 0.1, b.z);
    this.room.receiveCombat(this.id, { t: 'pickup', seq: this.seq, id });
  }

  reload(): void {
    this.room.receiveCombat(this.id, { t: 'reload', seq: this.seq });
  }

  fire(target: [number, number, number], weapon: WeaponId = 'pistol'): void {
    const aim = this.aimAt(target);
    this.room.receiveCombat(this.id, { t: 'fire', seq: this.seq, tick: this.room.tick, origin: this.eye, yaw: aim.yaw, pitch: aim.pitch, weapon, spread: 0, seed: this.seed++ });
  }
}

function chest(p: TestPlayer): [number, number, number] {
  const b = p.state.body;
  return [b.x, b.y + 1.24, b.z];
}
function head(p: TestPlayer): [number, number, number] {
  const b = p.state.body;
  return [b.x, b.y + 1.65, b.z];
}

const ticksFor = (seconds: number): number => Math.ceil((seconds * 1000) / TICK_MS) + 1;

function makeRoom(mode: ModeId, options: { practiceTools?: boolean; map?: MapDef; world?: VoxelGrid; zoneSchedule?: ZoneSchedule } = {}) {
  const clock = { t: 0 };
  let tokens = 0;
  const logs: string[] = [];
  const room = new Room({
    code: 'K7XQ2M',
    map: options.map ?? testMap,
    world: options.world ?? world,
    now: () => clock.t,
    newToken: () => (++tokens).toString(16).padStart(32, '0'),
    mode,
    practiceTools: options.practiceTools,
    zoneSchedule: options.zoneSchedule,
    lootSeed: 1,
    log: (m) => logs.push(m),
  });
  const tick = (): void => {
    room.step();
    clock.t += TICK_MS;
  };
  const pump = (ticks: number, players: TestPlayer[]): void => {
    for (let i = 0; i < ticks; i++) {
      for (const p of players) p.send(STEPS_PER_TICK);
      tick();
    }
    for (let guard = 0; guard < 30 && players.some((p) => p.state.queued > 0); guard++) tick();
  };
  return { room, clock, pump, tick, logs };
}

/** Espera a que `victim` reaparezca y se le pase la protección. */
function waitRespawn(pump: (ticks: number, players: TestPlayer[]) => void, players: TestPlayer[]): void {
  pump(ticksFor(RESPAWN_S + SPAWN_PROTECTION_S), players);
}

describe('Deathmatch en la sala', () => {
  it(`termina al llegar a ${DM_SCORE_LIMIT} bajas con el marcador final y el MVP; nadie se mueve; a los ${MATCH_END_SCREEN_S} s empieza otra`, () => {
    const { room, pump } = makeRoom('deathmatch');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    expect(a.link.last('welcome')!.mode).toBe('deathmatch');
    expect(a.link.last('match')).toMatchObject({ mode: 'deathmatch', phase: 'playing', scoreLimit: DM_SCORE_LIMIT, teamScores: null, result: null });
    pump(ticksFor(SPAWN_PROTECTION_S), [a, b]);

    // Dos tiros de pistola a la cabeza por baja (62.5 de daño cada uno).
    const gap = Math.ceil(PHYSICS_HZ / WEAPONS.pistol.fireRate / STEPS_PER_TICK) + 1;
    for (let kill = 1; kill <= DM_SCORE_LIMIT; kill++) {
      if (a.state.mag < 2) {
        a.reload();
        pump(ticksFor(WEAPONS.pistol.reloadS), [a, b]);
      }
      a.fire(head(b));
      pump(gap, [a, b]);
      a.fire(head(b));
      pump(1, [a, b]);
      expect(b.state.alive, `baja ${kill}`).toBe(false);
      if (kill < DM_SCORE_LIMIT) {
        expect(room.debugMatch().phase).toBe('playing');
        waitRespawn(pump, [a, b]);
      }
    }
    expect(a.state.stats).toMatchObject({ kills: DM_SCORE_LIMIT, headshots: DM_SCORE_LIMIT });
    const end = b.link.last('match')!;
    expect(end).toMatchObject({ phase: 'ended', result: { reason: 'score', winner: a.id, winnerTeam: null, mvp: a.id } });
    expect(end.timeLeftS).toBeCloseTo(MATCH_END_SCREEN_S, 0);
    expect(b.link.last('score')!.players.find((p) => p.id === a.id)!.kills).toBe(DM_SCORE_LIMIT);

    // Terminada: los comandos se confirman sin mover a nadie y los disparos no cuentan.
    const x = a.state.body.x;
    a.send(20, { forward: 1, yaw: -Math.PI / 2 });
    pump(5, []);
    expect(a.state.body.x).toBe(x);
    expect(a.link.last('snapshot')!.ack).toBe(a.seq);
    expect(b.state.alive).toBe(false);

    // Siguiente partida: todo a cero, todos vivos con la pistola, drops nuevos.
    const dropsBefore = a.link.all('drops').length;
    pump(ticksFor(MATCH_END_SCREEN_S), [a, b]);
    expect(a.link.last('match')).toMatchObject({ phase: 'playing', result: null });
    for (const p of [a, b]) {
      expect(p.state).toMatchObject({ alive: true, hp: PLAYER_HP, weapon: 'pistol', stats: { kills: 0, deaths: 0, damage: 0 } });
      expect(p.link.last('respawn')).toBeDefined();
    }
    expect(a.link.all('drops').length).toBeGreaterThan(dropsBefore);
    expect(room.debugMatch().elapsedS).toBeLessThan(1);
  });

  it(`un suicidio por caída resta ${SUICIDE_PENALTY} baja (el marcador puede quedar negativo); en práctica libre no`, () => {
    for (const mode of ['deathmatch', 'practice'] as const) {
      const { room, pump } = makeRoom(mode, { practiceTools: true });
      const a = new TestPlayer(room, 'Ana', '#00E5FF');
      const b = new TestPlayer(room, 'Beto', '#FF2BD6');
      pump(ticksFor(SPAWN_PROTECTION_S), [a, b]);
      // Torre de 14 m (x 75–77 m, z 2–4 m): camina hacia el borde y cae.
      a.teleport(76, 20, 3);
      pump(2, [a, b]);
      for (let i = 0; i < 60 && a.state.alive; i++) {
        a.send(STEPS_PER_TICK, { forward: 1, yaw: Math.PI });
        pump(1, [b]);
      }
      expect(a.state.alive).toBe(false);
      const expected = mode === 'deathmatch' ? -SUICIDE_PENALTY : 0;
      expect(a.state.stats).toMatchObject({ kills: expected, deaths: 1 });
      pump(ticksFor(1), [b]);
      expect(b.link.last('score')!.players.find((p) => p.id === a.id)!.kills).toBe(expected);
    }
  });

  it('las herramientas de prueba (teletransporte) solo en práctica libre', () => {
    const { room, pump } = makeRoom('deathmatch');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const x = a.state.body.x;
    a.teleport(60, 20, 20);
    pump(2, [a]);
    expect(a.state.body.x).toBeCloseTo(x, 3);
  });

  it('aparecen dentro del área, lejos de los enemigos', () => {
    const { room, pump } = makeRoom('deathmatch');
    const players = [new TestPlayer(room, 'Ana', '#00E5FF'), new TestPlayer(room, 'Beto', '#FF2BD6'), new TestPlayer(room, 'Caro', '#B6FF00')];
    pump(1, players);
    const area = testMap.playAreas!.warehouse!.boxes;
    for (const p of players) expect(insidePlayArea(area, p.state.body.x, p.state.body.y + 0.5, p.state.body.z)).toBe(true);
    // El spawn fuera del área (x 190) nunca se usa.
    for (const p of players) expect(p.state.body.x).toBeLessThan(AREA_X * V);
  });
});

describe('daño y headshots de cada arma (sala de Deathmatch)', () => {
  /** Duelo con B a `distanceM` de A por el eje x, sin protección; A con `weapon` en la mano. */
  function duelWith(weapon: WeaponId, distanceM: number) {
    const ctx = makeRoom('deathmatch', { practiceTools: true });
    const a = new TestPlayer(ctx.room, 'Ana', '#00E5FF');
    const b = new TestPlayer(ctx.room, 'Beto', '#FF2BD6');
    a.teleport(10, 3, 16);
    b.teleport(10 + distanceM, 3, 16);
    ctx.pump(2, [a, b]);
    if (weapon !== 'pistol') {
      a.grab(weapon);
      ctx.pump(Math.ceil((WEAPON_SWITCH_S * PHYSICS_HZ) / STEPS_PER_TICK) + 1, [a, b]);
    }
    ctx.pump(ticksFor(SPAWN_PROTECTION_S), [a, b]);
    expect(a.state.weapon).toBe(weapon);
    return { ...ctx, a, b };
  }

  for (const weapon of ['pistol', 'smg', 'rifle', 'sniper'] as const) {
    it(`${WEAPONS[weapon].name}: al cuerpo hace su daño y a la cabeza ×${HEADSHOT_MULT} (sin pasar de la vida que queda)`, () => {
      const def = WEAPONS[weapon];
      const body = duelWith(weapon, 10);
      body.a.fire(chest(body.b), weapon);
      const expectedBody = Math.min(PLAYER_HP, damageAt(def, 10 - 0.3, false));
      expect(body.a.link.last('hit')).toMatchObject({ target: body.b.id, head: false, damage: expectedBody });
      expect(body.b.state.hp).toBe(PLAYER_HP - expectedBody);

      const headshot = duelWith(weapon, 10);
      headshot.a.fire(head(headshot.b), weapon);
      const expectedHead = Math.min(PLAYER_HP, damageAt(def, 10 - 0.2, true));
      expect(expectedHead).toBe(Math.min(PLAYER_HP, Math.round(def.damage * HEADSHOT_MULT)));
      expect(headshot.a.link.last('hit')).toMatchObject({ target: headshot.b.id, head: true, damage: expectedHead });
    });
  }

  it('Pistola: 4 tiros al cuerpo matan; la baja con un tiro a la cabeza cuenta como headshot', () => {
    const { a, b, pump } = duelWith('pistol', 10);
    const gap = Math.ceil(PHYSICS_HZ / WEAPONS.pistol.fireRate / STEPS_PER_TICK) + 1;
    for (let i = 0; i < 3; i++) {
      a.fire(chest(b));
      pump(gap, [a, b]);
    }
    expect(b.state).toMatchObject({ alive: true, hp: PLAYER_HP - 3 * WEAPONS.pistol.damage });
    a.fire(head(b));
    expect(b.state.alive).toBe(false);
    expect(a.state.stats).toMatchObject({ kills: 1, headshots: 1, damage: PLAYER_HP });
    expect(a.link.last('kill')).toMatchObject({ killer: a.id, victim: b.id, headshot: true });
  });

  it('Francotirador: un tiro a la cabeza mata, uno al cuerpo no', () => {
    const body = duelWith('sniper', 20);
    body.a.fire(chest(body.b), 'sniper');
    expect(body.b.state).toMatchObject({ alive: true, hp: PLAYER_HP - WEAPONS.sniper.damage });
    const headshot = duelWith('sniper', 20);
    headshot.a.fire(head(headshot.b), 'sniper');
    expect(headshot.b.state.alive).toBe(false);
  });

  it('Escopeta: de cerca pegan varios perdigones; de lejos hace mucho menos', () => {
    const near = duelWith('shotgun', 3);
    near.a.fire(chest(near.b), 'shotgun');
    const close = near.a.link.last('hit')!.damage;
    expect(close).toBeGreaterThanOrEqual(5 * WEAPONS.shotgun.damage);
    const far = duelWith('shotgun', 22);
    far.a.fire(chest(far.b), 'shotgun');
    const farDamage = far.a.link.last('hit')?.damage ?? 0;
    expect(farDamage).toBeLessThan(close / 2);
  });
});

describe('Deathmatch por equipos en la sala', () => {
  it('reparte equipos parejos; sin fuego amigo (las balas atraviesan al compañero); cada baja suma al equipo', () => {
    const { room, pump } = makeRoom('teamDeathmatch', { practiceTools: true });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    const c = new TestPlayer(room, 'Caro', '#B6FF00');
    expect(room.debugMatch().teams).toEqual(new Map([[a.id, 0], [b.id, 1], [c.id, 0]]));
    expect(a.link.last('lobby')!.players.map((p) => p.team)).toEqual([0, 1, 0]);
    // Azul: Ana y Caro; naranja: Beto. Caro queda entre Ana y Beto.
    a.teleport(10, 3, 16);
    c.teleport(15, 3, 16);
    b.teleport(20, 3, 16);
    pump(ticksFor(SPAWN_PROTECTION_S), [a, b, c]);

    a.fire(chest(b));
    expect(c.state.hp).toBe(PLAYER_HP);
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
    expect(a.link.last('hit')!.target).toBe(b.id);

    // Caro le dispara a Ana (compañera): nada.
    c.fire(chest(a));
    expect(a.state.hp).toBe(PLAYER_HP);

    // Ana mata a Beto: un punto para el azul.
    a.grab('sniper');
    pump(Math.ceil((WEAPON_SWITCH_S * PHYSICS_HZ) / STEPS_PER_TICK) + 1, [a, b, c]);
    a.fire(head(b), 'sniper');
    expect(b.state.alive).toBe(false);
    pump(1, [a, b, c]);
    expect(c.link.last('match')!.teamScores).toEqual([1, 0]);
  });
});

describe('área jugable', () => {
  it('en Deathmatch el borde del área es una pared; en práctica libre se pasa', () => {
    for (const mode of ['deathmatch', 'practice'] as const) {
      const { pump, room } = makeRoom(mode, { practiceTools: true });
      const a = new TestPlayer(room, 'Ana', '#00E5FF');
      a.teleport((AREA_X - 6) * V, 3, 16);
      pump(2, [a]);
      for (let i = 0; i < ticksFor(3); i++) {
        a.send(STEPS_PER_TICK, { forward: 1, yaw: -Math.PI / 2 });
        pump(1, []);
      }
      if (mode === 'deathmatch') expect(a.state.body.x).toBeLessThan(AREA_X * V);
      else expect(a.state.body.x).toBeGreaterThan(AREA_X * V + 2);
    }
  });
});

describe('bots de prueba (?bots=N)', () => {
  it('entran como jugadores con "BOT" en el nombre, dejan lugar para una persona y le ceden el suyo a quien entra', () => {
    const { room } = makeRoom('deathmatch');
    expect(room.addBots(BOTS_MAX)).toBe(DM_MAX_PLAYERS - 1);
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const lobby = a.link.last('lobby')!;
    expect(lobby.players).toHaveLength(DM_MAX_PLAYERS);
    expect(lobby.hostId).toBe(a.id);
    expect(lobby.players.filter((p) => p.bot).every((p) => p.name.startsWith('BOT '))).toBe(true);
    expect(lobby.players.find((p) => p.id === a.id)!.bot).toBe(false);
    // Sala llena: la persona que entra le quita el lugar a un bot.
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    expect(b.link.last('lobby')!.players).toHaveLength(DM_MAX_PLAYERS);
    expect(room.debugMatch().bots).toBe(DM_MAX_PLAYERS - 2);
    expect(room.connectedCount).toBe(2);
  });

  it('una sala con solo bots se borra como una vacía', () => {
    const { room, clock } = makeRoom('deathmatch');
    room.addBots(3);
    expect(room.isExpired(clock.t + ROOM_EMPTY_TTL_S * 1000)).toBe(true);
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    expect(room.isExpired(clock.t + ROOM_EMPTY_TTL_S * 1000)).toBe(false);
    room.leave(a.id);
    expect(room.isExpired(clock.t + ROOM_EMPTY_TTL_S * 1000)).toBe(true);
  });

  describe('en la bodega del mapa 1', () => {
    let map: LoadedMap;
    beforeAll(() => {
      map = loadMap('industrial-complex');
    });

    it('recorren la bodega, se matan entre ellos sin que el servidor les rechace un disparo y no salen del área', { timeout: 60_000 }, () => {
      const { room, tick, logs } = makeRoom('deathmatch', { map: map.def, world: map.grid });
      const bots = room.addBots(6);
      expect(bots).toBe(6);
      const ids = Array.from({ length: bots }, (_, i) => i + 1);
      const start = new Map(ids.map((id) => [id, { ...room.debugPlayer(id)!.body }]));
      const travelled = new Map(ids.map((id) => [id, 0]));
      const area = map.def.playAreas!.warehouse!.boxes;
      for (let i = 0; i < ticksFor(120); i++) {
        tick();
        for (const id of ids) {
          const p = room.debugPlayer(id)!;
          const last = start.get(id)!;
          travelled.set(id, travelled.get(id)! + Math.hypot(p.body.x - last.x, p.body.z - last.z));
          start.set(id, { ...p.body });
          expect(insidePlayArea(area, p.body.x, p.body.y + 0.5, p.body.z)).toBe(true);
        }
      }
      const kills = logs.filter((l) => l.includes(' eliminó a ')).length;
      expect(kills).toBeGreaterThanOrEqual(5);
      for (const id of ids) {
        expect(room.debugPlayer(id)!.rejected).toEqual({});
        expect(travelled.get(id)!).toBeGreaterThan(100);
      }
    });

    it('siguen peleando minutos después: ninguno se queda recargando para siempre', { timeout: 60_000 }, () => {
      // Antes la recarga del servidor solo terminaba con el próximo evento de armas, y el bot no
      // manda ninguno mientras ve que recarga: a los pocos minutos ninguno disparaba.
      const { room, tick, logs } = makeRoom('deathmatch', { map: map.def, world: map.grid });
      room.addBots(7);
      const killsSoFar = (): number => logs.filter((l) => l.includes(' eliminó a ')).length;
      for (let i = 0; i < ticksFor(240); i++) tick();
      const before = killsSoFar();
      let stuckSince = new Map<number, number>();
      for (let i = 0; i < ticksFor(120); i++) {
        tick();
        const next = new Map<number, number>();
        for (let id = 1; id <= 7; id++) {
          const p = room.debugPlayer(id)!;
          if (p.alive && p.reloading) next.set(id, (stuckSince.get(id) ?? 0) + 1);
        }
        stuckSince = next;
        // Ninguna recarga dura más que la más larga (más un margen).
        for (const ticks of stuckSince.values()) expect(ticks).toBeLessThan(ticksFor(Math.max(...Object.values(WEAPONS).map((w) => w.reloadS)) + 1));
      }
      expect(killsSoFar() - before).toBeGreaterThanOrEqual(10);
    });
  });
});

describe('Rey de la Colina en la sala', () => {
  /** Lleva al jugador al centro de la zona activa (herramienta de prueba). */
  function toHill(room: Room, p: TestPlayer): HillZone {
    const zone = testMap.hillZones![room.debugMatch().hill!.zone]!;
    const c = hillCenter(zone);
    p.teleport(c.x, c.y + 0.1, c.z);
    return zone;
  }

  it('solo en la zona suma 1 punto por segundo: el `match` dice quién la tiene y el marcador su tiempo; con dos, disputada', () => {
    const { room, pump } = makeRoom('kingOfTheHill', { practiceTools: true });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    expect(a.link.last('match')).toMatchObject({ mode: 'kingOfTheHill', scoreLimit: KOTH_SCORE_LIMIT, teamScores: null, hill: { zone: 0, holderId: 0, contested: false } });
    const zone = toHill(room, a);
    pump(ticksFor(10), [a, b]);
    expect(insideHill(zone, a.state.body.x, a.state.body.y, a.state.body.z)).toBe(true);
    expect(a.state.stats.hillS).toBeGreaterThan(9);
    expect(a.link.last('match')!.hill).toMatchObject({ zone: 0, holderId: a.id, holderTeam: null, contested: false });
    const row = a.link.last('score')!.players.find((p) => p.id === a.id)!;
    expect(row.hillS).toBeGreaterThanOrEqual(9);
    expect(Number.isInteger(row.hillS)).toBe(true);

    toHill(room, b);
    const before = a.state.stats.hillS;
    pump(ticksFor(3), [a, b]);
    expect(a.link.last('match')!.hill).toMatchObject({ holderId: 0, contested: true });
    expect(b.link.last('match')!.hill!.contested).toBe(true);
    expect(a.state.stats.hillS).toBeCloseTo(before, 1);
    expect(b.state.stats.hillS).toBe(0);
  });

  it(`la zona se mueve a la anunciada a los ${HILL_ROTATE_S} s; se reaparece a los ${KOTH_RESPAWN_S} s y lejos de la zona`, () => {
    const { room, pump } = makeRoom('kingOfTheHill', { practiceTools: true });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    const first = a.link.last('match')!.hill!;
    pump(ticksFor(SPAWN_PROTECTION_S), [a, b]);

    // Muere Beto: a los 3 s (lo de Deathmatch) sigue muerto, a los 5 s reaparece, fuera de la zona.
    const gap = Math.ceil(PHYSICS_HZ / WEAPONS.pistol.fireRate / STEPS_PER_TICK) + 1;
    a.fire(head(b));
    pump(gap, [a, b]);
    a.fire(head(b));
    pump(1, [a, b]);
    expect(b.state.alive).toBe(false);
    pump(ticksFor(RESPAWN_S), [a, b]);
    expect(b.state.alive).toBe(false);
    pump(ticksFor(KOTH_RESPAWN_S - RESPAWN_S), [a, b]);
    expect(b.state.alive).toBe(true);
    const zone = testMap.hillZones![first.zone]!;
    expect(hillDistance(zone, b.state.body.x, b.state.body.z)).toBeGreaterThanOrEqual(HILL_SPAWN_CLEAR_M);
    // Ninguna baja suma puntos de la colina.
    expect(a.state.stats.kills).toBe(1);
    expect(a.state.stats.hillS).toBe(0);

    const elapsed = room.debugMatch().elapsedS;
    pump(ticksFor(HILL_ROTATE_S - elapsed - 1), [a, b]);
    expect(room.debugMatch().hill!.zone).toBe(first.zone);
    pump(ticksFor(2), [a, b]);
    expect(room.debugMatch().hill!.zone).toBe(first.next);
    expect(a.link.last('match')!.hill!.zone).toBe(first.next);
  });

  it(`termina al llegar a ${KOTH_SCORE_LIMIT} puntos, con el MVP por tiempo en la colina; la nueva partida vuelve a la primera zona`, { timeout: 60_000 }, () => {
    const { room, pump } = makeRoom('kingOfTheHill', { practiceTools: true });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    for (let s = 0; s < KOTH_SCORE_LIMIT + 10 && room.debugMatch().phase === 'playing'; s++) {
      const zone = testMap.hillZones![room.debugMatch().hill!.zone]!;
      if (!insideHill(zone, a.state.body.x, a.state.body.y, a.state.body.z)) toHill(room, a);
      pump(TICK_RATE, [a, b]);
    }
    expect(room.debugMatch().phase).toBe('ended');
    expect(a.link.last('match')).toMatchObject({ phase: 'ended', result: { reason: 'score', winner: a.id, winnerTeam: null, mvp: a.id } });
    expect(a.link.last('score')!.players.find((p) => p.id === a.id)!.hillS).toBe(KOTH_SCORE_LIMIT);

    pump(ticksFor(MATCH_END_SCREEN_S), [a, b]);
    expect(room.debugMatch().phase).toBe('playing');
    expect(a.link.last('match')).toMatchObject({ phase: 'playing', hill: { zone: 0, holderId: 0, contested: false } });
    expect(a.state.stats.hillS).toBeLessThan(1);
  });

  it('por equipos suma el equipo que está solo en la zona (los puntos viajan en el `match`)', () => {
    const { room, pump } = makeRoom('teamKingOfTheHill', { practiceTools: true });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    const c = new TestPlayer(room, 'Caro', '#39FF6A');
    const teams = room.debugMatch().teams;
    expect([teams.get(a.id), teams.get(b.id), teams.get(c.id)]).toEqual([0, 1, 0]);
    toHill(room, a);
    toHill(room, c);
    pump(ticksFor(5), [a, b, c]);
    const match = a.link.last('match')!;
    expect(match.hill).toMatchObject({ holderTeam: 0, holderId: 0, contested: false });
    expect(match.teamScores![0]).toBeGreaterThanOrEqual(4);
    expect(match.teamScores![1]).toBe(0);
    expect(a.state.stats.hillS).toBeGreaterThan(4);
    expect(c.state.stats.hillS).toBeGreaterThan(4);
  });

  describe('bots en la bodega del mapa 1', () => {
    let map: LoadedMap;
    beforeAll(() => {
      map = loadMap('industrial-complex');
    });

    it('van a la zona, la pelean y suman puntos, también después de que se mueve', { timeout: 60_000 }, () => {
      const { room, tick } = makeRoom('teamKingOfTheHill', { map: map.def, world: map.grid });
      expect(room.addBots(8)).toBe(8);
      // (la zona siguiente sale al azar: puede volver a una anterior, así que se cuentan los cambios)
      let moves = 0;
      let zone = room.debugMatch().hill!.zone;
      const scoredIn = new Set<number>();
      let last = [0, 0];
      for (let i = 0; i < ticksFor(150); i++) {
        tick();
        const m = room.debugMatch();
        if (m.hill!.zone !== zone) moves++;
        zone = m.hill!.zone;
        const scores = m.teamScores!;
        if (scores[0] + scores[1] > last[0]! + last[1]!) scoredIn.add(m.hill!.zone);
        last = scores;
      }
      const m = room.debugMatch();
      expect(moves).toBeGreaterThanOrEqual(2);
      // Sumaron en más de una zona (la siguieron al moverse).
      expect(scoredIn.size).toBeGreaterThanOrEqual(2);
      expect(m.teamScores![0] + m.teamScores![1]).toBeGreaterThanOrEqual(30);
      for (let id = 1; id <= 8; id++) expect(room.debugPlayer(id)!.rejected).toEqual({});
    });
  });
});

describe('rondas en la sala (Duelo y Eliminación)', () => {
  /** Centro de los pies en el punto de la base `side` del mapa de prueba (m). */
  const baseX = (side: 0 | 1): number => (testMap.teamSpawns![side][0]!.pos.x + 0.5) * V;
  const gap = Math.ceil(PHYSICS_HZ / WEAPONS.pistol.fireRate / STEPS_PER_TICK) + 1;
  type Pump = (ticks: number, players: TestPlayer[]) => void;

  /** `shooter` mata a `victim` con tiros a la cabeza (recargando si hace falta). */
  function kill(pump: Pump, shooter: TestPlayer, victim: TestPlayer, others: TestPlayer[] = []): void {
    const everyone = [shooter, victim, ...others];
    for (let shot = 0; shot < 12 && victim.state.alive; shot++) {
      if (shooter.state.mag === 0) {
        shooter.reload();
        pump(ticksFor(WEAPONS[shooter.state.weapon].reloadS), everyone);
      }
      shooter.fire(head(victim), shooter.state.weapon);
      pump(gap, everyone);
    }
    expect(victim.state.alive).toBe(false);
  }

  /** Lleva la ronda hasta que se pelea (termina la pausa y la congelación). */
  function toLive(room: Room, pump: Pump, players: TestPlayer[]): void {
    for (let i = 0; i < ticksFor(ROUND_END_S + ROUND_FREEZE_S + 1) && room.debugMatch().round!.phase !== 'live'; i++) pump(1, players);
    expect(room.debugMatch().round!.phase).toBe('live');
  }

  it('Duelo: congelación sin caminar ni disparar; el muerto no reaparece; la ronda nueva lleva a cada uno a su base', () => {
    const { room, pump } = makeRoom('duel');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    expect(a.link.last('match')).toMatchObject({ mode: 'duel', round: { number: 0, phase: 'waiting' }, teamScores: [0, 0] });
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    pump(1, [a, b]);
    expect(a.link.last('match')!.round).toMatchObject({ number: 1, phase: 'freeze', alive: [1, 1], players: [1, 1] });
    expect(a.state.body.x).toBeCloseTo(baseX(0), 3);
    expect(b.state.body.x).toBeCloseTo(baseX(1), 3);
    expect(a.state.protected).toBe(false);

    // Congelados: mira alrededor, pero no camina, no salta ni dispara, y nadie recibe daño.
    const y = a.state.body.y;
    a.send(20, { forward: 1, yaw: 1.2, buttons: 1 });
    a.fire(head(b));
    pump(3, [b]);
    expect(a.state.body.x).toBeCloseTo(baseX(0), 3);
    expect(a.state.body.y).toBeCloseTo(y, 3);
    expect(a.state.mag).toBe(WEAPONS.pistol.magazine);
    expect(b.state.hp).toBe(PLAYER_HP);

    toLive(room, pump, [a, b]);
    expect(a.link.last('match')!.round!.leftS).toBeCloseTo(DUEL_ROUND_S, 0);
    for (let i = 0; i < 20; i++) {
      a.send(STEPS_PER_TICK, { forward: 1, yaw: Math.PI / 2 });
      pump(1, [b]);
    }
    expect(Math.abs(a.state.body.x - baseX(0))).toBeGreaterThan(1);

    // A toma un rifle y elimina a B: gana la ronda; B no reaparece.
    a.grab('rifle');
    pump(Math.ceil((WEAPON_SWITCH_S * PHYSICS_HZ) / STEPS_PER_TICK) + 1, [a, b]);
    expect(a.state.weapon).toBe('rifle');
    kill(pump, a, b);
    pump(1, [a, b]);
    expect(a.link.last('match')).toMatchObject({ round: { number: 1, phase: 'over', winner: 0, alive: [1, 0] }, teamScores: [1, 0] });
    pump(ticksFor(RESPAWN_S), [a, b]);
    expect(b.state.alive).toBe(false);
    expect(b.link.last('snapshot')!.me).toMatchObject({ dead: true, respawnS: 0 });

    // Ronda 2: drops nuevos; A conserva su rifle y B vuelve con la pistola, cada uno en su base.
    const seed = room.debugLoot().seed;
    pump(ticksFor(ROUND_END_S), [a, b]);
    expect(a.link.last('match')!.round).toMatchObject({ number: 2, phase: 'freeze', winner: null, alive: [1, 1] });
    expect(room.debugLoot().seed).not.toBe(seed);
    expect(a.state).toMatchObject({ alive: true, hp: PLAYER_HP, weapon: 'rifle', primary: { weapon: 'rifle' } });
    expect(b.state).toMatchObject({ alive: true, hp: PLAYER_HP, weapon: 'pistol', primary: null });
    expect(a.link.last('respawn')).toMatchObject({ keep: true });
    expect(b.link.last('respawn')).toMatchObject({ keep: false });
    expect(a.state.body.x).toBeCloseTo(baseX(0), 3);
    expect(b.state.body.x).toBeCloseTo(baseX(1), 3);
    // Las estadísticas siguen (el marcador se pone en cero solo al empezar la partida).
    expect(a.state.stats.kills).toBe(1);
  });

  it(`Duelo a ${DUEL_ROUNDS_TO_WIN} rondas: cambian de lado después de la ${sideSwapRound(MODES.duel)} y gana el primero en llegar`, { timeout: 30_000 }, () => {
    const { room, pump } = makeRoom('duel');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    for (let r = 1; r <= DUEL_ROUNDS_TO_WIN; r++) {
      toLive(room, pump, [a, b]);
      const swapped = r > sideSwapRound(MODES.duel);
      expect(room.debugMatch().round).toMatchObject({ number: r, swapped });
      expect(a.state.body.x).toBeCloseTo(baseX(swapped ? 1 : 0), 3);
      kill(pump, a, b);
      pump(1, [a, b]);
    }
    expect(room.debugMatch().phase).toBe('ended');
    expect(b.link.last('match')).toMatchObject({ phase: 'ended', teamScores: [DUEL_ROUNDS_TO_WIN, 0], result: { reason: 'score', winner: 0, winnerTeam: 0, mvp: a.id } });
    // Partida nueva: marcador en cero, ronda 1 sin cambio de lado.
    pump(ticksFor(MATCH_END_SCREEN_S + 0.5), [a, b]);
    expect(a.link.last('match')).toMatchObject({ phase: 'playing', teamScores: [0, 0], round: { number: 1, phase: 'freeze', swapped: false } });
    expect(a.state).toMatchObject({ alive: true, weapon: 'pistol', stats: { kills: 0, deaths: 0 } });
    expect(a.state.body.x).toBeCloseTo(baseX(0), 3);
  });

  it('quien entra en medio de una ronda mira como espectador y aparece al empezar la siguiente', () => {
    const { room, pump } = makeRoom('elimination');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    toLive(room, pump, [a, b]);
    const c = new TestPlayer(room, 'Caro', '#B6FF00');
    expect(room.debugMatch().teams.get(c.id)).toBe(0);
    expect(c.state.alive).toBe(false);
    pump(ticksFor(RESPAWN_S + 1), [a, b, c]);
    expect(c.state.alive).toBe(false);
    expect(c.link.last('snapshot')!.me).toMatchObject({ dead: true, respawnS: 0 });
    expect(a.link.last('match')!.round).toMatchObject({ alive: [1, 1], players: [2, 1] });
    kill(pump, a, b, [c]);
    pump(ticksFor(ROUND_END_S) + 1, [a, b, c]);
    expect(room.debugMatch().round).toMatchObject({ number: 2, phase: 'freeze', alive: [2, 1] });
    expect(c.state).toMatchObject({ alive: true, hp: PLAYER_HP, weapon: 'pistol' });
  });

  it('las granadas no duran de una ronda a la otra y lo recogido no reaparece dentro de la ronda', () => {
    const { room, pump } = makeRoom('elimination');
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    toLive(room, pump, [a, b]);
    const before = room.debugLoot().items.length;
    expect(before).toBeGreaterThan(0);
    a.grab('smoke');
    pump(2, [a, b]);
    expect(a.state.grenades).toEqual(['smoke']);
    room.receiveCombat(a.id, { t: 'throw', seq: a.seq, kind: 'smoke', origin: a.eye, yaw: 0, pitch: 0, soft: true });
    pump(ticksFor(3), [a, b]);
    expect(room.debugGrenades().zones).toBe(1);
    kill(pump, a, b);
    pump(ticksFor(ROUND_END_S) + 2, [a, b]);
    expect(room.debugMatch().round!.number).toBe(2);
    expect(room.debugGrenades()).toEqual({ live: 0, zones: 0 });
    expect(room.debugLoot().pending).toBe(0);
  });

  describe('con bots en la bodega del mapa 1', () => {
    let map: LoadedMap;
    beforeAll(() => {
      map = loadMap('industrial-complex');
    });

    it('Eliminación 5v5: las rondas terminan por eliminación, nadie reaparece en medio y en la congelación nadie se mueve', { timeout: 120_000 }, () => {
      const { room, tick } = makeRoom('elimination', { map: map.def, world: map.grid });
      expect(room.addBots(BOTS_MAX)).toBe(MODES.elimination.maxPlayers - 1);
      const ids = [...room.debugMatch().teams.keys()];
      let wiped = 0;
      let timedOut = 0;
      let lastPhase = '';
      let frozenAt: Map<number, number> | null = null;
      let lastAlive = [0, 0];
      for (let i = 0; i < ticksFor(8 * 60) && room.debugMatch().phase === 'playing'; i++) {
        tick();
        const round = room.debugMatch().round!;
        if (round.phase === 'live' && lastPhase === 'live') {
          // Nadie revive dentro de la ronda.
          expect(round.alive[0]).toBeLessThanOrEqual(lastAlive[0]!);
          expect(round.alive[1]).toBeLessThanOrEqual(lastAlive[1]!);
        }
        if (round.phase === 'freeze') {
          frozenAt ??= new Map(ids.map((id) => [id, room.debugPlayer(id)!.body.x]));
          for (const id of ids) expect(room.debugPlayer(id)!.body.x).toBeCloseTo(frozenAt.get(id)!, 3);
        } else {
          frozenAt = null;
        }
        if (round.phase === 'over' && lastPhase === 'live') {
          if (round.alive[0] === 0 || round.alive[1] === 0) wiped++;
          else timedOut++;
        }
        lastPhase = round.phase;
        lastAlive = round.alive;
      }
      expect(wiped).toBeGreaterThanOrEqual(3);
      expect(wiped).toBeGreaterThan(timedOut);
      for (const id of ids) expect(room.debugPlayer(id)!.rejected).toEqual({});
    });

    it('Duelo con un bot: el bot sale a buscar al rival y gana rondas', { timeout: 120_000 }, () => {
      const { room, pump } = makeRoom('duel', { map: map.def, world: map.grid });
      expect(room.addBots(BOTS_MAX)).toBe(1);
      const a = new TestPlayer(room, 'Ana', '#00E5FF');
      let botWins = 0;
      for (let i = 0; i < 3 * (DUEL_ROUND_S + ROUND_FREEZE_S + ROUND_END_S) * TICK_RATE && room.debugMatch().phase === 'playing'; i++) {
        pump(1, [a]);
        botWins = room.debugMatch().teamScores![room.debugMatch().teams.get(a.id) === 0 ? 1 : 0];
        if (botWins >= 2) break;
      }
      expect(botWins).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('Último en pie en la sala (mapa completo)', () => {
  let map: LoadedMap;
  beforeAll(() => {
    map = loadMap('industrial-complex');
  });
  /** Una zona rápida para las pruebas: quieta 6 s, se cierra cada 6 s en 2 s. */
  const FAST: ZoneSchedule = { initialWaitS: 6, intervalS: 6, shrinkS: 2 };
  const center = () => ({ x: (map.def.size.x * V) / 2, z: (map.def.size.z * V) / 2 });

  /** Pies sobre el primer piso desde el suelo del mapa en la columna (x, z) en metros. */
  function surfaceAt(x: number, z: number): number {
    const vx = Math.floor(x / V);
    const vz = Math.floor(z / V);
    for (let y = map.def.groundLevel; y < map.def.size.y - 4; y++) {
      if (map.grid.get(vx, y, vz) === 0 && map.grid.get(vx, y + 1, vz) === 0 && map.grid.get(vx, y + 2, vz) === 0 && map.grid.get(vx, y + 3, vz) === 0) return y * V;
    }
    throw new Error('sin piso');
  }

  it('con dos empieza: cada uno en un spawn al azar dentro de la zona y lejos del otro; afuera, la zona quita vida según la etapa', () => {
    const { room, pump } = makeRoom('lastStanding', { map: map.def, world: map.grid, practiceTools: true, zoneSchedule: FAST });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    const b = new TestPlayer(room, 'Beto', '#FF2BD6');
    pump(2, [a, b]);
    const match = a.link.last('match')!;
    expect(match.royale).toMatchObject({ phase: 'live', alive: 2, players: 2, zone: { phase: 'wait', stage: 0 } });
    const c = center();
    for (const p of [a, b]) {
      const d = Math.hypot(p.state.body.x - c.x, p.state.body.z - c.z);
      expect(d).toBeLessThanOrEqual(ROYALE_SPAWN_MAX_R_M + 1);
      expect(p.state.alive).toBe(true);
    }
    expect(Math.hypot(a.state.body.x - b.state.body.x, a.state.body.z - b.state.body.z)).toBeGreaterThanOrEqual(ROYALE_SPAWN_GAP_M);

    // Ana, afuera (en la esquina del mapa); Beto se queda adentro.
    const ox = 20;
    const oz = 20;
    expect(Math.hypot(ox - c.x, oz - c.z)).toBeGreaterThan(ZONE_START_RADIUS_M);
    a.teleport(ox, surfaceAt(ox, oz) + 0.05, oz);
    pump(ticksFor(0.5), [a, b]);
    const hp0 = a.state.hp;
    pump(ticksFor(3), [a, b]);
    const lost0 = hp0 - a.state.hp;
    expect(lost0).toBeGreaterThanOrEqual(2 * zoneDps(0, FAST));
    expect(lost0).toBeLessThanOrEqual(4 * zoneDps(0, FAST));
    expect(b.state.hp).toBe(PLAYER_HP);
    expect(a.link.all('hurt').at(-1)).toMatchObject({ attacker: 0, cause: 'zone' });

    // En la etapa 1 (quieta, después del primer cierre) duele más.
    const hold1 = FAST.initialWaitS + FAST.shrinkS + 0.5;
    pump(ticksFor(hold1 - 4), [a, b]);
    expect(a.link.last('match')!.royale!.zone).toMatchObject({ phase: 'hold', stage: 1 });
    const hp1 = a.state.hp;
    pump(ticksFor(3), [a, b]);
    const lost1 = hp1 - a.state.hp;
    expect(lost1).toBeGreaterThanOrEqual(2 * zoneDps(hold1, FAST));
    expect(lost1).toBeGreaterThan(lost0);
  });

  it('el eliminado ya no reaparece y mira: el servidor le manda a todos los vivos, también a los lejanos', () => {
    const { room, pump, tick } = makeRoom('lastStanding', { map: map.def, world: map.grid, practiceTools: true, zoneSchedule: FAST });
    const a = new TestPlayer(room, 'Ana', '#00E5FF');
    expect(room.addBots(5)).toBe(5);
    pump(2, [a]);
    // Ana se tira a la zona hasta caer.
    a.teleport(20, surfaceAt(20, 20) + 0.05, 20);
    for (let i = 0; i < ticksFor(200) && a.state.alive; i++) {
      a.send(STEPS_PER_TICK);
      tick();
    }
    expect(a.state.alive).toBe(false);
    expect(a.link.all('kill').at(-1)).toMatchObject({ victim: a.id, killer: 0, cause: 'zone' });
    pump(ticksFor(RESPAWN_S + 2), [a]);
    expect(a.state.alive).toBe(false);
    const alive = [1, 2, 3, 4, 5, 6].filter((id) => id !== a.id && room.debugPlayer(id)?.alive);
    expect(alive.length).toBeGreaterThan(1);
    expect(a.link.last('snapshot')!.players.map((p) => p.id).sort()).toEqual(alive.sort());
  });

  it(`una partida completa con ${BOTS_MAX} bots: la zona los junta, cada uno queda en su puesto y gana el último en pie`, { timeout: 120_000 }, () => {
    const { room, tick } = makeRoom('lastStanding', { map: map.def, world: map.grid, zoneSchedule: { initialWaitS: 25, intervalS: 15, shrinkS: 5 } });
    expect(room.addBots(BOTS_MAX)).toBe(ROYALE_MAX_PLAYERS - 1);
    const watcher = new TestPlayer(room, 'Ana', '#00E5FF');
    let ticks = 0;
    let staleTicks = 0;
    let prevAlive = -1;
    while (room.debugMatch().phase === 'playing' && ticks < ticksFor(400)) {
      watcher.send(STEPS_PER_TICK);
      tick();
      ticks++;
      // Los vivos del `match` siguen a los de verdad (con un tick de atraso como mucho).
      const alive = [...Array(ROYALE_MAX_PLAYERS).keys()].filter((i) => room.debugPlayer(i + 1)?.alive).length;
      const said = watcher.link.last('match')!.royale!.alive;
      if (said !== alive && said !== prevAlive) staleTicks++;
      prevAlive = alive;
    }
    expect(staleTicks).toBe(0);
    const m = room.debugMatch();
    expect(m.phase).toBe('ended');
    const final = watcher.link.last('score')!;
    const places = final.players.map((p) => p.place);
    // Todos los que jugaron tienen puesto; el ganador es el #1 (o hubo empate en el #1).
    expect(places.every((p) => p >= 1 && p <= ROYALE_MAX_PLAYERS)).toBe(true);
    if (m.result!.winner !== 0) {
      expect(final.players.find((p) => p.id === m.result!.winner)!.place).toBe(1);
      expect(places.filter((p) => p === 1)).toHaveLength(1);
    }
    expect(watcher.link.last('match')).toMatchObject({ phase: 'ended', royale: { phase: 'live', alive: m.result!.winner !== 0 ? 1 : 0 } });
    // Se mataron entre ellos y la zona terminó el trabajo.
    const kills = watcher.link.all('kill');
    expect(kills.filter((k) => k.killer !== 0).length).toBeGreaterThan(0);
    expect(kills.length).toBeGreaterThanOrEqual(ROYALE_MAX_PLAYERS - 1);
    for (let id = 1; id <= ROYALE_MAX_PLAYERS - 1; id++) expect(room.debugPlayer(id)!.rejected).toEqual({});
  });
});
