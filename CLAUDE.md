# CLAUDE.md — Cybershoot

**Cybershoot**: shooter en primera persona multijugador de navegador, estilo cyberpunk low poly, para PC y celular. Este archivo es el índice: reglas, estructura y fases. El detalle de cada tema está en `docs/`.

## Cómo trabajar en este proyecto (leer siempre)

1. **Una fase por sesión.** Mira la tabla de fases, toma la primera que no tenga ✅ y **lee solo los documentos de la columna "Leer"** antes de empezar.
2. Propón un plan corto, luego implementa.
3. Al terminar: `npm run typecheck`, `npm run test` y `npm run build` sin errores, y explica paso a paso cómo probarlo.
4. Cuando el usuario confirme que funciona: commit y marca la fase con ✅ en la tabla.
5. Si una decisión de diseño cambia, actualiza el documento de `docs/` correspondiente **y** `docs/constantes.md` en el mismo commit. Los documentos siempre deben describir el juego tal como es.

**Reglas de código**
- Todo número de gameplay va en `shared/constants.ts` o `shared/weapons.ts`, nunca dentro de la lógica. `docs/constantes.md` es la referencia.
- El servidor manda: posiciones, daño, muertes, munición, drops y zona se deciden en el servidor.
- Toda entrada del jugador pasa por `client/input/` (teclado+mouse y táctil). La lógica nunca lee el teclado directamente.
- Código y nombres en inglés; comentarios pueden ir en español.
- Sin dependencias pesadas sin justificar (nada de motores de física externos).
- Pruebas con Vitest para lo fácil de romper: física, daño, reglas de modos, zona, sorteo de drops con semilla.
- Rendimiento objetivo: 60 FPS en un portátil común y en un celular de gama media (preset Bajo).
- Probar multijugador con dos pestañas; con pocas personas, usar `?bots=N`. Probar móvil con la emulación de Chrome DevTools y luego en un celular real por la red local.

## Visión en 30 segundos

- **Todos empiezan con la misma pistola.** Las demás armas y las **granadas** (fragmentación, cegadora, humo, venenosa tipo molotov, incendiaria, pulso EMP, sensor y criogénica; todas te afectan también a ti si no las lanzas lejos) aparecen al azar por el mapa; hay **botiquines escondidos** que curan y quitan estados alterados (envenenado, quemado, cegado, aturdido, interferencia, revelado, ralentizado). Al morir sueltas lo que llevas.
- **Estética cyberpunk low poly**: complejo industrial de noche con neones, hologramas y lluvia; los neones de cada soldado cambian al color que elige el jugador; **zonas oscuras** donde se usa **visión nocturna** (tecla V, verde sobre negro).
- **Personajes iguales para todos** (soldado cyberpunk low poly con neones, hecho en Blender); cada jugador **elige el color de sus neones**. En modos por equipos, todos del color del equipo (azul / naranja).
- **Mapa 1: complejo industrial de 1 km²**: bodega en el centro, torre de agua, pozo con agua y túnel secreto, canal con puente. Los modos rápidos se juegan solo en la bodega.
- **6 modos**: Deathmatch, Deathmatch por equipos, Rey de la Colina, Duelo 1v1, Eliminación 5v5 y Último en pie (24 jugadores, zona que se cierra).
- **Entrar es inmediato**: nombre + color, crear sala y compartir link/código, o "Jugar rápido" con bots de relleno. Sin cuentas.
- **Gestos y bailes** (saludar, aplaudir, bailar, "error de sistema") desde una rueda de gestos.
- **PC y celular** juegan juntos; en celular, pantalla completa y controles táctiles translúcidos.

**MVP terminado =** alguien crea una partida, comparte el link, los demás entran desde PC o celular y juegan cualquiera de los 6 modos con marcador y pantalla final, en un link público.

## Documentos

| Documento | Qué contiene |
|---|---|
| `docs/constantes.md` | **Todos los números** del juego en tablas (la referencia única) |
| `docs/arte.md` | Estética cyberpunk low poly, paleta, visibilidad (UX), zonas oscuras y visión nocturna, efectos, estilo del HUD |
| `docs/personajes.md` | Elección de color, flujo de Blender, especificación del modelo, animaciones y exportación |
| `docs/red-y-salas.md` | Servidor autoritativo, predicción, compensación de lag, mensajes, seguridad, salas con link y Jugar rápido |
| `docs/mapa.md` | Formato de mapas (`MapDef`), el complejo industrial lugar por lugar, carga por chunks y render voxel |
| `docs/jugador-y-armas.md` | Movimiento, agua, caídas, sonido de pasos, armas, granadas, estados alterados, botiquines y sistema de drops aleatorios |
| `docs/modos.md` | Interfaz `GameMode`, los 6 modos, zona que se cierra y su animación, marcador y catálogo de modos futuros |
| `docs/hud-movil-ajustes.md` | HUD, minimapa, pausa, modo celular (pantalla completa, controles, distribución) y menú de ajustes |
| `docs/emotes.md` | Gestos y bailes: lista, rueda de gestos en PC y celular, reglas y red |

## Stack

TypeScript en todo · Cliente: Three.js + Vite · Servidor: Node.js + `ws` · Código compartido en `shared/` · Mensajes JSON (binario después si hace falta) · Deploy: la página en GitHub Pages (`.github/workflows/pages.yml`) y el servidor Node con el WebSocket en Render (`render.yaml`, región US East); el mismo servidor también puede servir la página solo (docs/red-y-salas.md → Publicar) · Modelos: Blender → `.glb`.

## Estructura del repositorio

```
/client          → Vite + Three.js (render, input, HUD, predicción)
  main.ts          → arranque del cliente
  /input           → capa de entrada común: keyboardMouse.ts, touch.ts (controles táctiles), touchLayout.ts (cuánto caben los botones), joystick.ts (joystick flotante), aimAssist.ts (asistencia de puntería y disparo automático), combinedInput.ts (junta las dos)
  /device          → PC o Móvil (device.ts), pantalla completa, bloqueo horizontal, campo de visión en pantallas anchas y aviso de iPhone (screen.ts)
  /settings        → Ajustes: valores guardados en el navegador (settings.ts), teclas (keys.ts) y la pantalla (settingsMenu.ts)
  /net             → conexión WebSocket (serverUrl.ts: a qué servidor conectarse), sesión de sala (session.ts), predicción e interpolación
  /menu            → menú: nombre, color, crear sala o unirse con código; pause.ts (pausa y sala creada)
  /camera          → cámara libre (solo en desarrollo, tecla F)
  /render          → style.ts, characters.ts, shaders, efectos, arma en primera persona (gunModels.ts, viewmodel.ts), lo del piso (dropModels.ts), granadas y botiquín (grenadeModels.ts), zona de la colina con su columna de luz (hillZone.ts), pared de escaneo de la zona que se cierra (zoneView.ts; lo de afuera en wireframe va en el shader del mundo, worldMaterial.ts), sombra bajo los personajes (contactShadow.ts)
  /loot            → lo que hay en el piso (floorDrops.ts): dibujarlo, elegir qué recoger y el aviso "E · CAMBIAR"
  /player          → jugador local, armas en la mano y gafas de visión nocturna
  /grenades        → granadas y botiquines propios (gear.ts) y granadas en pantalla: vuelo, arco con radio y efectos (grenadeView.ts)
  /players         → los demás jugadores: interpolados, sus hitboxes dibujadas, sus pasos y su muerte
  /audio           → sonido con Web Audio: pasos en 3D (footsteps.ts), hitmarker, daño recibido
  /hud             → HUD (mira, vida, munición, batería, daño recibido, muerte), killFeed.ts, scoreboard.ts (Tab), statusHud.ts (granadas, botiquín, estados alterados), matchHud.ts (reloj, puntos y rondas con los vivos de cada lado), roundHud.ts (rondas: cartel de congelación y fin de ronda, placa del espectador), hillHud.ts (Rey de la Colina: flecha a la zona y a la siguiente, quién suma, rotación), zoneHud.ts (Último en pie: vivos, cuenta de la zona, aviso y flecha fuera del borde), minimap.ts (minimapa), matchEnd.ts (fin de partida, MVP y el puesto en Último en pie)
  /world           → mundo voxel en chunks, zonas oscuras y paredes de grid del área jugable (playAreaWalls.ts)
  /training        → muñecos de prueba (solo para probar las armas)
  /styles          → CSS de los menús (menus.css) y de los controles táctiles (touch.css)
  /public          → manifest.json e iconos de la PWA
  /public/models   → player.glb, viewmodel.glb, weapons.glb (de Blender)
/server          → Node + ws (un solo puerto, 3000 o $PORT; WebSocket en /ws)
  app.ts           → servidor HTTP + WebSocket
  dev.ts           → `npm run dev`: Vite como middleware, con HMR en el mismo puerto
  main.ts          → `npm start`: sirve client/dist (producción)
  connection.ts    → una conexión WebSocket: valida los mensajes y los pasa a su sala
  config.ts        → límites del servidor (salas, mensajes por segundo, proxy, orígenes permitidos)
  banner.ts        → mensaje de arranque con las direcciones
  rooms.ts         → salas en memoria
  room.ts          → una sala: jugadores, cola de comandos, combate, muertes, snapshots y flujo de la partida (rondas, fin y reinicio)
  maps.ts          → mapa de colisión, uno por mapa, compartido por las salas
  arsenal.ts       → armas de cada jugador (cadencia, munición, recarga, cambio de arma)
  grenades.ts      → granadas en vuelo, explosiones y zonas (humo, charco, fuego, sensor): daño y estados
  lagCompensation.ts → historial de posiciones para validar los disparos
  /modes           → un archivo por modo: gameMode.ts (interfaz GameMode y MVP), deathmatch.ts (individual, por equipos y práctica), kingOfTheHill.ts (Rey de la Colina, individual y por equipos), rounds.ts (por rondas: Duelo 1v1 y Eliminación 5v5), lastStanding.ts (Último en pie: esperar, sin reaparecer, puestos y la zona), index.ts (createMode)
  bots.ts          → bots de prueba (?bots=N): lo que ven, puntería imperfecta, armas y a dónde ir
  botNav.ts        → grafo de caminos (NavGraph: A*, puntos cercanos) y cómo girar hacia un punto
  navGrid.ts       → grafo automático del mapa completo y spawns al azar de Último en pie
  loot.ts          → drops aleatorios con semilla: sorteo por rareza, reaparición y lo soltado
  stats.ts         → estadísticas del marcador
/shared          → lo que usan cliente y servidor
  constants.ts     → todos los números de gameplay
  weapons.ts       → tabla de armas
  physics.ts       → colisión contra la grilla voxel
  protocol.ts      → mensajes cliente↔servidor
  playerCommand.ts → comando de entrada por paso de física (lo aplican cliente y servidor)
  combat.ts        → daño por caída, causas de daño y dirección de la mira
  grenades.ts      → física de las granadas, daño y efectos por distancia, paredes que protegen, charco
  status.ts        → estados alterados (envenenado, quemado, cegado, aturdido, …) y botiquín
  pickup.ts        → reglas de recoger del piso (alcance, recoger solo o con E, caja de munición, granadas, botiquines)
  identity.ts      → nombre y color del jugador (validación y separación de colores)
  roomCode.ts      → códigos de sala
  emotes.ts        → lista de gestos y bailes (por ahora solo la usan los Ajustes)
  modes.ts         → los modos para el menú y el HUD: nombre, equipos, metas, objetivo, rondas (y cuándo se cambia de lado), reaparición y área jugable (MODES)
  hill.ts          → zona de la colina: quién está dentro, quién la controla, puntos y la siguiente zona
  playArea.ts      → área jugable por modo: el mundo acotado (afuera es pared)
  zone.ts          → zona que se cierra de Último en pie: radios, calendario, borde, daño y círculos de la partida
  /maps
    industrialComplex.ts → mapa 1
    /industrial    → layout, bodega (con su área, spawns de Deathmatch y zonas de la colina), exteriores, subnivel y botGraph.ts (grafo de los bots)
/tools/blender   → build_mannequin.py, export.py y los .blend
/docs            → diseño detallado
package.json     → npm workspaces
render.yaml      → servidor del juego en Render
.github/workflows/pages.yml → publica la página en GitHub Pages
```

## Fases

Una fase = una sesión de Claude Code = un commit.

| # | Estado | Fase | Leer | Resultado para probar |
|---|---|---|---|---|
| 0 | ✅ | Monorepo, TypeScript, Vite, servidor que sirve el cliente, Vitest | — | `npm run dev` abre una página con Three.js |
| 1 | ✅ | Mapa y estética: primero la bodega, luego los exteriores; grid, luz por voxel, zonas oscuras, agua, chunks | arte, mapa | Recorrer el mapa con cámara libre |
| 2 | ✅ | Moverse: primera persona, física compartida, agua | jugador-y-armas | Caminar, saltar, nadar, subir a la pasarela |
| 3 | ✅ | Armas en local + visión nocturna | jugador-y-armas, arte | Disparar a muñecos, también en la oscuridad |
| 4 | ✅ | Multijugador: salas con link y código, nombre y color, predicción, interpolación, maniquí procedural | red-y-salas, personajes | Dos pestañas se ven moverse fluido |
| 5 | ✅ | Combate en red: daño, headshots, compensación de lag, muerte, reaparición, caídas, pasos 3D, kill feed | red-y-salas, jugador-y-armas, modos (Marcador) | Dos pestañas se pueden matar |
| 6 | ✅ | Pistola inicial + armas y munición con drops aleatorios + soltar todo al morir | jugador-y-armas | Recoger armas del piso y matarse con ellas |
| 7 | ✅ | Granadas (8 tipos, primero las 4 básicas) + estados alterados + botiquines | jugador-y-armas | Lanzar cada granada, sufrir y curar cada estado |
| 8 | ⬜ | Sistema de modos + Deathmatch (y por equipos) + bots + pantalla final | modos | Partida a 25 bajas con bots |
| 9 | ✅ | Rey de la Colina | modos | La zona rota y suma puntos |
| 10 | ✅ | Rondas + espectador: Duelo 1v1 y Eliminación 5v5 | modos | Duelo a 5 rondas y 5v5 con bots |
| 11 | ✅ | Último en pie: mapa completo, 24 jugadores, zona y su animación | modos, mapa | Partida completa con bots |
| 12 | ⬜ | Celular + menú de ajustes | hud-movil-ajustes | Jugar desde un celular contra alguien en PC |
| 13 | ⬜ | Personajes de Blender: script, exportación, animaciones, gestos y bailes, rueda de gestos, color | personajes, emotes | Jugadores con el modelo de Blender y su color; hacer un baile y verlo desde otra pestaña |
| 14 | ⬜ | Pulido: sonidos, música y ambiente, efectos, menú principal completo, pantalla de controles de la primera vez | arte, hud-movil-ajustes, red-y-salas | Se siente como juego |
| 15 | ⬜ | Publicar + prueba con amigos en PC y celular | red-y-salas | Link público funcionando |

**Ruta corta para hoy:** fases 0 a 6, luego la 8 (Deathmatch), la 14 y la 15 → juego publicado con Deathmatch y armas. Las granadas (fase 7) son lo primero a sumar después. El resto se suma de a una fase por sesión.

## Fuera del MVP (no hacer todavía)

Voxeles destructibles · cuentas y progresión · ranking · plantar bomba · compra de armas · editor de mapas · editor de botones táctiles · bots inteligentes · segundo mapa.
