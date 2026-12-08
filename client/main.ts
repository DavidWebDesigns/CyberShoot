import { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { VIEW_DISTANCE_M, VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { DEFAULT_MAP_ID, getMap } from '@cybershoot/shared/maps/index';
import type { PointOfInterest } from '@cybershoot/shared/maps/mapDef';
import { FreeCamera } from './camera/freeCamera';
import { SLOT_ACTIONS } from './input/actions';
import { KeyboardMouseInput } from './input/keyboardMouse';
import { connectToServer, type ConnectionStatus } from './net/connection';
import { createBeacons } from './render/beacon';
import { createSky } from './render/sky';
import { createSkyline } from './render/skyline';
import { NIGHT_THEME } from './render/style';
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
const loadingEl = getElement('loading');

// ── Render ──────────────────────────────────────────────────────────
const MAX_PIXEL_RATIO = 1.5;
const MAX_FRAME_DT_S = 0.1;
const CAMERA_FOV = 75;
const CAMERA_NEAR_M = 0.1;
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

// ── Cámara libre ────────────────────────────────────────────────────
const input = new KeyboardMouseInput(renderer.domElement);
const freeCamera = new FreeCamera(camera);

function voxelsToMeters(v: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(v.x * VOXEL_SIZE_M, v.y * VOXEL_SIZE_M, v.z * VOXEL_SIZE_M);
}

function goTo(poi: PointOfInterest): void {
  freeCamera.setPose(voxelsToMeters(poi.pos), voxelsToMeters(poi.lookAt));
  placeEl.textContent = `Lugar: ${poi.label}`;
}

const startPoi = map.pointsOfInterest.find((p) => p.id === new URLSearchParams(location.search).get('at')) ?? map.pointsOfInterest[0];
if (startPoi) goTo(startPoi);

// En desarrollo, un acceso para mover la cámara desde la consola (y para pruebas automáticas).
if (import.meta.env.DEV) {
  Object.assign(window, {
    cybershoot: {
      goTo: (id: string) => {
        const poi = map.pointsOfInterest.find((p) => p.id === id);
        if (poi) goTo(poi);
        return poi?.label ?? `no existe "${id}"; hay: ${map.pointsOfInterest.map((p) => p.id).join(', ')}`;
      },
      setPose: (x: number, y: number, z: number, tx: number, ty: number, tz: number) =>
        freeCamera.setPose(new Vector3(x, y, z), new Vector3(tx, ty, tz)),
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
  freeCamera.update(dt, input);
  input.endFrame();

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

function updateWorldHud(): void {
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
