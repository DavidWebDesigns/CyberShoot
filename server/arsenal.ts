import { FIRE_TIMING_SLACK_S, WEAPON_SWITCH_S } from '@cybershoot/shared/constants';
import { newGun, type Gun } from '@cybershoot/shared/loadout';
import { STARTING_WEAPON, WEAPONS, type WeaponDef, type WeaponId, type WeaponSlot } from '@cybershoot/shared/weapons';

// Las armas de un jugador según el servidor (anti-trampa básica de cadencia y munición,
// docs/red-y-salas.md). El cliente simula sus armas con shared/loadout.ts y avisa lo que pasa
// (disparó, recargó, cambió de arma); aquí se lleva la cuenta propia y se rechaza lo imposible:
// disparar más rápido que el arma, sin balas, recargando o sacando el arma.
//
// El tiempo `t` (s) es el reloj del jugador: los pasos de física que el servidor le aplicó. Así
// no depende de cuándo llegan los mensajes, y un cliente que manda de más no gana tiempo.

export type FireRejection = 'seed' | 'weapon' | 'switching' | 'reloading' | 'empty' | 'cadence';

export class Arsenal {
  primary: Gun | null = null;
  secondary: Gun = newGun(STARTING_WEAPON);
  active: WeaponSlot = 'secondary';
  /** Hasta cuándo saca el arma (no puede disparar). */
  private readyAt = -Infinity;
  /** Cuándo toca el próximo disparo según la cadencia (la grilla del arma). */
  private nextShotAt = -Infinity;
  /** Cuándo termina la recarga en curso, o null. */
  private reloadEndsAt: number | null = null;
  /** Semilla del último disparo: tiene que crecer siempre (no se puede elegir una semilla "buena"). */
  private lastSeed = -1;

  get gun(): Gun {
    return this.active === 'primary' && this.primary ? this.primary : this.secondary;
  }

  get weapon(): WeaponDef {
    return WEAPONS[this.gun.weapon];
  }

  get reloading(): boolean {
    return this.reloadEndsAt !== null;
  }

  /** Pone un arma principal nueva, con cargador lleno y su reserva, y la saca. */
  give(weapon: WeaponId, t: number): void {
    if (WEAPONS[weapon].slot === 'primary') this.equip(newGun(weapon), t);
  }

  /**
   * Recoge un arma del piso (con su munición) como principal y la saca, aunque ya tuviera la
   * principal en la mano: corta la recarga y tarda WEAPON_SWITCH_S (como equipPrimary del
   * cliente). Devuelve la principal que tenía (queda en el piso), o null.
   */
  equip(gun: Gun, t: number): Gun | null {
    this.settle(t);
    const previous = this.primary;
    this.primary = { ...gun };
    this.active = 'primary';
    this.readyAt = t + WEAPON_SWITCH_S;
    this.reloadEndsAt = null;
    return previous;
  }

  /** Caja de munición: suma balas a la reserva de la principal. false si no hay principal. */
  addReserve(rounds: number): boolean {
    if (!this.primary) return false;
    this.primary.reserve += rounds;
    return true;
  }

  /** Suelta la principal (al morir o salir): la devuelve y queda con la pistola. */
  dropPrimary(): Gun | null {
    const gun = this.primary;
    this.primary = null;
    this.active = 'secondary';
    this.reloadEndsAt = null;
    return gun;
  }

  /** Saca la otra arma: corta la recarga y tarda WEAPON_SWITCH_S. */
  switchTo(slot: WeaponSlot, t: number): boolean {
    this.settle(t);
    if (slot === 'primary' && !this.primary) return false;
    if (slot === this.active) return false;
    this.active = slot;
    this.readyAt = t + WEAPON_SWITCH_S;
    this.reloadEndsAt = null;
    return true;
  }

  /**
   * Pone las armas al día en `t`: termina la recarga si ya pasó su tiempo. Normalmente pasa sola
   * con el próximo evento de armas (el cliente predice la recarga y vuelve a disparar); los bots
   * miran `reloading` antes de mandar nada, así que la sala los pone al día antes de que decidan.
   */
  update(t: number): void {
    this.settle(t);
  }

  /** Empieza a recargar, si se puede. */
  reload(t: number): boolean {
    this.settle(t);
    const gun = this.gun;
    const def = WEAPONS[gun.weapon];
    if (this.reloadEndsAt !== null || t < this.readyAt - FIRE_TIMING_SLACK_S) return false;
    if (gun.mag >= def.magazine || (!def.infiniteReserve && gun.reserve <= 0)) return false;
    this.reloadEndsAt = t + def.reloadS;
    return true;
  }

  /** Un disparo con `weapon` en `t`: null si vale (gasta una bala), o por qué no. */
  fire(t: number, weapon: WeaponId, seed: number): FireRejection | null {
    this.settle(t);
    if (seed <= this.lastSeed) return 'seed';
    this.lastSeed = seed;
    const gun = this.gun;
    const def = WEAPONS[gun.weapon];
    if (weapon !== gun.weapon) return 'weapon';
    if (t < this.readyAt - FIRE_TIMING_SLACK_S) return 'switching';
    if (this.reloadEndsAt !== null) return 'reloading';
    if (gun.mag <= 0) return 'empty';
    if (t < this.nextShotAt - FIRE_TIMING_SLACK_S) return 'cadence';
    gun.mag--;
    // Un disparo que llega un poco antes no corre la grilla: de seguido nunca se dispara más
    // rápido que el arma, aunque cada disparo aproveche el margen.
    this.nextShotAt = Math.max(t, this.nextShotAt) + 1 / def.fireRate;
    return null;
  }

  /** Termina la recarga si ya pasó su tiempo (con el mismo margen que los disparos). */
  private settle(t: number): void {
    if (this.reloadEndsAt === null || t < this.reloadEndsAt - FIRE_TIMING_SLACK_S) return;
    this.reloadEndsAt = null;
    const gun = this.gun;
    const def = WEAPONS[gun.weapon];
    const need = def.magazine - gun.mag;
    const take = def.infiniteReserve ? need : Math.min(need, gun.reserve);
    gun.mag += take;
    if (!def.infiniteReserve) gun.reserve -= take;
  }
}
