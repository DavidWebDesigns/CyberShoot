import type { DamageCause } from '@cybershoot/shared/combat';
import type { ModeInfo, TeamId } from '@cybershoot/shared/modes';
import type { MatchResult } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import type { PlayerStats } from '../stats';

// Interfaz común de los modos (docs/modos.md). La sala (server/room.ts) no sabe de reglas: le
// pregunta al modo activo a qué equipo va cada uno, quién le puede hacer daño a quién, quién
// reaparece, cómo cuenta cada muerte y cuándo termina la partida. Un archivo por modo.

/** Lo que un modo ve de un jugador. Las estadísticas son las del marcador (el modo las puede tocar). */
export interface ModePlayer {
  readonly id: number;
  readonly team: TeamId | null;
  readonly stats: PlayerStats;
}

export interface GameMode {
  readonly info: ModeInfo;
  /** Segundos de partida jugados (los cuenta `tick`). */
  readonly elapsedS: number;
  /** Entra un jugador: su equipo (null sin equipos). `others` = los que ya están en la sala. */
  onPlayerJoin(others: readonly ModePlayer[]): TeamId | null;
  /** Murió `victim`; `killer` = quien lo mató, o null si fue un suicidio (caída, granada propia). */
  onPlayerDeath(victim: ModePlayer, killer: ModePlayer | null): void;
  canRespawn(player: ModePlayer): boolean;
  /** ¿`a` y `b` son enemigos? (sin equipos, todos lo son entre sí). */
  areEnemies(a: ModePlayer, b: ModePlayer): boolean;
  /** ¿`attacker` le hace daño a `victim` con `cause`? (fuego amigo). A sí mismo, siempre. */
  canDamage(attacker: ModePlayer | null, victim: ModePlayer, cause: DamageCause): boolean;
  /** ¿La granada de `source` le pone `status` a `victim`? (la cegadora ciega también a los compañeros). */
  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean;
  /** Avanza los relojes del modo. */
  tick(dt: number): void;
  /** Segundos que le quedan a la partida (0 = sin límite de tiempo). */
  timeLeftS(): number;
  /** Bajas de cada equipo [azul, naranja], o null sin equipos. */
  teamScores(): [number, number] | null;
  /** ¿Terminó la partida? `players` = los que están en la sala. */
  checkWinCondition(players: readonly ModePlayer[]): MatchResult | null;
  /** Empieza una partida nueva: relojes y puntos de equipo a cero. */
  reset(): void;
}

/**
 * MVP de una partida: más bajas; a igualdad, más daño; después menos muertes; después quien
 * entró primero (id más bajo). 0 si no hay nadie.
 */
export function pickMvp(players: readonly ModePlayer[]): number {
  let best: ModePlayer | null = null;
  for (const p of players) {
    if (!best) {
      best = p;
      continue;
    }
    const a = p.stats;
    const b = best.stats;
    if (a.kills !== b.kills ? a.kills > b.kills : a.damage !== b.damage ? a.damage > b.damage : a.deaths !== b.deaths ? a.deaths < b.deaths : p.id < best.id) best = p;
  }
  return best?.id ?? 0;
}
