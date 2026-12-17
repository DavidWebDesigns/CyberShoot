# Constantes del juego (fuente única de números)

Todos estos valores viven en `shared/constants.ts` (y las armas en `shared/weapons.ts`). Si un número cambia, se cambia **aquí y en ese archivo**, nunca dentro de la lógica. Los demás documentos explican el porqué; esta tabla manda en los números.

## Red y salas
| Constante | Valor |
|---|---|
| `TICK_RATE` / `TICK_MS` | 30 por segundo / 33.3 ms (2 pasos de física por tick) |
| `INTERP_DELAY_MS` | 100 |
| `LAG_COMP_MAX_MS` / `LAG_COMP_HISTORY_S` (retroceso máximo / historial de posiciones guardado) | 200 ms / 1 s |
| `FIRE_TIMING_SLACK_S` (margen de la cadencia por variación de cuadros) | 0.05 s |
| `FIRE_ORIGIN_TOLERANCE_M` (distancia aceptada entre los ojos del cliente y los del servidor) | 0.75 m |
| `SCORE_SEND_INTERVAL_S` (el marcador viaja cuando cambia, como mucho cada) | 0.5 s |
| `INTEREST_RADIUS_M` (jugadores que se envían a cada cliente; a los eliminados de Último en pie, que miran, se les mandan todos los vivos) | 250 |
| `ROOM_CODE_LENGTH` / `ROOM_CODE_ALPHABET` | 6 / `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (sin O/0, I/1) |
| `ROOM_MAX_PLAYERS` | 24 |
| `ROOM_EMPTY_TTL_S` | 120 |
| `RECONNECT_WINDOW_S` | 60 |
| `QUICKPLAY_BOT_FILL_S` | 30 |
| `QUICKPLAY_MIN_PLAYERS` | 2 (Deathmatch, 1v1) / 4 (resto) |
| `NAME_MAX_LENGTH` | 16 |
| `INPUT_RATE_TOLERANCE` (pasos aceptados por segundo, anti-trampa de velocidad) | 1.05 × 60 |
| `INPUT_BURST_STEPS` (crédito de pasos guardado) | 30 (0.5 s) |
| `INPUT_JITTER_STEPS` / `INPUT_DRAIN_TICKS` (cola larga → 1 paso extra) | más de 4 pasos durante 15 ticks seguidos |
| `INPUT_QUEUE_MAX_STEPS` (cola máxima de comandos por jugador) | 30 (0.5 s) |

Límites del servidor (no son de gameplay; viven en `server/config.ts`): 500 salas abiertas, 10 salas creadas por IP por minuto, 120 mensajes por segundo por conexión (ráfaga de 240), mensajes de 16 KB como máximo. Variables de entorno del servidor: `PORT` (3000 por defecto), `TRUST_PROXY` y `ALLOWED_ORIGINS` (páginas de otros sitios que pueden abrir el WebSocket; ver docs/red-y-salas.md → Publicar).

## Color del jugador
| Constante | Valor |
|---|---|
| `PLAYER_COLOR_MIN_LIGHTNESS` / `PLAYER_COLOR_MAX_LIGHTNESS` (HSL) | 0.35 / 0.75 |
| `PLAYER_COLOR_MIN_DISTANCE` (distancia RGB 0–1 para "casi iguales") | 0.2 |
| `PLAYER_COLOR_HUE_STEP_DEG` (giro de tono al separar colores) | 15° |
| Paleta (`PLAYER_PALETTE`, `client/render/style.ts`) | 16 colores, distancia mínima entre ellos 0.245 |

## Mapa y render
| Constante | Valor |
|---|---|
| `MAP_SIZE_M` | 1000 (1 km²) |
| `VOXEL_SIZE_M` | 0.5 |
| `MAP_HEIGHT_VOXELS` | 64 (32 m) |
| `CHUNK_SIZE` | 32³ |
| `MAP_SIZE_VOXELS` | 2000 (= `MAP_SIZE_M` / `VOXEL_SIZE_M`) |
| `VIEW_DISTANCE_M` / `VIEW_DISTANCE_LOW_M` | 200 (PC) / 100 (Móvil, preset Bajo) |
| `WAREHOUSE_CORE_SIZE_M` (núcleo de la bodega, modos rápidos) | ~100 × 70 m |
| `LIGHT_LEVEL_MAX` (nivel de luz por voxel) | 0–15 |
| Suelo del mapa 1 (`groundLevel`) | y = 12 voxeles (6 m): el agua, el túnel y el subnivel quedan por debajo |
| Subnivel del mapa 1 (`SUB_FLOOR` / `SUB_TOP` en `industrial/layout.ts`) | se camina en y = 4 voxeles (4 m bajo la superficie); pasillos de 3 m de alto y de ancho, galerías de 6 m; celdas de 16 m (`SUB_CELL` = 32) |
| Agua de los canales / de los colectores del subnivel | y 2–6 (2.5 m de hondo) / y 1–3 (1.5 m, a ras del piso) |

## Jugador
| Constante | Valor |
|---|---|
| `PLAYER_HP` | 100 |
| Caja de colisión (`PLAYER_WIDTH_M` × `PLAYER_HEIGHT_M`) | 0.6 × 1.8 × 0.6 m |
| `PLAYER_CROUCH_HEIGHT_M` (agachado) | 1.2 m |
| `PLAYER_EYE_HEIGHT_M` / `PLAYER_CROUCH_EYE_HEIGHT_M` | 1.6 / 1.05 m |
| `SPEED_RUN` / `SPEED_WALK` / `SPEED_CROUCH` | 6.5 / 3 / 2.2 m/s |
| Penalización con francotirador | −10 % |
| `GROUND_ACCEL` / `AIR_ACCEL` | 65 / 25 m/s² |
| `GRAVITY` / `MAX_FALL_SPEED` | 26 m/s² / 40 m/s |
| `JUMP_HEIGHT_M` | 1.15 (sube a cajas de 1 m; 0.6 s en el aire) |
| `COYOTE_TIME_S` / `JUMP_BUFFER_S` (salto que perdona) | 0.1 / 0.12 s |
| `STEP_HEIGHT_M` (escalón automático) | 0.5 (1 voxel) |
| `PHYSICS_HZ` (paso fijo de la física, cliente y servidor) | 60 |
| `WATER_SPEED_FACTOR` | 0.5 |
| `WATER_SWIM_DEPTH_M` (desde aquí se nada) | 1.0 |
| `WATER_FLOAT_DEPTH_M` (superficie sobre los pies al flotar) | 1.3 |
| `SWIM_RISE_SPEED` / `SWIM_DIVE_SPEED` | 2 / 1.5 m/s |
| `WATER_DRAG` | 6 /s |
| `WATER_EXIT_STEP_M` (orilla a la que se trepa desde el agua) | 1.5 |
| `LADDER_CLIMB_SPEED` (escaleras de mano) | 4 m/s |
| `FALL_DAMAGE_MIN_M` / `FALL_DEATH_M` | 4 / 12 m (en línea recta entre ambos, redondeado hacia arriba: 8 m = 50) |
| `RESPAWN_S` | 3 (Rey de la Colina: `KOTH_RESPAWN_S` = 5; por rondas no se reaparece dentro de la ronda) |
| `SPAWN_PROTECTION_S` (también al entrar a la sala; disparar la corta; no al empezar una ronda) | 2 |
| `SPAWN_FAR_FRACTION` (se reaparece al azar entre los puntos al menos así de lejos de los enemigos, comparado con el más lejano) | 0.75 |
| `ASSIST_MIN_DAMAGE` (daño a una víctima que mató otro para sumar asistencia) | 40 |
| `FOOTSTEP_HEAR_RADIUS_M` (hasta dónde se oyen los pasos de los demás) | 35 m |
| Armas que se cargan | 2 (pistola + 1 principal) |
| `HITBOX_MARGIN_M` (cuánto sobresale cada hitbox de su pieza, por lado) | 0.02 |

**Cuerpo del soldado (`SOLDIER_BODY`)**: el maniquí se arma con estas cajas y cada una es también una hitbox (más el margen). De pie, pies en 0, frente hacia -z; agachado, todo se achica en altura a 1.2 m. Las cajas giran con el personaje.

| Pieza | Cuenta como | Tamaño (ancho × alto × fondo, m) | Centro (x, y, z) |
|---|---|---|---|
| Botas (2) | cuerpo | 0.2 × 0.08 × 0.24 | (±0.12, 0.04, -0.02) |
| Piernas (2) | cuerpo | 0.17 × 0.82 × 0.2 | (±0.12, 0.41, 0) |
| Cadera | cuerpo | 0.42 × 0.18 × 0.24 | (0, 0.9, 0) |
| Torso | cuerpo | 0.5 × 0.52 × 0.28 | (0, 1.24, 0) |
| Brazos (2), abiertos 6° | cuerpo | 0.12 × 0.6 × 0.14 | (±0.33, 1.2, 0) |
| Cabeza | cabeza | 0.24 × 0.26 × 0.26 | (0, 1.65, 0) |

## Visión nocturna
| Constante | Valor |
|---|---|
| Tecla | V |
| `NV_BATTERY_S` | 20 (se recarga sola apagada) |
| `NV_RECHARGE_S` (de vacía a llena, apagadas) | 30 |
| `NV_MIN_BATTERY_S` (para volver a encenderlas) | 2 |
| `NV_TOGGLE_S` | 0.4 |
| `NV_GLARE_MIN_S` / `NV_GLARE_MAX_S` (pantalla blanca) | 0.5 / 1 (más larga cuanto más brillante) |
| `NV_GLARE_THRESHOLD` (brillo 0–1 desde el que encandila) | 0.3 |
| `NV_GLARE_BUILDUP_S` (mirando algo a pleno brillo) | 0.35 |

El brillo que "ven" las gafas (neón 1, superficie iluminada 0.55, aire libre 0.5, zona oscura 0, en un cono de 7° y 40 m) está en `GLARE_SAMPLING` de `client/render/style.ts`, porque depende de cómo se dibuja la escena.

## Armas y drops
| Arma | Daño | Disparos/s | Cargador | Recarga | Rareza en drops |
|---|---|---|---|---|---|
| Pistola (inicial) | 25 | 4 | 12 | 1.5 s | — |
| SMG | 20 | 12 | 30 | 2.0 s | 35 % |
| Rifle | 30 | 9 | 30 | 2.5 s | 30 % |
| Escopeta | 8 × 10 | 1.2 | 6 | 3.0 s | 20 % |
| Francotirador | 90 | 0.8 | 5 | 3.5 s | 10 % |
| Caja de munición | — | — | — | — | 5 % |

Detalle de cada arma (`WEAPONS` en `shared/weapons.ts`; ángulos = radio del cono, en grados):

| Arma | Modo | Alcance | Caída de daño (desde → hasta, mínimo) | Dispersión quieto / +corriendo / +en el aire | Apuntando: dispersión × / campo de visión | Retroceso por disparo (sube / vaivén) |
|---|---|---|---|---|---|---|
| Pistola | semiautomática | 150 m | 20 → 50 m, 60 % | 0.5 / +1.6 / +4 | × 0.5 / 60° | 1.3° / ±0.35° |
| SMG | automática | 150 m | 12 → 35 m, 55 % | 1.1 / +0.6 / +3 | × 0.6 / 62° | 0.45° (desde el 9.º, × 0.35) / ±0.55° |
| Rifle | automática | 250 m | 30 → 80 m, 70 % | 0.35 / +3 / +5 | × 0.4 / 55° | 0.7° (desde el 10.º, × 0.3) / ±0.85° |
| Escopeta | semiautomática | 40 m | 6 → 25 m, 25 % | 0.3 / +1 / +2 + cono de perdigones 5.5 | × 0.85 / 65° | 4° / ±0.6° |
| Francotirador | semiautomática | 400 m | 150 → 300 m, 85 % | 6 / +6 / +10 | × 0.01 (visor) / 20° | 5° / ±0.5° |

Además: agachado (quieto) la dispersión del arma baja (rifle × 0.75, pistola × 0.8, SMG × 0.85); cada disparo seguido suma "bloom" (pistola 0.7°, SMG 0.22°, rifle 0.28°, con tope de 3–4°) que se recupera a 6–8°/s; la mira vuelve sola a su lugar a 6–12°/s al dejar de disparar. El francotirador baja la velocidad al 90 % (`moveSpeedMult`).

| Constante | Valor |
|---|---|
| `WEAPON_SWITCH_S` (sacar el arma al cambiar) | 0.35 |
| `AIM_TIME_S` (llevar el arma a la cara, clic derecho) | 0.15 |
| `TRIGGER_BUFFER_S` (clic apenas antes de tiempo en semiautomáticas) | 0.1 |
| `RECOIL_RESET_S` (sin disparar, el patrón de retroceso vuelve a empezar) | 0.25 |

| Constante | Valor |
|---|---|
| `HEADSHOT_MULT` | 2.5 |
| `ASSIST_MIN_DAMAGE` | 40 |

Drops (`server/loot.ts`; la rareza es `LOOT_TABLE` en `shared/weapons.ts`, la columna "Rareza en drops" de arriba):

| Constante | Valor |
|---|---|
| `DROPS_ACTIVE` (drops del mapa a la vez) | 12 (Último en pie: `ROYALE_DROPS_ACTIVE` = 20, sin reaparición) |
| `DROP_RESPAWN_MIN_S` / `DROP_RESPAWN_MAX_S` (otro sorteo en otro punto tras recoger) | 20 / 40, al azar (por rondas no hay: los drops se regeneran enteros al empezar cada ronda) |
| `DROP_MIN_DIST_SPAWN_M` (puntos candidatos lejos de los spawns) | 15 |
| `DROP_MIN_DIST_PLAYER_M` (al reaparecer, lejos de todo jugador) | 15 |
| `DROP_SIGHT_HEIGHT_M` (altura sobre el piso que no debe ver ningún jugador al reaparecer) | 0.6 |
| `DROP_RETRY_S` (sin punto válido, vuelve a probar) | 2 |
| `MAX_SNIPERS_ON_MAP` (en el piso y en las manos) | 2 |
| `DROPPED_WEAPON_TTL_S` (lo soltado desaparece) | 30 (también granadas y botiquines soltados) |
| `PICKUP_RADIUS_M` (alcance para recoger, en horizontal) | 1.5 |
| `PICKUP_SLACK_M` (margen del servidor al validar) | 0.5 |
| Reserva al recoger un arma principal nueva | 2 cargadores |
| `AMMO_BOX_MAGS` (caja de munición) | +2 cargadores del arma principal |
| Rareza en Último en pie (`ROYALE_LOOT_TABLE`: las armas no reaparecen, salen más cajas de munición) | subfusil 30 %, rifle 27 %, escopeta 17 %, francotirador 8 % (máx. 2), munición 18 % |

Cómo se ve lo que hay en el piso (base hexagonal, anillo, flotar, girar, parpadeo, distancia de dibujo) está en `DROP_STYLE` de `client/render/style.ts`.

## Modos
| Modo | Jugadores | Para ganar | Tiempo |
|---|---|---|---|
| Deathmatch (`DM_MAX_PLAYERS`, `DM_SCORE_LIMIT`, `DM_TIME_LIMIT_S`) | hasta 12 | 25 bajas | 10 min |
| Deathmatch por equipos (`TDM_MAX_PLAYERS`, `TDM_SCORE_LIMIT`; mismo tiempo) | hasta 12 | 50 bajas del equipo | 10 min |
| Rey de la Colina, también por equipos (`KOTH_MAX_PLAYERS`, `KOTH_SCORE_LIMIT`, `KOTH_TIME_LIMIT_S`) | hasta 10 | 150 puntos (1/s en la zona) | 10 min; zona rota cada 60 s, aviso 10 s antes |
| Duelo 1v1 (`DUEL_MAX_PLAYERS`, `DUEL_ROUNDS_TO_WIN`, `DUEL_MAX_ROUNDS`, `DUEL_ROUND_S`) | 2 | 5 rondas (máx. 9) | rondas de 90 s; cambio de lado tras la 4 |
| Eliminación 5v5 (`ELIM_MAX_PLAYERS`, `ELIM_ROUNDS_TO_WIN`, `ELIM_MAX_ROUNDS`, `ELIM_ROUND_S`) | hasta 10 | 8 rondas (máx. 15) | rondas de 2 min; cambio de lado tras la 7 |
| Último en pie (`ROYALE_MAX_PLAYERS`) | hasta 24 (se rellena con bots) | último vivo | ~13 min como máximo (la zona llega al mínimo a los 11:30) |

| Constante | Valor |
|---|---|
| `MATCH_END_SCREEN_S` (pantalla de fin de partida hasta la próxima, que empieza sola) | 15 s |
| `SUICIDE_PENALTY` (bajas que resta morir por caída o granada propia; no en práctica libre, Rey de la Colina, por rondas ni Último en pie) | 1 |

Último en pie (`server/modes/lastStanding.ts`):

| Constante | Valor |
|---|---|
| `ROYALE_MIN_PLAYERS` (con menos se espera jugando libre, con reaparición y sin zona) | 2 |
| `ROYALE_JOIN_WINDOW_S` (quien entra a la sala en estos primeros segundos de la partida aparece vivo; después, espectador) | 90 s |
| `ROYALE_SPAWN_MIN_R_M` / `ROYALE_SPAWN_MAX_R_M` (los spawns al azar, en un anillo alrededor del centro del mapa) | 60 / 420 m |
| `ROYALE_SPAWN_GAP_M` (cada uno aparece al menos así de lejos de los demás, si hay lugar) | 50 m |
| `ROYALE_DROPS_ACTIVE` / `ROYALE_GRENADE_DROPS_ACTIVE` / `ROYALE_MEDKITS_ACTIVE` (a la vez, sin reaparición, dentro del primer círculo) | 20 / 10 / 15 |

## Rondas (Duelo y Eliminación)
| Constante | Valor |
|---|---|
| `ROUND_FREEZE_S` (congelación al empezar cada ronda: todos en su base, nadie camina, dispara ni recibe daño) | 5 s |
| `ROUND_END_S` (pausa al terminar la ronda, con el cartel de quién la ganó) | 5 s |
| Cambio de lado (`sideSwapRound` en `shared/modes.ts`) | después de la mitad de las rondas máximas, redondeada hacia abajo: 7 en 5v5, 4 en el Duelo |

Cómo sigue la cámara al compañero en el modo espectador (espera antes de empezar, distancia atrás, altura, suavizado) está en `COMBAT_FEEL.spectator` de `client/render/style.ts`.

## Rey de la Colina
| Constante | Valor |
|---|---|
| `KOTH_RESPAWN_S` (reaparición) | 5 s |
| `HILL_POINTS_PER_S` (puntos por segundo dentro de la zona sin enemigos) | 1 |
| `HILL_ROTATE_S` (la zona se mueve a la siguiente) | 60 s |
| `HILL_WARNING_S` (aviso y siguiente zona a la vista antes de moverse) | 10 s |
| `HILL_SPAWN_CLEAR_M` (nadie reaparece más cerca de la zona activa, ni de la siguiente durante el aviso) | 10 m |

Cómo se ve la zona (colores, grilla, borde, columna de luz, parpadeo de disputada, la siguiente tenue) está en `HILL_STYLE` de `client/render/style.ts`.

## Bots de prueba (`?bots=N`)
| Constante | Valor |
|---|---|
| `BOTS_MAX` (bots por sala; nunca más que los cupos del modo − 1) | 23 |
| `BOT_SIGHT_M` / `BOT_FOV_DEG` (hasta dónde y en qué cono ven) | 60 m / 150° |
| `BOT_PERCEPTION_S` (cada cuánto miran a su alrededor) | 0.1 s |
| `BOT_REACTION_MIN_S` / `BOT_REACTION_MAX_S` (tiempo hasta empezar a disparar a alguien nuevo) | 0.3 / 0.6 s |
| `BOT_AIM_ERROR_DEG` / `BOT_AIM_SETTLE_S` (error de puntería al ver a alguien, hasta / tiempo característico en que se corrige) | 6° / 0.35 s |
| `BOT_AIM_JITTER_DEG` (temblor de la mira) | 0.8° |
| `BOT_TURN_RATE_DEG_S` (giro máximo) | 320°/s |
| `BOT_FIRE_CONE_DEG` (disparan solo con la mira así de cerca del blanco) | 4° |
| `BOT_SEMI_AUTO_PAUSE_MIN_S` / `BOT_SEMI_AUTO_PAUSE_MAX_S` (entre clics con armas semiautomáticas) | 0.12 / 0.35 s |
| `BOT_ENGAGE_MIN_M` / `BOT_ENGAGE_MAX_M` (peleando: se alejan si están más cerca, se acercan si están más lejos) | 6 / 22 m |
| `BOT_COMBAT_MOVE` (velocidad mientras pelean, fracción de la normal) | 0.5 |
| `BOT_STRAFE_MIN_S` / `BOT_STRAFE_MAX_S` (cada cuánto cambian de lado) | 0.5 / 1.4 s |
| `BOT_WAYPOINT_REACH_M` (llegaron a un punto del grafo) | 0.7 m |
| `BOT_STUCK_S` / `BOT_STUCK_M` (trabados: avanzaron menos que esto en ese tiempo → saltan; al doble, otro camino) | 0.8 s / 0.5 m |
| `BOT_MEMORY_S` (recuerdan dónde vieron a alguien) | 5 s |
| `BOT_HUNT_CHANCE` (sin nadie a la vista: van por el enemigo más cercano en vez de pasear) | 0.7 |
| `BOT_LOOT_RADIUS_M` (buscan un arma así de cerca si solo tienen la pistola) | 30 m |
| `BOT_HILL_CHANCE` (Rey de la Colina: cada vez que eligen adónde ir, van a la zona) | 0.8 |
| `BOT_ROYALE_LOOT_RADIUS_M` (Último en pie: buscan un arma así de cerca, si está dentro de la zona) | 90 m |
| `BOT_ZONE_DEPTH` (Último en pie: fuera del próximo círculo van a un punto al azar hasta esta fracción de su radio) | 0.6 |
| `BOT_REPLAN_SPREAD_S` (al cambiar la zona, cada bot rehace su camino en un momento al azar de este lapso) | 1.5 s |

## Zona de Último en pie
| Constante | Valor |
|---|---|
| `ZONE_START_RADIUS_M` | 500 |
| `ZONE_INITIAL_WAIT_S` | 180 |
| `ZONE_PHASE_INTERVAL_S` | 120 |
| `ZONE_SHRINK_STEP_M` | 100 |
| `ZONE_SHRINK_DURATION_S` | 30 |
| `ZONE_MIN_AREA_M2` | 100 (radio ≈ 5.6 m) |
| `ZONE_DPS_BY_PHASE` (daño por segundo afuera, por etapa) | 1, 2, 4, 8, 15, 25 (en el mínimo) |
| `ZONE_FINAL_DPS_PER_S` (en el mínimo, el daño sube esto por cada segundo) | 1 |
| `ZONE_DAMAGE_INTERVAL_S` (el servidor cobra el daño de afuera de a golpes, cada) | 1 s |

Etapas: 500 → 400 → 300 → 200 → 100 m → mínimo (≈ 5.6 m); cada cierre empieza a los 180 + 120·(k−1) s. Cómo se ve (pared de escaneo, wireframe de afuera, franja del borde, tinte rojo) está en `ZONE_STYLE` de `client/render/style.ts`.

## Interfaz móvil y ajustes
| Constante | Valor |
|---|---|
| `MOBILE_MAX_SHORT_SIDE_PX` (pantalla táctil con el lado corto hasta aquí = Móvil) | 1100 px |
| `TOUCH_OPACITY_REST` / `TOUCH_OPACITY_PRESSED` (ajustable `TOUCH_OPACITY_MIN`–`TOUCH_OPACITY_MAX`) | 50 % reposo / 70 % al tocar (20–80 %) |
| `TOUCH_FREE_CENTER` (zona central libre: círculo alrededor de la mira, fracción del alto) | 60 % |
| `TOUCH_FIRE_PX` / `TOUCH_BUTTON_PX` (botón de disparo / otros; tamaño ajustable ×1–1.5) | 80 px / mínimo 56 px |
| `TOUCH_ICON_PX` (iconos de los menús y del minimapa) | 44 px |
| `JOYSTICK_RADIUS_PX` / `JOYSTICK_DEADZONE` / `JOYSTICK_WALK_MAX` (recorrido; zona muerta; hasta dónde se camina en silencio) | 56 px / 15 % / 70 % |
| `TOUCH_GRENADE_HOLD_S` (dejar apretada la granada la prepara; un toque más corto cambia de tipo) | 0.2 s |
| `TOUCH_VIBRATE_MS` | 12 ms |
| `MOBILE_FEED_LINES` / `MOBILE_NOTICE_S` (líneas del kill feed; desvanecer kill feed y avisos) | 3 / 4 s |
| `AIM_ASSIST_CONE_DEG` / `AIM_ASSIST_SLOWDOWN` / `AIM_ASSIST_RANGE_M` (asistencia de puntería: ángulo desde el enemigo, giro que queda encima de él, alcance) | 4° / 50 % / 60 m |
| `FOV_DEFAULT_DEG` (rango `FOV_MIN_DEG`–`FOV_MAX_DEG`) | 75° (70–110°) |
| `FOV_REF_ASPECT` (en Móvil, más ancho que esto conserva lo que se ve a los lados) | 16:9 |
| `MINIMAP_RANGE_M` / `MINIMAP_RANGE_ROYALE_M` (del centro al borde) | 45 m / 140 m (Último en pie) |

Calidad de gráficos (`GRAPHICS_PRESETS` en `client/render/style.ts`; de fábrica, Baja en Móvil y Alta en PC). Los rangos y valores de fábrica de los demás ajustes están en `client/settings/settings.ts`.

| Preset | Distancia de visión | Resolución interna | Sombra de contacto y reflejos | Visión nocturna |
|---|---|---|---|---|
| Baja | 100 m | 75 % | no | solo el cambio de color |
| Media | 150 m | 90 % | sí | completa |
| Alta | 200 m | 100 % | sí | completa |

## Granadas
Cada tipo en `GRENADES` (`shared/weapons.ts`: mecha, radio, duración, daño, si se pega); el resto en `shared/constants.ts`.

| Granada | Mecha | Radio | Duración | Efecto |
|---|---|---|---|---|
| Fragmentación | 3 s | 6 m | — | daño 100 → 0 en el radio (`FRAG_WATER_MULT` 0.5 bajo el agua) + Aturdido |
| Cegadora | 1.5 s | 6 m (ceguera plena hasta `FLASH_FULL_M` 6 m, nada desde `FLASH_RANGE_M` 25 m) | — | Cegado hasta `FLASH_BLIND_MAX_S` 3 s (× `FLASH_NV_MULT` 2 con visión nocturna); menos de `FLASH_MIN_BLIND_S` 0.25 s no se aplica |
| Humo | 1 s | 5 m | 12 s | tapa la vista |
| Venenosa (molotov) | al impactar | 4 m (charco) | 8 s | Envenenado |
| Incendiaria | 2 s | 4 m | 5 s (fuego del piso) | Quemado |
| Pulso EMP | 2 s | 7 m | — | Interferencia |
| Sensor | 1 s después de pegarse | 10 m (atraviesa paredes) | `SENSOR_PULSES` 3 pulsos cada `SENSOR_PULSE_INTERVAL_S` 1 s | Revelado |
| Criogénica | 2 s | 5 m | — | Ralentizado: velocidad `CRYO_SLOW_NEAR` 40 % en el centro → `CRYO_SLOW_FAR` 60 % en el borde |

| Constante | Valor |
|---|---|
| `GRENADE_MAX_CARRY` | 3 en total, de cualquier tipo |
| `GRENADE_DROPS_ACTIVE` | 5 (Último en pie: `ROYALE_GRENADE_DROPS_ACTIVE` = 10, sin reaparición) |
| `GRENADE_THROW_SPEED` / `GRENADE_SOFT_THROW_SPEED` (normal / corto con clic derecho) | 16 / 6.5 m/s |
| `GRENADE_THROW_LIFT_DEG` (sale un poco más arriba que la mira) | 7° |
| `GRENADE_THROW_COOLDOWN_S` (entre dos lanzamientos) | 0.8 |
| `GRENADE_GRAVITY` | 20 m/s² |
| `GRENADE_BOUNCE` / `GRENADE_FRICTION` (velocidad que conserva al chocar / de lado) | 0.4 / 0.7 |
| `GRENADE_ROLL_DRAG` / `GRENADE_REST_SPEED` (freno rodando / se queda quieta) | 2.5 /s / 0.35 m/s |
| `GRENADE_WATER_DRAG` / `GRENADE_SINK_SPEED` | 5 /s / 1 m/s |
| `GRENADE_MAX_LIFE_S` (se borra si nunca explota) | 12 |
| `STUN_NEAR_M` / `STUN_FAR_M` / `STUN_MAX_S` / `STUN_MIN_S` (aturdido por fragmentación) | 2 m / 8 m / 4 s / 2 s (4 s hasta 2 m, baja a 2 s en 8 m; más lejos, nada) |
| `PUDDLE_SPREAD_S` / `PUDDLE_MAX_DROP_M` (charco y fuego: lo que tarda en extenderse / escalón más alto por el que baja) | 1 s / 1 m |
| Suicidio con granada propia | −1 baja (`SUICIDE_PENALTY`; no resta en práctica libre, Rey de la Colina, por rondas ni Último en pie) |
| Rareza de granadas en drops (`GRENADE_LOOT_TABLE`) | fragmentación 22 %, humo 13 %, cegadora 13 %, venenosa 13 %, incendiaria 12 %, criogénica 9 %, pulso 9 %, sensor 9 % |

Colores, tamaños y efectos de cada granada: `GRENADE_STYLE` en `client/render/style.ts`.

## Estados alterados y botiquines
| Constante | Valor |
|---|---|
| `POISON_DPS_IN_CLOUD` / `POISON_DPS_AFTER` | 5 / 3 de daño por segundo |
| `POISON_LINGER_S` | 5 (después de salir del charco) |
| `BURN_DPS` / `BURN_S` | 4 de daño por segundo / 4 s (se renueva en el fuego; el agua lo apaga) |
| `INTERFERENCE_S` | 5 |
| `REVEALED_S` | 5 |
| `SLOWED_S` | 4 |
| `STUN_SPREAD_DEG` (dispersión extra del arma aturdido) | 2.5° |
| `MEDKIT_HEAL` | +50 (máx. 100) |
| `MEDKIT_USE_S` | 2 (un golpe lo interrumpe y no se gasta; el daño de veneno o fuego no) |
| `MEDKIT_MAX_CARRY` | 2 |
| `MEDKITS_ACTIVE` | 8 (Último en pie: `ROYALE_MEDKITS_ACTIVE` = 15, sin reaparición) |
| `MEDKIT_RESPAWN_S` | 45 |
| `MEDKIT_MOVE_MULT` (velocidad mientras se usa) | 50 % |
| `DROP_SCATTER_M` (al morir, granadas y botiquines quedan en un círculo de este radio) | 0.8 |

Cómo se ven los estados en pantalla: `STATUS_STYLE` en `client/render/style.ts`.

## Estilo (cyberpunk)
| Constante | Valor |
|---|---|
| `ENV_EMISSIVE_MAX` (brillo máximo de neones del escenario) | 0.6 |
| `PLAYER_EMISSIVE` (neones de los jugadores) | 1.0 (siempre mayor que el escenario) |
| Bloom | Medio y Alto: sí · Bajo: no |
| Lluvia | PC: sí · Móvil: no (activable) |
| `AFK_SPECTATE_S` / `AFK_KICK_S` (salas públicas) | 60 / 120 |

Colores de los equipos (`TEAM_COLORS`: azul `#1F5CFF`, naranja `#FF5A1F`), del MVP y de las paredes de grid del área jugable (`PLAY_AREA_WALL_STYLE`) están en `client/render/style.ts`.

## Gestos
| Constante | Valor |
|---|---|
| Tecla de la rueda / favoritos | B (mantener) / 5–8 |
| Gestos en la rueda | 8 |
| `EMOTE_COOLDOWN_S` | 3 |
| `EMOTE_MAX_LOOP_S` (bailes) | 10 |
| `EMOTE_VISIBLE_DIST_M` | 60 |
| Transición de vuelta | 0.2 s |

## Personajes (Blender)
| Constante | Valor |
|---|---|
| Triángulos por personaje | 1500–3000 (maniquí procedural: ~940) |
| Huesos del maniquí procedural | 12 (mismos nombres que el esqueleto de Blender) |
| Nombre sobre la cabeza (`NAME_TAG_STYLE`) | hasta 45 m, 0.35 m sobre la cabeza |
| `player.glb` / `viewmodel.glb` / `weapons.glb` | < 400 / 150 / 150 KB |
| Colores en la paleta del jugador | 16 + personalizado |
| Colores de equipo | azul `#1F5CFF` / naranja `#FF5A1F` |
