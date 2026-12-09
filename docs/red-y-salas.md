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
- **Snapshot por jugador:** cada tick el servidor manda a cada uno `you` (su propio cuerpo completo, con toda la precisión, para reconciliar), `ack` (el último comando aplicado) y los demás jugadores **dentro de `INTEREST_RADIUS_M`** (posición redondeada al milímetro, yaw, pitch y estados como bits: agachado, en el suelo, nadando, escalera, visión nocturna, en el agua).
- **Reconciliación:** al llegar un snapshot, el cliente parte del cuerpo del servidor y vuelve a aplicar los comandos que todavía no confirmó. Como la física es la misma, casi siempre llega al mismo lugar; si no, la diferencia se disimula en la cámara y se borra en ~0.2 s (`NET_SMOOTHING` en `client/render/style.ts`), salvo que sea de más de 2 m (salto directo).
- **Interpolación:** el cliente estima el reloj del servidor con las llegadas de los snapshots (las tempranas pesan más) y dibuja a los demás `INTERP_DELAY_MS` en el pasado, entre los dos snapshots que rodean ese momento. Más allá del último snapshot no adivina (se queda quieto); si alguien deja de llegar, se esconde.
- **Visión nocturna:** el cliente avisa con `nightVision {on}` y el estado viaja en los bits del snapshot (los demás ven el visor verde).
- **Disparos hitscan con compensación de lag básica:** el cliente envía "disparé" con dirección y el tick que veía; el servidor guarda ~1 s de historial de posiciones y hace el raycast **contra donde estaban los jugadores en ese momento** (máximo 200 ms de retroceso). Sin esto, quien tiene más ping (celulares, jugadores lejos del servidor) tendría que adelantar los tiros y el juego se sentiría injusto.
- Validaciones anti-trampa básicas en servidor: cadencia de fuego, munición, velocidad máxima de movimiento.
- **Seguridad básica:** nombres limitados a 16 caracteres y sin HTML (se muestran como texto, nunca como HTML), límite de mensajes por segundo por conexión, límite de salas creadas por IP por minuto, máximo de salas abiertas en el servidor.
- **Servidor:** desplegar en la región más cercana a los jugadores (para Colombia, US East / Virginia o Miami si el proveedor la tiene). Mostrar el ping en el marcador.
- **Hosting:** los planes gratuitos suelen apagar el servidor tras un rato sin visitas y tardan en despertar (la primera persona espera); para jugar con amigos sirve, pero para algo público conviene un plan pago básico que quede siempre encendido. Una sola sala con 24 jugadores es liviana; el límite real es la CPU de las salas de Último en pie.
- **Limitación conocida:** la oscuridad se dibuja en el cliente, así que un tramposo podría quitarla. Aceptable para el MVP.

## Mensajes mínimos (shared/protocol.ts)

**Ya existen (fase 4).** El servidor valida cada mensaje (`parseClientMessage`): recorta valores fuera de rango y descarta lo malformado.
- Cliente → servidor: `ping {t}`, `createRoom {}`, `joinRoom {code, name, color, token}`, `leaveRoom`, `input {commands[]}`, `nightVision {on}`.
- Servidor → cliente: `pong {t}`, `roomCreated {code}`, `welcome {playerId, roomCode, mapId, token, name, color, colorAdjusted, resumed, yaw, tick}`, `lobby {hostId, players[] {id, name, color}}`, `snapshot {tick, ack, you, players[]}`, `error {code, message}` (`roomNotFound`, `roomFull`, `badName`, `badColor`, `tooManyRooms`, `rateLimited`, `notInRoom`).
- `createRoom` solo crea la sala; el cliente entra después con `joinRoom`, igual que quien llega por el link.

**Diseño completo (se suman en las fases siguientes):**
- Cliente → servidor: `createRoom {mode, options, public}`, `joinRoom {code, name, color, token}`, `quickPlay {mode}`, `ready`, `startMatch`, `chooseTeam`, `input {seq, keys, yaw, pitch}`, `fire {seq, tick, dir}`, `reload`, `switchWeapon`, `pickup`, `nightVision {on}`, `emote {id}`, `throwGrenade {type, seq, tick, dir, power}`, `useMedkit`
- Servidor → cliente: `welcome {playerId, mapId, roomCode, token}`, `lobby {players[], mode, hostId}`, `snapshot {tick, players[] (incluye nvOn, buceando, vivo), drops[] (armas, granadas y botiquines), grenades[], clouds[] (humo), puddles[] (charcos venenosos), players[].status[], zone}`, `hit`, `kill {killer, victim, cause (arma, granada, estado, caída, zona), headshot}`, `respawn`, `score`, `matchEnd`, `error {code, message}`
- El estado de las gafas (`nvOn`) viaja en el snapshot porque los demás deben ver el brillo verde del visor.

## Salas y cómo se entra a jugar (lo más sencillo posible)

Dos caminos desde el menú inicial, sin cuentas ni contraseñas: solo escribes un nombre y **eliges tu color** (se guardan en el navegador para la próxima vez).

### A) Crear partida privada (jugar con amigos)
> **Hoy (fase 4):** "Crear partida" crea una sala de **práctica libre** en el mapa 1 (sin modo, sin daño entre jugadores y con las herramientas de prueba, como el teletransporte de lugares); el modo se elige desde la fase 8. La lista de jugadores de la sala está en la tarjeta del HUD (Esc para soltar el mouse), con link, "Copiar link", "Compartir" y "Salir al menú".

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
- **Reconexión:** si se corta la conexión, el jugador queda en la sala `RECONNECT_WINDOW_S` (60 s), invisible para los demás; al volver con su token recupera su lugar. Si el token es de un jugador que sigue conectado (otra pestaña con el token copiado), entra como jugador nuevo. "Salir al menú" sale de la sala y borra el token.
- **Aparición:** cada mapa trae sus puntos de aparición (`spawns`); se elige el más lejos de los demás jugadores.
- **Colores:** el servidor lleva la luminosidad del color al rango [`PLAYER_COLOR_MIN_LIGHTNESS`, `PLAYER_COLOR_MAX_LIGHTNESS`] y, si es casi igual al de otro jugador de la sala (distancia < `PLAYER_COLOR_MIN_DISTANCE`), gira el tono de a `PLAYER_COLOR_HUE_STEP_DEG` hasta separarlo y avisa (`colorAdjusted`).
- **Límites del servidor** (`server/config.ts`, no son de gameplay): `MAX_ROOMS` 500 salas abiertas, `ROOMS_PER_IP_PER_MINUTE` 10, `MESSAGES_PER_SECOND` 120 por conexión (ráfaga de `MESSAGE_BURST` 240) y mensajes de 16 KB como máximo. Detrás de un proxy (Render, Railway, Fly.io) se define `TRUST_PROXY=1` para tomar la IP de `X-Forwarded-For`.
- **Ping:** el cliente manda `ping` cada 2 s y muestra el resultado; si se corta, reintenta conectar cada 2 s y vuelve a entrar a la sala con su token.
