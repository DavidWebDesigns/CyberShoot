import { Color, MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { BLOCK_OPAQUE } from '@cybershoot/shared/blocks';
import { aimDirection } from '@cybershoot/shared/combat';
import {
  AIM_ASSIST_RANGE_M,
  BOTS_MAX,
  HILL_WARNING_S,
  MEDKIT_MOVE_MULT,
  PHYSICS_HZ,
  PLAYER_CROUCH_EYE_HEIGHT_M,
  PLAYER_EYE_HEIGHT_M,
  PLAYER_HP,
  ROYALE_MAX_PLAYERS,
  STUN_SPREAD_DEG,
  VOXEL_SIZE_M,
  WEAPON_SWITCH_S,
} from '@cybershoot/shared/constants';
import { launchGrenade } from '@cybershoot/shared/grenades';
import { hillCenter, hillPoints, insideHill } from '@cybershoot/shared/hill';
import type { HitPart } from '@cybershoot/shared/hitscan';
import { activeGun, activeWeapon, currentSpreadDeg, type LoadoutEvents } from '@cybershoot/shared/loadout';
import { DEFAULT_MAP_ID, getMap } from '@cybershoot/shared/maps/index';
import type { Box3, PointOfInterest } from '@cybershoot/shared/maps/mapDef';
import { MODES, type ModeId, type TeamId } from '@cybershoot/shared/modes';
import type { MoveInput } from '@cybershoot/shared/physics';
import { ammoBoxRounds, type Gear } from '@cybershoot/shared/pickup';
import { BoundedWorld } from '@cybershoot/shared/playArea';
import {
  FACE_NORMALS,
  PlayerFlag,
  type CombatMessage,
  type HillState,
  type LobbyMessage,
  type LobbyPlayer,
  type ScoreEntry,
  type SelfState,
} from '@cybershoot/shared/protocol';
import { raycastVoxels, type Ray } from '@cybershoot/shared/raycast';
import { roomCodeFromHash } from '@cybershoot/shared/roomCode';
import { findStatus, statusSpeedMult } from '@cybershoot/shared/status';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { GRENADES, isGrenadeId, WEAPONS, type GrenadeId, type WeaponId } from '@cybershoot/shared/weapons';
import { GameAudio } from './audio/audio';
import { FootstepTracker } from './audio/footsteps';
import { FreeCamera } from './camera/freeCamera';
import { readDeviceSignals, resolveDevice, type DeviceKind } from './device/device';
import { blockPinchZoom, enterFullscreen, mobileFov, showIosTipOnce, wireFullscreen } from './device/screen';
import { LocalGear } from './grenades/gear';
import { GrenadeView } from './grenades/grenadeView';
import { HillHud, hillMoveInS, type HillHolderLabel } from './hud/hillHud';
import { Hud } from './hud/hud';
import { causeLabel, FEED_MOBILE, FEED_PC, KillFeed, type FeedPlayer } from './hud/killFeed';
import { MatchEndScreen } from './hud/matchEnd';
import { MatchHud, matchSecondsLeft, type MatchHudData, type MatchState, type SideLabel } from './hud/matchHud';
import { Minimap, type MinimapPoint, type MinimapView } from './hud/minimap';
import { RoundHud } from './hud/roundHud';
import { liveZoneCircle, ZoneHud } from './hud/zoneHud';
import { Scoreboard, sortScore, type ScoreRow } from './hud/scoreboard';
import { StatusHud } from './hud/statusHud';
import { aimSlowdown, onTarget } from './input/aimAssist';
import { CombinedInput } from './input/combinedInput';
import { KeyboardMouseInput, type MouseLookMode } from './input/keyboardMouse';
import { TouchInput } from './input/touch';
import { FloorDrops } from './loot/floorDrops';
import { Menu } from './menu/menu';
import { PauseMenu } from './menu/pause';
import type { ConnectionStatus } from './net/connection';
import { GameSession } from './net/session';
import { RemotePlayers, remoteTargetId } from './players/remotePlayers';
import { Goggles } from './player/goggles';
import { LocalPlayer } from './player/localPlayer';
import { PlayerWeapons, type ShotReport, type WeaponsOverride } from './player/weapons';
import { ActorMaterials } from './render/actorMaterial';
import { createBeacons } from './render/beacon';
import { HillZoneView } from './render/hillZone';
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
  GRAPHICS_PRESETS,
  GRENADE_STYLE,
  HILL_STYLE,
  HUD_STYLE,
  NIGHT_THEME,
  NIGHT_VISION_THEME,
  PLAYER_DEFAULT_NEON,
  PREVIEW_STYLE,
  STATUS_STYLE,
  TEAM_COLORS,
  TEAM_NAMES,
  UNDERWATER_STYLE,
  setColorblindTeams,
  type GraphicsPreset,
} from './render/style';
import { Viewmodel } from './render/viewmodel';
import { createWorldMaterials } from './render/worldMaterial';
import { ZoneView } from './render/zoneView';
import { codeLabel, keyTable, type RemappableAction } from './settings/keys';
import { settings, type Settings } from './settings/settings';
import { SettingsMenu } from './settings/settingsMenu';
import { TrainingDummies } from './training/dummies';
import { inDarkZone } from './world/darkness';
import { PlayAreaWalls } from './world/playAreaWalls';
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

// ── Dispositivo y calidad (docs/hud-movil-ajustes.md) ───────────────
/** PC o móvil: se detecta solo y se puede forzar en Ajustes → Dispositivo. */
let device: DeviceKind = resolveDevice(settings.current.device, readDeviceSignals());

/** Calidad elegida en Ajustes; en Automática, Baja en el celular y Alta en el PC. */
function graphicsPreset(): GraphicsPreset {
  const choice = settings.current.quality;
  return GRAPHICS_PRESETS[choice === 'auto' ? (device === 'mobile' ? 'low' : 'high') : choice];
}

// ── Render ──────────────────────────────────────────────────────────
const MAX_PIXEL_RATIO = 1.5;
const MAX_FRAME_DT_S = 0.1;
/** Campo de visión sin apuntar (Ajustes → Gráficos). */
let baseFov = settings.current.fovDeg;
const CAMERA_NEAR_M = 0.05;
const CAMERA_FAR_M = 3000;
/** Rayo de la mira para su color adaptativo (m). */
const CROSSHAIR_PROBE_M = 60;

const map = getMap(DEFAULT_MAP_ID);
const viewDistanceM = graphicsPreset().viewDistanceM;

/** Resolución interna: la de la pantalla con un tope, por la fracción de la calidad elegida. */
function pixelRatio(): number {
  return Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * graphicsPreset().resolution;
}

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(pixelRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
// Se limpia a mano: el arma en primera persona se dibuja encima del mundo. Por lo mismo, las
// estadísticas de dibujo se reinician una vez por cuadro y no en cada render().
renderer.autoClear = false;
renderer.info.autoReset = false;
appEl.appendChild(renderer.domElement);

const scene = new Scene();
const camera = new PerspectiveCamera(baseFov, window.innerWidth / window.innerHeight, CAMERA_NEAR_M, CAMERA_FAR_M);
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

/** El lienzo sigue al tamaño de la página: cambia al girar el teléfono o al esconderse las barras. */
function fitScreen(): void {
  const width = appEl.clientWidth;
  const height = appEl.clientHeight;
  if (width === 0 || height === 0) return;
  camera.aspect = width / height;
  baseFov = pickBaseFov();
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  viewmodel.setAspect(camera.aspect);
  nightVisionPass.resize();
}
/** El campo de visión elegido en Ajustes, acomodado a las pantallas anchas de los celulares. */
function pickBaseFov(): number {
  const fov = settings.current.fovDeg;
  return device === 'mobile' ? mobileFov(fov, camera.aspect) : fov;
}
new ResizeObserver(fitScreen).observe(appEl);

// ── Colisión: el hilo principal genera su propia copia del mapa ─────
// El worker tiene otra para la luz y las mallas. Las dos salen del mismo código y semilla,
// igual que la del servidor.
const collisionStart = performance.now();
const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
map.build(grid);
console.info(`[physics] mapa de colisión listo en ${(performance.now() - collisionStart).toFixed(0)} ms`);
/**
 * El mapa tal como lo ve el jugador en la sala: en los modos con área jugable (Deathmatch: el
 * núcleo de la bodega) afuera es una pared, igual que en el servidor (shared/playArea.ts). Las
 * gafas y los muñecos siguen usando el mapa entero.
 */
const playWorld = new BoundedWorld(grid);
const playAreaWalls = new PlayAreaWalls(grid);
scene.add(playAreaWalls.root);
/** Rey de la Colina: la zona activa y, durante el aviso, la siguiente (docs/modos.md). */
const hillZones = map.hillZones ?? [];
const hillView = new HillZoneView(grid);
const nextHillView = new HillZoneView(grid);
scene.add(hillView.root, nextHillView.root);
/** Último en pie: la pared de escaneo de la zona que se cierra y el borde del próximo círculo. */
const zoneView = new ZoneView();
scene.add(zoneView.root);

// ── Jugador, armas, gafas, muñecos de prueba y cámara libre ─────────
const keyboard = new KeyboardMouseInput(renderer.domElement);
const touch = new TouchInput(getElement('touch'), {
  openMenu: () => openPause(),
  emotes: () => hud.showHint('GESTOS · PRÓXIMAMENTE', 1.5),
  map: () => (minimap.open = !minimap.open),
  grenadeTap: () => {
    if (new Set(gear.grenades).size < 2) hud.showHint(gear.grenades.length > 0 ? 'MANTÉN LA GRANADA PARA LANZARLA' : 'NO TIENES GRANADAS', 1.5);
  },
});
/** Lo que lee el juego: teclado + mouse y táctil juntos (docs/hud-movil-ajustes.md). */
const input = new CombinedInput([keyboard, touch]);
const minimap = new Minimap(getElement('minimap'), grid, map.spawns[0]!.pos.y);
const freeCamera = new FreeCamera(camera);
const hud = new Hud();
const audio = new GameAudio();
const killFeed = new KillFeed(getElement('kill-feed'));
const scoreboard = new Scoreboard(getElement('scoreboard'));
const localSteps = new FootstepTracker(AUDIO_STYLE.footstep.strideM, AUDIO_STYLE.landing.minFallM);
const weapons = new PlayerWeapons(playWorld);
const goggles = new Goggles(map, grid);
const dummies = new TrainingDummies(map, grid, actorMaterials);
scene.add(dummies.root);
/** Armas, munición, granadas y botiquines en el piso: los decide el servidor (mensaje `drops`). */
const dropModels = new DropModels(actorMaterials);
const floorDrops = new FloorDrops(dropModels, map);
scene.add(floorDrops.root);
/** Granadas y botiquines propios, las granadas en vuelo con sus efectos, y el HUD de estados alterados. */
const gear = new LocalGear();
const grenadeView = new GrenadeView(playWorld, dropModels, effects, lighting);
scene.add(grenadeView.root);
const statusHud = new StatusHud();

function voxelsToMeters(v: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(v.x * VOXEL_SIZE_M, v.y * VOXEL_SIZE_M, v.z * VOXEL_SIZE_M);
}

const places = map.pointsOfInterest;
let placeIndex = Math.max(
  0,
  places.findIndex((p) => p.id === new URLSearchParams(location.search).get('at')),
);
const startPoi = places[placeIndex]!;
const player = new LocalPlayer(playWorld, voxelsToMeters(startPoi.pos));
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
const UP = new Vector3(0, 1, 0);
const auraAt = new Vector3();
/** Chispas que suelta un jugador con un estado visible (quemado, ralentizado, curándose). */
function aura(feet: Vector3, flags: number, dt: number): void {
  const emit = (perS: number, color: string, gravity: number): void => {
    if (Math.random() >= perS * dt) return;
    auraAt.set(feet.x + (Math.random() - 0.5) * 0.6, feet.y + 0.2 + Math.random() * 1.5, feet.z + (Math.random() - 0.5) * 0.6);
    effects.burst(auraAt, UP, 1, color, { speed: 0.8, lifeS: 0.7, sizeM: 0.07, gravity });
  };
  if (flags & PlayerFlag.burning) emit(STATUS_STYLE.embersPerS, Math.random() < 0.5 ? STATUS_STYLE.color.burning : '#FFD23B', -4);
  if (flags & PlayerFlag.slowed) emit(STATUS_STYLE.icePerS, STATUS_STYLE.color.slowed, 3);
  if (flags & PlayerFlag.healing) emit(STATUS_STYLE.healPerS, STATUS_STYLE.heal, -2);
}
const remotePlayers = new RemotePlayers(characters, map, grid, nameTagsEl, {
  // Aturdido no oye los pasos de los demás (zumbido en los oídos).
  onFootstep: (pos, step) => {
    if (!findStatus(self.status, 'stunned')) audio.footstep(step, pos);
  },
  onDeath: (feet, color) => effects.deathBurst(feet, color),
  onAura: aura,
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
/** ?at=lugar: al aparecer, ir a ese lugar del mapa (herramienta de prueba, solo en práctica libre). */
const startAt = new URLSearchParams(location.search).get('at');
/**
 * ?bots=N: la sala que se crea se llena con N bots de prueba (docs/red-y-salas.md → Bots). Sin
 * ?bots, Último en pie se rellena hasta ROYALE_MAX_PLAYERS (con ?bots=0, sin bots).
 */
const botsQuery = new URLSearchParams(location.search).get('bots');
const botsParam = botsQuery === null ? null : Math.max(0, Math.min(BOTS_MAX, Number.parseInt(botsQuery, 10) || 0));
function botsFor(mode: ModeId): number {
  return botsParam ?? (mode === 'lastStanding' ? Math.min(BOTS_MAX, ROYALE_MAX_PLAYERS - 1) : 0);
}

// ── Modo y partida: área jugable, equipos, reloj, fin y MVP (docs/modos.md) ─
/** Modo de la sala en la que se está (práctica libre fuera de una sala). */
let roomMode: ModeId = 'practice';
/** Último estado de la partida que mandó el servidor. */
let match: MatchState | null = null;
/** Equipo de cada jugador (null = sin equipos). */
const teams = new Map<number, TeamId | null>();
const matchHud = new MatchHud(getElement('match-hud'));
const matchEnd = new MatchEndScreen(getElement('match-end'));
const hillHud = new HillHud(getElement('hill-hud'));
const roundHud = new RoundHud(getElement('round-banner'), getElement('spectator'));
const zoneHud = new ZoneHud(getElement('zone-hud'), getElement('fx-zone'));
/** Último en pie: quién te eliminó en esta partida (para la pantalla final). */
let eliminatedBy: { name: string; cause: string } | null = null;
/** Ya se avisó que la zona actual se va a mover (se vuelve a avisar en la próxima). */
let hillWarned = false;
/** Cómo se ven los dos lados por defecto: el azul y el naranja, sin nombre. */
function teamSides(): readonly [SideLabel, SideLabel] {
  return [
    { label: '', color: TEAM_COLORS[0] },
    { label: '', color: TEAM_COLORS[1] },
  ];
}
let matchHudData: MatchHudData = { mode: 'practice', myScore: 0, leader: null, myTeam: null, sides: teamSides() };
/** Para el minimapa: la zona de la colina y los círculos de Último en pie de este cuadro. */
let minimapHill: MinimapView['hill'] = null;
let minimapCircles: Pick<MinimapView, 'circle' | 'nextCircle'> = { circle: null, nextCircle: null };

/** Herramientas de prueba (muñecos, tecla P, ?at=): solo en práctica libre o fuera de una sala. */
function practiceTools(): boolean {
  return MODES[roomMode].practiceTools;
}

/** El área jugable del modo (null = el mapa entero). */
function modeArea(id: ModeId): readonly Box3[] | null {
  const key = MODES[id].playArea;
  return key ? (map.playAreas?.[key]?.boxes ?? null) : null;
}

function setRoomMode(id: ModeId): void {
  roomMode = id;
  const area = modeArea(id);
  playWorld.setArea(area);
  playAreaWalls.setArea(area);
  dummies.root.visible = practiceTools();
  document.body.classList.toggle('hill-mode', MODES[id].objective === 'hill');
  document.body.classList.toggle('royale-mode', MODES[id].objective === 'survival');
  // "Lugar" es de la herramienta de ir de un lugar a otro (P): fuera de práctica no dice nada útil.
  placeEl.hidden = !practiceTools();
  for (const el of helpEl.querySelectorAll<HTMLElement>('[data-practice]')) el.hidden = !practiceTools();
}

/** Color con que se ve un jugador: por equipos, el del equipo (docs/arte.md → Equipos); en el Duelo, el suyo. */
function displayColor(p: LobbyPlayer): string {
  return p.team === null || !MODES[roomMode].teamColors ? p.color : TEAM_COLORS[p.team];
}

/** Modo por rondas (Duelo, Eliminación): sin reaparecer en la ronda, congelación, espectador. */
function roundMode(): boolean {
  return MODES[roomMode].objective === 'rounds';
}

/** Último en pie, con la partida en juego (no esperando jugadores). */
function royaleLive(): boolean {
  return match?.phase === 'playing' && match.royale?.phase === 'live';
}

/** Por rondas, todo congelado (congelación al empezar, pausa al terminar): se mira, no se camina ni dispara. */
function roundLocked(): boolean {
  const phase = match?.phase === 'playing' ? match.round?.phase : undefined;
  return phase === 'freeze' || phase === 'over';
}

/**
 * Cómo se muestra cada lado: por equipos, azul y naranja; en el Duelo (sin colores de equipo), el
 * nombre y el color del jugador de cada lado.
 */
function sideLabels(): readonly [SideLabel, SideLabel] {
  const info = MODES[roomMode];
  if (!info.teams || info.teamColors) return teamSides();
  const side = (team: TeamId): SideLabel => {
    const p = lobby?.players.find((q) => q.team === team);
    return p ? { label: p.name, color: p.color } : { label: '—', color: HUD_STYLE.dim };
  };
  return [side(0), side(1)];
}

/** Hay partida terminada en pantalla: nadie se mueve hasta la próxima. */
function matchEnded(): boolean {
  return match?.phase === 'ended';
}

function showMatchEnd(): void {
  if (!match || match.phase !== 'ended' || !match.result) return;
  matchEnd.show({
    result: match.result,
    scoreLimit: match.scoreLimit,
    rows: scoreRows(),
    localId,
    myTeam: teams.get(localId) ?? null,
    teams: match.teamScores !== null,
    objective: MODES[match.mode].objective,
    maxRounds: MODES[match.mode].maxRounds,
    sides: sideLabels(),
    royale: match.royale ? { players: match.royale.players, eliminatedBy } : undefined,
  });
}

function onMatch(message: MatchState): void {
  const previous = match;
  match = message;
  // Con la pantalla final se esconde lo que es para jugar (ayuda, mira, avisos).
  document.body.classList.toggle('match-ended', message.phase === 'ended');
  if (message.phase === 'ended') {
    if (previous?.phase !== 'ended') {
      hud.showDeath(null);
      gear.preparing = false;
      if (message.result?.winner === localId || (message.result?.winnerTeam !== null && message.result?.winnerTeam === teams.get(localId))) audio.hitmarker('kill');
    }
    showMatchEnd();
  } else {
    if (previous?.phase === 'ended') {
      // Partida nueva: el servidor ya limpió las granadas y el kill feed empieza de cero. Las
      // armas vuelven a la pistola al reaparecer (llega `respawn`).
      matchEnd.hide();
      grenadeView.clear();
      killFeed.clear();
      eliminatedBy = null;
      hud.showHint('¡NUEVA PARTIDA!', 2);
    }
    // Último en pie: empezó la partida (había con quién) o la zona empezó a cerrarse.
    const royale = message.royale;
    if (royale?.phase === 'live' && previous?.royale?.phase === 'waiting') {
      eliminatedBy = null;
      grenadeView.clear();
      hud.showHint(`¡EMPIEZA LA PARTIDA! · ${royale.players} JUGADORES · SIN REAPARECER`, 3);
    }
    if (royale?.zone?.phase === 'shrink' && previous?.royale?.zone?.phase !== 'shrink' && previous?.phase === 'playing') {
      audio.glitch();
      hud.showHint('LA RED SE ESTÁ CERRANDO', 2);
    }
    matchEnd.hide();
    // Por rondas: empezó otra ronda; el servidor ya borró las granadas y el humo.
    if (message.round && message.round.number !== previous?.round?.number && message.round.phase === 'freeze') grenadeView.clear();
    // Rey de la Colina: la zona se movió (o empezó otra partida): se avisa una vez.
    if (message.hill && previous?.hill?.zone !== message.hill.zone) {
      hillWarned = false;
      const zone = hillZones[message.hill.zone];
      if (zone && previous?.phase === 'playing' && previous.hill) hud.showHint(`LA ZONA SE MOVIÓ · ${zone.label}`, 2.5);
    }
  }
  refreshScoreboard();
}

/**
 * Último en pie, cada cuadro: el borde de la zona (la pared de escaneo, lo de afuera en
 * wireframe en el shader del mundo) y el HUD con la cuenta, los vivos y el aviso de afuera.
 */
function updateZone(current: MatchState | null, nowMs: number, timeS: number, living: boolean): void {
  const zone = current?.phase === 'playing' ? (current.royale?.zone ?? null) : current?.phase === 'ended' ? (current.royale?.zone ?? null) : null;
  const circle = current && zone ? liveZoneCircle(current, zone, nowMs) : null;
  materials.setZone(circle);
  const nextCircle = zone?.phase === 'final' ? null : (zone?.next ?? null);
  zoneView.update(circle, nextCircle, timeS, zone?.phase === 'final');
  minimapCircles = { circle, nextCircle };
  const mine = score.find((r) => r.id === localId);
  zoneHud.update(current, nowMs, {
    myKills: mine?.kills ?? 0,
    viewer: living && mode === 'player' ? { x: player.body.x, z: player.body.z, yaw: Math.atan2(-cameraDir.x, -cameraDir.z) } : null,
    circle,
  });
}

/** Quién controla la zona de la colina, como lo muestran el HUD y el dibujo. */
function hillHolder(hill: HillState): HillHolderLabel {
  if (hill.contested) return { text: 'DISPUTADA', color: HILL_STYLE.contested, contested: true };
  if (hill.holderTeam !== null) {
    const mine = teams.get(localId) === hill.holderTeam;
    return { text: mine ? 'TU EQUIPO SUMA' : `SUMA EL EQUIPO ${TEAM_NAMES[hill.holderTeam]}`, color: TEAM_COLORS[hill.holderTeam], contested: false };
  }
  if (hill.holderId !== 0) {
    if (hill.holderId === localId) return { text: 'SUMAS TÚ', color: localColor, contested: false };
    const holder = playerInfo(hill.holderId);
    return { text: `SUMA ${holder.name.toUpperCase()}`, color: holder.color, contested: false };
  }
  return { text: 'LIBRE', color: HILL_STYLE.neutral, contested: false };
}

/**
 * Rey de la Colina, cada cuadro: dibuja la zona (del color de quien la controla, parpadeando si
 * está disputada) y la siguiente durante el aviso, y actualiza el HUD con la flecha.
 */
function updateHill(current: MatchState | null, nowMs: number, timeS: number): void {
  const hill = current?.phase === 'playing' ? current.hill : null;
  const zone = hill ? hillZones[hill.zone] : undefined;
  if (!current || !hill || !zone) {
    hillView.setZone(null);
    nextHillView.setZone(null);
    minimapHill = null;
    hillHud.update(null, nowMs, hillZones, { x: 0, feetY: 0, z: 0, yaw: 0, inside: false }, { text: '', color: HILL_STYLE.neutral, contested: false });
    return;
  }
  const holder = hillHolder(hill);
  const blink = holder.contested && Math.sin(timeS * HILL_STYLE.contestedBlinkHz * Math.PI * 2) < 0 ? 0.35 : 1;
  hillView.setZone(zone);
  hillView.setLook(holder.color, blink);
  hillView.update(timeS);
  const moveIn = hillMoveInS(current, hill, nowMs);
  const next = hillZones[hill.next];
  const moving = next !== undefined && hill.next !== hill.zone && moveIn <= HILL_WARNING_S;
  minimapHill = { ...hillCenter(zone), color: holder.color, next: moving ? hillCenter(next) : null };
  if (moving) {
    nextHillView.setZone(next);
    nextHillView.setLook(HILL_STYLE.neutral, HILL_STYLE.nextOpacity * (0.65 + 0.35 * Math.sin(timeS * 6)));
    nextHillView.update(timeS);
    if (!hillWarned) {
      hillWarned = true;
      hud.showHint(`LA ZONA SE MUEVE EN ${Math.ceil(moveIn)} S · ${next.label}`, 2.5);
    }
  } else {
    nextHillView.setZone(null);
  }
  const me = alive() && mode === 'player';
  const b = player.body;
  hillHud.update(current, nowMs, hillZones, {
    x: camera.position.x,
    feetY: me ? b.y : camera.position.y - PLAYER_EYE_HEIGHT_M,
    z: camera.position.z,
    yaw: Math.atan2(-cameraDir.x, -cameraDir.z),
    inside: me && insideHill(zone, b.x, b.y, b.z),
  }, holder);
}

// ── Combate en red: vida, muerte, reaparición, kill feed y marcador ─
const ALIVE: SelfState = { hp: PLAYER_HP, dead: false, respawnS: 0, protectedS: 0, grenades: [], medkits: 0, healingS: 0, status: [] };
/** Vida y estado propios: los decide el servidor (llegan en cada snapshot). */
let self: SelfState = { ...ALIVE };
/** Llegó `respawn`: el próximo snapshot vivo trae el cuerpo nuevo. */
let respawnPending = false;
/** El `respawn` pendiente conserva las armas (sobrevivió a la ronda). */
let respawnKeep = false;
/**
 * Espectador (rondas): a quién sigue la cámara (0 = a nadie todavía), cuánto lleva muerto (s) y
 * si hay que poner la cámara de una vez (al cambiar de jugador).
 */
const spectator = { target: 0, deadS: 0, snap: true };
/** Muertos según el último snapshot (calaveras del marcador por rondas) y su clave, para no redibujar de más. */
let deadIds = new Set<number>();
let deadKey = '';
/** Nombre y color de cada jugador que pasó por la sala (el kill feed los necesita aunque se vayan). */
const names = new Map<number, FeedPlayer>();
let score: ScoreEntry[] = [];
/** Último `seq` usado por un evento de armas: el servidor los quiere en orden. */
let lastCombatSeq = 0;
/** Cámara al morir: sale de los ojos y mira a quien te eliminó. */
const deathCam = { eye: new Vector3(), to: new Vector3(), killer: 0 };
/** El indicador de daño muestra de dónde vino solo si vino de más lejos que esto (m). */
const HURT_DIRECTION_MIN_M = 0.6;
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

/** Filas del marcador: los del último `score` y los recién entrados (de los que están en la sala). */
function scoreRows(): ScoreRow[] {
  const rows: ScoreRow[] = [];
  const seen = new Set<number>();
  for (const entry of score) {
    rows.push({ ...entry, ...playerInfo(entry.id), team: teams.get(entry.id) ?? null });
    seen.add(entry.id);
  }
  // Recién entrados que todavía no están en el último `score`.
  for (const p of lobby?.players ?? []) {
    if (!seen.has(p.id)) {
      rows.push({ id: p.id, kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, hillS: 0, pingMs: 0, place: 0, name: p.name, color: displayColor(p), team: p.team });
    }
  }
  return rows;
}

function refreshScoreboard(): void {
  const rows = scoreRows();
  const objective = MODES[roomMode].objective;
  const sides = sideLabels();
  const alive = royaleLive() ? (match?.royale?.alive ?? null) : null;
  scoreboard.set(rows, localId, match?.teamScores ?? null, objective, { sides, dead: roundMode() ? deadIds : undefined, alive });
  // Arriba al centro: tus puntos y los del que va primero (sin contarte a ti): bajas, o puntos de la colina.
  const points = (r: ScoreRow): number => (objective === 'hill' ? hillPoints(r.hillS) : r.kills);
  const mine = rows.find((r) => r.id === localId);
  const best = sortScore(
    rows.filter((r) => r.id !== localId),
    objective,
  )[0];
  matchHudData = {
    mode: roomMode,
    myScore: mine ? points(mine) : 0,
    leader: best ? { name: best.name, score: points(best) } : null,
    myTeam: teams.get(localId) ?? null,
    sides,
  };
  if (matchEnded()) showMatchEnd();
}

/** Blancos de otros jugadores para los disparos propios: las balas atraviesan a los compañeros. */
function enemyTargets(): ReturnType<RemotePlayers['targets']> {
  const mine = teams.get(localId) ?? null;
  const targets = remotePlayers.targets();
  if (mine === null) return targets;
  return targets.filter((t) => {
    const id = lobby?.players.find((p) => remoteTargetId(p.id) === t.id)?.id;
    return id === undefined || teams.get(id) !== mine;
  });
}

/** Por rondas: los muertos de la ronda según el snapshot (calaveras del marcador); redibuja solo si cambió. */
function updateDeadIds(players: readonly { id: number; flags: number }[], meDead: boolean): void {
  const dead = new Set<number>();
  for (const p of players) if ((p.flags & PlayerFlag.dead) !== 0) dead.add(p.id);
  if (meDead) dead.add(localId);
  const key = [...dead].sort((a, b) => a - b).join(',');
  if (key === deadKey) return;
  deadKey = key;
  deadIds = dead;
  refreshScoreboard();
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

/** A quién puede seguir el espectador: los compañeros vivos (si no queda ninguno, cualquiera vivo), en orden. Sin equipos, cualquiera vivo. */
function spectateCandidates(): number[] {
  const mine = teams.get(localId) ?? null;
  const living = (lobby?.players ?? []).filter((p) => p.id !== localId && remotePlayers.pose(p.id) !== null);
  const mates = living.filter((p) => mine !== null && p.team === mine);
  return (mates.length > 0 ? mates : living).map((p) => p.id);
}

/**
 * Espectador (rondas, docs/modos.md → Eliminación; y los eliminados de Último en pie, a quien
 * sea, porque el servidor les manda a todos los vivos): la cámara sigue a un compañero vivo desde
 * atrás y un poco arriba, mirando hacia donde apunta, sin atravesar paredes. `next` pasa al
 * siguiente (clic o espacio). Si no queda nadie vivo, la cámara de muerte. Devuelve a quién sigue.
 */
function updateSpectatorCam(dt: number, next: boolean): number {
  const candidates = spectateCandidates();
  if (candidates.length === 0) {
    spectator.target = 0;
    updateDeathCam(dt);
    return 0;
  }
  let index = candidates.indexOf(spectator.target);
  if (index < 0 || next) {
    index = (index + 1) % candidates.length;
    spectator.target = candidates[index]!;
    spectator.snap = true;
  }
  const pose = remotePlayers.pose(spectator.target)!;
  const { backM, upM, lookM, ease } = COMBAT_FEEL.spectator;
  const [dx, dy, dz] = aimDirection(pose.yaw, pose.pitch);
  const head = tmpA.set(pose.x, pose.y + (pose.crouching ? PLAYER_CROUCH_EYE_HEIGHT_M : PLAYER_EYE_HEIGHT_M) + upM, pose.z);
  // Atrás de la cabeza, contra la mira; si hay una pared en medio, delante de ella.
  const ray = { ox: head.x, oy: head.y, oz: head.z, dx: -dx, dy: -dy, dz: -dz };
  const hit = raycastVoxels(grid, ray, backM, BLOCK_OPAQUE);
  const back = hit ? Math.max(0, hit.distanceM - 0.3) : backM;
  const target = tmpB.set(head.x - dx * back, head.y - dy * back, head.z - dz * back);
  if (spectator.snap) camera.position.copy(target);
  else camera.position.lerp(target, 1 - Math.exp(-ease * dt));
  spectator.snap = false;
  camera.lookAt(head.x + dx * lookM, head.y + dy * lookM, head.z + dz * lookM);
  return spectator.target;
}

/**
 * Recoge lo que haya al alcance en este cuadro (después de moverse, antes de las armas): un arma
 * si no hay principal y la munición, al pasar; cambiar la principal, con E. Se predice: el arma
 * pasa a la mano ya y el servidor decide al recibir el `pickup` (si no, manda `loadout`).
 * Devuelve el id pedido, o null.
 */
function pickUp(pressed: boolean, nowMs: number): number | null {
  const choice = floorDrops.choose(player.body, currentGear(), pressed);
  if (!choice) return null;
  const { item, action } = choice;
  floorDrops.markTaken(item.id, nowMs);
  if (action === 'grenade' && isGrenadeId(item.kind)) {
    gear.predictPickup(item.kind, player.lastSeq);
    const how = device === 'mobile' ? 'TOCA PARA CAMBIAR · MANTÉN PARA LANZAR' : `${keyLabel('grenadeNext')} CAMBIA · ${keyLabel('grenadeThrow')} LANZA`;
    hud.showHint(`+1 GRANADA ${GRENADES[item.kind].name.toUpperCase()} · ${how}`, 1.8);
    return item.id;
  }
  if (action === 'medkit') {
    gear.predictPickup('medkit', player.lastSeq);
    hud.showHint(device === 'mobile' ? 'RECOGISTE UN BOTIQUÍN' : `RECOGISTE UN BOTIQUÍN · ${keyLabel('medkit')} PARA USARLO`, 1.8);
    return item.id;
  }
  const previous = weapons.pickup(item, action);
  if (action === 'ammo') {
    const primary = weapons.loadout.primary;
    if (primary) hud.showHint(`+${ammoBoxRounds(primary.weapon)} BALAS DE ${WEAPONS[primary.weapon].name.toUpperCase()}`, 1.5);
  } else {
    const name = WEAPONS[item.kind as WeaponId].name.toUpperCase();
    hud.showHint(previous ? `${name} · DEJASTE ${WEAPONS[previous.weapon].name.toUpperCase()}` : `RECOGISTE ${name}`, 1.5);
  }
  return item.id;
}

/** La tecla de una acción, como la muestran los avisos (la primera de las que tenga en Ajustes). */
function keyLabel(action: RemappableAction): string {
  const code = settings.current.keys[action][0];
  return code ? codeLabel(code) : '—';
}

/** Lo que lleva, para decidir qué se puede recoger (las mismas reglas que el servidor). */
function currentGear(): Gear {
  return { hasPrimary: weapons.loadout.primary !== null, grenades: gear.grenades.length, medkits: gear.medkits };
}

/** Lanzamiento de este cuadro (al soltar Q), para mandarlo con los demás eventos. */
interface ThrowReport {
  kind: GrenadeId;
  origin: [number, number, number];
  yaw: number;
  pitch: number;
  soft: boolean;
}

/** Manda lo que hicieron las armas en este cuadro, en el orden en que pasó, con el `seq` del comando. */
function sendCombat(
  events: LoadoutEvents,
  pickupId: number | null,
  seqBefore: number,
  nowMs: number,
  thrown: ThrowReport | null,
  medkit: boolean,
): void {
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
  if (thrown) send({ t: 'throw', seq: Math.max(last, lastCombatSeq), ...thrown });
  if (medkit) send({ t: 'medkit', seq: Math.max(last, lastCombatSeq) });
}

/**
 * Granadas en este cuadro: G cambia el tipo, mantener Q muestra el arco con el radio de efecto
 * y soltarla lanza (con el clic derecho apretado sale corta). La granada se dibuja ya y el
 * servidor la simula con la misma física. Devuelve el lanzamiento para mandarlo, o null.
 */
function updateGrenades(dt: number, locked = false): ThrowReport | null {
  const hold = !locked && (scriptedHold ?? input.isDown('grenadeThrow'));
  let kind = gear.update(dt, { hold, cycle: input.wasPressed('grenadeNext') }, true);
  let soft = input.isDown('aim');
  if (scriptedThrow) {
    if (gear.ready && gear.grenades.includes(scriptedThrow.kind)) {
      gear.selected = kind = scriptedThrow.kind;
      gear.preparing = false;
      soft = scriptedThrow.soft;
    }
    scriptedThrow = null;
  }
  const eye = player.eyePosition(tmpB);
  const origin: [number, number, number] = [eye.x, eye.y, eye.z];
  if (gear.preparing && gear.selected) grenadeView.previewThrow(launchGrenade(origin, player.yaw, player.pitch, soft), gear.selected);
  else grenadeView.previewThrow(null, 'frag');
  if (!kind) return null;
  grenadeView.throwLocal(kind, launchGrenade(origin, player.yaw, player.pitch, soft), localId);
  gear.predictThrow(kind, player.lastSeq);
  return { kind, origin, yaw: player.yaw, pitch: player.pitch, soft };
}

/** H: empieza a usar un botiquín (2 s, a media velocidad, sin disparar). Devuelve si hay que avisarle al servidor. */
function useMedkit(pressed: boolean): boolean {
  if (!pressed || gear.healing) return false;
  if (gear.medkits === 0) {
    hud.showHint('NO TIENES BOTIQUINES', 1.5);
    return false;
  }
  if (!gear.canUseMedkit(self.hp, self.status)) {
    hud.showHint('NO NECESITAS EL BOTIQUÍN', 1.5);
    return false;
  }
  gear.predictMedkit(player.lastSeq);
  return true;
}

// ── Pausa, ajustes y pantalla completa ──────────────────────────────
const settingsMenu = new SettingsMenu(getElement('settings'), settings);
const pause = new PauseMenu(getElement('pause'), {
  resume: () => closePause(),
  settings: () => settingsMenu.open(() => getElement('pause-settings').focus()),
});
/** Momento en que se abrió la pausa: el mismo Esc que suelta el mouse no la vuelve a cerrar. */
let pausedAt = 0;
/** La sala la acaba de crear este jugador: al entrar se abre la tarjeta con el link para compartir. */
let justCreated = false;
/** Móvil: falta pedir pantalla completa (el navegador solo la da con un toque del jugador). */
let wantsFullscreen = false;

/** La pausa no detiene nada: es multijugador y el juego sigue detrás. */
function openPause(created = false): void {
  if (session.current.kind !== 'playing' || pause.visible) return;
  pausedAt = performance.now();
  minimap.open = false;
  pause.open(created);
  keyboard.letGo();
}

function closePause(): void {
  pause.close();
  if (device === 'mobile') askFullscreen();
  else keyboard.capture();
}

function askFullscreen(): void {
  wantsFullscreen = false;
  if (device === 'mobile') void enterFullscreen();
}

keyboard.onRelease = () => openPause();
window.addEventListener(
  'keydown',
  (event) => {
    if (event.code !== 'Escape') return;
    if (settingsMenu.visible) {
      // Mientras espera una tecla nueva, Esc solo cancela ese cambio.
      if (!settingsMenu.capturing) settingsMenu.close();
      return;
    }
    if (!pause.visible) openPause();
    else if (performance.now() - pausedAt > 150) closePause();
  },
  { capture: true },
);
// Quien entra con un link va directo a la sala, sin tocar nada: la pantalla completa va en su primer toque.
document.addEventListener('pointerup', () => {
  if (wantsFullscreen && inGame()) askFullscreen();
});
for (const id of ['open-settings', 'open-settings-touch']) {
  getElement(id).addEventListener('click', () => settingsMenu.open(() => getElement(id).focus()));
}
// Si el juego se sale de la pantalla completa en plena partida, el siguiente toque la vuelve a pedir.
wireFullscreen(() => {
  if (device === 'mobile' && session.current.kind === 'playing') wantsFullscreen = true;
});
getElement('score-close').addEventListener('click', () => touch.closeScoreboard());

// El menú va antes que la sesión: la conexión avisa su estado apenas se crea.
const menu = new Menu({
  create: (profile, mode) => {
    const bots = botsFor(mode);
    askFullscreen();
    justCreated = true;
    menu.setBusy(bots > 0 ? `Creando la sala con ${bots} bots…` : 'Creando la sala…');
    session.create(profile, { mode, bots });
  },
  join: (code, profile) => {
    askFullscreen();
    justCreated = false;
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

/** La sala como la mandó el servidor (cada jugador con su propio color). */
let rawLobby: LobbyMessage | null = null;

function applyLobby(message: LobbyMessage): void {
  rawLobby = message;
  // Por equipos, cada uno se ve (y sale en el kill feed y el marcador) del color de su equipo.
  const shown: LobbyMessage = { ...message, players: message.players.map((p) => ({ ...p, color: displayColor(p) })) };
  lobby = shown;
  for (const p of shown.players) {
    names.set(p.id, { name: p.name, color: p.color });
    teams.set(p.id, p.team);
    if (p.id === localId) localColor = p.color;
  }
  remotePlayers.onLobby(shown);
  menu.setPlayers(shown.players, message.hostId, localId);
  refreshScoreboard();
}

const session = new GameSession({
  onStatus: (status) => {
    showStatus(status);
    menu.setConnection(status.state === 'open' ? '' : status.state === 'connecting' ? 'Conectando con el servidor…' : 'Sin conexión, reintentando…');
  },
  onWelcome: (welcome) => {
    localId = welcome.playerId;
    localColor = welcome.color;
    resumed = welcome.resumed;
    setRoomMode(welcome.mode);
    match = null;
    matchEnd.hide();
    spawnYaw = welcome.yaw;
    awaitingSpawn = true;
    player.resetNetwork();
    remotePlayers.reset(welcome.playerId);
    // Cada conexión empieza con la pistola y sin granadas (el servidor hace lo mismo).
    weapons.reset();
    resetCombat();
    grenadeView.clear();
    menu.showRoom(welcome.roomCode, welcome.mode);
    history.replaceState(null, '', `${location.pathname}${location.search}#${welcome.roomCode}`);
    lastSentNv = false;
    if (goggles.state.on) session.sendNightVision(true);
    if (device === 'mobile') {
      wantsFullscreen = !document.fullscreenElement;
      showIosTipOnce();
    } else if (!justCreated && keyboard.mouseLook === 'idle') {
      hud.showHint('CLIC PARA JUGAR · ESC ABRE EL MENÚ', 4);
    }
    if (justCreated) openPause(true);
    justCreated = false;
    if (welcome.colorAdjusted) hud.showHint('TU COLOR SE AJUSTÓ: OTRO JUGADOR TENÍA UNO PARECIDO', 4);
  },
  onLobby: (message) => applyLobby(message),
  onSnapshot: (snapshot, arrivedAtMs) => {
    const wasDead = self.dead;
    if (awaitingSpawn) {
      // Al volver tras un corte se conserva hacia dónde se miraba.
      player.setBody(snapshot.you, resumed ? player.yaw : spawnYaw, resumed ? player.pitch : 0);
      awaitingSpawn = false;
      if (!resumed && startAt && practiceTools()) cybershootGoTo(startAt);
      if (snapshot.me.dead) {
        // Entró muerto (por rondas: en medio de una ronda): la cámara empieza donde estaría.
        player.eyePosition(deathCam.eye);
        deathCam.to.copy(deathCam.eye);
        deathCam.killer = 0;
        if (roundMode() || royaleLive()) spectator.deadS = COMBAT_FEEL.spectator.delayS;
        else hud.showDeath({ killer: null, cause: null, headshot: false });
      }
    } else if (respawnPending && !snapshot.me.dead) {
      // Reapareció: el cuerpo nuevo, la pistola y nada pendiente de antes de morir (por rondas,
      // quien sobrevivió a la ronda conserva sus armas).
      player.respawn(snapshot.you, spawnYaw);
      if (!respawnKeep) {
        weapons.reset();
        gear.reset();
      }
      localSteps.reset();
      hud.showDeath(null);
      hud.clearHurt();
      respawnPending = false;
    } else {
      lastCorrectionM = player.reconcile(snapshot.you, snapshot.ack);
    }
    // Terminó de usar un botiquín: se gastó uno y se curó.
    if (self.healingS > 0 && snapshot.me.healingS === 0 && snapshot.me.medkits < self.medkits && !snapshot.me.dead) {
      audio.heal();
      hud.showHint('BOTIQUÍN USADO · ESTADOS CURADOS', 1.8);
    }
    self = snapshot.me;
    gear.sync(self, snapshot.ack);
    if (!wasDead && self.dead && !awaitingSpawn) onLocalDeath();
    if (wasDead && !self.dead) hud.showDeath(null);
    if (!self.dead) {
      spectator.deadS = 0;
      spectator.target = 0;
    }
    remotePlayers.onSnapshot(snapshot, arrivedAtMs);
    if (roundMode()) updateDeadIds(snapshot.players, snapshot.me.dead);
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
    // Daño de un estado (veneno, fuego) o de una granada a tus pies: sin dirección.
    const b = player.body;
    const away = Math.hypot(hurt.x - b.x, hurt.z - b.z) > HURT_DIRECTION_MIN_M;
    hud.hurt(hurt.attacker && away ? { x: hurt.x, z: hurt.z } : null, hurt.damage);
    audio.hurt();
  },
  onKill: (kill) => {
    const victim = playerInfo(kill.victim);
    const killer = kill.killer ? playerInfo(kill.killer) : null;
    killFeed.add({ killer, victim, cause: kill.cause, headshot: kill.headshot, mine: kill.killer === localId || kill.victim === localId });
    if (kill.victim === localId) {
      deathCam.killer = kill.killer;
      hud.showDeath({ killer, cause: kill.cause, headshot: kill.headshot });
      if (royaleLive()) eliminatedBy = { name: killer?.name ?? (kill.cause === 'zone' ? 'LA ZONA' : 'TI MISMO'), cause: causeLabel(kill.cause) };
    } else if (kill.killer === localId) {
      hud.showHint(`ELIMINASTE A ${victim.name.toUpperCase()}${kill.headshot ? ' · HEADSHOT' : ''}`, 2);
    }
  },
  onRespawn: (respawn) => {
    spawnYaw = respawn.yaw;
    respawnKeep = respawn.keep;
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
  onMatch: (message) => onMatch({ ...message, receivedAtMs: performance.now() }),
  onGrenade: (message) => {
    grenadeView.onGrenade(message, localId);
  },
  onBlast: (message) => {
    grenadeView.onBlast(message);
    if (message.ageS <= 0) audio.blast(message.kind, tmpA.set(message.x, message.y, message.z), message.water);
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
  respawnKeep = false;
  spectator.target = 0;
  spectator.deadS = 0;
  eliminatedBy = null;
  deadIds = new Set();
  deadKey = '';
  lastCombatSeq = 0;
  gear.reset();
  audio.setStun(0);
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
  rawLobby = null;
  match = null;
  teams.clear();
  matchEnd.hide();
  document.body.classList.remove('match-ended');
  setRoomMode('practice');
  resetCombat();
  remotePlayers.clear();
  floorDrops.clear();
  grenadeView.clear();
  keyboard.letGo();
  touch.show(false);
  pause.close();
  minimap.open = false;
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
/** Granada que lanzar en el próximo cuadro (pruebas): tipo y si es corta. */
let scriptedThrow: { kind: GrenadeId; soft: boolean } | null = null;
/** Mantener Q simulado (para ver el arco): true/false, o undefined para volver al teclado. */
let scriptedHold: boolean | undefined;
let scriptedMedkit = false;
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
      /** Recibe una granada (`frag`, `flash`, `smoke`, `poison`, `incendiary`, `emp`, `sensor`, `cryo`) o un botiquín (`medkit`). */
      give: (kind: GrenadeId | 'medkit') => {
        session.sendDevGive(kind);
        return kind;
      },
      /** Lanza una granada de ese tipo (si la tiene) mirando hacia donde se mira; `soft` = corta. */
      throwGrenade: (kind: GrenadeId, soft = false) => {
        scriptedThrow = { kind, soft };
      },
      /** Mantiene Q (true), la suelta (false) o vuelve al teclado (undefined). */
      holdGrenade: (on?: boolean) => {
        scriptedHold = on;
      },
      /** Aprieta H una vez (usar un botiquín). */
      medkit: () => {
        scriptedMedkit = true;
      },
      /** Granadas propias, las que vuelan y los efectos activos. */
      grenades: () => ({
        gear: { grenades: [...gear.grenades], selected: gear.selected, preparing: gear.preparing, medkits: gear.medkits, healingS: gear.healingS },
        status: self.status,
        view: grenadeView.debugState(),
      }),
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
        spectating: spectator.target,
        locked: roundLocked(),
        gear: { grenades: [...gear.grenades], medkits: gear.medkits, healingS: gear.healingS },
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

// ── Ajustes: se aplican al arrancar y en cada cambio ────────────────
let appliedGraphics = '';
let appliedColorblind = false;

function applyGraphics(): void {
  const preset = graphicsPreset();
  const key = JSON.stringify(preset);
  if (key === appliedGraphics) return;
  appliedGraphics = key;
  renderer.setPixelRatio(pixelRatio());
  nightVisionPass.resize();
  nightVisionPass.setFull(preset.fullNightVision);
  materials.setViewDistance(preset.viewDistanceM);
  materials.setReflections(preset.reflections);
  actorMaterials.setViewDistance(preset.viewDistanceM);
  world.setViewDistance(preset.viewDistanceM);
  remotePlayers.shadows = preset.shadows;
}

function applyDevice(s: Readonly<Settings>): void {
  device = resolveDevice(s.device, readDeviceSignals());
  const mobile = device === 'mobile';
  document.body.classList.toggle('touch', mobile);
  keyboard.mouseEnabled = !mobile;
  if (mobile) keyboard.letGo();
  killFeed.limits = mobile ? FEED_MOBILE : FEED_PC;
  getElement('spectator-hint').textContent = mobile ? 'TOCA: SIGUIENTE' : 'CLIC O ESPACIO: SIGUIENTE';
  getElement('nv-label').textContent = mobile ? 'VISIÓN NOCTURNA' : `VISIÓN NOCTURNA · ${keyLabel('nightVision')}`;
}

settings.subscribe((s) => {
  applyDevice(s);
  applyGraphics();
  baseFov = pickBaseFov();
  keyboard.configure({ keys: keyTable(s.keys), sensitivity: s.mouseSensitivity, invertY: s.invertY });
  touch.configure({
    sensitivity: s.touchSensitivity,
    invertY: s.invertY,
    vibration: s.vibration,
    buttonScale: s.buttonScale,
    buttonOpacity: s.buttonOpacity,
    leftFire: s.leftFire,
  });
  audio.setVolumes({ master: s.volumeMaster, effects: s.volumeEffects, ui: s.volumeUi });
  const root = document.documentElement.style;
  root.setProperty('--hud-scale', String(s.hudScale));
  root.setProperty('--hud-crosshair', s.crosshair);
  document.body.classList.toggle('show-fps', s.showFps);
  for (const el of document.querySelectorAll<HTMLElement>('kbd[data-key]')) el.textContent = keyLabel(el.dataset['key'] as RemappableAction);
  if (s.colorblind !== appliedColorblind) {
    appliedColorblind = s.colorblind;
    setColorblindTeams(s.colorblind);
    // Repinta a todos con la pareja de colores nueva.
    if (rawLobby) applyLobby(rawLobby);
    else refreshScoreboard();
  }
});
blockPinchZoom();

// ── Bucle ───────────────────────────────────────────────────────────
/** Disparo automático con un arma semiautomática: ms con el gatillo apretado y ms suelto. */
const AUTO_TAP_MS = 60;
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
let lastStunLevel = 0;
/** Arma bajada mientras se prepara una granada o se usa un botiquín (como al empezar a sacarla). */
const GEAR_LOWERED_DRAW = 0.15;
/** Congelados (rondas): se mira alrededor pero no se camina ni se salta (el servidor hace lo mismo). */
const LOCKED_MOVE: Partial<MoveInput> = { forward: 0, strafe: 0, jump: false };
const cameraDir = new Vector3();

renderer.setAnimationLoop((now) => {
  // El primer cuadro puede traer una marca de tiempo anterior a `last` (Chrome usa la del vsync).
  const rawDt = Math.max(0, (now - last) / 1000);
  const dt = Math.min(rawDt, MAX_FRAME_DT_S);
  last = now;
  elapsed += dt;
  renderer.info.reset();

  const playing = inGame();
  /** Partida terminada: la pantalla final y nadie se mueve hasta la próxima. */
  const frozen = playing && matchEnded();
  const living = playing && alive() && !frozen;
  /** Por rondas: congelación o pausa entre rondas (se mira, no se camina ni dispara). */
  const locked = living && roundLocked();
  /**
   * Por rondas: muerto en medio de la ronda, mirando como espectador hasta la siguiente. En Último
   * en pie: eliminado (no se reaparece hasta la próxima partida).
   */
  const roundPhase = match?.phase === 'playing' ? match.round?.phase : undefined;
  const outOfRound = playing && !alive() && !frozen && ((roundMode() && (roundPhase === 'live' || roundPhase === 'over')) || royaleLive());
  if (living && practiceTools() && input.wasPressed('nextPlace')) {
    placeIndex = (placeIndex + 1) % places.length;
    goTo(places[placeIndex]!);
  }
  if (living && import.meta.env.DEV && input.wasPressed('toggleFly')) setMode(mode === 'fly' ? 'player' : 'fly');
  const overlayOpen = pause.visible || settingsMenu.visible;
  input.enabled = !overlayOpen;
  keyboard.blocked = overlayOpen || menu.visible;
  touch.show(device === 'mobile' && playing && !overlayOpen);
  const mouseLook = keyboard.mouseLook;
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
  const status = living ? self.status : [];
  const stunned = findStatus(status, 'stunned');
  const interference = findStatus(status, 'interference') !== undefined;
  if (!playing) {
    // Menú (o esperando aparecer): la cámara gira sola por la bodega.
    updateMenuCamera();
    setCameraFov(baseFov);
    input.consumeLook();
  } else if (frozen) {
    // Fin de partida: la cámara queda donde estaba (muerto, en la cámara de muerte).
    input.consumeLook();
    if (!alive()) updateDeathCam(dt);
  } else if (mode === 'player' && !living) {
    // Muerto: la cámara de muerte; el mouse no mueve nada. Por rondas, después sigue a un
    // compañero vivo (clic o espacio: al siguiente).
    input.consumeLook();
    if (outOfRound) spectator.deadS += dt;
    if (outOfRound && spectator.deadS >= COMBAT_FEEL.spectator.delayS) {
      hud.showDeath(null);
      updateSpectatorCam(dt, input.wasPressed('fire') || input.wasPressed('jump'));
    } else {
      updateDeathCam(dt);
    }
    setCameraFov(baseFov);
  } else if (mode === 'player') {
    // Apuntar acerca la cámara (zoom) y achica el giro del mouse en la misma proporción.
    const aim = loadout.aim * loadout.aim * (3 - 2 * loadout.aim);
    const fov = MathUtils.lerp(baseFov, Math.min(baseFov, weapon.aimFovDeg), aim);
    const zoomSpeed = MathUtils.lerp(1, settings.current.zoomSensitivity, aim);
    const lookScale = (Math.tan(MathUtils.degToRad(fov / 2)) / Math.tan(MathUtils.degToRad(baseFov / 2))) * zoomSpeed;
    updateTouchAids(now, locked || gear.preparing || gear.healing);
    const seqBefore = player.lastSeq;
    // Ralentizado y botiquín en uso frenan (el servidor aplica el mismo tope).
    const moveMult = statusSpeedMult(self.status) * (gear.healing ? MEDKIT_MOVE_MULT : 1);
    player.update(dt, input, { speedMult: weapon.moveSpeedMult * moveMult, lookScale, override: locked ? LOCKED_MOVE : scriptedMove });
    session.sendInput(player.takeCommands());
    player.applyToCamera(camera, weapons.kick);
    frameShots.length = 0;
    // Congelados no se recoge, no se lanza ni se usa un botiquín (el servidor no lo aceptaría).
    const pickupId = locked ? null : pickUp(input.wasPressed('pickup') || scriptedPickup, now);
    scriptedPickup = false;
    const thrown = updateGrenades(dt, locked);
    const medkit = !locked && useMedkit(input.wasPressed('medkit') || scriptedMedkit);
    scriptedMedkit = false;
    const events = weapons.update(dt, input, player, shootTargets, handleShot, {
      ...scriptedWeapons,
      trigger: clickTrigger ?? scriptedWeapons.trigger,
      // Preparando una granada, usando un botiquín o congelado no se dispara ni se apunta.
      busy: gear.preparing || gear.healing || locked,
      extraSpreadDeg: stunned ? STUN_SPREAD_DEG : 0,
    });
    if (session.current.kind === 'playing') sendCombat(events, pickupId, seqBefore, now, thrown, medkit);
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
    if (stunned) {
      // Aturdido: la vista tiembla.
      const amp = STATUS_STYLE.stunShakeRad * Math.max(0.4, stunned.strength);
      const w = elapsed * STATUS_STYLE.stunShakeHz * Math.PI * 2;
      camera.rotation.x += Math.sin(w) * amp;
      camera.rotation.y += Math.sin(w * 1.7 + 1) * amp;
    }
    setCameraFov(fov);
  } else {
    freeCamera.update(dt, input);
    setCameraFov(baseFov);
  }
  if (!(living && mode === 'player')) {
    // Muerto, en el menú o con la cámara libre: no se prepara ninguna granada.
    gear.preparing = false;
    grenadeView.previewThrow(null, 'frag');
  }
  camera.getWorldDirection(cameraDir);
  audio.setListener(camera);
  // Aturdido: el sonido se apaga y queda un zumbido (se desvanece en el último segundo).
  const stunLevel = stunned ? Math.min(1, stunned.remainingS) : 0;
  if (Math.abs(stunLevel - lastStunLevel) > 0.02 || (stunLevel === 0 && lastStunLevel !== 0)) {
    audio.setStun(stunLevel);
    lastStunLevel = stunLevel;
  }
  scoreboard.show(playing && !frozen && input.isDown('scoreboard'));
  matchHud.update(playing ? match : null, now, matchHudData);
  roundHud.update(playing ? match : null, now, {
    myTeam: teams.get(localId) ?? null,
    sides: matchHudData.sides,
    spectating: outOfRound && spectator.target ? playerInfo(spectator.target) : null,
  });
  updateHill(playing && !frozen ? match : null, now, elapsed);
  updateZone(playing ? match : null, now, elapsed, living);
  if (frozen && match) matchEnd.setCountdown(matchSecondsLeft(match, now));
  playAreaWalls.update(elapsed);

  // Gafas de visión nocturna y encandilamiento (los demás ven el visor verde). La interferencia
  // (pulso EMP) las apaga y no deja volver a prenderlas.
  const nvPressed = playing && (input.wasPressed('nightVision') || scriptedNvToggle);
  if (nvPressed && interference) hud.showHint('INTERFERENCIA · GAFAS BLOQUEADAS', 1.5);
  const nv = goggles.update(dt, interference ? goggles.state.on : nvPressed, camera.position, cameraDir);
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
  grenadeView.update(dt, now);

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
    // Preparando una granada o curándose, el arma baja.
    draw: gear.preparing || gear.healing ? GEAR_LOWERED_DRAW : loadout.switchS > 0 ? 1 - loadout.switchS / WEAPON_SWITCH_S : -1,
    shots: shotsThisFrame,
    empty: activeGun(loadout).mag === 0,
    bob: player.bob,
    yaw: player.yaw,
    pitch: player.pitch,
    light: actorLight,
  });

  const gun = activeGun(loadout);
  const pickup = living && mode === 'player' ? floorDrops.prompt(player.body, weapons.loadout.primary?.weapon ?? null, currentGear(), device === 'mobile' ? '' : keyLabel('pickup')) : null;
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
        extraDeg: stunned ? STUN_SPREAD_DEG : 0,
      }),
      fovDeg: camera.fov,
      scoped: living && mode === 'player' && scoped,
      nvLevel: goggles.level,
      nvOn: goggles.state.on,
      batteryS: goggles.state.batteryS,
      glare: goggles.glareAmount,
      brightBehindCrosshair: goggles.lookingAtLight(camera.position, cameraDir, CROSSHAIR_PROBE_M),
      respawnS: playing && !alive() && !frozen && !outOfRound ? self.respawnS : null,
      protectedS: playing ? self.protectedS : 0,
      pickup,
      crosshairOff: interference || outOfRound,
    },
    camera,
    practiceTools() ? dummies.labels() : [],
  );
  statusHud.update(
    dt,
    {
      alive: living && mode === 'player',
      grenades: gear.grenades,
      selected: gear.selected,
      preparing: gear.preparing,
      medkits: gear.medkits,
      healingS: gear.healingS,
      status,
      smoke: living ? grenadeView.smokeAt(camera.position) : 0,
      warnings: living ? grenadeView.warnings(player.body) : [],
      keys: { grenadeThrow: keyLabel('grenadeThrow'), grenadeNext: keyLabel('grenadeNext'), medkit: keyLabel('medkit') },
    },
    camera,
  );
  if (touch.visible) {
    touch.update({
      alive: living && mode === 'player',
      spectating: outOfRound && spectator.target !== 0,
      weapon: gunDef.id,
      aimButton: gunDef.scope || settings.current.aimButton,
      grenades: gear.grenades.length,
      grenadeLetter: gear.selected ? GRENADE_STYLE.letter[gear.selected] : '',
      grenadeColor: gear.selected ? GRENADE_STYLE.neon[gear.selected] : '',
      medkits: gear.medkits,
      pickup: pickup?.action === true,
      nightVision: goggles.state.on,
      aimBlocked: loadout.reloadS > 0 || loadout.switchS > 0 || gear.preparing || gear.healing,
    });
  }
  updateMinimap(now, playing && !frozen);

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

function setCameraFov(fov: number): void {
  if (camera.fov === fov) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/** A quién le pegan los disparos propios: los enemigos y, en práctica, los muñecos. */
function shootTargets(): ReturnType<typeof enemyTargets> {
  return [...(practiceTools() ? dummies.targets() : []), ...enemyTargets()];
}

/** El humo tapa al enemigo: ni la asistencia ni el disparo automático lo encuentran. */
const behindSmoke = (ray: Ray, distM: number): boolean => grenadeView.smokeBlocks(ray, distM);

/** Ayudas táctiles (Ajustes → Controles): la asistencia frena el giro cerca de un enemigo; el disparo automático aprieta el gatillo. */
function updateTouchAids(nowMs: number, busy: boolean): void {
  touch.slowdown = 1;
  touch.autoTrigger = false;
  if (!touch.visible) return;
  const { aimAssist, autoFire } = settings.current;
  if (!aimAssist && !autoFire) return;
  const eye = player.eyePosition(tmpB);
  const [dx, dy, dz] = aimDirection(player.yaw, player.pitch);
  const ray: Ray = { ox: eye.x, oy: eye.y, oz: eye.z, dx, dy, dz };
  const targets = shootTargets();
  if (aimAssist) touch.slowdown = aimSlowdown(playWorld, ray, targets, behindSmoke);
  const gun = activeWeapon(weapons.loadout);
  // Las semiautomáticas disparan una vez por apretón: el gatillo se suelta cada tanto.
  if (autoFire && !busy && (gun.automatic || Math.floor(nowMs / AUTO_TAP_MS) % 2 === 0)) {
    touch.autoTrigger = onTarget(playWorld, ray, targets, Math.min(gun.rangeM, AIM_ASSIST_RANGE_M), behindSmoke);
  }
}

/** Minimapa: tú, la zona y los aliados (en los modos por equipos); los enemigos nunca. */
function updateMinimap(nowMs: number, visible: boolean): void {
  minimap.visible = visible;
  if (!visible || (device === 'mobile' && !minimap.open)) return;
  const mine = teams.get(localId) ?? null;
  const allies: MinimapPoint[] = [];
  if (mine !== null) {
    for (const [id, team] of teams) {
      const pose = team === mine && id !== localId ? remotePlayers.pose(id) : null;
      if (pose) allies.push({ x: pose.x, z: pose.z, color: TEAM_COLORS[mine] });
    }
  }
  const at = alive() && mode === 'player' ? player.body : camera.position;
  minimap.update(
    {
      x: at.x,
      z: at.z,
      yaw: Math.atan2(-cameraDir.x, -cameraDir.z),
      color: localColor,
      royale: MODES[roomMode].objective === 'survival',
      allies,
      hill: minimapHill,
      ...minimapCircles,
    },
    nowMs,
  );
}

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

