import {
  BoxGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { Random } from '@cybershoot/shared/random';
import { hexToRgb } from './color';
import { SKYLINE_STYLE, type WorldTheme } from './style';

// Ciudad lejana: un anillo de edificios-silueta alrededor del mapa, con ventanas y franjas de
// neón, que sale de la bruma. Es solo decorado (sin colisión) y cuesta un draw call.

/** Los edificios nacen por debajo del suelo para que su base quede siempre en la bruma. */
const BASE_Y_M = -20;

const vertexShader = /* glsl */ `
  attribute vec4 aAccent;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec4 vAccent;
  varying float vFromTop;
  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vAccent = aAccent;
    // Metros por debajo de la azotea (la caja va de y = 0 a 1 antes de escalar).
    vFromTop = (1.0 - position.y) * length(instanceMatrix[1].xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uFogColor;
  uniform float uHaze;
  uniform vec2 uCell;
  uniform float uLit;
  uniform float uWindowBrightness;
  uniform vec3 uWindowColors[${SKYLINE_STYLE.windowColors.length}];
  uniform float uAccentBrightness;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec4 vAccent;
  varying float vFromTop;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 color = uColor * (n.y > 0.5 ? 0.75 : (abs(n.x) > abs(n.z) ? 1.0 : 0.85));
    if (n.y < 0.5) {
      // Ventanas en una grilla por coordenadas del mundo.
      float u = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
      vec2 g = vec2(u, vWorld.y) / uCell;
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float lit = step(hash12(cell + vAccent.w * 37.0), uLit);
      vec3 windowColor = uWindowColors[int(floor(hash12(cell * 1.7 + vAccent.w) * ${SKYLINE_STYLE.windowColors.length}.0))];
      float inside = step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.7);
      // Lejos, cuando la celda mide menos de un píxel, las ventanas se promedian (sin parpadeo).
      float tiny = smoothstep(0.35, 0.9, max(fwidth(g).x, fwidth(g).y));
      float amount = mix(inside * lit, uLit * 0.16, tiny) * step(4.0, vFromTop);
      color = mix(color, windowColor * uWindowBrightness, amount);
      // Franja de neón bajo la azotea (solo algunos edificios).
      if (vAccent.r + vAccent.g + vAccent.b > 0.0 && vFromTop > 2.5 && vFromTop < 4.0) {
        color = vAccent.rgb * uAccentBrightness;
      }
    }
    // Bruma: la base se funde con la niebla; arriba queda un velo leve.
    float haze = 1.0 - smoothstep(0.0, uHaze, vWorld.y);
    color = mix(color, uFogColor, 0.15 + 0.8 * haze);
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** `center` = centro del mapa en metros (x, z). */
export function createSkyline(theme: WorldTheme, center: { x: number; z: number }): InstancedMesh {
  const s = SKYLINE_STYLE;
  const geometry = new BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);

  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uColor: { value: new Vector3(...hexToRgb(s.color)) },
      uFogColor: { value: new Vector3(...hexToRgb(theme.fog.color)) },
      uHaze: { value: s.hazeHeightM },
      uCell: { value: new Vector2(...s.windowCellM) },
      uLit: { value: s.windowLit },
      uWindowBrightness: { value: s.windowBrightness },
      uWindowColors: { value: s.windowColors.map((c) => new Vector3(...hexToRgb(c))) },
      uAccentBrightness: { value: s.accentBrightness },
    },
  });

  const mesh = new InstancedMesh(geometry, material, s.count);
  mesh.name = 'skyline';
  mesh.frustumCulled = false;
  const accents = new Float32Array(s.count * 4);
  const rng = new Random(s.seed);
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const up = new Vector3(0, 1, 0);

  for (let i = 0; i < s.count; i++) {
    const angle = rng.next() * Math.PI * 2;
    const t = rng.next();
    const distance = s.ringMinM + (s.ringMaxM - s.ringMinM) * t;
    const width = rng.range(s.widthM[0], s.widthM[1]);
    const depth = rng.range(s.widthM[0], s.widthM[1]);
    const tall = rng.range(s.heightM[0], s.heightM[1]) * (1 - s.heightByDistance + s.heightByDistance * (0.4 + t));
    rotation.setFromAxisAngle(up, rng.next() * Math.PI);
    matrix.compose(
      new Vector3(center.x + Math.cos(angle) * distance, BASE_Y_M, center.z + Math.sin(angle) * distance),
      rotation,
      new Vector3(width, tall - BASE_Y_M, depth),
    );
    mesh.setMatrixAt(i, matrix);
    if (rng.chance(s.accentChance)) {
      const [r, g, b] = hexToRgb(rng.pick(s.windowColors.slice(1)));
      accents.set([r, g, b], i * 4);
    }
    accents[i * 4 + 3] = rng.next() * 100;
  }
  mesh.instanceMatrix.needsUpdate = true;
  geometry.setAttribute('aAccent', new InstancedBufferAttribute(accents, 4));
  return mesh;
}
