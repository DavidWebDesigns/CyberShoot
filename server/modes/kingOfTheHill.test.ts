import { describe, expect, it } from 'vitest';
import { HILL_ROTATE_S, HILL_SPAWN_CLEAR_M, HILL_WARNING_S, KOTH_RESPAWN_S, KOTH_SCORE_LIMIT, KOTH_TIME_LIMIT_S, TICK_RATE, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { hillCenter } from '@cybershoot/shared/hill';
import type { HillZone, MapDef } from '@cybershoot/shared/maps/mapDef';
import { MODES, type TeamId } from '@cybershoot/shared/modes';
import { Random } from '@cybershoot/shared/random';
import { createStats } from '../stats';
import type { GameMode, ModeActor } from './gameMode';
import { createMode } from './index';
import { KingOfTheHill } from './kingOfTheHill';

// Reglas de Rey de la Colina (docs/modos.md), sin sala: puntos por segundo en la zona, disputada,
// rotación con la siguiente anunciada, dónde no se aparece, fin de partida y MVP.

const V = VOXEL_SIZE_M;
const DT = 1 / TICK_RATE;
const zone = (id: string, x: number): HillZone => ({ id, label: id.toUpperCase(), box: { min: { x, y: 4, z: 0 }, max: { x: x + 10, y: 12, z: 10 } } });
const ZONES = [zone('a', 0), zone('b', 100), zone('c', 200), zone('d', 300)];

interface Actor extends ModeActor {
  alive: boolean;
  body: { x: number; y: number; z: number };
}

function actor(id: number, team: TeamId | null = null): Actor {
  return { id, team, stats: createStats(), alive: true, body: { x: -50, y: 4 * V, z: -50 } };
}

/** Pone al jugador en el centro de la zona `index`. */
function enter(p: Actor, index: number): void {
  const c = hillCenter(ZONES[index]!);
  p.body = { x: c.x, y: c.y, z: c.z };
}

function leave(p: Actor): void {
  p.body = { x: -50, y: 4 * V, z: -50 };
}

/** Corre `seconds` de partida a TICK_RATE; devuelve cuántos ticks avisaron cambios del `match` y del marcador. */
function run(mode: KingOfTheHill, players: Actor[], seconds: number): { match: number; score: number } {
  let match = 0;
  let score = 0;
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    const changes = mode.tick(DT, players);
    if (changes.match) match++;
    if (changes.score) score++;
  }
  return { match, score };
}

function koth(teams: boolean, seed = 1): KingOfTheHill {
  const rng = new Random(seed);
  return new KingOfTheHill(MODES[teams ? 'teamKingOfTheHill' : 'kingOfTheHill'], ZONES, () => rng.next());
}

describe('Rey de la Colina (todos contra todos)', () => {
  it('reaparece a los 5 s, hasta 10 jugadores, por puntos de la colina', () => {
    expect(MODES.kingOfTheHill).toMatchObject({ teams: false, objective: 'hill', scoreLimit: KOTH_SCORE_LIMIT, timeLimitS: KOTH_TIME_LIMIT_S, respawnS: KOTH_RESPAWN_S, playArea: 'warehouse' });
    expect(MODES.teamKingOfTheHill).toMatchObject({ teams: true, maxPlayers: 10, objective: 'hill' });
  });

  it('solo en la zona suma 1 punto por segundo (su tiempo en la colina); afuera o muerto, nada', () => {
    const mode = koth(false);
    const ana = actor(1);
    const beto = actor(2);
    enter(ana, 0);
    const changes = run(mode, [ana, beto], 10);
    expect(ana.stats.hillS).toBeCloseTo(10, 6);
    expect(beto.stats.hillS).toBe(0);
    // El marcador se avisa una vez por segundo entero, no cada tick.
    expect(changes.score).toBe(10);
    expect(mode.hill()).toMatchObject({ zone: 0, holderId: 1, holderTeam: null, contested: false });
    ana.alive = false;
    run(mode, [ana, beto], 5);
    expect(ana.stats.hillS).toBeCloseTo(10, 6);
    expect(mode.hill().holderId).toBe(0);
  });

  it('con dos dentro está disputada: nadie suma; al salir uno, suma el otro', () => {
    const mode = koth(false);
    const ana = actor(1);
    const beto = actor(2);
    enter(ana, 0);
    enter(beto, 0);
    run(mode, [ana, beto], 5);
    expect(mode.hill().contested).toBe(true);
    expect(ana.stats.hillS + beto.stats.hillS).toBe(0);
    leave(beto);
    run(mode, [ana, beto], 3);
    expect(mode.hill()).toMatchObject({ contested: false, holderId: 1 });
    expect(ana.stats.hillS).toBeCloseTo(3, 6);
  });

  it(`gana el primero en llegar a ${KOTH_SCORE_LIMIT} puntos; el MVP es el de más tiempo en la colina`, () => {
    const mode = koth(false);
    const ana = actor(1);
    const beto = actor(2);
    beto.stats.kills = 20;
    ana.stats.hillS = KOTH_SCORE_LIMIT - 1;
    expect(mode.checkWinCondition([ana, beto])).toBeNull();
    enter(ana, 0);
    run(mode, [ana, beto], 1);
    expect(mode.checkWinCondition([ana, beto])).toEqual({ reason: 'score', winner: 1, winnerTeam: null, mvp: 1 });
  });

  it('al terminar el tiempo gana el de más puntos; empatados arriba, empate', () => {
    const mode = koth(false);
    const ana = actor(1);
    const beto = actor(2);
    ana.stats.hillS = 40.5;
    beto.stats.hillS = 40.2;
    mode.tick(KOTH_TIME_LIMIT_S, []);
    expect(mode.checkWinCondition([ana, beto])).toMatchObject({ reason: 'time', winner: 0 });
    ana.stats.hillS = 41;
    expect(mode.checkWinCondition([ana, beto])).toMatchObject({ reason: 'time', winner: 1, mvp: 1 });
  });

  it('las bajas no dan puntos y un suicidio no resta', () => {
    const mode: GameMode = koth(false);
    const ana = actor(1);
    ana.stats.kills = 3;
    mode.onPlayerDeath(ana, null);
    mode.onPlayerDeath(ana, actor(2));
    expect(ana.stats.kills).toBe(3);
  });
});

describe('Rey de la Colina por equipos', () => {
  it('suma el equipo dentro sin enemigos (1 por segundo, aunque sean varios); cada uno anota su tiempo', () => {
    const mode = koth(true);
    const a = actor(1, 0);
    const b = actor(2, 0);
    const c = actor(3, 1);
    enter(a, 0);
    enter(b, 0);
    const changes = run(mode, [a, b, c], 12);
    expect(mode.teamScores()).toEqual([12, 0]);
    expect(a.stats.hillS).toBeCloseTo(12, 6);
    expect(b.stats.hillS).toBeCloseTo(12, 6);
    expect(mode.hill()).toMatchObject({ holderTeam: 0, holderId: 0, contested: false });
    // El `match` (con los puntos del equipo) se avisa al tomar la zona y en cada punto.
    expect(changes.match).toBe(13);
    // Llega un enemigo: disputada, nadie suma.
    enter(c, 0);
    run(mode, [a, b, c], 5);
    expect(mode.teamScores()).toEqual([12, 0]);
    expect(mode.hill()).toMatchObject({ holderTeam: null, contested: true });
  });

  it(`gana el primer equipo en llegar a ${KOTH_SCORE_LIMIT}; a tiempo, el que va ganando o empate`, () => {
    const mode = koth(true);
    const a = actor(1, 0);
    const c = actor(3, 1);
    // El naranja sigue a la zona cada vez que se mueve, tick a tick, hasta ganar.
    let result = null;
    let ticks = 0;
    while (!result && ticks < (KOTH_SCORE_LIMIT + 10) * TICK_RATE) {
      enter(c, mode.hill().zone);
      mode.tick(DT, [a, c]);
      ticks++;
      const [, orange] = mode.teamScores()!;
      result = mode.checkWinCondition([a, c]);
      if (orange < KOTH_SCORE_LIMIT) expect(result).toBeNull();
    }
    expect(mode.teamScores()).toEqual([0, KOTH_SCORE_LIMIT]);
    expect(result).toMatchObject({ reason: 'score', winnerTeam: 1, mvp: 3 });
    expect(ticks).toBeLessThanOrEqual(KOTH_SCORE_LIMIT * TICK_RATE + 2);

    const tied = koth(true);
    tied.tick(KOTH_TIME_LIMIT_S, []);
    expect(tied.checkWinCondition([a, c])).toMatchObject({ reason: 'time', winnerTeam: null });
  });

  it('reparte equipos parejos y no hay fuego amigo (la cegadora sí ciega al compañero)', () => {
    const mode = createMode('teamKingOfTheHill', { hillZones: ZONES } as unknown as MapDef);
    const a = actor(1, 0);
    expect(mode.onPlayerJoin([a])).toBe(1);
    const b = actor(2, 0);
    expect(mode.canDamage(a, b, 'rifle')).toBe(false);
    expect(mode.canDamage(a, a, 'frag')).toBe(true);
    expect(mode.canApplyStatus(a, b, 'blinded')).toBe(true);
    expect(mode.canApplyStatus(a, b, 'poisoned')).toBe(false);
    expect(mode.canDamage(a, actor(3, 1), 'rifle')).toBe(true);
  });
});

describe('la zona rota', () => {
  it(`cada ${HILL_ROTATE_S} s pasa a la siguiente anunciada (nunca la misma); empieza en la primera`, () => {
    const mode = koth(false, 42);
    const visited: number[] = [mode.hill().zone];
    expect(visited[0]).toBe(0);
    for (let i = 0; i < 8; i++) {
      const before = mode.hill();
      expect(before.next).not.toBe(before.zone);
      expect(before.moveInS).toBeCloseTo(HILL_ROTATE_S, 3);
      const { match } = run(mode, [], HILL_ROTATE_S - 1);
      expect(match).toBe(0);
      expect(mode.hill().zone).toBe(before.zone);
      run(mode, [], 1);
      expect(mode.hill().zone).toBe(before.next);
      visited.push(mode.hill().zone);
    }
    expect(new Set(visited).size).toBeGreaterThan(2);
  });

  it('el que estaba en la zona vieja deja de sumar cuando se mueve', () => {
    const mode = koth(false);
    const ana = actor(1);
    enter(ana, 0);
    run(mode, [ana], HILL_ROTATE_S + 5);
    expect(ana.stats.hillS).toBeCloseTo(HILL_ROTATE_S, 1);
    expect(mode.hill().holderId).toBe(0);
  });

  it(`nadie aparece a menos de ${HILL_SPAWN_CLEAR_M} m de la zona, ni de la siguiente durante el aviso`, () => {
    const mode = koth(false);
    const a = hillCenter(ZONES[0]!);
    expect(mode.spawnAllowed(a.x, a.z)).toBe(false);
    expect(mode.spawnAllowed(a.x + 5 * V + HILL_SPAWN_CLEAR_M - 0.5, a.z)).toBe(false);
    expect(mode.spawnAllowed(a.x + 5 * V + HILL_SPAWN_CLEAR_M + 0.5, a.z)).toBe(true);
    const next = hillCenter(ZONES[mode.hill().next]!);
    expect(mode.spawnAllowed(next.x, next.z)).toBe(true);
    run(mode, [], HILL_ROTATE_S - HILL_WARNING_S + 0.1);
    expect(mode.spawnAllowed(next.x, next.z)).toBe(false);
  });

  it('una partida nueva vuelve a la primera zona, con el reloj y los puntos en cero', () => {
    const mode = koth(true);
    const c = actor(3, 1);
    enter(c, 0);
    run(mode, [c], HILL_ROTATE_S + 2);
    mode.reset();
    expect(mode.hill()).toMatchObject({ zone: 0, holderTeam: null, contested: false });
    expect(mode.hill().moveInS).toBeCloseTo(HILL_ROTATE_S, 6);
    expect(mode.teamScores()).toEqual([0, 0]);
    expect(mode.elapsedS).toBe(0);
  });

  it('sin zonas en el mapa no se puede crear', () => {
    expect(() => createMode('kingOfTheHill', { hillZones: [] } as unknown as MapDef)).toThrow();
  });
});
