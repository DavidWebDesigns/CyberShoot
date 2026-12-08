# Prompts por fase para Claude Code

**Cómo usarlos**
1. Crea una carpeta vacía para el juego y pon ahí el `CLAUDE.md` y la carpeta `docs/` con sus 8 documentos.
2. Abre Claude Code en esa carpeta.
3. Pega el prompt de la fase, uno a la vez. Cuando termine, pruébalo como te diga y, si funciona, pega el prompt de cierre.
4. Si algo falla, usa el prompt de corrección.

**Prompt de cierre (después de cada fase que funcione):**
```
Funciona. Marca esta fase con ✅ en la tabla del CLAUDE.md, revisa que los documentos de docs/ sigan describiendo lo que construiste (corrígelos si algo cambió) y haz commit con un mensaje claro.
```

**Prompt de corrección (cuando algo falle):**
```
Esto no funciona: [describe lo que ves, o pega el error de la consola]. Encuentra la causa, corrígela y dime cómo comprobar que quedó bien. No avances a la siguiente fase.
```

---

## Fase 0 — Base del proyecto
```
Lee el CLAUDE.md. Haz la fase 0: monorepo con npm workspaces (client, server, shared), TypeScript estricto, Vite + Three.js en el cliente y servidor Node + ws que sirve el cliente y abre el WebSocket en el mismo puerto. Agrega los scripts dev, build, typecheck y test (Vitest). Inicializa git con un .gitignore. Primero muéstrame un plan corto, luego impleméntalo y dime exactamente cómo probarlo.
```

## Fase 1 — Mapa y estética
```
Haz la fase 1 del CLAUDE.md. Hazlo en este orden y muéstrame cada paso funcionando antes del siguiente:
1. Grilla voxel dispersa por chunks de 32³ y greedy meshing en un Web Worker.
2. El núcleo de la bodega (estanterías, pasarela, oficina, sótano oscuro) con el estilo cyberpunk low poly de docs/arte.md (concreto oscuro, neones del escenario, niebla violeta, luz por voxel teñida por los neones).
3. Luz por voxel (0–15) y zonas oscuras.
4. Los exteriores del mapa de 1 km²: torre de agua, pozo con agua, canal, puente, patio de contenedores, terreno y cobertura dispersa, con distancia de visión de 200 m y niebla.
Agrega una cámara libre (WASD + mouse) para recorrerlo. Todos los colores y valores de estilo en client/render/style.ts; los números de mapa en shared/constants.ts según docs/constantes.md. Avísame los FPS que ves en consola.
```

## Fase 2 — Moverse
```
Haz la fase 2 del CLAUDE.md: controlador en primera persona con Pointer Lock, física compartida en shared/physics.ts (colisión AABB contra voxeles, gravedad, salto, agacharse, caminar, subir escalones de 1 voxel) y movimiento en el agua (50 % de velocidad, sin salto, sumergirse con Ctrl). Toda la entrada debe pasar por la capa client/input/ para que luego sirva el modo táctil. Valores en constantes de shared/.
```

## Fase 3 — Armas y visión nocturna
```
Haz la fase 3 del CLAUDE.md en local (todavía sin red): las armas de shared/weapons.ts con disparo hitscan, cadencia, dispersión, retroceso, recarga, caída de daño y headshots contra muñecos de prueba. HUD básico (mira dinámica, vida, munición). Gafas de visión nocturna con la tecla V: tema verde sobre negro, batería de 20 s y encandilamiento al mirar zonas iluminadas, como dice la docs/arte.md.
```

## Fase 4 — Multijugador
```
Haz la fase 4 del CLAUDE.md: salas privadas con código de 6 caracteres y link con #código (docs/red-y-salas.md), pantalla de nombre con selector de color y vista previa (docs/personajes.md), servidor autoritativo a 30 ticks, envío de inputs, predicción y reconciliación del jugador local, interpolación de los demás, y el maniquí low poly procedural con el color de cada jugador (docs/arte.md y docs/personajes.md). Deja el cargador de personajes listo para usar player.glb cuando exista. Debo poder abrir dos pestañas con el mismo link y verme moviéndome fluido en ambas.
```

## Fase 5 — Combate en red
```
Haz la fase 5 del CLAUDE.md: el servidor valida disparos con compensación de lag (historial de posiciones, docs/red-y-salas.md) y aplica daño, headshots, daño por caída, muerte y reaparición a los 3 s con 2 s de protección. Sonido de pasos posicional. Kill feed, indicador de dirección de daño, hitmarker y el marcador con Tab con las columnas de la docs/modos.md. Validaciones anti-trampa básicas de cadencia, munición y velocidad.
```

## Fase 6 — Armas aleatorias en el mapa
```
Haz la fase 6 del CLAUDE.md: todos empiezan solo con la pistola; drops aleatorios con semilla por partida en server/loot.ts (puntos candidatos, rareza, límite de francotiradores, reaparición en otro punto a los 20–40 s lejos de jugadores y spawns), soltar el arma al morir, recoger o cambiar con E. Armas en el piso flotando sobre una base hexagonal con color por arma. También la munición de reserva y las cajas de munición, y soltar todo al morir.
```

## Fase 7 — Granadas, estados alterados y botiquines
```
Haz la fase 7 del CLAUDE.md: las granadas según docs/jugador-y-armas.md: primero fragmentación (con aturdido), cegadora, humo y venenosa tipo molotov (charco que se extiende por el piso); después incendiaria, pulso EMP, sensor y criogénica; todas afectan también a quien las lanza y el arco muestra el radio de efecto; todas como drops propios, máximo 3, lanzamiento con arco de trayectoria, física de rebote simulada en el servidor, revisión de paredes para el daño, ceguera doble con visión nocturna, y sus efectos visuales. Por último, el sistema de estados alterados (shared/status.ts) con los 8 estados de la tabla, y los botiquines escondidos (recoger con E, usar con H, 2 s, +50 de vida, quitan los estados). Si la fase se alarga demasiado, deja incendiaria, pulso, sensor y criogénica para la fase 14 y avísame. Agrega pruebas con Vitest para el daño por distancia, la protección de paredes, el veneno y el botiquín.
```

## Fase 8 — Sistema de modos + Deathmatch + bots de prueba
```
Haz la fase 8 del CLAUDE.md: la interfaz GameMode en server/modes/, el modo Deathmatch (individual a 25 bajas y por equipos a 50), la pantalla de fin de partida con MVP y reinicio automático. Agrega también el parámetro ?bots=N con bots que se mueven por el grafo botWaypoints del mapa y disparan con puntería imperfecta, para probar sin más personas. Agrega pruebas con Vitest para daño, headshots y reglas del modo. En Deathmatch el área jugable es solo el núcleo de la bodega (playAreas).
```

> **Si el tiempo de hoy no alcanza:** haz la fase 6, salta la 7, haz la 8 y luego la 14 y la 15. Las granadas se suman después. Así tienes un juego con Deathmatch publicado hoy.

## Fase 9 — Rey de la Colina
```
Haz la fase 9 del CLAUDE.md: modo Rey de la Colina según la docs/modos.md, con zona que rota cada 60 s entre las hillZones, estado disputado, puntos por segundo, columna de luz ámbar, flecha a la siguiente zona en el HUD y la columna "Tiempo en la colina" en el marcador.
```

## Fase 10 — Rondas: 1v1 y 5v5
```
Haz la fase 10 del CLAUDE.md: lógica de rondas sin reaparición dentro de la ronda, congelación inicial de 5 s, regeneración de drops por ronda, modo espectador siguiendo a un compañero, Duelo 1v1 a 5 rondas y Eliminación 5v5 a 8 rondas con cambio de lado. Pruébalo con bots.
```

## Fase 11 — Último en pie
```
Haz la fase 11 del CLAUDE.md: modo Último en pie para 24 jugadores en el mapa completo de 1 km² (docs/modos.md). Spawns aleatorios, más drops activos sin reaparición, zona de 500 m de radio quieta 3 minutos con cuenta regresiva, luego el borde avanza 100 m cada 2 minutos (30 s de movimiento) hasta el mínimo de 100 m², con daño creciente fuera. Animación "el mundo se des-renderiza" (pared de escaneo roja + exterior en wireframe en el shader). Envío al cliente solo de jugadores cercanos (~250 m). Pantalla final con posición. Rellena con bots si faltan jugadores.
```

## Fase 12 — Celular y ajustes
```
Haz la fase 12 del CLAUDE.md siguiendo la docs/hud-movil-ajustes.md al pie de la letra: detección de dispositivo y opción en Ajustes, pantalla completa y bloqueo horizontal al entrar a jugar, aviso de girar el teléfono, PWA con manifest para iPhone, controles táctiles con la distribución exacta del esquema (botones translúcidos al 35 %, centro libre, joystick flotante invisible), asistencia de puntería opcional, preset de gráficos Bajo en móvil y el menú de Ajustes completo guardado en el navegador. Dime cómo probarlo en mi celular a través de la red local.
```

## Fase 13 — Personajes en Blender
```
Haz la fase 13 del CLAUDE.md siguiendo la docs/personajes.md. Primero revisa si tengo Blender instalado y accesible desde la terminal (blender --version); si no, dime cómo dejarlo listo. Mira la imagen de referencia en tools/blender/reference/. Luego escribe tools/blender/build_mannequin.py que genere en Blender el soldado low poly lo más fiel posible a esa referencia, con sus materiales Body, Accent y Visor, el esqueleto y todas las animaciones con los nombres exactos, incluidos los 8 gestos y bailes de docs/emotes.md; también los brazos en primera persona y las 5 armas con su muzzle. Escribe tools/blender/export.py para exportar a .glb comprimido en client/public/models/. Ejecuta ambos, carga los modelos en el juego con animaciones mezcladas (piernas y brazos por separado), aplica el color de cada jugador, implementa la rueda de gestos (PC y celular) con su mensaje de red según docs/emotes.md, y muéstrame cómo se ve. Deja guardados los .blend para que yo pueda retocarlos a mano.
```

## Fase 14 — Pulido y menú
```
Haz la fase 14 del CLAUDE.md: sonidos con Web Audio (disparos por arma, pasos, impactos, glitch de la zona), música y sonido ambiente según docs/hud-movil-ajustes.md (pregúntame qué música usar antes de agregar archivos), pantalla de controles de la primera vez y consejos de carga, efectos (fragmentación en triángulos al morir, reaparición dibujada con grid, trazadoras, chispas) y el menú principal (nombre y color guardados, Crear partida con elección de modo, Copiar link, Unirse con código, Jugar rápido con salas públicas y bots de relleno). Revisa que todo se vea bien en PC y en móvil.
```

## Fase 15 — Publicar
```
Haz la fase 15 del CLAUDE.md: prepara el proyecto para desplegarlo como un solo servicio Node (cliente estático + WebSocket) en Render o Railway, con el build de producción y la variable PORT. Dame los pasos exactos para publicarlo desde GitHub, uno por uno, como si nunca lo hubiera hecho. Después revisa el CLAUDE.md y deja anotado qué quedó pendiente.
```
