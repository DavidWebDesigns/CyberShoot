import { MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { PLAYER_HP, VIEW_DISTANCE_M, VOXEL_SIZE_M, WEAPON_SWITCH_S } from '@cybershoot/shared/constants';
import type { HitPart } from '@cybershoot/shared/hitscan';
import { activeGun, activeWeapon, currentSpreadDeg, givePrimary } from '@cybershoot/shared/loadout';
import { DEFAULT_MAP_ID, getMap } from '@cybershoot/shared/maps/index';
import type { PointOfInterest } from '@cybershoot/shared/maps/mapDef';
import type { MoveInput } from '@cybershoot/shared/physics';
import { VoxelGrid } from '@cybershoot/shared/voxelGrid';
import type { WeaponId } from '@cybershoot/shared/weapons';
import { FreeCamera } from './camera/freeCamera';
import { Hud } from './hud/hud';
import { KeyboardMouseInput, type MouseLookMode } from './input/keyboardMouse';
import { connectToServer, type ConnectionStatus } from './net/connection';
import { Goggles } from './player/goggles';
import { LocalPlayer } from './player/localPlayer';
import { PlayerWeapons, type ShotReport, type WeaponsOverride } from './player/weapons';
import { ActorMaterials } from './render/actorMaterial';
import { createBeacons } from './render/beacon';
import { Effects } from './render/effects';
import { NightVisionPass } from './render/nightVision';
import { SceneLighting } from './render/sceneUniforms';
import { createSky } from './render/sky';
import { createSkyline } from './render/skyline';
import { ACTOR_LIGHT, NIGHT_THEME, NIGHT_VISION_THEME, PLAYER_DEFAULT_NEON, UNDERWATER_STYLE } from './render/style';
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
const weapons = new PlayerWeapons(grid);
const goggles = new Goggles(map, grid);
const dummies = new TrainingDummies(map, grid, actorMaterials);
scene.add(dummies.root);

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

// ── Disparos: efectos, daño a los muñecos y HUD ─────────────────────
const muzzle = new Vector3();
const bulletEnd = new Vector3();
const bulletNormal = new Vector3();

function handleShot(report: ShotReport): void {
  // Boca del cañón en el mundo (aproximada desde el arma en primera persona), para la trazadora y la luz.
  viewmodel.muzzleOffset(muzzle).applyQuaternion(camera.quaternion).add(camera.position);
  effects.muzzleLight(muzzle);
  // Los perdigones que pegan en el mismo blanco se suman en un solo número de daño.
  const perTarget = new Map<number, { damage: number; part: HitPart; point: Vector3 }>();
  for (const bullet of report.bullets) {
    bulletEnd.set(bullet.dx, bullet.dy, bullet.dz).multiplyScalar(bullet.distanceM).add(report.eye);
    effects.tracer(muzzle, bulletEnd, PLAYER_DEFAULT_NEON);
    if (bullet.wall) {
      effects.wallImpact(bulletEnd, bulletNormal.set(bullet.wall.nx, bullet.wall.ny, bullet.wall.nz));
    } else if (bullet.target) {
      effects.bodyImpact(bulletEnd, report.eye);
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

// En desarrollo: cámara libre con F, y un acceso desde la consola (y para pruebas automáticas).
let scriptedMove: Partial<MoveInput> | undefined;
const scriptedWeapons: WeaponsOverride = {};
let scriptedClicks = 0;
let scriptedNvToggle = false;
if (import.meta.env.DEV) {
  for (const el of helpEl.querySelectorAll<HTMLElement>('[data-dev]')) el.hidden = false;
  Object.assign(window, {
    cybershoot: {
      goTo: (id: string) => {
        const poi = places.find((p) => p.id === id);
        if (poi) goTo(poi);
        return poi?.label ?? `no existe "${id}"; hay: ${places.map((p) => p.id).join(', ')}`;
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
      give: (weapon: WeaponId) => givePrimary(weapons.loadout, weapon),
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
        weapon: activeWeapon(weapons.loadout).id,
        gun: { ...activeGun(weapons.loadout) },
        loadout: { ...weapons.loadout },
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

  if (input.wasPressed('nextPlace')) {
    placeIndex = (placeIndex + 1) % places.length;
    goTo(places[placeIndex]!);
  }
  if (import.meta.env.DEV && input.wasPressed('toggleFly')) setMode(mode === 'fly' ? 'player' : 'fly');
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
  if (mode === 'player') {
    // Apuntar acerca la cámara (zoom) y achica el giro del mouse en la misma proporción.
    const aim = loadout.aim * loadout.aim * (3 - 2 * loadout.aim);
    const fov = MathUtils.lerp(CAMERA_FOV, weapon.aimFovDeg, aim);
    const lookScale = Math.tan(MathUtils.degToRad(fov / 2)) / Math.tan(MathUtils.degToRad(CAMERA_FOV / 2));
    player.update(dt, input, { speedMult: weapon.moveSpeedMult, lookScale, override: scriptedMove });
    player.applyToCamera(camera, weapons.kick);
    const events = weapons.update(dt, input, player, () => dummies.targets(), handleShot, {
      ...scriptedWeapons,
      trigger: clickTrigger ?? scriptedWeapons.trigger,
    });
    shotsThisFrame = events.shots.length;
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

  // Gafas de visión nocturna y encandilamiento.
  const nv = goggles.update(dt, input.wasPressed('nightVision') || scriptedNvToggle, camera.position, cameraDir);
  scriptedNvToggle = false;
  if (nv.denied) hud.showHint('GAFAS SIN BATERÍA');
  if (nv.depleted) hud.showHint('BATERÍA AGOTADA');
  input.endFrame();
  underwaterEl.hidden = !(mode === 'player' && player.body.headUnderwater);

  dummies.update(dt, elapsed);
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
      // Nada daña al jugador todavía (la fase 5 trae el daño en red y las caídas).
      hp: PLAYER_HP,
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
      scoped: mode === 'player' && scoped,
      nvLevel: goggles.level,
      nvOn: goggles.state.on,
      batteryS: goggles.state.batteryS,
      glare: goggles.glareAmount,
      brightBehindCrosshair: goggles.lookingAtLight(camera.position, cameraDir, CROSSHAIR_PROBE_M),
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
  if (mode === 'player') {
    renderer.clearDepth();
    renderer.render(viewmodel.scene, viewmodel.camera);
  }
  if (nvActive) nightVisionPass.composite(goggles.level, elapsed);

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
