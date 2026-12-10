import { describe, expect, it } from 'vitest';
import { Block } from './blocks';
import { GRENADE_MAX_CARRY, MEDKIT_MAX_CARRY, PICKUP_RADIUS_M, VOXEL_SIZE_M } from './constants';
import { ammoBoxRounds, floorBelow, inPickupRange, isAutomatic, nearestPickup, pickupAction, type FloorItem } from './pickup';
import { VoxelGrid } from './voxelGrid';
import { AMMO_BOX_MAGS, WEAPONS } from './weapons';

// Reglas para recoger del piso: las comparten el cliente (predicción y aviso "E") y el servidor.

const V = VOXEL_SIZE_M;

function item(id: number, kind: FloorItem['kind'], x: number, z: number, y = 0): FloorItem {
  return { id, kind, x, y, z, mag: 0, reserve: 0, ttlS: 0 };
}

describe('recoger del piso', () => {
  it('sin principal se toma el arma; con principal se cambia; la munición solo con principal', () => {
    expect(pickupAction('rifle', false)).toBe('take');
    expect(pickupAction('rifle', true)).toBe('swap');
    expect(pickupAction('ammo', true)).toBe('ammo');
    expect(pickupAction('ammo', false)).toBeNull();
    expect(pickupAction('pistol', false)).toBeNull();
    // Cambiar de arma pide E; lo demás se recoge al pasar.
    expect(isAutomatic('swap')).toBe(false);
    expect(isAutomatic('take')).toBe(true);
    expect(isAutomatic('ammo')).toBe(true);
  });

  it(`granadas al pasar (hasta ${GRENADE_MAX_CARRY} en total); botiquines con E (hasta ${MEDKIT_MAX_CARRY})`, () => {
    const gear = (grenades: number, medkits: number) => ({ hasPrimary: false, grenades, medkits });
    expect(pickupAction('frag', gear(0, 0))).toBe('grenade');
    expect(pickupAction('cryo', gear(GRENADE_MAX_CARRY - 1, 0))).toBe('grenade');
    expect(pickupAction('smoke', gear(GRENADE_MAX_CARRY, 0))).toBeNull();
    expect(pickupAction('medkit', gear(0, MEDKIT_MAX_CARRY - 1))).toBe('medkit');
    expect(pickupAction('medkit', gear(0, MEDKIT_MAX_CARRY))).toBeNull();
    expect(isAutomatic('grenade')).toBe(true);
    expect(isAutomatic('medkit')).toBe(false);
  });

  it(`alcanza hasta ${PICKUP_RADIUS_M} m en horizontal, y desde un poco bajo los pies hasta la cabeza`, () => {
    const feet = { x: 10, y: 6, z: 10 };
    expect(inPickupRange(feet, { x: 10 + PICKUP_RADIUS_M - 0.01, y: 6, z: 10 })).toBe(true);
    expect(inPickupRange(feet, { x: 10 + PICKUP_RADIUS_M + 0.01, y: 6, z: 10 })).toBe(false);
    expect(inPickupRange(feet, { x: 10 + PICKUP_RADIUS_M + 0.01, y: 6, z: 10 }, 0.5)).toBe(true);
    expect(inPickupRange(feet, { x: 10, y: 6 - 1.2, z: 10 })).toBe(true); // en el fondo del agua, nadando encima
    expect(inPickupRange(feet, { x: 10, y: 6 - 3, z: 10 })).toBe(false); // un piso más abajo
    expect(inPickupRange(feet, { x: 10, y: 6 + 3, z: 10 })).toBe(false); // un piso más arriba
  });

  it('elige lo más cercano; sin E solo lo que se recoge solo; salta lo ya pedido', () => {
    const items = [item(1, 'rifle', 1, 0), item(2, 'smg', 0.5, 0), item(3, 'ammo', 0, 0.2), item(4, 'sniper', 5, 0)];
    const feet = { x: 0, y: 0, z: 0 };
    expect(nearestPickup(items, feet, false)).toMatchObject({ item: { id: 2 }, action: 'take' });
    expect(nearestPickup(items, feet, true)).toMatchObject({ item: { id: 3 }, action: 'ammo' });
    expect(nearestPickup(items, feet, true, { skip: new Set([3]) })).toMatchObject({ item: { id: 2 }, action: 'swap' });
    expect(nearestPickup(items, feet, true, { onlyAutomatic: true, skip: new Set([3]) })).toBeNull();
    expect(nearestPickup(items, { x: 50, y: 0, z: 0 }, false)).toBeNull();
  });

  it(`la caja de munición da ${AMMO_BOX_MAGS} cargadores del arma`, () => {
    expect(ammoBoxRounds('rifle')).toBe(AMMO_BOX_MAGS * WEAPONS.rifle.magazine);
    expect(ammoBoxRounds('sniper')).toBe(AMMO_BOX_MAGS * WEAPONS.sniper.magazine);
  });

  it('lo soltado cae al piso: atraviesa el agua y las escaleras de mano, y sale de lo sólido', () => {
    const grid = new VoxelGrid(16, 32, 16);
    grid.fill(0, 0, 0, 16, 4, 16, Block.CONCRETE_DARK); // piso: arriba en y = 4 (2 m)
    grid.fill(0, 4, 0, 16, 8, 4, Block.WATER); // agua de 2 m en z < 4
    grid.fill(8, 4, 8, 9, 20, 9, Block.LADDER);
    grid.fill(12, 4, 12, 14, 6, 14, Block.CRATE); // caja de 1 m
    expect(floorBelow(grid, 5 * V, 20 * V, 5 * V)).toBe(4 * V); // desde el aire
    expect(floorBelow(grid, 5 * V, 4 * V, 5 * V)).toBe(4 * V); // ya en el piso (sin errores de redondeo)
    expect(floorBelow(grid, 5 * V, 4 * V - 1e-9, 5 * V)).toBe(4 * V);
    expect(floorBelow(grid, 2 * V, 7 * V, 2 * V)).toBe(4 * V); // al fondo del agua
    expect(floorBelow(grid, 8.5 * V, 18 * V, 8.5 * V)).toBe(4 * V); // escalera de mano
    expect(floorBelow(grid, 12.5 * V, 9 * V, 12.5 * V)).toBe(6 * V); // encima de la caja
    expect(floorBelow(grid, 12.5 * V, 5 * V, 12.5 * V)).toBe(6 * V); // dentro de la caja: sube
  });
});
