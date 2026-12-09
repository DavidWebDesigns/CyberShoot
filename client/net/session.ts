import type { InputCommand } from '@cybershoot/shared/playerCommand';
import type { ErrorMessage, LobbyMessage, ServerMessage, SnapshotMessage, WelcomeMessage } from '@cybershoot/shared/protocol';
import { ServerConnection, type ConnectionStatus } from './connection';

// Sesión de juego: crear una sala, entrar con código y volver a entrar solo si se corta la
// conexión (docs/red-y-salas.md). El token de reconexión se guarda por pestaña
// (sessionStorage): al recargar vuelves al mismo jugador, y otra pestaña con el mismo link
// entra como otro jugador.

export interface Profile {
  name: string;
  color: string;
}

export type SessionState =
  | { kind: 'idle' }
  | { kind: 'creating'; profile: Profile }
  | { kind: 'joining'; code: string; profile: Profile }
  | { kind: 'playing'; code: string; profile: Profile; playerId: number };

export interface SessionEvents {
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

  /** Crea una sala privada y entra. */
  create(profile: Profile): void {
    this.state = { kind: 'creating', profile };
    this.connection.send({ t: 'createRoom' });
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

  private sendJoin(code: string, profile: Profile): void {
    const token = sessionStorage.getItem(TOKEN_KEY(code));
    this.connection.send({ t: 'joinRoom', code, name: profile.name, color: profile.color, token });
  }

  /** Se abrió (o volvió) la conexión: retomar lo que se estaba haciendo. */
  private resume(): void {
    const s = this.state;
    if (s.kind === 'creating') this.connection.send({ t: 'createRoom' });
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
