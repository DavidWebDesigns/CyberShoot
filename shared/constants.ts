// Todos los números de gameplay y de mapa. La referencia es docs/constantes.md:
// si un valor cambia, se cambia allí y aquí en el mismo commit, nunca dentro de la lógica.

// ── Mapa y render ───────────────────────────────────────────────────

/** Lado del mapa en metros (1 km²). */
export const MAP_SIZE_M = 1000;
/** Lado de un voxel en metros. */
export const VOXEL_SIZE_M = 0.5;
/** Lado del mapa en voxeles (2000). */
export const MAP_SIZE_VOXELS = MAP_SIZE_M / VOXEL_SIZE_M;
/** Alto del mapa en voxeles (32 m). */
export const MAP_HEIGHT_VOXELS = 64;
/** Lado de un chunk en voxeles (chunks de 32³). */
export const CHUNK_SIZE = 32;
/** Distancia de visión en PC: más allá solo hay niebla. */
export const VIEW_DISTANCE_M = 200;
/** Distancia de visión en móvil (preset Bajo). */
export const VIEW_DISTANCE_LOW_M = 100;
/** Núcleo de la bodega, donde se juegan los modos rápidos (~100 × 70 m). */
export const WAREHOUSE_CORE_SIZE_M = { x: 100, z: 70 } as const;
/** Nivel de luz por voxel: de 0 (negro) a 15. */
export const LIGHT_LEVEL_MAX = 15;

// ── Estilo (cyberpunk) ──────────────────────────────────────────────

/** Brillo máximo de los neones del escenario (siempre menor que el de los jugadores). */
export const ENV_EMISSIVE_MAX = 0.6;
/** Brillo de los neones de los jugadores. */
export const PLAYER_EMISSIVE = 1.0;
