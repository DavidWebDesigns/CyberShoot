import {
  INPUT_BURST_STEPS,
  INPUT_DRAIN_TICKS,
  INPUT_JITTER_STEPS,
  INPUT_QUEUE_MAX_STEPS,
  INPUT_RATE_TOLERANCE,
  INTEREST_RADIUS_M,
  PHYSICS_HZ,
  RECONNECT_WINDOW_S,
  ROOM_EMPTY_TTL_S,
  ROOM_MAX_PLAYERS,
  TICK_MS,
  TICK_RATE,
  VOXEL_SIZE_M,
} from '@cybershoot/shared/constants';
import { normalizePlayerColor, sanitizeName, separatePlayerColor } from '@cybershoot/shared/identity';
import type { MapDef, SpawnPoint } from '@cybershoot/shared/maps/mapDef';
import { spawnBody, type PlayerBody, type VoxelSource } from '@cybershoot/shared/physics';
import { applyCommand, type InputCommand } from '@cybershoot/shared/playerCommand';
import { PlayerFlag, type ErrorCode, type LobbyMessage, type RemotePlayerState, type ServerMessage, type WelcomeMessage } from '@cybershoot/shared/protocol';

// Una sala: sus jugadores y su propio bucle de TICK_RATE ticks por segundo (docs/red-y-salas.md).
// El servidor manda: cada tick aplica los comandos de movimiento que mandó cada jugador (con la
// misma física que el cliente) y le envía a cada uno un snapshot con su cuerpo y los jugadores
// cercanos. Sin modos todavía (fase 8): es una sala de práctica libre.

/** Pasos de física por tick (60 / 30 = 2). */
const STEPS_PER_TICK = PHYSICS_HZ / TICK_RATE;
/** Si el reloj se atrasa más que esto (servidor dormido, depurador), no se intenta recuperar. */
const MAX_CATCH_UP_TICKS = 5;

/** Lo único que la sala necesita de una conexión. */
export interface PlayerLink {
  send(message: ServerMessage): void;
}

export interface JoinRequest {
  name: string;
  color: string;
  token: string | null;
}

export type JoinResult = { ok: true; playerId: number; welcome: WelcomeMessage } | { ok: false; code: ErrorCode; message: string };

export interface RoomOptions {
  code: string;
  map: MapDef;
  world: VoxelSource;
  /** Reloj en ms (inyectable para las pruebas). */
  now: () => number;
  /** Token de reconexión nuevo. */
  newToken: () => string;
  /** Teletransporte de prueba permitido (salas de práctica). */
  allowTeleport: boolean;
  log?: (message: string) => void;
}

interface ServerPlayer {
  id: number;
  name: string;
  color: string;
  token: string;
  link: PlayerLink | null;
  /** Cuándo se cortó su conexión (ms), o null si está conectado. */
  disconnectedAt: number | null;
  body: PlayerBody;
  yaw: number;
  pitch: number;
  nightVision: boolean;
  /** Comandos recibidos que esperan su turno, en orden. */
  queue: InputCommand[];
  /** Último seq recibido (los repetidos o viejos se ignoran) y último aplicado (ack). */
  lastReceivedSeq: number;
  ack: number;
  /** Crédito de pasos de física (anti-trampa de velocidad). */
  budget: number;
  /** Ticks seguidos con la cola por encima de INPUT_JITTER_STEPS. */
  backlogTicks: number;
}

export class Room {
  readonly code: string;
  tick = 0;
  private readonly players = new Map<number, ServerPlayer>();
  private nextPlayerId = 1;
  private joins = 0;
  private hostId = 0;
  private emptySince: number;
  private nextTickAt: number | null = null;

  constructor(private readonly options: RoomOptions) {
    this.code = options.code;
    this.emptySince = options.now();
  }

  get mapId(): string {
    return this.options.map.id;
  }

  /** Jugadores conectados ahora. */
  get connectedCount(): number {
    let count = 0;
    for (const p of this.players.values()) if (p.link) count++;
    return count;
  }

  /** La sala lleva vacía más de ROOM_EMPTY_TTL_S: hay que borrarla. */
  isExpired(now: number): boolean {
    return this.players.size === 0 && now - this.emptySince >= ROOM_EMPTY_TTL_S * 1000;
  }

  // ── Entrar y salir ────────────────────────────────────────────────

  join(link: PlayerLink, request: JoinRequest): JoinResult {
    this.dropExpiredPlayers(this.options.now());
    // Reconexión: el token de un jugador desconectado hace menos de RECONNECT_WINDOW_S.
    // Si ese jugador sigue conectado (otra pestaña con el mismo token), entra uno nuevo.
    const previous = request.token ? [...this.players.values()].find((p) => p.token === request.token && !p.link) : undefined;
    if (previous) {
      previous.link = link;
      previous.disconnectedAt = null;
      this.resetInput(previous);
      this.log(`[sala ${this.code}] ${previous.name} volvió (#${previous.id})`);
      const welcome = this.welcome(previous, false, true);
      link.send(welcome);
      this.broadcastLobby();
      return { ok: true, playerId: previous.id, welcome };
    }

    const name = sanitizeName(request.name);
    if (!name) return { ok: false, code: 'badName', message: 'Escribe un nombre para entrar.' };
    const normalized = normalizePlayerColor(request.color);
    if (!normalized) return { ok: false, code: 'badColor', message: 'El color no es válido.' };
    if (this.players.size >= ROOM_MAX_PLAYERS) return { ok: false, code: 'roomFull', message: 'La sala está llena.' };

    const taken = [...this.players.values()].map((p) => p.color);
    const { color, adjusted } = separatePlayerColor(normalized, taken);
    const spawn = this.pickSpawn();
    const V = VOXEL_SIZE_M;
    const player: ServerPlayer = {
      id: this.nextPlayerId++,
      name,
      color,
      token: this.options.newToken(),
      link,
      disconnectedAt: null,
      body: spawnBody(this.options.world, (spawn.pos.x + 0.5) * V, spawn.pos.y * V, (spawn.pos.z + 0.5) * V),
      yaw: spawn.yaw,
      pitch: 0,
      nightVision: false,
      queue: [],
      lastReceivedSeq: 0,
      ack: 0,
      budget: 0,
      backlogTicks: 0,
    };
    this.players.set(player.id, player);
    this.joins++;
    if (!this.players.has(this.hostId)) this.hostId = player.id;
    this.log(`[sala ${this.code}] entró ${name} (#${player.id}, ${this.players.size} en la sala)`);
    const welcome = this.welcome(player, adjusted, false);
    link.send(welcome);
    this.broadcastLobby();
    return { ok: true, playerId: player.id, welcome };
  }

  /** Salió a propósito (volvió al menú): se va enseguida. */
  leave(playerId: number): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.remove(player);
  }

  /** Se cortó su conexión: conserva su lugar RECONNECT_WINDOW_S por si vuelve. */
  disconnect(playerId: number, link: PlayerLink): void {
    const player = this.players.get(playerId);
    if (!player || player.link !== link) return;
    player.link = null;
    player.disconnectedAt = this.options.now();
    this.resetInput(player);
    this.log(`[sala ${this.code}] se desconectó ${player.name} (#${player.id})`);
    this.broadcastLobby();
  }

  private remove(player: ServerPlayer): void {
    this.players.delete(player.id);
    this.log(`[sala ${this.code}] salió ${player.name} (#${player.id}, quedan ${this.players.size})`);
    if (this.players.size === 0) this.emptySince = this.options.now();
    // El anfitrión pasa al siguiente jugador (el que lleva más tiempo en la sala).
    if (player.id === this.hostId) this.hostId = this.players.keys().next().value ?? 0;
    this.broadcastLobby();
  }

  private dropExpiredPlayers(now: number): void {
    for (const p of [...this.players.values()]) {
      if (p.disconnectedAt !== null && now - p.disconnectedAt >= RECONNECT_WINDOW_S * 1000) this.remove(p);
    }
  }

  private resetInput(player: ServerPlayer): void {
    // Cada conexión numera sus comandos desde 1.
    player.queue = [];
    player.lastReceivedSeq = 0;
    player.ack = 0;
    player.budget = 0;
    player.backlogTicks = 0;
  }

  /** El punto de aparición más lejos de los demás jugadores (el primero libre si no hay nadie). */
  private pickSpawn(): SpawnPoint {
    const spawns = this.options.map.spawns;
    const others = [...this.players.values()];
    if (others.length === 0) return spawns[this.joins % spawns.length]!;
    const V = VOXEL_SIZE_M;
    let best = spawns[0]!;
    let bestDist = -1;
    for (const spawn of spawns) {
      let nearest = Infinity;
      for (const p of others) nearest = Math.min(nearest, Math.hypot(p.body.x - spawn.pos.x * V, p.body.z - spawn.pos.z * V));
      if (nearest > bestDist) {
        bestDist = nearest;
        best = spawn;
      }
    }
    return best;
  }

  // ── Entradas ──────────────────────────────────────────────────────

  receiveInput(playerId: number, commands: readonly InputCommand[]): void {
    const player = this.players.get(playerId);
    if (!player?.link) return;
    for (const command of commands) {
      if (command.seq <= player.lastReceivedSeq) continue;
      player.lastReceivedSeq = command.seq;
      const accepted = { ...command };
      if (accepted.teleport && !this.options.allowTeleport) delete accepted.teleport;
      if (accepted.teleport) accepted.teleport = this.clampToMap(accepted.teleport);
      player.queue.push(accepted);
    }
    // Una cola muy larga (corte largo, o un cliente que manda de más): los más viejos se descartan.
    if (player.queue.length > INPUT_QUEUE_MAX_STEPS) player.queue.splice(0, player.queue.length - INPUT_QUEUE_MAX_STEPS);
  }

  setNightVision(playerId: number, on: boolean): void {
    const player = this.players.get(playerId);
    if (player) player.nightVision = on;
  }

  private clampToMap([x, y, z]: [number, number, number]): [number, number, number] {
    const { size } = this.options.map;
    const V = VOXEL_SIZE_M;
    const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, v));
    return [clamp(x, size.x * V), clamp(y, size.y * V), clamp(z, size.z * V)];
  }

  // ── Tick ──────────────────────────────────────────────────────────

  /** Corre los ticks que tocan según el reloj (lo llama el programador de salas). */
  update(now: number): void {
    if (this.nextTickAt === null) this.nextTickAt = now;
    let ticks = 0;
    while (now >= this.nextTickAt && ticks < MAX_CATCH_UP_TICKS) {
      this.step();
      this.nextTickAt += TICK_MS;
      ticks++;
    }
    if (now - this.nextTickAt > TICK_MS * MAX_CATCH_UP_TICKS) this.nextTickAt = now;
  }

  /** Un tick: aplica las entradas, y envía un snapshot a cada jugador conectado. */
  step(): void {
    this.tick++;
    this.dropExpiredPlayers(this.options.now());
    for (const player of this.players.values()) if (player.link) this.simulate(player);
    for (const player of this.players.values()) if (player.link) player.link.send(this.snapshotFor(player));
  }

  /**
   * Gasta los comandos en cola a ritmo parejo: STEPS_PER_TICK por tick, así los demás lo ven
   * moverse sin tirones aunque los mensajes lleguen a destiempo (lo que sobra queda de colchón
   * para el próximo mensaje atrasado). Solo si la cola sigue larga por un rato gasta uno extra,
   * de a uno cada INPUT_DRAIN_TICKS. El crédito (`budget`) no deja avanzar más rápido que el reloj
   * real (más un margen).
   */
  private simulate(player: ServerPlayer): void {
    player.budget = Math.min(player.budget + STEPS_PER_TICK * INPUT_RATE_TOLERANCE, INPUT_BURST_STEPS);
    player.backlogTicks = player.queue.length > INPUT_JITTER_STEPS ? player.backlogTicks + 1 : 0;
    let wanted = STEPS_PER_TICK;
    if (player.backlogTicks >= INPUT_DRAIN_TICKS) {
      wanted++;
      player.backlogTicks = 0;
    }
    const steps = Math.min(wanted, player.queue.length, Math.floor(player.budget));
    for (let i = 0; i < steps; i++) {
      const command = player.queue.shift()!;
      player.body = applyCommand(player.body, command, this.options.world).body;
      player.yaw = command.yaw;
      player.pitch = command.pitch;
      player.ack = command.seq;
      player.budget -= 1;
    }
  }

  private snapshotFor(player: ServerPlayer): ServerMessage {
    const players: RemotePlayerState[] = [];
    for (const other of this.players.values()) {
      if (other === player || !other.link) continue;
      if (Math.hypot(other.body.x - player.body.x, other.body.z - player.body.z) > INTEREST_RADIUS_M) continue;
      players.push(remoteState(other));
    }
    return { t: 'snapshot', tick: this.tick, ack: player.ack, you: player.body, players };
  }

  // ── Mensajes ──────────────────────────────────────────────────────

  private welcome(player: ServerPlayer, colorAdjusted: boolean, resumed: boolean): WelcomeMessage {
    return {
      t: 'welcome',
      playerId: player.id,
      roomCode: this.code,
      mapId: this.options.map.id,
      token: player.token,
      name: player.name,
      color: player.color,
      colorAdjusted,
      resumed,
      yaw: player.yaw,
      tick: this.tick,
    };
  }

  private broadcastLobby(): void {
    const message: LobbyMessage = {
      t: 'lobby',
      hostId: this.hostId,
      players: [...this.players.values()].filter((p) => p.link).map((p) => ({ id: p.id, name: p.name, color: p.color })),
    };
    for (const p of this.players.values()) p.link?.send(message);
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  /** Estado para pruebas. */
  debugPlayer(playerId: number): { body: PlayerBody; ack: number; queued: number; color: string; name: string } | null {
    const p = this.players.get(playerId);
    return p ? { body: p.body, ack: p.ack, queued: p.queue.length, color: p.color, name: p.name } : null;
  }

  get host(): number {
    return this.hostId;
  }
}

function remoteState(p: ServerPlayer): RemotePlayerState {
  const b = p.body;
  let flags = 0;
  if (b.crouching) flags |= PlayerFlag.crouching;
  if (b.onGround) flags |= PlayerFlag.onGround;
  if (b.swimming) flags |= PlayerFlag.swimming;
  if (b.onLadder) flags |= PlayerFlag.onLadder;
  if (b.inWater) flags |= PlayerFlag.inWater;
  if (p.nightVision) flags |= PlayerFlag.nightVision;
  return { id: p.id, x: b.x, y: b.y, z: b.z, yaw: p.yaw, pitch: p.pitch, flags };
}
