import { FALL_DAMAGE_MIN_M, FALL_DEATH_M, PLAYER_HP } from './constants';
import { GRENADE_IDS, type GrenadeId, type WeaponId } from './weapons';

// Reglas de combate que no son de un arma (docs/jugador-y-armas.md): daño por caída y las
// causas de daño que muestra el kill feed. El servidor las aplica; el cliente solo las muestra.

/**
 * Qué hizo el daño: un arma, una caída, una granada (también el veneno de su charco y el fuego:
 * cuentan como de la granada que los dejó) o la zona que se cierra (Último en pie).
 */
export type DamageCause = WeaponId | 'fall' | 'zone' | GrenadeId;

export const DAMAGE_CAUSES: readonly DamageCause[] = ['pistol', 'smg', 'rifle', 'shotgun', 'sniper', 'fall', 'zone', ...GRENADE_IDS];

export function isDamageCause(value: unknown): value is DamageCause {
  return typeof value === 'string' && (DAMAGE_CAUSES as readonly string[]).includes(value);
}

/**
 * Daño por caer `fallM` metros (caer al agua no llama a esto): nada hasta FALL_DAMAGE_MIN_M,
 * después crece en línea recta hasta toda la vida en FALL_DEATH_M (la torre de agua mata).
 */
export function fallDamage(fallM: number): number {
  if (!(fallM > FALL_DAMAGE_MIN_M)) return 0;
  if (fallM >= FALL_DEATH_M) return PLAYER_HP;
  // Por debajo de FALL_DEATH_M siempre deja al menos 1 de vida (con la vida llena).
  return Math.min(PLAYER_HP - 1, Math.ceil((PLAYER_HP * (fallM - FALL_DAMAGE_MIN_M)) / (FALL_DEATH_M - FALL_DAMAGE_MIN_M)));
}

/** Dirección de una mira (yaw, pitch en rad, como la cámara: yaw 0 = hacia -z). */
export function aimDirection(yaw: number, pitch: number): [number, number, number] {
  const cosPitch = Math.cos(pitch);
  return [-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch];
}
