import { BufferGeometry, Float32BufferAttribute, Mesh, OrthographicCamera, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { hexToRgb } from './color';
import type { NightVisionTheme } from './style';

// Pase de pantalla de la visión nocturna (docs/arte.md): con las gafas puestas la escena se
// dibuja en una textura y este pase la pasa a fósforo verde (negro → verde → casi blanco según
// el brillo), con viñeta, grano y líneas de escaneo. La amplificación de la luz, el iluminador
// infrarrojo y el grid de los voxeles los pone el shader del mundo (uNv). Con las gafas
// apagadas no se usa: la escena va directo a la pantalla, sin costo extra. Con los gráficos en Baja
// (SIMPLE) queda solo el cambio de color: sin grano, líneas, viñeta ni suavizado de bordes.

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform float uLevel;
uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uBright;
uniform float uRampMid;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uScanlines;
uniform float uFlicker;
varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 src = texture2D(tScene, vUv).rgb;
  float lum = dot(src, vec3(0.299, 0.587, 0.114)) * uExposure;
  vec3 green = lum < uRampMid ? mix(uDark, uMid, lum / uRampMid) : mix(uMid, uBright, clamp((lum - uRampMid) / (1.0 - uRampMid), 0.0, 1.0));
#ifndef SIMPLE
  // Grano que cambia cada cuadro y líneas de escaneo con una franja que baja despacio.
  vec2 px = vUv * uResolution;
  green += (hash12(floor(px) + floor(uTime * 60.0) * 17.0) - 0.5) * uGrain;
  float scan = 0.5 + 0.5 * sin(px.y * 1.6);
  float band = smoothstep(0.0, 0.06, abs(fract(vUv.y + uTime * 0.07) - 0.5) - 0.44);
  green *= 1.0 - uScanlines * scan - 0.05 * (1.0 - band);
  // Viñeta redonda (el tubo de las gafas).
  vec2 c = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
  float vig = smoothstep(0.95, 0.35, length(c));
  green *= mix(1.0 - uVignette, 1.0, vig);
#endif
  // Al encender, el fósforo parpadea hasta estabilizarse.
  float t = smoothstep(0.0, 1.0, uLevel);
  float flicker = 1.0 - uFlicker * (1.0 - t) * step(0.5, hash12(vec2(floor(uTime * 30.0), 3.0)));
  gl_FragColor = vec4(mix(src, max(green, 0.0) * flicker, t), 1.0);
}
`;

/** Suavizado de bordes de la textura de las gafas con el efecto completo. */
const FULL_SAMPLES = 4;

export class NightVisionPass {
  private readonly target: WebGLRenderTarget;
  private readonly material: ShaderMaterial;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly size = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    theme: NightVisionTheme,
  ) {
    renderer.getDrawingBufferSize(this.size);
    this.target = new WebGLRenderTarget(this.size.x, this.size.y, { samples: FULL_SAMPLES });
    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.target.texture },
        uLevel: { value: 0 },
        uTime: { value: 0 },
        uResolution: { value: this.size.clone() },
        uDark: { value: new Vector3(...hexToRgb(theme.ramp.dark)) },
        uMid: { value: new Vector3(...hexToRgb(theme.ramp.mid)) },
        uBright: { value: new Vector3(...hexToRgb(theme.ramp.bright)) },
        uRampMid: { value: theme.rampMid },
        uExposure: { value: theme.exposure },
        uVignette: { value: theme.vignette },
        uGrain: { value: theme.grain },
        uScanlines: { value: theme.scanlines },
        uFlicker: { value: theme.powerOnFlicker },
      },
    });
    // Un triángulo que cubre toda la pantalla.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const quad = new Mesh(geometry, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    // Se prepara ya (textura y shader): si no, la primera vez que se prenden las gafas hay un tirón.
    renderer.initRenderTarget(this.target);
    renderer.compile(this.scene, this.camera);
  }

  /** Llamar cuando cambia el tamaño de la ventana. */
  resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.target.setSize(this.size.x, this.size.y);
    (this.material.uniforms['uResolution']!.value as Vector2).copy(this.size);
  }

  /** Efecto completo, o solo el cambio de color (gráficos en Baja). */
  setFull(full: boolean): void {
    const samples = full ? FULL_SAMPLES : 0;
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
    this.material.defines = full ? {} : { SIMPLE: '' };
    this.material.needsUpdate = true;
    this.renderer.initRenderTarget(this.target);
    this.renderer.compile(this.scene, this.camera);
  }

  /** Dónde dibujar la escena mientras las gafas están puestas. */
  get renderTarget(): WebGLRenderTarget {
    return this.target;
  }

  /** Pasa la escena dibujada a la pantalla con el efecto. */
  composite(level: number, timeS: number): void {
    this.material.uniforms['uLevel']!.value = level;
    this.material.uniforms['uTime']!.value = timeS;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
