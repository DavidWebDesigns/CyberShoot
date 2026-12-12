import { ROYALE_JOIN_WINDOW_S, ROYALE_MIN_PLAYERS } from '@cybershoot/shared/constants';
import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { MatchResult, RoyaleState, ZoneState } from '@cybershoot/shared/protocol';
import { planZone, zoneCircleAt, zoneDps, ZONE_SCHEDULE, zoneTiming, type ZoneCircle, type ZoneSchedule } from '@cybershoot/shared/zone';
import { enemiesByTeam, NO_CHANGES, pickMvp, type GameMode, type ModeActor, type ModeChanges, type ModePlayer } from './gameMode';

// Último en pie (docs/modos.md → Último en pie, estilo battle royale): todos contra todos en el
// mapa completo, sin reaparecer; gana el último vivo. Con menos de ROYALE_MIN_PLAYERS se espera
// (`waiting`: se juega libre, con reaparición y sin zona). Al haber con quién, empieza la partida
// (`newRound`: la sala reparte a todos en spawns al azar, con la pistola, y regenera los drops) y
// corre la zona que se cierra (shared/zone.ts): el modo sabe dónde está el borde y cuánto daño
// hace afuera; la sala aplica ese daño. Quien entra a la sala en los primeros ROYALE_JOIN_WINDOW_S
// aparece vivo; después, de espectador hasta la próxima partida. El puesto de cada uno (#3 de 24)
// se anota cuando deja de estar vivo: los que caen en el mismo tick comparten puesto. Las bajas no
// dan puntos (el marcador las muestra) y el suicidio (caída, granada propia, la zona) no resta.

export interface LastStandingOptions {
  /** El primer círculo de la zona (m): centrado en el mapa. */
  start: ZoneCircle;
  /** Dónde puede terminar la zona (m, en el plano). Sin ninguno, en el centro del primer círculo. */
  centers: readonly { x: number; z: number }[];
  /** Azar de la sala (con semilla): el centro final y los desvíos de los círculos. */
  random: () => number;
  /** Tiempos de la zona (las pruebas usan unos más cortos). */
  schedule?: ZoneSchedule;
}

export class LastStanding implements GameMode {
  private elapsed = 0;
  private phase: 'waiting' | 'live' = 'waiting';
  /** Segundos desde que empezó la partida: el reloj de la zona. */
  private liveS = 0;
  private circles: ZoneCircle[] = [];
  /** Los que estuvieron vivos en esta partida (la empezaron o entraron a tiempo). */
  private readonly entered = new Set<number>();
  /** Vivos en el último tick (para anotar el puesto de los que caen). */
  private alive = new Set<number>();
  /** Esperando: cuántos hay en la sala. */
  private present = 0;
  /** Fase y etapa de la zona del último tick: al cambiar se avisa (`match`). */
  private zoneKey = '';
  /**
   * Cambió cuántos quedan vivos (o se anotó un puesto) y falta avisar: también los que nota
   * `checkWinCondition` (la zona, una granada o un estado matan entre el tick y esa pregunta).
   */
  private aliveChanged = false;
  private placesChanged = false;
  private readonly schedule: ZoneSchedule;

  constructor(
    readonly info: ModeInfo,
    private readonly options: LastStandingOptions,
  ) {
    this.schedule = options.schedule ?? ZONE_SCHEDULE;
  }

  get elapsedS(): number {
    return this.elapsed;
  }

  /** Segundos de partida (0 esperando): el reloj de la zona (pruebas). */
  get liveSeconds(): number {
    return this.phase === 'live' ? this.liveS : 0;
  }

  /** Los círculos de la partida en juego (pruebas). */
  get zoneCircles(): readonly ZoneCircle[] {
    return this.circles;
  }

  onPlayerJoin(): TeamId | null {
    return null;
  }

  /** Las bajas ya las anota el marcador; el puesto se anota en el tick (los que caen juntos lo comparten). */
  onPlayerDeath(): void {}

  /** Esperando se reaparece; en la partida, solo entra vivo quien no estuvo todavía, en los primeros segundos. */
  canRespawn(player: ModePlayer): boolean {
    if (this.phase === 'waiting') return true;
    return !this.entered.has(player.id) && this.liveS < ROYALE_JOIN_WINDOW_S;
  }

  areEnemies(a: ModePlayer, b: ModePlayer): boolean {
    return enemiesByTeam(false, a, b);
  }

  canDamage(attacker: ModePlayer | null, victim: ModePlayer): boolean {
    if (!attacker || attacker.id === victim.id) return true;
    return this.areEnemies(attacker, victim);
  }

  canApplyStatus(source: ModePlayer | null, victim: ModePlayer): boolean {
    return this.canDamage(source, victim);
  }

  /**
   * Un tick: esperando, empieza la partida cuando hay con quién. Jugando, corre el reloj de la
   * zona, anota quién entró y el puesto de los que cayeron, y avisa (`match`) cuando cambia la fase
   * de la zona o cuántos quedan vivos.
   */
  tick(dt: number, players: readonly ModeActor[]): Readonly<ModeChanges> {
    this.elapsed += dt;
    if (this.phase === 'waiting') {
      const changed = players.length !== this.present;
      this.present = players.length;
      if (players.length >= ROYALE_MIN_PLAYERS) {
        this.begin(players);
        return { match: true, score: true, newRound: true };
      }
      return changed ? { match: true, score: false, newRound: false } : NO_CHANGES;
    }
    this.liveS += dt;
    this.settle(players);
    for (const p of players) if (p.alive) this.entered.add(p.id);
    const timing = zoneTiming(this.liveS, this.schedule, this.circles.length - 1);
    const key = `${timing.phase}:${timing.stage}`;
    const zoneChanged = key !== this.zoneKey;
    this.zoneKey = key;
    const match = this.aliveChanged || zoneChanged;
    const score = this.placesChanged;
    this.aliveChanged = false;
    this.placesChanged = false;
    return match || score ? { match, score, newRound: false } : NO_CHANGES;
  }

  timeLeftS(): number {
    return 0;
  }

  teamScores(): null {
    return null;
  }

  hill(): null {
    return null;
  }

  spawnAllowed(): boolean {
    return true;
  }

  spawnBase(): null {
    return null;
  }

  round(): null {
    return null;
  }

  royale(): RoyaleState {
    const live = this.phase === 'live';
    return {
      phase: this.phase,
      alive: live ? this.alive.size : this.present,
      players: live ? this.entered.size : this.present,
      joinS: live ? Math.max(0, ROYALE_JOIN_WINDOW_S - this.liveS) : 0,
      zone: live ? this.zoneState() : null,
    };
  }

  royaleZone(): { circle: ZoneCircle; dps: number } | null {
    if (this.phase !== 'live' || this.circles.length === 0) return null;
    return { circle: zoneCircleAt(this.circles, this.liveS, this.schedule), dps: zoneDps(this.liveS, this.schedule) };
  }

  locked(): boolean {
    return false;
  }

  /** Gana el último vivo (puesto 1). Si los últimos caen en el mismo tick, empate. MVP: el de más bajas. */
  checkWinCondition(players: readonly ModeActor[]): MatchResult | null {
    if (this.phase !== 'live' || this.liveS <= 0) return null;
    this.settle(players);
    const living = players.filter((p) => p.alive);
    if (living.length > 1) return null;
    const winner = living[0];
    if (winner) winner.stats.place = 1;
    return { reason: 'score', winner: winner?.id ?? 0, winnerTeam: null, mvp: pickMvp(players) };
  }

  reset(): void {
    this.elapsed = 0;
    this.phase = 'waiting';
    this.liveS = 0;
    this.circles = [];
    this.entered.clear();
    this.alive = new Set();
    this.present = 0;
    this.zoneKey = '';
    this.aliveChanged = false;
    this.placesChanged = false;
  }

  /**
   * Empieza la partida: el centro final al azar y los círculos de cada etapa. Todos los que están
   * en la sala (conectados) van a aparecer vivos con `newRound`: ya cuentan como vivos.
   */
  private begin(players: readonly ModeActor[]): void {
    const { start, centers, random } = this.options;
    this.phase = 'live';
    this.liveS = 0;
    this.entered.clear();
    this.alive = new Set(players.map((p) => p.id));
    for (const id of this.alive) this.entered.add(id);
    this.zoneKey = '';
    this.aliveChanged = false;
    this.placesChanged = false;
    const final = centers.length > 0 ? centers[Math.min(centers.length - 1, Math.floor(random() * centers.length))]! : start;
    this.circles = planZone(start, final, random);
  }

  /**
   * Quiénes siguen vivos: los que dejaron de estarlo desde la última vez quedan en el puesto
   * (vivos ahora + 1). Quien se fue de la sala estando vivo no cuenta como parte de la partida.
   * Lo que cambió queda anotado para avisarlo en el próximo tick.
   */
  private settle(players: readonly ModeActor[]): void {
    const now = new Set<number>();
    for (const p of players) if (p.alive) now.add(p.id);
    const byId = new Map(players.map((p) => [p.id, p]));
    const place = now.size + 1;
    let placed = false;
    let changed = now.size !== this.alive.size;
    for (const id of this.alive) {
      if (now.has(id)) continue;
      changed = true;
      const p = byId.get(id);
      if (p) {
        p.stats.place = place;
        placed = true;
      } else {
        this.entered.delete(id);
      }
    }
    this.alive = now;
    if (changed) this.aliveChanged = true;
    if (placed) this.placesChanged = true;
  }

  /** La zona para el mensaje `match`: el círculo de la etapa (o del que sale el borde) y el siguiente. */
  private zoneState(): ZoneState | null {
    if (this.circles.length === 0) return null;
    const stages = this.circles.length - 1;
    const timing = zoneTiming(this.liveS, this.schedule, stages);
    const shrinking = timing.phase === 'shrink';
    const circle = this.circles[shrinking ? timing.stage - 1 : timing.stage]!;
    const next = timing.phase === 'final' ? null : (this.circles[shrinking ? timing.stage : timing.stage + 1] ?? null);
    return { phase: timing.phase, stage: timing.stage, leftS: timing.leftS, circle: { ...circle }, next: next && { ...next }, dps: zoneDps(this.liveS, this.schedule) };
  }
}
