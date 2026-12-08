import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, ShaderMaterial, Vector3 } from 'three';
import { VOXEL_SIZE_M } from '@cybershoot/shared/constants';
import { textPixels, textWidth } from '@cybershoot/shared/maps/builders';
import type { BeaconSign } from '@cybershoot/shared/maps/mapDef';
import { hexToRgb } from './color';
import { BEACON_STYLE, LIGHT_TINTS, type WorldTheme } from './style';

// Letreros faro (MapDef.beaconSigns): texto de neón gigante con píxeles cúbicos sobre una
// placa oscura, legible por los dos lados y girando despacio. Tienen su propia niebla, que
// nunca los tapa del todo: se ven desde cualquier punto del mapa aunque estén más allá de la
// distancia de visión (los chunks de abajo pueden no estar cargados; el letrero sí).

const vertexShader = /* glsl */ `
  varying float vDist;
  varying float vShade;
  void main() {
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
    #endif
    vec4 view = viewMatrix * modelMatrix * p;
    vDist = length(view.xyz);
    // Caras de frente a pleno, costados más oscuros (facetado).
    vShade = abs(normal.z) > 0.5 ? 1.0 : 0.6;
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform vec3 uFogColor;
  uniform float uFogDistance;
  uniform float uFogMax;
  varying float vDist;
  varying float vShade;
  void main() {
    float fog = min(vDist / uFogDistance, 1.0) * uFogMax;
    gl_FragColor = vec4(mix(uColor * uIntensity * vShade, uFogColor, fog), 1.0);
  }
`;

function beaconMaterial(color: string, intensity: number, fogColor: string, fogMax: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uColor: { value: new Vector3(...hexToRgb(color)) },
      uIntensity: { value: intensity },
      uFogColor: { value: new Vector3(...hexToRgb(fogColor)) },
      uFogDistance: { value: BEACON_STYLE.fogDistanceM },
      uFogMax: { value: fogMax },
    },
  });
}

export interface Beacons {
  root: Group;
  update(timeSeconds: number): void;
}

export function createBeacons(signs: readonly BeaconSign[], theme: WorldTheme): Beacons {
  const root = new Group();
  root.name = 'beacons';
  const spinners: Group[] = [];
  const neonMaterials: ShaderMaterial[] = [];
  const px = BEACON_STYLE.pixelM;
  const depth = BEACON_STYLE.depthM;

  for (const sign of signs) {
    const pixels = textPixels(sign.text);
    const width = textWidth(sign.text);
    const height = Math.max(...pixels.map((p) => p.y)) + 1;

    const spinner = new Group();
    spinner.name = `beacon-${sign.text}`;
    spinner.position.set(sign.pos.x * VOXEL_SIZE_M, sign.pos.y * VOXEL_SIZE_M, sign.pos.z * VOXEL_SIZE_M);

    // Placa oscura detrás del texto.
    const margin = BEACON_STYLE.plateMarginPx * 2;
    const plate = new Mesh(
      new BoxGeometry((width + margin) * px, (height + margin) * px, depth),
      beaconMaterial(BEACON_STYLE.plateColor, 1, theme.fog.color, 0.85),
    );
    plate.name = 'beacon-plate';
    spinner.add(plate);

    // Píxeles de neón: una cara por lado, espejada para que se lea bien desde atrás.
    const material = beaconMaterial(LIGHT_TINTS[sign.tint], theme.emissiveMax, theme.fog.color, BEACON_STYLE.fogMax);
    neonMaterials.push(material);
    const cube = new BoxGeometry(px * BEACON_STYLE.pixelFill, px * BEACON_STYLE.pixelFill, depth * 0.5);
    const mesh = new InstancedMesh(cube, material, pixels.length * 2);
    mesh.name = 'beacon-pixels';
    const matrix = new Matrix4();
    pixels.forEach((p, i) => {
      const x = (p.x - (width - 1) / 2) * px;
      const y = (p.y - (height - 1) / 2) * px;
      mesh.setMatrixAt(i * 2, matrix.makeTranslation(x, y, depth / 2));
      mesh.setMatrixAt(i * 2 + 1, matrix.makeTranslation(-x, y, -depth / 2));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    spinner.add(mesh);

    root.add(spinner);
    spinners.push(spinner);
  }

  return {
    root,
    update(timeSeconds) {
      for (const spinner of spinners) spinner.rotation.y = timeSeconds * BEACON_STYLE.spinRadS;
      const pulse = 1 + BEACON_STYLE.pulse * Math.sin(timeSeconds * Math.PI * 2 * BEACON_STYLE.pulseHz);
      for (const material of neonMaterials) material.uniforms['uIntensity']!.value = theme.emissiveMax * pulse;
    },
  };
}
