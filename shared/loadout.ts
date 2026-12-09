import { AIM_TIME_S, RECOIL_RESET_S, TRIGGER_BUFFER_S, WEAPON_SWITCH_S } from './constants';
import { recoilKick, spreadDeg, STARTING_WEAPON, WEAPONS, type SpreadContext, type WeaponDef, type WeaponId, type WeaponSlot } from './weapons';

// Las armas que lleva un jugador y lo que pasa con ellas en el tiempo: cadencia, recarga,
// cambio de arma, apuntar, bloom de dispersión y retroceso. Sin Three.js ni navegador: el
// servidor (fase 5) corre lo mismo para validar los disparos.
//
// Se llevan como mucho 2 armas: la pistola (secundaria, munición infinita en reserva) y una
// principal que se recoge del mapa.

export interface Gun {
  weapon: WeaponId;
  /** Balas en el cargador. */
  mag: number;
  /** Balas de reserva (la pistola no gasta reserva). */
  reserve: number;
}

export interface Loadout {
  primary: Gun | null;
  secondary: Gun;
  active: WeaponSlot;
  /** Tiempo hasta poder volver a disparar (s). */
  cooldownS: number;
  /** > 0 mientras recarga: tiempo que falta (s). */
  reloadS: number;
  /** > 0 mientras saca el arma: tiempo que falta (s). */
  switchS: number;
  /** Clic de arma semiautomática que espera a que el arma esté lista (s que le quedan). */
  triggerQueuedS: number;
  triggerHeld: boolean;
  /** 0 = desde la cadera, 1 = arma a la cara. */
  aim: number;
  /** Disparos seguidos (índice del patrón de retroceso) y tiempo desde el último disparo. */
  burst: number;
  sinceShotS: number;
  /** Dispersión extra acumulada por disparos seguidos (grados). */
  bloomDeg: number;
  /** Desvío de la mira por el retroceso, que vuelve solo a 0 (grados; pitch + = arriba, yaw + = izquierda). */
  recoilPitchDeg: number;
  recoilYawDeg: number;
  /** Disparos hechos desde que apareció: es la semilla de la dispersión de cada disparo. */
  shotCount: number;
}

export interface LoadoutInput {
  /** Gatillo apretado. */
  trigger: boolean;
  /** Clic derecho mantenido. */
  aim: boolean;
  /** R apretado en este paso. */
  reload: boolean;
  /** Pedido de cambiar de arma en este paso. */
  select: WeaponSlot | null;
  /** Puede disparar (no está bajo el agua, por ejemplo). */
  canFire: boolean;
}

/** Un disparo que salió en este paso. */
export interface ShotFired {
  weapon: WeaponDef;
  /** Desvío de la mira por el retroceso en el momento del disparo (antes de su propia patada). */
  recoilPitchDeg: number;
  recoilYawDeg: number;
  /** Radio del cono de dispersión (grados). */
  spreadDeg: number;
  seed: number;
}

export interface LoadoutEvents {
  shots: ShotFired[];
  reloadStarted: boolean;
  reloadFinished: boolean;
  switched: boolean;
}

export function newGun(weapon: WeaponId): Gun {
  const def = WEAPONS[weapon];
  return { weapon, mag: def.magazine, reserve: def.infiniteReserve ? 0 : def.magazine * def.reserveMags };
}

/** Lo que tiene un jugador al aparecer: solo la pistola, con munición llena. */
export function createLoadout(): Loadout {
  return {
    primary: null,
    secondary: newGun(STARTING_WEAPON),
    active: 'secondary',
    cooldownS: 0,
    reloadS: 0,
    switchS: 0,
    triggerQueuedS: 0,
    triggerHeld: false,
    aim: 0,
    burst: 0,
    sinceShotS: Infinity,
    bloomDeg: 0,
    recoilPitchDeg: 0,
    recoilYawDeg: 0,
    shotCount: 0,
  };
}

export function activeGun(l: Loadout): Gun {
  return l.active === 'primary' && l.primary ? l.primary : l.secondary;
}

export function activeWeapon(l: Loadout): WeaponDef {
  return WEAPONS[activeGun(l).weapon];
}

/** Pone un arma principal nueva, con cargador lleno y su reserva, y la saca. */
export function givePrimary(l: Loadout, weapon: WeaponId): void {
  equipPrimary(l, newGun(weapon));
}

/**
 * Recoge un arma del piso (con la munición que tenga) como principal y la saca, aunque ya
 * tuviera la principal en la mano: corta la recarga y tarda WEAPON_SWITCH_S. Devuelve la
 * principal que tenía (queda en el piso), o null.
 */
export function equipPrimary(l: Loadout, gun: Gun): Gun | null {
  const previous = l.primary;
  l.primary = { ...gun };
  l.active = 'secondary';
  switchTo(l, 'primary');
  return previous;
}

/**
 * El servidor corrige las armas (rechazó una recogida que el cliente ya había hecho): toma su
 * arma principal y saca de nuevo el arma que dice, con el tiempo de sacarla (ir más lento que el
 * servidor nunca hace rechazar un disparo).
 */
export function correctLoadout(l: Loadout, primary: Gun | null, active: WeaponSlot): void {
  l.primary = primary ? { ...primary } : null;
  const slot: WeaponSlot = active === 'primary' && l.primary ? 'primary' : 'secondary';
  l.active = slot === 'primary' ? 'secondary' : 'primary';
  switchTo(l, slot);
}

/** Caja de munición: suma balas a la reserva del arma principal. false si no hay principal. */
export function addReserve(l: Loadout, rounds: number): boolean {
  if (!l.primary) return false;
  l.primary.reserve += rounds;
  return true;
}

function switchTo(l: Loadout, slot: WeaponSlot): boolean {
  if (slot === 'primary' && !l.primary) return false;
  if (slot === l.active) return false;
  l.active = slot;
  l.switchS = WEAPON_SWITCH_S;
  l.reloadS = 0;
  l.burst = 0;
  l.bloomDeg = 0;
  l.triggerQueuedS = 0;
  l.aim = 0;
  return true;
}

function canReload(l: Loadout): boolean {
  const gun = activeGun(l);
  const def = WEAPONS[gun.weapon];
  return l.reloadS <= 0 && l.switchS <= 0 && gun.mag < def.magazine && (def.infiniteReserve || gun.reserve > 0);
}

/**
 * Avanza `dt` segundos. `ctx` es cómo se está moviendo el jugador (para la dispersión;
 * el bloom y la puntería se completan aquí).
 */
export function stepLoadout(l: Loadout, input: LoadoutInput, ctx: Omit<SpreadContext, 'aim' | 'bloomDeg'>, dt: number): LoadoutEvents {
  const events: LoadoutEvents = { shots: [], reloadStarted: false, reloadFinished: false, switched: false };
  // Un paso negativo (el primer cuadro del navegador puede llegar "antes" de tiempo) o NaN
  // dejaría el retroceso en NaN para siempre: cuenta como paso nulo.
  if (!(dt > 0)) dt = 0;

  if (input.select && switchTo(l, input.select)) events.switched = true;
  l.switchS = Math.max(0, l.switchS - dt);

  const gun = activeGun(l);
  const def = WEAPONS[gun.weapon];

  // Recarga: al terminar pasa la reserva al cargador.
  if (l.reloadS > 0) {
    l.reloadS -= dt;
    if (l.reloadS <= 0) {
      l.reloadS = 0;
      const need = def.magazine - gun.mag;
      const take = def.infiniteReserve ? need : Math.min(need, gun.reserve);
      gun.mag += take;
      if (!def.infiniteReserve) gun.reserve -= take;
      events.reloadFinished = true;
    }
  }
  if (input.reload && canReload(l)) {
    l.reloadS = def.reloadS;
    events.reloadStarted = true;
  }

  // Apuntar: se lleva el arma a la cara de a poco; recargando o sacando el arma, no.
  const wantsAim = input.aim && l.reloadS <= 0 && l.switchS <= 0;
  l.aim = Math.min(1, Math.max(0, l.aim + (wantsAim ? dt : -dt) / AIM_TIME_S));

  // Gatillo.
  const pressed = input.trigger && !l.triggerHeld;
  l.triggerHeld = input.trigger;
  l.triggerQueuedS = pressed ? TRIGGER_BUFFER_S : Math.max(0, l.triggerQueuedS - dt);
  l.cooldownS -= dt;
  l.sinceShotS += dt;
  const ready = (): boolean => l.cooldownS <= 0 && l.reloadS <= 0 && l.switchS <= 0 && input.canFire;
  while (ready() && (def.automatic ? input.trigger : l.triggerQueuedS > 0)) {
    l.triggerQueuedS = 0;
    if (gun.mag <= 0) break;
    gun.mag--;
    if (l.sinceShotS > 1 / def.fireRate + RECOIL_RESET_S) l.burst = 0;
    events.shots.push({
      weapon: def,
      recoilPitchDeg: l.recoilPitchDeg,
      recoilYawDeg: l.recoilYawDeg,
      spreadDeg: spreadDeg(def, { ...ctx, aim: l.aim, bloomDeg: l.bloomDeg }),
      seed: l.shotCount++,
    });
    const kick = recoilKick(def, l.burst++);
    l.recoilPitchDeg += kick.pitchDeg;
    l.recoilYawDeg += kick.yawDeg;
    l.bloomDeg = Math.min(def.spread.maxBloomDeg, l.bloomDeg + def.spread.perShotDeg);
    l.cooldownS += 1 / def.fireRate;
    l.sinceShotS = 0;
    if (!def.automatic) break;
  }
  if (l.cooldownS < 0) l.cooldownS = 0;

  // Con el cargador vacío recarga sola.
  if (gun.mag === 0 && canReload(l)) {
    l.reloadS = def.reloadS;
    events.reloadStarted = true;
  }

  // Al dejar de disparar, el bloom baja y la mira vuelve a donde estaba. Mientras se dispara
  // seguido (cada intervalo del arma, con un 20 % de margen), el retroceso se acumula.
  if (l.sinceShotS > Math.min(1.2 / def.fireRate, RECOIL_RESET_S)) {
    l.bloomDeg = Math.max(0, l.bloomDeg - def.spread.recoverDegS * dt);
    const recover = def.recoil.recoverDegS * dt;
    const size = Math.hypot(l.recoilPitchDeg, l.recoilYawDeg);
    const keep = size > recover ? (size - recover) / size : 0;
    l.recoilPitchDeg *= keep;
    l.recoilYawDeg *= keep;
  }
  return events;
}

/** Dispersión actual (grados) para dibujar la mira. */
export function currentSpreadDeg(l: Loadout, ctx: Omit<SpreadContext, 'aim' | 'bloomDeg'>): number {
  return spreadDeg(activeWeapon(l), { ...ctx, aim: l.aim, bloomDeg: l.bloomDeg });
}
