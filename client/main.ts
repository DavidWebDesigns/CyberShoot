import { Color, MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import { PHYSICS_HZ, PLAYER_EYE_HEIGHT_M, PLAYER_HP, VIEW_DISTANCE_M, VOXEL_SIZE_M, WEAPON_SWITCH_S } from '@cybershoot/shared/constants';
import type { HitPart } from '@cybershoot/shared/hitscan';
import { activeGun, activeWeapon, currentSpreadDeg, type LoadoutEvents } from '@cybershoot/shared/loadout';
import { DEFAULT_MAP_ID, getMap } from '@cybershoot/shared/maps/index';
import type { PointOfInterest } from '@cybershoot/shared/maps/mapDef';
import type { MoveInput } from '@cybershoot/shared/physics';
import { ammoBoxRounds } from '@cybershoot/shared/pickup';
import { FACE_NORMALS, type CombatMessage, type LobbyMessage, type ScoreEntry, type SelfState } from '@cybershoot/shared/protocol';
import { raycastVoxels } from '@cybershoot/shared/raycast';
import { roomCodeFromHash } from '@cybershoot/shared/roomCode';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { WEAPONS, type WeaponId } from '@cybershoot/shared/weapons';
import { GameAudio } from './audio/audio';
import { FootstepTracker } from './audio/footsteps';
import { FreeCamera } from './camera/freeCamera';
import { Hud } from './hud/hud';
import { KillFeed, type FeedPlayer } from './hud/killFeed';
import { Scoreboard, type ScoreRow } from './hud/scoreboard';
import { KeyboardMouseInput, type MouseLookMode } from './input/keyboardMouse';
import { FloorDrops } from './loot/floorDrops';
import { Menu } from './menu/menu';
import type { ConnectionStatus } from './net/connection';
import { GameSession } from './net/session';
import { RemotePlayers } from './players/remotePlayers';
import { Goggles } from './player/goggles';
import { LocalPlayer } from './player/localPlayer';
import { PlayerWeapons, type ShotReport, type WeaponsOverride } from './player/weapons';
import { ActorMaterials } from './render/actorMaterial';
import { createBeacons } from './render/beacon';
import { CharacterFactory } from './render/characters';
import { DropModels } from './render/dropModels';
import { Effects } from './render/effects';
import { NightVisionPass } from './render/nightVision';
import { SceneLighting } from './render/sceneUniforms';
import { createSky } from './render/sky';
import { createSkyline } from './render/skyline';
import {
  ACTOR_LIGHT,
  AUDIO_STYLE,
  COMBAT_FEEL,
  NIGHT_THEME,
  NIGHT_VISION_THEME,
  PLAYER_DEFAULT_NEON,
  PREVIEW_STYLE,
  UNDERWATER_STYLE,
} from './render/style';
import { Viewmodel } from './render/viewmodel';
import { createWorldMaterials } from './render/worldMaterial';
import { TrainingDummies } from './training/dummies';
import { inDarkZone } from './world/darkness';
import { VoxelWorld } from './world/world';

function getElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id} en index.html`);
  return element;
}

const appEl = getElement('app');
const statusEl = getElement('server-status');
const fpsEl = getElement('fps');
const worldEl = getElement('world-stats');
const placeEl = getElement('place');
const playerEl = getElement('player');
const loadingEl = getElement('loading');
const underwaterEl = getElement('underwater');
const helpEl = getElement('help');
const netStatsEl = getElement('net-stats');
const nameTagsEl = getElement('name-tags');
underwaterEl.style.background = UNDERWATER_STYLE.color;
underwaterEl.style.opacity = String(UNDERWATER_STYLE.opacity);

// ── Render ──────────────────────────────────────────────────────────
const MAX_PIXEL_RATIO = 1.5;
const MAX_FRAME_DT_S = 0.1;
const CAMERA_FOV = 75;
const CAMERA_NEAR_M = 0.05;
const CAMERA_FAR_M = 3000;
/** Rayo de la mira para su color adaptativo (m). */
const CROSSHAIR_PROBE_M = 60;

const map = getMap(DEFAULT_MAP_ID);
const viewDistanceM = VIEW_DISTANCE_M;

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
// Se limpia a mano: el arma en primera persona se dibuja encima del mundo. Por lo mismo, las
// estadísticas de dibujo se reinician una vez por cuadro y no en cada render().
renderer.autoClear = false;
renderer.info.autoReset = false;
appEl.appendChild(renderer.domElement);

const scene = new Scene();
const camera = new PerspectiveCamera(CAMERA_FOV, window.innerWidth / window.innerHeight, CAMERA_NEAR_M, CAMERA_FAR_M);
scene.add(camera);
scene.add(createSky(NIGHT_THEME));
scene.add(createSkyline(NIGHT_THEME, { x: (map.size.x * VOXEL_SIZE_M) / 2, z: (map.size.z * VOXEL_SIZE_M) / 2 }));
const beacons = createBeacons(map.beaconSigns, NIGHT_THEME);
scene.add(beacons.root);

const lighting = new SceneLighting(NIGHT_VISION_THEME);
const materials = createWorldMaterials(NIGHT_THEME, viewDistanceM, lighting.uniforms);
const actorMaterials = new ActorMaterials(NIGHT_THEME, viewDistanceM, lighting.uniforms);
const world = new VoxelWorld(map.id, materials, viewDistanceM, (stats) => {
  console.info(
    `[world] mapa "${map.name}" generado en ${stats.buildMs.toFixed(0)} ms · luz en ${stats.lightMs.toFixed(0)} ms ` +
      `(${stats.lightSources} fuentes, ${stats.litChunks} chunks con luz) · ${stats.memoryMB.toFixed(1)} MB`,
  );
});
scene.add(world.root);

const viewmodel = new Viewmodel(actorMaterials, window.innerWidth / window.innerHeight);
const nightVisionPass = new NightVisionPass(renderer, NIGHT_VISION_THEME);
const effects = new Effects(lighting);
scene.add(effects.root);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  viewmodel.setAspect(camera.aspect);
  nightVisionPass.resize();
});

// ── Colisión: el hilo principal genera su propia copia del mapa ─────
// El worker tiene otra para la luz y las mallas. Las dos salen del mismo código y semilla,
// igual que la del servidor.
const collisionStart = performance.now();
const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
map.build(grid);
console.info(`[physics] mapa de colisión listo en ${(performance.now() - collisionStart).toFixed(0)} ms`);

// ── Jugador, armas, gafas, muñecos de prueba y cámara libre ─────────
const input = new KeyboardMouseInput(renderer.domElement);
const freeCamera = new FreeCamera(camera);
const hud = new Hud();
const audio = new GameAudio();
const killFeed = new KillFeed(getElement('kill-feed'));
const scoreboard = new Scoreboard(getElement('scoreboard'));
const localSteps = new FootstepTracker(AUDIO_STYLE.footstep.strideM, AUDIO_STYLE.landing.minFallM);
const weapons = new PlayerWeapons(grid);
const goggles = new Goggles(map, grid);
const dummies = new TrainingDummies(map, grid, actorMaterials);
scene.add(dummies.root);
/** Armas y munición en el piso: las decide el servidor (mensaje `drops`). */
const floorDrops = new FloorDrops(new DropModels(actorMaterials), map);
scene.add(floorDrops.root);

function voxelsToMeters(v: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(v.x * VOXEL_SIZE_M, v.y * VOXEL_SIZE_M, v.z * VOXEL_SIZE_M);
}

const places = map.pointsOfInterest;
let placeIndex = Math.max(
  0,
  places.findIndex((p) => p.id === new URLSearchParams(location.search).get('at')),
);
const startPoi = places[placeIndex]!;
const player = new LocalPlayer(grid, voxelsToMeters(startPoi.pos));
player.lookAt(voxelsToMeters(startPoi.lookAt));

/** 'player' = primera persona con física; 'fly' = cámara libre (solo en desarrollo, tecla F). */
let mode: 'player' | 'fly' = 'player';

function goTo(poi: PointOfInterest): void {
  if (mode === 'fly') {
    freeCamera.setPose(voxelsToMeters(poi.pos), voxelsToMeters(poi.lookAt));
  } else {
    const pos = voxelsToMeters(poi.pos);
    player.lookAt(voxelsToMeters(poi.lookAt), pos.clone().setY(pos.y + PLAYER_EYE_HEIGHT_M));
    player.teleport(pos);
  }
  placeEl.textContent = `Lugar: ${poi.label}`;
}
placeEl.textContent = `Lugar: ${startPoi.label}`;

function setMode(next: 'player' | 'fly'): void {
  if (next === mode) return;
  if (next === 'fly') {
    freeCamera.setView(player.eyePosition(new Vector3()), player.yaw, player.pitch);
  } else {
    // El jugador aparece donde estaba la cámara libre y cae al piso.
    const { yaw, pitch } = freeCamera.view;
    player.teleport(camera.position.clone(), yaw, pitch);
  }
  mode = next;
  for (const el of helpEl.querySelectorAll<HTMLElement>('[data-mode]')) el.hidden = el.dataset['mode'] !== mode;
}

// ── Disparos: efectos, daño a los muñecos y HUD ─────────────────────
// Los disparos propios se dibujan enseguida (trazadora, impacto) y van al servidor, que decide
// el daño a los demás jugadores con compensación de lag: el hitmarker llega en su respuesta
// (mensaje `hit`). Los muñecos de prueba son solo locales.
const muzzle = new Vector3();
const bulletEnd = new Vector3();
const bulletNormal = new Vector3();
/** Disparos de este cuadro, para mandarlos al servidor en orden después de los comandos. */
const frameShots: ShotReport[] = [];

function handleShot(report: ShotReport): void {
  frameShots.push(report);
  // Boca del cañón en el mundo (aproximada desde el arma en primera persona), para la trazadora y la luz.
  viewmodel.muzzleOffset(muzzle).applyQuaternion(camera.quaternion).add(camera.position);
  effects.muzzleLight(muzzle);
  // Los perdigones que pegan en el mismo blanco se suman en un solo número de daño.
  const perTarget = new Map<number, { damage: number; part: HitPart; point: Vector3 }>();
  for (const bullet of report.bullets) {
    bulletEnd.set(bullet.dx, bullet.dy, bullet.dz).multiplyScalar(bullet.distanceM).add(report.eye);
    effects.tracer(muzzle, bulletEnd, localColor);
    if (bullet.wall) {
      effects.wallImpact(bulletEnd, bulletNormal.set(bullet.wall.nx, bullet.wall.ny, bullet.wall.nz));
    } else if (bullet.target) {
      effects.bodyImpact(bulletEnd, report.eye);
      // Otro jugador (id negativo): el daño lo decide el servidor.
      if (bullet.target.id < 0) continue;
      const sum = perTarget.get(bullet.target.id);
      if (sum) {
        sum.damage += bullet.target.damage;
        if (bullet.target.part === 'head') sum.part = 'head';
      } else {
        perTarget.set(bullet.target.id, { damage: bullet.target.damage, part: bullet.target.part, point: bulletEnd.clone() });
      }
    }
  }
  for (const [id, sum] of perTarget) {
    const hit = dummies.damage(id, sum.damage, sum.part);
    if (!hit) continue;
    hud.hit(sum.part, hit.killed);
    hud.damageNumber(sum.point, sum.damage, sum.part, hit.killed);
  }
}

// ── Multijugador: personajes, sala, menú y vista previa ─────────────
const characters = await CharacterFactory.load(actorMaterials);
const remotePlayers = new RemotePlayers(characters, map, grid, nameTagsEl, {
  onFootstep: (pos, step) => audio.footstep(step, pos),
  onDeath: (feet, color) => effects.deathBurst(feet, color),
});
scene.add(remotePlayers.root);
/** Color propio (el que confirmó el servidor): trazadoras. */
let localColor = PLAYER_DEFAULT_NEON;
/** Recién entrado a la sala: se espera el primer snapshot para saber dónde apareció. */
let awaitingSpawn = false;
let spawnYaw = 0;
let resumed = false;
let localId = -1;
let lobby: LobbyMessage | null = null;
let lastSentNv = false;
/** ?at=lugar: al aparecer, ir a ese lugar del mapa (herramienta de prueba). */
const startAt = new URLSearchParams(location.search).get('at');

// ── Combate en red: vida, muerte, reaparición, kill feed y marcador ─
const ALIVE: SelfState = { hp: PLAYER_HP, dead: false, respawnS: 0, protectedS: 0 };
/** Vida y estado propios: los decide el servidor (llegan en cada snapshot). */
let self: SelfState = { ...ALIVE };
/** Llegó `respawn`: el próximo snapshot vivo trae el cuerpo nuevo. */
let respawnPending = false;
/** Nombre y color de cada jugador que pasó por la sala (el kill feed los necesita aunque se vayan). */
const names = new Map<number, FeedPlayer>();
let score: ScoreEntry[] = [];
/** Último `seq` usado por un evento de armas: el servidor los quiere en orden. */
let lastCombatSeq = 0;
/** Cámara al morir: sale de los ojos y mira a quien te eliminó. */
const deathCam = { eye: new Vector3(), to: new Vector3(), killer: 0 };
/** Altura (m sobre los pies) del número de daño al pegarle a otro jugador. */
const HIT_NUMBER_HEIGHT_M = { head: PLAYER_EYE_HEIGHT_M + 0.2, body: 1.25 } as const;
const tmpA = new Vector3();
const tmpB = new Vector3();

function alive(): boolean {
  return !self.dead && !respawnPending;
}

function playerInfo(id: number): FeedPlayer {
  return names.get(id) ?? { name: `#${id}`, color: PLAYER_DEFAULT_NEON };
}

function refreshScoreboard(): void {
  const rows: ScoreRow[] = [];
  const seen = new Set<number>();
  for (const entry of score) {
    rows.push({ ...entry, ...playerInfo(entry.id) });
    seen.add(entry.id);
  }
  // Recién entrados que todavía no están en el último `score`.
  for (const p of lobby?.players ?? []) {
    if (!seen.has(p.id)) rows.push({ id: p.id, kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, pingMs: 0, name: p.name, color: p.color });
  }
  scoreboard.set(rows, localId);
}

/** Murió (lo dijo el snapshot): estallido, la cámara se aparta y el arma desaparece. */
function onLocalDeath(): void {
  const b = player.body;
  effects.deathBurst(tmpA.set(b.x, b.y, b.z), localColor);
  hud.clearHurt();
  player.eyePosition(deathCam.eye);
  const { riseM, backM } = COMBAT_FEEL.deathCam;
  const dir = tmpB.set(Math.sin(player.yaw) * backM, riseM, Math.cos(player.yaw) * backM);
  const length = dir.length();
  dir.divideScalar(length);
  // Que la cámara no atraviese una pared al apartarse.
  const ray = { ox: deathCam.eye.x, oy: deathCam.eye.y, oz: deathCam.eye.z, dx: dir.x, dy: dir.y, dz: dir.z };
  const hit = raycastVoxels(grid, ray, length, BLOCK_OPAQUE);
  deathCam.to.copy(deathCam.eye).addScaledVector(dir, hit ? Math.max(0, hit.distanceM - 0.3) : length);
}

/** Muerto: la cámara se aparta del cuerpo y sigue a quien te eliminó (o mira el cuerpo). */
function updateDeathCam(dt: number): void {
  camera.position.lerp(deathCam.to, 1 - Math.exp(-COMBAT_FEEL.deathCam.ease * dt));
  const look = (deathCam.killer && remotePlayers.anchor(deathCam.killer, 1.2, tmpA)) || tmpA.copy(deathCam.eye).setY(deathCam.eye.y - 0.8);
  camera.lookAt(look);
}

/**
 * Recoge lo que haya al alcance en este cuadro (después de moverse, antes de las armas): un arma
 * si no hay principal y la munición, al pasar; cambiar la principal, con E. Se predice: el arma
 * pasa a la mano ya y el servidor decide al recibir el `pickup` (si no, manda `loadout`).
 * Devuelve el id pedido, o null.
 */
function pickUp(pressed: boolean, nowMs: number): number | null {
  const loadout = weapons.loadout;
  const choice = floorDrops.choose(player.body, loadout.primary !== null, pressed);
  if (!choice) return null;
  const { item, action } = choice;
  const previous = weapons.pickup(item, action);
  floorDrops.markTaken(item.id, nowMs);
  if (action === 'ammo') {
    const primary = weapons.loadout.primary;
    if (primary) hud.showHint(`+${ammoBoxRounds(primary.weapon)} BALAS DE ${WEAPONS[primary.weapon].name.toUpperCase()}`, 1.5);
  } else {
    const name = WEAPONS[item.kind as WeaponId].name.toUpperCase();
    hud.showHint(previous ? `${name} · DEJASTE ${WEAPONS[previous.weapon].name.toUpperCase()}` : `RECOGISTE ${name}`, 1.5);
  }
  return item.id;
}

/** Manda lo que hicieron las armas en este cuadro, en el orden en que pasó, con el `seq` del comando. */
function sendCombat(events: LoadoutEvents, pickupId: number | null, seqBefore: number, nowMs: number): void {
  const last = player.lastSeq;
  const send = (message: CombatMessage): void => {
    lastCombatSeq = Math.max(lastCombatSeq, message.seq);
    session.sendCombat(message);
  };
  // La recogida pasó en la posición del último comando del cuadro, antes que lo de las armas.
  if (pickupId !== null) send({ t: 'pickup', seq: Math.max(last, lastCombatSeq), id: pickupId });
  const floor = Math.max(lastCombatSeq, Math.min(seqBefore + 1, last));
  if (events.switched) send({ t: 'switchWeapon', seq: floor, slot: weapons.loadout.active });
  const tick = Math.max(0, remotePlayers.viewTick(nowMs) ?? 0);
  frameShots.forEach((report, i) => {
    // Varios disparos en un cuadro largo: cada uno con el paso de física en que salió.
    const stepsPerShot = Math.ceil(PHYSICS_HZ / report.shot.weapon.fireRate);
    send({
      t: 'fire',
      seq: Math.max(floor, lastCombatSeq, last - (frameShots.length - 1 - i) * stepsPerShot),
      tick,
      origin: [report.eye.x, report.eye.y, report.eye.z],
      yaw: report.yaw,
      pitch: report.pitch,
      weapon: report.shot.weapon.id,
      spread: report.shot.spreadDeg,
      seed: report.shot.seed,
    });
  });
  if (events.reloadStarted) send({ t: 'reload', seq: Math.max(last, lastCombatSeq) });
}

// El menú va antes que la sesión: la conexión avisa su estado apenas se crea.
const menu = new Menu({
  create: (profile) => {
    menu.setBusy('Creando la sala…');
    session.create(profile);
  },
  join: (code, profile) => {
    menu.setBusy(`Entrando a la sala ${code}…`);
    session.join(code, profile);
  },
  leave: () => {
    session.leave();
    leaveToMenu();
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    menu.show(null);
  },
});

const session = new GameSession({
  onStatus: (status) => {
    showStatus(status);
    menu.setConnection(status.state === 'open' ? '' : status.state === 'connecting' ? 'Conectando con el servidor…' : 'Sin conexión, reintentando…');
  },
  onWelcome: (welcome) => {
    localId = welcome.playerId;
    localColor = welcome.color;
    resumed = welcome.resumed;
    spawnYaw = welcome.yaw;
    awaitingSpawn = true;
    player.resetNetwork();
    remotePlayers.reset(welcome.playerId);
    // Cada conexión empieza con la pistola (el servidor hace lo mismo).
    weapons.reset();
    resetCombat();
    menu.showRoom(welcome.roomCode);
    history.replaceState(null, '', `${location.pathname}${location.search}#${welcome.roomCode}`);
    lastSentNv = false;
    if (goggles.state.on) session.sendNightVision(true);
    if (welcome.colorAdjusted) hud.showHint('TU COLOR SE AJUSTÓ: OTRO JUGADOR TENÍA UNO PARECIDO', 4);
  },
  onLobby: (message) => {
    lobby = message;
    for (const p of message.players) names.set(p.id, { name: p.name, color: p.color });
    remotePlayers.onLobby(message);
    menu.setPlayers(message.players, message.hostId, localId);
    refreshScoreboard();
  },
  onSnapshot: (snapshot, arrivedAtMs) => {
    const wasDead = self.dead;
    if (awaitingSpawn) {
      // Al volver tras un corte se conserva hacia dónde se miraba.
      player.setBody(snapshot.you, resumed ? player.yaw : spawnYaw, resumed ? player.pitch : 0);
      awaitingSpawn = false;
      if (!resumed && startAt) cybershootGoTo(startAt);
      if (snapshot.me.dead) hud.showDeath({ killer: null, cause: null, headshot: false });
    } else if (respawnPending && !snapshot.me.dead) {
      // Reapareció: el cuerpo nuevo, la pistola y nada pendiente de antes de morir.
      player.respawn(snapshot.you, spawnYaw);
      weapons.reset();
      localSteps.reset();
      hud.showDeath(null);
      hud.clearHurt();
      respawnPending = false;
    } else {
      lastCorrectionM = player.reconcile(snapshot.you, snapshot.ack);
    }
    self = snapshot.me;
    if (!wasDead && self.dead && !awaitingSpawn) onLocalDeath();
    if (wasDead && !self.dead) hud.showDeath(null);
    remotePlayers.onSnapshot(snapshot, arrivedAtMs);
  },
  onHit: (hit) => {
    const part: HitPart = hit.head ? 'head' : 'body';
    hud.hit(part, hit.killed);
    audio.hitmarker(hit.killed ? 'kill' : part);
    remotePlayers.flashHit(hit.target);
    const at = remotePlayers.anchor(hit.target, HIT_NUMBER_HEIGHT_M[part], tmpA);
    if (at) hud.damageNumber(at, hit.damage, part, hit.killed);
  },
  onHurt: (hurt) => {
    self = { ...self, hp: hurt.hp };
    hud.hurt(hurt.attacker ? { x: hurt.x, z: hurt.z } : null, hurt.damage);
    audio.hurt();
  },
  onKill: (kill) => {
    const victim = playerInfo(kill.victim);
    const killer = kill.killer ? playerInfo(kill.killer) : null;
    killFeed.add({ killer, victim, cause: kill.cause, headshot: kill.headshot, mine: kill.killer === localId || kill.victim === localId });
    if (kill.victim === localId) {
      deathCam.killer = kill.killer;
      hud.showDeath({ killer, cause: kill.cause, headshot: kill.headshot });
    } else if (kill.killer === localId) {
      hud.showHint(`ELIMINASTE A ${victim.name.toUpperCase()}${kill.headshot ? ' · HEADSHOT' : ''}`, 2);
    }
  },
  onRespawn: (respawn) => {
    spawnYaw = respawn.yaw;
    respawnPending = true;
  },
  onShot: (shot) => {
    // Otro jugador disparó: trazadoras desde su arma tal como se dibuja, e impactos.
    const color = playerInfo(shot.shooter).color;
    const from = remotePlayers.muzzle(shot.shooter, tmpA) ?? tmpA.set(...shot.from);
    effects.muzzleLight(from);
    for (const end of shot.ends) {
      bulletEnd.set(end.x, end.y, end.z);
      effects.tracer(from, bulletEnd, color);
      if (end.impact === 'wall') effects.wallImpact(bulletEnd, bulletNormal.set(...(FACE_NORMALS[end.face] ?? [0, 1, 0])));
      else if (end.impact === 'body') effects.bodyImpact(bulletEnd, from);
    }
  },
  onScore: (message) => {
    score = message.players;
    refreshScoreboard();
  },
  onDrops: (message) => {
    floorDrops.set(message.items, performance.now());
  },
  onLoadout: (message) => {
    // Una recogida que el servidor no aceptó (otro llegó antes, o ya no estaba al alcance).
    weapons.correct(message.primary, message.active);
    floorDrops.clearPending();
  },
  onError: (error) => {
    leaveToMenu();
    if (error.code === 'roomNotFound' || error.code === 'roomFull') history.replaceState(null, '', `${location.pathname}${location.search}`);
    menu.show(roomCodeFromHash(location.hash));
    menu.showError(error.message);
  },
});

/** Combate de cero: vivo, sin kill feed, sin marcador, sin pantalla de muerte. */
function resetCombat(): void {
  self = { ...ALIVE };
  respawnPending = false;
  lastCombatSeq = 0;
  deathCam.killer = 0;
  score = [];
  killFeed.clear();
  hud.clearHurt();
  hud.showDeath(null);
  localSteps.reset();
  refreshScoreboard();
}

function leaveToMenu(): void {
  awaitingSpawn = false;
  localId = -1;
  lobby = null;
  resetCombat();
  remotePlayers.clear();
  floorDrops.clear();
  if (document.pointerLockElement) document.exitPointerLock();
}

/** Abre la sala del #hash: entra directo si ya hay un nombre guardado; si no, pide nombre y color. */
function openFromHash(): void {
  const code = roomCodeFromHash(location.hash);
  const current = session.current;
  if (current.kind === 'playing' && current.code === code) return;
  const saved = menu.savedProfile();
  if (code && saved) {
    if (current.kind === 'playing') leaveToMenu();
    menu.show(code);
    menu.setBusy(`Entrando a la sala ${code}…`);
    session.join(code, saved);
  } else if (current.kind !== 'playing') {
    menu.show(code);
  }
}
window.addEventListener('hashchange', openFromHash);
openFromHash();

/** Está jugando: entró a una sala y ya sabe dónde apareció. */
function inGame(): boolean {
  return session.current.kind === 'playing' && !awaitingSpawn;
}

// Vista previa del personaje en la pantalla de nombre: se dibuja con el mismo renderer, en el
// rectángulo del menú reservado para ella.
const previewScene = new Scene();
const previewCamera = new PerspectiveCamera(28, 1, 0.1, 30);
previewCamera.position.set(0, 1.05, -4.4);
previewCamera.lookAt(0, 0.92, 0);
const previewCharacter = characters.create(menu.color);
previewScene.add(previewCharacter.root);
let previewColor = menu.color;
const savedClearColor = new Color();

function renderPreview(dt: number): void {
  const rect = menu.previewRect();
  if (!rect) return;
  if (menu.color !== previewColor) {
    previewColor = menu.color;
    previewCharacter.setColor(previewColor);
  }
  previewCharacter.update(dt, {
    yaw: elapsed * PREVIEW_STYLE.spinRadS,
    pitch: 0,
    speed: 0,
    vy: 0,
    onGround: true,
    crouching: false,
    swimming: false,
    onLadder: false,
    nightVision: false,
    light: PREVIEW_STYLE.light,
  });
  previewCamera.aspect = rect.width / rect.height;
  previewCamera.updateProjectionMatrix();
  const height = renderer.domElement.clientHeight;
  renderer.getClearColor(savedClearColor);
  const savedAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(null);
  renderer.setScissorTest(true);
  renderer.setScissor(rect.left, height - rect.bottom, rect.width, rect.height);
  renderer.setViewport(rect.left, height - rect.bottom, rect.width, rect.height);
  renderer.setClearColor(PREVIEW_STYLE.background, 1);
  renderer.clear(true, true, false);
  renderer.render(previewScene, previewCamera);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, renderer.domElement.clientWidth, height);
  renderer.setClearColor(savedClearColor, savedAlpha);
}

/** Fondo del menú: la cámara gira despacio dentro de la bodega. */
const MENU_ORBIT = { center: new Vector3(500, 7, 500), radiusX: 30, radiusZ: 20, height: 6, radS: 0.05 } as const;
function updateMenuCamera(): void {
  const t = elapsed * MENU_ORBIT.radS;
  camera.position.set(
    MENU_ORBIT.center.x + Math.cos(t) * MENU_ORBIT.radiusX,
    MENU_ORBIT.center.y + MENU_ORBIT.height,
    MENU_ORBIT.center.z + Math.sin(t) * MENU_ORBIT.radiusZ,
  );
  camera.lookAt(MENU_ORBIT.center);
}

let lastCorrectionM = 0;

function cybershootGoTo(id: string): string {
  const poi = places.find((p) => p.id === id);
  if (poi) goTo(poi);
  return poi?.label ?? `no existe "${id}"; hay: ${places.map((p) => p.id).join(', ')}`;
}

// En desarrollo: cámara libre con F, y un acceso desde la consola (y para pruebas automáticas).
let scriptedMove: Partial<MoveInput> | undefined;
const scriptedWeapons: WeaponsOverride = {};
let scriptedPickup = false;
let scriptedClicks = 0;
let scriptedNvToggle = false;
if (import.meta.env.DEV) {
  for (const el of helpEl.querySelectorAll<HTMLElement>('[data-dev]')) el.hidden = false;
  Object.assign(window, {
    cybershoot: {
      goTo: cybershootGoTo,
      /** Pone la cámara libre en (x, y, z) mirando a (tx, ty, tz), en metros. */
      setPose: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
        setMode('fly');
        freeCamera.setPose(new Vector3(x, y, z), new Vector3(tx, ty, tz));
      },
      /** Lleva al jugador a (x, y, z) en metros, mirando con yaw/pitch en grados. */
      teleport: (x: number, y: number, z: number, yawDeg = 0, pitchDeg = 0) => {
        setMode('player');
        player.teleport(new Vector3(x, y, z), (yawDeg * Math.PI) / 180, (pitchDeg * Math.PI) / 180);
      },
      /** El jugador mira hacia (x, y, z) en metros. */
      lookAt: (x: number, y: number, z: number) => player.lookAt(new Vector3(x, y, z)),
      setMode,
      /** Entrada simulada para el jugador (p. ej. { forward: 1, jump: true }); sin argumento, la quita. */
      move: (override?: Partial<MoveInput>) => {
        scriptedMove = override;
      },
      /** Gatillo y apuntar simulados: true/false, o undefined para volver al mouse. */
      trigger: (on?: boolean) => {
        scriptedWeapons.trigger = on;
      },
      aim: (on?: boolean) => {
        scriptedWeapons.aim = on;
      },
      /** `n` clics de gatillo, uno cada dos cuadros (para armas semiautomáticas). */
      click: (n = 1) => {
        scriptedClicks += n;
      },
      /** Lo que hay en el piso, de lo más cercano a lo más lejano (m). */
      drops: () => floorDrops.debugList(player.body),
      /** Aprieta E una vez (recoger o cambiar lo que haya al alcance). */
      pickup: () => {
        scriptedPickup = true;
      },
      /** Lleva al jugador al lado del drop `id` (sin id, al más cercano), mirándolo. */
      goToDrop: (id?: number) => {
        const item = id === undefined ? floorDrops.debugList(player.body)[0] : floorDrops.get(id);
        if (!item) return 'no hay drops';
        setMode('player');
        player.teleport(new Vector3(item.x + 2.5, item.y + 0.05, item.z), Math.PI / 2, -0.3);
        return `${item.kind} #${item.id} en ${item.x.toFixed(1)}, ${item.y.toFixed(1)}, ${item.z.toFixed(1)}`;
      },
      nightVision: () => {
        scriptedNvToggle = true;
      },
      hitboxes: (show = true) => dummies.setHitboxesVisible(show),
      /** Muestra el arma en primera persona de costado, para revisar el modelo. */
      inspect: (on = true) => {
        viewmodel.inspect = on;
      },
      /** Saca la pistola (1) o el arma principal (2), como las teclas. */
      select: (slot: 'primary' | 'secondary') => {
        scriptedWeapons.select = slot;
      },
      combat: () => ({
        self: { ...self, respawnPending },
        lastCombatSeq,
        weapon: activeWeapon(weapons.loadout).id,
        gun: { ...activeGun(weapons.loadout) },
        loadout: { ...weapons.loadout, primary: weapons.loadout.primary && { ...weapons.loadout.primary } },
        drops: floorDrops.count,
        nightVision: { ...goggles.state, brightness: goggles.lastBrightness, glare: goggles.glareAmount },
        dummies: dummies.debugState(),
      }),
      player: () => ({ ...player.body, yaw: player.yaw, pitch: player.pitch }),
      camera: () => ({
        mode,
        fov: camera.fov,
        position: camera.position.toArray(),
        rotation: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
        projection: camera.projectionMatrix.elements.slice(),
      }),
      stats: () => ({ fps: lastFps, ...world.streamStats(), calls: renderer.info.render.calls }),
      /** Estado de la red: sala, jugador propio, predicción y jugadores remotos. */
      net: () => ({
        session: session.current,
        ping: session.pingMs,
        awaitingSpawn,
        unconfirmed: player.unconfirmed,
        lastCorrectionM,
        lobby,
        remote: remotePlayers.debugState(),
        score,
        characters: characters.source,
      }),
    },
  });
}

// ── Bucle ───────────────────────────────────────────────────────────
const FPS_REFRESH_S = 0.5;
const FPS_LOG_S = 5;
let fpsFrames = 0;
let fpsTime = 0;
let lastFps = 0;
let logTime = 0;
let logFrames = 0;
let worstFrameMs = 0;
let elapsed = 0;
let last = performance.now();
let scriptedClickHeld = false;
let actorLight = 1;
let lastMouseLook: MouseLookMode = 'idle';
const cameraDir = new Vector3();

renderer.setAnimationLoop((now) => {
  // El primer cuadro puede traer una marca de tiempo anterior a `last` (Chrome usa la del vsync).
  const rawDt = Math.max(0, (now - last) / 1000);
  const dt = Math.min(rawDt, MAX_FRAME_DT_S);
  last = now;
  elapsed += dt;
  renderer.info.reset();

  const playing = inGame();
  const living = playing && alive();
  if (living && input.wasPressed('nextPlace')) {
    placeIndex = (placeIndex + 1) % places.length;
    goTo(places[placeIndex]!);
  }
  if (living && import.meta.env.DEV && input.wasPressed('toggleFly')) setMode(mode === 'fly' ? 'player' : 'fly');
  const mouseLook = input.mouseLook;
  if (mouseLook === 'follow' && lastMouseLook !== 'follow') hud.showHint('LA CÁMARA SIGUE AL MOUSE · ESC LA SUELTA', 2.5);
  lastMouseLook = mouseLook;

  // Clics simulados: un cuadro apretado, uno suelto.
  let clickTrigger: boolean | undefined;
  if (scriptedClicks > 0 || scriptedClickHeld) {
    clickTrigger = !scriptedClickHeld;
    if (!scriptedClickHeld) scriptedClicks--;
    scriptedClickHeld = !scriptedClickHeld;
  }

  const loadout = weapons.loadout;
  const weapon = activeWeapon(loadout);
  let shotsThisFrame = 0;
  if (!playing) {
    // Menú (o esperando aparecer): la cámara gira sola por la bodega.
    updateMenuCamera();
    if (camera.fov !== CAMERA_FOV) {
      camera.fov = CAMERA_FOV;
      camera.updateProjectionMatrix();
    }
    input.consumeLook();
  } else if (mode === 'player' && !living) {
    // Muerto: la cámara de muerte; el mouse no mueve nada.
    input.consumeLook();
    updateDeathCam(dt);
    if (camera.fov !== CAMERA_FOV) {
      camera.fov = CAMERA_FOV;
      camera.updateProjectionMatrix();
    }
  } else if (mode === 'player') {
    // Apuntar acerca la cámara (zoom) y achica el giro del mouse en la misma proporción.
    const aim = loadout.aim * loadout.aim * (3 - 2 * loadout.aim);
    const fov = MathUtils.lerp(CAMERA_FOV, weapon.aimFovDeg, aim);
    const lookScale = Math.tan(MathUtils.degToRad(fov / 2)) / Math.tan(MathUtils.degToRad(CAMERA_FOV / 2));
    const seqBefore = player.lastSeq;
    player.update(dt, input, { speedMult: weapon.moveSpeedMult, lookScale, override: scriptedMove });
    session.sendInput(player.takeCommands());
    player.applyToCamera(camera, weapons.kick);
    frameShots.length = 0;
    const pickupId = pickUp(input.wasPressed('pickup') || scriptedPickup, now);
    scriptedPickup = false;
    const events = weapons.update(dt, input, player, () => [...dummies.targets(), ...remotePlayers.targets()], handleShot, {
      ...scriptedWeapons,
      trigger: clickTrigger ?? scriptedWeapons.trigger,
    });
    if (session.current.kind === 'playing') sendCombat(events, pickupId, seqBefore, now);
    shotsThisFrame = events.shots.length;
    // Pasos propios (sin posición, más bajos que los de los demás).
    const b = player.body;
    const step = localSteps.update({
      x: b.x,
      y: b.y,
      z: b.z,
      onGround: b.onGround,
      inWater: b.inWater,
      silent: b.crouching || b.swimming || b.onLadder || player.walking,
    });
    if (step) audio.footstep(step, null);
    scriptedWeapons.select = undefined;
    player.applyToCamera(camera, weapons.kick);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  } else {
    freeCamera.update(dt, input);
    if (camera.fov !== CAMERA_FOV) {
      camera.fov = CAMERA_FOV;
      camera.updateProjectionMatrix();
    }
  }
  camera.getWorldDirection(cameraDir);
  audio.setListener(camera);
  scoreboard.show(playing && input.isDown('scoreboard'));

  // Gafas de visión nocturna y encandilamiento (los demás ven el visor verde).
  const nv = goggles.update(dt, playing && (input.wasPressed('nightVision') || scriptedNvToggle), camera.position, cameraDir);
  scriptedNvToggle = false;
  if (playing && goggles.state.on !== lastSentNv) {
    lastSentNv = goggles.state.on;
    session.sendNightVision(lastSentNv);
  }
  if (nv.denied) hud.showHint('GAFAS SIN BATERÍA');
  if (nv.depleted) hud.showHint('BATERÍA AGOTADA');
  input.endFrame();
  underwaterEl.hidden = !(playing && mode === 'player' && player.body.headUnderwater);

  dummies.update(dt, elapsed);
  remotePlayers.update(dt, now, camera);
  floorDrops.update(now, elapsed, camera.position);
  killFeed.update(dt);
  lighting.update(dt, goggles.level);
  effects.update(dt);

  // Arma en primera persona.
  const gunDef = activeWeapon(loadout);
  const scoped = gunDef.scope && loadout.aim > 0.85;
  const lightTarget = inDarkZone(map, camera.position.x, camera.position.y, camera.position.z) ? ACTOR_LIGHT.dark : ACTOR_LIGHT.lit;
  actorLight += (lightTarget - actorLight) * (1 - Math.exp(-ACTOR_LIGHT.fade * dt));
  viewmodel.update(dt, {
    weapon: gunDef.id,
    aim: loadout.aim,
    scoped,
    reload: loadout.reloadS > 0 ? 1 - loadout.reloadS / gunDef.reloadS : -1,
    draw: loadout.switchS > 0 ? 1 - loadout.switchS / WEAPON_SWITCH_S : -1,
    shots: shotsThisFrame,
    empty: activeGun(loadout).mag === 0,
    bob: player.bob,
    yaw: player.yaw,
    pitch: player.pitch,
    light: actorLight,
  });

  const gun = activeGun(loadout);
  hud.update(
    dt,
    {
      hp: self.hp,
      weaponName: gunDef.name,
      mag: gun.mag,
      magazine: gunDef.magazine,
      reserve: gunDef.infiniteReserve ? null : gun.reserve,
      reload: loadout.reloadS > 0 ? 1 - loadout.reloadS / gunDef.reloadS : -1,
      spreadDeg: currentSpreadDeg(loadout, {
        speedMS: player.horizontalSpeed,
        onGround: player.body.onGround || player.body.onLadder,
        crouching: player.body.crouching,
      }),
      fovDeg: camera.fov,
      scoped: living && mode === 'player' && scoped,
      nvLevel: goggles.level,
      nvOn: goggles.state.on,
      batteryS: goggles.state.batteryS,
      glare: goggles.glareAmount,
      brightBehindCrosshair: goggles.lookingAtLight(camera.position, cameraDir, CROSSHAIR_PROBE_M),
      respawnS: playing && !alive() ? self.respawnS : null,
      protectedS: playing ? self.protectedS : 0,
      pickup: living && mode === 'player' ? floorDrops.prompt(player.body, weapons.loadout.primary?.weapon ?? null) : null,
    },
    camera,
    dummies.labels(),
  );

  world.update(camera.position, cameraDir, elapsed);
  materials.update(elapsed);
  beacons.update(elapsed);

  // Con las gafas puestas la escena se dibuja en una textura y el pase la pone verde.
  const nvActive = goggles.level > 0;
  renderer.setRenderTarget(nvActive ? nightVisionPass.renderTarget : null);
  renderer.clear();
  renderer.render(scene, camera);
  if (living && mode === 'player') {
    renderer.clearDepth();
    renderer.render(viewmodel.scene, viewmodel.camera);
  }
  if (nvActive) nightVisionPass.composite(goggles.level, elapsed);
  renderPreview(dt);

  // FPS en el HUD y cada 5 s en la consola.
  fpsFrames++;
  fpsTime += rawDt;
  logFrames++;
  logTime += rawDt;
  worstFrameMs = Math.max(worstFrameMs, rawDt * 1000);
  if (fpsTime >= FPS_REFRESH_S) {
    lastFps = Math.round(fpsFrames / fpsTime);
    fpsEl.textContent = `FPS ${lastFps}`;
    fpsFrames = 0;
    fpsTime = 0;
    updateWorldHud();
  }
  if (logTime >= FPS_LOG_S) {
    const s = world.streamStats();
    console.info(
      `[fps] ${Math.round(logFrames / logTime)} FPS · peor cuadro ${worstFrameMs.toFixed(1)} ms · ` +
        `${s.loaded} chunks · ${(s.triangles / 1000).toFixed(0)}k triángulos · ${renderer.info.render.calls} draw calls`,
    );
    logFrames = 0;
    logTime = 0;
    worstFrameMs = 0;
  }
});

function playerStatus(): string {
  if (mode === 'fly') return 'Cámara libre';
  const b = player.body;
  const where = b.onLadder
    ? 'escalera'
    : b.headUnderwater
      ? 'bajo el agua'
      : b.swimming
        ? 'nadando'
        : b.onGround
          ? b.inWater
            ? 'en el agua'
            : 'en el suelo'
          : 'en el aire';
  return `Jugador · ${player.horizontalSpeed.toFixed(1)} m/s · ${where}${b.crouching ? ' · agachado' : ''}`;
}

function updateWorldHud(): void {
  playerEl.textContent = playerStatus();
  const current = session.current;
  netStatsEl.textContent =
    current.kind === 'playing'
      ? `Sala ${current.code} · ${remotePlayers.count + 1} jugador${remotePlayers.count ? 'es' : ''} · ` +
        `sin confirmar ${player.unconfirmed} · corrección ${(lastCorrectionM * 100).toFixed(1)} cm`
      : '';
  if (!world.ready) return;
  loadingEl.hidden = true;
  const s = world.streamStats();
  const p = camera.position;
  worldEl.textContent =
    `Chunks ${s.loaded}${s.queued + s.inFlight ? ` (+${s.queued + s.inFlight})` : ''} · ` +
    `${(s.triangles / 1000).toFixed(0)}k tri · ${renderer.info.render.calls} draws · ` +
    `x ${p.x.toFixed(0)} y ${p.y.toFixed(1)} z ${p.z.toFixed(0)} m`;
}

// ── Red ─────────────────────────────────────────────────────────────
function showStatus(status: ConnectionStatus): void {
  statusEl.dataset['state'] = status.state;
  switch (status.state) {
    case 'connecting':
      statusEl.textContent = 'Servidor: conectando…';
      break;
    case 'open':
      statusEl.textContent =
        status.pingMs === null ? 'Servidor: conectado' : `Servidor: conectado · ping ${Math.round(status.pingMs)} ms`;
      break;
    case 'closed':
      statusEl.textContent = 'Servidor: desconectado, reintentando…';
      break;
  }
}

