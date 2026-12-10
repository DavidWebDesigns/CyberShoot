import { Vector3 } from 'three';
import { fireShot, type BulletResult, type HitTarget } from '@cybershoot/shared/hitscan';
import {
  addReserve,
  correctLoadout,
  createLoadout,
  equipPrimary,
  stepLoadout,
  type Gun,
  type LoadoutEvents,
  type ShotFired,
} from '@cybershoot/shared/loadout';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { ammoBoxRounds, type FloorItem, type PickupAction } from '@cybershoot/shared/pickup';
import type { WeaponId, WeaponSlot } from '@cybershoot/shared/weapons';
import type { InputSource } from '../input/actions';
import type { LocalPlayer } from './localPlayer';

// Armas del jugador local: traduce las acciones de client/input/ a la lógica compartida
// (shared/loadout.ts) y dispara con shared/hitscan.ts desde los ojos, hacia donde apunta la
// mira con el retroceso. Cada disparo también se manda al servidor (client/main.ts), que lo
// valida y lo repite con la misma semilla: aquí solo se dibuja enseguida (trazadora, impacto).

const DEG = Math.PI / 180;

/** Un disparo ya resuelto: desde dónde salió y qué hizo cada bala. */
export interface ShotReport {
  shot: ShotFired;
  eye: Vector3;
  /** Hacia dónde apuntaba la mira con el retroceso (rad). */
  yaw: number;
  pitch: number;
  bullets: BulletResult[];
}

export interface WeaponsOverride {
  /** Gatillo y apuntar simulados (solo para pruebas en desarrollo). */
  trigger?: boolean;
  aim?: boolean;
  /** Sacar un arma (una vez). */
  select?: WeaponSlot;
  /** No se puede disparar ni apuntar: preparando una granada o usando un botiquín. */
  busy?: boolean;
  /** Dispersión extra (grados): aturdido. */
  extraSpreadDeg?: number;
}

export class PlayerWeapons {
  loadout = createLoadout();

  constructor(private readonly world: VoxelSource) {}

  /** Al reaparecer: solo la pistola, con munición llena (igual que el servidor). */
  reset(): void {
    this.loadout = createLoadout();
  }

  /**
   * Avanza un cuadro. `targets` da los blancos vivos en el momento de cada disparo, y
   * `onShot` recibe cada disparo resuelto (para aplicar el daño antes del siguiente).
   */
  update(
    dt: number,
    input: InputSource,
    player: LocalPlayer,
    targets: () => HitTarget[],
    onShot: (report: ShotReport) => void,
    override: WeaponsOverride = {},
  ): LoadoutEvents {
    const l = this.loadout;
    let select: WeaponSlot | null = null;
    if (input.wasPressed('weaponPrimary')) select = 'primary';
    if (input.wasPressed('weaponSecondary')) select = 'secondary';
    if (input.wasPressed('weaponNext') || input.wasPressed('weaponPrev')) select = l.active === 'primary' ? 'secondary' : 'primary';
    if (override.select) select = override.select;

    const body = player.body;
    const events = stepLoadout(
      l,
      {
        trigger: !override.busy && (override.trigger ?? (input.isDown('fire') || input.wasPressed('fire'))),
        aim: !override.busy && (override.aim ?? input.isDown('aim')),
        reload: input.wasPressed('reload'),
        select,
        // Bajo el agua no se dispara.
        canFire: !body.headUnderwater,
      },
      { speedMS: player.horizontalSpeed, onGround: body.onGround || body.onLadder, crouching: body.crouching, extraDeg: override.extraSpreadDeg ?? 0 },
      dt,
    );

    for (const shot of events.shots) {
      const eye = player.eyePosition(new Vector3());
      const pitch = player.pitch + shot.recoilPitchDeg * DEG;
      const yaw = player.yaw + shot.recoilYawDeg * DEG;
      const cosPitch = Math.cos(pitch);
      const ray = { ox: eye.x, oy: eye.y, oz: eye.z, dx: -Math.sin(yaw) * cosPitch, dy: Math.sin(pitch), dz: -Math.cos(yaw) * cosPitch };
      const bullets = fireShot(this.world, { ray, weapon: shot.weapon, spreadDeg: shot.spreadDeg, seed: shot.seed }, targets());
      onShot({ shot, eye, yaw, pitch, bullets });
    }
    return events;
  }

  /**
   * Recoge algo del piso (predicción: el servidor hace lo mismo al recibir el `pickup`). Un arma
   * pasa a la mano y se saca (con su tiempo de cambio); una caja suma munición a la principal.
   * Devuelve la principal que se dejó en el piso al cambiarla, o null.
   */
  pickup(item: FloorItem, action: PickupAction): Gun | null {
    const l = this.loadout;
    if (action === 'grenade' || action === 'medkit') return null; // van al inventario (client/grenades)
    if (action === 'ammo') {
      if (l.primary) addReserve(l, ammoBoxRounds(l.primary.weapon));
      return null;
    }
    return equipPrimary(l, { weapon: item.kind as WeaponId, mag: item.mag, reserve: item.reserve });
  }

  /** El servidor rechazó una recogida: las armas quedan como él las tiene. */
  correct(primary: Gun | null, active: WeaponSlot): void {
    correctLoadout(this.loadout, primary, active);
  }

  /** Desvío de la mira por el retroceso, en radianes, para la cámara. */
  get kick(): { pitch: number; yaw: number } {
    return { pitch: this.loadout.recoilPitchDeg * DEG, yaw: this.loadout.recoilYawDeg * DEG };
  }
}
