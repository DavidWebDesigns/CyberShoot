import {
  Color,
  EdgesGeometry,
  Fog,
  GridHelper,
  HemisphereLight,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  WebGLRenderer,
} from 'three';

// Escena de prueba de la fase 0: solo confirma que Three.js renderiza.
// La fase 1 la reemplaza por el mapa real (y los colores pasan a render/style.ts).
const BACKGROUND = 0x07040f;
const NEON_CYAN = 0x00e5ff;
const NEON_MAGENTA = 0xff2bd6;
const GRID_DIM = 0x2a1650;
const MAX_PIXEL_RATIO = 2;
const MAX_FRAME_DT_S = 0.1;

export function createDemoScene(container: HTMLElement, onFrame: (dtSeconds: number) => void): void {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.fog = new Fog(BACKGROUND, 6, 28);

  const camera = new PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 2.2, 6);
  camera.lookAt(0, 1.2, 0);

  scene.add(new GridHelper(60, 60, NEON_MAGENTA, GRID_DIM));
  scene.add(new HemisphereLight(0x5b3bff, BACKGROUND, 0.8));

  // Un "núcleo" low poly: caras planas oscuras con aristas de neón.
  const coreGeometry = new IcosahedronGeometry(1, 0);
  const core = new Mesh(
    coreGeometry,
    new MeshStandardMaterial({
      color: 0x140c26,
      emissive: NEON_CYAN,
      emissiveIntensity: 0.12,
      flatShading: true,
      roughness: 0.45,
      metalness: 0.5,
    }),
  );
  core.add(new LineSegments(new EdgesGeometry(coreGeometry), new LineBasicMaterial({ color: NEON_CYAN })));
  scene.add(core);

  const magentaLight = new PointLight(NEON_MAGENTA, 40, 14);
  const cyanLight = new PointLight(NEON_CYAN, 40, 14);
  scene.add(magentaLight, cyanLight);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let elapsed = 0;
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_DT_S);
    last = now;
    elapsed += dt;

    core.rotation.x += dt * 0.4;
    core.rotation.y += dt * 0.7;
    core.position.y = 1.4 + Math.sin(elapsed * 1.5) * 0.15;
    magentaLight.position.set(Math.cos(elapsed) * 3, 2.5, Math.sin(elapsed) * 3);
    cyanLight.position.set(-Math.cos(elapsed) * 3, 0.8, -Math.sin(elapsed) * 3);

    renderer.render(scene, camera);
    onFrame(dt);
  });
}
