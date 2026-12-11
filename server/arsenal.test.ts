import { describe, expect, it } from 'vitest';
import { FIRE_TIMING_SLACK_S, WEAPON_SWITCH_S } from '@cybershoot/shared/constants';
import { WEAPONS } from '@cybershoot/shared/weapons';
import { Arsenal } from './arsenal';

describe('arsenal del servidor (anti-trampa de disparos)', () => {
  it('empieza solo con la pistola llena', () => {
    const a = new Arsenal();
    expect(a.gun).toEqual({ weapon: 'pistol', mag: WEAPONS.pistol.magazine, reserve: 0 });
    expect(a.primary).toBeNull();
  });

  it('acepta un disparo que llega un poco antes, pero de seguido no supera la cadencia', () => {
    const a = new Arsenal();
    const interval = 1 / WEAPONS.pistol.fireRate;
    expect(a.fire(0, 'pistol', 0)).toBeNull();
    // Justo dentro del margen: vale.
    expect(a.fire(interval - FIRE_TIMING_SLACK_S * 0.9, 'pistol', 1)).toBeNull();
    // Usar el margen cada vez no adelanta la grilla: el siguiente tiene que esperar.
    expect(a.fire(2 * interval - FIRE_TIMING_SLACK_S * 1.9, 'pistol', 2)).toBe('cadence');
    expect(a.fire(2 * interval, 'pistol', 3)).toBeNull();
  });

  it('cuenta las balas, recarga en el tiempo del arma y no dispara mientras recarga', () => {
    const a = new Arsenal();
    const def = WEAPONS.pistol;
    let t = 0;
    for (let i = 0; i < def.magazine; i++, t += 1) expect(a.fire(t, 'pistol', i)).toBeNull();
    expect(a.fire(t, 'pistol', 100)).toBe('empty');
    expect(a.reload(t)).toBe(true);
    expect(a.reload(t + 0.1)).toBe(false); // ya está recargando
    expect(a.fire(t + def.reloadS / 2, 'pistol', 101)).toBe('reloading');
    expect(a.fire(t + def.reloadS, 'pistol', 102)).toBeNull();
    expect(a.gun.mag).toBe(def.magazine - 1);
  });

  it('update termina la recarga a su tiempo sin esperar otro evento (los bots no mandan nada mientras recargan)', () => {
    const a = new Arsenal();
    const def = WEAPONS.pistol;
    for (let i = 0; i < def.magazine; i++) a.fire(i, 'pistol', i);
    const t = def.magazine;
    expect(a.reload(t)).toBe(true);
    a.update(t + def.reloadS / 2);
    expect(a.reloading).toBe(true);
    expect(a.gun.mag).toBe(0);
    a.update(t + def.reloadS);
    expect(a.reloading).toBe(false);
    expect(a.gun.mag).toBe(def.magazine);
  });

  it('un arma principal trae reserva; recargar la gasta; sin reserva no recarga', () => {
    const a = new Arsenal();
    a.give('shotgun', 0);
    const def = WEAPONS.shotgun;
    let t = WEAPON_SWITCH_S;
    let seed = 0;
    for (let shots = 0; shots < def.magazine * (def.reserveMags + 1); shots++) {
      if (a.gun.mag === 0) {
        expect(a.reload(t)).toBe(true);
        t += def.reloadS;
      }
      expect(a.fire(t, 'shotgun', seed++)).toBeNull();
      t += 1;
    }
    expect(a.gun).toMatchObject({ mag: 0, reserve: 0 });
    expect(a.reload(t)).toBe(false);
  });

  it('cambiar de arma tarda WEAPON_SWITCH_S y corta la recarga', () => {
    const a = new Arsenal();
    a.fire(0, 'pistol', 0);
    a.give('rifle', 1);
    expect(a.fire(1.1, 'rifle', 1)).toBe('switching');
    expect(a.fire(1 + WEAPON_SWITCH_S, 'rifle', 2)).toBeNull();
    expect(a.switchTo('secondary', 2)).toBe(true);
    expect(a.reload(2 + WEAPON_SWITCH_S)).toBe(true);
    expect(a.switchTo('primary', 2.5)).toBe(true);
    expect(a.switchTo('secondary', 2.5 + WEAPON_SWITCH_S)).toBe(true);
    // La recarga se cortó: la pistola sigue con una bala menos.
    expect(a.gun.mag).toBe(WEAPONS.pistol.magazine - 1);
    expect(a.switchTo('secondary', 5)).toBe(false); // ya la tiene en la mano
  });

  it('rechaza otra arma que la que tiene en la mano y semillas que no crecen', () => {
    const a = new Arsenal();
    expect(a.fire(0, 'sniper', 0)).toBe('weapon');
    expect(a.fire(1, 'pistol', 0)).toBe('seed');
    expect(a.fire(1, 'pistol', 1)).toBeNull();
  });
});
