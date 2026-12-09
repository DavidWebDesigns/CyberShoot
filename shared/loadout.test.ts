import { describe, expect, it } from 'vitest';
import { AIM_TIME_S, TRIGGER_BUFFER_S, WEAPON_SWITCH_S } from './constants';
import {
  activeGun,
  activeWeapon,
  addReserve,
  correctLoadout,
  createLoadout,
  equipPrimary,
  givePrimary,
  newGun,
  stepLoadout,
  type Loadout,
  type LoadoutEvents,
  type LoadoutInput,
} from './loadout';
import { WEAPONS } from './weapons';

const DT = 1 / 60;
const IDLE: LoadoutInput = { trigger: false, aim: false, reload: false, select: null, canFire: true };
const STILL = { speedMS: 0, onGround: true, crouching: false };

/** Corre `seconds` con la misma entrada y junta los eventos. */
function run(l: Loadout, seconds: number, input: Partial<LoadoutInput> = {}): LoadoutEvents[] {
  const out: LoadoutEvents[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) out.push(stepLoadout(l, { ...IDLE, ...input }, STILL, DT));
  return out;
}
const shotsIn = (events: LoadoutEvents[]): number => events.reduce((n, e) => n + e.shots.length, 0);

/** Un solo paso (un cuadro) con esta entrada. */
function tap(l: Loadout, input: Partial<LoadoutInput>): LoadoutEvents {
  return stepLoadout(l, { ...IDLE, ...input }, STILL, DT);
}

describe('armas en la mano', () => {
  it('se empieza solo con la pistola, cargada', () => {
    const l = createLoadout();
    expect(l.primary).toBeNull();
    expect(activeWeapon(l).id).toBe('pistol');
    expect(activeGun(l).mag).toBe(12);
  });

  it('un paso de tiempo negativo o NaN no deja el retroceso en NaN', () => {
    const l = createLoadout();
    stepLoadout(l, IDLE, STILL, -0.004);
    stepLoadout(l, IDLE, STILL, Number.NaN);
    expect(l.recoilPitchDeg).toBe(0);
    expect(l.recoilYawDeg).toBe(0);
    tap(l, { trigger: true });
    expect(Number.isFinite(l.recoilPitchDeg) && l.recoilPitchDeg > 0).toBe(true);
    run(l, 2);
    expect(l.recoilPitchDeg).toBe(0);
  });

  it('un arma automática respeta su cadencia mientras se mantiene el clic', () => {
    const l = createLoadout();
    givePrimary(l, 'smg');
    run(l, WEAPON_SWITCH_S + 0.01);
    const events = run(l, 1, { trigger: true });
    expect(shotsIn(events)).toBe(WEAPONS.smg.fireRate);
    expect(activeGun(l).mag).toBe(30 - 12);
  });

  it('la cadencia no depende de los cuadros por segundo', () => {
    const l = createLoadout();
    givePrimary(l, 'rifle');
    run(l, WEAPON_SWITCH_S + 0.01);
    let shots = 0;
    // Cuadros irregulares entre 5 y 40 ms durante 2 s.
    for (let t = 0, i = 0; t < 2 - 1e-9; i++) {
      const dt = Math.min(2 - t, [0.005, 0.04, 0.017, 0.033][i % 4]!);
      shots += stepLoadout(l, { ...IDLE, trigger: true }, STILL, dt).shots.length;
      t += dt;
    }
    expect(shots).toBeGreaterThanOrEqual(18);
    expect(shots).toBeLessThanOrEqual(19);
  });

  it('una semiautomática dispara una vez por clic, y un clic apenas antes de tiempo sale igual', () => {
    const l = createLoadout();
    expect(shotsIn(run(l, 1, { trigger: true }))).toBe(1);
    const l2 = createLoadout();
    expect(tap(l2, { trigger: true }).shots).toHaveLength(1);
    run(l2, 1 / WEAPONS.pistol.fireRate - TRIGGER_BUFFER_S / 2 - DT);
    // Clic un poco antes de que el arma esté lista: queda guardado y sale al estar lista.
    expect(tap(l2, { trigger: true }).shots).toHaveLength(0);
    expect(shotsIn(run(l2, TRIGGER_BUFFER_S))).toBe(1);
  });

  it('al vaciar el cargador recarga sola y pasa balas de la reserva', () => {
    const l = createLoadout();
    givePrimary(l, 'shotgun');
    run(l, WEAPON_SWITCH_S + 0.01);
    for (let i = 0; i < 6; i++) {
      tap(l, { trigger: true });
      run(l, 1 / WEAPONS.shotgun.fireRate);
    }
    expect(activeGun(l).mag).toBe(0);
    expect(l.reloadS).toBeGreaterThan(0);
    run(l, WEAPONS.shotgun.reloadS);
    expect(activeGun(l).mag).toBe(6);
    expect(activeGun(l).reserve).toBe(6 * 2 - 6);
  });

  it('R recarga solo si hace falta; la pistola nunca se queda sin reserva', () => {
    const l = createLoadout();
    expect(tap(l, { reload: true }).reloadStarted).toBe(false);
    tap(l, { trigger: true });
    expect(tap(l, { reload: true }).reloadStarted).toBe(true);
    const events = run(l, WEAPONS.pistol.reloadS + DT);
    expect(events.some((e) => e.reloadFinished)).toBe(true);
    expect(activeGun(l).mag).toBe(12);
    expect(activeGun(l).reserve).toBe(0);
  });

  it('no se dispara recargando, sacando el arma ni bajo el agua', () => {
    const l = createLoadout();
    tap(l, { trigger: true });
    tap(l, { reload: true });
    expect(shotsIn(run(l, 1, { trigger: true }))).toBe(0);
    givePrimary(l, 'rifle');
    expect(shotsIn(run(l, WEAPON_SWITCH_S - 0.05, { trigger: true }))).toBe(0);
    expect(shotsIn(run(l, 0.5, { trigger: true, canFire: false }))).toBe(0);
  });

  it('cambiar de arma corta la recarga', () => {
    const l = createLoadout();
    givePrimary(l, 'rifle');
    run(l, WEAPON_SWITCH_S + 0.01);
    tap(l, { trigger: true });
    tap(l, { reload: true });
    expect(l.reloadS).toBeGreaterThan(0);
    expect(tap(l, { select: 'secondary' }).switched).toBe(true);
    expect(l.reloadS).toBe(0);
    run(l, WEAPON_SWITCH_S);
    tap(l, { select: 'primary' });
    run(l, WEAPON_SWITCH_S + 0.01);
    expect(activeGun(l).mag).toBe(29);
  });

  it('el retroceso se acumula al disparar seguido y vuelve solo al soltar', () => {
    const l = createLoadout();
    givePrimary(l, 'rifle');
    run(l, WEAPON_SWITCH_S + 0.01);
    const events = run(l, 1, { trigger: true });
    expect(l.recoilPitchDeg).toBeGreaterThan(4);
    // El primer disparo sale derecho; los siguientes, con la mira ya desviada.
    const shots = events.flatMap((e) => e.shots);
    expect(shots[0]!.recoilPitchDeg).toBe(0);
    expect(shots[5]!.recoilPitchDeg).toBeGreaterThan(0);
    // Y la dispersión crece con el bloom.
    expect(shots[8]!.spreadDeg).toBeGreaterThan(shots[0]!.spreadDeg);
    run(l, 3);
    expect(l.recoilPitchDeg).toBe(0);
    expect(l.bloomDeg).toBe(0);
  });

  it('apuntar tarda AIM_TIME_S y achica la dispersión', () => {
    const l = createLoadout();
    run(l, AIM_TIME_S / 2, { aim: true });
    expect(l.aim).toBeGreaterThan(0.3);
    expect(l.aim).toBeLessThan(0.7);
    run(l, AIM_TIME_S, { aim: true });
    expect(l.aim).toBe(1);
    const aimed = tap(l, { aim: true, trigger: true }).shots[0]!.spreadDeg;
    const l2 = createLoadout();
    const hip = tap(l2, { trigger: true }).shots[0]!.spreadDeg;
    expect(aimed).toBeLessThan(hip);
  });

  it('cada disparo tiene su semilla, para que el servidor repita la dispersión', () => {
    const l = createLoadout();
    givePrimary(l, 'smg');
    run(l, WEAPON_SWITCH_S + 0.01);
    const seeds = run(l, 0.5, { trigger: true }).flatMap((e) => e.shots.map((s) => s.seed));
    expect(seeds).toEqual(seeds.map((_, i) => i));
  });

  it('recoger un arma del piso la saca aunque ya tuviera la principal en la mano, y devuelve la que tenía', () => {
    const l = createLoadout();
    expect(equipPrimary(l, { weapon: 'rifle', mag: 10, reserve: 5 })).toBeNull();
    expect(l).toMatchObject({ active: 'primary', switchS: WEAPON_SWITCH_S });
    run(l, WEAPON_SWITCH_S + 0.01);
    tap(l, { reload: true });
    expect(l.reloadS).toBeGreaterThan(0);
    // Cambia el rifle por una escopeta: la recarga del rifle no llena la escopeta.
    const previous = equipPrimary(l, { weapon: 'shotgun', mag: 2, reserve: 0 });
    expect(previous).toEqual({ weapon: 'rifle', mag: 10, reserve: 5 });
    expect(l).toMatchObject({ active: 'primary', reloadS: 0, switchS: WEAPON_SWITCH_S });
    run(l, WEAPON_SWITCH_S + WEAPONS.rifle.reloadS);
    expect(activeGun(l)).toEqual({ weapon: 'shotgun', mag: 2, reserve: 0 });
  });

  it('la caja de munición suma a la reserva de la principal; sin principal no', () => {
    const l = createLoadout();
    expect(addReserve(l, 60)).toBe(false);
    givePrimary(l, 'smg');
    expect(addReserve(l, 60)).toBe(true);
    expect(l.primary).toEqual({ ...newGun('smg'), reserve: newGun('smg').reserve + 60 });
  });

  it('la corrección del servidor pone sus armas y vuelve a sacar la que dice', () => {
    const l = createLoadout();
    givePrimary(l, 'sniper'); // la recogida que el servidor rechazó
    correctLoadout(l, null, 'secondary');
    expect(l).toMatchObject({ primary: null, active: 'secondary', switchS: WEAPON_SWITCH_S });
    correctLoadout(l, { weapon: 'rifle', mag: 3, reserve: 0 }, 'primary');
    expect(l).toMatchObject({ primary: { weapon: 'rifle', mag: 3 }, active: 'primary', switchS: WEAPON_SWITCH_S });
    // Una principal que no hay no se puede sacar.
    correctLoadout(l, null, 'primary');
    expect(l.active).toBe('secondary');
  });
});
