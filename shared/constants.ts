// Todos los números de gameplay y de mapa. La referencia es docs/constantes.md:
// si un valor cambia, se cambia allí y aquí en el mismo commit, nunca dentro de la lógica.

// ── Red y salas (docs/red-y-salas.md) ──────────────────────────────

/** Ticks del servidor por segundo: simula y envía un snapshot por tick. */
export const TICK_RATE = 30;
export const TICK_MS = 1000 / TICK_RATE;
/** Retraso con el que se dibuja a los demás jugadores (interpolación entre snapshots). */
export const INTERP_DELAY_MS = 100;
/** Solo se envían a cada cliente los jugadores a menos de esta distancia. */
export const INTEREST_RADIUS_M = 250;
/** Código de sala: 6 caracteres fáciles de dictar (sin O/0 ni I/1). */
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Jugadores por sala (el máximo de cualquier modo: Último en pie). */
export const ROOM_MAX_PLAYERS = 24;
/** La sala se borra este tiempo después de quedar vacía (s). */
export const ROOM_EMPTY_TTL_S = 120;
/** Si se cae la conexión, el jugador conserva su lugar en la sala este tiempo (s). */
export const RECONNECT_WINDOW_S = 60;
/** Largo máximo del nombre. */
export const NAME_MAX_LENGTH = 16;
/**
 * Anti-trampa de velocidad: el servidor acepta pasos de física a lo sumo a este ritmo (1.05 =
 * un 5 % más rápido que el reloj real, por diferencias de reloj) y guarda hasta
 * INPUT_BURST_STEPS pasos de crédito (0.5 s) para cuando llegan juntos tras un corte breve.
 */
export const INPUT_RATE_TOLERANCE = 1.05;
export const INPUT_BURST_STEPS = 30;
/**
 * Cola del servidor: si al empezar el tick hay más pasos que esto esperando durante
 * INPUT_DRAIN_TICKS ticks seguidos, gasta uno extra en ese tick para ponerse al día (y vuelve a
 * contar). Un atraso pasajero no acelera a nadie: así los demás lo ven moverse parejo...
 */
export const INPUT_JITTER_STEPS = 4;
export const INPUT_DRAIN_TICKS = 15;
/** ...y nunca guarda más de estos, 0.5 s (los más viejos se descartan: el cliente se corrige solo). */
export const INPUT_QUEUE_MAX_STEPS = 30;
/**
 * Compensación de lag: el servidor guarda LAG_COMP_HISTORY_S de posiciones y repite cada
 * disparo contra donde el tirador veía a los demás, rebobinando como mucho LAG_COMP_MAX_MS.
 */
export const LAG_COMP_MAX_MS = 200;
export const LAG_COMP_HISTORY_S = 1;
/**
 * Anti-trampa de disparos: margen de tiempo (s) para la cadencia, la recarga y el cambio de arma.
 * El cliente cuenta el tiempo por cuadros y el servidor por comandos: pueden diferir en 1–2 pasos.
 * No deja disparar más rápido de seguido: solo tolera que un disparo llegue un poco antes.
 */
export const FIRE_TIMING_SLACK_S = 0.05;
/** El disparo sale de los ojos que ve el cliente: no más lejos que esto de los ojos según el servidor (m). */
export const FIRE_ORIGIN_TOLERANCE_M = 0.75;
/** El marcador se envía a lo sumo cada este tiempo, y solo si cambió (s). */
export const SCORE_SEND_INTERVAL_S = 0.5;

// ── Color del jugador (docs/personajes.md) ─────────────────────────

/** Luminosidad (L de HSL, 0–1) permitida del color elegido: ni casi negro ni casi blanco. */
export const PLAYER_COLOR_MIN_LIGHTNESS = 0.35;
export const PLAYER_COLOR_MAX_LIGHTNESS = 0.75;
/** Dos colores a menos de esta distancia (RGB de 0 a 1) se consideran casi iguales en una sala. */
export const PLAYER_COLOR_MIN_DISTANCE = 0.2;
/** Giro de tono con que se separa un color casi igual al de otro jugador (grados por intento). */
export const PLAYER_COLOR_HUE_STEP_DEG = 15;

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
export const SPEED_RUN = 6.5;
export const SPEED_WALK = 3;
export const SPEED_CROUCH = 2.2;
/** Aceleración en el suelo (también frena) y control en el aire (m/s²). */
export const GROUND_ACCEL = 65;
export const AIR_ACCEL = 25;
/** Gravedad (m/s²) y velocidad máxima de caída (m/s). */
export const GRAVITY = 26;
export const MAX_FALL_SPEED = 40;
/** Altura del salto (m): alcanza para subir a cajas de 2 voxeles (1 m). */
export const JUMP_HEIGHT_M = 1.15;
/** Salto que perdona: se puede saltar hasta este tiempo después de dejar el borde (s)... */
export const COYOTE_TIME_S = 0.1;
/** ...y un salto apretado hasta este tiempo antes de tocar el piso sale al aterrizar (s). */
export const JUMP_BUFFER_S = 0.12;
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
export const LADDER_CLIMB_SPEED = 4;

// ── Combate (shared/weapons.ts tiene los números de cada arma) ─────

/** Vida del jugador (sin armadura en el MVP). */
export const PLAYER_HP = 100;
/** Reaparición tras morir (s). Rey de la Colina usa KOTH_RESPAWN_S. */
export const RESPAWN_S = 3;
/** Invulnerable al reaparecer (s); disparar la cancela. */
export const SPAWN_PROTECTION_S = 2;
/**
 * Dónde reaparecer: al azar entre los puntos cuyo enemigo vivo más cercano está al menos a esta
 * fracción de la distancia del mejor punto (el más lejano de los enemigos), para no ser predecible.
 */
export const SPAWN_FAR_FRACTION = 0.75;
/** Daño por caída: nada hasta FALL_DAMAGE_MIN_M, crece en línea recta y desde FALL_DEATH_M mata. */
export const FALL_DAMAGE_MIN_M = 4;
export const FALL_DEATH_M = 12;
/** Asistencia: hacer al menos este daño a alguien que mató otro (en esa vida). */
export const ASSIST_MIN_DAMAGE = 40;
/** Los pasos de los demás se oyen hasta esta distancia (m). Agachado o caminando (Shift) no suenan. */
export const FOOTSTEP_HEAR_RADIUS_M = 35;
/** Multiplicador de daño a la cabeza: el francotirador (90) mata de un tiro a la cabeza. */
export const HEADSHOT_MULT = 2.5;
/** Cuánto sobresale cada hitbox de su pieza del modelo, por lado (m): apenas sobre la malla. */
export const HITBOX_MARGIN_M = 0.02;

/** Una pieza del cuerpo del soldado: una caja del modelo y, a la vez, una hitbox. */
export interface SoldierPart {
  name: string;
  /** Qué parte cuenta para el daño. */
  part: 'head' | 'body';
  /** Tamaño (m). */
  size: [number, number, number];
  /** Centro, de pie, con los pies en 0 y el frente hacia -z (m). */
  at: [number, number, number];
  /** Giro en grados (x, y, z; orden XYZ). */
  rotDeg?: [number, number, number];
}

/**
 * Cuerpo del soldado (1.8 m de pie): el modelo se arma con estas cajas y las hitboxes son las
 * mismas cajas más HITBOX_MARGIN_M, así que pegar en el modelo es pegar en la hitbox. Agachado,
 * todo se achica en altura a PLAYER_CROUCH_HEIGHT_M. El servidor usa la misma tabla.
 */
export const SOLDIER_BODY: readonly SoldierPart[] = [
  { name: 'leftBoot', part: 'body', size: [0.2, 0.08, 0.24], at: [-0.12, 0.04, -0.02] },
  { name: 'rightBoot', part: 'body', size: [0.2, 0.08, 0.24], at: [0.12, 0.04, -0.02] },
  { name: 'leftLeg', part: 'body', size: [0.17, 0.82, 0.2], at: [-0.12, 0.41, 0] },
  { name: 'rightLeg', part: 'body', size: [0.17, 0.82, 0.2], at: [0.12, 0.41, 0] },
  { name: 'hips', part: 'body', size: [0.42, 0.18, 0.24], at: [0, 0.9, 0] },
  { name: 'torso', part: 'body', size: [0.5, 0.52, 0.28], at: [0, 1.24, 0] },
  { name: 'leftArm', part: 'body', size: [0.12, 0.6, 0.14], at: [-0.33, 1.2, 0], rotDeg: [0, 0, -6] },
  { name: 'rightArm', part: 'body', size: [0.12, 0.6, 0.14], at: [0.33, 1.2, 0], rotDeg: [0, 0, 6] },
  { name: 'head', part: 'head', size: [0.24, 0.26, 0.26], at: [0, 1.65, 0] },
];
/** Sacar un arma al cambiar: no se puede disparar mientras tanto (s). */
export const WEAPON_SWITCH_S = 0.35;
/** Tiempo para llevar el arma a la cara al apuntar (clic derecho), y para bajarla (s). */
export const AIM_TIME_S = 0.15;
/** Un clic de arma semiautomática apretado un poco antes de poder disparar sale igual (s). */
export const TRIGGER_BUFFER_S = 0.1;
/** Sin disparar este tiempo (además del intervalo del arma), el patrón de retroceso vuelve a empezar (s). */
export const RECOIL_RESET_S = 0.25;

// ── Modos (docs/modos.md, server/modes/) ────────────────────────────

/** Deathmatch: jugadores como mucho (con bots), bajas para ganar y tiempo de la partida (s). */
export const DM_MAX_PLAYERS = 12;
export const DM_SCORE_LIMIT = 25;
export const DM_TIME_LIMIT_S = 600;
/** Deathmatch por equipos: jugadores como mucho y bajas del equipo para ganar (mismo tiempo). */
export const TDM_MAX_PLAYERS = 12;
export const TDM_SCORE_LIMIT = 50;
/**
 * Rey de la Colina (todos contra todos o 5v5): jugadores como mucho (con bots), puntos para ganar
 * (del jugador o del equipo) y tiempo de la partida (s).
 */
export const KOTH_MAX_PLAYERS = 10;
export const KOTH_SCORE_LIMIT = 150;
export const KOTH_TIME_LIMIT_S = 600;
/** Reaparición en Rey de la Colina (s). */
export const KOTH_RESPAWN_S = 5;
/** Puntos por segundo dentro de la zona sin enemigos en ella. */
export const HILL_POINTS_PER_S = 1;
/** La zona se mueve a otra cada HILL_ROTATE_S (s); el HUD avisa HILL_WARNING_S antes (s). */
export const HILL_ROTATE_S = 60;
export const HILL_WARNING_S = 10;
/** Nadie reaparece a menos de esto (m, en horizontal) de la zona activa, si queda otro punto. */
export const HILL_SPAWN_CLEAR_M = 10;
/**
 * Duelo 1v1 (por rondas): jugadores (uno por lado), rondas para ganar, rondas como mucho (si hay
 * empates puede no llegar nadie: gana el que tenga más) y duración de cada ronda (s).
 */
export const DUEL_MAX_PLAYERS = 2;
export const DUEL_ROUNDS_TO_WIN = 5;
export const DUEL_MAX_ROUNDS = 9;
export const DUEL_ROUND_S = 90;
/** Eliminación 5v5 (por rondas, estilo Counter-Strike): lo mismo que el Duelo. */
export const ELIM_MAX_PLAYERS = 10;
export const ELIM_ROUNDS_TO_WIN = 8;
export const ELIM_MAX_ROUNDS = 15;
export const ELIM_ROUND_S = 120;
/** Al empezar cada ronda: "congelación", nadie camina ni dispara (s). */
export const ROUND_FREEZE_S = 5;
/** Terminada una ronda: quién la ganó en pantalla, todo quieto, hasta la siguiente (s). */
export const ROUND_END_S = 5;
/** Pantalla de fin de partida (marcador final y MVP): a este tiempo empieza la siguiente (s). */
export const MATCH_END_SCREEN_S = 15;
/** Un suicidio (caída, granada propia) en los modos por puntos: bajas que resta. */
export const SUICIDE_PENALTY = 1;

// ── Último en pie (docs/modos.md → Último en pie) ──────────────────

/** Jugadores como mucho (se rellena con bots). */
export const ROYALE_MAX_PLAYERS = 24;
/** Con menos jugadores que esto no empieza: se espera jugando libre, con reaparición. */
export const ROYALE_MIN_PLAYERS = 2;
/** Los primeros segundos de la partida, quien entra a la sala aparece vivo (después, de espectador). */
export const ROYALE_JOIN_WINDOW_S = 90;
/** Spawns aleatorios en un anillo alrededor del centro del mapa (m, distancia al centro). */
export const ROYALE_SPAWN_MIN_R_M = 60;
export const ROYALE_SPAWN_MAX_R_M = 420;
/** Último en pie: nadie aparece a menos de esto (m) de otro jugador vivo, si hay lugar. */
export const ROYALE_SPAWN_GAP_M = 50;
/** Drops activos a la vez (armas y munición, paquetes de granadas, botiquines); nada reaparece. */
export const ROYALE_DROPS_ACTIVE = 20;
export const ROYALE_GRENADE_DROPS_ACTIVE = 10;
export const ROYALE_MEDKITS_ACTIVE = 15;

// ── Zona que se cierra (shared/zone.ts) ─────────────────────────────

/** Radio del primer círculo (m), centrado en el mapa. */
export const ZONE_START_RADIUS_M = 500;
/** Al empezar, la zona se queda quieta este tiempo (s): fase de saqueo. */
export const ZONE_INITIAL_WAIT_S = 180;
/** Después, cada este tiempo (s) el borde avanza ZONE_SHRINK_STEP_M (m) hacia adentro... */
export const ZONE_PHASE_INTERVAL_S = 120;
export const ZONE_SHRINK_STEP_M = 100;
/** ...moviéndose durante este tiempo (s); el resto del intervalo queda quieta. */
export const ZONE_SHRINK_DURATION_S = 30;
/** Nunca se cierra a cero: se detiene en un círculo de esta área (m², radio ≈ 5.6 m). */
export const ZONE_MIN_AREA_M2 = 100;
/** Daño por segundo fuera de la zona en cada etapa (la última es el círculo mínimo). */
export const ZONE_DPS_BY_PHASE: readonly number[] = [1, 2, 4, 8, 15, 25];
/** En el círculo mínimo el daño sigue subiendo: tanto por cada segundo que pasa allí. */
export const ZONE_FINAL_DPS_PER_S = 1;
/** El daño de la zona se aplica de una vez cada este tiempo (s). */
export const ZONE_DAMAGE_INTERVAL_S = 1;

// ── Bots de prueba (server/bots.ts) ─────────────────────────────────

/** Bots que se pueden pedir con ?bots=N al crear la sala (además, nunca más que el máximo del modo). */
export const BOTS_MAX = 23;
/** Ven a un enemigo hasta esta distancia (m) y dentro de este ángulo de visión (grados, total). */
export const BOT_SIGHT_M = 60;
export const BOT_FOV_DEG = 150;
/** Cada cuánto miran a su alrededor (s). */
export const BOT_PERCEPTION_S = 0.1;
/** Tiempo de reacción: desde que ven a alguien hasta el primer disparo (s, al azar entre los dos). */
export const BOT_REACTION_MIN_S = 0.3;
export const BOT_REACTION_MAX_S = 0.6;
/**
 * Puntería imperfecta: al ver a alguien la mira arranca con un error de hasta BOT_AIM_ERROR_DEG que
 * se corrige con este tiempo característico (s), más un temblor que nunca se va (grados).
 */
export const BOT_AIM_ERROR_DEG = 6;
export const BOT_AIM_SETTLE_S = 0.35;
export const BOT_AIM_JITTER_DEG = 0.8;
/** Giro máximo de la mira (grados por segundo). */
export const BOT_TURN_RATE_DEG_S = 320;
/** Disparan solo si la mira está a menos de esto del blanco (grados). */
export const BOT_FIRE_CONE_DEG = 4;
/** Entre dos disparos de un arma semiautomática esperan además entre estos tiempos (s). */
export const BOT_SEMI_AUTO_PAUSE_MIN_S = 0.12;
export const BOT_SEMI_AUTO_PAUSE_MAX_S = 0.35;
/** En combate se acercan si están más lejos que el máximo y se alejan si están más cerca que el mínimo (m). */
export const BOT_ENGAGE_MIN_M = 6;
export const BOT_ENGAGE_MAX_M = 22;
/** En combate se mueven a esta fracción de su velocidad (de costado, o para acercarse o alejarse). */
export const BOT_COMBAT_MOVE = 0.5;
/** En combate cambian de lado al moverse de costado cada tanto (s, al azar entre los dos). */
export const BOT_STRAFE_MIN_S = 0.5;
export const BOT_STRAFE_MAX_S = 1.4;
/** Llegaron a un punto del grafo al estar a menos de esto en horizontal (m). */
export const BOT_WAYPOINT_REACH_M = 0.7;
/** Atascados: si en este tiempo (s) avanzan menos que BOT_STUCK_M (m), saltan; al doble, buscan otro camino. */
export const BOT_STUCK_S = 0.8;
export const BOT_STUCK_M = 0.5;
/** Recuerdan dónde vieron por última vez a su blanco este tiempo (s) y van a buscarlo. */
export const BOT_MEMORY_S = 5;
/** Sin nadie a la vista, eligen ir hacia el enemigo más cercano con esta probabilidad (si no, a un lugar al azar). */
export const BOT_HUNT_CHANCE = 0.7;
/** Sin arma principal, van por la más cercana del piso si está a menos de esto (m). */
export const BOT_LOOT_RADIUS_M = 30;
/** Rey de la Colina: sin nadie a la vista, eligen ir a la zona (o quedarse en ella) con esta probabilidad. */
export const BOT_HILL_CHANCE = 0.8;
/** Último en pie: sin arma principal, van por una del piso a menos de esto (m): el mapa es grande. */
export const BOT_ROYALE_LOOT_RADIUS_M = 90;
/** Último en pie: se meten en la zona hasta esta fracción del radio (no se quedan en el borde). */
export const BOT_ZONE_DEPTH = 0.6;
/**
 * Último en pie: cuando la zona cambia, cada bot recalcula su camino en algún momento de este
 * lapso (s), no todos en el mismo tick (el grafo del mapa completo es grande).
 */
export const BOT_REPLAN_SPREAD_S = 1.5;

// ── Drops y recogida (server/loot.ts, shared/pickup.ts) ────────────
// Qué sale y con qué probabilidad está en LOOT_TABLE (shared/weapons.ts).

/** Drops activos a la vez en el mapa (armas y cajas de munición). Último en pie: ROYALE_DROPS_ACTIVE. */
export const DROPS_ACTIVE = 12;
/** Al recoger un drop, otro aparece en otro punto entre estos tiempos (s, al azar). */
export const DROP_RESPAWN_MIN_S = 20;
export const DROP_RESPAWN_MAX_S = 40;
/** Un drop nunca sale a menos de esto de un punto de aparición de jugadores (m)... */
export const DROP_MIN_DIST_SPAWN_M = 15;
/** ...ni de un jugador vivo (m), ni a su vista directa. */
export const DROP_MIN_DIST_PLAYER_M = 15;
/** Altura sobre el piso a la que se mira un drop para saber si alguien lo ve (m). */
export const DROP_SIGHT_HEIGHT_M = 0.6;
/** Francotiradores en el mapa a la vez como mucho (en el piso y en manos de jugadores). */
export const MAX_SNIPERS_ON_MAP = 2;
/** Si al tocar la reaparición no hay ningún punto que sirva, se vuelve a intentar a este ritmo (s). */
export const DROP_RETRY_S = 2;
/** Lo que suelta un jugador (al morir o al cambiar de arma; también granadas y botiquines) desaparece a este tiempo (s). */
export const DROPPED_WEAPON_TTL_S = 30;
/** Alcance para recoger: distancia horizontal desde el centro de los pies (m). */
export const PICKUP_RADIUS_M = 1.5;
/** Margen del servidor sobre ese alcance, por diferencias de predicción (m). */
export const PICKUP_SLACK_M = 0.5;
/** Al soltar varias cosas juntas (al morir), las granadas y botiquines quedan en un círculo de este radio (m). */
export const DROP_SCATTER_M = 0.8;

// ── Granadas (shared/grenades.ts; los números de cada tipo están en GRENADES de shared/weapons.ts) ──

/** Granadas que se cargan como mucho, de cualquier tipo. */
export const GRENADE_MAX_CARRY = 3;
/** Paquetes de granadas en el piso a la vez (aparte de las armas). Último en pie: ROYALE_GRENADE_DROPS_ACTIVE. */
export const GRENADE_DROPS_ACTIVE = 5;
/** Velocidad del lanzamiento normal y del corto y suave (clic derecho mientras se prepara) (m/s). */
export const GRENADE_THROW_SPEED = 16;
export const GRENADE_SOFT_THROW_SPEED = 6.5;
/** La granada sale un poco más arriba de donde apunta la mira (grados): arco natural. */
export const GRENADE_THROW_LIFT_DEG = 7;
/** Entre dos lanzamientos (s). */
export const GRENADE_THROW_COOLDOWN_S = 0.8;
/** Física de la granada: gravedad (m/s²), rebote (velocidad que conserva al chocar), roce al
 * rebotar (lo que conserva de lado), freno rodando (1/s) y por debajo de qué velocidad se queda quieta (m/s). */
export const GRENADE_GRAVITY = 20;
export const GRENADE_BOUNCE = 0.4;
export const GRENADE_FRICTION = 0.7;
export const GRENADE_ROLL_DRAG = 2.5;
export const GRENADE_REST_SPEED = 0.35;
/** En el agua: freno (1/s) y velocidad a la que se hunde (m/s). */
export const GRENADE_WATER_DRAG = 5;
export const GRENADE_SINK_SPEED = 1;
/** Una granada que nunca explota (cayó fuera de todo) se borra a este tiempo (s). */
export const GRENADE_MAX_LIFE_S = 12;
/** Fragmentación bajo el agua: multiplicador del daño. */
export const FRAG_WATER_MULT = 0.5;
/** Aturdido por fragmentación: STUN_MAX_S hasta STUN_NEAR_M, baja a STUN_MIN_S en STUN_FAR_M; más lejos, nada. */
export const STUN_MIN_S = 2;
export const STUN_MAX_S = 4;
export const STUN_NEAR_M = 2;
export const STUN_FAR_M = 8;
/** Cegadora: ceguera máxima (s), multiplicador con visión nocturna, y distancia a la que deja de cegar (m). */
export const FLASH_BLIND_MAX_S = 3;
export const FLASH_NV_MULT = 2;
export const FLASH_RANGE_M = 25;
/** Cegadora: hasta esta distancia ciega de lleno (m); más lejos baja hasta 0 en FLASH_RANGE_M. */
export const FLASH_FULL_M = 6;
/** Menos ceguera que esto no se aplica (s). */
export const FLASH_MIN_BLIND_S = 0.25;
/** Charco (venenosa) y fuego en el piso (incendiaria): lo que tarda en extenderse (s) y el
 * escalón más alto por el que baja (m); no sube por paredes. */
export const PUDDLE_SPREAD_S = 1;
export const PUDDLE_MAX_DROP_M = 1;
/** Sensor: pulsos de escaneo y tiempo entre ellos (s). */
export const SENSOR_PULSES = 3;
export const SENSOR_PULSE_INTERVAL_S = 1;
/** Criogénica: velocidad que queda en el centro y en el borde del radio (fracción). */
export const CRYO_SLOW_NEAR = 0.4;
export const CRYO_SLOW_FAR = 0.6;

// ── Estados alterados (shared/status.ts) ───────────────────────────

/** Envenenado: daño por segundo pisando el charco y después de salir, y cuánto sigue al salir (s). */
export const POISON_DPS_IN_CLOUD = 5;
export const POISON_DPS_AFTER = 3;
export const POISON_LINGER_S = 5;
/** Quemado: daño por segundo y duración (s; se renueva en el fuego). El agua lo apaga. */
export const BURN_DPS = 4;
export const BURN_S = 4;
/** Interferencia (pulso EMP) y Revelado (sensor): duración (s). */
export const INTERFERENCE_S = 5;
export const REVEALED_S = 5;
/** Ralentizado (criogénica): duración (s). */
export const SLOWED_S = 4;
/** Aturdido: dispersión extra del arma por la mira que se balancea (grados). */
export const STUN_SPREAD_DEG = 2.5;

// ── Botiquines ──────────────────────────────────────────────────────

/** Vida que cura (sin pasar de PLAYER_HP) y lo que tarda en usarse (s; el daño lo interrumpe y no se gasta). */
export const MEDKIT_HEAL = 50;
export const MEDKIT_USE_S = 2;
/** Botiquines guardados como mucho. */
export const MEDKIT_MAX_CARRY = 2;
/** Botiquines activos a la vez en el mapa, y cuándo aparece otro tras recoger uno (s). */
export const MEDKITS_ACTIVE = 8;
export const MEDKIT_RESPAWN_S = 45;
/** Velocidad al moverse mientras se usa (fracción). */
export const MEDKIT_MOVE_MULT = 0.5;

// ── Visión nocturna (shared/nightVision.ts) ────────────────────────

/** Batería de las gafas (s de uso) y lo que tarda en recargarse entera con las gafas apagadas (s). */
export const NV_BATTERY_S = 20;
export const NV_RECHARGE_S = 30;
/** Batería mínima para volver a encenderlas (s): evita prender y apagar con la batería vacía. */
export const NV_MIN_BATTERY_S = 2;
/** Transición al encender o apagar (s). */
export const NV_TOGGLE_S = 0.4;
/** Encandilamiento: brillo (0–1) de lo que se mira desde el que empieza a encandilar... */
export const NV_GLARE_THRESHOLD = 0.3;
/** ...tiempo mirando algo a pleno brillo hasta que encandila (s)... */
export const NV_GLARE_BUILDUP_S = 0.35;
/** ...y duración de la pantalla blanca: más larga cuanto más brillante (s). */
export const NV_GLARE_MIN_S = 0.5;
export const NV_GLARE_MAX_S = 1;

// ── Estilo (cyberpunk) ──────────────────────────────────────────────

/** Brillo máximo de los neones del escenario (siempre menor que el de los jugadores). */
export const ENV_EMISSIVE_MAX = 0.6;
/** Brillo de los neones de los jugadores. */
export const PLAYER_EMISSIVE = 1.0;

// ── Interfaz móvil y ajustes (docs/hud-movil-ajustes.md) ───────────

/** Pantallas táctiles con el lado corto hasta este tamaño (px CSS) cuentan como móvil. */
export const MOBILE_MAX_SHORT_SIDE_PX = 1100;
/** Opacidad de los botones táctiles en reposo y mientras se tocan, y el rango del ajuste. */
export const TOUCH_OPACITY_REST = 0.5;
export const TOUCH_OPACITY_PRESSED = 0.7;
export const TOUCH_OPACITY_MIN = 0.2;
export const TOUCH_OPACITY_MAX = 0.8;
/** Área táctil (px CSS) del botón de disparo y mínima de los demás; el tamaño se ajusta con un factor ≥ 1. */
export const TOUCH_FIRE_PX = 80;
export const TOUCH_BUTTON_PX = 56;
/** Iconos de los menús, arriba (gestos, ajustes, marcador, visión nocturna y minimapa). */
export const TOUCH_ICON_PX = 44;
/** El centro de la pantalla que queda libre: círculo de este diámetro (fracción del alto) alrededor de la mira. */
export const TOUCH_FREE_CENTER = 0.6;
/** Joystick flotante: recorrido del pulgar (px), zona muerta y hasta dónde se camina en silencio (fracción). */
export const JOYSTICK_RADIUS_PX = 56;
export const JOYSTICK_DEADZONE = 0.15;
export const JOYSTICK_WALK_MAX = 0.7;
/** Dejar apretado el botón de granada este tiempo la prepara; un toque más corto cambia de tipo (s). */
export const TOUCH_GRENADE_HOLD_S = 0.2;
/** Vibración al tocar un botón (ms). */
export const TOUCH_VIBRATE_MS = 12;
/** En móvil, el kill feed (líneas) y los avisos se desvanecen a este tiempo (s). */
export const MOBILE_FEED_LINES = 3;
export const MOBILE_NOTICE_S = 4;
/**
 * Asistencia de puntería (solo táctil): con la mira a menos de este ángulo del borde de un enemigo
 * a la vista, el giro se frena hasta AIM_ASSIST_SLOWDOWN (fracción del giro que queda encima de él).
 */
export const AIM_ASSIST_CONE_DEG = 4;
export const AIM_ASSIST_SLOWDOWN = 0.5;
export const AIM_ASSIST_RANGE_M = 60;
/** Campo de visión vertical: por defecto y rango del ajuste (grados). */
export const FOV_DEFAULT_DEG = 75;
export const FOV_MIN_DEG = 70;
export const FOV_MAX_DEG = 110;
/**
 * En Móvil, una pantalla más ancha que esto (ancho / alto) no abre más el campo de visión hacia los
 * lados: se acerca, para que los enemigos no se vean diminutos.
 */
export const FOV_REF_ASPECT = 16 / 9;
/** Minimapa: metros del centro al borde, en el área de los modos rápidos y en el mapa completo. */
export const MINIMAP_RANGE_M = 45;
export const MINIMAP_RANGE_ROYALE_M = 140;
