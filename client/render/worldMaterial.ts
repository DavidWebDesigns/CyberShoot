import {
  DataTexture,
  FloatType,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import { BLOCK_TABLE_SIZE } from '@cybershoot/shared/blocks';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import type { ZoneCircle } from '@cybershoot/shared/zone';
import { BLOCK_STYLES, MISSING_BLOCK_COLOR, ZONE_STYLE, type WorldTheme } from './style';
import { hexToRgb } from './color';
import { SCENE_UNIFORMS_GLSL, type SceneUniforms } from './sceneUniforms';

// Un solo shader para todo el mundo voxel (docs/arte.md → "Reglas técnicas del estilo").
// Recibe por vértice el bloque, la cara, la luz de neones (RGB), la luz ambiental (A) y la AO;
// los colores y patrones de cada bloque los lee de una textura de paleta armada desde style.ts.
// Tres variantes: sólido, recortado (rejas, barandas: descarta píxeles) y agua (translúcida).
// Con la visión nocturna (uNv) convierte la luz a brillo, la amplifica, suma el iluminador
// infrarrojo de las gafas y dibuja el grid en los bordes de los voxeles; el verde lo pone el
// pase de pantalla (nightVision.ts). Los fogonazos suman luz al instante (sceneUniforms.ts).
// En Último en pie, lo que queda fuera de la zona que se cierra "se desconecta": solo las líneas
// del grid de los voxeles, en gris y parpadeando, sin caras (docs/modos.md → "el mundo se
// des-renderiza"); en la franja del borde los bloques se apagan de a uno, con un brillo rojo.

const VERTEX = /* glsl */ `
attribute vec4 aLight;
attribute vec4 aInfo;
uniform float uVoxelSize;
uniform float uWaterDrop;
varying vec3 vVoxelPos;
varying vec3 vWorldPos;
varying vec4 vLight;
varying float vAo;
varying float vViewDist;
flat varying int vBlock;
flat varying int vFace;

void main() {
  vBlock = int(aInfo.x + 0.5);
  vFace = int(aInfo.y + 0.5);
  vAo = aInfo.z / 3.0;
  vLight = aLight;
  vec3 pos = position;
#ifdef WATER
  if (vFace == 2) pos.y -= uWaterDrop;
#endif
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorldPos = world.xyz;
  vVoxelPos = world.xyz / uVoxelSize;
  vec4 mv = viewMatrix * world;
  vViewDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;

uniform sampler2D uPalette;
uniform float uTime;
uniform vec3 uAmbientColor;
uniform float uLightStrength;
uniform float uLightGamma;
uniform float uFaceShade[6];
uniform float uAoStrength;
uniform float uCellJitter;
uniform float uSeamDarken;
uniform float uEmissiveMax;
uniform vec3 uGridColor;
uniform float uGridStrength;
uniform float uWetReflect;
uniform float uPuddleScale;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogStart;
uniform float uFogEnd;
uniform float uFogEmissiveResist;
uniform vec3 uWaterDeep;
uniform vec3 uWaterShallow;
uniform float uWaterAlpha;
uniform float uWaterReflect;
uniform float uWaterRipple;
uniform vec2 uZoneCenter;
uniform float uZoneRadius;
uniform float uZoneBand;
uniform vec3 uZoneWire;
uniform vec3 uZoneGlow;

varying vec3 vVoxelPos;
varying vec3 vWorldPos;
varying vec4 vLight;
varying float vAo;
varying float vViewDist;
flat varying int vBlock;
flat varying int vFace;
${SCENE_UNIFORMS_GLSL}

// Patrones (mismos números que BlockPattern en style.ts).
#define P_PANELS 1
#define P_GRID 2
#define P_RIBS 3
#define P_RINGS 4
#define P_FENCE 5
#define P_GRATE 6
#define P_RAILING 7
#define P_LADDER 8
#define P_SCREEN 9
#define P_NEON 10

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 faceNormal(int f) {
  if (f == 0) return vec3(1.0, 0.0, 0.0);
  if (f == 1) return vec3(-1.0, 0.0, 0.0);
  if (f == 2) return vec3(0.0, 1.0, 0.0);
  if (f == 3) return vec3(0.0, -1.0, 0.0);
  if (f == 4) return vec3(0.0, 0.0, 1.0);
  return vec3(0.0, 0.0, -1.0);
}
// Coordenadas en el plano de la cara (en voxeles). En caras laterales, y = altura.
vec2 faceUV(int f, vec3 p) {
  if (f < 2) return p.zy;
  if (f < 4) return p.xz;
  return p.xy;
}
// Distancia (en voxeles) a la línea más cercana de una grilla de lado "size".
float lineDist(vec2 uv, float size) {
  vec2 q = fract(uv / size);
  vec2 d = min(q, 1.0 - q) * size;
  return min(d.x, d.y);
}
float lineMask(vec2 uv, float size, float halfWidth) {
  float aa = max(fwidth(uv.x), fwidth(uv.y)) * 1.2;
  return 1.0 - smoothstep(halfWidth, halfWidth + aa, lineDist(uv, size));
}
vec3 voxelLight() {
  return pow(vLight.rgb, vec3(uLightGamma)) * uLightStrength;
}
// Zona que se cierra: cuánto afuera está el píxel (m; negativo = adentro).
float zoneOutside() {
  return length(vWorldPos.xz - uZoneCenter) - uZoneRadius;
}
// Parpadeo del wireframe de afuera (por celda, a saltos).
float zoneFlicker(float seed) {
  return 0.55 + 0.45 * step(0.18, hash12(vec2(floor(uTime * 12.0), seed * 37.0)));
}
// Wireframe de afuera: las líneas del grid de la cara; a lo lejos, cuando se amontonan en pocos
// píxeles, se apagan (si no, la distancia se ve como un ruido blanco). 0 = no se dibuja.
float zoneWire(vec2 uv) {
  float density = max(fwidth(uv.x), fwidth(uv.y));
  float fade = 1.0 - smoothstep(0.1, 0.3, density);
  return lineMask(uv, 1.0, 0.04) * fade;
}
vec3 applyFog(vec3 color, float resist) {
  float f = smoothstep(uFogStart, uFogEnd, vViewDist) * (1.0 - resist);
  // Con visión nocturna, la niebla es negra: lo lejano se pierde.
  return mix(color, uFogColor * (1.0 - 0.85 * uNv), f);
}

#ifdef WATER
void main() {
  // Afuera de la zona: el agua también queda en wireframe.
  if (zoneOutside() > 0.0) {
    float wire = zoneWire(vVoxelPos.xz);
    if (wire < 0.5) discard;
    gl_FragColor = vec4(applyFog(uZoneWire * wire * zoneFlicker(hash12(floor(vVoxelPos.xz))), 0.6), 0.8);
    return;
  }
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;
  float t = uTime * uWaterRipple;
  float ripple = 0.5 * (noise2(p * 0.55 + vec2(t * 0.35, t * 0.22)) + noise2(p * 1.4 - vec2(t * 0.28, -t * 0.41)));
  float fres = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 4.0);
  vec3 light = voxelLight() + flashLight(vWorldPos, vec3(0.0, 1.0, 0.0));
  float ambient = vLight.a;
  vec3 base = mix(uWaterDeep, uWaterShallow, 0.25 + 0.5 * ripple) * (uAmbientColor * ambient + light * 0.6);
  // Reflejo falso: el cielo cerca del horizonte y la luz de los neones, cortados por las ondas.
  float streak = smoothstep(0.42, 0.85, ripple);
  vec3 color = base;
#ifdef REFLECTIONS
  color += uSkyHorizon * fres * 0.9 * ambient + light * (0.25 + 0.75 * streak) * uWaterReflect * 0.45;
#endif
  if (uNv > 0.0) {
    float nv = luma(color) * uNvGain + nvIlluminator(vViewDist) * (0.25 + 0.35 * ripple);
    color = mix(color, vec3(nv), uNv);
  }
  float alpha = mix(uWaterAlpha, 0.98, fres);
  gl_FragColor = vec4(applyFog(color, 0.0), alpha);
}
#else
void main() {
  vec4 style = texelFetch(uPalette, ivec2(vBlock, 0), 0);
  vec4 params = texelFetch(uPalette, ivec2(vBlock, 1), 0);
  int pattern = int(params.x + 0.5);
  float panel = params.y;
  vec3 n = faceNormal(vFace);
  vec2 uv = faceUV(vFace, vVoxelPos);
  bool side = vFace != 2 && vFace != 3;
  vec3 cell = floor(vVoxelPos - n * 0.5);

  // Afuera de la zona: solo las líneas del grid (en la franja del borde, algunas celdas siguen enteras).
  float zone = zoneOutside();
  float zoneGlow = 0.0;
  if (zone > 0.0) {
    float cellSeed = hash13(cell);
    float band = clamp(zone / uZoneBand, 0.0, 1.0);
    if (cellSeed < band) {
      float wire = zoneWire(uv);
      if (wire < 0.5) discard;
      gl_FragColor = vec4(applyFog(uZoneWire * wire * zoneFlicker(cellSeed), 0.6), 1.0);
      return;
    }
    zoneGlow = (1.0 - band) * zoneFlicker(cellSeed);
  }

#ifdef CUTOUT
  bool keep = true;
  if (pattern == P_FENCE) {
    vec2 g = uv * 3.0;
    keep = abs(fract(g.x + g.y) - 0.5) > 0.4 || abs(fract(g.x - g.y) - 0.5) > 0.4;
  } else if (pattern == P_GRATE) {
    vec2 g = fract(uv * 4.0);
    keep = g.x < 0.28 || g.y < 0.28;
  } else if (pattern == P_RAILING) {
    if (side) {
      float fy = fract(uv.y);
      keep = fy > 0.76 || abs(fy - 0.4) < 0.06 || fract(uv.x * 0.5) < 0.1;
    } else {
      keep = abs(fract(uv.x) - 0.5) < 0.12 || abs(fract(uv.y) - 0.5) < 0.12;
    }
  } else if (pattern == P_LADDER) {
    keep = side && (fract(uv.y * 2.0) < 0.2 || fract(uv.x) < 0.12 || fract(uv.x) > 0.88);
  }
  if (!keep) discard;
#endif

  // Brillo propio (neones, lámparas, pantallas): no les afecta la luz.
  float emissive = style.a;
  if (emissive > 0.0) {
    float h = hash13(cell);
    float flick = 1.0;
    if (h < params.w) {
      float burst = step(0.7, sin(uTime * 0.6 + h * 40.0));
      float k = hash12(vec2(floor(uTime * 14.0), h * 91.0));
      flick = 1.0 - burst * step(0.55, k) * 0.85;
    }
    vec3 c = style.rgb;
    if (pattern == P_SCREEN) {
      float scan = 0.72 + 0.28 * sin(uv.y * 25.0 - uTime * 5.0);
      float glitch = step(0.96, hash12(vec2(floor(uTime * 8.0), floor(uv.y * 2.0))));
      c = mix(c, vec3(0.1, 0.95, 0.9), glitch * 0.6) * scan;
    }
    vec3 color = c * emissive * uEmissiveMax * flick;
    if (uNv > 0.0) color = mix(color, vec3(luma(color) * uNvEmissiveGain), uNv);
    gl_FragColor = vec4(applyFog(color, uFogEmissiveResist), 1.0);
    return;
  }

  vec3 albedo = style.rgb;
  // Facetado: cada voxel (o cada panel) con un brillo un poco distinto.
  vec3 jitterCell = panel > 0.0 ? floor(vVoxelPos / panel - n * 0.01) : cell;
  albedo *= 1.0 + (hash13(jitterCell) - 0.5) * uCellJitter;

  if (pattern == P_PANELS) {
    albedo *= 1.0 - lineMask(uv, panel, 0.035) * uSeamDarken;
  } else if (pattern == P_RIBS && side) {
    albedo *= mix(0.82, 1.08, step(0.5, fract(uv.x * 2.0)));
  } else if (pattern == P_RINGS) {
    vec2 ringUV = side ? vec2(uv.x, 0.5) : uv;
    albedo *= 1.0 - lineMask(ringUV, panel, 0.08) * uSeamDarken * 1.5;
  }

  vec3 light = voxelLight() + flashLight(vWorldPos, n);
  float shade = uFaceShade[vFace];
  float ao = mix(1.0 - uAoStrength, 1.0, vAo);
  vec3 color = albedo * (uAmbientColor * vLight.a * shade + light * mix(0.7, 1.0, shade)) * ao;

#ifdef REFLECTIONS
  // Piso mojado: charcos que reflejan la luz de los neones (reflejo falso).
  float wet = params.z;
  if (wet > 0.0 && vFace == 2) {
    float puddle = smoothstep(0.48, 0.62, noise2(vVoxelPos.xz * uPuddleScale));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.0);
    float shimmer = 0.75 + 0.25 * noise2(vVoxelPos.xz * 1.7 + uTime * 0.15);
    vec3 reflection = (light * 0.55 + uSkyHorizon * 0.35 * vLight.a) * (0.25 + 0.75 * fres) * shimmer;
    color = mix(color, color * 0.55 + reflection * uWetReflect, puddle * wet);
  }
#endif

  // Grid holográfico tenue (solo pisos y paredes técnicas).
  if (pattern == P_GRID) {
    float pulse = 0.7 + 0.3 * sin(uTime * 1.3 - (vVoxelPos.x + vVoxelPos.z) * 0.08);
    color += uGridColor * lineMask(uv, 1.0, 0.03) * uGridStrength * pulse * vLight.a;
  }

  // Visión nocturna: brillo amplificado + iluminador infrarrojo + grid en los bordes de los voxeles.
  if (uNv > 0.0) {
    float ir = nvIlluminator(vViewDist) * shade * ao;
    float nv = (0.3 + luma(albedo) * 3.0) * ir + luma(color) * uNvGain;
    float edges = lineMask(uv, 1.0, 0.035) * uNvGrid * (1.0 - smoothstep(uNvGridFade * 0.4, uNvGridFade, vViewDist));
    color = mix(color, vec3(nv + edges * (0.35 + ir * 1.5)), uNv);
  }

  color += uZoneGlow * zoneGlow * 0.6;
  gl_FragColor = vec4(applyFog(color, 0.0), 1.0);
}
#endif
`;

export interface WorldMaterials {
  solid: ShaderMaterial;
  cutout: ShaderMaterial;
  water: ShaderMaterial;
  /** Avanza el tiempo de las animaciones (parpadeo, olas, pantallas). */
  update(timeSeconds: number): void;
  /** Último en pie: el borde de la zona (m); null = sin zona (todo se ve normal). */
  setZone(circle: ZoneCircle | null): void;
  /** Distancia de visión (Ajustes → Gráficos): hasta dónde llega la niebla. */
  setViewDistance(viewDistanceM: number): void;
  /** Reflejos falsos del piso mojado y del agua (con los gráficos en Baja van apagados). */
  setReflections(on: boolean): void;
}

/** Sin zona: un radio tan grande que nada queda afuera. */
const NO_ZONE_RADIUS = 1e7;

/** Textura de 64 × 2: fila 0 = color + brillo propio; fila 1 = patrón, panel, mojado, parpadeo. */
function createPaletteTexture(): DataTexture {
  const data = new Float32Array(BLOCK_TABLE_SIZE * 2 * 4);
  const missing = hexToRgb(MISSING_BLOCK_COLOR);
  for (let id = 0; id < BLOCK_TABLE_SIZE; id++) {
    const style = BLOCK_STYLES[id as keyof typeof BLOCK_STYLES];
    const [r, g, b] = style ? hexToRgb(style.color) : missing;
    data.set([r, g, b, style?.emissive ?? 0], id * 4);
    data.set([style?.pattern ?? 0, style?.panel ?? 0, style?.wet ?? 0, style?.flicker ?? 0], (BLOCK_TABLE_SIZE + id) * 4);
  }
  const texture = new DataTexture(data, BLOCK_TABLE_SIZE, 2, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function rgb(hex: string): Vector3 {
  return new Vector3(...hexToRgb(hex));
}

/**
 * Luz ambiental: el color del tema mezclado con blanco, para que los colores de la paleta se
 * vean como son con luz ambiental y queden teñidos de azul violáceo.
 */
export function ambientLightColor(theme: WorldTheme): Vector3 {
  const [ar, ag, ab] = hexToRgb(theme.ambient.color);
  const amax = Math.max(ar, ag, ab);
  return new Vector3(ar / amax, ag / amax, ab / amax).lerp(new Vector3(1, 1, 1), 1 - theme.ambient.tint).multiplyScalar(theme.ambient.strength);
}

export function createWorldMaterials(theme: WorldTheme, viewDistanceM: number, scene: SceneUniforms): WorldMaterials {
  const ambient = ambientLightColor(theme);

  const common: Record<string, IUniform> = {
    uPalette: { value: createPaletteTexture() },
    uTime: { value: 0 },
    uVoxelSize: { value: VOXEL_SIZE_M },
    uWaterDrop: { value: 0.15 },
    uAmbientColor: { value: ambient },
    uLightStrength: { value: theme.voxelLight.strength },
    uLightGamma: { value: theme.voxelLight.gamma },
    uFaceShade: { value: [...theme.faceShade] },
    uAoStrength: { value: theme.aoStrength },
    uCellJitter: { value: theme.cellJitter },
    uSeamDarken: { value: theme.seamDarken },
    uEmissiveMax: { value: theme.emissiveMax },
    uGridColor: { value: rgb(theme.grid.color) },
    uGridStrength: { value: theme.grid.strength },
    uWetReflect: { value: theme.wet.reflect },
    uPuddleScale: { value: theme.wet.puddleScale },
    uSkyHorizon: { value: rgb(theme.sky.horizon) },
    uFogColor: { value: rgb(theme.fog.color) },
    uFogStart: { value: theme.fog.start * viewDistanceM },
    uFogEnd: { value: theme.fog.end * viewDistanceM },
    uFogEmissiveResist: { value: theme.fog.emissiveResist },
    uWaterDeep: { value: rgb(theme.water.deep) },
    uWaterShallow: { value: rgb(theme.water.shallow) },
    uWaterAlpha: { value: theme.water.alpha },
    uWaterReflect: { value: theme.water.reflect },
    uWaterRipple: { value: theme.water.ripple },
    uZoneCenter: { value: new Vector2() },
    uZoneRadius: { value: NO_ZONE_RADIUS },
    uZoneBand: { value: ZONE_STYLE.bandM },
    uZoneWire: { value: rgb(ZONE_STYLE.wire) },
    uZoneGlow: { value: rgb(ZONE_STYLE.edgeGlow) },
    ...scene,
  };

  const make = (defines: Record<string, string>, extra: Partial<ShaderMaterial> = {}): ShaderMaterial =>
    Object.assign(
      new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...common }, defines: { ...defines, REFLECTIONS: '' } }),
      extra,
    );

  const solid = make({});
  const cutout = make({ CUTOUT: '' });
  const water = make({ WATER: '' }, { transparent: true, depthWrite: false });

  return {
    solid,
    cutout,
    water,
    update(timeSeconds) {
      common['uTime']!.value = timeSeconds;
    },
    setZone(circle) {
      (common['uZoneCenter']!.value as Vector2).set(circle?.x ?? 0, circle?.z ?? 0);
      common['uZoneRadius']!.value = circle ? circle.r : NO_ZONE_RADIUS;
    },
    setViewDistance(viewDistanceM) {
      common['uFogStart']!.value = theme.fog.start * viewDistanceM;
      common['uFogEnd']!.value = theme.fog.end * viewDistanceM;
    },
    setReflections(on) {
      for (const material of [solid, cutout, water]) {
        if ('REFLECTIONS' in material.defines === on) continue;
        if (on) material.defines['REFLECTIONS'] = '';
        else delete material.defines['REFLECTIONS'];
        material.needsUpdate = true;
      }
    },
  };
}
