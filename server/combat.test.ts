import { describe, expect, it } from 'vitest';
import { Block } from '@cybershoot/shared/blocks';
import {
  DROP_RESPAWN_MAX_S,
  DROPPED_WEAPON_TTL_S,
  DROPS_ACTIVE,
  FIRE_ORIGIN_TOLERANCE_M,
  GRENADE_DROPS_ACTIVE,
  LAG_COMP_MAX_MS,
  PHYSICS_HZ,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HP,
  RESPAWN_S,
  SCORE_SEND_INTERVAL_S,
  SPAWN_PROTECTION_S,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
  WEAPON_SWITCH_S,
} from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import type { InputCommand } from '@cybershoot/shared/playerCommand';
import type { ServerMessage } from '@cybershoot/shared/protocol';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { AMMO_BOX_MAGS, isGrenadeId, isWeaponId, WEAPONS, type LootKind, type WeaponId } from '@cybershoot/shared/weapons';
import { newGun } from '@cybershoot/shared/loadout';
import { Room, type PlayerLink } from './room';

// Combate en red (fase 5): disparos validados por el servidor con compensación de lag, daño,
// headshots, caídas, muerte, reaparición con protección, marcador y anti-trampa de disparos.

const V = VOXEL_SIZE_M;
const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;

// Mundo de prueba: 200 × 48 × 64 voxeles (100 × 24 × 32 m), piso hasta y = 4 (2 m), una torre de
// 14 m sobre el piso (mata al caer), una plataforma de 8 m (media vida) y una pared baja.
const SIZE = { x: 200, y: 48, z: 64 };
const FLOOR_Y = 4;
const world = new VoxelGrid(SIZE.x, SIZE.y, SIZE.z);
world.fill(0, 0, 0, SIZE.x, FLOOR_Y, SIZE.z, Block.CONCRETE_DARK);
world.fill(150, FLOOR_Y, 4, 154, FLOOR_Y + 28, 8, Block.CONCRETE_DARK); // torre: 14 m
world.fill(170, FLOOR_Y, 4, 174, FLOOR_Y + 16, 8, Block.CONCRETE_DARK); // plataforma: 8 m
world.fill(100, FLOOR_Y, 50, 102, FLOOR_Y + 8, 60, Block.CONCRETE_DARK); // pared de 4 m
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
  // A y B quedan a 20 m, mirándose por el eje x.
  spawns: [
    { pos: { x: 20, y: FLOOR_Y, z: 32 }, yaw: -Math.PI / 2 },
    { pos: { x: 60, y: FLOOR_Y, z: 32 }, yaw: Math.PI / 2 },
    { pos: { x: 40, y: FLOOR_Y, z: 10 }, yaw: Math.PI },
  ],
  // Drops: lejos de los spawns (a más de 15 m) y de la pared.
  weaponSpawnPoints: [110, 120, 130, 140, 160, 180].flatMap((x) => [20, 40, 58].map((z) => ({ x, y: FLOOR_Y, z }))),
  medkitPoints: [],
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

interface Aim {
  yaw: number;
  pitch: number;
}

class TestPlayer {
  readonly link = new FakeLink();
  readonly id: number;
  seq = 0;
  seed = 0;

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

  /** Ojos según el servidor (de pie). */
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

  /** Mira desde sus ojos hacia un punto (m). */
  aimAt(x: number, y: number, z: number): Aim {
    const [ex, ey, ez] = this.eye;
    const dx = x - ex;
    const dy = y - ey;
    const dz = z - ez;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  /** Recoge el drop `id` (E, o solo al pasar). */
  pickup(id: number): void {
    this.room.receiveCombat(this.id, { t: 'pickup', seq: this.seq, id });
  }

  /** Pone `kind` en el piso a sus pies y lo recoge; devuelve el id del drop. */
  grab(kind: LootKind): number {
    const b = this.state.body;
    const id = this.room.debugPlaceDrop(kind, b.x, b.y + 0.1, b.z);
    this.pickup(id);
    return id;
  }

  fire(aim: Aim, options: { weapon?: WeaponId; tick?: number; origin?: [number, number, number]; seed?: number } = {}): void {
    this.room.receiveCombat(this.id, {
      t: 'fire',
      seq: this.seq,
      tick: options.tick ?? this.room.tick,
      origin: options.origin ?? this.eye,
      yaw: aim.yaw,
      pitch: aim.pitch,
      weapon: options.weapon ?? 'pistol',
      spread: 0,
      seed: options.seed ?? this.seed++,
    });
  }
}

function makeRoom(): { room: Room; clock: { t: number }; pump: (ticks: number, players: TestPlayer[]) => void } {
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
  // Como clientes reales: cada tick llegan 2 comandos de cada uno y pasa TICK_MS. Al final se
  // termina de aplicar lo que quedó en cola (un teletransporte es un comando de más).
  const pump = (ticks: number, players: TestPlayer[]): void => {
    const tick = (): void => {
      room.step();
      clock.t += TICK_MS;
    };
    for (let i = 0; i < ticks; i++) {
      for (const p of players) p.send(STEPS_PER_TICK);
      tick();
    }
    for (let guard = 0; guard < 30 && players.some((p) => p.state.queued > 0); guard++) tick();
  };
  return { room, clock, pump };
}

/** Sala con A y B a 20 m, ya sin la protección de aparición. */
function duel() {
  const ctx = makeRoom();
  const a = new TestPlayer(ctx.room, 'Ana', '#00E5FF');
  const b = new TestPlayer(ctx.room, 'Beto', '#FF2BD6');
  ctx.pump(Math.ceil((SPAWN_PROTECTION_S * 1000) / TICK_MS) + 2, [a, b]);
  return { ...ctx, a, b };
}

/** Centro del torso y de la cabeza de un jugador de pie (m). */
function chest(p: TestPlayer): [number, number, number] {
  const b = p.state.body;
  return [b.x, b.y + 1.24, b.z];
}
function head(p: TestPlayer): [number, number, number] {
  const b = p.state.body;
  return [b.x, b.y + 1.65, b.z];
}

/** Ticks que hay que esperar entre dos disparos del arma (con un tick de margen). */
function gap(weapon: WeaponId): number {
  return Math.ceil(PHYSICS_HZ / WEAPONS[weapon].fireRate / STEPS_PER_TICK) + 1;
}

/** Ticks que tarda en sacar un arma (con un tick de margen). */
const SWITCH_TICKS = Math.ceil((WEAPON_SWITCH_S * PHYSICS_HZ) / STEPS_PER_TICK) + 1;

describe('combate en red', () => {
  it('un disparo al torso hace el daño del arma, avisa al tirador y a la víctima', () => {
    const { a, b } = duel();
    a.fire(a.aimAt(...chest(b)));
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
    expect(a.link.last('hit')).toEqual({ t: 'hit', target: b.id, damage: WEAPONS.pistol.damage, head: false, killed: false });
    const hurt = b.link.last('hurt')!;
    expect(hurt).toMatchObject({ attacker: a.id, damage: WEAPONS.pistol.damage, hp: PLAYER_HP - WEAPONS.pistol.damage, cause: 'pistol' });
    // El indicador de daño apunta hacia el tirador.
    expect(hurt.x).toBeCloseTo(a.state.body.x, 3);
    // La víctima ve la trazadora del tirador, que termina en su cuerpo.
    expect(b.link.last('shot')).toMatchObject({ shooter: a.id, weapon: 'pistol', ends: [{ impact: 'body' }] });
  });

  it('a la cabeza hace HEADSHOT_MULT de daño', () => {
    const { a, b } = duel();
    a.fire(a.aimAt(...head(b)));
    expect(a.link.last('hit')).toMatchObject({ head: true, damage: Math.round(WEAPONS.pistol.damage * 2.5) });
  });

  it('mata, anota la baja y reaparece a los RESPAWN_S con vida llena, pistola y protección', () => {
    const { room, clock, pump, a, b } = duel();
    // El francotirador mata de un tiro a la cabeza.
    a.grab('sniper');
    pump(SWITCH_TICKS, [a, b]);
    a.fire(a.aimAt(...head(b)), { weapon: 'sniper' });
    expect(b.state).toMatchObject({ hp: 0, alive: false });
    expect(a.link.last('hit')).toMatchObject({ target: b.id, killed: true, head: true });
    for (const p of [a, b]) expect(p.link.last('kill')).toEqual({ t: 'kill', killer: a.id, victim: b.id, cause: 'sniper', headshot: true });
    expect(a.state.stats).toMatchObject({ kills: 1, headshots: 1, damage: PLAYER_HP });
    expect(b.state.stats).toMatchObject({ deaths: 1 });

    // Muerto: no se mueve, sus disparos no cuentan y sus comandos se confirman sin aplicarse.
    const deadAt = b.state.body.x;
    b.send(10, { forward: 1, yaw: Math.PI / 2 });
    b.fire(b.aimAt(...chest(a)));
    room.step();
    expect(b.link.last('snapshot')).toMatchObject({ ack: b.seq, me: { dead: true, hp: 0 } });
    expect(b.state.body.x).toBe(deadAt);
    expect(a.state.hp).toBe(PLAYER_HP);
    expect(b.link.last('snapshot')!.me.respawnS).toBeGreaterThan(RESPAWN_S - 0.2);
    expect(a.link.last('snapshot')!.players[0]!.flags & 64).toBe(64);

    // Reaparece.
    clock.t += RESPAWN_S * 1000;
    pump(1, [a, b]);
    expect(b.link.last('respawn')).toBeDefined();
    expect(b.state).toMatchObject({ hp: PLAYER_HP, alive: true, protected: true, weapon: 'pistol', mag: WEAPONS.pistol.magazine });
    expect(b.link.last('snapshot')!.me.protectedS).toBeGreaterThan(SPAWN_PROTECTION_S - 0.2);
  });

  it('la protección al aparecer evita el daño y se cancela al disparar', () => {
    const { room, pump } = makeRoom();
    const ana = new TestPlayer(room, 'Ana', '#00E5FF');
    const beto = new TestPlayer(room, 'Beto', '#FF2BD6');
    pump(2, [ana, beto]);
    expect(beto.state.protected).toBe(true);
    ana.fire(ana.aimAt(...chest(beto)));
    expect(beto.state.hp).toBe(PLAYER_HP);
    expect(ana.link.last('hit')).toBeUndefined();
    // Ana disparó: perdió su protección. Beto sigue protegido y le puede hacer daño.
    expect(ana.state.protected).toBe(false);
    expect(beto.state.protected).toBe(true);
    beto.fire(beto.aimAt(...chest(ana)));
    expect(ana.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
    expect(beto.state.protected).toBe(false);
    pump(gap('pistol'), [ana, beto]);
    ana.fire(ana.aimAt(...chest(beto)));
    expect(beto.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
  });

  it('compensación de lag: pega donde el tirador veía a la víctima, hasta LAG_COMP_MAX_MS atrás', () => {
    const { room, pump, a, b } = duel();
    const seenTick = room.tick;
    const seenAt = chest(b);
    // Beto se mueve 10 m de costado; Ana todavía lo ve donde estaba.
    b.teleport(b.state.body.x, b.state.body.y, b.state.body.z - 10);
    pump(2, [a, b]);
    a.fire(a.aimAt(...seenAt), { tick: seenTick });
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
    // Con lo que hay ahora, ese mismo disparo no le pega.
    pump(gap('pistol'), [a, b]);
    a.fire(a.aimAt(...seenAt), { tick: room.tick });
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
    // Más atrás que LAG_COMP_MAX_MS no se rebobina: tampoco le pega.
    pump(Math.ceil(LAG_COMP_MAX_MS / TICK_MS) + 2, [a, b]);
    a.fire(a.aimAt(...seenAt), { tick: seenTick });
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
  });

  it('las paredes detienen las balas', () => {
    const { pump, a, b } = duel();
    // Beto detrás de la pared de 4 m (x 50–51 m), Ana del otro lado.
    a.teleport(45, 2, 27);
    b.teleport(56, 2, 27);
    pump(2, [a, b]);
    a.fire(a.aimAt(...chest(b)));
    expect(b.state.hp).toBe(PLAYER_HP);
    expect(b.link.last('shot')!.ends[0]!.impact).toBe('wall');
  });

  it('el origen del disparo no se aleja más de FIRE_ORIGIN_TOLERANCE_M de los ojos ni atraviesa paredes', () => {
    const { pump, a, b } = duel();
    a.teleport(45, 2, 27);
    b.teleport(56, 2, 27);
    pump(2, [a, b]);
    // Un tramposo dice que dispara desde el otro lado de la pared, pegado a Beto.
    const [bx, by, bz] = chest(b);
    a.fire({ yaw: -Math.PI / 2, pitch: 0 }, { origin: [bx - 1, by, bz] });
    expect(b.state.hp).toBe(PLAYER_HP);
    // Al aire libre, un origen un poco corrido se acepta (la cámara suavizada no está en los ojos exactos).
    a.teleport(10, 2, 16);
    b.teleport(30, 2, 16);
    pump(gap('pistol'), [a, b]);
    const [ex, ey, ez] = a.eye;
    a.fire(a.aimAt(...chest(b)), { origin: [ex, ey - FIRE_ORIGIN_TOLERANCE_M * 0.5, ez] });
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
  });

  it('anti-trampa: no deja disparar más rápido que el arma, ni sin balas, ni recargando', () => {
    const { room, pump, a, b } = duel();
    const aim = { yaw: Math.PI, pitch: 0.3 }; // al aire
    a.fire(aim);
    a.fire(aim); // mismo instante: demasiado rápido
    expect(a.state.rejected.cadence).toBe(1);
    expect(a.state.mag).toBe(WEAPONS.pistol.magazine - 1);
    // Vacía el cargador a la cadencia justa.
    for (let i = 1; i < WEAPONS.pistol.magazine; i++) {
      pump(gap('pistol'), [a, b]);
      a.fire(aim);
    }
    expect(a.state.mag).toBe(0);
    pump(gap('pistol'), [a, b]);
    a.fire(aim);
    expect(a.state.rejected.empty).toBe(1);
    // Recarga: mientras dura no dispara; después sí, con el cargador lleno.
    room.receiveCombat(a.id, { t: 'reload', seq: a.seq });
    pump(gap('pistol'), [a, b]);
    a.fire(aim);
    expect(a.state.rejected.reloading).toBe(1);
    pump(Math.ceil(WEAPONS.pistol.reloadS * TICK_RATE), [a, b]);
    a.fire(aim);
    expect(a.state.mag).toBe(WEAPONS.pistol.magazine - 1);
  });

  it('anti-trampa: rechaza armas que no tiene, semillas repetidas y disparos mientras saca el arma', () => {
    const { pump, a, b } = duel();
    const aim = { yaw: Math.PI, pitch: 0.3 };
    a.fire(aim, { weapon: 'rifle' });
    expect(a.state.rejected.weapon).toBe(1);
    a.fire(aim, { seed: 5 });
    pump(gap('pistol'), [a, b]);
    a.fire(aim, { seed: 5 });
    expect(a.state.rejected.seed).toBe(1);
    a.grab('rifle');
    a.fire(aim, { weapon: 'rifle', seed: 6 });
    expect(a.state.rejected.switching).toBe(1);
    pump(SWITCH_TICKS, [a, b]);
    a.fire(aim, { weapon: 'rifle', seed: 7 });
    expect(a.state).toMatchObject({ weapon: 'rifle', mag: WEAPONS.rifle.magazine - 1 });
  });

  it('una ráfaga sostenida no supera la cadencia del arma aunque cada disparo use el margen', () => {
    const { pump, a, b } = duel();
    a.grab('rifle');
    pump(SWITCH_TICKS, [a, b]);
    // Un tramposo intenta un disparo cada 6 pasos (10/s) con un rifle de 9/s, durante 3 s.
    const attempts = 30;
    let accepted = 0;
    for (let i = 0; i < attempts; i++) {
      pump(3, [a, b]);
      const before = a.state.mag;
      a.fire({ yaw: Math.PI, pitch: 0.3 }, { weapon: 'rifle' });
      if (a.state.mag < before) accepted++;
    }
    expect(accepted).toBeLessThanOrEqual(Math.floor((WEAPONS.rifle.fireRate * attempts * 6) / PHYSICS_HZ) + 1);
    expect(a.state.rejected.cadence).toBeGreaterThan(0);
  });

  it('daño por caída: desde la plataforma de 8 m quita media vida; desde la torre de 14 m mata', () => {
    const { room, pump, a, b } = duel();
    // Plataforma (x 85–87 m, z 2–4 m, techo a 8 m sobre el piso): camina hacia el borde y cae.
    a.teleport(86, 20, 3);
    pump(2, [a, b]);
    expect(a.state.body.y).toBeCloseTo(FLOOR_Y * V + 8, 3);
    for (let i = 0; i < 60 && a.state.body.y > FLOOR_Y * V + 0.01; i++) {
      a.send(STEPS_PER_TICK, { forward: 1, yaw: Math.PI });
      room.step();
    }
    expect(a.state.hp).toBe(PLAYER_HP / 2);
    expect(a.link.last('hurt')).toMatchObject({ attacker: 0, cause: 'fall', damage: PLAYER_HP / 2 });

    // Torre (x 75–77 m): mata. Cuenta como muerte, sin baja para nadie.
    b.teleport(76, 20, 3);
    pump(2, [a, b]);
    for (let i = 0; i < 60 && b.state.alive; i++) {
      b.send(STEPS_PER_TICK, { forward: 1, yaw: Math.PI });
      room.step();
    }
    expect(b.state.alive).toBe(false);
    expect(a.link.last('kill')).toEqual({ t: 'kill', killer: 0, victim: b.id, cause: 'fall', headshot: false });
    expect(b.state.stats).toMatchObject({ deaths: 1, kills: 0 });
  });

  it('asistencia para quien hizo 40+ de daño a alguien que mató otro; el marcador llega a todos', () => {
    const { room, pump, a, b } = duel();
    const c = new TestPlayer(room, 'Caro', '#FFC23B');
    c.teleport(b.state.body.x, 2, b.state.body.z + 12);
    pump(Math.ceil((SPAWN_PROTECTION_S * 1000) / TICK_MS) + 2, [a, b, c]);
    // Ana le hace 50 (dos tiros), Caro lo remata.
    a.fire(a.aimAt(...chest(b)));
    pump(gap('pistol'), [a, b, c]);
    a.fire(a.aimAt(...chest(b)));
    expect(b.state.hp).toBe(PLAYER_HP - 2 * WEAPONS.pistol.damage);
    c.fire(c.aimAt(...chest(b)));
    pump(gap('pistol'), [a, b, c]);
    c.fire(c.aimAt(...chest(b)));
    expect(b.state.alive).toBe(false);
    expect(c.state.stats.kills).toBe(1);
    expect(a.state.stats).toMatchObject({ assists: 1, kills: 0, damage: 2 * WEAPONS.pistol.damage });
    pump(Math.ceil(SCORE_SEND_INTERVAL_S * TICK_RATE) + 1, [a, c]);
    const score = b.link.last('score')!;
    expect(score.players.find((p) => p.id === a.id)).toMatchObject({ assists: 1, damage: 50 });
    expect(score.players.find((p) => p.id === b.id)).toMatchObject({ deaths: 1 });
    expect(score.players.find((p) => p.id === c.id)).toMatchObject({ kills: 1 });
  });

  it('el disparo sale del estado del jugador en su comando aunque llegue después', () => {
    const { room, a, b } = duel();
    // Ana manda sus comandos y el servidor ya los aplicó; el disparo llega tarde pero cuenta igual.
    a.send(4);
    room.step();
    room.step();
    a.fire(a.aimAt(...chest(b)));
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
  });

  it('los eventos que llegan antes que su comando esperan a que se aplique', () => {
    const { room, a, b } = duel();
    a.send(STEPS_PER_TICK);
    a.fire(a.aimAt(...chest(b)));
    expect(b.state.hp).toBe(PLAYER_HP);
    room.step();
    expect(b.state.hp).toBe(PLAYER_HP - WEAPONS.pistol.damage);
  });
});

describe('drops en la sala (fase 6)', () => {
  /** Lo que hay en el piso según el último `drops` que recibió el jugador. */
  const floor = (p: TestPlayer) => p.link.last('drops')!.items;

  it('al entrar llega lo que hay en el piso: DROPS_ACTIVE drops en puntos del mapa, con armas llenas', () => {
    const { a } = duel();
    const items = floor(a);
    // Aparte, en los mismos puntos y nunca dos en uno, GRENADE_DROPS_ACTIVE paquetes de granada.
    expect(items.filter((i) => !isGrenadeId(i.kind))).toHaveLength(DROPS_ACTIVE);
    expect(items.filter((i) => isGrenadeId(i.kind))).toHaveLength(GRENADE_DROPS_ACTIVE);
    expect(new Set(items.map((i) => `${i.x},${i.z}`)).size).toBe(items.length);
    for (const item of items) {
      expect(item.ttlS).toBe(0);
      expect(item.y).toBeCloseTo(FLOOR_Y * V, 5);
      if (isWeaponId(item.kind)) expect(item).toMatchObject({ mag: newGun(item.kind).mag, reserve: newGun(item.kind).reserve });
    }
  });

  it('sin principal, recoger la toma y la saca; la lista nueva llega a todos', () => {
    const { room, pump, a, b } = duel();
    const id = a.grab('rifle');
    expect(a.state).toMatchObject({ active: 'primary', primary: { weapon: 'rifle', mag: 30, reserve: 60 } });
    a.fire({ yaw: Math.PI, pitch: 0.3 }, { weapon: 'rifle' });
    expect(a.state.rejected.switching).toBe(1); // la está sacando
    pump(SWITCH_TICKS, [a, b]);
    a.fire({ yaw: Math.PI, pitch: 0.3 }, { weapon: 'rifle' });
    expect(a.state.mag).toBe(29);
    for (const p of [a, b]) expect(floor(p).some((i) => i.id === id)).toBe(false);
    expect(a.link.last('loadout')).toBeUndefined();
    expect(room.debugLoot().items.some((i) => i.id === id)).toBe(false);
  });

  it('lejos no se recoge: el servidor le manda sus armas como las tiene', () => {
    const { room, a } = duel();
    const b = a.state.body;
    const id = room.debugPlaceDrop('smg', b.x + 3, b.y, b.z);
    a.pickup(id);
    expect(a.link.last('loadout')).toEqual({ t: 'loadout', primary: null, active: 'secondary' });
    expect(a.state.primary).toBeNull();
    expect(room.debugLoot().items.some((i) => i.id === id)).toBe(true);
  });

  it('dos a la vez: el segundo recibe sus armas y el arma es del primero', () => {
    const { room, pump, a, b } = duel();
    const at = a.state.body;
    b.teleport(at.x + 1, at.y, at.z);
    pump(2, [a, b]);
    const id = room.debugPlaceDrop('shotgun', at.x + 0.5, at.y, at.z);
    a.pickup(id);
    b.pickup(id);
    expect(a.state.primary?.weapon).toBe('shotgun');
    expect(b.state.primary).toBeNull();
    expect(b.link.last('loadout')).toMatchObject({ primary: null, active: 'secondary' });
  });

  it(`con principal, E la cambia: la propia queda en el piso con su munición y desaparece a los ${DROPPED_WEAPON_TTL_S} s`, () => {
    const { room, clock, pump, a, b } = duel();
    a.grab('rifle');
    pump(SWITCH_TICKS, [a, b]);
    for (let i = 0; i < 3; i++) {
      a.fire({ yaw: Math.PI, pitch: 0.3 }, { weapon: 'rifle' });
      pump(gap('rifle'), [a, b]);
    }
    expect(a.state.mag).toBe(27);
    const shotgun = a.grab('shotgun');
    expect(a.state).toMatchObject({ active: 'primary', primary: { weapon: 'shotgun', mag: 6, reserve: 12 } });
    room.step();
    const rifle = floor(b).find((i) => i.kind === 'rifle' && i.ttlS > 0)!;
    expect(rifle).toMatchObject({ mag: 27, reserve: 60, ttlS: DROPPED_WEAPON_TTL_S });
    expect(floor(b).some((i) => i.id === shotgun)).toBe(false);
    // La que dejó se puede volver a tomar (con su munición)...
    a.pickup(rifle.id);
    expect(a.state.primary).toEqual({ weapon: 'rifle', mag: 27, reserve: 60 });
    room.step();
    // ...y lo que queda en el piso desaparece a su tiempo.
    const left = floor(a).find((i) => i.kind === 'shotgun' && i.ttlS > 0)!;
    expect(left.ttlS).toBe(DROPPED_WEAPON_TTL_S);
    clock.t += DROPPED_WEAPON_TTL_S * 1000;
    room.step();
    expect(floor(a).some((i) => i.id === left.id)).toBe(false);
  });

  it(`caja de munición: suma ${AMMO_BOX_MAGS} cargadores a la reserva de la principal; sin principal no se recoge`, () => {
    const { room, a } = duel();
    const body = a.state.body;
    const box = room.debugPlaceDrop('ammo', body.x, body.y, body.z);
    a.pickup(box);
    expect(a.link.last('loadout')).toMatchObject({ primary: null });
    expect(room.debugLoot().items.some((i) => i.id === box)).toBe(true);
    a.grab('sniper');
    a.pickup(box);
    expect(a.state.primary).toEqual({ weapon: 'sniper', mag: 5, reserve: 10 + AMMO_BOX_MAGS * WEAPONS.sniper.magazine });
    expect(room.debugLoot().items.some((i) => i.id === box)).toBe(false);
  });

  it('al morir suelta la principal con su munición donde cayó, y reaparece solo con la pistola', () => {
    const { room, clock, pump, a, b } = duel();
    a.grab('sniper');
    b.grab('smg');
    pump(SWITCH_TICKS, [a, b]);
    const fell = { ...b.state.body };
    a.fire(a.aimAt(...head(b)), { weapon: 'sniper' });
    expect(b.state.alive).toBe(false);
    room.step();
    const smg = floor(a).find((i) => i.kind === 'smg' && i.ttlS > 0)!;
    expect(smg).toMatchObject({ mag: 30, reserve: 60, ttlS: DROPPED_WEAPON_TTL_S });
    expect(smg.x).toBeCloseTo(fell.x, 2);
    expect(smg.z).toBeCloseTo(fell.z, 2);
    expect(smg.y).toBeCloseTo(FLOOR_Y * V, 5);
    clock.t += RESPAWN_S * 1000;
    pump(1, [a, b]);
    expect(b.state).toMatchObject({ alive: true, primary: null, active: 'secondary', weapon: 'pistol' });
  });

  it('al irse o cortarse la conexión, lo que llevaba queda en el piso', () => {
    const { room, a, b } = duel();
    b.grab('rifle');
    room.disconnect(b.id, b.link);
    room.step();
    expect(floor(a).filter((i) => i.kind === 'rifle' && i.ttlS > 0)).toHaveLength(1);
  });

  it('un drop recogido vuelve a aparecer en otro punto del mapa', () => {
    const { room, clock, pump, a, b } = duel();
    const spawned = room.debugLoot().items.filter((i) => i.pool === 0);
    expect(spawned).toHaveLength(DROPS_ACTIVE);
    const target = spawned[0]!;
    a.teleport(target.x, target.y + 0.1, target.z);
    pump(2, [a, b]);
    a.pickup(target.id);
    expect(room.debugLoot()).toMatchObject({ pending: 1 });
    // En la sala de prueba todo está a la vista: sin nadie mirando, aparece en su tiempo.
    room.leave(a.id);
    room.leave(b.id);
    for (let i = 0; i < DROP_RESPAWN_MAX_S * TICK_RATE + 2; i++) {
      room.step();
      clock.t += TICK_MS;
    }
    const after = room.debugLoot();
    expect(after.pending).toBe(0);
    expect(after.items.filter((i) => i.pool === 0)).toHaveLength(DROPS_ACTIVE);
    expect(after.items.some((i) => i.point >= 0 && i.id > target.id && i.point === target.point)).toBe(false);
  });
});
