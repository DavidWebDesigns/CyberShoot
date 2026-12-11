import type { ModeId } from '@cybershoot/shared/modes';
import type { InputCommand } from '@cybershoot/shared/playerCommand';
import type {
  BlastMessage,
  CombatMessage,
  DevGiveMessage,
  DropsMessage,
  ErrorMessage,
  GrenadeMessage,
  HitMessage,
  HurtMessage,
  KillMessage,
  LoadoutMessage,
  LobbyMessage,
  MatchMessage,
  RespawnMessage,
  ScoreMessage,
  ServerMessage,
  ShotMessage,
  SnapshotMessage,
  WelcomeMessage,
} from '@cybershoot/shared/protocol';
import { ServerConnection, type ConnectionStatus } from './connection';

// Sesión de juego: crear una sala, entrar con código y volver a entrar solo si se corta la
// conexión (docs/red-y-salas.md). El token de reconexión se guarda por pestaña
// (sessionStorage): al recargar vuelves al mismo jugador, y otra pestaña con el mismo link
// entra como otro jugador.

export interface Profile {
  name: string;
  color: string;
}

/** Lo que se pide al crear una sala: el modo y cuántos bots de prueba (?bots=N). */
export interface RoomSetup {
  mode: ModeId;
  bots: number;
}

export type SessionState =
  | { kind: 'idle' }
  | { kind: 'creating'; profile: Profile; setup: RoomSetup }
  | { kind: 'joining'; code: string; profile: Profile }
  | { kind: 'playing'; code: string; profile: Profile; playerId: number };

/** Lo que pasa en el combate: llega solo mientras se está jugando en una sala. */
export interface CombatEvents {
  /** Un disparo propio le pegó a alguien (hitmarker). */
  onHit(hit: HitMessage): void;
  /** Recibió daño (indicador de dirección). */
  onHurt(hurt: HurtMessage): void;
  /** Una baja en la sala (kill feed). */
  onKill(kill: KillMessage): void;
  /** Reapareció: el próximo snapshot trae el cuerpo nuevo. */
  onRespawn(respawn: RespawnMessage): void;
  /** Otro jugador disparó (trazadoras). */
  onShot(shot: ShotMessage): void;
  onScore(score: ScoreMessage): void;
  /** Lo que hay en el piso (la lista entera, cada vez que cambia). */
  onDrops(drops: DropsMessage): void;
  /** El servidor rechazó una recogida: las armas como él las tiene. */
  onLoadout(loadout: LoadoutMessage): void;
  /** Una granada en vuelo (lanzada ahora, o al entrar las que ya volaban). */
  onGrenade(grenade: GrenadeMessage): void;
  /** Una granada explotó (o el humo, el charco o el fuego que siguen activos al entrar). */
  onBlast(blast: BlastMessage): void;
  /** Estado de la partida: reloj, puntos de los equipos, fin y MVP. */
  onMatch(match: MatchMessage): void;
}

export interface SessionEvents extends CombatEvents {
  onStatus(status: ConnectionStatus): void;
  /** Entró (o volvió a entrar) a la sala. */
  onWelcome(welcome: WelcomeMessage): void;
  onLobby(lobby: LobbyMessage): void;
  onSnapshot(snapshot: SnapshotMessage, arrivedAtMs: number): void;
  /** No se pudo crear o entrar (o la sala ya no existe al reconectar): la sesión vuelve a 'idle'. */
  onError(error: ErrorMessage): void;
}

const TOKEN_KEY = (code: string): string => `cybershoot.token.${code}`;

export class GameSession {
  private state: SessionState = { kind: 'idle' };
  private readonly connection: ServerConnection;

  constructor(private readonly events: SessionEvents) {
    this.connection = new ServerConnection({
      onStatus: (status) => events.onStatus(status),
      onOpen: () => this.resume(),
      onMessage: (message) => this.receive(message),
    });
  }

  get current(): SessionState {
    return this.state;
  }

  get pingMs(): number | null {
    return this.connection.pingMs;
  }

  /** Crea una sala privada con ese modo (y bots de prueba) y entra. */
  create(profile: Profile, setup: RoomSetup): void {
    this.state = { kind: 'creating', profile, setup };
    this.connection.send({ t: 'createRoom', ...setup });
  }

  join(code: string, profile: Profile): void {
    this.state = { kind: 'joining', code, profile };
    this.sendJoin(code, profile);
  }

  /** Vuelve al menú: sale de la sala a propósito (no queda esperando reconexión). */
  leave(): void {
    if (this.state.kind === 'playing') sessionStorage.removeItem(TOKEN_KEY(this.state.code));
    this.connection.send({ t: 'leaveRoom' });
    this.state = { kind: 'idle' };
  }

  sendInput(commands: InputCommand[]): void {
    if (this.state.kind === 'playing' && commands.length > 0) this.connection.send({ t: 'input', commands });
  }

  sendNightVision(on: boolean): void {
    if (this.state.kind === 'playing') this.connection.send({ t: 'nightVision', on });
  }

  /** Disparo, recarga, cambio de arma o arma de prueba: van después de los comandos de ese cuadro. */
  sendCombat(message: CombatMessage): void {
    if (this.state.kind === 'playing') this.connection.send(message);
  }

  /** Herramienta de prueba (salas de práctica): una granada o un botiquín. */
  sendDevGive(kind: DevGiveMessage['kind']): void {
    if (this.state.kind === 'playing') this.connection.send({ t: 'devGive', kind });
  }

  private sendJoin(code: string, profile: Profile): void {
    const token = sessionStorage.getItem(TOKEN_KEY(code));
    this.connection.send({ t: 'joinRoom', code, name: profile.name, color: profile.color, token });
  }

  /** Se abrió (o volvió) la conexión: retomar lo que se estaba haciendo. */
  private resume(): void {
    const s = this.state;
    if (s.kind === 'creating') this.connection.send({ t: 'createRoom', ...s.setup });
    else if (s.kind === 'joining' || s.kind === 'playing') this.sendJoin(s.code, s.profile);
  }

  private receive(message: ServerMessage): void {
    const s = this.state;
    switch (message.t) {
      case 'roomCreated':
        if (s.kind === 'creating') this.join(message.code, s.profile);
        break;
      case 'welcome':
        if (s.kind !== 'joining' && s.kind !== 'playing') break;
        sessionStorage.setItem(TOKEN_KEY(message.roomCode), message.token);
        this.state = { kind: 'playing', code: message.roomCode, profile: s.profile, playerId: message.playerId };
        this.events.onWelcome(message);
        break;
      case 'lobby':
        if (s.kind === 'playing') this.events.onLobby(message);
        break;
      case 'snapshot':
        if (s.kind === 'playing') this.events.onSnapshot(message, performance.now());
        break;
      case 'hit':
        if (s.kind === 'playing') this.events.onHit(message);
        break;
      case 'hurt':
        if (s.kind === 'playing') this.events.onHurt(message);
        break;
      case 'kill':
        if (s.kind === 'playing') this.events.onKill(message);
        break;
      case 'respawn':
        if (s.kind === 'playing') this.events.onRespawn(message);
        break;
      case 'shot':
        if (s.kind === 'playing') this.events.onShot(message);
        break;
      case 'score':
        if (s.kind === 'playing') this.events.onScore(message);
        break;
      case 'drops':
        if (s.kind === 'playing') this.events.onDrops(message);
        break;
      case 'loadout':
        if (s.kind === 'playing') this.events.onLoadout(message);
        break;
      case 'grenade':
        if (s.kind === 'playing') this.events.onGrenade(message);
        break;
      case 'blast':
        if (s.kind === 'playing') this.events.onBlast(message);
        break;
      case 'match':
        if (s.kind === 'playing') this.events.onMatch(message);
        break;
      case 'error':
        if (s.kind === 'idle') break;
        this.state = { kind: 'idle' };
        this.events.onError(message);
        break;
      case 'pong':
        break;
    }
  }
}
