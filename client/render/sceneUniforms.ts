import { Vector3, type IUniform } from 'three';
import { hexToRgb } from './color';
import type { NightVisionTheme } from './style';

// Uniformes que comparten todos los shaders de la escena (mundo, muñecos, arma): el nivel de
// la visión nocturna y las luces de los fogonazos. Los neones del escenario no son luces de
// Three.js (su luz viene del cálculo por voxel); los fogonazos sí iluminan un instante
// alrededor, para todos (docs/arte.md), con estas pocas luces puntuales que se suman en el shader.

/** Luces de fogonazo a la vez (los shaders tienen un arreglo fijo de este tamaño). */
export const MAX_FLASHES = 4;

export interface SceneUniforms {
  [name: string]: IUniform;
  /** Visión nocturna: 0 apagada, 1 puesta (la transición pasa por el medio). */
  uNv: IUniform<number>;
  uNvIr: IUniform<number>;
  uNvIrRange: IUniform<number>;
  uNvGain: IUniform<number>;
  uNvEmissiveGain: IUniform<number>;
  uNvGrid: IUniform<number>;
  uNvGridFade: IUniform<number>;
  uNvActorBoost: IUniform<number>;
  /** Fogonazos: posición (m), color × intensidad y alcance (m). Las vacías tienen color 0. */
  uFlashPos: IUniform<Vector3[]>;
  uFlashColor: IUniform<Vector3[]>;
  uFlashRange: IUniform<number[]>;
  /** 1 si hay algún fogonazo encendido (si no, el shader se salta la suma). */
  uFlashActive: IUniform<number>;
}

/** GLSL: declaraciones y la suma de luz de los fogonazos en un punto con normal `n`. */
export const SCENE_UNIFORMS_GLSL = /* glsl */ `
#define MAX_FLASHES ${MAX_FLASHES}
uniform float uNv;
uniform float uNvIr;
uniform float uNvIrRange;
uniform float uNvGain;
uniform float uNvEmissiveGain;
uniform float uNvGrid;
uniform float uNvGridFade;
uniform float uNvActorBoost;
uniform vec3 uFlashPos[MAX_FLASHES];
uniform vec3 uFlashColor[MAX_FLASHES];
uniform float uFlashRange[MAX_FLASHES];
uniform float uFlashActive;

vec3 flashLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  if (uFlashActive < 0.5) return sum;
  for (int i = 0; i < MAX_FLASHES; i++) {
    vec3 d = uFlashPos[i] - p;
    float dist = length(d);
    float att = max(0.0, 1.0 - dist / uFlashRange[i]);
    float facing = 0.35 + 0.65 * max(0.0, dot(n, d / max(dist, 1e-3)));
    sum += uFlashColor[i] * att * att * facing;
  }
  return sum;
}
float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}
// Iluminador infrarrojo de las gafas: alumbra lo cercano aunque no haya ninguna luz.
float nvIlluminator(float dist) {
  return uNvIr * (1.0 - smoothstep(uNvIrRange * 0.3, uNvIrRange, dist));
}
`;

interface Flash {
  pos: Vector3;
  color: [number, number, number];
  intensity: number;
  rangeM: number;
  lifeS: number;
  ageS: number;
}

export class SceneLighting {
  readonly uniforms: SceneUniforms;
  private readonly flashes: Flash[] = [];

  constructor(nv: NightVisionTheme) {
    this.uniforms = {
      uNv: { value: 0 },
      uNvIr: { value: nv.irStrength },
      uNvIrRange: { value: nv.irRangeM },
      uNvGain: { value: nv.gain },
      uNvEmissiveGain: { value: nv.emissiveGain },
      uNvGrid: { value: nv.grid.strength },
      uNvGridFade: { value: nv.grid.fadeM },
      uNvActorBoost: { value: nv.actorBoost },
      uFlashPos: { value: Array.from({ length: MAX_FLASHES }, () => new Vector3()) },
      uFlashColor: { value: Array.from({ length: MAX_FLASHES }, () => new Vector3()) },
      uFlashRange: { value: Array.from({ length: MAX_FLASHES }, () => 1) },
      uFlashActive: { value: 0 },
    };
  }

  /** Un fogonazo que ilumina alrededor de `pos` y se apaga en `lifeS` segundos. */
  flash(pos: Vector3, colorHex: string, intensity: number, rangeM: number, lifeS: number): void {
    if (this.flashes.length >= MAX_FLASHES) this.flashes.shift();
    this.flashes.push({ pos: pos.clone(), color: hexToRgb(colorHex), intensity, rangeM, lifeS, ageS: 0 });
  }

  update(dt: number, nvLevel: number): void {
    this.uniforms.uNv.value = nvLevel;
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i]!;
      flash.ageS += dt;
      if (flash.ageS >= flash.lifeS) this.flashes.splice(i, 1);
    }
    const positions = this.uniforms.uFlashPos.value;
    const colors = this.uniforms.uFlashColor.value;
    const ranges = this.uniforms.uFlashRange.value;
    this.uniforms.uFlashActive.value = this.flashes.length > 0 ? 1 : 0;
    for (let i = 0; i < MAX_FLASHES; i++) {
      const flash = this.flashes[i];
      if (!flash) {
        colors[i]!.set(0, 0, 0);
        continue;
      }
      const k = flash.intensity * (1 - flash.ageS / flash.lifeS);
      positions[i]!.copy(flash.pos);
      colors[i]!.set(flash.color[0] * k, flash.color[1] * k, flash.color[2] * k);
      ranges[i] = flash.rangeM;
    }
  }
}
