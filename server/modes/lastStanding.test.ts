import { describe, expect, it } from 'vitest';
import { ROYALE_JOIN_WINDOW_S, ROYALE_MIN_PLAYERS, ZONE_DPS_BY_PHASE, ZONE_FINAL_DPS_PER_S, ZONE_START_RADIUS_M } from '@cybershoot/shared/constants';
import { Random } from '@cybershoot/shared/random';
import { ZONE_SCHEDULE, zoneDps, zoneStages, type ZoneSchedule } from '@cybershoot/shared/zone';
import { createStats } from '../stats';
import type { ModeActor } from './gameMode';
import { createMode } from './index';
import type { LastStanding } from './lastStanding';

// Reglas de Último en pie (docs/modos.md), sin sala: esperar jugadores, quién entra vivo, sin
// reaparecer, el puesto de cada uno, que el último vivo gane (o empate) y la zona que lleva el modo.

const DT = 1 / 30;
const FAST: ZoneSchedule = { initialWaitS: 6, intervalS: 4, shrinkS: 2 };

/** Un jugador para el modo (vivo o no se cambia a mano). */
type Actor = ModeActor & { alive: boolean };

function actor(id: number): Actor {
  return { id, team: null, stats: createStats(), alive: true, body: { x: 0, y: 0, z: 0 } };
}

function make(schedule: ZoneSchedule = ZONE_SCHEDULE, seed = 3): LastStanding {
  const rng = new Random(seed);
  return createMode('lastStanding', undefined, () => rng.next(), { zoneSchedule: schedule }) as LastStanding;
}

/** Avanza `seconds` de a un tick con estos jugadores; devuelve si algún tick pidió empezar la ronda. */
function run(mode: LastStanding, players: readonly ModeActor[], seconds: number): boolean {
  let newRound = false;
  for (let t = 0; t < seconds - 1e-9; t += DT) if (mode.tick(DT, players).newRound) newRound = true;
  return newRound;
}

describe('Último en pie', () => {
  it(`espera a ${ROYALE_MIN_PLAYERS} jugadores: se juega libre, se reaparece y no hay zona`, () => {
    const mode = make();
    const ana = actor(1);
    expect(run(mode, [ana], 30)).toBe(false);
    expect(mode.royale()).toMatchObject({ phase: 'waiting', alive: 1, players: 1, zone: null });
    expect(mode.canRespawn(ana)).toBe(true);
    expect(mode.royaleZone()).toBeNull();
    expect(mode.checkWinCondition([ana])).toBeNull();
  });

  it('con dos empieza la partida (la sala reparte a todos) y corre la zona', () => {
    const mode = make();
    const players = [actor(1), actor(2)];
    expect(mode.tick(DT, players)).toEqual({ match: true, score: true, newRound: true });
    run(mode, players, 1);
    const royale = mode.royale();
    expect(royale).toMatchObject({ phase: 'live', alive: 2, players: 2 });
    expect(royale.zone).toMatchObject({ phase: 'wait', stage: 0, dps: zoneDps(0) });
    expect(royale.zone!.circle.r).toBe(ZONE_START_RADIUS_M);
    expect(royale.zone!.next!.r).toBe(ZONE_START_RADIUS_M - 100);
    expect(royale.joinS).toBeCloseTo(ROYALE_JOIN_WINDOW_S - 1, 0);
  });

  it(`sin reaparecer; quien entra a la sala en los primeros ${ROYALE_JOIN_WINDOW_S} s aparece vivo, después mira`, () => {
    const mode = make();
    const players = [actor(1), actor(2), actor(3)];
    run(mode, players, 5);
    players[0]!.alive = false;
    run(mode, players, 1);
    expect(mode.canRespawn(players[0]!)).toBe(false);
    const late = actor(4);
    late.alive = false;
    expect(mode.canRespawn(late)).toBe(true);
    late.alive = true;
    run(mode, [...players, late], 1);
    late.alive = false;
    expect(mode.canRespawn(late)).toBe(false);
    const tooLate = actor(5);
    tooLate.alive = false;
    run(mode, players, ROYALE_JOIN_WINDOW_S);
    expect(mode.canRespawn(tooLate)).toBe(false);
  });

  it('cada uno queda en el puesto en que cayó (los que caen juntos lo comparten) y gana el último vivo', () => {
    const mode = make();
    const p = [actor(1), actor(2), actor(3), actor(4), actor(5)];
    run(mode, p, 2);
    expect(mode.royale().alive).toBe(5);
    p[4]!.alive = false;
    expect(mode.tick(DT, p)).toMatchObject({ match: true, score: true });
    expect(p[4]!.stats.place).toBe(5);
    p[2]!.alive = false;
    p[3]!.alive = false;
    run(mode, p, 1);
    expect([p[2]!.stats.place, p[3]!.stats.place]).toEqual([3, 3]);
    expect(mode.royale().alive).toBe(2);
    expect(mode.checkWinCondition(p)).toBeNull();
    p[1]!.stats.kills = 3;
    p[1]!.alive = false;
    const result = mode.checkWinCondition(p);
    expect(result).toMatchObject({ reason: 'score', winner: 1, winnerTeam: null, mvp: 2 });
    expect(p[1]!.stats.place).toBe(2);
    expect(p[0]!.stats.place).toBe(1);
  });

  it('una muerte que la sala nota primero al preguntar si alguien ganó (zona, granada, estado) también se avisa', () => {
    const mode = make();
    const p = [actor(1), actor(2), actor(3), actor(4)];
    run(mode, p, 2);
    // La sala: tick del modo, después la zona mata a alguien y recién ahí pregunta si alguien ganó.
    p[3]!.alive = false;
    expect(mode.checkWinCondition(p)).toBeNull();
    expect(p[3]!.stats.place).toBe(4);
    expect(mode.tick(DT, p)).toMatchObject({ match: true, score: true });
    expect(mode.royale().alive).toBe(3);
    expect(mode.tick(DT, p)).toMatchObject({ match: false, score: false });
  });

  it('si los últimos caen en el mismo tick, empate (sin ganador)', () => {
    const mode = make();
    const p = [actor(1), actor(2), actor(3)];
    run(mode, p, 2);
    p[0]!.alive = false;
    run(mode, p, 1);
    p[1]!.alive = false;
    p[2]!.alive = false;
    expect(mode.checkWinCondition(p)).toMatchObject({ winner: 0, winnerTeam: null });
    expect([p[0]!.stats.place, p[1]!.stats.place, p[2]!.stats.place]).toEqual([3, 1, 1]);
  });

  it('quien se va de la sala vivo no cuenta como jugador de la partida', () => {
    const mode = make();
    const p = [actor(1), actor(2), actor(3)];
    run(mode, p, 2);
    run(mode, [p[0]!, p[1]!], 1);
    expect(mode.royale()).toMatchObject({ alive: 2, players: 2 });
  });

  it('el suicidio (caída, granada propia, la zona) no resta', () => {
    const mode = make();
    const ana = actor(1);
    (mode.onPlayerDeath as (victim: ModeActor, killer: ModeActor | null) => void)(ana, null);
    (mode.onPlayerDeath as (victim: ModeActor, killer: ModeActor | null) => void)(ana, ana);
    expect(ana.stats.kills).toBe(0);
  });

  it('la zona sigue el calendario: fase, etapa, daño y aviso al cambiar', () => {
    const mode = make(FAST);
    const p = [actor(1), actor(2)];
    run(mode, p, DT);
    run(mode, p, FAST.initialWaitS - 0.5);
    expect(mode.royale().zone).toMatchObject({ phase: 'wait', stage: 0 });
    let changes = 0;
    for (let t = 0; t < 1; t += DT) if (mode.tick(DT, p).match) changes++;
    expect(changes).toBe(1);
    const zone = mode.royale().zone!;
    expect(zone).toMatchObject({ phase: 'shrink', stage: 1 });
    // Cerrándose: el círculo del que sale y al que va; el borde, a medio camino.
    expect(zone.circle.r).toBe(500);
    expect(zone.next!.r).toBe(400);
    expect(mode.royaleZone()!.circle.r).toBeLessThan(500);
    expect(mode.royaleZone()!.circle.r).toBeGreaterThan(400);
    run(mode, p, FAST.shrinkS);
    expect(mode.royale().zone).toMatchObject({ phase: 'hold', stage: 1, circle: { r: 400 }, next: { r: 300 } });
    run(mode, p, FAST.intervalS * zoneStages());
    expect(mode.royale().zone).toMatchObject({ phase: 'final', stage: zoneStages(), next: null });
    // En el mínimo el daño sigue subiendo.
    const dps = mode.royaleZone()!.dps;
    expect(dps).toBeGreaterThan(ZONE_DPS_BY_PHASE[zoneStages()]!);
    run(mode, p, 5);
    expect(mode.royaleZone()!.dps).toBeCloseTo(dps + 5 * ZONE_FINAL_DPS_PER_S, 1);
  });

  it('al reiniciar vuelve a esperar con todo en cero', () => {
    const mode = make(FAST);
    const p = [actor(1), actor(2)];
    run(mode, p, 10);
    mode.reset();
    expect(mode.royale()).toMatchObject({ phase: 'waiting', alive: 0, players: 0, zone: null });
    expect(mode.zoneCircles).toEqual([]);
    expect(mode.liveSeconds).toBe(0);
  });
});
