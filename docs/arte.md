# Dirección de arte: "Cyberpunk low poly"

Idea en una frase: **un complejo industrial cyberpunk de noche, todo en low poly facetado, iluminado por letreros de neón, hologramas y farolas, con zonas sin luz donde se juega con visión nocturna.** Referencias de sensación: ciudades de neón cyberpunk, arte low poly de ArtStation, ilustraciones isométricas de ciudades nocturnas, el contraste de Blade Runner pero en geometría simple. Nada de texturas realistas: geometría facetada, color plano, luz de neón y niebla.

## Prioridad número uno: que los jugadores se vean (UX)
Un mundo oscuro lleno de neones puede esconder a los jugadores entre tantas luces. Reglas para evitarlo:
- **El neón del mundo nunca compite con el de los jugadores.**
  - Los neones del escenario van en letreros, bordes de techos, hologramas y franjas **por encima de la altura de la cabeza** o lejos del suelo de combate, y su brillo tiene un tope (`ENV_EMISSIVE_MAX`).
  - Los jugadores son **la luz más brillante a la altura del combate**: sus líneas de neón y su visor tienen más intensidad que cualquier neón del escenario.
- **Contorno (outline) de 2 px en todos los jugadores**, del color de su neón, visible a cualquier distancia, más una **luz de borde** (rim light) suave que separa la silueta del fondo.
- **El mundo no es negro:** hay una luz ambiental azul violácea tenue para que las formas se lean siempre. Lo negro de verdad solo existe en las zonas oscuras.
- **Colores de equipo aptos para daltónicos:** Equipo A azul eléctrico `#1F5CFF` · Equipo B naranja `#FF5A1F`. En modos sin equipos cada jugador usa el color que eligió (docs/personajes.md). Los neones del escenario usan la **paleta del mundo** (abajo), que evita esos dos tonos exactos.
- **Profundidad:** sombreado plano por cara, niebla de color (violeta azulado) que oscurece lo lejano, y siluetas de edificios recortadas contra un cielo un poco más claro.
- **Interfaz legible:** texto claro sobre placas oscuras semitransparentes. Contraste mínimo 4.5:1.
- La mira cambia de color sola según lo que hay detrás (clara sobre fondo oscuro, oscura sobre un neón o una lámpara, verde en visión nocturna) para que nunca se pierda; siempre lleva un borde fino de contraste.

## Paleta del mundo
| Uso | Color |
|---|---|
| Cielo nocturno (degradado) | `#0B0D1F` → `#2A1745` cerca del horizonte |
| Concreto y paredes | `#1C2030`, `#262B3D`, `#30364A` |
| Metal, estanterías, contenedores | `#2B3245` con franjas de color apagado |
| Piso mojado (reflejos) | `#151826` con reflejos de los neones |
| Neón del escenario (letreros, bordes, hologramas) | magenta `#FF2BD6`, turquesa `#19F5E1`, amarillo ácido `#E6FF3B`, violeta `#8A5CFF` |
| Luz ambiental | azul violácea `#3A3F7A`, tenue |
| Niebla | violeta azulado `#1A1630` |

## El mundo (cyberpunk industrial)
- Los voxeles siguen siendo la base, pero con **sombreado facetado** y bordes biselados en el shader (no cubos lisos de Minecraft). Un **grid holográfico muy tenue** solo en algunos pisos y paredes técnicas (no en todo).
- **Bodega:** estructura de concreto y metal oscuro, estanterías con cajas que llevan pequeñas etiquetas de luz, letreros de neón inventados (nunca marcas reales) en las paredes, tubos de luz en el techo que parpadean de vez en cuando.
- **Exteriores:** farolas de luz fría, **pantallas y hologramas publicitarios** de marcas inventadas flotando sobre los techos, cables colgando entre edificios, vapor saliendo de rejillas del piso, charcos que reflejan el neón, contenedores con franjas de luz.
- **Canal y pozo:** agua oscura que refleja los neones (reflejo falso en el shader, barato). El puente con barandas de luz.
- **Torre de agua:** con un letrero de neón gigante encima que se ve desde todo el mapa (sirve para orientarse).
- **Lluvia ligera** opcional (partículas simples, apagada por defecto en móvil).
- **Bloom** sí se usa (el mundo es oscuro), solo sobre lo emisivo, con intensidad moderada para no lavar la imagen.

## Zonas oscuras y visión nocturna (mecánica)
**Dónde:** el mapa define volúmenes `darkZones` sin ninguna luz, ni ambiental ni neón. En la bodega y alrededores:
- **Sótano / cuarto frío** bajo la oficina (ruta alternativa entre spawns).
- **Pasillo debajo de la pasarela.**
- **Interior de algunos contenedores** del patio de carga.
- **Túnel de drenaje** entre el pozo y el canal.
- **Tramos del subnivel** (laberinto de drenaje): manchones de celdas sin ninguna luz, ~30 % del laberinto; el resto tiene la luz ambiental. Las escaleras de acceso tienen lámpara y letrero **SUB** en neón ácido; las alcantarillas, un marco de chapa con una luz en la esquina.
Las zonas oscuras son rutas opcionales con ventaja (atajos o buenos ángulos), así entrar es una decisión táctica. En el mundo cyberpunk se notan mucho más: pasas de neón a negro total.

**Cómo funciona la luz:** cada voxel tiene un nivel de luz de 0 a 15, calculado al cargar el mapa propagando desde las fuentes de luz (relleno por inundación, como Minecraft), y los neones cercanos tiñen esa luz con su color. El shader multiplica el color por esa luz. En una zona oscura sin gafas solo se ven siluetas, los neones de los jugadores y los fogonazos.

**Gafas de visión nocturna (tecla V):**
- Todos los jugadores las tienen siempre (no son un drop) y las activan o apagan con la tecla **V**.
- Al activarlas (0.4 s) la pantalla pasa a **modo verde fósforo**: fondo negro, **grid verde brillante** `#39FF6A` en los bordes de los voxeles, jugadores resaltados en verde casi blanco, viñeta, grano ligero y líneas de escaneo.
- **Batería** de 20 s que se recarga sola con las gafas apagadas (de vacía a llena en 30 s; barra en el HUD). Si se agota, se apagan solas; para volver a prenderlas hacen falta al menos 2 s de batería.
- **Contra-jugadas para equilibrar:**
  - Con gafas puestas, mirar un neón fuerte, una zona iluminada o un fogonazo de cerca te **encandila** (pantalla blanca 0.5–1 s). Hay que apagarlas al salir.
    Cómo se mide: unos rayos en un cono de 7° alrededor de la mira (hasta 40 m) suman el brillo de lo que tocan (neón o lámpara 1, superficie fuera de una zona oscura 0.55, aire libre 0.5, zona oscura 0). Pasado el umbral la exposición se acumula; mirando algo a pleno brillo encandila en ~0.35 s, una zona iluminada en ~1 s, y se repite mientras se siga mirando. Los fogonazos propios no encandilan (los de los demás, desde la fase 5).
  - El visor de quien usa gafas **cambia a verde** y brilla más: te delata.
  - Los fogonazos iluminan la zona un instante para todos.
- Las gafas no cambian daño ni hitboxes. El efecto visual es del cliente, pero el estado encendido/apagado se envía al servidor para que los demás vean el visor verde.
- **Cómo se dibuja:** con las gafas puestas la escena se dibuja en una textura y un pase de pantalla (`client/render/nightVision.ts`) la pasa a fósforo verde según el brillo (negro → `#39FF6A` → casi blanco), con viñeta redonda, grano, líneas de escaneo y un parpadeo al encender. El shader del mundo, con `uNv`, amplifica la luz que ya había (lo iluminado se lava a blanco), suma el **iluminador infrarrojo** de las gafas (alumbra hasta ~32 m aunque no haya ninguna luz) y dibuja el grid brillante en los bordes de los voxeles. Los personajes quedan casi blancos. Con las gafas apagadas no hay pase extra.

**Mejora posterior (no MVP):** interruptores que apagan los neones de un sector del mapa durante 30 s.

## Jugadores: "soldado cyberpunk low poly con neón"
- Diseño definitivo según la imagen de referencia aprobada en `tools/blender/reference/` (detalles en docs/personajes.md).
- Armadura facetada **gris metálico medio** (referencia `borrador-2.jpg`): en el mundo nocturno separa la silueta del fondo oscuro y deja que los neones resalten. Columna vertebral de neón en la espalda.
- **Todas las luces de neón del personaje** (líneas de la armadura, visor y detalles) **cambian al color que elige el jugador**; en modos por equipos, todos llevan el color del equipo.
- Primera versión (fase 4): maniquí procedural en código con la forma de la referencia (prismas facetados, hombreras, rodilleras, casco con visor en franja), contorno del color del jugador y animación procedural de caminar, correr, saltar y agacharse (`client/render/soldier.ts`, `SOLDIER_STYLE` en `client/render/style.ts`; detalle en docs/personajes.md). Versión final: modelo y animaciones hechos en **Blender**.
- El nombre de cada jugador flota sobre su cabeza con su color (hasta 45 m, oculto detrás de paredes), en la fuente del HUD.
- Hitboxes: una caja invisible por pieza del cuerpo, apenas más grande que el modelo (`SOLDIER_BODY` en `shared/constants.ts`). El maniquí procedural se arma con esas mismas cajas; el modelo de Blender tiene que respetar sus proporciones.

## Armas
- Low poly facetadas, metal oscuro, con **una franja de neón por arma** (el color de la franja identifica el tipo de arma, no el del jugador).
- **En primera persona** (hasta los modelos de Blender, `client/render/gunModels.ts`): cajas y perfiles en ángulo (prismas: un perfil de costado extruido, que con 4 puntas cuesta lo mismo que una caja) en cuatro tonos (metal, metal claro, casi negro y el neón del arma). Cada arma tiene un tope de triángulos, el triple de los primeros modelos de cajas (`WEAPON_STYLE.triangleBudget`: pistola 144, subfusil 252, rifle 288, escopeta 252, francotirador 324), para que sigan siendo baratas en celular.
  - Pistola: corredera con miras (la delantera de neón asoma sobre la trasera al apuntar), armazón, guardamonte y empuñadura inclinada. Subfusil y rifle: mira holográfica hueca con barra de neón y punto de mira, cargador recto o curvo, culata; el rifle con guardamanos octogonal y freno de boca. Escopeta de bombeo con portacartuchos al costado. Francotirador con visor de tres tramos, cerrojo con manija y apoyo de mejilla.
  - **Animaciones:** respiración quieto, balanceo al caminar, retraso al girar, patada del retroceso y brillo de los neones en cada disparo; la corredera de la pistola y la manija de carga del subfusil y el rifle van atrás en cada disparo (la de la pistola queda abierta con el cargador vacío); el gatillo se aprieta; la escopeta bombea y el francotirador sube la manija del cerrojo, lo lleva atrás y adelante. Al recargar el arma se inclina, el cargador sale y entra otro (la escopeta mete cartuchos de a uno) y, si estaba vacía, se arma al final.
  - Al apuntar, la línea de mira de cada arma queda justo en el centro de la pantalla.
  - El arma en primera persona tiene una luz de presentación propia (de arriba y de frente) para que se lean sus caras; baja con la luz del lugar, así que en una zona oscura casi solo se ven sus neones.
- **Armas en el piso** (fase 6, `client/render/dropModels.ts` y `client/loot/floorDrops.ts`): el mismo modelo de primera persona, un 25 % más grande, flota a 0.7 m, sube y baja y gira sobre una **base hexagonal** de metal oscuro con un **anillo de neón del color del arma** (`WEAPON_STYLE.neon`: se reconoce de lejos qué es). La **caja de munición** es una caja verde oliva con tapa, manija y una franja de neón verde lima, sobre la misma base con anillo lima. Lo que soltó un jugador parpadea sus últimos 5 s. En una zona oscura usan la luz de los personajes en la oscuridad (solo se ven los neones, como un jugador). No se dibujan a más de 150 m (la niebla ya los tapa). Medidas y colores en `DROP_STYLE` de `client/render/style.ts`.

## Efectos
- Trazadoras: líneas de neón finas del color del jugador que dispara (en visión nocturna, verdes); duran 80 ms.
- Impacto en pared: chispas de triángulos y un destello en la superficie.
- Impacto en jugador: el contorno parpadea en blanco.
- Granadas (fase 7, `client/grenades/grenadeView.ts`; colores en `GRENADE_STYLE`): prisma octogonal low poly con una franja de neón del color de su tipo (fragmentación naranja, cegadora blanca, humo gris, venenosa violeta, incendiaria roja, pulso azul, sensor rojo, criogénica celeste) que parpadea más rápido en el último segundo; en el piso flotan sobre la base hexagonal como las armas. Explosión = esfera de wireframe que se expande + lluvia de triángulos + onda en el piso + destello que ilumina el entorno; cegadora = destello blanco y pantalla blanca que se desvanece; humo = nube de cubitos grises que crece y se disipa (tapa también la visión nocturna); veneno = charco violeta que se extiende por el piso como un molotov, titila y suelta vapor, con bordes de pantalla violetas al estar envenenado; EMP = onda azul eléctrica con chispas y estática en pantalla; sensor = el sensor pegado con su luz parpadeando, pulsos rojos de wireframe y siluetas rojas a través de paredes; incendiaria = piso en llamas de triángulos naranjas y brasas en quien se quema; criogénica = estallido de cristales celestes, escarcha en el piso y cubitos de hielo en los personajes. Botiquines: caja clara con cruz de neón verde azulada `#2FD3B0` (detalle en docs/jugador-y-armas.md). *Pendiente (fase 14): que los neones cercanos se apaguen un instante con el EMP y una leve distorsión con el veneno.*
- **Muerte:** el soldado se fragmenta en sus triángulos, que caen y se apagan como un neón que se funde.
- **Reaparición:** la figura se "dibuja" de abajo hacia arriba con líneas de neón.
- **Zona de la colina (fase 9, `client/render/hillZone.ts`; números en `HILL_STYLE`):** piso holográfico con grilla de 1 m, borde marcado y una banda baja que sube del borde, más una **columna de luz** en el centro (hasta el techo si lo hay, si no 30 m) con franjas que suben como un escáner; todo aditivo y sin niebla, se ve desde lejos. Libre es ámbar `#FFB400`; controlada, del color de quien la tiene (el del equipo, o los neones del jugador); **disputada, blanca parpadeante**. Durante el aviso, la siguiente zona se ve tenue en ámbar, latiendo.
- **Zona que se cierra (fase 11, Último en pie; `client/render/zoneView.ts` y el shader del mundo; números en `ZONE_STYLE`):** una pared cilíndrica de grid roja `#FF3B3B` translúcida (aditiva, celdas de 4 m) de y = −12 m a y = 120 m, con una franja que sube como un escáner cada 2.5 s, que se desvanece hacia arriba y con la distancia (sin desaparecer: se ve de lejos hacia dónde está). El próximo círculo, como una pared blanca muy tenue. Afuera el mundo "se des-renderiza": solo quedan las líneas del grid de los voxeles en gris, parpadeando, y a lo lejos ni eso; en los ~7 m pasado el borde los bloques se apagan de a uno con un brillo rojo. En el círculo mínimo la pared vibra. Fuera del borde, la pantalla se tiñe de rojo por los bordes (docs/modos.md → Animación de la zona).

## Interfaz (HUD)
- Estilo HUD cyberpunk minimalista: líneas finas, esquinas cortadas en diagonal, fuente monoespaciada (JetBrains Mono o Share Tech Mono de Google Fonts), leve brillo en los textos importantes.
- Mira de 4 líneas finas con color adaptativo.
- Vida, munición y batería de las gafas como barras segmentadas delgadas sobre placas oscuras semitransparentes.
- Marcador (Tab): panel oscuro translúcido con desenfoque de fondo y bordes de neón.
- Menú inicial: la bodega cyberpunk de fondo con la cámara girando lento, lluvia y neones parpadeando.

## Reglas técnicas del estilo
- Todo el estilo vive en `client/render/style.ts` con **dos temas**: `night` (cyberpunk) y `nightVision` (verde sobre negro). Colores, intensidad de neones, outline, bloom, niebla, viñeta y grano se ajustan ahí sin tocar la lógica.
- Un solo shader de mundo que recibe color, nivel y tinte de luz del voxel, y un uniforme `nvMode` (0/1). Con `nvMode = 1` convierte la luminancia a verde, amplifica la luz y dibuja el grid en verde.
- Los neones del escenario son geometría emisiva simple (franjas y planos), no luces reales de Three.js: la luz que dan sale del cálculo por voxel. Así hay cientos de neones sin costo.
- La única luz dinámica son los **fogonazos**: hasta 4 luces puntuales que viven 70 ms y se suman en el shader del mundo y de los personajes (`client/render/sceneUniforms.ts`); iluminan un instante la zona, también dentro de las zonas oscuras.
- Personajes y arma en primera persona no leen la luz por voxel: reciben la luz ambiental del lugar (nada dentro de una zona oscura, donde solo se ven sus neones y la silueta) más los fogonazos (`client/render/actorMaterial.ts`). El arma en primera persona se dibuja en su propia escena encima del mundo, para que nunca atraviese las paredes.
- Reflejos en piso mojado y agua: falsos, en el shader (sin pase de reflejo real). En preset Bajo, desactivados.
- Outline de jugadores con la técnica de "casco invertido" (inverted hull), barata y estable.
- Bloom (UnrealBloomPass) solo en presets Medio y Alto; en Bajo, los neones se ven brillantes sin bloom.
- Personajes con geometría compartida para que 24 jugadores no pesen.
