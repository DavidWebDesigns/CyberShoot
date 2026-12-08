import { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { VIEW_DISTANCE_M, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { DEFAULT_MAP_ID, getMap } from '@cybershoot/shared/maps/index';
import type { PointOfInterest } from '@cybershoot/shared/maps/mapDef';
import type { MoveInput } from '@cybershoot/shared/physics';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import { FreeCamera } from './camera/freeCamera';
import { SLOT_ACTIONS } from './input/actions';
import { KeyboardMouseInput } from './input/keyboardMouse';
import { connectToServer, type ConnectionStatus } from './net/connection';
import { LocalPlayer } from './player/localPlayer';
import { createBeacons } from './render/beacon';
import { createSky } from './render/sky';
import { createSkyline } from './render/skyline';
import { NIGHT_THEME, UNDERWATER_STYLE } from './render/style';
import { createWorldMaterials } from './render/worldMaterial';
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
underwaterEl.style.background = UNDERWATER_STYLE.color;
underwaterEl.style.opacity = String(UNDERWATER_STYLE.opacity);

// ── Render ──────────────────────────────────────────────────────────
const MAX_PIXEL_RATIO = 1.5;
const MAX_FRAME_DT_S = 0.1;
const CAMERA_FOV = 75;
const CAMERA_NEAR_M = 0.05;
const CAMERA_FAR_M = 3000;

const map = getMap(DEFAULT_MAP_ID);
const viewDistanceM = VIEW_DISTANCE_M;

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
appEl.appendChild(renderer.domElement);

const scene = new Scene();
const camera = new PerspectiveCamera(CAMERA_FOV, window.innerWidth / window.innerHeight, CAMERA_NEAR_M, CAMERA_FAR_M);
scene.add(camera);
scene.add(createSky(NIGHT_THEME));
scene.add(createSkyline(NIGHT_THEME, { x: (map.size.x * VOXEL_SIZE_M) / 2, z: (map.size.z * VOXEL_SIZE_M) / 2 }));
const beacons = createBeacons(map.beaconSigns, NIGHT_THEME);
scene.add(beacons.root);

const materials = createWorldMaterials(NIGHT_THEME, viewDistanceM);
const world = new VoxelWorld(map.id, materials, viewDistanceM, (stats) => {
  console.info(
    `[world] mapa "${map.name}" generado en ${stats.buildMs.toFixed(0)} ms · luz en ${stats.lightMs.toFixed(0)} ms ` +
      `(${stats.lightSources} fuentes, ${stats.litChunks} chunks con luz) · ${stats.memoryMB.toFixed(1)} MB`,
  );
});
scene.add(world.root);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ── Colisión: el hilo principal genera su propia copia del mapa ─────
// El worker tiene otra para la luz y las mallas. Las dos salen del mismo código y semilla,
// igual que la del servidor.
const collisionStart = performance.now();
const grid = new VoxelGrid(map.size.x, map.size.y, map.size.z);
map.build(grid);
console.info(`[physics] mapa de colisión listo en ${(performance.now() - collisionStart).toFixed(0)} ms`);

// ── Jugador y cámara libre ──────────────────────────────────────────
const input = new KeyboardMouseInput(renderer.domElement);
const freeCamera = new FreeCamera(camera);

function voxelsToMeters(v: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(v.x * VOXEL_SIZE_M, v.y * VOXEL_SIZE_M, v.z * VOXEL_SIZE_M);
}

const startPoi = map.pointsOfInterest.find((p) => p.id === new URLSearchParams(location.search).get('at')) ?? map.pointsOfInterest[0]!;
const player = new LocalPlayer(grid, voxelsToMeters(startPoi.pos));
player.lookAt(voxelsToMeters(startPoi.lookAt));

/** 'player' = primera persona con física; 'fly' = cámara libre (solo en desarrollo, tecla F). */
let mode: 'player' | 'fly' = 'player';

function goTo(poi: PointOfInterest): void {
  if (mode === 'fly') {
    freeCamera.setPose(voxelsToMeters(poi.pos), voxelsToMeters(poi.lookAt));
  } else {
    player.teleport(voxelsToMeters(poi.pos));
    player.lookAt(voxelsToMeters(poi.lookAt));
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

// En desarrollo: cámara libre con F, y un acceso desde la consola (y para pruebas automáticas).
let scriptedMove: Partial<MoveInput> | undefined;
if (import.meta.env.DEV) {
  for (const el of helpEl.querySelectorAll<HTMLElement>('[data-dev]')) el.hidden = false;
  Object.assign(window, {
    cybershoot: {
      goTo: (id: string) => {
        const poi = map.pointsOfInterest.find((p) => p.id === id);
        if (poi) goTo(poi);
        return poi?.label ?? `no existe "${id}"; hay: ${map.pointsOfInterest.map((p) => p.id).join(', ')}`;
      },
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
      setMode,
      /** Entrada simulada para el jugador (p. ej. { forward: 1, jump: true }); sin argumento, la quita. */
      move: (override?: Partial<MoveInput>) => {
        scriptedMove = override;
      },
      player: () => ({ ...player.body, yaw: player.yaw, pitch: player.pitch }),
      stats: () => ({ fps: lastFps, ...world.streamStats(), calls: renderer.info.render.calls }),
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
const cameraDir = new Vector3();

renderer.setAnimationLoop((now) => {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(rawDt, MAX_FRAME_DT_S);
  last = now;
  elapsed += dt;

  SLOT_ACTIONS.forEach((action, i) => {
    const poi = map.pointsOfInterest[i];
    if (poi && input.wasPressed(action)) goTo(poi);
  });
  if (import.meta.env.DEV && input.wasPressed('toggleFly')) setMode(mode === 'fly' ? 'player' : 'fly');

  if (mode === 'player') {
    player.update(dt, input, scriptedMove);
    player.applyToCamera(camera);
  } else {
    freeCamera.update(dt, input);
  }
  input.endFrame();
  underwaterEl.hidden = !(mode === 'player' && player.body.headUnderwater);

  camera.getWorldDirection(cameraDir);
  world.update(camera.position, cameraDir, elapsed);
  materials.update(elapsed);
  beacons.update(elapsed);
  renderer.render(scene, camera);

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

connectToServer(showStatus);
