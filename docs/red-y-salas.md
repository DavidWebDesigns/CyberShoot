# Red y salas

## Arquitectura de red

- **Servidor autoritativo** a **30 ticks/seg**. El servidor decide posiciones, daño, muertes, munición y recogida de armas.
- El cliente envía **inputs** (teclas + ángulo de cámara + número de secuencia), no posiciones.
- **Predicción del lado del cliente** para el propio jugador + **reconciliación** cuando llega el estado del servidor.
- **Interpolación** (~100 ms de retraso) para los demás jugadores.

### Cómo funciona el movimiento en red (fase 4)
- **Comandos:** el cliente arma un comando por paso de física (60 por segundo, `shared/playerCommand.ts`): `{seq, forward, strafe, yaw, pitch, buttons (saltar/agacharse/caminar), speedMult}`. Los manda juntos una vez por cuadro. Antes de usarlo lo **cuantiza** igual que el mensaje que viaja, así cliente y servidor simulan exactamente lo mismo con `applyCommand` (física compartida).
- **Cola del servidor:** cada jugador tiene una cola; en cada tick el servidor aplica **2 comandos** (60 Hz ÷ 30 ticks), siempre parejo, aunque los mensajes lleguen a tirones. Lo que sobra queda de colchón para el próximo mensaje atrasado. Solo si la cola sigue con más de `INPUT_JITTER_STEPS` durante `INPUT_DRAIN_TICKS` ticks seguidos aplica uno extra (de a uno, sin acelerar de golpe). La cola guarda como mucho `INPUT_QUEUE_MAX_STEPS` (los más viejos se descartan). Comandos repetidos o viejos se ignoran.
- **Anti-trampa de velocidad:** un crédito de pasos crece al ritmo del reloj real (×`INPUT_RATE_TOLERANCE`) con tope `INPUT_BURST_STEPS`; sin crédito no se aplican comandos, así un cliente que manda de más no corre más rápido.
- **Snapshot por jugador:** cada tick el servidor manda a cada uno `you` (su propio cuerpo completo, con toda la precisión, para reconciliar), `ack` (el último comando aplicado), `me` (su vida, si está muerto, segundos para reaparecer y de protección que le quedan) y los demás jugadores **dentro de `INTEREST_RADIUS_M`** (posición redondeada al milímetro, yaw, pitch y estados como bits: agachado, en el suelo, nadando, escalera, visión nocturna, en el agua, muerto, protegido y caminando con Shift —sus pasos no suenan—).
- **Reconciliación:** al llegar un snapshot, el cliente parte del cuerpo del servidor y vuelve a aplicar los comandos que todavía no confirmó. Como la física es la misma, casi siempre llega al mismo lugar; si no, la diferencia se disimula en la cámara y se borra en ~0.2 s (`NET_SMOOTHING` en `client/render/style.ts`), salvo que sea de más de 2 m (salto directo).
- **Interpolación:** el cliente estima el reloj del servidor con las llegadas de los snapshots (las tempranas pesan más) y dibuja a los demás `INTERP_DELAY_MS` en el pasado, entre los dos snapshots que rodean ese momento. Más allá del último snapshot no adivina (se queda quieto); si alguien deja de llegar, se esconde.
- **Visión nocturna:** el cliente avisa con `nightVision {on}` y el estado viaja en los bits del snapshot (los demás ven el visor verde).
- **Disparos hitscan con compensación de lag:** el cliente envía "disparé" con dirección y el tick que veía; el servidor guarda `LAG_COMP_HISTORY_S` (1 s) de historial de posiciones y hace el raycast **contra donde estaban los jugadores en ese momento** (máximo `LAG_COMP_MAX_MS`, 200 ms, de retroceso). Sin esto, quien tiene más ping (celulares, jugadores lejos del servidor) tendría que adelantar los tiros y el juego se sentiría injusto. Detalle abajo.
- Validaciones anti-trampa básicas en servidor: cadencia de fuego, munición, recarga, cambio de arma, origen del disparo y velocidad máxima de movimiento.

### Cómo funciona el disparo en red (fase 5)
- **Eventos de armas:** junto con los comandos, el cliente manda lo que hizo con sus armas en ese cuadro, en orden: `pickup {id}` (fase 6), `switchWeapon {slot}`, un `fire` por disparo y `reload`. Cada uno lleva el `seq` del comando en que pasó, y nunca va adelante de sus comandos.
- **El servidor los aplica cuando aplica ese comando** (si llegan antes, esperan en una cola de hasta 64; si su comando ya se aplicó, van enseguida). Usa como reloj del jugador los **pasos de física que ya se le aplicaron** (su "tiempo de juego"): así la cadencia no depende de cómo llegan los mensajes por la red, y como los pasos están limitados por el anti-trampa de velocidad, un cliente no puede adelantar su reloj para disparar más rápido. Eventos más viejos que 1 s de comandos se descartan.
- **Arsenal** (`server/arsenal.ts`): el servidor lleva las armas de cada uno (la misma lógica que `shared/loadout.ts`). Rechaza el disparo si el arma no es la que tiene en la mano, si está cambiando de arma o recargando, si no hay balas, si la semilla no es mayor que la anterior, o si va más rápido que la cadencia (con un margen de `FIRE_TIMING_SLACK_S` para la variación de cuadros, sin que la cadencia sostenida pueda pasar la del arma). Un disparo rechazado no hace nada; el servidor lo anota en el log (el primero de cada tipo y luego 1 de cada 50).
- **Origen:** la bala sale de los ojos que dice el cliente si están a menos de `FIRE_ORIGIN_TOLERANCE_M` de los del servidor en ese comando y no hay pared en medio; si no, de los del servidor.
- **Dispersión:** se usa la del cliente con la misma semilla (el mismo patrón que vio), pero nunca menor que la del arma apuntando, sin bloom, en el estado de movimiento que tenía el servidor en ese comando.
- **Compensación de lag:** el cliente manda el tick (con decimales) en que dibujaba a los demás; el servidor lo recorta a `LAG_COMP_MAX_MS` atrás como mucho, rearma las hitboxes de cada jugador en ese momento (interpoladas igual que en el cliente) y tira las balas con `shared/hitscan.ts`. En la práctica: interpolación (100 ms) + medio ping + la cola deben caber en 200 ms; con más ping hay que adelantar un poco los tiros.
- **Daño:** los perdigones que pegan en el mismo jugador se suman en un solo golpe; es headshot si alguno fue a la cabeza. Al tirador le llega `hit` (hitmarker y número de daño), a la víctima `hurt` (indicador de dirección y borde rojo) y a los cercanos `shot` (trazadoras e impactos de los demás).
- **Muerte y reaparición:** al llegar a 0 de vida el jugador muere: `kill` a toda la sala (kill feed), sus comandos se confirman pero no se aplican y a los `RESPAWN_S` (3 s) reaparece con 100 de vida y la pistola en el punto de aparición más lejos de los vivos, con `respawn {yaw}` y luego el cuerpo nuevo en el snapshot. Tiene `SPAWN_PROTECTION_S` (2 s) de protección (no recibe daño; también al entrar a la sala) que se corta si dispara. Los demás lo ven caer cuando la baja llega a lo que dibujan (100 ms después).
- **Drops (fase 6, `server/loot.ts`):** el servidor decide qué hay en el piso y lo manda entero en `drops` cada vez que cambia (y al entrar). Recoger se predice: el cliente, después de mover al jugador en el cuadro, se fija si hay algo al alcance (solo, o con E para cambiar el arma), lo pasa a la mano y manda `pickup {id}` con el `seq` del último comando del cuadro, antes que los demás eventos. El servidor lo aplica en esa posición: si el drop sigue ahí, está al alcance (`PICKUP_RADIUS_M` + `PICKUP_SLACK_M`) y se puede recoger, el arma pasa a la mano (con su tiempo de cambio; la que tenía queda en ese lugar) o la caja suma munición, y manda la lista nueva a todos. Si no (otro llegó antes), le manda `loadout {primary, active}` con sus armas como el servidor las tiene, el cliente las corrige y el drop vuelve a verse. Al morir, al salir de la sala o al cortarse la conexión, el servidor suelta la principal a los pies del jugador. Detalle de las reglas en docs/jugador-y-armas.md → Drops aleatorios.
- **Granadas (fase 7, `server/grenades.ts`):** al soltar Q el cliente dibuja su granada enseguida (con la misma física de `shared/grenades.ts`) y manda `throw {seq, kind, origin, yaw, pitch, soft}` con los eventos de armas. El servidor la aplica en ese comando: revisa que tenga ese tipo y que hayan pasado `GRENADE_THROW_COOLDOWN_S` en el reloj del jugador, la saca desde los ojos (con la misma tolerancia que los disparos), le quita la protección de aparición y avisa a todos con `grenade {id, kind, thrower, ageS, armedS, body}`. Desde ahí la simula a paso fijo y cada cliente también: el que la lanzó junta la suya con la del servidor (y la adelanta hasta donde iba), los demás la simulan desde el aviso. Al explotar (o al activarse el humo, el charco, el fuego o cada pulso del sensor) manda `blast {id, kind, thrower, x, y, z, pulse, ageS, water}` y aplica daño y estados con las paredes de por medio (ver docs/jugador-y-armas.md). Quien entra a la sala recibe las granadas en vuelo y el humo, charcos y fuego que siguen activos (`ageS` > 0, sin explosión ni sonido).
- **Estados (fase 7, `shared/status.ts`):** los aplica y descuenta el servidor cada tick; el daño de veneno y fuego es de quien lanzó la granada (la baja también). Cada jugador recibe los suyos en el snapshot (`me.status`), y de los demás, marcas en `flags`: quemado, ralentizado, curándose y revelado. El revelado solo se marca para quien tiene derecho a verlo, y a ese jugador se le manda aunque esté fuera del radio de interés. El ralentizado y el botiquín ponen un tope a la velocidad que manda el cliente (`speedMult`), que el cliente ya aplica en su predicción.
- **Botiquines (fase 7):** con H el cliente manda `medkit {seq}`; el servidor empieza a curar en ese comando si tiene uno y le sirve, y termina a los `MEDKIT_USE_S` de su reloj (+50 de vida y sin estados). Un golpe directo, disparar o lanzar lo cancela sin gastarlo. El inventario (`me.grenades`, `me.medkits`, `me.healingS`) viaja en el snapshot; el cliente predice lanzar, recoger y empezar a curar, y vuelve a lo del servidor cuando este ya procesó lo predicho.
- **Drops de granadas y botiquines:** son drops como los de la fase 6, con dos sorteos más: granadas (`GRENADE_LOOT_TABLE`, en los mismos puntos que las armas) y botiquines (en `medkitPoints`). Las granadas se recogen al pasar (si llevas menos de 3), los botiquines con E (si llevas menos de 2). Al morir, al salir o al cortarse la conexión se sueltan alrededor del jugador.
- **Caídas:** el daño por caída lo calcula el servidor con el mismo aterrizaje de la física compartida (ver docs/jugador-y-armas.md). Morir por caída cuenta como muerte, sin asesino.
- **Estadísticas** (`server/stats.ts`): bajas, muertes, asistencias (40+ de daño a alguien que mató otro), daño hecho y headshots (bajas con disparo a la cabeza). Viajan en `score` cuando cambian, como mucho cada `SCORE_SEND_INTERVAL_S`.
- **Sonido de pasos:** cada cliente los genera con los snapshots de los demás (un paso cada 2 m por el piso, al aterrizar de una caída), en 3D, hasta `FOOTSTEP_HEAR_RADIUS_M`. Caminar con Shift, agacharse, nadar o trepar no hace ruido.
- **Seguridad básica:** nombres limitados a 16 caracteres y sin HTML (se muestran como texto, nunca como HTML), límite de mensajes por segundo por conexión, límite de salas creadas por IP por minuto, máximo de salas abiertas en el servidor.
- **Servidor:** desplegar en la región más cercana a los jugadores (para Colombia, US East / Virginia o Miami si el proveedor la tiene). Mostrar el ping en el marcador.
- **Hosting:** los planes gratuitos suelen apagar el servidor tras un rato sin visitas y tardan en despertar (la primera persona espera); para jugar con amigos sirve, pero para algo público conviene un plan pago básico que quede siempre encendido. Una sola sala con 24 jugadores es liviana; el límite real es la CPU de las salas de Último en pie.
- **Limitación conocida:** la oscuridad se dibuja en el cliente, así que un tramposo podría quitarla. Aceptable para el MVP.

## Mensajes mínimos (shared/protocol.ts)

**Ya existen (fase 4).** El servidor valida cada mensaje (`parseClientMessage`): recorta valores fuera de rango y descarta lo malformado.
- Cliente → servidor: `ping {t, rttMs}`, `createRoom {}`, `joinRoom {code, name, color, token}`, `leaveRoom`, `input {commands[]}`, `nightVision {on}`.
- Servidor → cliente: `pong {t}`, `roomCreated {code}`, `welcome {playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick}`, `lobby {hostId, players[] {id, name, color}}`, `snapshot {tick, ack, you, me, players[]}`, `error {code, message}` (`roomNotFound`, `roomFull`, `badName`, `badColor`, `tooManyRooms`, `rateLimited`, `notInRoom`).

**Fase 5 (combate):**
- Cliente → servidor: `fire {seq, tick, origin, yaw, pitch, weapon, spread, seed}`, `reload {seq}`, `switchWeapon {seq, slot}`.
- Servidor → cliente: `hit {target, damage, head, killed}` (al tirador), `hurt {attacker, x, z, damage, hp, cause}` (a la víctima; `attacker` 0 = caída), `kill {killer, victim, cause, headshot}` (a todos; `killer` 0 = nadie), `respawn {yaw}`, `shot {shooter, weapon, from, ends[]}` (a los cercanos, compacto: cada fin de bala con su punto y si pegó en el aire, un cuerpo o una pared y qué cara) y `score {players[] {id, kills, deaths, assists, damage, headshots, pingMs}}`.
- `createRoom` solo crea la sala; el cliente entra después con `joinRoom`, igual que quien llega por el link.

**Fase 6 (drops):**
- Cliente → servidor: `pickup {seq, id}` (va con los eventos de armas, en orden).
- Servidor → cliente: `drops {items[] {id, kind, x, y, z, mag, reserve, ttlS}}` (la lista entera, al entrar y cada vez que cambia; compacta: un arreglo por drop; `kind` es el arma o `ammo`, `ttlS` 0 = no desaparece) y `loadout {primary {weapon, mag, reserve} | null, active}` (solo a quien pidió una recogida que el servidor rechazó).

**Fase 7 (granadas, estados y botiquines):**
- Cliente → servidor: `throw {seq, kind, origin, yaw, pitch, soft}` y `medkit {seq}` (van con los eventos de armas, en orden), y `devGive {kind}` (herramienta de prueba: `cybershoot.give` en la consola; solo en salas con herramientas de práctica).
- Servidor → cliente: `grenade {id, kind, thrower, ageS, armedS, body}`, `blast {id, kind, thrower, x, y, z, pulse, ageS, water}`. El snapshot suma en `me` las granadas, los botiquines, `healingS` y `status[] {id, remainingS, strength}`, y en `flags` de cada jugador quemado, ralentizado, revelado y curándose. `kind` de `drops` puede ser una granada o `medkit`; la causa de `hurt` y `kill` puede ser una granada.

**Diseño completo (se suman en las fases siguientes):**
- Cliente → servidor: `createRoom {mode, options, public}`, `joinRoom {code, name, color, token}`, `quickPlay {mode}`, `ready`, `startMatch`, `chooseTeam`, `emote {id}`
- Servidor → cliente: `lobby {players[], mode, hostId}`, `snapshot {…, zone}`, `kill {killer, victim, cause (arma, granada, caída, zona), headshot}`, `matchEnd`
- El estado de las gafas (`nvOn`) viaja en el snapshot porque los demás deben ver el brillo verde del visor.

## Salas y cómo se entra a jugar (lo más sencillo posible)

Dos caminos desde el menú inicial, sin cuentas ni contraseñas: solo escribes un nombre y **eliges tu color** (se guardan en el navegador para la próxima vez).

### A) Crear partida privada (jugar con amigos)
> **Hoy (fase 5):** "Crear partida" crea una sala de **práctica libre** en el mapa 1 (sin modo ni fin de partida, pero con daño entre jugadores, muertes, reaparición, kill feed y marcador, armas y munición en el piso (fase 6) y la herramienta de prueba de ir de un lugar a otro con P); el modo se elige desde la fase 8. La lista de jugadores de la sala está en la tarjeta del HUD (Esc para soltar el mouse), con link, "Copiar link", "Compartir" y "Salir al menú".

1. Botón **"Crear partida"** → eliges modo (y opciones como zona activada sí/no).
2. El servidor crea la sala con un **código corto de 6 caracteres** fácil de dictar (sin letras confusas como O/0 o I/1), por ejemplo `K7XQ2M`.
3. El juego muestra el **link** `https://tujuego.com/#K7XQ2M` con botón **"Copiar link"** (y botón "Compartir" nativo en navegadores que lo soporten).
4. El amigo abre el link → si no tiene nombre guardado se le pide nombre y color (con el código ya puesto) → **entra directo a la sala**. Nada más.
5. También existe un campo **"Unirse con código"** en el menú para quien prefiera escribirlo.
- Quien crea la sala es el **anfitrión**: puede cambiar el modo entre partidas e iniciar la partida. Si se va, el anfitrión pasa al siguiente jugador.
- Sala de espera simple: lista de jugadores, equipo de cada uno, botón "Listo" y botón "Iniciar" para el anfitrión. En modos con reaparición (Deathmatch, Rey de la Colina) también se puede entrar a mitad de partida.
- Si la sala está llena o ya no existe, mensaje claro y botón para volver al menú.

### B) Jugar rápido (con desconocidos)
1. Botón **"Jugar"** → eliges modo o "Cualquiera".
2. El servidor te mete en la **sala pública** de ese modo que tenga cupo; si no hay, crea una nueva.
3. Las salas públicas arrancan solas cuando hay un mínimo de jugadores (2 en Deathmatch, 2 en 1v1, 4 en el resto) y **se rellenan con bots** si faltan jugadores tras 30 s (usa el sistema de bots de prueba). En el MVP los bots se mueven, disparan y recogen armas y botiquines, pero no lanzan granadas.

### Técnico
- **Jugadores inactivos:** en salas públicas, quien no se mueve ni dispara durante 60 s pasa a espectador y a los 120 s sale de la sala (no aplica en salas privadas ni en la sala de espera).
- `server/rooms.ts`: registro de salas en memoria (`Map<code, Room>`) con un solo programador que corre los ticks de todas (`ROOM_SCHEDULER_MS`); `server/room.ts`: una sala (jugadores, cola de comandos, ticks, snapshots). Más adelante cada sala suma su modo y su visibilidad (`private | public`).
- El mapa de colisión de cada mapa se genera una vez y lo comparten todas las salas (`server/maps.ts`).
- La sala se borra `ROOM_EMPTY_TTL_S` (2 min) después de quedar vacía. Caben `ROOM_MAX_PLAYERS` (24).
- El cliente lee el código del `#hash` de la URL al cargar (`#K7XQ2M` o `#/k7xq2m`) y cuando cambia. Al entrar a una sala, la URL queda con su `#código`.
- **Nombre y color** se guardan en `localStorage` (los comparten las pestañas). El **token** de reconexión se guarda en `sessionStorage`, uno por pestaña: dos pestañas del mismo navegador son dos jugadores distintos (así se prueba el multijugador), y una pestaña que se recarga vuelve a su jugador.
- **Reconexión:** si se corta la conexión, el jugador queda en la sala `RECONNECT_WINDOW_S` (60 s), invisible para los demás; al volver con su token recupera su lugar, su vida y sus estadísticas, pero vuelve con la pistola (las armas empiezan de nuevo, como la numeración de sus disparos, porque pudo haber recargado la página). Si el token es de un jugador que sigue conectado (otra pestaña con el token copiado), entra como jugador nuevo. "Salir al menú" sale de la sala y borra el token.
- **Aparición:** cada mapa trae sus puntos de aparición (`spawns`); se elige el más lejos de los demás jugadores.
- **Colores:** el servidor lleva la luminosidad del color al rango [`PLAYER_COLOR_MIN_LIGHTNESS`, `PLAYER_COLOR_MAX_LIGHTNESS`] y, si es casi igual al de otro jugador de la sala (distancia < `PLAYER_COLOR_MIN_DISTANCE`), gira el tono de a `PLAYER_COLOR_HUE_STEP_DEG` hasta separarlo y avisa (`colorAdjusted`).
- **Límites del servidor** (`server/config.ts`, no son de gameplay): `MAX_ROOMS` 500 salas abiertas, `ROOMS_PER_IP_PER_MINUTE` 10, `MESSAGES_PER_SECOND` 120 por conexión (ráfaga de `MESSAGE_BURST` 240) y mensajes de 16 KB como máximo. Detrás de un proxy (Render, Railway, Fly.io) se define `TRUST_PROXY=1` para tomar la IP de `X-Forwarded-For`.
- **Ping:** el cliente manda `ping` cada 2 s y muestra el resultado; en el siguiente `ping` le cuenta al servidor el último que midió (`rttMs`), que es el que sale en el marcador. Si se corta, reintenta conectar cada 2 s y vuelve a entrar a la sala con su token.
