import { describe, expect, it } from 'vitest';
import { encodeMessage, parseClientMessage, parseServerMessage } from './protocol';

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
});

describe('parseServerMessage', () => {
  it('acepta un pong válido y lo recupera tal cual tras codificarlo', () => {
    const pong = { t: 'pong', sentAt: 10, serverTime: 20 } as const;
    expect(parseServerMessage(encodeMessage(pong))).toEqual(pong);
  });

  it('rechaza un pong incompleto', () => {
    expect(parseServerMessage('{"t":"pong","sentAt":10}')).toBeNull();
  });
});
