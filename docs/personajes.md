# Personajes en Blender y color elegido por el jugador

Todos los jugadores usan **el mismo personaje**; lo que cambia es **el color que cada uno elige** al escribir su nombre.

## Elegir color (pantalla de nombre)
- En la pantalla donde se escribe el nombre aparece una **paleta de 16 colores** (`PLAYER_PALETTE` en `client/render/style.ts`: cian, azules, violetas, rosas, rojo, naranja, ámbar, amarillo, verdes y turquesas; todos dentro del rango de luminosidad y lo bastante distintos entre sí para que el servidor no los toque) + un botón **"Personalizado"** con selector libre, y al lado una **vista previa 3D del personaje girando** con el color elegido (se dibuja con el mismo renderer, en el recuadro del menú).
- Nombre y color se guardan en el navegador (`localStorage`) y se pueden cambiar desde el menú principal (más adelante también desde Ajustes).
- **Reglas para que el color no arruine la visibilidad:**
  - El color se aplica a **todas las luces de neón** del personaje (líneas de la armadura, visor y detalles). La armadura sigue siendo oscura, así el neón resalta siempre.
  - El selector libre limita la luminosidad: no deja colores casi blancos (se perderían en el mapa) ni casi negros (un neón negro no se vería). Si el color elegido está fuera del rango, se ajusta solo al más cercano válido.
  - El color nunca reemplaza la información de equipo:
    - **Modos sin equipos** (Deathmatch, Último en pie, Duelo): el contorno y los acentos usan el color del jugador. Si dos jugadores en la misma sala eligen colores casi iguales, al que entró después se le ajusta un poco el tono, y se le avisa.
    - **Modos por equipos** (5v5, Deathmatch por equipos, Rey de la Colina por equipos): **todo el equipo tiene el mismo color**, azul o naranja, en contorno, visor y franjas. El color personal no se usa en estos modos; así se sabe al instante quién es amigo y quién enemigo. En el kill feed y el marcador los nombres también van con el color del equipo.
  - En modos sin equipos, el color personal también aparece junto al nombre en el kill feed y el marcador.
- Técnico: el color viaja en `joinRoom {code, name, color, token}`; el servidor valida que sea `#RRGGBB`, aplica el ajuste de luminosidad (HSL entre `PLAYER_COLOR_MIN_LIGHTNESS` y `PLAYER_COLOR_MAX_LIGHTNESS`) y el de colores repetidos (distancia RGB menor que `PLAYER_COLOR_MIN_DISTANCE` → gira el tono de a `PLAYER_COLOR_HUE_STEP_DEG`), y devuelve el color final en `welcome {color, colorAdjusted}`. Todos reciben los colores en la lista de jugadores del `lobby` (`shared/identity.ts`).

## Flujo de trabajo en Blender
**Quién lo hace:** Claude Code puede generar el personaje completo con un **script de Python para Blender** (`tools/blender/build_mannequin.py`, se ejecuta con `blender --background --python ...`), y después se puede abrir el `.blend` y retocarlo a mano. Así el modelo es reproducible y fácil de cambiar.

**Mientras no exista el modelo de Blender**, el juego usa un maniquí simple procedural hecho en código (fases 4 a 12). El cargador de personajes busca primero `client/public/models/player.glb`; si no existe, usa el procedural. Así el desarrollo nunca se bloquea.

**El maniquí procedural** (`client/render/soldier.ts`): sigue la forma de la referencia (`MeshGuy.jpg`, `borrador-2.jpg`) con prismas facetados: torso con pecho en perfil, hombreras grandes, brazaletes, rodilleras, botas y casco con placas laterales; armadura gris medio (`SOLDIER_STYLE.armor`) y piezas oscuras (`armorDark`); neones del color del jugador en pecho, costados, cuello, bordes de hombreras, **columna en la espalda** con 4 marcas, cintura, brazos, rodillas, muslos y tobillos; visor en franja horizontal. Mide 1.8 m y cada pieza cabe en su caja de `SOLDIER_BODY` (las hitboxes).
- Es un `SkinnedMesh` con **12 huesos rígidos** con los mismos nombres que el esqueleto de Blender (`root`, `hips`, `chest`, `head`, `upperarm.L/R`, `forearm.L/R`, `thigh.L/R`, `shin.L/R`); cada pieza va pegada a un hueso con peso 1. ~940 triángulos y **5 draw calls** por personaje (armadura, oscuro, neón, visor, contorno); la geometría se comparte entre todos.
- Animación procedural en `client/render/characters.ts`: piernas y brazos según la velocidad (`strideM`, `legSwing`, `kneeBend`, `armSwing`), inclinación al correr, pose en el aire, agachado (baja la cadera y dobla rodillas) y el pitch de la cámara en pecho y cabeza (`pitchChest`, `pitchHead`). Todos los números están en `SOLDIER_STYLE`.
- Con las gafas de visión nocturna puestas, el visor se pone verde brillante (`visorNightVision`). En zonas oscuras la armadura se apaga como el resto de los personajes; los neones siguen brillando.
- Sobre cada jugador se ve su **nombre** con su color, hasta `NAME_TAG_STYLE.maxDistanceM` (45 m) y solo si no hay una pared en medio.

**El cargador** (`CharacterFactory`): pide `/models/player.glb` y revisa que empiece con la firma `glTF` (el servidor de desarrollo responde `index.html` a cualquier archivo que no existe). Si sirve, cada jugador recibe una copia (`SkeletonUtils.clone`) con los materiales `Body`/`Accent`/`Visor` reemplazados por los del juego, contorno por la normal y un `AnimationMixer` que cruza (0.2 s) entre `idle`, `walk`, `run`, `crouch_idle`, `crouch_walk`, `jump`, `fall` y `swim`; el pitch se suma a los huesos `spine` y `head`. Si no, usa el maniquí procedural.

**Especificación del modelo (`player.blend` → `player.glb`):**
- Estilo de docs/arte.md: soldado low poly futurista con armadura facetada y costuras de luz, **1500–3000 triángulos**. La imagen de referencia aprobada va en `tools/blender/reference/`.
  - Reglas de diseño para que funcione en el juego: armadura **gris metálico medio** (como en `borrador-2.jpg`; en el mundo nocturno se lee bien la silueta y los neones resaltan; ajustar el tono en el motor si se pierde contra el fondo); **columna vertebral de neón en la espalda** (se mantiene: identifica al jugador de espaldas); líneas de luz **gruesas y en zonas grandes** (hombros, pecho, muslos, visor) para que el color del jugador se lea a 30 m; visor en **franja horizontal** (evitar la forma de "T", que recuerda a un casco muy famoso); manos simples (dedos juntos) para ahorrar polígonos.
- Escala real: 1 unidad = 1 m, altura 1.8 m, origen entre los pies, mirando hacia -Y en Blender (queda hacia adelante en Three.js al exportar con +Y arriba). Transformaciones aplicadas.
- **Tres materiales con nombres exactos** (el juego los busca por nombre):
  - `Body` → grafito `#2A2F38`, mate, en Blender; en el juego se pinta con la armadura gris medio del maniquí (`SOLDIER_STYLE.armor`) para que se vean igual.
  - `Accent` → las costuras y líneas de luz de la armadura; el juego lo pinta con el color del jugador y lo hace emisivo.
  - `Visor` → franja de la cabeza; el juego le pone el color del jugador y lo hace emisivo (y verde brillante cuando ese jugador usa las gafas de visión nocturna).
- **Esqueleto simple** (~15 huesos): `root`, `hips`, `spine`, `chest`, `neck`, `head`, `upperarm.L/R`, `forearm.L/R`, `hand.R` (con un hueso o empty `weapon_socket` para sujetar el arma), `thigh.L/R`, `shin.L/R`.
- **Animaciones** (acciones de Blender con estos nombres exactos, en bucle donde aplica, a 30 fps):
  `idle`, `walk`, `run`, `crouch_idle`, `crouch_walk`, `jump`, `fall`, `land`, `swim`, `shoot`, `reload`, `switch_weapon`, `throw_grenade`, `use_medkit`.
  - **Gestos y bailes** (cuerpo completo): `emote_wave`, `emote_thumbs_up`, `emote_clap`, `emote_point`, `emote_laugh`, `emote_dance_robot`, `emote_dance_party`, `emote_glitch`. Detalle en docs/emotes.md.
  - La muerte **no** es una animación: es el efecto de fragmentación en código.
  - La inclinación al apuntar arriba/abajo la hace el código rotando `spine` y `head` según el ángulo de la cámara.
  - Las animaciones de piernas (caminar) y de brazos (disparar, recargar) se mezclan en el juego por separado (parte baja y parte alta del cuerpo).
- **Brazos en primera persona** (`viewmodel.glb`): solo brazos y manos, mismo estilo y materiales, con animaciones `idle`, `shoot`, `reload`, `switch_weapon` y un `weapon_socket`. Es lo que ve el jugador en su propia pantalla.
- **Armas** (`weapons.glb`, un objeto por arma con nombres `pistol`, `smg`, `rifle`, `shotgun`, `sniper`): prismas low poly, material `Body` + material `Accent` para la franja de color del arma, y un empty `muzzle` en la boca del cañón (de ahí salen el fogonazo y la trazadora).

**Exportación:**
- glTF binario (`.glb`) con compresión **meshopt** (o Draco), solo objetos seleccionados, animaciones incluidas, +Y arriba.
- Script de exportación `tools/blender/export.py` para no hacerlo a mano cada vez.
- Peso objetivo: `player.glb` < 400 KB, `viewmodel.glb` < 150 KB, `weapons.glb` < 150 KB.

**En el juego:**
- `client/render/characters.ts` carga el `.glb` con `GLTFLoader` una vez y clona el personaje para cada jugador (`SkeletonUtils.clone`), con su `AnimationMixer`.
- El color (personal o de equipo, según el modo) se aplica cambiando el color de los materiales `Accent` y `Visor` de su copia y del contorno.
- El contorno (inverted hull) también funciona con el modelo animado.
- Las hitboxes **siguen en código**: una caja por pieza del cuerpo (`SOLDIER_BODY` en `shared/constants.ts`, apenas más grande que cada pieza); el servidor no carga ningún `.glb`. El modelo de Blender se arma sobre esas proporciones (botas, piernas, cadera, torso, brazos, cabeza) para que las hitboxes queden apenas sobre la malla; si cambian, se actualiza la tabla.
- Rendimiento: con 24 personajes animados, los que están a más de 60 m actualizan su animación a menor frecuencia.
