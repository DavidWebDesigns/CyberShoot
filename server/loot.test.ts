import { describe, expect, it } from 'vitest';
import {
  DROP_MIN_DIST_PLAYER_M,
  DROP_MIN_DIST_SPAWN_M,
  DROP_RESPAWN_MAX_S,
  DROP_RESPAWN_MIN_S,
  DROPPED_WEAPON_TTL_S,
  MAX_SNIPERS_ON_MAP,
  VIEW_DISTANCE_M,
} from '@cybershoot/shared/constants';
import { newGun } from '@cybershoot/shared/loadout';
import { Random } from '@cybershoot/shared/random';
import { isWeaponId, LOOT_TABLE, WEAPONS, type LootKind } from '@cybershoot/shared/weapons';
import { Loot, rollLootKind, type LootContext, type LootItem, type LootPoint } from './loot';

// Drops aleatorios (server/loot.ts): sorteo con semilla, rareza, tope de francotiradores,
// reaparición en otro punto fuera de la vista y lejos de jugadores y spawns, y lo que se suelta.

/** 40 puntos en fila, cada 20 m; el spawn queda sobre el primero (que no sirve). */
const POINTS: LootPoint[] = Array.from({ length: 40 }, (_, i) => ({ x: 100 + i * 20, y: 6, z: 100 }));
const SPAWNS: LootPoint[] = [{ x: 100, y: 6, z: 100 }];

/** 8 puntos juntos (cada 20 m) y alguien a 30 m de la fila que alcanza a ver todos. */
const CLOSE: LootPoint[] = Array.from({ length: 8 }, (_, i) => ({ x: 200 + i * 20, y: 6, z: 100 }));
const WATCHER: LootPoint = { x: 270, y: 7.6, z: 130 };

/** Partida vacía: nadie mira, nadie lleva nada. */
const EMPTY: LootContext = { eyes: [], lineOfSight: () => true, held: () => 0 };

function makeLoot(seed: number, active = 12, points = POINTS): Loot {
  return new Loot({ seed, points, spawns: SPAWNS, active });
}

function items(loot: Loot): LootItem[] {
  return [...loot.list()];
}

function pointOf(item: LootItem): LootPoint {
  return POINTS[item.point]!;
}

describe('rareza (rollLootKind)', () => {
  it('sale cada cosa con la probabilidad de LOOT_TABLE', () => {
    const rng = new Random(7);
    const counts = new Map<LootKind, number>();
    const rolls = 100_000;
    for (let i = 0; i < rolls; i++) {
      const kind = rollLootKind(rng, () => 0);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    const total = LOOT_TABLE.reduce((sum, e) => sum + e.weight, 0);
    expect(total).toBe(100);
    for (const entry of LOOT_TABLE) expect((counts.get(entry.kind) ?? 0) / rolls).toBeCloseTo(entry.weight / total, 2);
  });

  it('lo que llegó a su tope no sale, y el resto mantiene sus proporciones', () => {
    const rng = new Random(8);
    const counts = new Map<LootKind, number>();
    const rolls = 50_000;
    for (let i = 0; i < rolls; i++) {
      const kind = rollLootKind(rng, (k) => (k === 'sniper' ? MAX_SNIPERS_ON_MAP : 0));
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    expect(counts.get('sniper')).toBeUndefined();
    expect((counts.get('smg') ?? 0) / rolls).toBeCloseTo(35 / 90, 2);
    expect((counts.get('ammo') ?? 0) / rolls).toBeCloseTo(5 / 90, 2);
  });

  it('las armas de la tabla son principales (la pistola nunca sale del piso)', () => {
    for (const entry of LOOT_TABLE) if (entry.kind !== 'ammo') expect(isWeaponId(entry.kind) && WEAPONS[entry.kind].slot).toBe('primary');
  });
});

describe('drops de la partida (Loot)', () => {
  it('al empezar activa DROPS_ACTIVE puntos distintos, lejos de los spawns, con armas llenas', () => {
    const loot = makeLoot(1234);
    loot.start(EMPTY);
    const list = items(loot);
    expect(list).toHaveLength(12);
    expect(new Set(list.map((i) => i.point)).size).toBe(12);
    for (const item of list) {
      const p = pointOf(item);
      expect([item.x, item.y, item.z]).toEqual([p.x, p.y, p.z]);
      expect(Math.hypot(p.x - SPAWNS[0]!.x, p.z - SPAWNS[0]!.z)).toBeGreaterThanOrEqual(DROP_MIN_DIST_SPAWN_M);
      expect(item.expiresAt).toBeNull();
      if (isWeaponId(item.kind)) expect(item.gun).toEqual(newGun(item.kind));
      else expect(item.gun).toBeNull();
    }
  });

  it('la misma semilla da los mismos drops; otra semilla, otros', () => {
    const describeLoot = (seed: number): string => {
      const loot = makeLoot(seed);
      loot.start(EMPTY);
      return items(loot)
        .map((i) => `${i.point}:${i.kind}`)
        .join(' ');
    };
    expect(describeLoot(42)).toBe(describeLoot(42));
    expect(describeLoot(42)).not.toBe(describeLoot(43));
  });

  it(`nunca hay más de ${MAX_SNIPERS_ON_MAP} francotiradores en el mapa, contando los que llevan los jugadores`, () => {
    for (let seed = 1; seed <= 30; seed++) {
      const loot = makeLoot(seed, 39);
      loot.start(EMPTY);
      expect(items(loot).filter((i) => i.kind === 'sniper').length).toBeLessThanOrEqual(MAX_SNIPERS_ON_MAP);
    }
    // Con 2 en manos de jugadores no sale ninguno más.
    const loot = makeLoot(5, 39);
    loot.start({ ...EMPTY, held: (k) => (k === 'sniper' ? MAX_SNIPERS_ON_MAP : 0) });
    expect(items(loot).some((i) => i.kind === 'sniper')).toBe(false);
  });

  it(`al recoger uno, entre ${DROP_RESPAWN_MIN_S} y ${DROP_RESPAWN_MAX_S} s aparece otro en otro punto`, () => {
    for (let seed = 1; seed <= 10; seed++) {
      const loot = makeLoot(seed);
      loot.start(EMPTY);
      const taken = items(loot)[0]!;
      const lastId = Math.max(...items(loot).map((i) => i.id));
      expect(loot.take(taken.id, 100)).toBe(taken);
      expect(loot.take(taken.id, 100)).toBeNull(); // dos a la vez: solo el primero
      expect(items(loot)).toHaveLength(11);
      expect(loot.update(100 + DROP_RESPAWN_MIN_S - 0.01, EMPTY)).toBe(false);
      expect(items(loot)).toHaveLength(11);
      let appearedAt = -1;
      for (let t = 100 + DROP_RESPAWN_MIN_S; t <= 100 + DROP_RESPAWN_MAX_S; t += 0.1) {
        if (loot.update(t, EMPTY)) {
          appearedAt = t;
          break;
        }
      }
      expect(appearedAt).toBeGreaterThanOrEqual(100 + DROP_RESPAWN_MIN_S);
      const list = items(loot);
      expect(list).toHaveLength(12);
      expect(loot.pendingCount).toBe(0);
      const fresh = list.find((i) => i.id > lastId)!;
      expect(fresh.point).not.toBe(taken.point);
      // Ningún punto quedó con dos drops.
      expect(new Set(list.map((i) => i.point)).size).toBe(12);
    }
  });

  it('nunca reaparece a la vista de un jugador ni cerca de él', () => {
    const loot = makeLoot(9, 1, CLOSE);
    loot.start(EMPTY);
    const first = items(loot)[0]!;
    loot.take(first.id, 0);
    // Un jugador a 30 m de la fila ve todos los puntos menos uno (todos a menos de VIEW_DISTANCE_M).
    const hidden = first.point === 3 ? 4 : 3;
    const context: LootContext = { eyes: [WATCHER], lineOfSight: (_from, to) => to.x !== CLOSE[hidden]!.x, held: () => 0 };
    loot.update(DROP_RESPAWN_MAX_S, context);
    expect(items(loot).map((i) => i.point)).toEqual([hidden]);
    // Más allá de la distancia de visión solo hay niebla: ahí sí puede aparecer.
    const far = makeLoot(9, 1, CLOSE);
    far.start(EMPTY);
    far.take(items(far)[0]!.id, 0);
    far.update(DROP_RESPAWN_MAX_S, { eyes: [{ x: WATCHER.x, y: 7.6, z: 100 + VIEW_DISTANCE_M + 50 }], lineOfSight: () => true, held: () => 0 });
    expect(items(far)).toHaveLength(1);

    // Cerca de un jugador (a menos de DROP_MIN_DIST_PLAYER_M) tampoco, aunque no lo vea.
    const loot2 = makeLoot(9, 1, [
      { x: 100, y: 6, z: 100 },
      { x: 200, y: 6, z: 100 },
      { x: 300, y: 6, z: 100 },
    ]);
    loot2.start(EMPTY);
    loot2.take(items(loot2)[0]!.id, 0);
    const blind: LootContext = { eyes: [{ x: 300 + DROP_MIN_DIST_PLAYER_M - 1, y: 7.6, z: 100 }], lineOfSight: () => false, held: () => 0 };
    loot2.update(DROP_RESPAWN_MAX_S, blind);
    for (const item of items(loot2)) expect(item.x).not.toBe(300);
  });

  it('si todos los puntos están a la vista, espera y aparece cuando dejan de verse', () => {
    const loot = makeLoot(3, 1, CLOSE);
    loot.start(EMPTY);
    loot.take(items(loot)[0]!.id, 0);
    const seeAll: LootContext = { eyes: [WATCHER], lineOfSight: () => true, held: () => 0 };
    for (let t = 0; t <= DROP_RESPAWN_MAX_S + 10; t += 1) loot.update(t, seeAll);
    expect(items(loot)).toHaveLength(0);
    expect(loot.pendingCount).toBe(1);
    expect(loot.update(DROP_RESPAWN_MAX_S + 20, EMPTY)).toBe(true);
    expect(items(loot)).toHaveLength(1);
  });

  it(`lo que suelta un jugador desaparece a los ${DROPPED_WEAPON_TTL_S} s y no hace aparecer otro al recogerlo`, () => {
    const loot = makeLoot(4, 0);
    loot.start(EMPTY);
    const gun = { ...newGun('rifle'), mag: 7, reserve: 13 };
    const dropped = loot.drop(gun, 500, 6, 500, 10);
    gun.mag = 0; // la del suelo es una copia
    expect(dropped).toMatchObject({ kind: 'rifle', point: -1, gun: { weapon: 'rifle', mag: 7, reserve: 13 } });
    expect(loot.floorItems(20)[0]).toMatchObject({ id: dropped.id, kind: 'rifle', mag: 7, reserve: 13, ttlS: DROPPED_WEAPON_TTL_S - 10 });
    expect(loot.update(10 + DROPPED_WEAPON_TTL_S - 0.1, EMPTY)).toBe(false);
    expect(loot.update(10 + DROPPED_WEAPON_TTL_S, EMPTY)).toBe(true);
    expect(items(loot)).toHaveLength(0);

    const again = loot.drop(newGun('smg'), 500, 6, 500, 0);
    loot.take(again.id, 1);
    expect(loot.pendingCount).toBe(0);
  });

  it('un arma soltada sobre un punto lo ocupa: la reaparición va a otro', () => {
    const points = [
      { x: 100, y: 6, z: 100 },
      { x: 200, y: 6, z: 100 },
      { x: 300, y: 6, z: 100 },
    ];
    const loot = makeLoot(11, 1, points);
    loot.start(EMPTY);
    const first = items(loot)[0]!;
    loot.take(first.id, 0);
    // Alguien cambió de arma ahí y dejó la suya: el otro punto libre es el único que sirve.
    const other = [1, 2].find((i) => i !== first.point)!;
    loot.drop(newGun('smg'), points[other]!.x, 6, 100, DROP_RESPAWN_MIN_S);
    loot.update(DROP_RESPAWN_MAX_S, EMPTY);
    const spawned = items(loot).filter((i) => i.point >= 0);
    expect(spawned.map((i) => i.point)).toEqual([first.point]);
  });
});
