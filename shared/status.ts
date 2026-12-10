import { BURN_DPS, BURN_S, POISON_DPS_AFTER, POISON_DPS_IN_CLOUD, POISON_LINGER_S } from './constants';

// Estados alterados (docs/jugador-y-armas.md → Estados alterados). Cada jugador lleva una lista:
// tipo, tiempo que queda, quién lo causó (se lleva la baja si el daño mata) e intensidad. El
// servidor los aplica, les corre el tiempo y hace su daño; viajan en el snapshot y el cliente
// solo los muestra. El mismo estado no se acumula: se renueva (dura lo más largo y queda la
// intensidad más fuerte). Un estado nuevo = una entrada en STATUSES.

export type StatusId = 'poisoned' | 'blinded' | 'dazzled' | 'stunned' | 'interference' | 'revealed' | 'burning' | 'slowed';

export interface StatusDef {
  id: StatusId;
  /** Nombre para el HUD. */
  name: string;
  /** El botiquín lo quita. */
  curable: boolean;
  /**
   * Lo aplica el servidor y viaja en el snapshot. false = solo en el cliente (encandilado: lo
   * miden las gafas de visión nocturna, client/player/goggles.ts).
   */
  server: boolean;
  /** Hace daño por segundo (envenenado, quemado). */
  damaging: boolean;
}

export const STATUSES: Readonly<Record<StatusId, StatusDef>> = {
  poisoned: { id: 'poisoned', name: 'Envenenado', curable: true, server: true, damaging: true },
  blinded: { id: 'blinded', name: 'Cegado', curable: true, server: true, damaging: false },
  dazzled: { id: 'dazzled', name: 'Encandilado', curable: false, server: false, damaging: false },
  stunned: { id: 'stunned', name: 'Aturdido', curable: true, server: true, damaging: false },
  interference: { id: 'interference', name: 'Interferencia', curable: true, server: true, damaging: false },
  revealed: { id: 'revealed', name: 'Revelado', curable: true, server: true, damaging: false },
  burning: { id: 'burning', name: 'Quemado', curable: true, server: true, damaging: true },
  slowed: { id: 'slowed', name: 'Ralentizado', curable: true, server: true, damaging: false },
};

/** Estados en el orden de la tabla (es el índice con el que viajan por la red). */
export const STATUS_IDS: readonly StatusId[] = Object.keys(STATUSES) as StatusId[];

export interface StatusEffect {
  id: StatusId;
  /** Segundos que le quedan. */
  remainingS: number;
  /** Quién lo causó (id de jugador; 0 = nadie). */
  sourceId: number;
  /**
   * Intensidad: para el ralentizado, la fracción de velocidad que queda (más baja = más fuerte);
   * para el resto, 0–1 (más alta = más fuerte).
   */
  strength: number;
  /** Envenenado o quemado: pisa el charco o el fuego en este tick (lo marca el servidor). */
  inSource: boolean;
  /** Daño acumulado que todavía no llega a 1 punto. */
  pendingDamage: number;
}

/** Daño de un estado en un paso: a quién se le da la baja y por qué. */
export interface StatusDamage {
  amount: number;
  status: StatusId;
  sourceId: number;
}

function stronger(id: StatusId, a: number, b: number): number {
  return id === 'slowed' ? Math.min(a, b) : Math.max(a, b);
}

export function findStatus<T extends { id: StatusId }>(list: readonly T[], id: StatusId): T | undefined {
  return list.find((s) => s.id === id);
}

/**
 * Aplica (o renueva) un estado: dura lo más largo entre lo que le quedaba y `durationS`, queda la
 * intensidad más fuerte y quien lo causó ahora se lleva la baja.
 */
export function applyStatus(list: StatusEffect[], id: StatusId, durationS: number, sourceId: number, strength = 1): StatusEffect {
  const current = findStatus(list, id);
  if (current) {
    current.remainingS = Math.max(current.remainingS, durationS);
    current.strength = stronger(id, current.strength, strength);
    current.sourceId = sourceId;
    return current;
  }
  const effect: StatusEffect = { id, remainingS: durationS, sourceId, strength, inSource: false, pendingDamage: 0 };
  list.push(effect);
  return effect;
}

/**
 * Está pisando un charco venenoso (o el fuego): envenenado (o quemado) con la duración llena, y
 * mientras sigue ahí el tiempo no corre. `sourceId` = quien lanzó la granada.
 */
export function touchHazard(list: StatusEffect[], id: 'poisoned' | 'burning', sourceId: number): void {
  const effect = applyStatus(list, id, id === 'poisoned' ? POISON_LINGER_S : BURN_S, sourceId);
  effect.inSource = true;
}

/** Daño por segundo de un estado ahora mismo. */
export function statusDps(effect: StatusEffect): number {
  if (effect.id === 'poisoned') return effect.inSource ? POISON_DPS_IN_CLOUD : POISON_DPS_AFTER;
  if (effect.id === 'burning') return BURN_DPS;
  return 0;
}

/**
 * Avanza `dt`: corre el tiempo de cada estado (envenenado no corre mientras pisa el charco),
 * acumula el daño de los que hacen daño (en puntos enteros) y quita los vencidos. Meterse al agua
 * apaga el fuego. Devuelve el daño a aplicar. Al final se borra la marca de "pisando el charco":
 * el servidor la vuelve a poner cada tick antes de llamar a esto.
 */
export function stepStatuses(list: StatusEffect[], dt: number, ctx: { inWater: boolean }): StatusDamage[] {
  const damage: StatusDamage[] = [];
  for (const effect of list) {
    if (effect.id === 'burning' && ctx.inWater) {
      effect.remainingS = 0;
      continue;
    }
    const dps = statusDps(effect);
    if (dps > 0) {
      // Solo el tiempo que le quedaba hace daño (un estado que vence a mitad del paso, la parte).
      const active = effect.inSource ? dt : Math.min(dt, effect.remainingS);
      effect.pendingDamage += dps * active;
      const amount = Math.floor(effect.pendingDamage + 1e-9);
      if (amount > 0) {
        effect.pendingDamage -= amount;
        damage.push({ amount, status: effect.id, sourceId: effect.sourceId });
      }
    }
    if (!(effect.id === 'poisoned' && effect.inSource)) effect.remainingS -= dt;
    effect.inSource = false;
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.remainingS <= 1e-9) list.splice(i, 1);
  return damage;
}

/** Botiquín: quita todos los estados que se pueden quitar. */
export function cureStatuses(list: StatusEffect[]): void {
  for (let i = list.length - 1; i >= 0; i--) if (STATUSES[list[i]!.id].curable) list.splice(i, 1);
}

/** Tope de velocidad por los estados (ralentizado): 1 = normal. */
export function statusSpeedMult(list: readonly { id: StatusId; strength: number }[]): number {
  return findStatus(list, 'slowed')?.strength ?? 1;
}
