# Red y salas

## Arquitectura de red

- **Servidor autoritativo** a **30 ticks/seg**. El servidor decide posiciones, daño, muertes, munición y recogida de armas.
- El cliente envía **inputs** (teclas + ángulo de cámara + número de secuencia), no posiciones.
- **Predicción del lado del cliente** para el propio jugador + **reconciliación** cuando llega el estado del servidor.
- **Interpolación** (~100 ms de retraso) para los demás jugadores.
- **Disparos hitscan con compensación de lag básica:** el cliente envía "disparé" con dirección y el tick que veía; el servidor guarda ~1 s de historial de posiciones y hace el raycast **contra donde estaban los jugadores en ese momento** (máximo 200 ms de retroceso). Sin esto, quien tiene más ping (celulares, jugadores lejos del servidor) tendría que adelantar los tiros y el juego se sentiría injusto.
- Validaciones anti-trampa básicas en servidor: cadencia de fuego, munición, velocidad máxima de movimiento.
- **Seguridad básica:** nombres limitados a 16 caracteres y sin HTML (se muestran como texto, nunca como HTML), límite de mensajes por segundo por conexión, límite de salas creadas por IP por minuto, máximo de salas abiertas en el servidor.
- **Servidor:** desplegar en la región más cercana a los jugadores (para Colombia, US East / Virginia o Miami si el proveedor la tiene). Mostrar el ping en el marcador.
- **Hosting:** los planes gratuitos suelen apagar el servidor tras un rato sin visitas y tardan en despertar (la primera persona espera); para jugar con amigos sirve, pero para algo público conviene un plan pago básico que quede siempre encendido. Una sola sala con 24 jugadores es liviana; el límite real es la CPU de las salas de Último en pie.
- **Limitación conocida:** la oscuridad se dibuja en el cliente, así que un tramposo podría quitarla. Aceptable para el MVP.

## Mensajes mínimos (shared/protocol.ts)
- Cliente → servidor: `createRoom {mode, options, public}`, `joinRoom {code, name, color, token}`, `quickPlay {mode}`, `ready`, `startMatch`, `chooseTeam`, `input {seq, keys, yaw, pitch}`, `fire {seq, tick, dir}`, `reload`, `switchWeapon`, `pickup`, `nightVision {on}`, `emote {id}`, `throwGrenade {type, seq, tick, dir, power}`, `useMedkit`
- Servidor → cliente: `welcome {playerId, mapId, roomCode, token}`, `lobby {players[], mode, hostId}`, `snapshot {tick, players[] (incluye nvOn, buceando, vivo), drops[] (armas, granadas y botiquines), grenades[], clouds[] (humo), puddles[] (charcos venenosos), players[].status[], zone}`, `hit`, `kill {killer, victim, cause (arma, granada, estado, caída, zona), headshot}`, `respawn`, `score`, `matchEnd`, `error {code, message}`
- El estado de las gafas (`nvOn`) viaja en el snapshot porque los demás deben ver el brillo verde del visor.

## Salas y cómo se entra a jugar (lo más sencillo posible)

Dos caminos desde el menú inicial, sin cuentas ni contraseñas: solo escribes un nombre y **eliges tu color** (se guardan en el navegador para la próxima vez).

### A) Crear partida privada (jugar con amigos)
1. Botón **"Crear partida"** → eliges modo (y opciones como zona activada sí/no).
2. El servidor crea la sala con un **código corto de 6 caracteres** fácil de dictar (sin letras confusas como O/0 o I/1), por ejemplo `K7XQ2M`.
3. El juego muestra el **link** `https://tujuego.com/#K7XQ2M` con botón **"Copiar link"** (y botón "Compartir" nativo en navegadores que lo soporten).
4. El amigo abre el link → si no tiene nombre guardado se le pide nombre y color → **entra directo a la sala**. Nada más.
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
- `server/rooms.ts`: registro de salas en memoria (`Map<code, Room>`), cada sala con su modo, jugadores, visibilidad (`private | public`) y su propio bucle de 30 ticks.
- La sala se borra 2 minutos después de quedar vacía.
- El cliente lee el código del `#hash` de la URL al cargar.
- Reconexión: si se cae la conexión, al recargar el link vuelves a la misma sala con el mismo nombre (token guardado en el navegador) durante 60 s.
