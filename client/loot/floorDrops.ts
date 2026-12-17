import { Group, type Vector3 } from 'three';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import { GRENADE_MAX_CARRY, MEDKIT_MAX_CARRY } from '@cybershoot/shared/constants';
import { inPickupRange, nearestPickup, type FloorItem, type Gear, type PickupChoice } from '@cybershoot/shared/pickup';
import { GRENADES, isGrenadeId, WEAPONS, type WeaponId } from '@cybershoot/shared/weapons';
import { DropModels, type DropMesh } from '../render/dropModels';
import { DROP_STYLE } from '../render/style';
import { inDarkZone } from '../world/darkness';

// Lo que hay en el piso (docs/jugador-y-armas.md → Drops aleatorios): la lista la decide el
// servidor (mensaje `drops`, entera cada vez que cambia) y aquí solo se dibuja y se elige qué
// recoger. La recogida se predice: lo pedido deja de verse enseguida y el arma pasa a la mano; si
// el servidor la rechaza, manda las armas como las tiene (`loadout`) y el drop vuelve a verse.

/** Una recogida pedida espera a que la lista del servidor la confirme como mucho esto (ms). */
const PENDING_TIMEOUT_MS = 1500;

interface Entry {
  item: FloorItem;
  mesh: DropMesh;
  /** Lo soltó un jugador: cuándo desaparece (ms, reloj de la página). */
  expiresAtMs: number | null;
  /** Desfase de la animación, para que no giren todos juntos. */
  phase: number;
}

interface Feet {
  x: number;
  y: number;
  z: number;
}

export class FloorDrops {
  readonly root = new Group();
  private readonly entries = new Map<number, Entry>();
  /** Recogidas pedidas al servidor que todavía no confirmó: id → cuándo (ms). */
  private readonly pending = new Map<number, number>();

  constructor(
    private readonly models: DropModels,
    private readonly map: MapDef,
  ) {
    this.root.name = 'floor-drops';
  }

  /** La lista nueva del servidor: aparecen los nuevos y se van los que ya no están. */
  set(items: readonly FloorItem[], nowMs: number): void {
    const seen = new Set<number>();
    for (const item of items) {
      seen.add(item.id);
      let entry = this.entries.get(item.id);
      if (!entry) {
        const dark = inDarkZone(this.map, item.x, item.y + DROP_STYLE.floatM, item.z);
        const mesh = this.models.create(item.kind, dark);
        mesh.root.position.set(item.x, item.y, item.z);
        this.root.add(mesh.root);
        entry = { item, mesh, expiresAtMs: null, phase: (item.id * 0.618034) % 1 };
        this.entries.set(item.id, entry);
      }
      entry.item = item;
      entry.expiresAtMs = item.ttlS > 0 ? nowMs + item.ttlS * 1000 : null;
    }
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      this.root.remove(entry.mesh.root);
      this.entries.delete(id);
      this.pending.delete(id);
    }
  }

  /** Fuera de la sala: no queda nada. */
  clear(): void {
    for (const entry of this.entries.values()) this.root.remove(entry.mesh.root);
    this.entries.clear();
    this.pending.clear();
  }

  /** Se pidió recogerlo: deja de verse y no se vuelve a pedir mientras el servidor responde. */
  markTaken(id: number, nowMs: number): void {
    this.pending.set(id, nowMs);
  }

  /** El servidor rechazó una recogida: lo pedido vuelve a verse. */
  clearPending(): void {
    this.pending.clear();
  }

  /** Qué recoger en este cuadro: con E lo más cercano; si no, solo lo que se recoge al pasar. */
  choose(feet: Feet, gear: Gear, pressed: boolean): PickupChoice<FloorItem> | null {
    return nearestPickup(this.visibleItems(), feet, gear, { onlyAutomatic: !pressed, skip: new Set(this.pending.keys()) });
  }

  /**
   * Aviso para el HUD cuando hay algo al alcance que no se recoge solo, o null. `action` = se
   * recoge con la tecla `key` (en celular, con el botón RECOGER); si no, es solo una explicación.
   */
  prompt(feet: Feet, primary: WeaponId | null, gear: Gear, key = 'E'): { text: string; color: string; action: boolean } | null {
    const skip = new Set(this.pending.keys());
    const choice = nearestPickup(this.visibleItems(), feet, gear, { skip });
    // En táctil no hay tecla que nombrar: está el botón de recoger.
    const lead = key ? `${key} · ` : '';
    if (choice?.action === 'medkit') return { text: `${lead}RECOGER BOTIQUÍN`, color: DropModels.color('medkit'), action: true };
    if (choice?.action === 'swap' && primary) {
      const kind = choice.item.kind as WeaponId;
      return {
        text: `${lead}CAMBIAR ${WEAPONS[primary].name.toUpperCase()} POR ${WEAPONS[kind].name.toUpperCase()}`,
        color: DropModels.color(kind),
        action: true,
      };
    }
    for (const item of this.visibleItems()) {
      if (skip.has(item.id) || !inPickupRange(feet, item)) continue;
      if (item.kind === 'ammo' && !primary) return { text: 'MUNICIÓN · PRIMERO RECOGE UN ARMA PRINCIPAL', color: DropModels.color('ammo'), action: false };
      if (isGrenadeId(item.kind) && gear.grenades >= GRENADE_MAX_CARRY) {
        return { text: `${GRENADES[item.kind].name.toUpperCase()} · YA LLEVAS ${GRENADE_MAX_CARRY} GRANADAS`, color: DropModels.color(item.kind), action: false };
      }
      if (item.kind === 'medkit' && gear.medkits >= MEDKIT_MAX_CARRY) {
        return { text: `BOTIQUÍN · YA LLEVAS ${MEDKIT_MAX_CARRY}`, color: DropModels.color('medkit'), action: false };
      }
    }
    return null;
  }

  /** Anima (flotan, suben y bajan, giran), esconde lo pedido o lejano y hace parpadear lo que vence. */
  update(nowMs: number, elapsedS: number, camera: Vector3): void {
    for (const [id, at] of this.pending) if (nowMs - at > PENDING_TIMEOUT_MS) this.pending.delete(id);
    const far = DROP_STYLE.drawDistanceM;
    for (const entry of this.entries.values()) {
      const { item, mesh } = entry;
      const left = entry.expiresAtMs === null ? Infinity : (entry.expiresAtMs - nowMs) / 1000;
      const blinkOff = left < DROP_STYLE.blinkS && Math.sin(elapsedS * DROP_STYLE.blinkHz * 2 * Math.PI) < -0.2;
      const near = Math.hypot(item.x - camera.x, item.y - camera.y, item.z - camera.z) < far;
      mesh.root.visible = near && left > 0 && !blinkOff && !this.pending.has(item.id);
      if (!mesh.root.visible) continue;
      const t = elapsedS + entry.phase * 10;
      mesh.float.rotation.y = t * DROP_STYLE.spinRadS;
      mesh.float.position.y = DROP_STYLE.floatM + Math.sin(t * DROP_STYLE.bobHz * 2 * Math.PI) * DROP_STYLE.bobM;
    }
  }

  get count(): number {
    return this.entries.size;
  }

  /** Para la consola de desarrollo: qué hay, dónde y a qué distancia. */
  debugList(from: Feet): (FloorItem & { distM: number; pending: boolean })[] {
    return [...this.entries.values()]
      .map(({ item }) => ({ ...item, distM: Math.round(Math.hypot(item.x - from.x, item.y - from.y, item.z - from.z) * 10) / 10, pending: this.pending.has(item.id) }))
      .sort((a, b) => a.distM - b.distM);
  }

  get(id: number): FloorItem | undefined {
    return this.entries.get(id)?.item;
  }

  private visibleItems(): FloorItem[] {
    const list: FloorItem[] = [];
    for (const entry of this.entries.values()) list.push(entry.item);
    return list;
  }
}
