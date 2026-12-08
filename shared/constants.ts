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

// ── Jugador y física (shared/physics.ts) ───────────────────────────

/** Paso fijo de la física: cliente y servidor simulan con el mismo dt. */
export const PHYSICS_HZ = 60;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
/** Caja de colisión: 0.6 × 1.8 × 0.6 m (agachado, 1.2 m de alto). */
export const PLAYER_WIDTH_M = 0.6;
export const PLAYER_HEIGHT_M = 1.8;
export const PLAYER_CROUCH_HEIGHT_M = 1.2;
/** Altura de los ojos sobre los pies, de pie y agachado. */
export const PLAYER_EYE_HEIGHT_M = 1.6;
export const PLAYER_CROUCH_EYE_HEIGHT_M = 1.05;
/** Velocidades (m/s): correr normal, caminar silencioso (Shift) y agachado. */
export const SPEED_RUN = 5;
export const SPEED_WALK = 2.5;
export const SPEED_CROUCH = 2;
/** Aceleración en el suelo (también frena) y control en el aire (m/s²). */
export const GROUND_ACCEL = 50;
export const AIR_ACCEL = 12;
/** Gravedad (m/s²) y velocidad máxima de caída (m/s). */
export const GRAVITY = 20;
export const MAX_FALL_SPEED = 40;
/** Altura del salto (m): alcanza para subir a cajas de 2 voxeles (1 m). */
export const JUMP_HEIGHT_M = 1.15;
/** Escalón que se sube solo, sin saltar: 1 voxel. */
export const STEP_HEIGHT_M = 0.5;

/** Agua: velocidad al 50 %, sin salto; Ctrl para sumergirse. */
export const WATER_SPEED_FACTOR = 0.5;
/** Con más agua que esto sobre los pies se nada (flotando) en vez de caminar. */
export const WATER_SWIM_DEPTH_M = 1.0;
/** Al flotar, la superficie queda a esta altura sobre los pies (los ojos quedan afuera). */
export const WATER_FLOAT_DEPTH_M = 1.3;
/** Velocidad vertical al subir a flote y al sumergirse (m/s). */
export const SWIM_RISE_SPEED = 2;
export const SWIM_DIVE_SPEED = 1.5;
/** Freno del agua (1/s): una caída se detiene enseguida al entrar. */
export const WATER_DRAG = 6;
/** Desde el agua se trepa solo a una orilla de hasta esta altura sobre los pies. */
export const WATER_EXIT_STEP_M = 1.5;

/** Escaleras de mano: velocidad al subir o bajar (m/s). */
export const LADDER_CLIMB_SPEED = 3;

// ── Estilo (cyberpunk) ──────────────────────────────────────────────

/** Brillo máximo de los neones del escenario (siempre menor que el de los jugadores). */
export const ENV_EMISSIVE_MAX = 0.6;
/** Brillo de los neones de los jugadores. */
export const PLAYER_EMISSIVE = 1.0;
