import { describe, expect, it } from 'vitest';
import { createBody } from './physics';
import { PITCH_LIMIT_RAD, type InputCommand } from './playerCommand';
import { MAX_COMMANDS_PER_MESSAGE, encodeMessage, parseClientMessage, parseServerMessage, type ServerMessage } from './protocol';

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('parseClientMessage', () => {
  it('acepta un ping válido', () => {
    expect(parseClientMessage('{"t":"ping","sentAt":123.5}')).toEqual({ t: 'ping', sentAt: 123.5 });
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
      { t: 'welcome', playerId: 3, roomCode: 'K7XQ2M', mapId: 'industrial-complex', token: TOKEN, name: 'Ana', color: '#00E5FF', colorAdjusted: false, resumed: true, yaw: 1.5, tick: 99 },
      { t: 'lobby', hostId: 1, players: [{ id: 1, name: 'Ana', color: '#00E5FF' }, { id: 3, name: 'Beto', color: '#FF2BD6' }] },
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
      players: [{ id: 2, x: 10.12345, y: 6, z: 20.98765, yaw: 1.23456, pitch: -0.5, flags: 3 }],
    };
    const parsed = parseServerMessage(encodeMessage(snapshot));
    expect(parsed).toEqual({ ...snapshot, players: [{ id: 2, x: 10.123, y: 6, z: 20.988, yaw: 1.235, pitch: -0.5, flags: 3 }] });
  });

  it('rechaza un snapshot con el cuerpo incompleto', () => {
    const you: Record<string, unknown> = { ...createBody(1, 2, 3) };
    delete you['coyoteS'];
    expect(parseServerMessage(JSON.stringify({ t: 'snapshot', k: 1, a: 0, y: you, p: [] }))).toBeNull();
  });
});
