import { describe, expect, it } from 'vitest';
import {
  DUEL_MAX_ROUNDS,
  DUEL_ROUND_S,
  DUEL_ROUNDS_TO_WIN,
  ELIM_MAX_ROUNDS,
  ELIM_ROUND_S,
  ELIM_ROUNDS_TO_WIN,
  ROUND_END_S,
  ROUND_FREEZE_S,
  TICK_RATE,
} from '@cybershoot/shared/constants';
import { MODES, sideSwapRound, type TeamId } from '@cybershoot/shared/modes';
import { createStats } from '../stats';
import type { ModeActor } from './gameMode';
import { createMode } from './index';
import { matchOutcome, roundOutcome, Rounds } from './rounds';

// Reglas de los modos por rondas (fase 10): quién gana una ronda, cuándo termina la partida, la
// congelación, la pausa entre rondas, el cambio de lado y la espera cuando falta un lado.

const DT = 1 / TICK_RATE;

interface Actor extends ModeActor {
  alive: boolean;
}

function actor(id: number, team: TeamId): Actor {
  return { id, team, stats: createStats(), alive: true, body: { x: 0, y: 0, z: 0 } };
}

/** Avanza `seconds` de a un tick; devuelve cuántas rondas empezaron (`newRound`). */
function run(mode: Rounds, players: readonly Actor[], seconds: number): number {
  let started = 0;
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) if (mode.tick(DT, players).newRound) started++;
  return started;
}

/** Empieza la ronda (con todos vivos) y la deja en juego. */
function toLive(mode: Rounds, players: Actor[]): void {
  for (const p of players) p.alive = true;
  run(mode, players, DT);
  if (mode.round().phase === 'over') run(mode, players, ROUND_END_S);
  expect(mode.round().phase).toBe('freeze');
  run(mode, players, ROUND_FREEZE_S);
  expect(mode.round().phase).toBe('live');
}

/** El equipo `loser` queda sin nadie vivo: la ronda la gana el otro. */
function wipe(mode: Rounds, players: Actor[], loser: TeamId): void {
  for (const p of players) if (p.team === loser) p.alive = false;
  run(mode, players, DT);
  expect(mode.round()).toMatchObject({ phase: 'over', winner: loser === 0 ? 1 : 0 });
}

describe('quién gana una ronda', () => {
  it('el que elimina a todo el otro equipo; con los dos sin nadie, empate', () => {
    expect(roundOutcome([3, 0], false)).toBe(0);
    expect(roundOutcome([0, 1], false)).toBe(1);
    expect(roundOutcome([0, 0], false)).toBeNull();
    expect(roundOutcome([2, 2], false)).toBeUndefined();
  });

  it('al acabarse el tiempo, el que tiene más vivos; con los mismos, empate', () => {
    expect(roundOutcome([2, 1], true)).toBe(0);
    expect(roundOutcome([1, 4], true)).toBe(1);
    expect(roundOutcome([2, 2], true)).toBeNull();
  });
});

describe('cuándo termina la partida', () => {
  it('gana el primero en llegar a las rondas del modo', () => {
    expect(matchOutcome([ELIM_ROUNDS_TO_WIN - 1, 6], 13, ELIM_ROUNDS_TO_WIN, ELIM_MAX_ROUNDS)).toBeUndefined();
    expect(matchOutcome([ELIM_ROUNDS_TO_WIN, 6], 14, ELIM_ROUNDS_TO_WIN, ELIM_MAX_ROUNDS)).toEqual({ winnerTeam: 0, reason: 'score' });
    expect(matchOutcome([2, DUEL_ROUNDS_TO_WIN], 7, DUEL_ROUNDS_TO_WIN, DUEL_MAX_ROUNDS)).toEqual({ winnerTeam: 1, reason: 'score' });
  });

  it('jugadas las rondas máximas (con empates por el medio), gana el que ganó más o es empate', () => {
    expect(matchOutcome([4, 3], DUEL_MAX_ROUNDS - 1, DUEL_ROUNDS_TO_WIN, DUEL_MAX_ROUNDS)).toBeUndefined();
    expect(matchOutcome([4, 3], DUEL_MAX_ROUNDS, DUEL_ROUNDS_TO_WIN, DUEL_MAX_ROUNDS)).toEqual({ winnerTeam: 0, reason: 'time' });
    expect(matchOutcome([7, 7], ELIM_MAX_ROUNDS, ELIM_ROUNDS_TO_WIN, ELIM_MAX_ROUNDS)).toEqual({ winnerTeam: null, reason: 'time' });
  });

  it('el cambio de lado es a la mitad de las rondas máximas', () => {
    expect(sideSwapRound(MODES.elimination)).toBe(7);
    expect(sideSwapRound(MODES.duel)).toBe(4);
    expect(sideSwapRound(MODES.deathmatch)).toBe(0);
  });
});

describe('Eliminación 5v5', () => {
  const make = (): { mode: Rounds; players: Actor[] } => {
    const mode = createMode('elimination') as Rounds;
    const players: Actor[] = [];
    for (let i = 0; i < 10; i++) {
      const team = mode.onPlayerJoin(players);
      players.push(actor(i + 1, team!));
    }
    return { mode, players };
  };

  it('reparte cinco por equipo, sin fuego amigo (la cegadora sí ciega a los compañeros)', () => {
    const { mode, players } = make();
    expect(players.filter((p) => p.team === 0)).toHaveLength(5);
    expect(players.filter((p) => p.team === 1)).toHaveLength(5);
    const [a, b] = [players[0]!, players[1]!];
    const mate = players.find((p) => p !== a && p.team === a.team)!;
    expect(mode.canDamage(a, b)).toBe(true);
    expect(mode.canDamage(a, mate)).toBe(false);
    expect(mode.canDamage(a, a)).toBe(true);
    expect(mode.canApplyStatus(a, mate, 'blinded')).toBe(true);
    expect(mode.canApplyStatus(a, mate, 'poisoned')).toBe(false);
  });

  it(`cada ronda empieza con ${ROUND_FREEZE_S} s de congelación y dura ${ELIM_ROUND_S} s; no se reaparece mientras se pelea`, () => {
    const { mode, players } = make();
    expect(mode.round().phase).toBe('waiting');
    expect(mode.canRespawn()).toBe(true);
    expect(mode.locked()).toBe(false);
    // Con los dos lados, empieza la ronda 1 (la sala lleva a todos a su base).
    expect(run(mode, players, DT)).toBe(1);
    expect(mode.round()).toMatchObject({ number: 1, phase: 'freeze', alive: [5, 5], players: [5, 5] });
    expect(mode.locked()).toBe(true);
    expect(mode.canRespawn()).toBe(true);
    run(mode, players, ROUND_FREEZE_S - 0.5);
    expect(mode.round().phase).toBe('freeze');
    run(mode, players, 0.5);
    expect(mode.round()).toMatchObject({ phase: 'live' });
    expect(mode.round().leftS).toBeCloseTo(ELIM_ROUND_S, 0);
    expect(mode.locked()).toBe(false);
    expect(mode.canRespawn()).toBe(false);
    expect(mode.timeLeftS()).toBe(0);
  });

  it('gana la ronda el que elimina al otro; la siguiente empieza tras la pausa, con todos de nuevo', () => {
    const { mode, players } = make();
    toLive(mode, players);
    // Quedan 2 naranjas y ningún azul.
    players.filter((p) => p.team === 1).slice(0, 3).forEach((p) => (p.alive = false));
    run(mode, players, DT);
    expect(mode.round()).toMatchObject({ phase: 'live', alive: [5, 2] });
    wipe(mode, players, 0);
    expect(mode.teamScores()).toEqual([0, 1]);
    expect(mode.locked()).toBe(true);
    expect(mode.checkWinCondition(players)).toBeNull();
    // La pausa: todo quieto ROUND_END_S y empieza la ronda 2.
    expect(run(mode, players, ROUND_END_S - 0.2)).toBe(0);
    expect(mode.round().phase).toBe('over');
    expect(run(mode, players, 0.2)).toBe(1);
    expect(mode.round()).toMatchObject({ number: 2, phase: 'freeze', winner: null });
  });

  it('al acabarse el tiempo gana el que tiene más vivos; con los mismos es empate y nadie suma', () => {
    const { mode, players } = make();
    toLive(mode, players);
    players[0]!.alive = false; // un azul menos
    run(mode, players, ELIM_ROUND_S - 1);
    expect(mode.round().phase).toBe('live');
    run(mode, players, 1);
    expect(mode.round()).toMatchObject({ phase: 'over', winner: 1 });
    expect(mode.teamScores()).toEqual([0, 1]);

    toLive(mode, players);
    run(mode, players, ELIM_ROUND_S);
    expect(mode.round()).toMatchObject({ number: 2, phase: 'over', winner: null });
    expect(mode.teamScores()).toEqual([0, 1]);
    expect(mode.roundsPlayed).toBe(2);
  });

  it(`cambian de lado después de la ronda ${sideSwapRound(MODES.elimination)} y gana el primero en ${ELIM_ROUNDS_TO_WIN} rondas`, () => {
    const { mode, players } = make();
    const swap = sideSwapRound(MODES.elimination);
    expect(mode.spawnBase(0)).toBe(0);
    expect(mode.spawnBase(1)).toBe(1);
    for (let r = 1; r <= swap; r++) {
      toLive(mode, players);
      expect(mode.round().swapped).toBe(false);
      wipe(mode, players, r % 2 === 0 ? 0 : 1); // azul gana las impares
    }
    // Terminada la ronda de la mitad, cada equipo aparece en la base del otro desde la siguiente.
    expect(mode.round().swapped).toBe(true);
    expect(mode.spawnBase(0)).toBe(1);
    expect(mode.spawnBase(1)).toBe(0);
    expect(mode.spawnBase(null)).toBeNull();
    expect(mode.teamScores()).toEqual([4, 3]);
    for (let r = 0; r < ELIM_ROUNDS_TO_WIN - 4 - 1; r++) {
      toLive(mode, players);
      wipe(mode, players, 1);
      expect(mode.checkWinCondition(players)).toBeNull();
    }
    expect(mode.teamScores()).toEqual([ELIM_ROUNDS_TO_WIN - 1, 3]);
    toLive(mode, players);
    wipe(mode, players, 1);
    expect(mode.checkWinCondition(players)).toMatchObject({ reason: 'score', winner: 0, winnerTeam: 0 });
    // Partida nueva: todo de cero, sin cambio de lado.
    mode.reset();
    expect(mode.round()).toMatchObject({ number: 0, phase: 'waiting', swapped: false });
    expect(mode.teamScores()).toEqual([0, 0]);
    expect(mode.spawnBase(0)).toBe(0);
  });

  it(`jugadas ${ELIM_MAX_ROUNDS} rondas termina aunque nadie llegue a ${ELIM_ROUNDS_TO_WIN}`, () => {
    const { mode, players } = make();
    for (let r = 1; r <= ELIM_MAX_ROUNDS; r++) {
      toLive(mode, players);
      if (r <= 7) wipe(mode, players, 1);
      else if (r <= 14) wipe(mode, players, 0);
      else run(mode, players, ELIM_ROUND_S); // la última, empatada
      if (r < ELIM_MAX_ROUNDS) expect(mode.checkWinCondition(players)).toBeNull();
    }
    expect(mode.teamScores()).toEqual([7, 7]);
    expect(mode.checkWinCondition(players)).toMatchObject({ reason: 'time', winnerTeam: null });
  });

  it('si a un lado no le queda nadie, espera (se juega libre) y sigue con la ronda siguiente al volver', () => {
    const { mode, players } = make();
    toLive(mode, players);
    wipe(mode, players, 1);
    // Se van todos los naranjas: terminada la pausa, se espera.
    const blues = players.filter((p) => p.team === 0);
    run(mode, blues, ROUND_END_S);
    expect(mode.round()).toMatchObject({ number: 1, phase: 'waiting', players: [5, 0] });
    expect(mode.canRespawn()).toBe(true);
    expect(mode.locked()).toBe(false);
    expect(run(mode, blues, 10)).toBe(0);
    // Vuelve alguien: la ronda 2, con el marcador como estaba.
    expect(run(mode, players, DT)).toBe(1);
    expect(mode.round()).toMatchObject({ number: 2, phase: 'freeze' });
    expect(mode.teamScores()).toEqual([1, 0]);
  });

  it('si se van todos los de un equipo en medio de la ronda, la gana el otro', () => {
    const { mode, players } = make();
    toLive(mode, players);
    run(mode, players.filter((p) => p.team === 1), DT);
    expect(mode.round()).toMatchObject({ phase: 'over', winner: 1 });
  });
});

describe('Duelo 1v1', () => {
  it(`uno por lado, rondas de ${DUEL_ROUND_S} s, gana el primero en ${DUEL_ROUNDS_TO_WIN} y cambian de lado después de la ${sideSwapRound(MODES.duel)}`, () => {
    const mode = createMode('duel') as Rounds;
    expect(mode.info).toMatchObject({ teams: true, teamColors: false, maxPlayers: 2, scoreLimit: DUEL_ROUNDS_TO_WIN, maxRounds: DUEL_MAX_ROUNDS });
    const a = actor(1, mode.onPlayerJoin([])!);
    // Solo: se espera al rival.
    expect(run(mode, [a], 5)).toBe(0);
    expect(mode.round().phase).toBe('waiting');
    const b = actor(2, mode.onPlayerJoin([a])!);
    expect([a.team, b.team]).toEqual([0, 1]);
    const players = [a, b];
    toLive(mode, players);
    expect(mode.round().leftS).toBeCloseTo(DUEL_ROUND_S, 0);
    // a gana 4, b gana 4 (lado cambiado después de la 4), y a gana la novena.
    let wins = 0;
    for (let r = 1; r <= DUEL_MAX_ROUNDS; r++) {
      if (r > 1) toLive(mode, players);
      const loser: TeamId = r <= 4 || r === 9 ? 1 : 0;
      wipe(mode, players, loser);
      if (loser === 1) wins++;
      if (r === 4) expect(mode.spawnBase(a.team)).toBe(1);
      if (r < DUEL_MAX_ROUNDS) expect(mode.checkWinCondition(players)).toBeNull();
    }
    expect(wins).toBe(DUEL_ROUNDS_TO_WIN);
    expect(mode.teamScores()).toEqual([5, 4]);
    expect(mode.checkWinCondition(players)).toMatchObject({ reason: 'score', winnerTeam: 0 });
  });
});
