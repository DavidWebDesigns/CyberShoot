import { HILL_ROTATE_S, HILL_SPAWN_CLEAR_M, HILL_WARNING_S } from '@cybershoot/shared/constants';
import { HILL_EMPTY, hillControl, hillDistance, hillPoints, insideHill, nextHill, wholeSeconds, type HillControl } from '@cybershoot/shared/hill';
import type { HillZone } from '@cybershoot/shared/maps/mapDef';
import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { HillState, MatchResult } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import type { PlayerStats } from '../stats';
import { balancedTeam, enemiesByTeam, NO_CHANGES, pickMvp, type GameMode, type ModeActor, type ModeChanges, type ModePlayer } from './gameMode';

// Rey de la Colina (docs/modos.md, inspirado en Halo King of the Hill y CoD Hardpoint): una zona
// marcada en el piso; quien está dentro sin enemigos suma HILL_POINTS_PER_S. Con enemigos de dos
// bandos dentro está disputada y nadie suma. Cada HILL_ROTATE_S la zona se mueve a otra de las
// `hillZones` del mapa (la siguiente se conoce de antemano: el HUD la anuncia HILL_WARNING_S
// antes). Gana el primero en llegar a los puntos del modo o el que va ganando al terminar el
// tiempo. Con `teams` es 5v5: suma el equipo, sin fuego amigo (como Deathmatch por equipos).
// Cada partida empieza en la primera zona del mapa (pareja para los dos equipos).

export class KingOfTheHill implements GameMode {
  private elapsed = 0;
  private zone = 0;
  private next = 0;
  /** Segundo de partida en que la zona se mueve. */
  private moveAt = HILL_ROTATE_S;
  /** Segundos que cada equipo estuvo sumando [azul, naranja]. */
  private readonly teamHillS: [number, number] = [0, 0];
  private control: HillControl = HILL_EMPTY;

  constructor(
    readonly info: ModeInfo,
    private readonly zones: readonly HillZone[],
    /** Azar para elegir la siguiente zona (de 0 a 1): el de la sala, con semilla. */
    private readonly random: () => number = Math.random,
  ) {
    if (zones.length === 0) throw new Error(`${info.name} necesita zonas (hillZones) en el mapa`);
    this.reset();
  }

  get elapsedS(): number {
    return this.elapsed;
  }

  /** La zona activa. */
  get activeZone(): HillZone {
    return this.zones[this.zone]!;
  }

  onPlayerJoin(others: readonly ModePlayer[]): TeamId | null {
    return this.info.teams ? balancedTeam(others, this.pointsOfTeams()) : null;
  }

  /** Las bajas no dan puntos: morir solo cuesta la reaparición (más larga que en Deathmatch). */
  onPlayerDeath(): void {}

  canRespawn(): boolean {
    return true;
  }

  areEnemies(a: ModePlayer, b: ModePlayer): boolean {
    return enemiesByTeam(this.info.teams, a, b);
  }

  canDamage(attacker: ModePlayer | null, victim: ModePlayer): boolean {
    if (!attacker || attacker.id === victim.id) return true;
    return this.areEnemies(attacker, victim);
  }

  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean {
    if (status === 'blinded') return true;
    return this.canDamage(source, victim);
  }

  /**
   * Un tick: si toca, la zona se mueve; después se mira quién está vivo dentro, quién la controla
   * y se suman los segundos (al equipo y a cada uno de los suyos que está dentro, o al único
   * jugador sin equipos). Avisa cuando cambian el dueño, la zona o un punto entero.
   */
  tick(dt: number, players: readonly ModeActor[]): Readonly<ModeChanges> {
    this.elapsed += dt;
    let match = false;
    let score = false;
    // (con margen: sumar 1/30 de a uno no llega justo al segundo exacto)
    if (this.elapsed + 1e-6 >= this.moveAt) {
      this.zone = this.next;
      this.next = nextHill(this.zones.length, this.zone, this.random);
      this.moveAt += HILL_ROTATE_S;
      match = true;
    }
    const zone = this.activeZone;
    const inside = players.filter((p) => p.alive && insideHill(zone, p.body.x, p.body.y, p.body.z));
    const control = hillControl(inside, this.info.teams);
    if (control.team !== this.control.team || control.playerId !== this.control.playerId || control.contested !== this.control.contested) {
      this.control = control;
      match = true;
    }
    if (control.team !== null) {
      const before = hillPoints(this.teamHillS[control.team]);
      this.teamHillS[control.team] += dt;
      if (hillPoints(this.teamHillS[control.team]) !== before) match = true;
      for (const p of inside) if (addHillTime(p.stats, dt)) score = true;
    } else if (control.playerId !== 0) {
      if (addHillTime(inside[0]!.stats, dt)) score = true;
    }
    return match || score ? { match, score, newRound: false } : NO_CHANGES;
  }

  timeLeftS(): number {
    return this.info.timeLimitS > 0 ? Math.max(0, this.info.timeLimitS - this.elapsed) : 0;
  }

  teamScores(): [number, number] | null {
    return this.info.teams ? this.pointsOfTeams() : null;
  }

  hill(): HillState {
    return {
      zone: this.zone,
      next: this.next,
      moveInS: Math.max(0, this.moveAt - this.elapsed),
      holderTeam: this.control.team,
      holderId: this.control.playerId,
      contested: this.control.contested,
    };
  }

  /**
   * Nadie aparece a menos de HILL_SPAWN_CLEAR_M de la zona activa, ni de la siguiente durante el
   * aviso (aparecer encima de la zona que llega sería ventaja).
   */
  spawnAllowed(x: number, z: number): boolean {
    if (hillDistance(this.activeZone, x, z) < HILL_SPAWN_CLEAR_M) return false;
    const warning = this.moveAt - this.elapsed <= HILL_WARNING_S;
    return !(warning && hillDistance(this.zones[this.next]!, x, z) < HILL_SPAWN_CLEAR_M);
  }

  spawnBase(team: TeamId | null): TeamId | null {
    return team;
  }

  round(): null {
    return null;
  }

  royale(): null {
    return null;
  }

  royaleZone(): null {
    return null;
  }

  locked(): boolean {
    return false;
  }

  checkWinCondition(players: readonly ModePlayer[]): MatchResult | null {
    const { scoreLimit, timeLimitS, teams } = this.info;
    const timeUp = timeLimitS > 0 && this.elapsed >= timeLimitS;
    const mvp = pickMvp(players, (s) => wholeSeconds(s.hillS));
    if (teams) {
      const [blue, orange] = this.pointsOfTeams();
      const reached = scoreLimit > 0 && (blue >= scoreLimit || orange >= scoreLimit);
      if (!reached && !timeUp) return null;
      const winnerTeam: TeamId | null = blue === orange ? null : blue > orange ? 0 : 1;
      return { reason: reached ? 'score' : 'time', winner: 0, winnerTeam, mvp };
    }
    let top: ModePlayer | null = null;
    let tied = false;
    for (const p of players) {
      const points = hillPoints(p.stats.hillS);
      const best = top ? hillPoints(top.stats.hillS) : -1;
      if (points > best) {
        top = p;
        tied = false;
      } else if (points === best) {
        tied = true;
      }
    }
    const reached = scoreLimit > 0 && top !== null && hillPoints(top.stats.hillS) >= scoreLimit;
    if (!reached && !timeUp) return null;
    // Al terminar el tiempo, empate si dos tienen los mismos puntos arriba.
    return { reason: reached ? 'score' : 'time', winner: top && (reached || !tied) ? top.id : 0, winnerTeam: null, mvp };
  }

  reset(): void {
    this.elapsed = 0;
    this.zone = 0;
    this.next = nextHill(this.zones.length, 0, this.random);
    this.moveAt = HILL_ROTATE_S;
    this.teamHillS[0] = 0;
    this.teamHillS[1] = 0;
    this.control = HILL_EMPTY;
  }

  private pointsOfTeams(): [number, number] {
    return [hillPoints(this.teamHillS[0]), hillPoints(this.teamHillS[1])];
  }
}

/** Suma tiempo en la colina; devuelve si cambió el segundo entero (lo que ve el marcador). */
function addHillTime(stats: PlayerStats, dt: number): boolean {
  const before = wholeSeconds(stats.hillS);
  stats.hillS += dt;
  return wholeSeconds(stats.hillS) !== before;
}
