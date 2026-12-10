import type { VoxelGrid } from '../voxelGrid';

// Formato de los mapas (docs/mapa.md). Agregar un mapa = agregar un archivo en shared/maps/
// y registrarlo en shared/maps/index.ts.
//
// Unidades: TODAS las posiciones y cajas del MapDef están en voxeles (1 voxel = VOXEL_SIZE_M).
// Las cajas son semiabiertas: incluyen `min` y excluyen `max`.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

/** Color de una luz del escenario. El color real de cada tinte está en client/render/style.ts. */
export type LightTint = 'magenta' | 'turquoise' | 'acid' | 'violet' | 'cold';

/** Fuente de luz puntual para el cálculo de luz por voxel (además de los bloques emisivos). */
export interface MapLight {
  pos: Vec3;
  /** Nivel de 1 a LIGHT_LEVEL_MAX. */
  level: number;
  tint: LightTint;
}

/** Lugar con nombre (cámara libre, y más adelante minimapa). */
export interface PointOfInterest {
  id: string;
  label: string;
  /** Dónde se pone la cámara. */
  pos: Vec3;
  /** Hacia dónde mira. */
  lookAt: Vec3;
}

/** Punto de aparición de un jugador. */
export interface SpawnPoint {
  /** Dónde aparece (voxeles); queda apoyado en lo primero que haya debajo. */
  pos: Vec3;
  /** Hacia dónde mira (rad): 0 = hacia -z, π/2 = hacia -x (como la cámara). */
  yaw: number;
}

/** Letrero de neón que se ve desde todo el mapa, aunque esté más allá de la distancia de visión. */
export interface BeaconSign {
  text: string;
  /** Centro del letrero. */
  pos: Vec3;
  tint: LightTint;
}

export interface MapDef {
  id: string;
  name: string;
  /** Tamaño en voxeles. */
  size: Vec3;
  /** Primera capa de aire sobre el terreno plano (el suelo ocupa y < groundLevel). */
  groundLevel: number;
  /** Genera los voxeles por código. Cliente y servidor lo corren igual: el mapa no viaja por la red. */
  build(grid: VoxelGrid): void;
  /** Fuentes de luz puntuales (los bloques emisivos ya iluminan solos). */
  lights: readonly MapLight[];
  /** Volúmenes sin ninguna luz, ni ambiental ni neón (se juegan con visión nocturna). */
  darkZones: readonly Box3[];
  /** Cajas que contienen el agua (pozo y canal). */
  water: readonly Box3[];
  pointsOfInterest: readonly PointOfInterest[];
  beaconSigns: readonly BeaconSign[];
  /** Puntos de aparición generales (los modos de la fase 8 suman los suyos). */
  spawns: readonly SpawnPoint[];
  /**
   * Puntos candidatos de drops (armas y cajas de munición), a la altura del piso: el servidor
   * elige al azar cuáles se activan (server/loot.ts). Lejos de los spawns.
   */
  weaponSpawnPoints: readonly Vec3[];
  /**
   * Puntos fijos de botiquines, a la altura del piso, muchos escondidos o en lugares de riesgo: el
   * servidor activa una parte al azar (MEDKITS_ACTIVE) y, al recoger uno, otro aparece en otro.
   */
  medkitPoints: readonly Vec3[];
}
