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
| `INTEREST_RADIUS_M` (jugadores que se envían a cada cliente) | 250 |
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

Límites del servidor (no son de gameplay; viven en `server/config.ts`): 500 salas abiertas, 10 salas creadas por IP por minuto, 120 mensajes por segundo por conexión (ráfaga de 240), mensajes de 16 KB como máximo.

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
| Suelo del mapa 1 (`groundLevel`) | y = 12 voxeles (6 m): el agua y el túnel quedan por debajo |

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
| `RESPAWN_S` | 3 (Rey de la Colina: 5) |
| `SPAWN_PROTECTION_S` (también al entrar a la sala; disparar la corta) | 2 |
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
| `DROPS_ACTIVE` (drops del mapa a la vez) | 12 (Último en pie: ~20, sin reaparición) |
| `DROP_RESPAWN_MIN_S` / `DROP_RESPAWN_MAX_S` (otro sorteo en otro punto tras recoger) | 20 / 40, al azar |
| `DROP_MIN_DIST_SPAWN_M` (puntos candidatos lejos de los spawns) | 15 |
| `DROP_MIN_DIST_PLAYER_M` (al reaparecer, lejos de todo jugador) | 15 |
| `DROP_SIGHT_HEIGHT_M` (altura sobre el piso que no debe ver ningún jugador al reaparecer) | 0.6 |
| `DROP_RETRY_S` (sin punto válido, vuelve a probar) | 2 |
| `MAX_SNIPERS_ON_MAP` (en el piso y en las manos) | 2 |
| `DROPPED_WEAPON_TTL_S` (lo soltado desaparece) | 30 (también granadas y botiquines soltados, fase 7) |
| `PICKUP_RADIUS_M` (alcance para recoger, en horizontal) | 1.5 |
| `PICKUP_SLACK_M` (margen del servidor al validar) | 0.5 |
| Reserva al recoger un arma principal nueva | 2 cargadores |
| `AMMO_BOX_MAGS` (caja de munición) | +2 cargadores del arma principal |

Cómo se ve lo que hay en el piso (base hexagonal, anillo, flotar, girar, parpadeo, distancia de dibujo) está en `DROP_STYLE` de `client/render/style.ts`.

## Modos
| Modo | Jugadores | Para ganar | Tiempo |
|---|---|---|---|
| Deathmatch | hasta 12 | 25 bajas | 10 min |
| Deathmatch por equipos | hasta 12 | 50 bajas del equipo | 10 min |
| Rey de la Colina | hasta 10 | 150 puntos (1/s en la zona) | 10 min; zona rota cada 60 s, aviso 10 s antes |
| Duelo 1v1 | 2 | 5 rondas | rondas de 90 s |
| Eliminación 5v5 | hasta 10 | 8 rondas (máx. 15) | rondas de 2 min, congelación 5 s |
| Último en pie | hasta 24 | último vivo | ~13 min |

## Zona de Último en pie
| Constante | Valor |
|---|---|
| `ZONE_START_RADIUS_M` | 500 |
| `ZONE_INITIAL_WAIT_S` | 180 |
| `ZONE_PHASE_INTERVAL_S` | 120 |
| `ZONE_SHRINK_STEP_M` | 100 |
| `ZONE_SHRINK_DURATION_S` | 30 |
| `ZONE_MIN_AREA_M2` | 100 (radio ≈ 5.6 m) |
| `ZONE_DPS_BY_PHASE` | 1, 2, 4, 8, 15, 25 (en el mínimo) |

## Interfaz móvil
| Constante | Valor |
|---|---|
| Opacidad de botones | 35 % reposo / 70 % al tocar (ajustable 20–80 %) |
| Zona central libre | 60 % de la pantalla |
| Botón de disparo / otros | ~80 px / mínimo 56 px |
| Desvanecer kill feed y avisos | 4 s |

## Granadas
| Constante | Valor |
|---|---|
| `GRENADE_MAX_CARRY` | 3 en total |
| `GRENADE_DROPS_ACTIVE` | ~5 (Último en pie: ~10) |
| Fragmentación: mecha / daño / radio | 3 s / 100 → 0 / 6 m |
| Cegadora: mecha / ceguera máx. | 1.5 s / 3 s (×2 con visión nocturna) |
| Humo: mecha / radio / duración | 1 s / 5 m / 12 s |
| Daño de fragmentación bajo el agua | 50 % |
| Venenosa (molotov): mecha / radio del charco / duración | al impactar / 4 m / 8 s |
| Pulso EMP: mecha / radio / Interferencia | 2 s / 7 m / 5 s |
| Sensor: activación / radio / pulsos / Revelado | 1 s / 10 m / 3 / 5 s |
| Criogénica: mecha / radio / Ralentizado | 2 s / 5 m / 4 s (velocidad 40–60 %) |
| Incendiaria: mecha / radio / fuego en el piso / Quemado | 2 s / 4 m / 5 s / 4 de daño por s durante 4 s |
| Suicidio con granada propia | −1 baja |
| Aturdido por fragmentación | entre 2 y 8 m de la explosión, 2–4 s |
| Rareza de granadas en drops | fragmentación 22 %, humo 13 %, cegadora 13 %, venenosa 13 %, incendiaria 12 %, criogénica 9 %, pulso 9 %, sensor 9 % |

## Estados alterados y botiquines
| Constante | Valor |
|---|---|
| `POISON_DPS_IN_CLOUD` / `POISON_DPS_AFTER` | 5 / 3 |
| `POISON_LINGER_S` | 5 |
| `MEDKIT_HEAL` | +50 (máx. 100) |
| `MEDKIT_USE_S` | 2 (se cancela con daño, no se gasta) |
| `MEDKIT_MAX_CARRY` | 2 |
| `MEDKITS_ACTIVE` | ~8 (Último en pie: ~15, sin reaparición) |
| `MEDKIT_RESPAWN_S` | 45 |
| Movimiento al usar botiquín | 50 % |

## Estilo (cyberpunk)
| Constante | Valor |
|---|---|
| `ENV_EMISSIVE_MAX` (brillo máximo de neones del escenario) | 0.6 |
| `PLAYER_EMISSIVE` (neones de los jugadores) | 1.0 (siempre mayor que el escenario) |
| Bloom | Medio y Alto: sí · Bajo: no |
| Lluvia | PC: sí · Móvil: no (activable) |
| `AFK_SPECTATE_S` / `AFK_KICK_S` (salas públicas) | 60 / 120 |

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
