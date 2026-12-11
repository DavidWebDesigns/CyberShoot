import { aimDirection } from '@cybershoot/shared/combat';
import {
  BURN_S,
  FLASH_BLIND_MAX_S,
  FLASH_MIN_BLIND_S,
  FLASH_RANGE_M,
  GRENADE_MAX_LIFE_S,
  INTERFERENCE_S,
  PHYSICS_DT,
  PLAYER_CROUCH_EYE_HEIGHT_M,
  PLAYER_EYE_HEIGHT_M,
  PUDDLE_SPREAD_S,
  REVEALED_S,
  SENSOR_PULSE_INTERVAL_S,
  SENSOR_PULSES,
  SLOWED_S,
  STUN_FAR_M,
  STUN_MAX_S,
} from '@cybershoot/shared/constants';
import {
  blastCenter,
  blastExposure,
  bodySamplePoints,
  clearLine,
  cryoSpeedMult,
  flashBlindSeconds,
  fragDamage,
  launchGrenade,
  Puddle,
  shouldDetonate,
  spreadPuddle,
  stepGrenade,
  stunSeconds,
  type GrenadeBody,
  type Vec3,
} from '@cybershoot/shared/grenades';
import type { VoxelSource } from '@cybershoot/shared/physics';
import type { BlastMessage, GrenadeMessage } from '@cybershoot/shared/protocol';
import type { StatusId } from '@cybershoot/shared/status';
import { GRENADES, type GrenadeId } from '@cybershoot/shared/weapons';

// Las granadas en la sala (docs/jugador-y-armas.md → Granadas). El servidor simula cada una con
// la misma física que el cliente (shared/grenades.ts), decide cuándo y dónde explota, y aplica lo
// que hace: daño y aturdido (fragmentación), ceguera (cegadora), interferencia (EMP), ralentizado
// (criogénica), quemado (incendiaria) y revelado (sensor), revisando que no haya paredes en medio.
// El humo, el charco venenoso, el fuego del piso y los pulsos del sensor quedan como "zonas" que
// duran un rato. Todas afectan también a quien las lanzó. Las reglas de equipo (no dañar a los
// compañeros) llegan con los modos por equipos (fase 8).

/** Lo que una granada necesita saber de un jugador vivo. */
export interface GrenadeTarget {
  id: number;
  /** Centro de los pies (m). */
  x: number;
  y: number;
  z: number;
  crouching: boolean;
  yaw: number;
  pitch: number;
  nightVision: boolean;
}

/** Lo que una granada le hace a la sala (la sala decide: protegido, muerto, compañeros...). */
export interface GrenadeEffects {
  /** Daño de una explosión: `from` = el centro (para el indicador de daño). */
  damage(targetId: number, amount: number, throwerId: number, kind: GrenadeId, from: Vec3): void;
  status(targetId: number, id: StatusId, durationS: number, sourceId: number, strength: number): void;
  /** Pisa el charco venenoso o el fuego del piso este tick. */
  hazard(targetId: number, id: 'poisoned' | 'burning', sourceId: number): void;
  broadcast(message: GrenadeMessage | BlastMessage): void;
}

interface LiveGrenade {
  id: number;
  kind: GrenadeId;
  thrower: number;
  body: GrenadeBody;
  /** Pasos de física desde que la lanzaron, y en cuál se pegó (sensor). */
  steps: number;
  armedStep: number | null;
}

/** Lo que queda después de explotar: humo, charco, fuego o el sensor escaneando. */
interface Zone {
  id: number;
  kind: GrenadeId;
  thrower: number;
  at: Vec3;
  water: boolean;
  /** Cuándo empezó y cuándo se termina (s del reloj de las granadas). */
  startS: number;
  endS: number;
  /** Charco venenoso o fuego del piso. */
  puddle: Puddle | null;
  /** Sensor: pulsos ya lanzados. */
  pulses: number;
}

export class GrenadeSystem {
  private readonly live: LiveGrenade[] = [];
  private readonly zones: Zone[] = [];
  private nextId = 1;
  /** Reloj propio (s): avanza un paso de física por paso. */
  private timeS = 0;

  constructor(private readonly world: VoxelSource) {}

  /** Lanza una granada desde `origin` (los ojos) y avisa a todos. Devuelve su id. */
  throw(effects: GrenadeEffects, thrower: number, kind: GrenadeId, origin: readonly [number, number, number], yaw: number, pitch: number, soft: boolean): number {
    const grenade: LiveGrenade = { id: this.nextId++, kind, thrower, body: launchGrenade(origin, yaw, pitch, soft), steps: 0, armedStep: null };
    this.live.push(grenade);
    effects.broadcast(this.grenadeMessage(grenade));
    return grenade.id;
  }

  /** Avanza `steps` pasos de física: mueve las granadas, hace explotar las que tocan y corre las zonas. */
  update(steps: number, targets: readonly GrenadeTarget[], effects: GrenadeEffects): void {
    for (let s = 0; s < steps; s++) {
      this.timeS += PHYSICS_DT;
      for (let i = 0; i < this.live.length; i++) {
        const g = this.live[i]!;
        const def = GRENADES[g.kind];
        stepGrenade(g.body, this.world, def.sticky);
        g.steps++;
        if (def.sticky && g.body.stuck && g.armedStep === null) g.armedStep = g.steps;
        const age = g.steps * PHYSICS_DT;
        const armedAt = g.armedStep === null ? null : g.armedStep * PHYSICS_DT;
        if (shouldDetonate(def, g.body, age, armedAt) || age >= GRENADE_MAX_LIFE_S) {
          this.live.splice(i--, 1);
          this.detonate(g, targets, effects);
        }
      }
    }
    this.updateZones(targets, effects);
  }

  /** Partida nueva: sin granadas en vuelo ni zonas (los clientes limpian las suyas al empezar). */
  clear(): void {
    this.live.length = 0;
    this.zones.length = 0;
  }

  /** Para quien entra a la sala: las granadas en vuelo y las zonas que siguen activas. */
  joinMessages(): (GrenadeMessage | BlastMessage)[] {
    const messages: (GrenadeMessage | BlastMessage)[] = this.live.map((g) => this.grenadeMessage(g));
    for (const zone of this.zones) {
      if (zone.kind === 'sensor') continue; // los pulsos son instantáneos: se ven los que faltan
      messages.push(this.blastMessage(zone.id, zone.kind, zone.thrower, zone.at, 0, zone.water, this.timeS - zone.startS));
    }
    return messages;
  }

  /** Granadas en vuelo y zonas activas (pruebas). */
  get liveCount(): number {
    return this.live.length;
  }

  get zoneCount(): number {
    return this.zones.length;
  }

  /** Dónde está cada granada en vuelo (pruebas). */
  debugLive(): { id: number; kind: GrenadeId; body: GrenadeBody }[] {
    return this.live.map((g) => ({ id: g.id, kind: g.kind, body: { ...g.body } }));
  }

  // ── Explosiones ───────────────────────────────────────────────────

  private detonate(g: LiveGrenade, targets: readonly GrenadeTarget[], effects: GrenadeEffects): void {
    const def = GRENADES[g.kind];
    const at = { x: g.body.x, y: g.body.y, z: g.body.z };
    const water = g.body.inWater;
    const center = blastCenter(this.world, at);
    const zone = (endS: number, puddle: Puddle | null): void => {
      this.zones.push({ id: g.id, kind: g.kind, thrower: g.thrower, at, water, startS: this.timeS, endS, puddle, pulses: 0 });
    };

    switch (g.kind) {
      case 'frag': {
        const reach = Math.max(def.radiusM, STUN_FAR_M);
        for (const t of targets) {
          const dist = blastExposure(this.world, center, bodySamplePoints(t.x, t.y, t.z, t.crouching), reach);
          if (dist === null) continue;
          const damage = fragDamage(dist, water);
          if (damage > 0) effects.damage(t.id, damage, g.thrower, 'frag', center);
          // Aturdido si sobrevive (la sala no se lo pone a un muerto).
          const stun = stunSeconds(dist);
          if (stun > 0) effects.status(t.id, 'stunned', stun, g.thrower, stun / STUN_MAX_S);
        }
        break;
      }
      case 'flash':
        for (const t of targets) {
          const eye = { x: t.x, y: t.y + (t.crouching ? PLAYER_CROUCH_EYE_HEIGHT_M : PLAYER_EYE_HEIGHT_M), z: t.z };
          const dx = center.x - eye.x;
          const dy = center.y - eye.y;
          const dz = center.z - eye.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist >= FLASH_RANGE_M || !clearLine(this.world, center, eye)) continue;
          const [ax, ay, az] = aimDirection(t.yaw, t.pitch);
          const facing = dist > 1e-6 ? (ax * dx + ay * dy + az * dz) / dist : 1;
          const blind = flashBlindSeconds(dist, facing, t.nightVision);
          if (blind >= FLASH_MIN_BLIND_S) effects.status(t.id, 'blinded', blind, g.thrower, Math.min(1, blind / FLASH_BLIND_MAX_S));
        }
        break;
      case 'smoke':
        zone(this.timeS + def.durationS, null);
        break;
      case 'poison':
      case 'incendiary': {
        // Cae al agua: se diluye (veneno) o se apaga (fuego).
        const cells = water ? [] : spreadPuddle(this.world, at, def.radiusM);
        const diluted = cells.length === 0;
        if (g.kind === 'incendiary' && !diluted) {
          // La llamarada prende fuego a quien alcanza.
          for (const t of targets) {
            if (blastExposure(this.world, center, bodySamplePoints(t.x, t.y, t.z, t.crouching), def.radiusM) !== null) {
              effects.status(t.id, 'burning', BURN_S, g.thrower, 1);
            }
          }
        }
        effects.broadcast(this.blastMessage(g.id, g.kind, g.thrower, at, 0, diluted, 0));
        if (!diluted) zone(this.timeS + def.durationS, new Puddle(cells));
        return;
      }
      case 'emp':
        for (const t of targets) {
          if (blastExposure(this.world, center, bodySamplePoints(t.x, t.y, t.z, t.crouching), def.radiusM) !== null) {
            effects.status(t.id, 'interference', INTERFERENCE_S, g.thrower, 1);
          }
        }
        break;
      case 'sensor':
        // Ya pasó su mecha pegado: escanea ahora y luego cada SENSOR_PULSE_INTERVAL_S.
        zone(this.timeS + (SENSOR_PULSES - 1) * SENSOR_PULSE_INTERVAL_S, null);
        return; // los pulsos los avisa updateZones
      case 'cryo':
        for (const t of targets) {
          const dist = blastExposure(this.world, center, bodySamplePoints(t.x, t.y, t.z, t.crouching), def.radiusM);
          if (dist !== null) effects.status(t.id, 'slowed', SLOWED_S, g.thrower, cryoSpeedMult(dist));
        }
        break;
    }
    effects.broadcast(this.blastMessage(g.id, g.kind, g.thrower, at, 0, water, 0));
  }

  /** Charcos y fuego (quién los pisa), pulsos del sensor, y quita las zonas vencidas. */
  private updateZones(targets: readonly GrenadeTarget[], effects: GrenadeEffects): void {
    for (let i = 0; i < this.zones.length; i++) {
      const zone = this.zones[i]!;
      const elapsed = this.timeS - zone.startS;
      if (zone.puddle) {
        const def = GRENADES[zone.kind];
        const reach = def.radiusM * Math.min(1, elapsed / PUDDLE_SPREAD_S);
        const hazard = zone.kind === 'poison' ? 'poisoned' : 'burning';
        for (const t of targets) if (zone.puddle.touches(t.x, t.y, t.z, reach)) effects.hazard(t.id, hazard, zone.thrower);
      }
      if (zone.kind === 'sensor') {
        while (zone.pulses < SENSOR_PULSES && elapsed + 1e-9 >= zone.pulses * SENSOR_PULSE_INTERVAL_S) {
          this.sensorPulse(zone, targets, effects);
          zone.pulses++;
        }
      }
      const over = zone.kind === 'sensor' ? zone.pulses >= SENSOR_PULSES : this.timeS >= zone.endS;
      if (over) this.zones.splice(i--, 1);
    }
  }

  /** Un pulso del sensor: revela a todos los que están en su radio (atraviesa paredes: es un escáner). */
  private sensorPulse(zone: Zone, targets: readonly GrenadeTarget[], effects: GrenadeEffects): void {
    const radius = GRENADES.sensor.radiusM;
    for (const t of targets) {
      const points = bodySamplePoints(t.x, t.y, t.z, t.crouching);
      if (points.some((p) => Math.hypot(p.x - zone.at.x, p.y - zone.at.y, p.z - zone.at.z) <= radius)) {
        effects.status(t.id, 'revealed', REVEALED_S, zone.thrower, 1);
      }
    }
    effects.broadcast(this.blastMessage(zone.id, 'sensor', zone.thrower, zone.at, zone.pulses, zone.water, 0));
  }

  // ── Mensajes ──────────────────────────────────────────────────────

  private grenadeMessage(g: LiveGrenade): GrenadeMessage {
    return {
      t: 'grenade',
      id: g.id,
      kind: g.kind,
      thrower: g.thrower,
      ageS: g.steps * PHYSICS_DT,
      armedS: g.armedStep === null ? null : g.armedStep * PHYSICS_DT,
      body: { ...g.body },
    };
  }

  private blastMessage(id: number, kind: GrenadeId, thrower: number, at: Vec3, pulse: number, water: boolean, ageS: number): BlastMessage {
    return { t: 'blast', id, kind, thrower, x: at.x, y: at.y, z: at.z, pulse, ageS, water };
  }
}
