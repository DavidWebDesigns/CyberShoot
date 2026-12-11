import { randomBytes, randomInt } from 'node:crypto';
import { TOKEN_LENGTH, type ErrorCode } from '@cybershoot/shared/protocol';
import { DEFAULT_MAP_ID } from '@cybershoot/shared/maps/index';
import { MODES, type ModeId } from '@cybershoot/shared/modes';
import { randomRoomCode } from '@cybershoot/shared/roomCode';
import { MAX_ROOMS, ROOMS_PER_IP_PER_MINUTE, ROOM_SCHEDULER_MS } from './config';
import { loadMap } from './maps';
import { Room } from './room';

// Registro de salas en memoria (Map<código, Room>). Crea salas con un código corto y su modo, aplica los
// límites contra abusos (salas por IP por minuto, máximo de salas abiertas), hace correr el
// bucle de cada sala y borra las que llevan vacías ROOM_EMPTY_TTL_S.

export interface RegistryOptions {
  now?: () => number;
  /** Azar para los códigos (Math.random no: el de crypto). */
  random?: () => number;
  newToken?: () => string;
  log?: (message: string) => void;
  maxRooms?: number;
  roomsPerIpPerMinute?: number;
}

export type CreateResult = { ok: true; room: Room } | { ok: false; code: ErrorCode; message: string };

const MINUTE_MS = 60_000;

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly createdByIp = new Map<string, number[]>();
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly newToken: () => string;
  private readonly log: (message: string) => void;
  private readonly maxRooms: number;
  private readonly roomsPerIpPerMinute: number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastCleanup = -Infinity;

  constructor(options: RegistryOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.random = options.random ?? (() => randomInt(0, 2 ** 32) / 2 ** 32);
    this.newToken = options.newToken ?? (() => randomBytes(TOKEN_LENGTH / 2).toString('hex'));
    this.log = options.log ?? (() => {});
    this.maxRooms = options.maxRooms ?? MAX_ROOMS;
    this.roomsPerIpPerMinute = options.roomsPerIpPerMinute ?? ROOMS_PER_IP_PER_MINUTE;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Crea una sala privada con el modo `mode` (y `bots` bots de prueba) para `ip`, si no pasa los límites. */
  create(ip: string, mode: ModeId = 'practice', bots = 0): CreateResult {
    const now = this.now();
    const recent = (this.createdByIp.get(ip) ?? []).filter((t) => now - t < MINUTE_MS);
    if (recent.length >= this.roomsPerIpPerMinute) {
      return { ok: false, code: 'rateLimited', message: 'Creaste muchas salas seguidas. Espera un minuto.' };
    }
    if (this.rooms.size >= this.maxRooms) {
      return { ok: false, code: 'tooManyRooms', message: 'El servidor está lleno. Intenta en un rato.' };
    }
    let code = randomRoomCode(this.random);
    while (this.rooms.has(code)) code = randomRoomCode(this.random);
    const map = loadMap(DEFAULT_MAP_ID, this.log);
    const room = new Room({ code, map: map.def, world: map.grid, now: this.now, newToken: this.newToken, mode, log: this.log });
    const added = room.addBots(bots);
    this.rooms.set(code, room);
    recent.push(now);
    this.createdByIp.set(ip, recent);
    this.log(`[salas] nueva sala ${code}: ${MODES[mode].name}${added > 0 ? ` con ${added} bots` : ''} (${this.rooms.size} abiertas)`);
    return { ok: true, room };
  }

  /** Corre los ticks que tocan en cada sala y borra las vacías hace mucho. */
  update(): void {
    const now = this.now();
    for (const [code, room] of this.rooms) {
      if (room.isExpired(now)) {
        this.rooms.delete(code);
        this.log(`[salas] sala ${code} borrada por estar vacía (${this.rooms.size} abiertas)`);
        continue;
      }
      room.update(now);
    }
    if (now - this.lastCleanup < 1000) return;
    this.lastCleanup = now;
    for (const [ip, times] of this.createdByIp) {
      const recent = times.filter((t) => now - t < MINUTE_MS);
      if (recent.length === 0) this.createdByIp.delete(ip);
      else this.createdByIp.set(ip, recent);
    }
  }

  start(): void {
    this.timer ??= setInterval(() => this.update(), ROOM_SCHEDULER_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
