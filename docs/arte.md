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
- La mira cambia de color sola según lo que hay detrás (clara sobre fondo oscuro, verde en visión nocturna) para que nunca se pierda.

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
Las zonas oscuras son rutas opcionales con ventaja (atajos o buenos ángulos), así entrar es una decisión táctica. En el mundo cyberpunk se notan mucho más: pasas de neón a negro total.

**Cómo funciona la luz:** cada voxel tiene un nivel de luz de 0 a 15, calculado al cargar el mapa propagando desde las fuentes de luz (relleno por inundación, como Minecraft), y los neones cercanos tiñen esa luz con su color. El shader multiplica el color por esa luz. En una zona oscura sin gafas solo se ven siluetas, los neones de los jugadores y los fogonazos.

**Gafas de visión nocturna (tecla V):**
- Todos los jugadores las tienen siempre (no son un drop) y las activan o apagan con la tecla **V**.
- Al activarlas (0.4 s) la pantalla pasa a **modo verde fósforo**: fondo negro, **grid verde brillante** `#39FF6A` en los bordes de los voxeles, jugadores resaltados en verde casi blanco, viñeta, grano ligero y líneas de escaneo.
- **Batería** de 20 s que se recarga sola con las gafas apagadas (barra en el HUD).
- **Contra-jugadas para equilibrar:**
  - Con gafas puestas, mirar un neón fuerte, una zona iluminada o un fogonazo de cerca te **encandila** (pantalla blanca 0.5–1 s). Hay que apagarlas al salir.
  - El visor de quien usa gafas **cambia a verde** y brilla más: te delata.
  - Los fogonazos iluminan la zona un instante para todos.
- Las gafas no cambian daño ni hitboxes. El efecto visual es del cliente, pero el estado encendido/apagado se envía al servidor para que los demás vean el visor verde.

**Mejora posterior (no MVP):** interruptores que apagan los neones de un sector del mapa durante 30 s.

## Jugadores: "soldado cyberpunk low poly con neón"
- Diseño definitivo según la imagen de referencia aprobada en `tools/blender/reference/` (detalles en docs/personajes.md).
- Armadura facetada **gris metálico medio** (referencia `borrador-2.jpg`): en el mundo nocturno separa la silueta del fondo oscuro y deja que los neones resalten. Columna vertebral de neón en la espalda.
- **Todas las luces de neón del personaje** (líneas de la armadura, visor y detalles) **cambian al color que elige el jugador**; en modos por equipos, todos llevan el color del equipo.
- Primera versión: maniquí simple procedural en código (marcador de posición). Versión final: modelo y animaciones hechos en **Blender**.
- Hitboxes: cajas invisibles de cabeza y cuerpo, independientes del modelo.

## Armas
- Low poly facetadas, metal oscuro, con **una franja de neón por arma** (el color de la franja identifica el tipo de arma, no el del jugador).
- Armas en el piso: flotan y giran sobre una base hexagonal con anillo de neón del color del arma, visibles desde lejos.

## Efectos
- Trazadoras: líneas de neón finas del color del jugador que dispara (en visión nocturna, verdes); duran 80 ms.
- Impacto en pared: chispas de triángulos y un destello en la superficie.
- Impacto en jugador: el contorno parpadea en blanco.
- Granadas: explosión como esfera de wireframe que se expande + triángulos; cegadora = pantalla blanca que se desvanece; humo = nube de cubitos grises que los neones tiñen de color; veneno = charco violeta `#9B4DFF` que se extiende por el piso como un molotov, con burbujas de cubitos y vapor, y bordes de pantalla violetas al estar envenenado. EMP = onda de anillos azul eléctrico, los neones cercanos se apagan un instante y glitches de pantalla; sensor = disco pegado que emite anillos de escaneo y siluetas rojas a través de paredes; incendiaria = llamas de triángulos naranjas y estela de brasas en quien se quema; criogénica = estallido de cristales de hielo low poly azul claro y personajes cubiertos de cubitos de hielo. Botiquines: caja clara con cruz de neón verde azulada `#2FD3B0` (detalle en docs/jugador-y-armas.md).
- **Muerte:** el soldado se fragmenta en sus triángulos, que caen y se apagan como un neón que se funde.
- **Reaparición:** la figura se "dibuja" de abajo hacia arriba con líneas de neón.
- Zona de la colina: columna de luz ámbar `#FFB400` + piso holográfico ámbar. Zona que se cierra: pared de grid roja `#FF3B3B` translúcida con glitches.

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
- Reflejos en piso mojado y agua: falsos, en el shader (sin pase de reflejo real). En preset Bajo, desactivados.
- Outline de jugadores con la técnica de "casco invertido" (inverted hull), barata y estable.
- Bloom (UnrealBloomPass) solo en presets Medio y Alto; en Bajo, los neones se ven brillantes sin bloom.
- Personajes con geometría compartida para que 24 jugadores no pesen.
