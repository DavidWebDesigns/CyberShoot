import { ASSIST_MIN_DAMAGE } from '@cybershoot/shared/constants';

// Estadísticas del marcador (docs/modos.md → Marcador). Viven en el servidor y viajan a todos
// en el mensaje `score`. K/D se calcula al mostrarlo.

export interface PlayerStats {
  kills: number;
  deaths: number;
  assists: number;
  /** Daño hecho a otros jugadores (lo que de verdad les quitó, sin pasar de su vida). */
  damage: number;
  /** Bajas con disparo a la cabeza. */
  headshots: number;
  /**
   * Rey de la Colina: segundos dentro de la zona mientras sumaba (solo, o con su equipo y sin
   * enemigos). Sin equipos, sus puntos. Viaja en el marcador en segundos enteros.
   */
  hillS: number;
  /** Último en pie: en qué puesto quedó (1 = ganó); 0 = sigue vivo o no aplica. */
  place: number;
}

export function createStats(): PlayerStats {
  return { kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, hillS: 0, place: 0 };
}

/** Lo que cada uno le hizo a un jugador en su vida actual (para las asistencias). */
export type DamageLedger = Map<number, number>;

export interface KillRecord {
  victim: PlayerStats;
  /** null = nadie (caída): cuenta como suicidio. */
  killer: PlayerStats | null;
  killerId: number | null;
  headshot: boolean;
  /** Daño recibido en esta vida, por atacante. */
  ledger: DamageLedger;
  /** Estadísticas de los otros jugadores, por id (para las asistencias). */
  statsOf: (id: number) => PlayerStats | undefined;
}

/**
 * Anota una baja: muerte para la víctima, baja (y headshot) para quien mató, y asistencia
 * para quien le hizo ASSIST_MIN_DAMAGE o más en esta vida sin ser el que mató. Los suicidios
 * (caídas) solo suman la muerte, sin asistencias; la resta de una baja la decidirá cada modo
 * (fase 8).
 * Devuelve los ids que sumaron asistencia.
 */
export function recordKill(record: KillRecord): number[] {
  record.victim.deaths++;
  if (record.killer && record.killer !== record.victim) {
    record.killer.kills++;
    if (record.headshot) record.killer.headshots++;
  }
  const assisted: number[] = [];
  // Asistencia es ayudar a que otro mate: en un suicidio (caída) no hay.
  if (record.killerId === null) return assisted;
  for (const [id, damage] of record.ledger) {
    if (id === record.killerId || damage < ASSIST_MIN_DAMAGE) continue;
    const stats = record.statsOf(id);
    if (!stats || stats === record.victim) continue;
    stats.assists++;
    assisted.push(id);
  }
  return assisted;
}
