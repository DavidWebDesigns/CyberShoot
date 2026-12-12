import { isDamageCause, type DamageCause } from './combat';
import { BOTS_MAX, NAME_MAX_LENGTH, PLAYER_HP, ROOM_CODE_LENGTH } from './constants';
import { isHexColor } from './identity';
import type { Gun } from './loadout';
import { isModeId, isTeamId, type ModeId, type TeamId } from './modes';
import { isLootKind, type FloorItem } from './pickup';
import type { PlayerBody } from './physics';
import { COMMAND_BUTTONS_MASK, PITCH_LIMIT_RAD, SPEED_MULT_MIN, wrapAngle, type InputCommand } from './playerCommand';
import { isRoomCode } from './roomCode';
import { STATUS_IDS, type StatusId } from './status';
import { GRENADE_IDS, isGrenadeId, isWeaponId, WEAPONS, type GrenadeId, type WeaponId, type WeaponSlot } from './weapons';
import type { GrenadeBody } from './grenades';
import { ZONE_PHASES, type ZoneCircle, type ZonePhase } from './zone';

// Mensajes cliente ↔ servidor. Por ahora JSON; binario después si hace falta.
// Todo lo que llega por la red se valida aquí antes de usarse: nunca confiar en el otro lado.
// Los mensajes frecuentes (input y snapshot) usan arreglos cortos en vez de objetos.

/** Ruta del WebSocket del juego. Comparte puerto con la página. */
export const WS_PATH = '/ws';

/** Máximo de comandos (pasos de física) en un mensaje `input`. */
export const MAX_COMMANDS_PER_MESSAGE = 30;
/** Largo del token de reconexión (hexadecimal). */
export const TOKEN_LENGTH = 32;
/** Límite generoso para el texto crudo de un nombre antes de limpiarlo. */
const RAW_NAME_MAX = NAME_MAX_LENGTH * 4;
/** Tope del ping que se muestra en el marcador (ms). */
const MAX_RTT_MS = 9999;
/** Tope de la dispersión que se acepta (grados): más que el peor caso de cualquier arma. */
const MAX_SPREAD_DEG = 45;
/** Balas por disparo que se aceptan en un `shot` (la escopeta tira 10). */
const MAX_SHOT_ENDS = 16;
/** Drops que se aceptan en una lista `drops` (activos + soltados: sobra). */
const MAX_DROPS = 512;
/** Tope de granadas y estados que se aceptan en un snapshot (más que el máximo que se puede tener). */
const MAX_SNAPSHOT_GRENADES = 8;
const MAX_SNAPSHOT_STATUSES = 16;
/** Tope de la edad de una granada o de una explosión que llega (s). */
const MAX_EVENT_AGE_S = 60;
/** Índices de zona de la colina que se aceptan en un `match` (el mapa tiene muchas menos). */
const MAX_HILL_ZONES = 64;
/** Topes que se aceptan en el estado de Último en pie (jugadores, etapas de la zona). */
const MAX_ROYALE_PLAYERS = 256;
const MAX_ZONE_STAGES = 64;

// ── Cliente → servidor ──────────────────────────────────────────────

/** Medición de latencia: el servidor responde con un `pong` que repite `sentAt`. */
export interface PingMessage {
  t: 'ping';
  /** Hora del cliente (ms) al enviar. */
  sentAt: number;
  /** Último ida y vuelta que midió el cliente (ms), para la columna Ping del marcador. */
  rttMs?: number;
}

/** Crear una sala privada. Quien la crea después entra con `joinRoom` como cualquiera. */
export interface CreateRoomMessage {
  t: 'createRoom';
  /** Modo de la partida (sin modo: práctica libre). */
  mode: ModeId;
  /** Bots de prueba que entran con la sala (?bots=N; el servidor no pasa del máximo del modo). */
  bots: number;
}

export interface JoinRoomMessage {
  t: 'joinRoom';
  code: string;
  name: string;
  /** '#RRGGBB'; el servidor ajusta luminosidad y colores repetidos. */
  color: string;
  /** Token de una conexión anterior a esta sala (reconexión), o null. */
  token: string | null;
}

export interface LeaveRoomMessage {
  t: 'leaveRoom';
}

/** Comandos de movimiento nuevos desde el último `input`, en orden. */
export interface InputMessage {
  t: 'input';
  commands: InputCommand[];
}

/** Gafas de visión nocturna encendidas o apagadas (los demás ven el visor verde). */
export interface NightVisionMessage {
  t: 'nightVision';
  on: boolean;
}

/**
 * Un disparo (docs/red-y-salas.md → Disparos). El servidor lo procesa cuando llega al comando
 * `seq` (el último que el cliente había aplicado al disparar), revisa cadencia y munición, y lo
 * repite con la misma semilla contra donde el tirador veía a los demás en `tick`.
 */
export interface FireMessage {
  t: 'fire';
  seq: number;
  /** Tick del servidor (con decimales) en que el cliente dibujaba a los demás jugadores. */
  tick: number;
  /** Ojos del tirador (m) y hacia dónde apuntaba la mira con el retroceso (rad). */
  origin: [number, number, number];
  yaw: number;
  pitch: number;
  weapon: WeaponId;
  /** Radio del cono de dispersión (grados) y semilla de la dispersión. */
  spread: number;
  seed: number;
}

/** Empezó a recargar (con R o solo, al vaciar el cargador). */
export interface ReloadMessage {
  t: 'reload';
  seq: number;
}

/** Sacó la otra arma. */
export interface SwitchWeaponMessage {
  t: 'switchWeapon';
  seq: number;
  slot: WeaponSlot;
}

/**
 * Recoger algo del piso (con E, o solo al pasar por encima): tomar un arma, cambiarla por la
 * principal o sumar una caja de munición (shared/pickup.ts). El servidor revisa el alcance con
 * la posición del comando `seq`.
 */
export interface PickupMessage {
  t: 'pickup';
  seq: number;
  /** Id del drop (de la lista `drops`). */
  id: number;
}

/**
 * Lanzar una granada (soltar Q): el servidor la saca del inventario y la simula desde los ojos del
 * comando `seq` (los que dice el cliente, si están cerca), hacia donde apuntaba la mira.
 */
export interface ThrowMessage {
  t: 'throw';
  seq: number;
  kind: GrenadeId;
  origin: [number, number, number];
  yaw: number;
  pitch: number;
  /** Lanzamiento corto y suave (clic derecho mientras se preparaba). */
  soft: boolean;
}

/** Empezar a usar un botiquín (H): tarda MEDKIT_USE_S; el daño lo interrumpe y no se gasta. */
export interface MedkitMessage {
  t: 'medkit';
  seq: number;
}

/** Lo que hace el jugador con sus armas: van en orden, intercalados con sus comandos. */
export type CombatMessage = FireMessage | ReloadMessage | SwitchWeaponMessage | PickupMessage | ThrowMessage | MedkitMessage;

/**
 * Herramienta de prueba (consola del navegador, `cybershoot.give`): recibir una granada o un
 * botiquín sin buscarlo en el mapa. El servidor solo la acepta en salas de práctica.
 */
export interface DevGiveMessage {
  t: 'devGive';
  kind: GrenadeId | 'medkit';
}

export type ClientMessage = PingMessage | CreateRoomMessage | JoinRoomMessage | LeaveRoomMessage | InputMessage | NightVisionMessage | CombatMessage | DevGiveMessage;

// ── Servidor → cliente ──────────────────────────────────────────────

export interface PongMessage {
  t: 'pong';
  /** Copia del `sentAt` del ping, para que el cliente calcule el ida y vuelta. */
  sentAt: number;
  /** Hora del servidor (ms) al responder. */
  serverTime: number;
}

export interface RoomCreatedMessage {
  t: 'roomCreated';
  code: string;
}

export interface WelcomeMessage {
  t: 'welcome';
  playerId: number;
  roomCode: string;
  mapId: string;
  /** Para volver a la misma sala con el mismo jugador si se corta la conexión. */
  token: string;
  name: string;
  /** Color final (ajustado por luminosidad o por parecerse al de otro). */
  color: string;
  /** El color se cambió porque otro jugador tenía uno casi igual: se le avisa. */
  colorAdjusted: boolean;
  /** Volvió al mismo jugador de antes (reconexión). */
  resumed: boolean;
  /** Hacia dónde mira al aparecer (rad). */
  yaw: number;
  tick: number;
  /** Modo de la sala (fase 8). */
  mode: ModeId;
}

export interface LobbyPlayer {
  id: number;
  name: string;
  /** Su color elegido (en los modos por equipos se dibuja con el del equipo). */
  color: string;
  /** Equipo en los modos por equipos, o null. */
  team: TeamId | null;
  /** Bot de prueba (?bots=N). */
  bot: boolean;
}

/** Lista de jugadores de la sala; llega al entrar y cada vez que alguien entra o sale. */
export interface LobbyMessage {
  t: 'lobby';
  hostId: number;
  players: LobbyPlayer[];
}

/** Resultado de una partida terminada. */
export interface MatchResult {
  /** 'score' = alguien llegó a los puntos para ganar (bajas o puntos de la colina); 'time' = se acabó el tiempo. */
  reason: 'score' | 'time';
  /** Ganador sin equipos (id del jugador; 0 = empate o nadie). */
  winner: number;
  /** Equipo ganador (null = sin equipos o empate). */
  winnerTeam: TeamId | null;
  /** MVP: más bajas (en Rey de la Colina, más tiempo en la colina); a igualdad, más daño (0 = nadie). */
  mvp: number;
}

/**
 * La zona de Rey de la Colina (docs/modos.md): cuál está activa, cuál sigue y quién la controla.
 * Los índices son de `hillZones` del mapa.
 */
export interface HillState {
  zone: number;
  next: number;
  /** Segundos hasta que la zona se mueve a `next` (el cliente los cuenta desde que llegó). */
  moveInS: number;
  /** Por equipos: el equipo que suma (null = nadie). Sin equipos, null. */
  holderTeam: TeamId | null;
  /** Sin equipos: el jugador que suma (0 = nadie). Por equipos, 0. */
  holderId: number;
  /** Enemigos de dos bandos dentro: nadie suma. */
  contested: boolean;
}

/** Momento de una ronda (Duelo y Eliminación, docs/modos.md → Rondas). */
export type RoundPhase = 'waiting' | 'freeze' | 'live' | 'over';
export const ROUND_PHASES: readonly RoundPhase[] = ['waiting', 'freeze', 'live', 'over'];

/**
 * La ronda en juego (modos por rondas): `waiting` = falta alguien de un lado (se juega libre, sin
 * reloj); `freeze` = congelación al empezar (nadie camina ni dispara); `live` = se pelea, sin
 * reaparecer; `over` = terminó, se ve quién la ganó y todo queda quieto hasta la siguiente.
 */
export interface RoundState {
  /** Número de la ronda (1, 2, …); 0 = todavía no empezó ninguna. */
  number: number;
  phase: RoundPhase;
  /** Segundos que le quedan a la fase (congelación, ronda o pausa; 0 esperando). El cliente los cuenta desde que llegó. */
  leftS: number;
  /** Terminada (`over`): el equipo que la ganó (null = empate). */
  winner: TeamId | null;
  /** Vivos y jugadores de cada equipo [azul, naranja]. */
  alive: [number, number];
  players: [number, number];
  /** Los equipos cambiaron de lado (de base) a la mitad. */
  swapped: boolean;
}

/**
 * La zona que se cierra (Último en pie, shared/zone.ts). Quieta, `circle` es la zona; cerrándose,
 * el borde va de `circle` a `next` en ZONE_SHRINK_DURATION_S (el cliente lo mueve con `leftS`).
 */
export interface ZoneState {
  phase: ZonePhase;
  /** Etapa: cuántos cierres empezaron (0 = el primer círculo). */
  stage: number;
  /** Segundos que le quedan a la fase (0 en el mínimo). El cliente los cuenta desde que llegó. */
  leftS: number;
  circle: ZoneCircle;
  /** El círculo siguiente (cerrándose: hacia el que va el borde); null en el mínimo. */
  next: ZoneCircle | null;
  /** Daño por segundo afuera cuando se mandó (en el mínimo sigue subiendo ZONE_FINAL_DPS_PER_S por segundo). */
  dps: number;
}

/**
 * Último en pie (docs/modos.md): `waiting` = faltan jugadores (se juega libre, con reaparición,
 * sin zona); `live` = la partida, sin reaparecer.
 */
export interface RoyaleState {
  phase: 'waiting' | 'live';
  /** Vivos ahora y cuántos empezaron la partida (los que estuvieron vivos en ella). */
  alive: number;
  players: number;
  /** Segundos que quedan para que quien entra a la sala aparezca vivo (0 = ya entra de espectador). */
  joinS: number;
  zone: ZoneState | null;
}

/**
 * A todos: el estado de la partida (docs/modos.md). Llega al entrar, al empezar y al terminar
 * cada partida, cada vez que cambian los puntos de los equipos, en Rey de la Colina cada vez que
 * la zona cambia de dueño o de lugar, en los modos por rondas cada vez que cambia la ronda o
 * cuántos quedan vivos, y en Último en pie cada vez que la zona cambia de fase o muere alguien.
 */
export interface MatchMessage {
  t: 'match';
  mode: ModeId;
  phase: 'playing' | 'ended';
  /** Jugando: segundos que le quedan a la partida (0 = sin límite). Terminada: para la próxima. */
  timeLeftS: number;
  /** Puntos para ganar: bajas o puntos de la colina (0 = sin fin). */
  scoreLimit: number;
  /** Puntos de cada equipo [azul, naranja] (bajas o puntos de la colina), o null sin equipos. */
  teamScores: [number, number] | null;
  /** Rey de la Colina: la zona; null en los demás modos. */
  hill: HillState | null;
  /** Por rondas: la ronda; null en los demás modos. */
  round: RoundState | null;
  /** Último en pie: vivos y zona; null en los demás modos. */
  royale: RoyaleState | null;
  /** Terminada: quién ganó y el MVP. */
  result: MatchResult | null;
}

/** Bits de `RemotePlayerState.flags`. */
export const PlayerFlag = {
  crouching: 1,
  onGround: 2,
  swimming: 4,
  onLadder: 8,
  nightVision: 16,
  inWater: 32,
  /** Muerto, esperando reaparecer (no se dibuja). */
  dead: 64,
  /** Recién reaparecido: invulnerable (brilla). */
  protected: 128,
  /** Camina con Shift: sus pasos no suenan. */
  walking: 256,
  /** Quemado: deja una estela de brasas. */
  burning: 512,
  /** Ralentizado: cubierto de cubitos de hielo. */
  slowed: 1024,
  /** Revelado para quien recibe el snapshot: se ve a través de las paredes (sensor). */
  revealed: 2048,
  /** Usando un botiquín. */
  healing: 4096,
} as const;

/** Lo que un cliente necesita de otro jugador para dibujarlo. */
export interface RemotePlayerState {
  id: number;
  /** Centro de los pies (m). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  flags: number;
}

/** Un estado alterado como lo ve su dueño (shared/status.ts). */
export interface StatusView {
  id: StatusId;
  remainingS: number;
  /** Intensidad (ralentizado: velocidad que queda). */
  strength: number;
}

/** Vida y estado del jugador propio (los decide el servidor). */
export interface SelfState {
  hp: number;
  dead: boolean;
  /** Muerto: segundos que faltan para reaparecer. */
  respawnS: number;
  /** Segundos de protección que le quedan al reaparecer (0 = ninguna). */
  protectedS: number;
  /** Granadas que lleva, en el orden en que las recogió. */
  grenades: GrenadeId[];
  /** Botiquines guardados. */
  medkits: number;
  /** Usando un botiquín: segundos que faltan (0 = no lo está usando). */
  healingS: number;
  status: StatusView[];
}

/** Estado del mundo en un tick, armado para cada cliente. */
export interface SnapshotMessage {
  t: 'snapshot';
  tick: number;
  /** Último comando del jugador que el servidor ya aplicó (para la reconciliación). */
  ack: number;
  /** El cuerpo propio completo, con toda la precisión (el cliente reprograma desde aquí). */
  you: PlayerBody;
  me: SelfState;
  /** Los demás jugadores cercanos (radio de interés). */
  players: RemotePlayerState[];
}

/** Al tirador: su disparo le pegó a `target` (para el hitmarker y el número de daño). */
export interface HitMessage {
  t: 'hit';
  target: number;
  damage: number;
  head: boolean;
  killed: boolean;
}

/** A la víctima: recibió daño (para el indicador de dirección). `attacker` 0 = nadie (caída). */
export interface HurtMessage {
  t: 'hurt';
  attacker: number;
  /** Desde dónde vino (m): la posición del atacante, o la propia si no hay atacante. */
  x: number;
  z: number;
  damage: number;
  hp: number;
  cause: DamageCause;
}

/** A todos: una baja (kill feed). `killer` 0 = nadie (caída: suicidio). */
export interface KillMessage {
  t: 'kill';
  killer: number;
  victim: number;
  cause: DamageCause;
  headshot: boolean;
}

/** Al jugador: reapareció; el próximo snapshot trae su cuerpo nuevo. */
export interface RespawnMessage {
  t: 'respawn';
  /** Hacia dónde mira al aparecer (rad). */
  yaw: number;
  /**
   * Conserva lo que llevaba (armas, granadas, botiquines): sobrevivió a la ronda y empieza la
   * siguiente en su base. Si no, empieza con la pistola.
   */
  keep: boolean;
}

/** Dónde terminó una bala: en el aire (alcance máximo), en un jugador o en una pared. */
export interface ShotEnd {
  x: number;
  y: number;
  z: number;
  impact: 'none' | 'body' | 'wall';
  /** Pared: cara que tocó (índice en FACE_NORMALS). */
  face: number;
}

/** Normales de las caras de un voxel, en el orden en que viajan. */
export const FACE_NORMALS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export function faceIndex(nx: number, ny: number, nz: number): number {
  const i = FACE_NORMALS.findIndex(([x, y, z]) => x === nx && y === ny && z === nz);
  return Math.max(0, i);
}

/** A los cercanos: otro jugador disparó (trazadoras e impactos). */
export interface ShotMessage {
  t: 'shot';
  shooter: number;
  weapon: WeaponId;
  /** Desde dónde salió (sus ojos, m). */
  from: [number, number, number];
  ends: ShotEnd[];
}

/** Una fila del marcador (docs/modos.md → Marcador). */
export interface ScoreEntry {
  id: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Daño total hecho a otros. */
  damage: number;
  /** Bajas con disparo a la cabeza. */
  headshots: number;
  /** Rey de la Colina: segundos enteros en la zona sumando (sin equipos, son sus puntos). */
  hillS: number;
  /** Último en pie: en qué puesto quedó (1 = ganó); 0 = sigue vivo o no aplica. */
  place: number;
  pingMs: number;
}

/** A todos: las estadísticas de la sala (cuando cambian, a lo sumo cada SCORE_SEND_INTERVAL_S). */
export interface ScoreMessage {
  t: 'score';
  players: ScoreEntry[];
}

/**
 * A todos: una granada en vuelo (alguien la lanzó, o al entrar a la sala las que ya volaban). El
 * cliente la simula desde aquí con la misma física que el servidor (shared/grenades.ts).
 */
export interface GrenadeMessage {
  t: 'grenade';
  id: number;
  kind: GrenadeId;
  thrower: number;
  /** Segundos desde que la lanzaron (0 = recién lanzada) y, el sensor, desde cuándo está pegado (null = no se pegó). */
  ageS: number;
  armedS: number | null;
  body: GrenadeBody;
}

/**
 * A todos: una granada explotó (o se activó: humo, charco, cada pulso del sensor). `ageS` = hace
 * cuánto pasó (0, o al entrar a la sala: el humo, el charco o el fuego que siguen ahí).
 */
export interface BlastMessage {
  t: 'blast';
  id: number;
  kind: GrenadeId;
  thrower: number;
  x: number;
  y: number;
  z: number;
  /** Sensor: número de pulso (0, 1, 2); el resto, 0. */
  pulse: number;
  ageS: number;
  /** Explotó bajo el agua (la venenosa se diluye, la fragmentación hace la mitad). */
  water: boolean;
}

/** A todos: lo que hay en el piso (armas, munición, granadas y botiquines), entero, cada vez que cambia y al entrar. */
export interface DropsMessage {
  t: 'drops';
  items: FloorItem[];
}

/**
 * Al jugador: sus armas según el servidor, cuando no coinciden con lo que predijo el cliente
 * (rechazó una recogida: alguien la tomó antes, o estaba lejos).
 */
export interface LoadoutMessage {
  t: 'loadout';
  primary: Gun | null;
  active: WeaponSlot;
}

export type ErrorCode = 'roomNotFound' | 'roomFull' | 'badName' | 'badColor' | 'tooManyRooms' | 'rateLimited' | 'notInRoom';

export interface ErrorMessage {
  t: 'error';
  code: ErrorCode;
  message: string;
}

export type ServerMessage =
  | PongMessage
  | RoomCreatedMessage
  | WelcomeMessage
  | LobbyMessage
  | SnapshotMessage
  | HitMessage
  | HurtMessage
  | KillMessage
  | RespawnMessage
  | ShotMessage
  | ScoreMessage
  | DropsMessage
  | LoadoutMessage
  | GrenadeMessage
  | BlastMessage
  | MatchMessage
  | ErrorMessage;

// ── Codificar ───────────────────────────────────────────────────────

/** Comando → arreglo [seq, forward, strafe, yaw, pitch, buttons, speedMult, teleport?]. */
type WireCommand = [number, number, number, number, number, number, number, ([number, number, number] | undefined)?];
const BODY_NUMBERS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'waterDepthM', 'fallStartY', 'coyoteS', 'jumpBufferS'] as const;
const BODY_BOOLEANS = ['onGround', 'crouching', 'inWater', 'swimming', 'headUnderwater', 'onLadder', 'jumpHeld'] as const;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const round2 = (v: number): number => Math.round(v * 100) / 100;

function commandToWire(c: InputCommand): WireCommand {
  const wire: WireCommand = [c.seq, c.forward, c.strafe, c.yaw, c.pitch, c.buttons, c.speedMult];
  if (c.teleport) wire.push(c.teleport);
  return wire;
}

export function encodeMessage(message: ClientMessage | ServerMessage): string {
  switch (message.t) {
    case 'input':
      return JSON.stringify({ t: 'input', c: message.commands.map(commandToWire) });
    case 'snapshot':
      return JSON.stringify({
        t: 'snapshot',
        k: message.tick,
        a: message.ack,
        y: message.you,
        m: [message.me.hp, message.me.dead ? 1 : 0, round2(message.me.respawnS), round2(message.me.protectedS)],
        // Lo que lleva: [botiquines, segundos de curación, ...granadas (índice en GRENADE_IDS)].
        g: [message.me.medkits, round2(message.me.healingS), ...message.me.grenades.map((k) => GRENADE_IDS.indexOf(k))],
        // Estados: [índice en STATUS_IDS, segundos que quedan, intensidad].
        s: message.me.status.map((st) => [STATUS_IDS.indexOf(st.id), round2(st.remainingS), round2(st.strength)]),
        // Los demás solo se dibujan: con milímetros alcanza.
        p: message.players.map((p) => [p.id, round3(p.x), round3(p.y), round3(p.z), round3(p.yaw), round3(p.pitch), p.flags]),
      });
    case 'shot':
      return JSON.stringify({
        t: 'shot',
        s: message.shooter,
        w: message.weapon,
        f: message.from.map(round2),
        // Trazadoras e impactos: con centímetros alcanza. Impacto: 0 aire, 1 cuerpo, 2 + cara = pared.
        e: message.ends.map((e) => [round2(e.x), round2(e.y), round2(e.z), e.impact === 'none' ? 0 : e.impact === 'body' ? 1 : 2 + e.face]),
      });
    case 'score':
      return JSON.stringify({
        t: 'score',
        p: message.players.map((p) => [p.id, p.kills, p.deaths, p.assists, p.damage, p.headshots, Math.round(p.pingMs), p.hillS, p.place]),
      });
    case 'drops':
      // Cada drop: [id, tipo, x, y, z, cargador, reserva, segundos que le quedan]; centímetros alcanzan.
      return JSON.stringify({ t: 'drops', d: message.items.map((i) => [i.id, i.kind, round2(i.x), round2(i.y), round2(i.z), i.mag, i.reserve, i.ttlS > 0 ? Math.max(1, Math.round(i.ttlS)) : 0]) });
    case 'loadout':
      return JSON.stringify({ t: 'loadout', p: message.primary ? [message.primary.weapon, message.primary.mag, message.primary.reserve] : null, a: message.active });
    case 'grenade': {
      // El cuerpo viaja con toda la precisión: el cliente lo simula y tiene que llegar al mismo lugar.
      const b = message.body;
      const flags = (b.impacted ? 1 : 0) | (b.stuck ? 2 : 0) | (b.resting ? 4 : 0) | (b.inWater ? 8 : 0);
      return JSON.stringify({ t: 'grenade', i: message.id, k: message.kind, p: message.thrower, a: message.ageS, r: message.armedS, b: [b.x, b.y, b.z, b.vx, b.vy, b.vz, flags] });
    }
    default:
      return JSON.stringify(message);
  }
}

// ── Validar lo que llega al servidor ────────────────────────────────

/** Valida un mensaje recibido por el servidor. Devuelve `null` si no es válido. */
export function parseClientMessage(raw: string): ClientMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'ping': {
      const { sentAt, rttMs } = data;
      if (!isFiniteNumber(sentAt)) return null;
      const ping: PingMessage = { t: 'ping', sentAt };
      if (isFiniteNumber(rttMs)) ping.rttMs = clamp(Math.round(rttMs), 0, MAX_RTT_MS);
      return ping;
    }
    case 'fire': {
      const { seq, tick, origin, yaw, pitch, weapon, spread, seed } = data;
      if (!isNonNegativeInt(seq) || !isFiniteNumber(tick) || !isNonNegativeInt(seed) || !isWeaponId(weapon)) return null;
      if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isFiniteNumber(spread)) return null;
      if (!Array.isArray(origin) || origin.length !== 3 || !origin.every(isFiniteNumber)) return null;
      const [ox, oy, oz] = origin as number[];
      return {
        t: 'fire',
        seq,
        tick: Math.max(0, tick),
        origin: [ox!, oy!, oz!],
        yaw: wrapAngle(yaw),
        pitch: clamp(pitch, -Math.PI / 2, Math.PI / 2),
        weapon,
        spread: clamp(spread, 0, MAX_SPREAD_DEG),
        seed,
      };
    }
    case 'reload': {
      const seq = data['seq'];
      return isNonNegativeInt(seq) ? { t: 'reload', seq } : null;
    }
    case 'switchWeapon': {
      const { seq, slot } = data;
      return isNonNegativeInt(seq) && (slot === 'primary' || slot === 'secondary') ? { t: 'switchWeapon', seq, slot } : null;
    }
    case 'pickup': {
      const { seq, id } = data;
      return isNonNegativeInt(seq) && isNonNegativeInt(id) ? { t: 'pickup', seq, id } : null;
    }
    case 'throw': {
      const { seq, kind, origin, yaw, pitch, soft } = data;
      if (!isNonNegativeInt(seq) || !isGrenadeId(kind) || !isFiniteNumber(yaw) || !isFiniteNumber(pitch) || typeof soft !== 'boolean') return null;
      if (!Array.isArray(origin) || origin.length !== 3 || !origin.every(isFiniteNumber)) return null;
      const [ox, oy, oz] = origin as number[];
      return { t: 'throw', seq, kind, origin: [ox!, oy!, oz!], yaw: wrapAngle(yaw), pitch: clamp(pitch, -Math.PI / 2, Math.PI / 2), soft };
    }
    case 'medkit': {
      const seq = data['seq'];
      return isNonNegativeInt(seq) ? { t: 'medkit', seq } : null;
    }
    case 'createRoom': {
      const { mode, bots } = data;
      if (mode !== undefined && !isModeId(mode)) return null;
      if (bots !== undefined && !isNonNegativeInt(bots)) return null;
      return { t: 'createRoom', mode: isModeId(mode) ? mode : 'practice', bots: isNonNegativeInt(bots) ? Math.min(bots, BOTS_MAX) : 0 };
    }
    case 'joinRoom': {
      const { code, name, color, token } = data;
      if (typeof code !== 'string' || code.length !== ROOM_CODE_LENGTH || !isRoomCode(code)) return null;
      if (typeof name !== 'string' || name.length > RAW_NAME_MAX) return null;
      if (typeof color !== 'string' || !isHexColor(color)) return null;
      if (token !== null && token !== undefined && !isToken(token)) return null;
      return { t: 'joinRoom', code, name, color, token: typeof token === 'string' ? token : null };
    }
    case 'leaveRoom':
      return { t: 'leaveRoom' };
    case 'input': {
      const list = data['c'];
      if (!Array.isArray(list) || list.length > MAX_COMMANDS_PER_MESSAGE) return null;
      const commands: InputCommand[] = [];
      for (const item of list) {
        const command = parseWireCommand(item);
        if (!command) return null;
        commands.push(command);
      }
      return { t: 'input', commands };
    }
    case 'nightVision': {
      const on = data['on'];
      return typeof on === 'boolean' ? { t: 'nightVision', on } : null;
    }
    case 'devGive': {
      const kind = data['kind'];
      return isGrenadeId(kind) || kind === 'medkit' ? { t: 'devGive', kind } : null;
    }
    default:
      return null;
  }
}

/** Un comando del cliente: lo que se sale de rango se recorta (nunca se confía en el cliente). */
function parseWireCommand(item: unknown): InputCommand | null {
  if (!Array.isArray(item) || item.length < 7 || item.length > 8) return null;
  const [seq, forward, strafe, yaw, pitch, buttons, speedMult, teleport] = item as unknown[];
  if (!isNonNegativeInt(seq) || !isFiniteNumber(forward) || !isFiniteNumber(strafe)) return null;
  if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isNonNegativeInt(buttons) || !isFiniteNumber(speedMult)) return null;
  const command: InputCommand = {
    seq,
    forward: clamp(forward, -1, 1),
    strafe: clamp(strafe, -1, 1),
    yaw: wrapAngle(yaw),
    pitch: clamp(pitch, -PITCH_LIMIT_RAD, PITCH_LIMIT_RAD),
    buttons: buttons & COMMAND_BUTTONS_MASK,
    speedMult: clamp(speedMult, SPEED_MULT_MIN, 1),
  };
  if (teleport !== undefined && teleport !== null) {
    if (!Array.isArray(teleport) || teleport.length !== 3) return null;
    const [tx, ty, tz] = teleport as unknown[];
    if (!isFiniteNumber(tx) || !isFiniteNumber(ty) || !isFiniteNumber(tz)) return null;
    command.teleport = [tx, ty, tz];
  }
  return command;
}

// ── Validar lo que llega al cliente ─────────────────────────────────

/** Valida un mensaje recibido por el cliente. Devuelve `null` si no es válido. */
export function parseServerMessage(raw: string): ServerMessage | null {
  const data = parseJsonObject(raw);
  if (!data) return null;
  switch (data['t']) {
    case 'pong': {
      const sentAt = data['sentAt'];
      const serverTime = data['serverTime'];
      return isFiniteNumber(sentAt) && isFiniteNumber(serverTime) ? { t: 'pong', sentAt, serverTime } : null;
    }
    case 'roomCreated': {
      const code = data['code'];
      return typeof code === 'string' && isRoomCode(code) ? { t: 'roomCreated', code } : null;
    }
    case 'welcome': {
      const { playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick, mode } = data;
      if (!isNonNegativeInt(playerId) || typeof roomCode !== 'string' || !isRoomCode(roomCode)) return null;
      if (typeof mapId !== 'string' || typeof token !== 'string' || !isToken(token)) return null;
      if (typeof name !== 'string' || typeof color !== 'string' || !isHexColor(color)) return null;
      if (typeof colorAdjusted !== 'boolean' || typeof resumed !== 'boolean' || !isFiniteNumber(yaw) || !isNonNegativeInt(tick)) return null;
      if (!isModeId(mode)) return null;
      return { t: 'welcome', playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick, mode };
    }
    case 'lobby': {
      const { hostId, players } = data;
      if (!isNonNegativeInt(hostId) || !Array.isArray(players)) return null;
      const list: LobbyPlayer[] = [];
      for (const p of players) {
        if (typeof p !== 'object' || p === null) return null;
        const { id, name, color, team, bot } = p as Record<string, unknown>;
        if (!isNonNegativeInt(id) || typeof name !== 'string' || typeof color !== 'string' || !isHexColor(color)) return null;
        if ((team !== null && !isTeamId(team)) || typeof bot !== 'boolean') return null;
        list.push({ id, name, color, team, bot });
      }
      return { t: 'lobby', hostId, players: list };
    }
    case 'snapshot': {
      const { k: tick, a: ack, y: you, m, p: players } = data;
      if (!isNonNegativeInt(tick) || !isFiniteNumber(ack) || !Array.isArray(players)) return null;
      const body = parseBody(you);
      if (!body) return null;
      if (!Array.isArray(m) || m.length !== 4 || !m.every(isFiniteNumber)) return null;
      const [hp, dead, respawnS, protectedS] = m as number[];
      const me: SelfState = {
        hp: clamp(hp!, 0, PLAYER_HP),
        dead: dead === 1,
        respawnS: Math.max(0, respawnS!),
        protectedS: Math.max(0, protectedS!),
        grenades: [],
        medkits: 0,
        healingS: 0,
        status: [],
      };
      const gear = data['g'];
      if (gear !== undefined) {
        if (!Array.isArray(gear) || gear.length < 2 || gear.length > 2 + MAX_SNAPSHOT_GRENADES || !gear.every(isFiniteNumber)) return null;
        const [medkits, healingS, ...grenades] = gear as number[];
        if (!isNonNegativeInt(medkits)) return null;
        me.medkits = medkits;
        me.healingS = Math.max(0, healingS!);
        for (const index of grenades) {
          const kind = GRENADE_IDS[index];
          if (!kind) return null;
          me.grenades.push(kind);
        }
      }
      const statuses = data['s'];
      if (statuses !== undefined) {
        if (!Array.isArray(statuses) || statuses.length > MAX_SNAPSHOT_STATUSES) return null;
        for (const entry of statuses) {
          if (!Array.isArray(entry) || entry.length !== 3 || !entry.every(isFiniteNumber)) return null;
          const [index, remainingS, strength] = entry as number[];
          const id = STATUS_IDS[index!];
          if (!id) return null;
          me.status.push({ id, remainingS: Math.max(0, remainingS!), strength: clamp(strength!, 0, 1) });
        }
      }
      const list: RemotePlayerState[] = [];
      for (const p of players) {
        if (!Array.isArray(p) || p.length !== 7) return null;
        const [id, x, y, z, yaw, pitch, flags] = p as unknown[];
        if (!isNonNegativeInt(id) || !isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
        if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isNonNegativeInt(flags)) return null;
        list.push({ id, x, y, z, yaw, pitch, flags });
      }
      return { t: 'snapshot', tick, ack, you: body, me, players: list };
    }
    case 'hit': {
      const { target, damage, head, killed } = data;
      if (!isNonNegativeInt(target) || !isNonNegativeInt(damage) || typeof head !== 'boolean' || typeof killed !== 'boolean') return null;
      return { t: 'hit', target, damage, head, killed };
    }
    case 'hurt': {
      const { attacker, x, z, damage, hp, cause } = data;
      if (!isNonNegativeInt(attacker) || !isFiniteNumber(x) || !isFiniteNumber(z) || !isNonNegativeInt(damage)) return null;
      if (!isNonNegativeInt(hp) || !isDamageCause(cause)) return null;
      return { t: 'hurt', attacker, x, z, damage, hp, cause };
    }
    case 'kill': {
      const { killer, victim, cause, headshot } = data;
      if (!isNonNegativeInt(killer) || !isNonNegativeInt(victim) || !isDamageCause(cause) || typeof headshot !== 'boolean') return null;
      return { t: 'kill', killer, victim, cause, headshot };
    }
    case 'respawn': {
      const { yaw, keep } = data;
      return isFiniteNumber(yaw) && typeof keep === 'boolean' ? { t: 'respawn', yaw, keep } : null;
    }
    case 'shot': {
      const { s: shooter, w: weapon, f: from, e: ends } = data;
      if (!isNonNegativeInt(shooter) || !isWeaponId(weapon) || !Array.isArray(ends) || ends.length > MAX_SHOT_ENDS) return null;
      if (!Array.isArray(from) || from.length !== 3 || !from.every(isFiniteNumber)) return null;
      const list: ShotEnd[] = [];
      for (const e of ends) {
        if (!Array.isArray(e) || e.length !== 4 || !e.every(isFiniteNumber)) return null;
        const [x, y, z, kind] = e as number[];
        if (!Number.isInteger(kind) || kind! < 0 || kind! >= 2 + FACE_NORMALS.length) return null;
        list.push({ x: x!, y: y!, z: z!, impact: kind === 0 ? 'none' : kind === 1 ? 'body' : 'wall', face: Math.max(0, kind! - 2) });
      }
      const [fx, fy, fz] = from as number[];
      return { t: 'shot', shooter, weapon, from: [fx!, fy!, fz!], ends: list };
    }
    case 'score': {
      const players = data['p'];
      if (!Array.isArray(players)) return null;
      const list: ScoreEntry[] = [];
      for (const p of players) {
        if (!Array.isArray(p) || p.length !== 9) return null;
        const [id, kills, deaths, assists, damage, headshots, pingMs, hillS, place] = p as unknown[];
        if (!isNonNegativeInt(id) || !Number.isSafeInteger(kills) || !isNonNegativeInt(deaths) || !isNonNegativeInt(assists)) return null;
        if (!isNonNegativeInt(damage) || !isNonNegativeInt(headshots) || !isNonNegativeInt(pingMs) || !isNonNegativeInt(hillS)) return null;
        if (!isNonNegativeInt(place) || place > MAX_ROYALE_PLAYERS) return null;
        list.push({ id, kills: kills as number, deaths, assists, damage, headshots, hillS, place, pingMs });
      }
      return { t: 'score', players: list };
    }
    case 'drops': {
      const list = data['d'];
      if (!Array.isArray(list) || list.length > MAX_DROPS) return null;
      const items: FloorItem[] = [];
      for (const d of list) {
        if (!Array.isArray(d) || d.length !== 8) return null;
        const [id, kind, x, y, z, mag, reserve, ttlS] = d as unknown[];
        if (!isNonNegativeInt(id) || !isLootKind(kind) || !isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
        if (!isNonNegativeInt(mag) || !isNonNegativeInt(reserve) || !isNonNegativeInt(ttlS)) return null;
        items.push({ id, kind, x, y, z, mag, reserve, ttlS });
      }
      return { t: 'drops', items };
    }
    case 'loadout': {
      const { p, a: active } = data;
      if (active !== 'primary' && active !== 'secondary') return null;
      if (p === null) return { t: 'loadout', primary: null, active };
      if (!Array.isArray(p) || p.length !== 3) return null;
      const [weapon, mag, reserve] = p as unknown[];
      if (!isWeaponId(weapon) || WEAPONS[weapon].slot !== 'primary' || !isNonNegativeInt(mag) || !isNonNegativeInt(reserve)) return null;
      return { t: 'loadout', primary: { weapon, mag, reserve }, active };
    }
    case 'grenade': {
      const { i: id, k: kind, p: thrower, a: ageS, r: armedS, b } = data;
      if (!isNonNegativeInt(id) || !isGrenadeId(kind) || !isNonNegativeInt(thrower) || !isFiniteNumber(ageS)) return null;
      if (armedS !== null && !isFiniteNumber(armedS)) return null;
      if (!Array.isArray(b) || b.length !== 7 || !b.every(isFiniteNumber)) return null;
      const [x, y, z, vx, vy, vz, flags] = b as number[];
      const body: GrenadeBody = {
        x: x!,
        y: y!,
        z: z!,
        vx: vx!,
        vy: vy!,
        vz: vz!,
        impacted: (flags! & 1) !== 0,
        stuck: (flags! & 2) !== 0,
        resting: (flags! & 4) !== 0,
        inWater: (flags! & 8) !== 0,
      };
      return { t: 'grenade', id, kind, thrower, ageS: clamp(ageS, 0, MAX_EVENT_AGE_S), armedS: armedS === null ? null : clamp(armedS, 0, MAX_EVENT_AGE_S), body };
    }
    case 'blast': {
      const { id, kind, thrower, x, y, z, pulse, ageS, water } = data;
      if (!isNonNegativeInt(id) || !isGrenadeId(kind) || !isNonNegativeInt(thrower) || !isNonNegativeInt(pulse)) return null;
      if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z) || !isFiniteNumber(ageS) || typeof water !== 'boolean') return null;
      return { t: 'blast', id, kind, thrower, x, y, z, pulse, ageS: clamp(ageS, 0, MAX_EVENT_AGE_S), water };
    }
    case 'match': {
      const { mode, phase, timeLeftS, scoreLimit, teamScores, hill, round, royale, result } = data;
      if (!isModeId(mode) || (phase !== 'playing' && phase !== 'ended') || !isFiniteNumber(timeLeftS) || !isNonNegativeInt(scoreLimit)) return null;
      let scores: [number, number] | null = null;
      if (teamScores !== null) {
        if (!Array.isArray(teamScores) || teamScores.length !== 2 || !teamScores.every((v) => Number.isSafeInteger(v))) return null;
        scores = [teamScores[0] as number, teamScores[1] as number];
      }
      let hillState: HillState | null = null;
      if (hill !== null) {
        if (typeof hill !== 'object' || hill === undefined) return null;
        const { zone, next, moveInS, holderTeam, holderId, contested } = hill as Record<string, unknown>;
        if (!isNonNegativeInt(zone) || zone >= MAX_HILL_ZONES || !isNonNegativeInt(next) || next >= MAX_HILL_ZONES || !isFiniteNumber(moveInS)) return null;
        if ((holderTeam !== null && !isTeamId(holderTeam)) || !isNonNegativeInt(holderId) || typeof contested !== 'boolean') return null;
        hillState = { zone, next, moveInS: Math.max(0, moveInS), holderTeam, holderId, contested };
      }
      let roundState: RoundState | null = null;
      if (round !== null) {
        if (typeof round !== 'object' || round === undefined) return null;
        roundState = parseRound(round as Record<string, unknown>);
        if (!roundState) return null;
      }
      let royaleState: RoyaleState | null = null;
      if (royale !== null) {
        if (typeof royale !== 'object' || royale === undefined) return null;
        royaleState = parseRoyale(royale as Record<string, unknown>);
        if (!royaleState) return null;
      }
      let parsed: MatchResult | null = null;
      if (result !== null) {
        if (typeof result !== 'object' || result === undefined) return null;
        const { reason, winner, winnerTeam, mvp } = result as Record<string, unknown>;
        if ((reason !== 'score' && reason !== 'time') || !isNonNegativeInt(winner) || !isNonNegativeInt(mvp)) return null;
        if (winnerTeam !== null && !isTeamId(winnerTeam)) return null;
        parsed = { reason, winner, winnerTeam, mvp };
      }
      return { t: 'match', mode, phase, timeLeftS: Math.max(0, timeLeftS), scoreLimit, teamScores: scores, hill: hillState, round: roundState, royale: royaleState, result: parsed };
    }
    case 'error': {
      const { code, message } = data;
      if (typeof code !== 'string' || !isErrorCode(code) || typeof message !== 'string') return null;
      return { t: 'error', code, message };
    }
    default:
      return null;
  }
}

/** Un par [azul, naranja] de enteros ≥ 0 (vivos o jugadores de cada equipo). */
function parseTeamPair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(isNonNegativeInt)) return null;
  return [value[0] as number, value[1] as number];
}

function parseRound(data: Record<string, unknown>): RoundState | null {
  const { number, phase, leftS, winner, alive, players, swapped } = data;
  if (!isNonNegativeInt(number) || typeof phase !== 'string' || !(ROUND_PHASES as readonly string[]).includes(phase)) return null;
  if (!isFiniteNumber(leftS) || (winner !== null && !isTeamId(winner)) || typeof swapped !== 'boolean') return null;
  const aliveCount = parseTeamPair(alive);
  const playerCount = parseTeamPair(players);
  if (!aliveCount || !playerCount) return null;
  return { number, phase: phase as RoundPhase, leftS: Math.max(0, leftS), winner, alive: aliveCount, players: playerCount, swapped };
}

/** Un círculo de la zona {x, z, r} (m) con números finitos y radio positivo. */
function parseCircle(value: unknown): ZoneCircle | null {
  if (typeof value !== 'object' || value === null) return null;
  const { x, z, r } = value as Record<string, unknown>;
  if (!isFiniteNumber(x) || !isFiniteNumber(z) || !isFiniteNumber(r) || r <= 0) return null;
  return { x, z, r };
}

function parseRoyale(data: Record<string, unknown>): RoyaleState | null {
  const { phase, alive, players, joinS, zone } = data;
  if (phase !== 'waiting' && phase !== 'live') return null;
  if (!isNonNegativeInt(alive) || alive > MAX_ROYALE_PLAYERS || !isNonNegativeInt(players) || players > MAX_ROYALE_PLAYERS || !isFiniteNumber(joinS)) return null;
  let zoneState: ZoneState | null = null;
  if (zone !== null) {
    if (typeof zone !== 'object' || zone === undefined) return null;
    const z = zone as Record<string, unknown>;
    const { stage, leftS, dps } = z;
    if (typeof z['phase'] !== 'string' || !(ZONE_PHASES as readonly string[]).includes(z['phase'])) return null;
    if (!isNonNegativeInt(stage) || stage > MAX_ZONE_STAGES || !isFiniteNumber(leftS) || !isFiniteNumber(dps)) return null;
    const circle = parseCircle(z['circle']);
    const next = z['next'] === null ? null : parseCircle(z['next']);
    if (!circle || (z['next'] !== null && !next)) return null;
    zoneState = { phase: z['phase'] as ZonePhase, stage, leftS: Math.max(0, leftS), circle, next, dps: Math.max(0, dps) };
  }
  return { phase, alive, players, joinS: Math.max(0, joinS), zone: zoneState };
}

function parseBody(value: unknown): PlayerBody | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const body: Partial<PlayerBody> = {};
  for (const key of BODY_NUMBERS) {
    const v = data[key];
    if (!isFiniteNumber(v)) return null;
    body[key] = v;
  }
  for (const key of BODY_BOOLEANS) {
    const v = data[key];
    if (typeof v !== 'boolean') return null;
    body[key] = v;
  }
  return body as PlayerBody;
}

const ERROR_CODES: readonly ErrorCode[] = ['roomNotFound', 'roomFull', 'badName', 'badColor', 'tooManyRooms', 'rateLimited', 'notInRoom'];

function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.length === TOKEN_LENGTH && /^[0-9a-f]+$/.test(value);
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
