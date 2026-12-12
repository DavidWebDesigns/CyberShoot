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

/**
 * Área jugable de un modo (docs/mapa.md → Áreas jugables): la unión de unas cajas. Fuera de ellas
 * todo es pared (shared/playArea.ts), y el cliente dibuja una pared de grid donde el borde corta
 * un paso abierto.
 */
export interface PlayArea {
  label: string;
  boxes: readonly Box3[];
}

/**
 * Un punto del grafo por el que caminan los bots (fase 8): `pos` en voxeles como un spawn (pies
 * apoyados en esa capa, centro del voxel) y los índices de los puntos a los que se llega
 * caminando en línea recta (los enlaces valen en los dos sentidos; una prueba los recorre).
 */
export interface BotWaypoint {
  pos: Vec3;
  links: readonly number[];
}

/**
 * Una posición de la zona de Rey de la Colina (fase 9): el volumen que cuenta como "dentro" (los
 * pies del jugador). `box.min.y` es la primera capa de aire sobre el piso de la zona: ahí se
 * dibuja el cuadro luminoso, y su centro en el piso tiene que poder pisarse (lo revisa una prueba).
 */
export interface HillZone {
  id: string;
  /** Nombre para el HUD ("PASARELA"). */
  label: string;
  box: Box3;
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
  /**
   * Fase 8: puntos de aparición repartidos para los modos todos contra todos (se suman a `spawns`;
   * el servidor usa los que quedan dentro del área del modo). Sin ellos, solo `spawns`.
   */
  ffaSpawns?: readonly SpawnPoint[];
  /** Fase 8: dónde sale cada equipo al empezar una partida por equipos [azul, naranja]. */
  teamSpawns?: readonly [readonly SpawnPoint[], readonly SpawnPoint[]];
  /** Fase 8: áreas jugables por id (`warehouse` = el núcleo de la bodega). Sin área, todo el mapa. */
  playAreas?: Readonly<Record<string, PlayArea>>;
  /** Fase 8: grafo de caminos de los bots (hoy cubre el núcleo de la bodega). */
  botWaypoints?: readonly BotWaypoint[];
  /**
   * Fase 9: las posiciones de la zona de Rey de la Colina, dentro del área del modo. La primera es
   * donde empieza cada partida (pareja para los dos equipos); después rota entre todas.
   */
  hillZones?: readonly HillZone[];
  /**
   * Fase 11 (Último en pie): dónde puede terminar la zona que se cierra. Cada partida sortea uno y
   * los círculos se corren hacia él. Voxeles a la altura de los pies, como un spawn: lugares
   * abiertos, nunca dentro de una pared ni en una zona oscura (lo revisa una prueba). Sin ellos,
   * la zona termina en el centro del mapa.
   */
  zoneCenterCandidates?: readonly Vec3[];
}
