import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { hexToRgb } from './color';
import type { WorldTheme } from './style';

// Cielo nocturno: degradado de casi negro arriba a violeta en el horizonte, y bajo el
// horizonte el color de la niebla (así el borde del mundo se funde con el cielo).

const SKY_RADIUS_M = 50;

export function createSky(theme: WorldTheme): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uZenith: { value: new Vector3(...hexToRgb(theme.sky.zenith)) },
      uHorizon: { value: new Vector3(...hexToRgb(theme.sky.horizon)) },
      uBelow: { value: new Vector3(...hexToRgb(theme.sky.below)) },
      uBand: { value: theme.sky.horizonBand },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uBelow;
      uniform float uBand;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        vec3 above = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, h));
        // Franja algo más clara justo sobre el horizonte, para recortar siluetas.
        above += uHorizon * 0.35 * (1.0 - smoothstep(0.0, uBand, h));
        vec3 color = h >= 0.0 ? above : mix(uHorizon, uBelow, smoothstep(0.0, 0.04, -h));
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(SKY_RADIUS_M, 32, 16), material);
  sky.name = 'sky';
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  // El cielo sigue a la cámara (se actualiza en onBeforeRender).
  sky.onBeforeRender = (_renderer, _scene, camera) => {
    sky.position.copy(camera.position);
    sky.updateMatrixWorld();
  };
  return sky;
}
