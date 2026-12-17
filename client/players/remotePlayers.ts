import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Vector3, type Material, type Mesh, type PerspectiveCamera } from 'three';
import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import { aimDirection } from '@cybershoot/shared/combat';
import {
  PLAYER_CROUCH_EYE_HEIGHT_M,
  PLAYER_CROUCH_HEIGHT_M,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HEIGHT_M,
  TICK_RATE,
} from '@cybershoot/shared/constants';
import { soldierHitboxes, type HitTarget } from '@cybershoot/shared/hitscan';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { PlayerFlag, type LobbyMessage, type LobbyPlayer, type SnapshotMessage } from '@cybershoot/shared/protocol';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { FootstepTracker, type StepSound } from '../audio/footsteps';
import { RemoteTrack, ServerClock } from '../net/interpolation';
import type { Character, CharacterFactory } from '../render/characters';
import { createContactShadow, placeContactShadow } from '../render/contactShadow';
import { ACTOR_LIGHT, AUDIO_STYLE, COMBAT_FEEL, NAME_TAG_STYLE, STATUS_STYLE } from '../render/style';
import { inDarkZone } from '../world/darkness';

// Los demás jugadores de la sala: un personaje por jugador, dibujado INTERP_DELAY_MS en el
// pasado entre los snapshots que lo rodean (client/net/interpolation.ts), animado según cómo se
// mueve, y su nombre encima (solo si se lo ve: los nombres no atraviesan paredes). También da
// sus hitboxes tal como se dibujan (el servidor rebobina a ese mismo momento para validar los
// disparos), sus pasos y el momento en que caen (cuando la baja llega a lo que se dibuja).
// Revelado por un sensor (el servidor solo lo marca para quien tiene derecho a verlo), se ve
// su silueta roja a través de las paredes.

/** Los blancos de jugadores van con id negativo: los positivos son los muñecos de prueba. */
export function remoteTargetId(playerId: number): number {
  return -playerId;
}
/** Boca del arma de los demás: delante de los ojos, hacia donde apuntan (m). */
const MUZZLE_FORWARD_M = 0.55;
const MUZZLE_DROP_M = 0.12;

/** Un jugador que dejó de llegar en los snapshots (salió del radio de interés) se esconde tras esto. */
const STALE_TICKS = TICK_RATE / 2;
/** Si vuelve a llegar después de un hueco así, su historial empieza de nuevo (no se desliza). */
const GAP_TICKS = TICK_RATE;
/** Suavizado de la velocidad medida para la animación (1/s). */
const SPEED_SMOOTHING = 12;

interface Avatar {
  id: number;
  info: LobbyPlayer;
  character: Character;
  track: RemoteTrack;
  tag: HTMLElement;
  last: Vector3 | null;
  speed: number;
  vy: number;
  light: number;
  steps: FootstepTracker;
  /** Pose dibujada este cuadro (null = no se ve o está muerto). */
  pose: { x: number; y: number; z: number; yaw: number; pitch: number; crouching: boolean } | null;
  /** Lo dibujado ya estaba muerto (para saber cuándo cae). */
  dead: boolean;
  hitFlashS: number;
  /** Silueta roja que se ve a través de las paredes (revelado por un sensor). */
  ghost: LineSegments;
  /** Mancha oscura en el piso bajo los pies (gráficos en Media y Alta). */
  shadow: Mesh;
}

// Silueta del revelado: cuerpo y cabeza en cajas de contorno, sin prueba de profundidad.
const GHOST_BODY = new EdgesGeometry(new BoxGeometry(0.62, 1.35, 0.38).translate(0, 0.72, 0));
const GHOST_MATERIAL = new LineBasicMaterial({ color: STATUS_STYLE.revealed, depthTest: false, depthWrite: false, transparent: true });

export interface RemoteEvents {
  /** Un paso de otro jugador, en sus pies. */
  onFootstep(pos: Vector3, step: StepSound): void;
  /** Lo que se dibuja de otro jugador acaba de morir (estallido del color de sus neones). */
  onDeath(feet: Vector3, color: string): void;
  /** Cada cuadro, para sus efectos de estado (brasas, hielo, curándose): `flags` del snapshot. */
  onAura(feet: Vector3, flags: number, dt: number): void;
}

export class RemotePlayers {
  readonly root = new Group();
  /** Sombra de contacto bajo los pies (gráficos en Media y Alta). */
  shadows = true;
  private readonly avatars = new Map<number, Avatar>();
  private readonly clock = new ServerClock();
  private localId = -1;
  private elapsedS = 0;
  private readonly head = new Vector3();
  private readonly projected = new Vector3();
  private readonly feet = new Vector3();

  constructor(
    private readonly factory: CharacterFactory,
    private readonly map: MapDef,
    private readonly grid: VoxelSource,
    private readonly tagLayer: HTMLElement,
    private readonly events: RemoteEvents,
  ) {
    this.root.name = 'remote-players';
  }

  /** Entró a una sala como `playerId`: empieza de cero. */
  reset(playerId: number): void {
    this.clear();
    this.localId = playerId;
    this.clock.reset();
  }

  clear(): void {
    for (const avatar of this.avatars.values()) this.removeAvatar(avatar);
    this.avatars.clear();
  }

  get count(): number {
    return this.avatars.size;
  }

  onLobby(lobby: LobbyMessage): void {
    const present = new Set<number>();
    for (const info of lobby.players) {
      if (info.id === this.localId) continue;
      present.add(info.id);
      const avatar = this.avatars.get(info.id);
      if (!avatar) this.avatars.set(info.id, this.createAvatar(info));
      else if (avatar.info.color !== info.color || avatar.info.name !== info.name) {
        avatar.info = info;
        avatar.character.setColor(info.color);
        avatar.tag.textContent = info.name;
        avatar.tag.style.color = info.color;
      }
    }
    for (const [id, avatar] of this.avatars) {
      if (present.has(id)) continue;
      this.removeAvatar(avatar);
      this.avatars.delete(id);
    }
  }

  onSnapshot(snapshot: SnapshotMessage, arrivedAtMs: number): void {
    this.clock.onSnapshot(snapshot.tick, arrivedAtMs);
    for (const state of snapshot.players) {
      const avatar = this.avatars.get(state.id);
      if (!avatar) continue; // todavía no llegó su lobby
      if (snapshot.tick - avatar.track.lastTick > GAP_TICKS) avatar.track = new RemoteTrack();
      avatar.track.push(snapshot.tick, state);
    }
  }

  /** Tick del servidor (con decimales) que se está dibujando: va en cada disparo propio. */
  viewTick(nowMs: number): number | null {
    return this.clock.renderTick(nowMs);
  }

  update(dt: number, nowMs: number, camera: PerspectiveCamera): void {
    this.elapsedS += dt;
    const renderTick = this.clock.renderTick(nowMs);
    for (const avatar of this.avatars.values()) {
      const state = renderTick === null ? null : avatar.track.sample(renderTick);
      const stale = renderTick === null || renderTick - avatar.track.lastTick > STALE_TICKS;
      const root = avatar.character.root;
      avatar.pose = null;
      avatar.ghost.visible = false;
      avatar.shadow.visible = false;
      if (!state || stale) {
        root.visible = false;
        avatar.tag.hidden = true;
        avatar.last = null;
        avatar.steps.reset();
        continue;
      }
      const dead = (state.flags & PlayerFlag.dead) !== 0;
      if (dead) {
        // Cae justo cuando la baja llega a lo que se dibuja (INTERP_DELAY_MS después del servidor).
        if (!avatar.dead && root.visible) this.events.onDeath(this.feet.set(state.x, state.y, state.z), avatar.info.color);
        avatar.dead = true;
        root.visible = false;
        avatar.tag.hidden = true;
        avatar.last = null;
        avatar.steps.reset();
        continue;
      }
      avatar.dead = false;
      root.visible = true;
      root.position.set(state.x, state.y, state.z);
      if (this.shadows) placeContactShadow(avatar.shadow, this.grid, state.x, state.y, state.z);
      if ((state.flags & PlayerFlag.revealed) !== 0) {
        avatar.ghost.visible = true;
        avatar.ghost.position.set(state.x, state.y, state.z);
        avatar.ghost.rotation.y = state.yaw;
        avatar.ghost.scale.y = (state.flags & PlayerFlag.crouching) !== 0 ? PLAYER_CROUCH_HEIGHT_M / PLAYER_HEIGHT_M : 1;
        GHOST_MATERIAL.opacity = 0.6 + 0.4 * Math.sin(this.elapsedS * 8);
      }
      this.events.onAura(this.feet.set(state.x, state.y, state.z), state.flags, dt);
      // Velocidad medida entre cuadros (para el paso de la animación).
      if (avatar.last && dt > 0) {
        const horizontal = Math.hypot(state.x - avatar.last.x, state.z - avatar.last.z) / dt;
        const vertical = (state.y - avatar.last.y) / dt;
        const k = 1 - Math.exp(-SPEED_SMOOTHING * dt);
        avatar.speed += (horizontal - avatar.speed) * k;
        avatar.vy += (vertical - avatar.vy) * k;
      }
      avatar.last = (avatar.last ?? new Vector3()).set(state.x, state.y, state.z);
      const crouching = (state.flags & PlayerFlag.crouching) !== 0;
      const onGround = (state.flags & PlayerFlag.onGround) !== 0;
      const swimming = (state.flags & PlayerFlag.swimming) !== 0;
      const onLadder = (state.flags & PlayerFlag.onLadder) !== 0;
      avatar.pose = { x: state.x, y: state.y, z: state.z, yaw: state.yaw, pitch: state.pitch, crouching };
      const height = crouching ? PLAYER_CROUCH_HEIGHT_M : PLAYER_HEIGHT_M;

      // Pasos: caminar con Shift, agacharse, nadar o trepar no hace ruido.
      const step = avatar.steps.update({
        x: state.x,
        y: state.y,
        z: state.z,
        onGround,
        inWater: (state.flags & PlayerFlag.inWater) !== 0,
        silent: crouching || swimming || onLadder || (state.flags & PlayerFlag.walking) !== 0,
      });
      if (step) this.events.onFootstep(this.feet.set(state.x, state.y, state.z), step);

      // Destello al recibir un disparo propio; brillo que late mientras está protegido.
      avatar.hitFlashS = Math.max(0, avatar.hitFlashS - dt);
      let glow = avatar.hitFlashS / COMBAT_FEEL.hitFlashS;
      if ((state.flags & PlayerFlag.protected) !== 0) {
        const { min, max } = COMBAT_FEEL.protectedGlow;
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsedS * COMBAT_FEEL.protectedPulseHz * Math.PI * 2);
        glow = Math.max(glow, min + (max - min) * pulse);
      }
      avatar.character.setHit(glow);
      const lightTarget = inDarkZone(this.map, state.x, state.y + height * 0.7, state.z) ? ACTOR_LIGHT.dark : ACTOR_LIGHT.lit;
      avatar.light += (lightTarget - avatar.light) * (1 - Math.exp(-ACTOR_LIGHT.fade * dt));
      avatar.character.update(dt, {
        yaw: state.yaw,
        pitch: state.pitch,
        speed: avatar.speed,
        vy: avatar.vy,
        onGround,
        crouching,
        swimming,
        onLadder,
        nightVision: (state.flags & PlayerFlag.nightVision) !== 0,
        light: avatar.light,
      });
      this.placeTag(avatar, state.x, state.y + height + NAME_TAG_STYLE.aboveHeadM, state.z, camera);
    }
  }

  /** Hitboxes de los jugadores tal como se dibujan ahora, para la predicción del disparo propio. */
  targets(): HitTarget[] {
    const targets: HitTarget[] = [];
    for (const avatar of this.avatars.values()) {
      const p = avatar.pose;
      if (!p) continue;
      targets.push({ id: remoteTargetId(avatar.id), ...soldierHitboxes(p.x, p.y, p.z, p.yaw, p.crouching) });
    }
    return targets;
  }

  /** Pose de un jugador tal como se dibuja ahora: pies (m), hacia dónde mira y si está agachado (null si no se ve o está muerto). */
  pose(playerId: number): Readonly<{ x: number; y: number; z: number; yaw: number; pitch: number; crouching: boolean }> | null {
    return this.avatars.get(playerId)?.pose ?? null;
  }

  /** Punto a `heightM` sobre los pies de un jugador tal como se dibuja (null si no se ve). */
  anchor(playerId: number, heightM: number, out: Vector3): Vector3 | null {
    const p = this.avatars.get(playerId)?.pose;
    return p ? out.set(p.x, p.y + heightM, p.z) : null;
  }

  /** Boca del arma de un jugador tal como se dibuja (para su trazadora); null si no se ve. */
  muzzle(playerId: number, out: Vector3): Vector3 | null {
    const p = this.avatars.get(playerId)?.pose;
    if (!p) return null;
    const [dx, dy, dz] = aimDirection(p.yaw, p.pitch);
    const eye = p.crouching ? PLAYER_CROUCH_EYE_HEIGHT_M : PLAYER_EYE_HEIGHT_M;
    return out.set(p.x + dx * MUZZLE_FORWARD_M, p.y + eye - MUZZLE_DROP_M + dy * MUZZLE_FORWARD_M, p.z + dz * MUZZLE_FORWARD_M);
  }

  /** Un disparo propio le pegó (lo confirmó el servidor): destello blanco. */
  flashHit(playerId: number): void {
    const avatar = this.avatars.get(playerId);
    if (avatar) avatar.hitFlashS = COMBAT_FEEL.hitFlashS;
  }

  /** Nombre sobre la cabeza: solo cerca, delante de la cámara y sin paredes en medio. */
  private placeTag(avatar: Avatar, x: number, y: number, z: number, camera: PerspectiveCamera): void {
    const tag = avatar.tag;
    this.head.set(x, y, z);
    const distance = camera.position.distanceTo(this.head);
    this.projected.copy(this.head).project(camera);
    let visible = distance < NAME_TAG_STYLE.maxDistanceM && this.projected.z < 1 && Math.abs(this.projected.x) < 1.1 && Math.abs(this.projected.y) < 1.1;
    if (visible && distance > 0.5) {
      const p = camera.position;
      const ray = { ox: p.x, oy: p.y, oz: p.z, dx: (x - p.x) / distance, dy: (y - p.y) / distance, dz: (z - p.z) / distance };
      visible = raycastVoxels(this.grid, ray, distance, BLOCK_OPAQUE) === null;
    }
    tag.hidden = !visible;
    if (!visible) return;
    const sx = ((this.projected.x + 1) / 2) * window.innerWidth;
    const sy = ((1 - this.projected.y) / 2) * window.innerHeight;
    tag.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
  }

  private createAvatar(info: LobbyPlayer): Avatar {
    const character = this.factory.create(info.color);
    character.root.visible = false;
    this.root.add(character.root);
    const ghost = new LineSegments(GHOST_BODY, GHOST_MATERIAL);
    ghost.visible = false;
    ghost.renderOrder = 10;
    ghost.frustumCulled = false;
    this.root.add(ghost);
    const shadow = createContactShadow();
    this.root.add(shadow);
    const tag = document.createElement('div');
    tag.className = 'name-tag';
    tag.textContent = info.name; // siempre como texto, nunca como HTML
    tag.style.color = info.color;
    tag.hidden = true;
    this.tagLayer.appendChild(tag);
    return {
      id: info.id,
      info,
      character,
      track: new RemoteTrack(),
      tag,
      last: null,
      speed: 0,
      vy: 0,
      light: 1,
      steps: new FootstepTracker(AUDIO_STYLE.footstep.strideM, AUDIO_STYLE.landing.minFallM),
      pose: null,
      dead: false,
      hitFlashS: 0,
      ghost,
      shadow,
    };
  }

  private removeAvatar(avatar: Avatar): void {
    this.root.remove(avatar.ghost, avatar.shadow);
    (avatar.shadow.material as Material).dispose();
    avatar.character.dispose();
    avatar.tag.remove();
  }

  /** Estado para pruebas en desarrollo. */
  debugState(): { id: number; name: string; visible: boolean; dead: boolean; x: number; y: number; z: number; speed: number }[] {
    return [...this.avatars.values()].map((a) => ({
      id: a.id,
      name: a.info.name,
      visible: a.character.root.visible,
      dead: a.dead,
      x: a.character.root.position.x,
      y: a.character.root.position.y,
      z: a.character.root.position.z,
      speed: a.speed,
    }));
  }
}
