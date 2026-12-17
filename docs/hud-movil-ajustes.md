# HUD, celular y ajustes

## HUD y feedback

- Mira dinámica que se abre con la dispersión
- Vida, munición, arma actual, granadas que llevas (icono por tipo con su cantidad), botiquines guardados e **iconos de estados alterados** (envenenado, quemado, cegado, aturdido, interferencia, revelado, ralentizado) con su tiempo restante junto a la barra de vida
- **Distribución en PC** (el centro queda libre para la mira):
  - Abajo a la izquierda: vida, con los iconos de estados alterados encima.
  - Abajo a la derecha: arma actual, munición, granadas por tipo y botiquines.
  - Arriba a la izquierda: minimapa pequeño y semitransparente.
  - Arriba a la derecha: kill feed.
  - Arriba al centro: marcador del modo (bajas, puntos de la colina, rondas o vivos restantes) y cuenta regresiva de la zona.
  - Hoy (fase 5) la ayuda de controles va a la derecha, encima del arma, para dejar arriba el kill feed (líneas de 5 s, "asesino [ARMA] ◎ víctima" con el color de cada uno; las tuyas se destacan).
- Marcador con Tab: panel casi opaco arriba al centro con Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping, ordenado por bajas (tu fila resaltada); por equipos, agrupado por equipo con las bajas de cada uno. En Rey de la Colina, después del jugador, **Tiempo en la colina** (m:ss), ordenado por ese tiempo, y por equipos los puntos de cada uno. Por rondas, las **rondas ganadas** de cada lado en su encabezado (en el Duelo, con el nombre y color de cada jugador) y los muertos de la ronda en juego atenuados con una calavera ☠
- **Partida (fase 8, `client/hud/matchHud.ts`):** arriba al centro, el tiempo que queda y la meta ("META 25"). Deathmatch: "TÚ 7 · 9:12 · 1° BOT NEÓN 11" (tus bajas y las del que va primero sin contarte). Por equipos: las bajas de cada equipo en su color (el tuyo brilla). En práctica libre no se muestra. Los iconos de estados alterados van debajo. En Rey de la Colina cuentan los puntos de la zona; por equipos, cada lado se llena como una barra hacia la meta (150).
- **Rey de la Colina (fase 9, `client/hud/hillHud.ts`):** debajo del marcador del modo, una placa con una **flecha** que gira hacia la zona según hacia dónde miras, su nombre y la distancia ("OFICINA 23 m ▲", con ▲/▼ si está más arriba o más abajo; "EN LA ZONA" si estás dentro), del color de quien la controla; abajo, quién suma ("LIBRE", "SUMAS TÚ", "TU EQUIPO SUMA", "SUMA EL EQUIPO NARANJA", "SUMA BOT NEÓN" o "DISPUTADA", parpadeando) y "SE MUEVE EN 0:42" (en rojo los últimos 10 s). Durante el aviso aparece una segunda fila con la flecha a la **siguiente** ("SIGUIENTE · PASARELA 31 m") y un aviso "LA ZONA SE MUEVE EN 10 S · PASARELA"; al moverse, "LA ZONA SE MOVIÓ · PASARELA". Con esta placa, los iconos de estados alterados bajan un poco.
- **Rondas (fase 10, Duelo y Eliminación; `client/hud/matchHud.ts` y `client/hud/roundHud.ts`):** arriba al centro, las rondas ganadas de cada lado en su color (en el Duelo, el nombre de cada jugador en su color de neón) con un punto por jugador debajo (● vivo, ○ muerto), el reloj de la ronda (durante la congelación, la duración de la ronda; esperando o entre rondas, "–:––") y "RONDA 3 · GANA EL PRIMERO EN 8". En el centro de la pantalla, un **cartel**: en la congelación "RONDA 3" grande y "EMPIEZA EN 4" con una nota ("CAMBIO DE LADO", "ÚLTIMA RONDA" o "PUNTO DE PARTIDA" si a alguien le falta una); al empezar, "¡A PELEAR!" por un momento; al terminar, "GANASTE LA RONDA" / "PERDISTE LA RONDA" / "RONDA EMPATADA" con "GANA EQUIPO AZUL · 4 – 2" (en el Duelo, el nombre del ganador), del color del lado que la ganó; esperando, uno chico "ESPERANDO AL OTRO EQUIPO" o "ESPERANDO UN RIVAL". Al morir no hay cuenta para reaparecer: a los 2 s la vista pasa al **espectador** (detrás de un compañero vivo) y abajo al centro una placa "ESPECTADOR · SIGUIENDO A BOT CHISPA · CLIC O ESPACIO: SIGUIENTE", sin mira ni arma.
- **Último en pie (fase 11, `client/hud/zoneHud.ts`):** arriba al centro, en vez del reloj, una placa con borde rojo: **"VIVOS 17"** y tus bajas; debajo, la cuenta de la zona ("LA RED SE DESCONECTA EN 2:13", en rojo y parpadeando los últimos 15 s; "LA RED SE ESTÁ CERRANDO · 0:21" mientras avanza; "SECTOR MÍNIMO · EL DAÑO SIGUE SUBIENDO" al final) y, chico, el daño de afuera ("DAÑO AFUERA 4/s") y cuánto queda para entrar vivo ("SE PUEDE ENTRAR 1:05"). Esperando jugadores: "EN LA SALA 1" y "ESPERANDO JUGADORES · SE JUEGA LIBRE". **Fuera del borde:** una fila roja parpadeante con una flecha que apunta hacia adentro según hacia dónde miras, "FUERA DE LA RED · −8 VIDA/s · 23 m", y la pantalla teñida de rojo por los bordes; dentro pero fuera del próximo círculo, la flecha tenue "PRÓXIMO SECTOR · 64 m". Al arrancar cada cierre suena un glitch y aparece "LA RED SE ESTÁ CERRANDO". Eliminado: la placa del espectador de las rondas ("SIGUIENDO A …", clic o Espacio para el siguiente). El marcador suma la columna **Posición** y "VIVOS n" en el título; la pantalla final dice "#3 DE 24" (o "¡ÚLTIMO EN PIE!"), quién ganó, tus bajas y quién te eliminó.
- **Fin de partida (fase 8, `client/hud/matchEnd.ts`):** pantalla oscura con VICTORIA / DERROTA / EMPATE (o "GANÓ <nombre>") del color del ganador, el motivo (por rondas, "LLEGÓ A 8 RONDAS" o "SE JUGARON LAS 15 RONDAS"), el MVP, el marcador final y la cuenta "SIGUIENTE PARTIDA EN 0:15". Mientras se ve, nada se mueve y no se abre el marcador con Tab.
- Hitmarker + sonido al acertar (llegan con la confirmación del servidor), indicador de dirección de daño (arcos rojos alrededor de la mira que apuntan a quien disparó y se desvanecen en 1.4 s) y borde rojo según el daño
- Al morir: pantalla con quién te eliminó, el arma, si fue headshot y la cuenta para reaparecer; sin mira ni arma en la mano. Al reaparecer, "PROTEGIDO" con los segundos que quedan.
- Al eliminar a alguien: "ELIMINASTE A …" abajo al centro
- **Granadas, botiquines y estados (fase 7, `client/hud/statusHud.ts`):**
  - Encima del panel del arma: las granadas que llevas (una letra del color de cada tipo con su cantidad, la elegida resaltada), el nombre de la elegida ("FRAGMENTACIÓN · G CAMBIA · Q LANZA"; mientras preparas, "· SUELTA Q") y los botiquines ("✚ 1/2 · H").
  - Al preparar (mantener Q) se ve el arco de la trayectoria desde la mano y un anillo con el radio de efecto donde caerá, del color de la granada.
  - Usando un botiquín, una barra "BOTIQUÍN" abajo al centro que se llena en 2 s.
  - Estados alterados: un icono por estado arriba al centro, con su nombre y tiempo ("VENENO 4.2s", "DETECTADO 3.0s"), y su efecto en pantalla: cegado = blanco (encima de todo), veneno = bordes violetas que laten, quemado = brillo naranja, ralentizado = escarcha en los bordes, interferencia = estática y sin mira, humo = velo gris con la cámara dentro de la nube. Aturdido: la vista tiembla, la mira se abre y el sonido se apaga con un zumbido.
  - Granada a punto de explotar cerca: un hexágono con su letra que parpadea alrededor de la mira, con una flecha hacia ella.
  - Avisos al recoger: "+1 GRANADA HUMO · G CAMBIA · Q LANZA", "RECOGISTE UN BOTIQUÍN · H PARA USARLO"; con el inventario lleno, "YA LLEVAS 3 GRANADAS" o "BOTIQUÍN · YA LLEVAS 2". Con un botiquín al alcance: "E · RECOGER BOTIQUÍN".
  - Hoy los iconos de estado van arriba al centro y las granadas encima del arma; la distribución final (iconos junto a la vida) llega con el pulido de la fase 14.
- **Recoger (fase 6):** con algo al alcance que se cambia con E, un aviso abajo al centro "E · CAMBIAR RIFLE POR ESCOPETA", con un borde del color del arma del piso; sobre una caja de munición sin arma principal, "MUNICIÓN · PRIMERO RECOGE UN ARMA PRINCIPAL". Al recoger, un aviso corto: "RECOGISTE RIFLE", "ESCOPETA · DEJASTE RIFLE" o "+60 BALAS DE RIFLE". El color del aviso es `HUD_STYLE.pickup`.
- Fogonazo, trazadoras, partículas de impacto en voxeles, retroceso de cámara
- Sonidos generados con Web Audio (sin assets externos al principio). El audio se activa con el primer toque, clic o tecla (los navegadores, sobre todo en celular, lo exigen). Hoy (fase 5): pasos en 3D, hitmarker y golpe al recibir daño (`client/audio/`, volúmenes en `AUDIO_STYLE` de `client/render/style.ts`).
- **Minimapa** (`client/hud/minimap.ts`; PC: arriba a la izquierda, fijo; Móvil: icono que se abre y se cierra al tocarlo). Muestra el plano alrededor tuyo girado hacia donde miras (paredes y agua a la altura de tus pies, `MINIMAP_RANGE_M` 45 m del centro al borde, 140 m en Último en pie), tu posición, la colina o la zona (y el próximo círculo) y los aliados; nunca los enemigos.
- **Pausa** (`client/menu/pause.ts`): si el mouse sale de la pantalla (Esc libera el Pointer Lock), o con el engranaje en Móvil, se abre el menú con "Volver al juego", Ajustes, el código y el link de la sala con quiénes están, y "Salir al menú". Al crear una sala sale este mismo panel como "SALA CREADA". El juego sigue corriendo detrás (es multijugador).

## Música y sonido ambiente
- **Música:** synthwave / electrónica oscura, solo en el **menú, la sala de espera y la pantalla final** (durante la partida distrae y tapa los pasos). Pistas con licencia libre para uso comercial (por ejemplo, de autores que publican con licencia CC0 o CC-BY, citando al autor en los créditos) o generada con Web Audio. Nunca música con derechos de autor sin licencia.
- **Ambiente en partida:** lluvia, zumbido de los neones al acercarse, vapor de las rejillas, ciudad lejana y anuncios holográficos con voces distorsionadas ininteligibles. Siempre más bajo que los pasos y los disparos.
- Volúmenes separados en Ajustes → Audio: general, efectos, música, ambiente, interfaz.

## Primera vez que juegas
- Al entrar por primera vez, una superposición corta muestra los controles básicos (moverse, disparar, recoger, granada, visión nocturna, gestos) según el dispositivo, PC o celular. Se cierra con un toque y no vuelve a salir (se puede ver otra vez desde Ajustes).
- Consejos de una línea en la pantalla de carga y en la sala de espera ("Con las gafas puestas, una cegadora te ciega el doble").

## Computador y celular: modo de dispositivo y menú de ajustes

El juego se juega igual de bien en computador y en celular (navegador). Ambos juegan juntos en las mismas salas.

### Modo de dispositivo
- Al abrir el juego se **detecta solo** (pantalla táctil + tamaño de pantalla) y se elige **PC** o **Móvil**.
- En **Ajustes → Dispositivo** se puede forzar: `Automático` / `PC (teclado y mouse)` / `Móvil (táctil)`. Se guarda en el navegador.
- Cómo se detecta (`client/device/device.ts`): hay toques, el puntero principal es el dedo (o el navegador dice ser de un celular) y el lado corto de la pantalla mide hasta `MOBILE_MAX_SHORT_SIDE_PX`. Un portátil con pantalla táctil y mouse sigue siendo PC. En Móvil el teclado también funciona, por si se conecta uno.

### Modo Móvil
**Pantalla completa y orientación:**
- Al tocar "Jugar" (o "Unirse") el juego entra en **pantalla completa** (Fullscreen API) y bloquea la orientación **horizontal** (`screen.orientation.lock('landscape')`); también al volver de la pausa, por si se salió (`client/device/screen.ts`).
- **Todo está diseñado con el teléfono acostado**, desde **640 × 270 px**: es lo que deja libre un celular común con las barras del navegador puestas. Parado no hay diseño: un aviso **"Gira tu teléfono"** tapa toda la pantalla (menú, pausa, ajustes y partida), con un botón **GIRAR Y PANTALLA COMPLETA** que en Android gira la pantalla solo, aunque el giro automático esté apagado, y una ayuda por si no gira (en iPhone, apagar el bloqueo de orientación).
- Mientras el juego no esté en pantalla completa y el navegador lo permita, el menú y la pausa muestran el botón **PANTALLA COMPLETA**. Si el jugador se sale en plena partida, el siguiente toque la vuelve a pedir.
- El lienzo y la interfaz siguen el tamaño real de la página (`fitScreen` en `client/main.ts`): se reacomodan al girar y al esconderse las barras del navegador.
- **Campo de visión:** un celular acostado es mucho más ancho que un monitor (hasta 2.5 a 1). Pasado 16:9 (`FOV_REF_ASPECT`) la imagen se acerca y conserva lo que se ve hacia los lados, para que los enemigos no salgan diminutos (`mobileFov` en `client/device/screen.ts`).
- **Limitación de iPhone:** Safari en iPhone no deja poner una página en pantalla completa de verdad. La solución es que el juego sea una **PWA** (archivo `manifest.json` con `"display": "fullscreen"`): el jugador toca "Compartir → Agregar a pantalla de inicio" y el juego abre a pantalla completa como una app. El juego muestra esa instrucción la primera vez en iPhone. En Android funciona directo. **Por la red local (HTTP con la IP del PC)** el navegador no considera segura la página: la pantalla completa, el bloqueo del giro y la vibración siguen disponibles, pero no el menú de compartir, el portapapeles moderno ni la instalación de la PWA en Android (queda un acceso directo que abre el navegador). En el link público (HTTPS) sí están.
- Evitar gestos del navegador: `touch-action: none`, sin zoom con dos dedos, sin "jalar para recargar", y respetar las muescas de la pantalla (`env(safe-area-inset-*)`).

**Controles táctiles (diseño estándar de shooters móviles, como CoD Mobile o PUBG Mobile):**
- **Mitad izquierda:** joystick virtual que **aparece donde pones el pulgar** (joystick flotante) para moverse. Empujarlo poco = caminar silencioso, empujarlo al borde = velocidad normal.
- **Mitad derecha:** arrastrar el dedo para **apuntar** (cámara).
- **Botón de disparo grande** a la derecha; se puede arrastrar sobre él para apuntar mientras disparas. Segundo botón de disparo pequeño a la izquierda (opcional).
- Botones secundarios alrededor del pulgar derecho: **saltar, agacharse, recargar, mira/zoom** (francotirador).
- Arriba: **gestos**, **ajustes**, **marcador** (Tab) y **visión nocturna** (V).
- **Granada:** un toque corto cambia de tipo; dejarlo apretado (`TOUCH_GRENADE_HOLD_S`) la prepara, muestra el arco y, sin soltar, arrastrar apunta; al soltar se lanza. **Arma:** tocar el icono la cambia. **Mira/zoom:** tocar la pone y la quita.
- Botón **"Recoger"** que aparece solo cuando hay un arma cerca, con lo que se cambia ("CAMBIAR RIFLE POR ESCOPETA").
- Botones de combate de mínimo **56 px** (los iconos de arriba, 44 px), con vibración corta al tocar (`navigator.vibrate`, donde exista).

**Distribución de pantalla en Móvil (prioridad: que el juego ocupe casi toda la pantalla):**
- **Translucidez:** todos los botones al **50 % de opacidad** en reposo y 70 % mientras se tocan: contorno fino, un icono y un fondo oscuro tenue que los separa de las paredes claras (más tenues o sin fondo se pierden). El joystick izquierdo es **invisible** hasta que pones el pulgar (solo aparece un círculo tenue donde tocas). La opacidad se ajusta en Ajustes (20–80 %).
- **El centro siempre libre:** ningún botón ni texto fijo en el **60 % central** de la pantalla, donde está la mira y la acción: un círculo alrededor de la mira con el 60 % del alto (`TOUCH_FREE_CENTER`). Todo va pegado a los bordes y esquinas.
- **Esquinas, según dónde caen los pulgares en horizontal:**

```
┌───────────────────────────────────────────────────────────┐
│ [vida]                reloj y puntos      [☺][⚙][Tab][V]  │
│ [arma y munición]   kill feed (2–3 líneas)                │
│ [mapa]                                                    │
│                                    [botiq] [RECOG] [mira] │
│                         +  (mira)                         │
│                                    [granada][agach][salt] │
│ (zona del joystick:                                       │
│  invisible, aparece                                       │
│  donde pones el pulgar)        [recargar] [arma] (DISPARO)│
└───────────────────────────────────────────────────────────┘
```

  - **Abajo a la izquierda:** zona del joystick flotante (todo el cuarto inferior izquierdo, sin nada dibujado).
  - **Abajo a la derecha:** el botón de disparo en la esquina (el único grande, 80 px) y a su lado **arma** (tocar = cambiar) y **recargar**; encima, **saltar**, **agacharse** y **granada**. Son dos filas fijas, no un muro de botones.
  - **Tercera fila, solo cuando sirve:** **mira/zoom** (si el arma la usa), **RECOGER** (con un arma cerca) y **botiquín** (si tienes uno). La granada y el botiquín llevan el número de los que quedan.
  - **Arriba a la derecha:** iconos de uso ocasional (`TOUCH_ICON_PX`): gestos, ajustes, marcador y visión nocturna.
  - **Arriba a la izquierda:** vida y munición en barras finas, y debajo el icono del minimapa.
  - **Arriba al centro:** reloj y puntos, con el kill feed debajo; en Último en pie, jugadores vivos y la cuenta de la zona. Va centrado en el hueco que dejan la vida y los iconos. La meta de la partida está en el marcador.
  - El disparo izquierdo solo aparece si se activa en Ajustes.
- **Información que se esconde sola:** el kill feed y los avisos se desvanecen a los 4 s; el minimapa es un icono que se abre al tocarlo, no está fijo en pantalla.
- **Se adapta al tamaño:** los botones van pegados a las esquinas + márgenes de las muescas (`safe-area`), y `client/input/touchLayout.ts` decide cuánto caben: desde 280 px de alto entran a tamaño completo, y el tamaño pedido en Ajustes se recorta a lo que deja el alto y el centro libre. Igual en celulares pequeños, grandes y tablets.
- **Ayudas para táctil** (activables en ajustes, `client/input/aimAssist.ts`): asistencia de puntería suave (la mira frena un poco sobre los enemigos: a menos de `AIM_ASSIST_CONE_DEG` el giro baja hasta la mitad; nunca mueve la mira sola; de fábrica, encendida) y **disparo automático** opcional cuando la mira está sobre un enemigo (de fábrica, apagado). Ninguna funciona a través de paredes ni del humo.

**Interfaz en Móvil:**
- Ningún texto de la partida por debajo de 12 px, placas más opacas para leerlas al sol; marcador a pantalla completa con botón de cerrar.
- Kill feed más corto: 3 líneas, 2 si hay poco alto.
- **Menú principal en dos columnas y sin desplazarse:** a la izquierda nombre y color (y el soldado girando, si cabe); a la derecha los modos con su nombre corto (`shortName` en `shared/modes.ts`) y una línea que explica el elegido; abajo, CREAR PARTIDA, el código y UNIRSE. Ajustes y Pantalla completa, en la cabecera. No abre el teclado solo.
- **Pausa** en dos columnas (botones · sala) y **Ajustes** con las pestañas a la izquierda, para que las opciones tengan todo el alto.

**Rendimiento en Móvil (preset de gráficos "Bajo" por defecto):**
- Distancia de visión de 100 m (en PC 200 m), resolución interna al 75 %, sin sombras, sin reflejos en el piso mojado y el agua, sin postproceso de visión nocturna pesado (solo el cambio de color en el shader). Los tres presets están en `GRAPHICS_PRESETS` de `client/render/style.ts`. La única sombra del juego es la mancha de contacto bajo los personajes (`client/render/contactShadow.ts`): la luz del mundo va horneada por voxel.
- Objetivo: **60 FPS en un celular de gama media** (30 FPS mínimo aceptable).

### Menú de Ajustes (PC y Móvil)
Se abre desde el menú principal y con **Esc** (PC) o el botón de engranaje (Móvil) durante la partida, desde la pausa. Todo se guarda en el navegador (`client/settings/`: valores, rangos y validación en `settings.ts`, teclas en `keys.ts`, la pantalla en `settingsMenu.ts`) y se aplica al momento; cada sección tiene un botón para volver a los valores de fábrica.

| Sección | Opciones |
|---|---|
| Dispositivo | Automático / PC / Móvil |
| Controles | Cambiar teclas (PC), sensibilidad (mouse y táctil por separado), invertir eje vertical, sensibilidad con zoom, asistencia de puntería y disparo automático (Móvil), segundo botón de disparo a la izquierda, botón de mira con todas las armas, vibración, tamaño y opacidad de los botones (Móvil) |
| Gráficos | Calidad Automática (Baja en Móvil, Alta en PC) / Baja / Media / Alta (distancia de visión, sombras, reflejos, resolución interna), campo de visión (FOV) 70–110, mostrar FPS |
| Audio | Volumen general, efectos, música, ambiente, interfaz (la música y el ambiente llegan con la fase 14; el valor ya queda guardado) |
| Gestos | Elegir los 8 gestos de la rueda y los 4 favoritos (teclas 5–8) (los gestos llegan con la fase 13; la elección ya queda guardada) |
| Interfaz | Color de la mira, tamaño del HUD, modo daltónico (cambia el azul/naranja de los equipos por violeta/amarillo, también en los nombres) |

**Mejora posterior:** editor para mover los botones táctiles a gusto.
