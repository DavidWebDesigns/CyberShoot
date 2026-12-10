import { GRENADE_THROW_COOLDOWN_S, MEDKIT_USE_S, PLAYER_HP } from '@cybershoot/shared/constants';
import type { SelfState, StatusView } from '@cybershoot/shared/protocol';
import { STATUSES } from '@cybershoot/shared/status';
import { GRENADE_IDS, type GrenadeId } from '@cybershoot/shared/weapons';

// Granadas y botiquines del jugador local (docs/jugador-y-armas.md → Granadas y Botiquines). El
// inventario lo decide el servidor y llega en cada snapshot; lanzar, recoger y empezar a usar un
// botiquín se predicen aquí para que el HUD responda enseguida, y el snapshot vuelve a mandar
// cuando el servidor ya procesó lo predicho. También lleva el tipo elegido (G) y si se está
// preparando un lanzamiento (mantener Q).

/** Pasos de física de margen después de lo predicho antes de volver a creerle al snapshot. */
const SYNC_MARGIN_STEPS = 6;

export interface GearInput {
  /** Q apretada. */
  hold: boolean;
  /** Se apretó G. */
  cycle: boolean;
}

export class LocalGear {
  grenades: GrenadeId[] = [];
  medkits = 0;
  /** Tipo elegido para lanzar (null = no hay granadas). */
  selected: GrenadeId | null = null;
  /** Manteniendo Q: se ve el arco. */
  preparing = false;
  /** Usando un botiquín: segundos que faltan (predicho, y luego lo que dice el servidor). */
  healingS = 0;
  private cooldownS = 0;
  /** `seq` del comando de lo último que se predijo: hasta que el servidor lo procese, manda lo local. */
  private pendingSeq = -Infinity;

  /** Al entrar, al reaparecer o al salir: sin nada. */
  reset(): void {
    this.grenades = [];
    this.medkits = 0;
    this.selected = null;
    this.preparing = false;
    this.healingS = 0;
    this.cooldownS = 0;
    this.pendingSeq = -Infinity;
  }

  /** Lo que dice el servidor en el snapshot (si ya procesó lo que se predijo). */
  sync(me: SelfState, ack: number): void {
    if (ack < this.pendingSeq + SYNC_MARGIN_STEPS) return;
    this.grenades = [...me.grenades];
    this.medkits = me.medkits;
    this.healingS = me.healingS;
    this.fixSelection();
  }

  /** Un cuadro: G cambia el tipo; mantener Q prepara y soltarla lanza (devuelve el tipo). */
  update(dt: number, input: GearInput, canThrow: boolean): GrenadeId | null {
    this.cooldownS = Math.max(0, this.cooldownS - dt);
    this.healingS = Math.max(0, this.healingS - dt);
    this.fixSelection();
    if (input.cycle) this.cycle();
    if (!canThrow || this.selected === null) {
      this.preparing = false;
      return null;
    }
    if (input.hold && !this.preparing && this.cooldownS <= 0 && this.healingS <= 0) this.preparing = true;
    if (!input.hold && this.preparing) {
      this.preparing = false;
      return this.selected;
    }
    return null;
  }

  /** Siguiente tipo de los que lleva (en el orden de la tabla de granadas). */
  cycle(): void {
    const kinds = GRENADE_IDS.filter((k) => this.grenades.includes(k));
    if (kinds.length === 0) return;
    const i = this.selected === null ? -1 : kinds.indexOf(this.selected);
    this.selected = kinds[(i + 1) % kinds.length]!;
  }

  predictThrow(kind: GrenadeId, seq: number): void {
    const i = this.grenades.indexOf(kind);
    if (i >= 0) this.grenades.splice(i, 1);
    this.cooldownS = GRENADE_THROW_COOLDOWN_S;
    this.pendingSeq = seq;
    this.fixSelection();
  }

  predictPickup(kind: GrenadeId | 'medkit', seq: number): void {
    if (kind === 'medkit') this.medkits++;
    else this.grenades.push(kind);
    this.pendingSeq = seq;
    this.fixSelection();
  }

  /** ¿Sirve usar un botiquín ahora? (tiene uno, no lo está usando, y está herido o con algún estado curable). */
  canUseMedkit(hp: number, status: readonly StatusView[]): boolean {
    return this.medkits > 0 && this.healingS <= 0 && (hp < PLAYER_HP || status.some((s) => STATUSES[s.id].curable));
  }

  predictMedkit(seq: number): void {
    this.healingS = MEDKIT_USE_S;
    this.preparing = false;
    this.pendingSeq = seq;
  }

  /** Un golpe interrumpe el botiquín (el servidor hace lo mismo y no lo gasta). */
  interruptHeal(): void {
    this.healingS = 0;
  }

  get healing(): boolean {
    return this.healingS > 0;
  }

  /** Puede lanzar ya (pasó la espera entre granadas y no está usando un botiquín). */
  get ready(): boolean {
    return this.cooldownS <= 0 && this.healingS <= 0;
  }

  private fixSelection(): void {
    if (this.selected === null || !this.grenades.includes(this.selected)) this.selected = this.grenades[0] ?? null;
  }
}
