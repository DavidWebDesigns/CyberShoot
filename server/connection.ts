import type { RawData, WebSocket } from 'ws';
import { encodeMessage, parseClientMessage, type ClientMessage, type ServerMessage } from '@cybershoot/shared/protocol';
import { MESSAGE_BURST, MESSAGES_PER_SECOND } from './config';
import type { PlayerLink, Room } from './room';
import type { RoomRegistry } from './rooms';

// Atiende los mensajes de un cliente conectado: crear sala, entrar, entradas de movimiento y
// ping. Limita los mensajes por segundo y, al cortarse, deja al jugador en la sala el tiempo de
// reconexión.

export interface ConnectionContext {
  registry: RoomRegistry;
  /** IP del cliente (para el límite de salas creadas por minuto). */
  ip: string;
  log: (message: string) => void;
}

export function handleConnection(ws: WebSocket, context: ConnectionContext): void {
  const { registry, log } = context;
  const link: PlayerLink = {
    send(message: ServerMessage) {
      if (ws.readyState === ws.OPEN) ws.send(encodeMessage(message));
    },
  };
  let current: { room: Room; playerId: number } | null = null;
  // Balde de fichas: MESSAGES_PER_SECOND por segundo, hasta MESSAGE_BURST juntas.
  let tokens = MESSAGE_BURST;
  let lastRefill = performance.now();

  const leaveCurrent = (): void => {
    current?.room.leave(current.playerId);
    current = null;
  };

  const handle = (message: ClientMessage): void => {
    switch (message.t) {
      case 'ping':
        link.send({ t: 'pong', sentAt: message.sentAt, serverTime: Date.now() });
        if (message.rttMs !== undefined) current?.room.setPing(current.playerId, message.rttMs);
        break;
      case 'createRoom': {
        const result = registry.create(context.ip, message.mode, message.bots);
        link.send(result.ok ? { t: 'roomCreated', code: result.room.code } : { t: 'error', code: result.code, message: result.message });
        break;
      }
      case 'joinRoom': {
        const room = registry.get(message.code);
        if (!room) {
          link.send({ t: 'error', code: 'roomNotFound', message: 'Esa sala no existe o ya se cerró.' });
          break;
        }
        leaveCurrent();
        const result = room.join(link, { name: message.name, color: message.color, token: message.token });
        if (result.ok) current = { room, playerId: result.playerId };
        else link.send({ t: 'error', code: result.code, message: result.message });
        break;
      }
      case 'leaveRoom':
        leaveCurrent();
        break;
      case 'input':
        current?.room.receiveInput(current.playerId, message.commands);
        break;
      case 'nightVision':
        current?.room.setNightVision(current.playerId, message.on);
        break;
      case 'fire':
      case 'reload':
      case 'switchWeapon':
      case 'pickup':
      case 'throw':
      case 'medkit':
        current?.room.receiveCombat(current.playerId, message);
        break;
      case 'devGive':
        current?.room.devGive(current.playerId, message.kind);
        break;
    }
  };

  ws.on('message', (data: RawData, isBinary: boolean) => {
    const now = performance.now();
    tokens = Math.min(MESSAGE_BURST, tokens + ((now - lastRefill) / 1000) * MESSAGES_PER_SECOND);
    lastRefill = now;
    if (tokens < 1) return; // demasiados mensajes: se descartan
    tokens -= 1;
    if (isBinary) return; // por ahora el protocolo es solo JSON de texto
    const message = parseClientMessage(rawDataToString(data));
    if (message) handle(message); // un mensaje inválido se ignora
  });

  ws.on('close', () => {
    current?.room.disconnect(current.playerId, link);
    current = null;
  });

  // Sin este listener, un error de un cliente (p. ej. un mensaje demasiado grande)
  // tumbaría el proceso entero. ws cierra la conexión por su cuenta.
  ws.on('error', (error) => log(`[ws] error de un cliente: ${error.message}`));
}

function rawDataToString(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}
