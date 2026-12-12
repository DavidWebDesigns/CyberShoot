import { describe, expect, it } from 'vitest';
import { BOTS_MAX } from './constants';
import { createBody } from './physics';
import { PITCH_LIMIT_RAD, type InputCommand } from './playerCommand';
import { MAX_COMMANDS_PER_MESSAGE, encodeMessage, parseClientMessage, parseServerMessage, type ServerMessage } from './protocol';

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('parseClientMessage', () => {
  it('acepta un ping válido', () => {
    expect(parseClientMessage('{"t":"ping","sentAt":123.5}')).toEqual({ t: 'ping', sentAt: 123.5 });
  });

  it('createRoom: modo y bots (sin modo, práctica; bots recortados a BOTS_MAX); modo desconocido o bots raros se rechazan', () => {
    expect(parseClientMessage('{"t":"createRoom"}')).toEqual({ t: 'createRoom', mode: 'practice', bots: 0 });
    expect(parseClientMessage('{"t":"createRoom","mode":"deathmatch","bots":5}')).toEqual({ t: 'createRoom', mode: 'deathmatch', bots: 5 });
    expect(parseClientMessage('{"t":"createRoom","mode":"teamDeathmatch","bots":999}')).toEqual({ t: 'createRoom', mode: 'teamDeathmatch', bots: BOTS_MAX });
    for (const raw of ['{"t":"createRoom","mode":"nuke"}', '{"t":"createRoom","bots":-1}', '{"t":"createRoom","bots":1.5}']) {
      expect(parseClientMessage(raw), raw).toBeNull();
    }
  });

  it('descarta campos que no son del mensaje', () => {
    expect(parseClientMessage('{"t":"ping","sentAt":1,"hp":9999}')).toEqual({ t: 'ping', sentAt: 1 });
  });

  it('rechaza JSON roto, valores que no son objetos y tipos desconocidos', () => {
    for (const raw of ['', '{', 'null', '42', '"ping"', '[]', '{"t":"nuke"}', '{}']) {
      expect(parseClientMessage(raw), raw).toBeNull();
    }
  });

  it('rechaza un ping con sentAt ausente, de otro tipo o no finito', () => {
    for (const raw of ['{"t":"ping"}', '{"t":"ping","sentAt":"1"}', '{"t":"ping","sentAt":null}', '{"t":"ping","sentAt":1e999}']) {
      expect(parseClientMessage(raw), raw).toBeNull();
    }
  });

  it('acepta joinRoom con o sin token y rechaza códigos, colores y tokens inválidos', () => {
    const join = { t: 'joinRoom', code: 'K7XQ2M', name: 'Ana', color: '#00E5FF', token: null };
    expect(parseClientMessage(JSON.stringify(join))).toEqual(join);
    expect(parseClientMessage(JSON.stringify({ ...join, token: TOKEN }))).toEqual({ ...join, token: TOKEN });
    for (const bad of [
      { ...join, code: 'K7XQ0M' },
      { ...join, code: 'K7XQ2' },
      { ...join, color: 'red' },
      { ...join, name: 42 },
      { ...join, name: 'x'.repeat(200) },
      { ...join, token: 'no-es-un-token' },
    ]) {
      expect(parseClientMessage(JSON.stringify(bad)), JSON.stringify(bad)).toBeNull();
    }
  });

  it('un input viaja como arreglos y vuelve igual', () => {
    const commands: InputCommand[] = [
      { seq: 1, forward: 1, strafe: -0.5, yaw: 0.25, pitch: -0.1, buttons: 5, speedMult: 1 },
      { seq: 2, forward: 0, strafe: 0, yaw: 0.3, pitch: 0, buttons: 0, speedMult: 0.9, teleport: [453.5, 7, 500.25] },
    ];
    expect(parseClientMessage(encodeMessage({ t: 'input', commands }))).toEqual({ t: 'input', commands });
  });

  it('recorta lo que se sale de rango en un comando en vez de confiar en el cliente', () => {
    const raw = JSON.stringify({ t: 'input', c: [[7, 5, -9, 10, 3, 255, 4]] });
    const parsed = parseClientMessage(raw);
    expect(parsed).toMatchObject({ t: 'input' });
    const [command] = (parsed as { commands: InputCommand[] }).commands;
    expect(command).toMatchObject({ seq: 7, forward: 1, strafe: -1, pitch: PITCH_LIMIT_RAD, buttons: 7, speedMult: 1 });
    expect(command!.yaw).toBeCloseTo(10 - 4 * Math.PI, 10);
  });

  it('rechaza inputs mal formados o demasiado largos', () => {
    const ok = [1, 0, 0, 0, 0, 0, 1];
    for (const c of [[[-1, 0, 0, 0, 0, 0, 1]], [[1.5, 0, 0, 0, 0, 0, 1]], [[1, 'a', 0, 0, 0, 0, 1]], [[1, 0, 0]], [[...ok, [1, 2]]], 'x']) {
      expect(parseClientMessage(JSON.stringify({ t: 'input', c })), JSON.stringify(c)).toBeNull();
    }
    const tooMany = Array.from({ length: MAX_COMMANDS_PER_MESSAGE + 1 }, (_, i) => [i + 1, 0, 0, 0, 0, 0, 1]);
    expect(parseClientMessage(JSON.stringify({ t: 'input', c: tooMany }))).toBeNull();
  });
});

describe('parseServerMessage', () => {
  it('acepta un pong válido y lo recupera tal cual tras codificarlo', () => {
    const pong = { t: 'pong', sentAt: 10, serverTime: 20 } as const;
    expect(parseServerMessage(encodeMessage(pong))).toEqual(pong);
  });

  it('rechaza un pong incompleto', () => {
    expect(parseServerMessage('{"t":"pong","sentAt":10}')).toBeNull();
  });

  it('welcome, lobby y error vuelven iguales', () => {
    const messages: ServerMessage[] = [
      { t: 'welcome', playerId: 3, roomCode: 'K7XQ2M', mapId: 'industrial-complex', token: TOKEN, name: 'Ana', color: '#00E5FF', colorAdjusted: false, resumed: true, yaw: 1.5, tick: 99, mode: 'deathmatch' },
      {
        t: 'lobby',
        hostId: 1,
        players: [
          { id: 1, name: 'Ana', color: '#00E5FF', team: 0, bot: false },
          { id: 3, name: 'BOT Byte', color: '#FF2BD6', team: 1, bot: true },
        ],
      },
      { t: 'error', code: 'roomFull', message: 'La sala está llena' },
      { t: 'roomCreated', code: 'K7XQ2M' },
    ];
    for (const message of messages) expect(parseServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('el snapshot conserva el cuerpo propio exacto y redondea a los demás al milímetro', () => {
    const you = createBody(453.123456789, 6, 500.987654321);
    you.vy = -3.3333333333;
    const snapshot: ServerMessage = {
      t: 'snapshot',
      tick: 120,
      ack: 57,
      you,
      me: {
        hp: 75,
        dead: false,
        respawnS: 0,
        protectedS: 1.25,
        grenades: ['smoke', 'frag', 'frag'],
        medkits: 1,
        healingS: 0.5,
        status: [
          { id: 'poisoned', remainingS: 4.25, strength: 1 },
          { id: 'slowed', remainingS: 2, strength: 0.45 },
        ],
      },
      players: [{ id: 2, x: 10.12345, y: 6, z: 20.98765, yaw: 1.23456, pitch: -0.5, flags: 3 }],
    };
    const parsed = parseServerMessage(encodeMessage(snapshot));
    expect(parsed).toEqual({ ...snapshot, players: [{ id: 2, x: 10.123, y: 6, z: 20.988, yaw: 1.235, pitch: -0.5, flags: 3 }] });
  });

  it('rechaza un snapshot con el cuerpo incompleto o sin el estado propio', () => {
    const you: Record<string, unknown> = { ...createBody(1, 2, 3) };
    expect(parseServerMessage(JSON.stringify({ t: 'snapshot', k: 1, a: 0, y: you, m: [100, 0, 0, 0], p: [] }))).not.toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'snapshot', k: 1, a: 0, y: you, p: [] }))).toBeNull();
    delete you['coyoteS'];
    expect(parseServerMessage(JSON.stringify({ t: 'snapshot', k: 1, a: 0, y: you, m: [100, 0, 0, 0], p: [] }))).toBeNull();
  });

  it('match: el estado de la partida, la zona de la colina, la ronda y el resultado vuelven iguales; un modo desconocido se rechaza', () => {
    const messages: ServerMessage[] = [
      { t: 'match', mode: 'deathmatch', phase: 'playing', timeLeftS: 512.5, scoreLimit: 25, teamScores: null, hill: null, round: null, royale: null, result: null },
      { t: 'match', mode: 'teamDeathmatch', phase: 'ended', timeLeftS: 14, scoreLimit: 50, teamScores: [50, -1], hill: null, round: null, royale: null, result: { reason: 'score', winner: 0, winnerTeam: 0, mvp: 3 } },
      { t: 'match', mode: 'deathmatch', phase: 'ended', timeLeftS: 3, scoreLimit: 25, teamScores: null, hill: null, round: null, royale: null, result: { reason: 'time', winner: 0, winnerTeam: null, mvp: 2 } },
      {
        t: 'match',
        mode: 'teamKingOfTheHill',
        phase: 'playing',
        timeLeftS: 431.2,
        scoreLimit: 150,
        teamScores: [12, 40],
        hill: { zone: 2, next: 4, moveInS: 7.5, holderTeam: 1, holderId: 0, contested: false },
        round: null,
        royale: null,
        result: null,
      },
      {
        t: 'match',
        mode: 'kingOfTheHill',
        phase: 'playing',
        timeLeftS: 300,
        scoreLimit: 150,
        teamScores: null,
        hill: { zone: 0, next: 3, moveInS: 60, holderTeam: null, holderId: 0, contested: true },
        round: null,
        royale: null,
        result: null,
      },
      {
        t: 'match',
        mode: 'elimination',
        phase: 'playing',
        timeLeftS: 0,
        scoreLimit: 8,
        teamScores: [3, 5],
        hill: null,
        round: { number: 9, phase: 'over', leftS: 4.2, winner: 1, alive: [0, 2], players: [5, 4], swapped: true },
        royale: null,
        result: null,
      },
      {
        t: 'match',
        mode: 'duel',
        phase: 'playing',
        timeLeftS: 0,
        scoreLimit: 5,
        teamScores: [0, 0],
        hill: null,
        round: { number: 0, phase: 'waiting', leftS: 0, winner: null, alive: [1, 0], players: [1, 0], swapped: false },
        royale: null,
        result: null,
      },
      {
        t: 'match',
        mode: 'lastStanding',
        phase: 'playing',
        timeLeftS: 0,
        scoreLimit: 0,
        teamScores: null,
        hill: null,
        round: null,
        royale: {
          phase: 'live',
          alive: 17,
          players: 24,
          joinS: 0,
          zone: { phase: 'shrink', stage: 2, leftS: 12.5, circle: { x: 480, z: 512, r: 400 }, next: { x: 470, z: 530, r: 300 }, dps: 2 },
        },
        result: null,
      },
      {
        t: 'match',
        mode: 'lastStanding',
        phase: 'playing',
        timeLeftS: 0,
        scoreLimit: 0,
        teamScores: null,
        hill: null,
        round: null,
        royale: { phase: 'waiting', alive: 1, players: 1, joinS: 0, zone: null },
        result: null,
      },
    ];
    for (const message of messages) expect(parseServerMessage(encodeMessage(message))).toEqual(message);
    expect(parseServerMessage(JSON.stringify({ ...messages[0], mode: 'battleRoyale' }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[1], teamScores: [1] }))).toBeNull();
    const hill = { zone: 2, next: 4, moveInS: 7.5, holderTeam: 1, holderId: 0, contested: false };
    expect(parseServerMessage(JSON.stringify({ ...messages[3], hill: { ...hill, holderTeam: 2 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[3], hill: { ...hill, zone: -1 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[3], hill: { ...hill, contested: 'no' } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[3], hill: undefined }))).toBeNull();
    const round = { number: 9, phase: 'over', leftS: 4.2, winner: 1, alive: [0, 2], players: [5, 4], swapped: true };
    expect(parseServerMessage(JSON.stringify({ ...messages[5], round: { ...round, phase: 'warmup' } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[5], round: { ...round, winner: 3 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[5], round: { ...round, alive: [1, -1] } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[5], round: { ...round, players: [5] } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[5], round: undefined }))).toBeNull();
    // Último en pie: la zona tiene que ser un círculo válido de una fase conocida.
    const royale = (messages[7] as unknown as { royale: { zone: Record<string, unknown> } }).royale;
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: undefined }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: { ...royale, phase: 'lobby' } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: { ...royale, alive: -1 } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: { ...royale, zone: { ...royale.zone, phase: 'storm' } } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: { ...royale, zone: { ...royale.zone, circle: { x: 1, z: 2, r: 0 } } } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...messages[7], royale: { ...royale, zone: { ...royale.zone, next: { x: 1, z: 2 } } } }))).toBeNull();
  });

  it('hit, hurt, kill, respawn y score vuelven iguales', () => {
    const messages: ServerMessage[] = [
      { t: 'hit', target: 2, damage: 63, head: true, killed: false },
      { t: 'hurt', attacker: 0, x: 12.5, z: -3, damage: 50, hp: 50, cause: 'fall' },
      { t: 'hurt', attacker: 0, x: 400, z: 380, damage: 4, hp: 46, cause: 'zone' },
      { t: 'kill', killer: 0, victim: 5, cause: 'zone', headshot: false },
      { t: 'kill', killer: 1, victim: 2, cause: 'sniper', headshot: true },
      { t: 'respawn', yaw: -1.5, keep: false },
      { t: 'respawn', yaw: 0.5, keep: true },
      { t: 'score', players: [{ id: 1, kills: 3, deaths: 1, assists: 2, damage: 340, headshots: 1, hillS: 75, pingMs: 42, place: 0 }] },
      { t: 'score', players: [{ id: 7, kills: 5, deaths: 1, assists: 0, damage: 610, headshots: 2, hillS: 0, pingMs: 0, place: 3 }] },
    ];
    for (const message of messages) expect(parseServerMessage(encodeMessage(message))).toEqual(message);
  });

  it('un shot viaja compacto (centímetros) con el tipo de impacto y la cara de la pared', () => {
    const shot: ServerMessage = {
      t: 'shot',
      shooter: 4,
      weapon: 'shotgun',
      from: [10.123, 3.6, 20.987],
      ends: [
        { x: 30.456, y: 3.2, z: 20.001, impact: 'body', face: 0 },
        { x: 50, y: 4, z: 21, impact: 'wall', face: 5 },
        { x: 50, y: 4, z: 21, impact: 'none', face: 0 },
      ],
    };
    expect(parseServerMessage(encodeMessage(shot))).toEqual({
      ...shot,
      from: [10.12, 3.6, 20.99],
      ends: [
        { x: 30.46, y: 3.2, z: 20, impact: 'body', face: 0 },
        { x: 50, y: 4, z: 21, impact: 'wall', face: 5 },
        { x: 50, y: 4, z: 21, impact: 'none', face: 0 },
      ],
    });
    expect(parseServerMessage(JSON.stringify({ t: 'shot', s: 1, w: 'pistol', f: [0, 0, 0], e: [[0, 0, 0, 9]] }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'shot', s: 1, w: 'laser', f: [0, 0, 0], e: [] }))).toBeNull();
  });

  it('drops viaja compacto (centímetros, segundos enteros) y loadout vuelve igual', () => {
    const drops: ServerMessage = {
      t: 'drops',
      items: [
        { id: 4, kind: 'rifle', x: 500.254, y: 6, z: 480.5, mag: 27, reserve: 60, ttlS: 0 },
        { id: 9, kind: 'ammo', x: 1.5, y: 2, z: 3, mag: 0, reserve: 0, ttlS: 0.3 },
      ],
    };
    expect(parseServerMessage(encodeMessage(drops))).toEqual({
      t: 'drops',
      items: [
        { id: 4, kind: 'rifle', x: 500.25, y: 6, z: 480.5, mag: 27, reserve: 60, ttlS: 0 },
        // Algo por vencer nunca llega como 0 ("no desaparece").
        { id: 9, kind: 'ammo', x: 1.5, y: 2, z: 3, mag: 0, reserve: 0, ttlS: 1 },
      ],
    });
    for (const loadout of [
      { t: 'loadout', primary: { weapon: 'sniper', mag: 2, reserve: 10 }, active: 'primary' },
      { t: 'loadout', primary: null, active: 'secondary' },
    ] as ServerMessage[]) {
      expect(parseServerMessage(encodeMessage(loadout))).toEqual(loadout);
    }
  });

  it('rechaza drops con tipos que no salen del piso y loadout con la pistola como principal', () => {
    expect(parseServerMessage('{"t":"drops","d":[[1,"pistol",0,0,0,12,0,0]]}')).toBeNull();
    expect(parseServerMessage('{"t":"drops","d":[[1,"rifle",0,0,0,-1,0,0]]}')).toBeNull();
    expect(parseServerMessage('{"t":"loadout","p":["pistol",12,0],"a":"primary"}')).toBeNull();
    expect(parseServerMessage('{"t":"loadout","p":null,"a":"knife"}')).toBeNull();
  });

  it('rechaza un kill con una causa desconocida', () => {
    expect(parseServerMessage(JSON.stringify({ t: 'kill', killer: 1, victim: 2, cause: 'magia', headshot: false }))).toBeNull();
  });
});

describe('mensajes de combate del cliente', () => {
  const fire = { t: 'fire', seq: 12, tick: 340.5, origin: [10, 3.6, 20], yaw: 0.5, pitch: -0.1, weapon: 'rifle', spread: 0.4, seed: 7 };

  it('un disparo válido pasa tal cual', () => {
    expect(parseClientMessage(JSON.stringify(fire))).toEqual(fire);
  });

  it('recorta la dispersión y el pitch, y rechaza armas, semillas u orígenes inválidos', () => {
    expect(parseClientMessage(JSON.stringify({ ...fire, spread: 500, pitch: 9 }))).toMatchObject({ spread: 45, pitch: Math.PI / 2 });
    for (const bad of [
      { ...fire, weapon: 'laser' },
      { ...fire, seed: -1 },
      { ...fire, seed: 1.5 },
      { ...fire, origin: [1, 2] },
      { ...fire, origin: [1, 2, 'x'] },
      { ...fire, tick: null },
    ]) {
      expect(parseClientMessage(JSON.stringify(bad)), JSON.stringify(bad)).toBeNull();
    }
  });

  it('reload, switchWeapon y pickup', () => {
    expect(parseClientMessage('{"t":"reload","seq":3}')).toEqual({ t: 'reload', seq: 3 });
    expect(parseClientMessage('{"t":"switchWeapon","seq":3,"slot":"primary"}')).toEqual({ t: 'switchWeapon', seq: 3, slot: 'primary' });
    expect(parseClientMessage('{"t":"switchWeapon","seq":3,"slot":"knife"}')).toBeNull();
    expect(parseClientMessage('{"t":"pickup","seq":3,"id":17}')).toEqual({ t: 'pickup', seq: 3, id: 17 });
    for (const bad of ['{"t":"pickup","seq":3}', '{"t":"pickup","seq":3,"id":-1}', '{"t":"pickup","seq":3,"id":1.5}', '{"t":"testWeapon","seq":3,"weapon":"sniper"}']) {
      expect(parseClientMessage(bad), bad).toBeNull();
    }
  });

  it('el ping puede traer el ida y vuelta medido para el marcador', () => {
    expect(parseClientMessage('{"t":"ping","sentAt":5,"rttMs":41.6}')).toEqual({ t: 'ping', sentAt: 5, rttMs: 42 });
    expect(parseClientMessage('{"t":"ping","sentAt":5,"rttMs":-3}')).toEqual({ t: 'ping', sentAt: 5, rttMs: 0 });
  });
});
