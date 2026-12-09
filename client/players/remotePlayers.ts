import { Group, Vector3, type PerspectiveCamera } from 'three';
import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import { PLAYER_CROUCH_HEIGHT_M, PLAYER_HEIGHT_M, TICK_RATE } from '@cybershoot/shared/constants';
import type { MapDef } from '@cybershoot/shared/maps/mapDef';
import type { VoxelSource } from '@cybershoot/shared/physics';
import { PlayerFlag, type LobbyMessage, type LobbyPlayer, type SnapshotMessage } from '@cybershoot/shared/protocol';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { RemoteTrack, ServerClock } from '../net/interpolation';
import type { Character, CharacterFactory } from '../render/characters';
import { ACTOR_LIGHT, NAME_TAG_STYLE } from '../render/style';
import { inDarkZone } from '../world/darkness';

// Los demás jugadores de la sala: un personaje por jugador, dibujado INTERP_DELAY_MS en el
// pasado entre los snapshots que lo rodean (client/net/interpolation.ts), animado según cómo se
// mueve, y su nombre encima (solo si se lo ve: los nombres no atraviesan paredes).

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
}

export class RemotePlayers {
  readonly root = new Group();
  private readonly avatars = new Map<number, Avatar>();
  private readonly clock = new ServerClock();
  private localId = -1;
  private readonly head = new Vector3();
  private readonly projected = new Vector3();

  constructor(
    private readonly factory: CharacterFactory,
    private readonly map: MapDef,
    private readonly grid: VoxelSource,
    private readonly tagLayer: HTMLElement,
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

  update(dt: number, nowMs: number, camera: PerspectiveCamera): void {
    const renderTick = this.clock.renderTick(nowMs);
    for (const avatar of this.avatars.values()) {
      const state = renderTick === null ? null : avatar.track.sample(renderTick);
      const stale = renderTick === null || renderTick - avatar.track.lastTick > STALE_TICKS;
      const root = avatar.character.root;
      if (!state || stale) {
        root.visible = false;
        avatar.tag.hidden = true;
        avatar.last = null;
        continue;
      }
      root.visible = true;
      root.position.set(state.x, state.y, state.z);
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
      const height = crouching ? PLAYER_CROUCH_HEIGHT_M : PLAYER_HEIGHT_M;
      const lightTarget = inDarkZone(this.map, state.x, state.y + height * 0.7, state.z) ? ACTOR_LIGHT.dark : ACTOR_LIGHT.lit;
      avatar.light += (lightTarget - avatar.light) * (1 - Math.exp(-ACTOR_LIGHT.fade * dt));
      avatar.character.update(dt, {
        yaw: state.yaw,
        pitch: state.pitch,
        speed: avatar.speed,
        vy: avatar.vy,
        onGround: (state.flags & PlayerFlag.onGround) !== 0,
        crouching,
        swimming: (state.flags & PlayerFlag.swimming) !== 0,
        onLadder: (state.flags & PlayerFlag.onLadder) !== 0,
        nightVision: (state.flags & PlayerFlag.nightVision) !== 0,
        light: avatar.light,
      });
      this.placeTag(avatar, state.x, state.y + height + NAME_TAG_STYLE.aboveHeadM, state.z, camera);
    }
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
    const tag = document.createElement('div');
    tag.className = 'name-tag';
    tag.textContent = info.name; // siempre como texto, nunca como HTML
    tag.style.color = info.color;
    tag.hidden = true;
    this.tagLayer.appendChild(tag);
    return { id: info.id, info, character, track: new RemoteTrack(), tag, last: null, speed: 0, vy: 0, light: 1 };
  }

  private removeAvatar(avatar: Avatar): void {
    avatar.character.dispose();
    avatar.tag.remove();
  }

  /** Estado para pruebas en desarrollo. */
  debugState(): { id: number; name: string; visible: boolean; x: number; y: number; z: number; speed: number }[] {
    return [...this.avatars.values()].map((a) => ({
      id: a.id,
      name: a.info.name,
      visible: a.character.root.visible,
      x: a.character.root.position.x,
      y: a.character.root.position.y,
      z: a.character.root.position.z,
      speed: a.speed,
    }));
  }
}
