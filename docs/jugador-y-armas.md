# Jugador y armas

## Jugador

- Controles en PC:

| Acción | Tecla |
|---|---|
| Moverse / saltar / agacharse / caminar silencioso | WASD / Espacio / Ctrl o C / Shift |
| Disparar / apuntar (zoom con francotirador) | Clic izquierdo / clic derecho |
| Recargar / cambiar arma | R / 1, 2 o rueda del mouse |
| Recoger / cambiar tu arma por la del piso | pasar por encima / E |
| Elegir granada / preparar y lanzar | G / mantener Q y soltar |
| Usar botiquín | H |
| Visión nocturna | V |
| Rueda de gestos / gestos favoritos | mantener B / 5, 6, 7, 8 |
| Marcador / pausa y ajustes | Tab / Esc |
| *Prueba: ir al siguiente lugar del mapa* | *P* |

  Todas las teclas se pueden cambiar en Ajustes → Controles. Agacharse también va en C porque, fuera de pantalla completa, el navegador se reserva Ctrl+W (cerrar pestaña).
  Toda la entrada pasa por `client/input/` como acciones (`jump`, `crouch`, `walk`…) y ejes analógicos de movimiento, así el control táctil (fase 12) maneja al jugador igual que el teclado.
  El teclado mueve al jugador siempre que la página tenga el foco. Para mirar, clic captura el mouse (Pointer Lock, Esc lo suelta); ese primer clic no dispara. Si el navegador no deja capturarlo (iframes, paneles embebidos, o un clic justo después de soltarlo con Esc), la cámara sigue al mouse igual, sin apretar nada: el cursor se esconde sobre el juego, cerca del borde izquierdo o derecho la cámara sigue girando (para dar la vuelta entera) y los clics disparan y apuntan. Esc deja de seguirlo y cada clic vuelve a intentar capturarlo.
- Velocidades: correr normal 6.5 m/s, caminar silencioso (Shift) 3 m/s, agachado 2.2 m/s. Con arma pesada (francotirador) 10 % más lento. Arranque y frenado casi instantáneos (~0.1 s), buen control en el aire.
- **Física compartida** (`shared/physics.ts`): la misma en el cliente (predicción) y en el servidor, a paso fijo de 60 Hz y determinista. Gravedad firme y salto de 1.15 m (alcanza para subir a cajas de 1 m) con 0.6 s en el aire. El salto perdona: sale hasta 0.1 s después de dejar un borde y si se aprieta hasta 0.12 s antes de tocar el piso. Mantener Espacio salta de nuevo al aterrizar.
- **Agacharse:** la caja baja a 1.2 m y los ojos a 1.05 m; no se puede volver a parar bajo un techo bajo.
- Agua: movimiento al 50 %, sin salto, Ctrl para sumergirse (sin disparar).
  - En agua honda se **flota** con los ojos justo sobre la superficie; al soltar Ctrl se vuelve a flote.
  - Desde el agua se trepa solo a una **orilla baja** (hasta 1.5 m sobre los pies: la rampa del pozo, el túnel, las bocas de desagüe, el borde de los colectores del subnivel). Para salir de los canales hay **escaleras de mano**.
- **Escaleras de mano** (torre de agua, techos de las bodegas chicas, canales, alcantarillas del subnivel): al tocarlas, W o Espacio sube y S o Ctrl baja; arriba se pasa al piso solo.
- **Daño por caída** (`fallDamage` en `shared/combat.ts`, lo aplica el servidor): nada hasta `FALL_DAMAGE_MIN_M` (4 m); de ahí sube en línea recta hasta 100 a `FALL_DEATH_M` (12 m), redondeado hacia arriba y como mucho 99 por debajo de 12 m (8 m = 50). Desde 12 m (la torre) es mortal. Caer al agua no hace daño. Morir por caída cuenta como muerte sin asesino.
- **Muerte y reaparición:** a 0 de vida mueres: estallido de triángulos del color de tus neones, la cámara se aparta del cuerpo y mira a quien te eliminó, y la pantalla dice quién fue, con qué arma, si fue headshot y cuánto falta. A los `RESPAWN_S` (3 s) reapareces con 100 de vida y solo la pistola (munición llena) en el punto de aparición más lejos de los vivos.
- **Protección al reaparecer:** `SPAWN_PROTECTION_S` (2 s) de invulnerabilidad, también al entrar a la sala; se cancela si disparas. Mientras dura, los demás te ven brillar y tú ves "PROTEGIDO" en el HUD. En modos con reaparición.
- **Sonido de pasos posicional** (3D, Web Audio con PannerNode HRTF, `client/audio/`): se oyen los pasos de los demás y de qué lado vienen, fuerte de cerca y nada más allá de `FOOTSTEP_HEAR_RADIUS_M` (35 m). Suena un paso cada 2 m por el piso (chapoteo en agua baja) y uno más fuerte al aterrizar de una caída de 0.6 m o más. Caminar con Shift, agacharse, nadar o trepar una escalera no hace ruido. Los pasos propios suenan más bajos y sin posición. Es clave en un juego tipo Counter-Strike.
- Cámara: hundimiento corto al aterrizar (según la caída) y balanceo muy suave al correr; valores en `CAMERA_FEEL` de `client/render/style.ts` (se podrá apagar en Ajustes).
- Colisión: caja AABB (0.6 × 1.8 × 0.6 m) contra la grilla de voxeles, con escalones de 1 voxel automáticos (la cámara sube suave) y pegada al piso al bajar escaleras. Las rejas, barandas y cercas son sólidas; el agua y las escaleras de mano no.
- Vida 100, sin armadura en MVP.
- Modelo: soldado low poly futurista igual para todos, con el color que elige cada jugador (docs/arte.md y docs/personajes.md). Hitbox de cabeza separada (headshot).
- **Hitboxes** (`soldierHitboxes` en `shared/hitscan.ts`): una caja por pieza del cuerpo (botas, piernas, cadera, torso, brazos y cabeza), las mismas cajas con que se arma el modelo (`SOLDIER_BODY` en `shared/constants.ts`) más 2 cm por lado, así que van apenas sobre la malla: pegar en el modelo es pegar, y entre las piernas o al lado de la cabeza no. Giran con el personaje y, agachado, se achican en altura como el modelo. Solo la cabeza cuenta como headshot.
- Reaparición: 3 segundos, siempre con la pistola inicial y munición llena.

## Armas (data-driven, shared/weapons.ts)

| Arma | Slot | Daño | Cadencia (disp/s) | Cargador | Recarga | Notas |
|---|---|---|---|---|---|---|
| Pistola | secundaria | 25 | 4 | 12 | 1.5 s | Arma inicial de todos, munición infinita en reserva |
| SMG | principal | 20 | 12 | 30 | 2.0 s | Buena corriendo |
| Rifle | principal | 30 | 9 | 30 | 2.5 s | Todoterreno |
| Escopeta | principal | 8 × 10 perdigones | 1.2 | 6 | 3.0 s | Drop |
| Francotirador | principal | 90 | 0.8 | 5 | 3.5 s | Drop, zoom |

Cada arma define además: dispersión base, dispersión al moverse, retroceso (patrón), caída de daño por distancia, multiplicador de headshot (x2.5; francotirador mata de un tiro a la cabeza). Los números de cada arma están en `docs/constantes.md`.

**Cómo se dispara (fase 3, `shared/loadout.ts` y `shared/hitscan.ts`):**
- **Hitscan:** la bala sale de los ojos hacia la mira y pega en lo primero que cruza, pared o hitbox, hasta el alcance del arma. Las paredes y el agua detienen las balas; lo recortado (rejas, barandas, rejillas, escaleras de mano) las deja pasar, igual que la vista. Bajo el agua no se dispara.
- **Cadencia:** las automáticas (SMG, rifle) disparan mientras se mantiene el clic; las semiautomáticas (pistola, escopeta, francotirador) una vez por clic, y un clic hasta 0.1 s antes de que el arma esté lista sale igual. La cadencia no depende de los FPS.
- **Dispersión:** la bala sale al azar dentro de un cono. Lo del arma (base + "bloom" de los disparos seguidos) se achica agachado y apuntando; correr y saltar suman aparte. La escopeta además reparte sus 10 perdigones en un cono propio. El azar usa una **semilla por disparo**: el servidor repite exactamente las mismas balas (cómo valida cada disparo: docs/red-y-salas.md → Cómo funciona el disparo en red).
- **Daño en red (fase 5):** el cliente dibuja enseguida la trazadora y el impacto, pero el daño a otros jugadores lo decide el servidor; el hitmarker (blanco al cuerpo, amarillo a la cabeza, rojo si mató), su sonido y el número de daño llegan con su respuesta. Los perdigones de la escopeta que pegan en el mismo jugador se suman en un golpe.
- **Retroceso por patrón:** cada disparo sube la mira (los primeros de lleno, después menos) y la mueve de lado a lado con un vaivén fijo, así se aprende a compensarlo bajando el mouse. El primer disparo sale derecho. Al dejar de disparar la mira vuelve sola.
- **Apuntar (clic derecho):** en 0.15 s el arma va a la cara, la cámara se acerca (y el mouse gira más lento en la misma proporción) y la dispersión del arma baja. El francotirador muestra el visor y solo es exacto con el visor y quieto; desde la cadera es muy impreciso.
- **Recarga:** con R, o sola al vaciar el cargador. Cambiar de arma (1, 2 o la rueda) tarda 0.35 s y corta la recarga.
- **Caída de daño:** daño completo hasta una distancia, baja en línea recta hasta un mínimo. El daño se redondea a entero.

**Muñecos de prueba (fase 3, `client/training/dummies.ts`):** blancos con la vida y las hitboxes de un jugador, en una línea de tiro por el pasillo transversal de la bodega desde el portón oeste (5, 10, 15 en movimiento, 18 agachado, 20, 35, 50 y 75 m), tres en el pasillo oscuro bajo la pasarela y dos en el sótano. Muestran el daño que reciben, se curan a los 3 s sin recibir daño y reaparecen 3 s después de morir. Son solo locales: en las salas de práctica cada uno ve los suyos (el servidor no los conoce) y no existirán en las partidas con modo.

**Inicio y reaparición:** todos empiezan **solo con la pistola**. SMG, rifle, escopeta y francotirador **solo se consiguen en el mapa**. Llevas máximo 2 armas: la pistola + 1 principal.

**Munición:** la pistola tiene reserva infinita. Un arma principal recogida trae su cargador lleno + 2 cargadores de reserva. La **caja de munición** (drop) da 2 cargadores más para el arma principal que lleves. Un arma que se suelta conserva la munición que tenía.

**Drops aleatorios (`server/loot.ts`):**
- El mapa define **puntos candidatos** (`weaponSpawnPoints`, 49 repartidos por todo el mapa, 19 en la bodega; docs/mapa.md). Valen solo los que están a `DROP_MIN_DIST_SPAWN_M` (15 m) o más de todo spawn. Al iniciar la partida el sistema **elige al azar** cuáles se activan (`DROPS_ACTIVE`, 12 a la vez) y **qué sale** en cada uno.
- Probabilidad por rareza (`LOOT_TABLE` en `shared/weapons.ts`, fácil de ajustar): SMG 35 %, Rifle 30 %, Escopeta 20 %, Francotirador 10 %, caja de munición 5 %. Límite de `MAX_SNIPERS_ON_MAP` (2) francotiradores **en el piso y en las manos** a la vez: con el límite lleno el sorteo se hace entre los demás con las mismas proporciones.
- Cuando alguien recoge algo de un punto, a los `DROP_RESPAWN_MIN_S`–`DROP_RESPAWN_MAX_S` (20–40 s, al azar) aparece **otro sorteo en otro punto al azar**: libre, distinto del que se vació, a 15 m o más de todo jugador (`DROP_MIN_DIST_PLAYER_M`) y **fuera de la vista directa** de todo jugador (ningún ojo ve el punto, a `DROP_SIGHT_HEIGHT_M` sobre el piso, a menos de la distancia de visión). Si no hay ninguno así, vuelve a probar cada `DROP_RETRY_S` (2 s).
- Se usa una **semilla aleatoria por partida** (mulberry32 de `shared/random.ts`; el servidor la escribe al crear la sala: `drops con semilla N`), así una partida se puede repetir para depurar.
- **Por rondas (Duelo y Eliminación):** al empezar cada ronda los drops del mapa se **regeneran** enteros con otra semilla (el servidor escribe `ronda N, drops con semilla S`): armas, munición, granadas y botiquines nuevos, y lo soltado al morir desaparece. Dentro de la ronda lo que se recoge **no reaparece** (`LootOptions.respawns` en `server/loot.ts`). Los que sobreviven a la ronda conservan lo que llevan; los que murieron vuelven con la pistola.
- **Al morir** sueltas tu arma principal con la munición que le quedaba, a tus pies (en el agua se va al fondo). También al salir de la sala o al cortarse la conexión. En la fase 7 se sumarán las granadas y los botiquines. Lo soltado **desaparece a los `DROPPED_WEAPON_TTL_S` (30 s)** si nadie lo recoge (parpadea los últimos 5 s) y no cuenta como punto del mapa: no hace reaparecer nada.
- **Recoger:** al pasar a menos de `PICKUP_RADIUS_M` (1.5 m) de algo:
  - un arma se recoge **sola si no tienes principal**, y se saca enseguida (con el tiempo de cambio de arma);
  - una **caja de munición** se recoge sola si tienes principal (suma `AMMO_BOX_MAGS` = 2 cargadores de esa arma a la reserva); sin principal no se puede y el HUD lo avisa;
  - si ya tienes principal, el HUD muestra **"E · CAMBIAR RIFLE POR ESCOPETA"** y **E** la cambia: tu arma queda en el piso en ese lugar, con su munición, por 30 s.
- **El servidor decide** (`room.ts`): el cliente predice la recogida (el arma pasa a la mano y el drop deja de verse sin esperar) y manda `pickup` con el `seq` del comando en que pasó; el servidor la valida en esa posición (con `PICKUP_SLACK_M` de margen) y, si otro llegó antes o ya no estaba al alcance, le manda sus armas como las tiene (`loadout`) y el drop vuelve a verse. Mensajes en docs/red-y-salas.md.
- Rareza visible: lo que hay en el piso **flota sobre una base hexagonal** con un anillo de neón del color del arma (el mismo del neón del arma; verde lima la munición), sube y baja y gira, para reconocerlo de lejos (docs/arte.md).

## Granadas

Ocho tipos, pensados para que cada uno tenga un uso táctico claro:

| Granada | Efecto | Detalle |
|---|---|---|
| **De fragmentación** | Explota a los 3 s del lanzamiento | Daño máximo 100 en el centro, baja hasta 0 a 6 m. Las paredes protegen (el servidor revisa si hay voxeles entre la explosión y el jugador). No destruye el mapa. |
| **Cegadora** | Destello blanco a los 1.5 s | Ciega hasta 3 s a quien la esté mirando, según qué tan de frente y qué tan cerca; de espaldas casi no afecta. **Si tienes puestas las gafas de visión nocturna, la ceguera dura el doble**: es el contraataque natural para quien se esconde en la oscuridad. |
| **De humo** | Nube a los 1 s | Nube de cubitos grises flotantes de ~5 m de radio durante 12 s. Bloquea la vista, **también con visión nocturna**. Los disparos sí la atraviesan. |
| **Venenosa (tipo molotov)** | Frasco que se rompe **al impactar** (sin mecha) | Al romperse derrama un **charco tóxico violeta** que se extiende por el piso (~4 m de radio, sigue la forma del suelo y baja por escalones, no sube por paredes) y burbujea soltando vapor durante 8 s. Pisar el charco aplica **Envenenado** (ver Estados alterados). Ideal para bloquear pasillos, puertas y escaleras, o sacar a alguien de un escondite. Se ve con y sin visión nocturna. Si cae en el agua, se diluye y no hace nada. |
| **De pulso (EMP)** | Pulso a los 2 s | Onda azul eléctrica de ~7 m de radio que aplica **Interferencia** a todos los que alcanza (incluido quien la lanzó si está dentro). No hace daño. Las paredes la bloquean. |
| **De sensor** | Se pega a la superficie donde cae y escanea a los 1 s | Lanza 3 pulsos de escaneo (uno por segundo) en ~10 m de radio que **atraviesan paredes**. Los jugadores alcanzados quedan **Revelados**. *Pendiente: poder destruirlo disparándole (1 tiro).* |
| **Criogénica** | Explota a los 2 s | Estallido de escarcha de ~5 m de radio que aplica **Ralentizado**, más fuerte cuanto más cerca. No hace daño. *Pendiente: en el agua congelar la superficie 6 s (para caminar encima).* |
| **Incendiaria** | Explota a los 2 s | Llamarada de ~4 m de radio que prende fuego a quien alcanza: aplica **Quemado**. El fuego del piso dura 5 s y vuelve a quemar a quien lo pise. Meterse al agua apaga el fuego. |

**Cómo se consiguen:** no se empieza con granadas. Aparecen en el mapa como drops propios (paquetes de 1 granada) en puntos aleatorios, aparte de las armas (`GRENADE_DROPS_ACTIVE`). Se puede cargar **máximo 3 granadas en total**, de cualquier combinación. Al morir se sueltan junto con el arma.

**Cómo se lanzan:**
- **PC:** tecla **G** para elegir el tipo (cicla entre las que tengas) y **mantener Q** para preparar: se ve la **trayectoria en arco** con el punto de caída y el radio de efecto. Al soltar Q se lanza. Clic derecho mientras preparas = lanzamiento corto y suave (rodando).
- **Celular (fase 12):** botón de granada junto al de disparo; mantenerlo muestra el arco, arrastrar para apuntar y soltar para lanzar; tocar el icono pequeño al lado cambia el tipo.
- Mientras preparas una granada no puedes disparar ni apuntar (el arma baja). Entre dos lanzamientos hay que esperar 0.8 s.
- El HUD muestra las granadas que llevas (una letra de su color por tipo, la elegida resaltada) y el nombre de la elegida.

**Física (`shared/grenades.ts`):** la granada es un proyectil que simula el servidor a 60 pasos por segundo (gravedad, rebotes contra los voxeles con pérdida de energía, rueda por el piso, se hunde lento en el agua y en el agua la de fragmentación hace la mitad de daño). El cliente usa el mismo código: dibuja el arco antes de lanzar, muestra la granada propia al instante y simula las de los demás desde el aviso del servidor (red-y-salas.md). Para el daño, el servidor revisa si hay voxeles entre la explosión y varios puntos del cuerpo (pies, pecho, cabeza): una pared que tapa todo protege por completo. El charco de la venenosa y el fuego de la incendiaria se calculan igual en los dos lados: avanzan por el piso desde donde cayó, bajan escalones de hasta 1 m y no suben paredes.

**Todas las granadas afectan a quien las lanza.** Si no la tiras lo bastante lejos, o te quedas en su radio, te pasa lo mismo que a los demás:
- Fragmentación: te hace daño y te aturde. Incendiaria: te quema. Venenosa: te envenena si pisas el charco. Criogénica: te ralentiza. Pulso: te deja con interferencia. Cegadora: te ciega si la estás mirando.
- Sensor: si estás dentro de su radio cuando escanea, **tú quedas revelado para los enemigos**.
- Humo: no hace daño, pero también te tapa la vista a ti.
- La trayectoria en arco que se ve al apuntar muestra el **radio de efecto** en el punto de caída, para que sepas si te va a alcanzar.
- Si mueres por tu propia granada la pantalla de muerte dice "TU PROPIA GRANADA" y cuenta como suicidio (−1 baja en los modos por puntos; en práctica libre no resta). Morir por caída o por la zona también cuenta como suicidio.

**Reglas por modo (fase 8, hechas):** en modos por equipos las granadas **no** dañan ni aplican estados a los compañeros, excepto la cegadora, que sí ciega a los aliados (como en Counter-Strike). Al que la lanza siempre le afecta. Las balas atraviesan a los compañeros (no los frenan ni les hacen daño). Lo decide el modo (`canDamage`, `canApplyStatus`).

**Visual (estilo de docs/arte.md):** granadas como prismas octogonales low poly con una franja de luz del color de su tipo que parpadea más rápido en el último segundo. Explosión = esfera de wireframe que se expande + lluvia de triángulos + onda en el piso + un destello de luz. Humo = nube de cubitos grises; venenosa = charco violeta que titila y suelta vapor; incendiaria = piso en llamas; pulso = onda azul con chispas; sensor = pulsos rojos desde el sensor pegado; criogénica = estallido de hielo y escarcha en el piso. Indicador en el HUD cuando una granada va a explotar cerca de ti (hexágono con su letra y una flecha hacia ella).

## Estados alterados

Sistema genérico en `shared/status.ts`: cada jugador tiene una lista de estados con tipo, tiempo restante y quién lo causó (para darle la baja si muere). El servidor los aplica y los envía en el snapshot; el cliente solo los muestra.

| Estado | Causa | Efecto | Duración | Se quita con botiquín |
|---|---|---|---|---|
| **Envenenado** | Charco de la venenosa | 5 de daño por segundo mientras lo pisas; al salir sigue 3 por segundo | 5 s después de salir del charco | Sí |
| **Cegado** | Granada cegadora | Pantalla blanca que se desvanece | hasta 3 s (×2 con visión nocturna) | Sí |
| **Encandilado** | Luz fuerte con gafas de visión nocturna | Pantalla blanca corta (lo calcula el cliente, fase 3) | 0.5–1 s | No (dura muy poco) |
| **Aturdido** | Explosión de fragmentación cercana que no te mata (2–8 m) | La cámara tiembla, la mira se balancea sola (más dispersión), y un zumbido apaga el sonido: no oyes pasos | 2–4 s según la distancia | Sí |
| **Interferencia** | Granada de pulso (EMP) | Pantalla con líneas de estática, se apaga la mira (y el minimapa, cuando exista), y las **gafas de visión nocturna se apagan y no se pueden encender** | 5 s | Sí |
| **Revelado** | Granada de sensor | Tu silueta se ve **a través de las paredes** para el equipo/jugador que lanzó el sensor, con un contorno rojo; tú ves un icono de "detectado" | 5 s | Sí |
| **Quemado** | Granada incendiaria | 4 de daño por segundo; deja una **estela de brasas brillantes** detrás de ti que te delata (se ve también en visión nocturna) | 4 s (se renueva si sigues en el fuego); meterte al agua lo quita al instante | Sí |
| **Ralentizado** | Granada criogénica | Te mueves al 40–60 % según la distancia, los bordes de la pantalla se escarchan y los demás ven cubitos de hielo cayendo de tu personaje. *Pendiente: saltar menos y recargar 30 % más lento* | 4 s | Sí |

- El veneno **sí puede matar**, y la baja es para quien lanzó la granada.
- Varios charcos no suman veneno: se renueva la duración, no se duplica el daño.
- Cada estado se ve en el HUD como un icono con su tiempo restante (arriba al centro), y en pantalla: veneno = bordes violetas que laten (*pendiente: una leve distorsión*); cegado = blanco que se desvanece en el último segundo; quemado = brillo naranja que titila; ralentizado = escarcha en los bordes; interferencia = estática. Los demás ven las brasas del quemado, el hielo del ralentizado y chispas verde azuladas en quien usa un botiquín.
- El servidor manda tus estados en el snapshot (`me.status`), y los que se ven desde afuera (quemado, ralentizado, revelado, curándose) como marcas del jugador (`flags`).
- Los estados distintos se combinan (puedes estar envenenado y ralentizado a la vez); el mismo estado no se acumula, solo se renueva.
- **Seguridad del Revelado:** el servidor solo envía la posición a través de paredes a quien tiene derecho a verla, nunca a todos: a quien lanzó el sensor (aunque esté lejos), o a todos los demás si quien lo lanzó quedó dentro de su radio.
- La lista está pensada para crecer después; cada estado nuevo es una entrada en `shared/status.ts`.

## Botiquines

- **Dónde:** puntos fijos del mapa (`medkitPoints`), muchos **escondidos o en lugares de riesgo**: sótano oscuro, túnel del pozo, debajo del puente, techos, fondo de contenedores, lo alto de la torre y salas del subnivel. Al empezar la partida se activa una parte al azar (`MEDKITS_ACTIVE`).
- **Cómo se ven:** caja low poly clara con una **cruz de neón verde azulada** (`#2FD3B0`) que late suave; flota sobre una base hexagonal como las armas, para reconocerla de lejos. (No usar la cruz roja: es un emblema protegido.)
- **Cómo se usan:** se recogen con E (máximo **2** guardados) y se usan con **H** (celular: botón de botiquín al lado del de granada, que aparece solo si llevas uno).
  - Usarlo toma **2 s**: el arma baja, se ve una barra de progreso y no puedes disparar ni lanzar; moverte va al 50 % (la animación del personaje, `use_medkit`, llega en la fase 13). Disparar o lanzar una granada lo cancela.
  - Si recibes un golpe (bala, explosión, caída) durante esos 2 s, se interrumpe y **no se gasta**. El daño del veneno o del fuego no lo interrumpe: así sirve para curarse de ellos.
  - No se usa si no hace falta (vida llena y sin estados que quitar).
  - Efecto: **+50 de vida** (sin pasar de 100) y **quita todos los estados alterados** que se pueden quitar (todos menos el encandilado).
- **Reaparición:** cuando alguien recoge uno, a los 45 s aparece otro en un punto al azar de la lista. En Último en pie hay más activos y no reaparecen.
- Al morir se sueltan los botiquines guardados, junto con el arma y las granadas.
- En modos por rondas (1v1, 5v5) los botiquines se regeneran al inicio de cada ronda, junto con todos los drops (ver Drops), y dentro de la ronda no reaparecen.
