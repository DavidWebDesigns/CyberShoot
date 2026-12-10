import { BLOCK_SOLID } from './blocks';
import { GRENADE_MAX_CARRY, MEDKIT_MAX_CARRY, PICKUP_RADIUS_M, PLAYER_HEIGHT_M, VOXEL_SIZE_M } from './constants';
import type { VoxelSource } from './physics';
import { AMMO_BOX_MAGS, GRENADE_IDS, isGrenadeId, LOOT_TABLE, WEAPONS, type LootKind, type WeaponId } from './weapons';

// Recoger del piso (docs/jugador-y-armas.md → Drops aleatorios): las reglas que usan el cliente,
// para predecir la recogida y mostrar "E · RECOGER", y el servidor, que es quien decide. Qué sale
// y dónde lo decide server/loot.ts.

/** Algo en el piso, tal como viaja por la red. */
export interface FloorItem {
  id: number;
  kind: LootKind;
  /** Dónde está (m): el centro, a la altura del piso. */
  x: number;
  y: number;
  z: number;
  /** Un arma: balas en el cargador y de reserva (las nuevas vienen llenas; las soltadas, como quedaron). */
  mag: number;
  reserve: number;
  /** Lo soltó un jugador: segundos que le quedan antes de desaparecer. 0 = no desaparece. */
  ttlS: number;
}

/** Todo lo que puede haber en el piso: lo de LOOT_TABLE, las granadas y el botiquín. */
export const LOOT_KINDS: readonly LootKind[] = [...LOOT_TABLE.map((entry) => entry.kind), ...GRENADE_IDS, 'medkit'];

export function isLootKind(value: unknown): value is LootKind {
  return typeof value === 'string' && (LOOT_KINDS as readonly string[]).includes(value);
}

/**
 * Qué pasa al recoger algo: 'take' = tomar el arma (no hay principal), 'swap' = cambiarla por
 * la principal que se lleva (queda en el piso), 'ammo' = sumar la caja de munición a la
 * principal, 'grenade' = guardar la granada, 'medkit' = guardar el botiquín. null = no se puede
 * (una caja de munición sin arma principal, o ya se llevan todas las granadas o botiquines).
 */
export type PickupAction = 'take' | 'swap' | 'ammo' | 'grenade' | 'medkit';

/** Lo que lleva el jugador que importa para recoger. `true`/`false` = solo si tiene principal. */
export interface Gear {
  hasPrimary: boolean;
  /** Granadas que lleva (de cualquier tipo) y botiquines guardados. */
  grenades: number;
  medkits: number;
}

export function pickupAction(kind: LootKind, gear: Gear | boolean): PickupAction | null {
  const g: Gear = typeof gear === 'boolean' ? { hasPrimary: gear, grenades: 0, medkits: 0 } : gear;
  if (kind === 'ammo') return g.hasPrimary ? 'ammo' : null;
  if (kind === 'medkit') return g.medkits < MEDKIT_MAX_CARRY ? 'medkit' : null;
  if (isGrenadeId(kind)) return g.grenades < GRENADE_MAX_CARRY ? 'grenade' : null;
  if (WEAPONS[kind].slot !== 'primary') return null;
  return g.hasPrimary ? 'swap' : 'take';
}

/**
 * Se recoge solo al pasar por encima (sin E): un arma si no hay principal, la munición y las
 * granadas. Cambiar de arma y guardar un botiquín piden E.
 */
export function isAutomatic(action: PickupAction): boolean {
  return action !== 'swap' && action !== 'medkit';
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * Está al alcance: a menos de PICKUP_RADIUS_M (+ `slackM`) en horizontal desde el centro de los
 * pies, y entre ese alcance por debajo de los pies (un arma en el fondo del agua) y la cabeza.
 */
export function inPickupRange(feet: Point, item: Point, slackM = 0): boolean {
  const reach = PICKUP_RADIUS_M + slackM;
  if (Math.hypot(item.x - feet.x, item.z - feet.z) > reach) return false;
  return item.y >= feet.y - reach && item.y <= feet.y + PLAYER_HEIGHT_M;
}

export interface PickupChoice<T extends FloorItem> {
  item: T;
  action: PickupAction;
}

/**
 * Lo más cercano que se puede recoger desde `feet`. `onlyAutomatic` = solo lo que se recoge sin
 * E. `skip` = ids que no cuentan (ya pedidos al servidor).
 */
export function nearestPickup<T extends FloorItem>(
  items: Iterable<T>,
  feet: Point,
  gear: Gear | boolean,
  options: { onlyAutomatic?: boolean; skip?: ReadonlySet<number> } = {},
): PickupChoice<T> | null {
  let best: PickupChoice<T> | null = null;
  let bestDist = Infinity;
  for (const item of items) {
    if (options.skip?.has(item.id) || !inPickupRange(feet, item)) continue;
    const action = pickupAction(item.kind, gear);
    if (!action || (options.onlyAutomatic && !isAutomatic(action))) continue;
    const dist = Math.hypot(item.x - feet.x, item.y - feet.y, item.z - feet.z);
    if (dist < bestDist) {
      bestDist = dist;
      best = { item, action };
    }
  }
  return best;
}

/** Balas que una caja de munición le da a la reserva del arma `weapon`. */
export function ammoBoxRounds(weapon: WeaponId): number {
  return WEAPONS[weapon].magazine * AMMO_BOX_MAGS;
}

/**
 * Altura del piso (m) en (x, z) desde `y` hacia abajo: la cara de arriba del primer voxel sólido
 * (el agua y las escaleras de mano no lo frenan: un arma soltada nadando se va al fondo). Si `y`
 * cae dentro de algo sólido, sube hasta salir.
 */
export function floorBelow(world: VoxelSource, x: number, y: number, z: number): number {
  const V = VOXEL_SIZE_M;
  const ix = clampIndex(Math.floor(x / V), world.sizeX);
  const iz = clampIndex(Math.floor(z / V), world.sizeZ);
  let iy = clampIndex(Math.floor(y / V + 1e-6), world.sizeY);
  while (iy < world.sizeY - 1 && BLOCK_SOLID[world.get(ix, iy, iz)]) iy++;
  while (iy > 0 && !BLOCK_SOLID[world.get(ix, iy - 1, iz)]) iy--;
  return iy * V;
}

function clampIndex(i: number, size: number): number {
  return Math.min(size - 1, Math.max(0, i));
}
