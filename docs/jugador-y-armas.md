# Jugador y armas

## Jugador

- Controles en PC:

| Acción | Tecla |
|---|---|
| Moverse / saltar / agacharse / caminar silencioso | WASD / Espacio / Ctrl o C / Shift |
| Disparar / apuntar (zoom con francotirador) | Clic izquierdo / clic derecho |
| Recargar / cambiar arma | R / 1, 2 o rueda del mouse |
| Recoger | E |
| Elegir granada / preparar y lanzar | G / mantener Q y soltar |
| Usar botiquín | H |
| Visión nocturna | V |
| Rueda de gestos / gestos favoritos | mantener B / 5, 6, 7, 8 |
| Marcador / pausa y ajustes | Tab / Esc |

  Todas las teclas se pueden cambiar en Ajustes → Controles. Agacharse también va en C porque, fuera de pantalla completa, el navegador se reserva Ctrl+W (cerrar pestaña).
  Toda la entrada pasa por `client/input/` como acciones (`jump`, `crouch`, `walk`…) y ejes analógicos de movimiento, así el control táctil (fase 12) maneja al jugador igual que el teclado.
- Velocidades: correr normal 5 m/s, caminar silencioso (Shift) 2.5 m/s, agachado 2 m/s. Con arma pesada (francotirador) 10 % más lento.
- **Física compartida** (`shared/physics.ts`): la misma en el cliente (predicción) y en el servidor, a paso fijo de 60 Hz y determinista. Gravedad, salto de 1.15 m (alcanza para subir a cajas de 1 m), aceleración rápida en el suelo y poco control en el aire.
- **Agacharse:** la caja baja a 1.2 m y los ojos a 1.05 m; no se puede volver a parar bajo un techo bajo.
- Agua: movimiento al 50 %, sin salto, Ctrl para sumergirse (sin disparar).
  - En agua honda se **flota** con los ojos justo sobre la superficie; al soltar Ctrl se vuelve a flote.
  - Desde el agua se trepa solo a una **orilla baja** (hasta 1.5 m sobre los pies: la rampa del pozo, el túnel). Para salir del canal hay **escaleras de mano**.
- **Escaleras de mano** (torre de agua, techos de las bodegas chicas, canal): al tocarlas, W o Espacio sube y S o Ctrl baja; arriba se pasa al piso solo.
- **Daño por caída:** desde más de 4 m, daño creciente; desde más de 12 m (la torre) es mortal. Caer al agua no hace daño.
- **Protección al reaparecer:** 2 s de invulnerabilidad (se cancela si disparas), en modos con reaparición.
- **Sonido de pasos posicional** (3D, Web Audio con PannerNode): se oyen los pasos de los enemigos cercanos y de qué lado vienen; caminar con Shift o agachado no hace ruido. Es clave en un juego tipo Counter-Strike.
- Colisión: caja AABB (0.6 × 1.8 × 0.6 m) contra la grilla de voxeles, con escalones de 1 voxel automáticos (la cámara sube suave) y pegada al piso al bajar escaleras. Las rejas, barandas y cercas son sólidas; el agua y las escaleras de mano no.
- Vida 100, sin armadura en MVP.
- Modelo: soldado low poly futurista igual para todos, con el color que elige cada jugador (docs/arte.md y docs/personajes.md). Hitbox de cabeza separada (headshot).
- Reaparición: 3 segundos, siempre con la pistola inicial y munición llena.

## Armas (data-driven, shared/weapons.ts)

| Arma | Slot | Daño | Cadencia (disp/s) | Cargador | Recarga | Notas |
|---|---|---|---|---|---|---|
| Pistola | secundaria | 25 | 4 | 12 | 1.5 s | Arma inicial de todos, munición infinita en reserva |
| SMG | principal | 20 | 12 | 30 | 2.0 s | Buena corriendo |
| Rifle | principal | 30 | 9 | 30 | 2.5 s | Todoterreno |
| Escopeta | principal | 8 × 10 perdigones | 1.2 | 6 | 3.0 s | Drop |
| Francotirador | principal | 90 | 0.8 | 5 | 3.5 s | Drop, zoom |

Cada arma define además: dispersión base, dispersión al moverse, retroceso (patrón), caída de daño por distancia, multiplicador de headshot (x2.5; francotirador mata de un tiro a la cabeza).

**Inicio y reaparición:** todos empiezan **solo con la pistola**. SMG, rifle, escopeta y francotirador **solo se consiguen en el mapa**. Llevas máximo 2 armas: la pistola + 1 principal.

**Munición:** la pistola tiene reserva infinita. Un arma principal recogida trae su cargador lleno + 2 cargadores de reserva. La **caja de munición** (drop) da 2 cargadores más para el arma principal que lleves. Un arma que se suelta conserva la munición que tenía.

**Drops aleatorios (`server/loot.ts`):**
- El mapa define **puntos candidatos** (`weaponSpawnPoints`, 40+ repartidos por todo el mapa). Al iniciar la partida el sistema **elige al azar** cuáles se activan (~12 a la vez) y **qué arma** sale en cada uno.
- Probabilidad por rareza (tabla en `shared/weapons.ts`, fácil de ajustar): SMG 35 %, Rifle 30 %, Escopeta 20 %, Francotirador 10 %, caja de munición 5 %. Límite de 2 francotiradores en el mapa a la vez.
- Cuando alguien recoge un arma, a los 20–40 s (aleatorio) aparece **otra arma en otro punto al azar**, nunca a la vista directa de un jugador ni a menos de 15 m de un spawn.
- Se usa una **semilla aleatoria por partida** (generador con semilla en el servidor), así una partida se puede repetir para depurar.
- Al morir, el jugador suelta su arma principal, sus granadas y sus botiquines; todo desaparece a los 30 s si nadie lo recoge.
- Se recoge con E (o automáticamente si no tienes principal). Si ya tienes principal, E la cambia por la del suelo.
- Rareza visible: el anillo de la base del arma tiene un color según el arma para reconocerla de lejos.

## Granadas

Ocho tipos, pensados para que cada uno tenga un uso táctico claro:

| Granada | Efecto | Detalle |
|---|---|---|
| **De fragmentación** | Explota a los 3 s del lanzamiento | Daño máximo 100 en el centro, baja hasta 0 a 6 m. Las paredes protegen (el servidor revisa si hay voxeles entre la explosión y el jugador). No destruye el mapa. |
| **Cegadora** | Destello blanco a los 1.5 s | Ciega hasta 3 s a quien la esté mirando, según qué tan de frente y qué tan cerca; de espaldas casi no afecta. **Si tienes puestas las gafas de visión nocturna, la ceguera dura el doble**: es el contraataque natural para quien se esconde en la oscuridad. |
| **De humo** | Nube a los 1 s | Nube de cubitos grises flotantes de ~5 m de radio durante 12 s. Bloquea la vista, **también con visión nocturna**. Los disparos sí la atraviesan. |
| **Venenosa (tipo molotov)** | Frasco que se rompe **al impactar** (sin mecha) | Al romperse derrama un **charco tóxico violeta** que se extiende por el piso (~4 m de radio, sigue la forma del suelo y baja por escalones, no sube por paredes) y burbujea soltando vapor durante 8 s. Pisar el charco aplica **Envenenado** (ver Estados alterados). Ideal para bloquear pasillos, puertas y escaleras, o sacar a alguien de un escondite. Se ve con y sin visión nocturna. Si cae en el agua, se diluye y no hace nada. |
| **De pulso (EMP)** | Pulso a los 2 s | Onda azul eléctrica de ~7 m de radio que aplica **Interferencia** a todos los que alcanza (incluido quien la lanzó si está dentro). No hace daño. Las paredes la bloquean. |
| **De sensor** | Se pega a la superficie donde cae y escanea a los 1 s | Lanza 3 pulsos de escaneo (uno por segundo) en ~10 m de radio. Los enemigos alcanzados quedan **Revelados**. Se puede destruir disparándole (1 tiro). |
| **Criogénica** | Explota a los 2 s | Estallido de escarcha de ~5 m de radio que aplica **Ralentizado**, más fuerte cuanto más cerca. No hace daño. En el agua congela la superficie 6 s (se puede caminar encima). |
| **Incendiaria** | Explota a los 2 s | Llamarada de ~4 m de radio que prende fuego a quien alcanza: aplica **Quemado**. El fuego del piso dura 5 s y vuelve a quemar a quien lo pise. Meterse al agua apaga el fuego. |

**Cómo se consiguen:** no se empieza con granadas. Aparecen en el mapa como drops propios (paquetes de 1 granada) en puntos aleatorios, aparte de las armas (`GRENADE_DROPS_ACTIVE`). Se puede cargar **máximo 3 granadas en total**, de cualquier combinación. Al morir se sueltan junto con el arma.

**Cómo se lanzan:**
- **PC:** tecla **G** para elegir el tipo (cicla entre las que tengas) y **mantener Q** para preparar: se ve la **trayectoria en arco** con el punto de caída y el radio de efecto. Al soltar Q se lanza. Clic derecho mientras preparas = lanzamiento corto y suave (rodando).
- **Celular:** botón de granada junto al de disparo; mantenerlo muestra el arco, arrastrar para apuntar y soltar para lanzar; tocar el icono pequeño al lado cambia el tipo.
- Mientras preparas una granada no puedes disparar.

**Física:** la granada es un proyectil que simula el servidor (gravedad, rebotes contra los voxeles con pérdida de energía, rueda por el piso, se hunde lento en el agua y en el agua la de fragmentación hace la mitad de daño). El cliente predice la trayectoria para que se vea fluida.

**Todas las granadas afectan a quien las lanza.** Si no la tiras lo bastante lejos, o te quedas en su radio, te pasa lo mismo que a los demás:
- Fragmentación: te hace daño y te aturde. Incendiaria: te quema. Venenosa: te envenena si pisas el charco. Criogénica: te ralentiza. Pulso: te deja con interferencia. Cegadora: te ciega si la estás mirando.
- Sensor: si estás dentro de su radio cuando escanea, **tú quedas revelado para los enemigos**.
- Humo: no hace daño, pero también te tapa la vista a ti.
- La trayectoria en arco que se ve al apuntar muestra el **radio de efecto** en el punto de caída, para que sepas si te va a alcanzar.
- Si mueres por tu propia granada cuenta como suicidio (−1 baja en los modos por puntos). Morir por caída o por la zona también cuenta como suicidio.

**Reglas por modo:** en modos por equipos las granadas **no** dañan ni aplican estados a los compañeros, excepto la cegadora, que sí ciega a los aliados (como en Counter-Strike). Al que la lanza siempre le afecta.

**Visual (estilo de docs/arte.md):** granadas como poliedros low poly con una línea de luz que parpadea más rápido antes de explotar. Explosión = esfera de wireframe que se expande + lluvia de triángulos + onda en el grid del piso. Indicador en el HUD cuando una granada cae cerca de ti (icono con flecha de dirección).

## Estados alterados

Sistema genérico en `shared/status.ts`: cada jugador tiene una lista de estados con tipo, tiempo restante y quién lo causó (para darle la baja si muere). El servidor los aplica y los envía en el snapshot; el cliente solo los muestra.

| Estado | Causa | Efecto | Duración | Se quita con botiquín |
|---|---|---|---|---|
| **Envenenado** | Charco de la venenosa | 5 de daño por segundo mientras lo pisas; al salir sigue 3 por segundo | 5 s después de salir del charco | Sí |
| **Cegado** | Granada cegadora | Pantalla blanca que se desvanece | hasta 3 s (×2 con visión nocturna) | Sí |
| **Encandilado** | Luz fuerte con gafas de visión nocturna | Pantalla blanca corta | 0.5–1 s | No (dura muy poco) |
| **Aturdido** | Explosión de fragmentación cercana que no te mata (2–8 m) | La cámara tiembla, la mira se balancea sola (más dispersión), y un zumbido apaga el sonido: no oyes pasos | 2–4 s según la distancia | Sí |
| **Interferencia** | Granada de pulso (EMP) | Pantalla con glitches y líneas de estática, se apagan minimapa y mira, y las **gafas de visión nocturna se apagan y no se pueden encender** | 5 s | Sí |
| **Revelado** | Granada de sensor | Tu silueta se ve **a través de las paredes** para el equipo/jugador que lanzó el sensor, con un contorno rojo; tú ves un icono de "detectado" | 5 s | Sí |
| **Quemado** | Granada incendiaria | 4 de daño por segundo; deja una **estela de brasas brillantes** detrás de ti que te delata (se ve también en visión nocturna) | 4 s (se renueva si sigues en el fuego); meterte al agua lo quita al instante | Sí |
| **Ralentizado** | Granada criogénica | Te mueves al 50 % (60–40 % según la distancia), saltas menos y tu personaje se cubre de cubitos de hielo; recargar es 30 % más lento | 4 s | Sí |

- El veneno **sí puede matar**, y la baja es para quien lanzó la granada.
- Varios charcos no suman veneno: se renueva la duración, no se duplica el daño.
- Cada estado se ve en el HUD como un icono con su tiempo restante, y en pantalla: veneno = bordes violetas que laten y una leve distorsión; cegado = blanco.
- Los estados distintos se combinan (puedes estar envenenado y ralentizado a la vez); el mismo estado no se acumula, solo se renueva.
- **Seguridad del Revelado:** el servidor solo envía la posición a través de paredes a quien tiene derecho a verla, nunca a todos.
- La lista está pensada para crecer después; cada estado nuevo es una entrada en `shared/status.ts`.

## Botiquines

- **Dónde:** puntos fijos del mapa (`medkitPoints`), muchos **escondidos o en lugares de riesgo**: sótano oscuro, túnel del pozo, debajo del puente, techos, fondo de contenedores, lo alto de la torre. Al empezar la partida se activa una parte al azar (`MEDKITS_ACTIVE`).
- **Cómo se ven:** caja low poly clara con una **cruz de neón verde azulada** (`#2FD3B0`) que late suave; flota sobre una base hexagonal como las armas, para reconocerla de lejos. (No usar la cruz roja: es un emblema protegido.)
- **Cómo se usan:** se recogen con E (máximo **2** guardados) y se usan con **H** (celular: botón de botiquín al lado del de granada).
  - Usarlo toma **2 s** con una animación (`use_medkit`); no puedes disparar mientras tanto, y moverte va al 50 %.
  - Si recibes daño durante esos 2 s, se interrumpe y **no se gasta**.
  - Efecto: **+50 de vida** (sin pasar de 100) y **quita todos los estados alterados** que se pueden quitar (todos menos el encandilado).
- **Reaparición:** cuando alguien recoge uno, a los 45 s aparece otro en un punto al azar de la lista. En Último en pie hay más activos y no reaparecen.
- Al morir se sueltan los botiquines guardados, junto con el arma y las granadas.
- En modos por rondas (1v1, 5v5) los botiquines se regeneran al inicio de cada ronda.
