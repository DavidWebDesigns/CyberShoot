import { BackSide, ShaderMaterial, Vector3, type IUniform } from 'three';
import { hexToRgb } from './color';
import { SCENE_UNIFORMS_GLSL, type SceneUniforms } from './sceneUniforms';
import { DUMMY_STYLE, WEAPON_STYLE, type WorldTheme } from './style';
import { ambientLightColor } from './worldMaterial';

// Material de los personajes (muñecos de prueba; en la fase 4, los jugadores) y del arma en
// primera persona. No usan la luz por voxel: cada objeto recibe cuánta luz ambiental tiene
// donde está (0 en una zona oscura) y se suman los fogonazos. Facetado plano, luz de borde
// suave para separar la silueta, neones emisivos y contorno de casco invertido.
// Con visión nocturna, los personajes quedan casi blancos (resaltados).

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform float uOutlinePerM;
uniform float uOutlineMinM;
#ifdef OUTLINE
attribute vec3 aCenter;
#endif
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vViewDist;

void main() {
  // Personajes animados (SkinnedMesh): los huesos mueven cada vértice; sin esqueleto, nada cambia.
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
#if defined(OUTLINE) || defined(OUTLINE_NORMAL)
  // Casco invertido, con un ancho que crece con la distancia (así el contorno mide más o menos
  // lo mismo en píxeles a cualquier distancia). OUTLINE: cada pieza se agranda desde su centro
  // (aCenter, ver lowPoly.ts) lo mismo por cada cara. OUTLINE_NORMAL (modelos de Blender): cada
  // vértice sale a lo largo de su normal.
  float dist = length((viewMatrix * modelMatrix * vec4(position, 1.0)).xyz);
  float width = max(uOutlineMinM, dist * uOutlinePerM);
#ifdef OUTLINE
  transformed += sign(position - aCenter) * width;
#else
  transformed += normalize(normal) * width;
#endif
#endif
  #include <skinning_vertex>
  vec4 world = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * objectNormal);
  vec4 mv = viewMatrix * world;
  vViewDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uEmissive;
uniform float uLight;
uniform float uHit;
uniform float uSelfLight;
uniform vec3 uViewmodelKey;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogStart;
uniform float uFogEnd;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vViewDist;
${SCENE_UNIFORMS_GLSL}

void main() {
  vec3 n = normalize(vNormal);
  vec3 color;
  if (uEmissive > 0.0) {
    color = uColor * uEmissive;
    if (uNv > 0.0) color = mix(color, vec3(luma(color) * uNvEmissiveGain + 0.6), uNv);
  } else {
    // Facetado: una luz fija de arriba y de costado sobre la luz ambiental del lugar.
    float shade = 0.55 + 0.45 * max(0.0, dot(n, normalize(vec3(0.35, 1.0, 0.25))));
    vec3 light = uAmbientColor * uLight * shade;
#ifdef VIEWMODEL
    light += vec3(uSelfLight) * shade;
    // Luz de presentación del arma (de arriba a la izquierda y de frente) para que se lean sus
    // caras; baja con la luz del lugar, sin apagarse del todo (queda la silueta).
    float key = max(0.0, dot(n, normalize(vec3(-0.4, 0.8, 0.45))));
    light += uViewmodelKey * key * max(uLight, 0.15);
#else
    light += flashLight(vWorldPos, n);
#endif
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float rim = pow(1.0 - max(0.0, dot(n, viewDir)), 3.0) * max(uLight, 0.2) * 0.45;
    color = uColor * light + uColor * rim;
    if (uNv > 0.0) {
      float nv = (0.35 + luma(uColor) * 3.0) * nvIlluminator(vViewDist) * shade * uNvActorBoost + luma(color) * uNvGain;
      color = mix(color, vec3(nv), uNv);
    }
  }
  color = mix(color, vec3(1.0), uHit);
#ifndef VIEWMODEL
  float f = smoothstep(uFogStart, uFogEnd, vViewDist) * (uEmissive > 0.0 ? 0.6 : 1.0);
  color = mix(color, uFogColor * (1.0 - 0.85 * uNv), f);
#endif
  gl_FragColor = vec4(color, 1.0);
}
`;

export interface ActorMaterialOptions {
  color: string;
  /** > 0 = neón: brilla solo, no le afecta la luz. */
  emissive?: number;
  /**
   * Contorno de casco invertido (se dibuja por detrás): 'center' infla cada pieza desde su
   * centro (piezas de lowPoly.ts, o true); 'normal' infla por la normal (modelos de Blender).
   */
  outline?: boolean | 'center' | 'normal';
  /** Para el arma en primera persona: sin niebla ni fogonazos del mundo. */
  viewmodel?: boolean;
}

/** Fábrica de materiales de personaje; todos comparten luz ambiental, niebla y la escena. */
export class ActorMaterials {
  private readonly shared: Record<string, IUniform>;
  private readonly fog: WorldTheme['fog'];

  constructor(theme: WorldTheme, viewDistanceM: number, scene: SceneUniforms) {
    this.fog = theme.fog;
    this.shared = {
      uAmbientColor: { value: ambientLightColor(theme) },
      uFogColor: { value: new Vector3(...hexToRgb(theme.fog.color)) },
      uFogStart: { value: theme.fog.start * viewDistanceM },
      uFogEnd: { value: theme.fog.end * viewDistanceM },
      uOutlinePerM: { value: DUMMY_STYLE.outlinePerM },
      uOutlineMinM: { value: DUMMY_STYLE.outlineMinM },
      uViewmodelKey: { value: new Vector3(...hexToRgb(WEAPON_STYLE.keyLight)) },
      ...scene,
    };
  }

  /** Distancia de visión (Ajustes → Gráficos): hasta dónde llega la niebla. */
  setViewDistance(viewDistanceM: number): void {
    this.shared['uFogStart']!.value = this.fog.start * viewDistanceM;
    this.shared['uFogEnd']!.value = this.fog.end * viewDistanceM;
  }

  create(options: ActorMaterialOptions): ShaderMaterial {
    const defines: Record<string, string> = {};
    if (options.outline === 'normal') defines['OUTLINE_NORMAL'] = '';
    else if (options.outline) defines['OUTLINE'] = '';
    if (options.viewmodel) defines['VIEWMODEL'] = '';
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines,
      uniforms: {
        ...this.shared,
        uColor: { value: new Vector3(...hexToRgb(options.color)) },
        uEmissive: { value: options.emissive ?? 0 },
        uLight: { value: 1 },
        uHit: { value: 0 },
        uSelfLight: { value: 0 },
      },
    });
    if (options.outline) material.side = BackSide;
    return material;
  }
}

/** Cambia un uniforme numérico de un material de personaje (luz del lugar, destello de impacto...). */
export function setActorUniform(material: ShaderMaterial, name: 'uLight' | 'uHit' | 'uSelfLight' | 'uEmissive', value: number): void {
  material.uniforms[name]!.value = value;
}

/** Cambia el color de un material de personaje. */
export function setActorColor(material: ShaderMaterial, hex: string): void {
  (material.uniforms['uColor']!.value as Vector3).set(...hexToRgb(hex));
}
