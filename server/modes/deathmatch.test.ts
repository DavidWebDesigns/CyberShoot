import { describe, expect, it } from 'vitest';
import { DM_SCORE_LIMIT, DM_TIME_LIMIT_S, SUICIDE_PENALTY, TDM_SCORE_LIMIT } from '@cybershoot/shared/constants';
import { MODES, type TeamId } from '@cybershoot/shared/modes';
import { createStats } from '../stats';
import { Deathmatch } from './deathmatch';
import { pickMvp, type ModeActor, type ModePlayer } from './gameMode';
import { createMode } from './index';

// Reglas de Deathmatch y Deathmatch por equipos (docs/modos.md), sin sala: equipos, cómo cuenta
// cada baja, fuego amigo, cuándo termina la partida y quién es el MVP.

function player(id: number, team: TeamId | null = null, stats: Partial<ReturnType<typeof createStats>> = {}): ModeActor {
  return { id, team, stats: { ...createStats(), ...stats }, alive: true, body: { x: 0, y: 0, z: 0 } };
}

describe('Deathmatch', () => {
  it(`gana el primero en llegar a ${DM_SCORE_LIMIT} bajas`, () => {
    const dm = createMode('deathmatch');
    const ana = player(1, null, { kills: DM_SCORE_LIMIT - 1 });
    const beto = player(2, null, { kills: 10 });
    expect(dm.checkWinCondition([ana, beto])).toBeNull();
    ana.stats.kills++;
    expect(dm.checkWinCondition([ana, beto])).toEqual({ reason: 'score', winner: 1, winnerTeam: null, mvp: 1 });
  });

  it(`a los ${DM_TIME_LIMIT_S / 60} minutos gana el que tenga más bajas; si dos empatan arriba, empate (el MVP se decide por daño)`, () => {
    const dm = createMode('deathmatch');
    const ana = player(1, null, { kills: 7, damage: 900 });
    const beto = player(2, null, { kills: 7, damage: 1200 });
    const caro = player(3, null, { kills: 3 });
    dm.tick(DM_TIME_LIMIT_S - 1, []);
    expect(dm.timeLeftS()).toBeCloseTo(1, 6);
    expect(dm.checkWinCondition([ana, beto, caro])).toBeNull();
    dm.tick(1, []);
    expect(dm.timeLeftS()).toBe(0);
    expect(dm.checkWinCondition([ana, beto, caro])).toEqual({ reason: 'time', winner: 0, winnerTeam: null, mvp: 2 });
    ana.stats.kills++;
    expect(dm.checkWinCondition([ana, beto, caro])).toEqual({ reason: 'time', winner: 1, winnerTeam: null, mvp: 1 });
  });

  it(`un suicidio (caída, granada propia) resta ${SUICIDE_PENALTY} baja; en práctica libre no`, () => {
    const dm = createMode('deathmatch');
    const ana = player(1, null, { kills: 2 });
    dm.onPlayerDeath(ana, null);
    expect(ana.stats.kills).toBe(2 - SUICIDE_PENALTY);
    dm.onPlayerDeath(ana, ana);
    expect(ana.stats.kills).toBe(2 - 2 * SUICIDE_PENALTY);
    // La baja de otro no le resta nada a la víctima (la suma de quien mató la anota la sala).
    dm.onPlayerDeath(ana, player(2));
    expect(ana.stats.kills).toBe(2 - 2 * SUICIDE_PENALTY);

    const practice = createMode('practice');
    const beto = player(2, null, { kills: 2 });
    practice.onPlayerDeath(beto, null);
    expect(beto.stats.kills).toBe(2);
    practice.tick(1e6, []);
    expect(practice.checkWinCondition([player(1, null, { kills: 999 })])).toBeNull();
  });

  it('todos son enemigos: el daño de otro y el propio cuentan', () => {
    const dm = createMode('deathmatch');
    const [ana, beto] = [player(1), player(2)];
    expect(dm.onPlayerJoin([ana])).toBeNull();
    expect(dm.areEnemies(ana, beto)).toBe(true);
    expect(dm.areEnemies(ana, ana)).toBe(false);
    expect(dm.canDamage(beto, ana, 'pistol')).toBe(true);
    expect(dm.canDamage(ana, ana, 'frag')).toBe(true);
    expect(dm.canDamage(null, ana, 'fall')).toBe(true);
    expect(dm.teamScores()).toBeNull();
  });

  it('el reloj y los puntos vuelven a cero en una partida nueva', () => {
    const dm = new Deathmatch(MODES.deathmatch);
    dm.tick(30);
    expect(dm.elapsedS).toBe(30);
    dm.reset();
    expect(dm.elapsedS).toBe(0);
    expect(dm.timeLeftS()).toBe(DM_TIME_LIMIT_S);
  });
});

describe('Deathmatch por equipos', () => {
  it('reparte a los que entran en equipos parejos (a igualdad, al que va perdiendo)', () => {
    const tdm = createMode('teamDeathmatch');
    const players: ModePlayer[] = [];
    for (let id = 1; id <= 6; id++) players.push(player(id, tdm.onPlayerJoin(players)));
    expect(players.map((p) => p.team)).toEqual([0, 1, 0, 1, 0, 1]);
    // Se fue uno del azul: el próximo va al azul.
    players.splice(0, 1);
    expect(tdm.onPlayerJoin(players)).toBe(0);
    // Parejos, pero el naranja va perdiendo: va al naranja.
    players.push(player(7, 0));
    tdm.onPlayerDeath(players[0]!, players[1]!); // el azul (#3) mata a uno del naranja (#2)
    expect(tdm.onPlayerJoin(players)).toBe(1);
  });

  it(`cada baja suma al equipo de quien mató; un suicidio le resta al propio; gana el primero en ${TDM_SCORE_LIMIT}`, () => {
    const tdm = createMode('teamDeathmatch');
    const blue = player(1, 0);
    const orange = player(2, 1);
    for (let i = 0; i < TDM_SCORE_LIMIT - 1; i++) tdm.onPlayerDeath(orange, blue);
    tdm.onPlayerDeath(blue, null);
    expect(tdm.teamScores()).toEqual([TDM_SCORE_LIMIT - 1 - SUICIDE_PENALTY, 0]);
    expect(blue.stats.kills).toBe(-SUICIDE_PENALTY);
    expect(tdm.checkWinCondition([blue, orange])).toBeNull();
    tdm.onPlayerDeath(orange, blue);
    tdm.onPlayerDeath(orange, blue);
    expect(tdm.checkWinCondition([blue, orange])).toMatchObject({ reason: 'score', winner: 0, winnerTeam: 0 });
  });

  it('al terminar el tiempo gana el equipo con más bajas; con las mismas, empate', () => {
    const tdm = createMode('teamDeathmatch');
    const blue = player(1, 0);
    const orange = player(2, 1);
    tdm.onPlayerDeath(blue, orange);
    tdm.tick(DM_TIME_LIMIT_S, []);
    expect(tdm.checkWinCondition([blue, orange])).toMatchObject({ reason: 'time', winnerTeam: 1 });
    tdm.onPlayerDeath(orange, blue);
    expect(tdm.checkWinCondition([blue, orange])).toMatchObject({ reason: 'time', winnerTeam: null });
  });

  it('sin fuego amigo: un compañero no hace daño ni pone estados, salvo la cegadora; lo propio sí afecta', () => {
    const tdm = createMode('teamDeathmatch');
    const ana = player(1, 0);
    const beto = player(2, 0);
    const caro = player(3, 1);
    expect(tdm.areEnemies(ana, beto)).toBe(false);
    expect(tdm.areEnemies(ana, caro)).toBe(true);
    expect(tdm.canDamage(ana, beto, 'rifle')).toBe(false);
    expect(tdm.canDamage(ana, beto, 'frag')).toBe(false);
    expect(tdm.canDamage(ana, caro, 'rifle')).toBe(true);
    expect(tdm.canDamage(ana, ana, 'frag')).toBe(true);
    expect(tdm.canDamage(null, ana, 'fall')).toBe(true);
    expect(tdm.canApplyStatus(ana, beto, 'blinded')).toBe(true);
    expect(tdm.canApplyStatus(ana, beto, 'poisoned')).toBe(false);
    expect(tdm.canApplyStatus(ana, beto, 'revealed')).toBe(false);
    expect(tdm.canApplyStatus(ana, caro, 'poisoned')).toBe(true);
    expect(tdm.canApplyStatus(ana, ana, 'burning')).toBe(true);
  });
});

describe('MVP', () => {
  it('más bajas; a igualdad, más daño; después menos muertes; después quien entró primero', () => {
    expect(pickMvp([])).toBe(0);
    expect(pickMvp([player(1, null, { kills: 3 }), player(2, null, { kills: 5 })])).toBe(2);
    expect(pickMvp([player(1, null, { kills: 5, damage: 700 }), player(2, null, { kills: 5, damage: 800 })])).toBe(2);
    expect(pickMvp([player(1, null, { kills: 5, damage: 800, deaths: 4 }), player(2, null, { kills: 5, damage: 800, deaths: 2 })])).toBe(2);
    expect(pickMvp([player(2, null, { kills: 5 }), player(1, null, { kills: 5 })])).toBe(1);
  });
});
