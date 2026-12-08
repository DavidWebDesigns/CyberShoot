# Constantes del juego (fuente única de números)

Todos estos valores viven en `shared/constants.ts` (y las armas en `shared/weapons.ts`). Si un número cambia, se cambia **aquí y en ese archivo**, nunca dentro de la lógica. Los demás documentos explican el porqué; esta tabla manda en los números.

## Red y salas
| Constante | Valor |
|---|---|
| `TICK_RATE` | 30 por segundo |
| `INTERP_DELAY_MS` | 100 |
| `LAG_COMP_MAX_MS` / historial guardado | 200 ms / 1 s |
| `INTEREST_RADIUS_M` (jugadores que se envían a cada cliente) | 250 |
| `ROOM_CODE_LENGTH` | 6 (sin O/0, I/1) |
| `ROOM_EMPTY_TTL_S` | 120 |
| `RECONNECT_WINDOW_S` | 60 |
| `QUICKPLAY_BOT_FILL_S` | 30 |
| `QUICKPLAY_MIN_PLAYERS` | 2 (Deathmatch, 1v1) / 4 (resto) |
| `NAME_MAX_LENGTH` | 16 |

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
| `SPEED_RUN` / `SPEED_WALK` / `SPEED_CROUCH` | 5 / 2.5 / 2 m/s |
| Penalización con francotirador | −10 % |
| `GROUND_ACCEL` / `AIR_ACCEL` | 50 / 12 m/s² |
| `GRAVITY` / `MAX_FALL_SPEED` | 20 m/s² / 40 m/s |
| `JUMP_HEIGHT_M` | 1.15 (sube a cajas de 1 m) |
| `STEP_HEIGHT_M` (escalón automático) | 0.5 (1 voxel) |
| `PHYSICS_HZ` (paso fijo de la física, cliente y servidor) | 60 |
| `WATER_SPEED_FACTOR` | 0.5 |
| `WATER_SWIM_DEPTH_M` (desde aquí se nada) | 1.0 |
| `WATER_FLOAT_DEPTH_M` (superficie sobre los pies al flotar) | 1.3 |
| `SWIM_RISE_SPEED` / `SWIM_DIVE_SPEED` | 2 / 1.5 m/s |
| `WATER_DRAG` | 6 /s |
| `WATER_EXIT_STEP_M` (orilla a la que se trepa desde el agua) | 1.5 |
| `LADDER_CLIMB_SPEED` (escaleras de mano) | 3 m/s |
| `FALL_DAMAGE_MIN_M` / `FALL_DEATH_M` | 4 / 12 |
| `RESPAWN_S` | 3 (Rey de la Colina: 5) |
| `SPAWN_PROTECTION_S` | 2 |
| Armas que se cargan | 2 (pistola + 1 principal) |

## Visión nocturna
| Constante | Valor |
|---|---|
| Tecla | V |
| `NV_BATTERY_S` | 20 (se recarga sola apagada) |
| `NV_TOGGLE_S` | 0.4 |
| `NV_GLARE_S` | 0.5–1 |

## Armas y drops
| Arma | Daño | Disparos/s | Cargador | Recarga | Rareza en drops |
|---|---|---|---|---|---|
| Pistola (inicial) | 25 | 4 | 12 | 1.5 s | — |
| SMG | 20 | 12 | 30 | 2.0 s | 35 % |
| Rifle | 30 | 9 | 30 | 2.5 s | 30 % |
| Escopeta | 8 × 10 | 1.2 | 6 | 3.0 s | 20 % |
| Francotirador | 90 | 0.8 | 5 | 3.5 s | 10 % |
| Caja de munición | — | — | — | — | 5 % |

| Constante | Valor |
|---|---|
| `HEADSHOT_MULT` | 2.5 |
| `DROPS_ACTIVE` | ~12 (Último en pie: ~20, sin reaparición) |
| `DROP_RESPAWN_S` | 20–40 aleatorio |
| `DROP_MIN_DIST_SPAWN_M` | 15 |
| `MAX_SNIPERS_ON_MAP` | 2 |
| `DROPPED_WEAPON_TTL_S` | 30 (también granadas y botiquines soltados) |
| Reserva al recoger un arma principal | 2 cargadores |
| Caja de munición | +2 cargadores |
| `ASSIST_MIN_DAMAGE` | 40 |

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
| Triángulos por personaje | 1500–3000 |
| `player.glb` / `viewmodel.glb` / `weapons.glb` | < 400 / 150 / 150 KB |
| Colores en la paleta del jugador | 16 + personalizado |
| Colores de equipo | azul `#1F5CFF` / naranja `#FF5A1F` |
