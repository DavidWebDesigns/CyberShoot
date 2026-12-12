# Mapa

## Formato de mapas

Cada mapa es un módulo en `shared/maps/` registrado en `shared/maps/index.ts`. Cliente y servidor corren el mismo `build`, así el mapa nunca viaja por la red. **Todas las posiciones y cajas están en voxeles** (1 voxel = `VOXEL_SIZE_M`); las cajas son semiabiertas (incluyen `min`, excluyen `max`).

Lo que ya existe (fase 1):

```ts
interface MapDef {
  id: string;
  name: string;
  size: Vec3;                       // en voxeles
  groundLevel: number;              // primera capa de aire sobre el terreno plano
  build(grid: VoxelGrid): void;     // genera los voxeles por código, con semillas fijas
  lights: MapLight[];               // { pos, level 1–15, tint } luces puntuales; los bloques emisivos ya iluminan solos
  darkZones: Box3[];                // volúmenes sin ninguna luz (visión nocturna)
  water: Box3[];                    // cajas con agua (pozo y canal)
  pointsOfInterest: PointOfInterest[]; // { id, label, pos, lookAt } lugares con nombre (cámara libre; luego minimapa)
  beaconSigns: BeaconSign[];        // { text, pos, tint } letreros de neón que se ven desde todo el mapa
  spawns: SpawnPoint[];             // { pos (voxeles, a la altura de los pies), yaw (rad) } puntos de aparición
  weaponSpawnPoints: Vec3[];        // fase 6: puntos candidatos de drops (voxeles, a la altura del piso)
  medkitPoints: Vec3[];             // fase 7: puntos candidatos de botiquines (igual que los de armas)
  ffaSpawns?: SpawnPoint[];         // fase 8: aparición en Deathmatch (dentro de su área)
  teamSpawns?: [SpawnPoint[], SpawnPoint[]]; // fase 8: base de cada equipo al empezar (azul, naranja)
  playAreas?: Record<string, PlayArea>;      // fase 8: { label, boxes: Box3[] } áreas jugables por modo
  botWaypoints?: BotWaypoint[];     // fase 8: { pos, links[] } grafo por donde caminan los bots
  hillZones?: HillZone[];           // fase 9: { id, label, box } zonas de Rey de la Colina; la primera abre cada partida
  zoneCenterCandidates?: Vec3[];    // fase 11: dónde puede terminar la zona de Último en pie (voxeles, a la altura de los pies)
}
```

- Los bloques son ids de `shared/blocks.ts` (qué es opaco, recortado tipo reja, o líquido). **Los colores no están en el mapa**: cada id de bloque tiene su color, patrón y brillo en `client/render/style.ts`, y los tintes de luz (`magenta`, `turquoise`, `acid`, `violet`, `cold`) también.
- **`weaponSpawnPoints` (fase 6):** 66 puntos en el mapa 1: 49 fijos (`WEAPON_SPAWN_POINTS` en `industrialComplex.ts`) y 17 en salas del subnivel (`subWeaponPoints`), cada uno justo sobre el piso (el `y` es la primera capa de aire) y a 15 m o más de todo spawn: 19 en la bodega (pasarela, pasillo oscuro, pasillos entre estanterías, centro, oficina y sótano), la torre de agua (plataforma y base), el pozo y el túnel, el puente del canal, el puente de tuberías, el patio de contenedores, la zona de carga, las bodegas chicas (adentro y en el techo), el depósito, los caminos y 4 fuera del complejo. Los del subnivel están en una de cada 6 salas. Una prueba revisa que cada punto tenga piso, aire encima y quede al alcance de un jugador parado ahí. El servidor elige cuáles se activan (docs/jugador-y-armas.md → Drops aleatorios); los modos con área de juego reducida (fase 8) usarán solo los de su área.
- **`medkitPoints` (fase 7):** 35 puntos en el mapa 1: 23 fijos (`MEDKIT_POINTS`) y 12 en salas del subnivel (`subMedkitPoints`), muchos escondidos o en lugares de riesgo: el sótano oscuro, la pasarela y el pasillo oscuro de la bodega, el túnel de drenaje y las repisas bajo el puente, el techo de la bodega chica, lo alto de la torre de agua y entre los contenedores, la subestación y la zona de carga. Una prueba revisa que tengan piso y aire encima y que al menos 8 estén fuera de la bodega. El servidor activa `MEDKITS_ACTIVE` al azar (docs/jugador-y-armas.md → Botiquines). Las granadas no tienen puntos propios: salen en los `weaponSpawnPoints`, en un sorteo aparte del de las armas.
- **`playAreas` (fase 8):** cada área es una lista de cajas; afuera de ellas el mundo es una pared (`shared/playArea.ts`: `BoundedWorld` envuelve la grilla y devuelve el bloque `BOUNDARY` fuera del área: sólido, opaco y para las balas). La física, las balas y las granadas del cliente y del servidor usan el mundo acotado; la grilla compartida no cambia. El área del modo sale de `MODES[modo].playArea` (`shared/modes.ts`). El mapa 1 tiene `warehouse` (abajo).
- **`ffaSpawns` y `teamSpawns` (fase 8):** 13 puntos de Deathmatch dentro del núcleo de la bodega (esquinas, pasarela, pasillos, pasillo del sótano y cuarto frío) y, por equipos, la base azul al oeste y la naranja al este (los spawns de la bodega de cada lado). Una prueba revisa que estén dentro del área y con piso.
- **`botWaypoints` (fase 8):** grafo de puntos (voxeles, a la altura de los pies) con enlaces de ida y vuelta, en `shared/maps/industrial/botGraph.ts`: las columnas oeste y este, el pasillo oscuro, el pasillo sur, las escaleras y la pasarela, los pasillos entre estanterías, el centro, el norte, la oficina y el sótano. Una prueba camina cada enlace con la física del juego (ida y vuelta) dentro del área. Dentro de la oficina, dos puntos por el pasillo entre los escritorios (`O4`, `O5`) llevan a la zona de la colina de la oficina.
- **`hillZones` (fase 9, Rey de la Colina, docs/modos.md):** cada zona es una caja (voxeles) con un id y el nombre que se ve en el HUD; estás dentro si tus pies están dentro de la caja. Todas las del mapa 1 son de 8 voxeles de alto (4 m) desde su piso, en `WAREHOUSE_HILL_ZONES` (`shared/maps/industrial/warehouse.ts`):
  - `centro` **CENTRO** (x 990–1010, z 990–1010): el centro de la bodega; abre cada partida porque queda a la misma distancia de las dos bases.
  - `pasarela` **PASARELA** (x 984–1012, z 932–941, sobre la losa): el tramo central de la pasarela elevada.
  - `oficina` **OFICINA** (x 1070–1094, z 1046–1062): adentro de la oficina, entre los escritorios.
  - `estanterias-oeste` **ESTANTERÍAS OESTE** (x 936–960, z 968–980) y `estanterias-este` **ESTANTERÍAS ESTE** (x 1030–1054, z 1020–1032): pasillos entre las estanterías.
  - `pasillo-oscuro` **PASILLO OSCURO** (x 1046–1074, bajo la pasarela): en la oscuridad, con visión nocturna.
  - Las pruebas (`shared/hill.test.ts`, `server/botNav.test.ts`) revisan que sean 5–6, que estén dentro del área jugable sin pisarse, que su centro tenga piso, que cada una deje al menos 8 spawns (y 2 por base de equipo) a 10 m o más, y que los bots puedan llegar a su centro.
- **`zoneCenterCandidates` (fase 11, Último en pie, docs/modos.md):** 11 puntos del mapa 1 (`ZONE_CENTER_CANDIDATES` en `industrialComplex.ts`), todos en el piso de los caminos o de la bodega, con luz y a menos de 250 m del centro: el centro de la bodega y el camino al sur, los cruces de caminos del complejo, el patio de contenedores y los caminos que salen hacia los bordes. Al empezar cada partida el servidor elige uno al azar y el último círculo de la zona termina centrado ahí. Una prueba (`server/navGrid.test.ts`) revisa que tengan piso y aire encima, que no estén en zonas oscuras, que se puedan alcanzar desde el primer círculo y que el grafo de los bots llegue a ellos.
- **Grafo automático del mapa completo (fase 11, `server/navGrid.ts`):** los bots de los modos en la bodega usan `botWaypoints`; en Último en pie el servidor arma, una vez por mapa, un grafo con un punto cada 4 m (8 voxeles) sobre el piso de la superficie (el más bajo desde `groundLevel`, hasta 6 m más arriba: no sube a techos ni contenedores), dentro del primer círculo de la zona. Dos puntos vecinos (también en diagonal) se unen si se camina derecho de uno a otro: sin agua, sin huecos, sin escalones de más de un voxel y con lugar para el cuerpo en todo el trayecto. Se le suma `botWaypoints` (la bodega, con enlaces a los puntos cercanos) y se queda la parte conectada más grande, así todo camino que pida un bot existe. Para leer rápido la grilla, la mira columna por columna como bits. En el mapa 1: ~42 000 puntos, en ~0.6 s al crear la primera sala de Último en pie. De él salen también los **spawns al azar** de Último en pie: un punto por celda de 24 m en el anillo de 60–420 m alrededor del centro, fuera de las zonas oscuras y mirando al centro (~940 en el mapa 1).

Así, agregar un mapa nuevo = agregar un archivo. Nada más cambia.

## Mapa 1: "Complejo industrial" (bodega + exteriores)

**Tamaño: 1 km² (1000 × 1000 m).** Constante `MAP_SIZE_M = 1000` en `shared/`, fácil de cambiar.
- 1 voxel = 0.5 m → 2000 × 2000 voxeles de planta, 64 de alto (32 m).
- **Cómo hacer que funcione en navegador a ese tamaño:**
  - Grilla **dispersa por chunks** de 32³: solo se guardan los chunks que tienen algo (el aire no ocupa memoria). El terreno exterior es casi plano, así que la mayoría de chunks están vacíos.
  - El cliente solo construye y dibuja los chunks a **~200 m de distancia** (distancia de visión); más allá, niebla violeta oscura. Los chunks se generan en un **Web Worker** para no congelar el juego.
  - El servidor no envía el mapa: ambos lo generan con el mismo código y la misma semilla.
  - El servidor solo envía a cada jugador los jugadores cercanos (radio ~250 m) para ahorrar red.
- **Para que no se sienta vacío:**
  - La zona se queda quieta los **primeros 3 minutos** (tiempo para saquear armas) y después se cierra rápido.
  - Spawns repartidos en anillo alrededor del centro, no en las esquinas.
  - El límite de jugadores del modo Último en pie sube a **24** (rellenando con bots si faltan).
  - **Puntos de interés** (bodega, torre, pozo, puente, patio) cerca del centro, con terreno abierto y cobertura dispersa entre ellos (rocas de voxel, ruinas, vehículos abandonados).
  - El **subnivel** (laberinto bajo todo el mapa) y la **cuadrícula de canales** dan rutas para cruzar el mapa sin exponerse.

**Áreas jugables por modo** (`playAreas` en el mapa):
- **Último en pie (fase 11):** el complejo completo, con la zona que se cierra (sin `playArea`: el borde es la zona, no una pared). Los drops, granadas y botiquines salen solo de los puntos dentro del primer círculo (500 m del centro).
- **Deathmatch, Rey de la Colina, 5v5 y 1v1:** solo el **núcleo de la bodega** (~100 × 70 m), delimitado por paredes de grid. Así esos modos tienen ritmo rápido de Counter-Strike y no hay que esperar a encontrarse.
- **El núcleo de la bodega (`playAreas.warehouse`, fase 8):** tres cajas: la bodega del piso al techo (x 900–1100, z 930–1070), el pasillo del sótano y el cuarto frío. Quedan cerrados los portones y puertas de afuera y los pasos del sótano al laberinto del subnivel. Solo valen los puntos de drops y botiquines de adentro.
- **Paredes de grid (`client/world/playAreaWalls.ts`):** el borde no se dibuja sobre las paredes de verdad, solo donde corta un paso abierto (portones, puertas, pasillos): ahí se ve una pared de grid turquesa translúcida con una franja que sube como un escáner (`PLAY_AREA_WALL_STYLE`). Se ve hacia afuera pero no se cruza; las balas pegan en ella.

**Código del mapa 1** (`shared/maps/`): `industrialComplex.ts` arma el `MapDef`; en `industrial/` están `layout.ts` (el plano: dónde va cada cosa, en voxeles), `warehouse.ts` (la bodega), `outdoors.ts` (terreno, caminos, canales y exteriores) y `underground.ts` (el laberinto del subnivel). Orden de construcción: terreno → caminos → bodega → exteriores → subnivel. Norte = +z, este = +x; la bodega está en el centro (x 900–1100, z 930–1070).

**Capas bajo el suelo** (el suelo está en y = 12, `groundLevel`; se guardan como capas enteras, que no ocupan memoria): tierra (y 0–2), el piso mojado del subnivel (y 3), roca de concreto donde se tallan los pasillos (y 4–10) y la superficie (y 11). El agua de los canales y el pozo ocupa y 2–6; el sótano y el subnivel se caminan en y 4; el túnel del pozo, en y 7.

**Lugares del mapa:**
- **Bodega principal (el núcleo):** estanterías altas en pasillos paralelos, cajas y pallets como cobertura, oficina en una esquina, tres caminos entre los spawns (largo, medio, corto).
- **Lugares altos:**
  - Pasarela elevada dentro de la bodega con dos escaleras.
  - **Torre de agua** junto al patio de contenedores, con escalera de mano hasta la pasarela (16 m): el mejor punto de francotirador del mapa, pero muy expuesto. Sobre ella gira el letrero faro **ZETA-9**, visible desde cualquier punto para orientarse.
  - **Techos** de bodegas pequeñas, a los que se sube por escaleras exteriores o apilando cajas.
- **Lugares oscuros (visión nocturna):**
  - Sótano / cuarto frío bajo la oficina.
  - Pasillo bajo la pasarela.
  - Interior de algunos contenedores.
  - **Túnel de drenaje** que conecta el pozo con el canal.
  - Los **tramos oscuros del subnivel** (~30 % del laberinto, por manchones).
- **Pozo con agua:** pozo redondo amplio, al que se baja por una rampa o se salta. Dentro del agua:
  - Te mueves al 50 %, no puedes saltar y el sonido se oye apagado.
  - Si te sumerges con Ctrl, eres casi invisible desde arriba, pero no puedes disparar.
  - El fondo del pozo conecta con el túnel oscuro: una ruta secreta.
  - El agua es un bloque translúcido oscuro que refleja los neones, con la superficie ondulando en el shader.
- **Puente:** cruza el **canal principal**, que divide el mapa en dos de norte a sur. Además hay:
  - Un puente principal ancho y expuesto, y una pasarela angosta de tubería como alternativa.
  - Debajo del puente, una zona de sombra con cobertura.
  - Caerse al canal no mata, pero te deja lento y vulnerable.
- **Cuadrícula de canales** (`CANALS` en `layout.ts`): además del principal (20 m de ancho), cuatro canales de 12 m cruzan el mapa de punta a punta, fuera del complejo: **oeste** (x 380–404) y **este** (x 1640–1664) de norte a sur, **sur** (z 380–404) y **norte** (z 1600–1624) de este a oeste. Se cruzan con el principal y entre sí en 6 esquinas de agua.
  - Todos tienen agua de 2.5 m, paredes de concreto y **escaleras de mano cada 40 m** a cada lado.
  - Donde los cruza un camino hay un **puente a ras del suelo** con pilar al medio y barandas de neón turquesa (4 puentes); además, **pasarelas peatonales** de chapa (dos por canal, también en el principal).
  - Bajo los puentes y pasarelas queda lugar para pasar nadando.
- **Subnivel: laberinto de drenaje** (`industrial/underground.ts`), 4 m bajo todo el mapa:
  - **Laberinto:** el mapa se divide en celdas de 16 m (`SUB_CELL`). Cada celda tiene un nodo y se une a sus vecinas con pasillos de 3 m de ancho y 3 m de alto: un árbol al azar con semilla (callejones sin salida) más un 10 % de atajos que cierran vueltas. Unas 3200 celdas.
  - **Galerías colectoras:** 5 filas y 5 columnas de celdas (`SUB_COLLECTOR_LINES`) son galerías de 6 m con un **canal de agua de 2 m** en el medio (1.5 m de hondo, se cruza saltando, nadando o por las **rejas** de cada cruce) y caños en lo alto. Sirven de avenidas para orientarse.
  - **Salas:** ~1 cada 6 × 6 celdas (~100), de 12 × 12 m con cuatro pilares y cajas; la mitad con piso y paredes de panel tecnológico. Hay puntos de armas en una de cada 6 y de botiquines en una de cada 8.
  - **Oscuridad:** ~30 % de las celdas, por manchones, no tienen ninguna luz (visión nocturna); el resto tiene la luz ambiental. Las celdas con entradas siempre tienen luz.
  - **No cruza los canales** (llegan hasta el fondo): cada franja entre canales tiene su parte del laberinto (12 partes). Se pasa de una a otra nadando de una boca de desagüe a la de enfrente.
  - **Entradas y salidas:**
    - **18 escaleras de acceso** (`SUB_STAIRWELLS`): kiosco de concreto con techo, lámpara y letrero **SUB** en neón ácido; se entra por el norte y se baja hacia el sur hasta el nodo. 4 dentro del complejo y el resto repartidas por el terreno abierto, al menos una en cada franja.
    - **~25 alcantarillas**: hueco de 1 × 1 m con marco de chapa y una luz, y escalera de mano con un poste detrás. Cada 5 celdas a lo largo de los caminos, y escondidas dentro de las tres bodegas pequeñas y junto a la base de la torre de agua. Caer por una (4 m) no hace daño.
    - **~125 bocas de desagüe** en las paredes de todos los canales, a ambos lados, cada ~6 celdas: suben tres escalones y se abren justo sobre el agua (como el túnel del pozo).
    - El **túnel del pozo** se une a la galería de la fila 31 (bajo el camino principal), y el **sótano de la bodega** se une a esa galería por dos pasillos.
  - **Pendiente para los modos rápidos (fase 8):** como el sótano conecta con el laberinto, los modos que se juegan solo en la bodega tienen que cerrar esos dos pasillos.
- **Patio de contenedores** (pilas de hasta tres, algunos abiertos y oscuros por dentro), **zona de carga con camiones** junto al portón oeste (cobertura grande), tres **bodegas pequeñas** al sur, un **depósito** al este del canal, **farolas** en todos los caminos y **cerca perimetral** con aberturas para los caminos y el canal.
- **Afuera del complejo:** terreno con lomas suaves, parches de grava y cobertura dispersa (rocas, ruinas, vehículos), con caminos que llegan a los bordes. En el horizonte, la silueta de una ciudad con ventanas y neones (solo decorado).

**Puntos de armas y spawns:**
- **Spawns (fase 4):** 8 puntos dentro de la bodega, 4 junto al portón oeste (x 907, mirando al este) y 4 junto al portón este (x 1093, mirando al oeste), en z 993, 997, 1003 y 1007, sobre el piso. El servidor elige el más lejos de los demás jugadores. Una prueba revisa que cada uno quede sobre el piso y que desde ahí se pueda caminar.
- Los puntos candidatos de armas se reparten por todas las zonas, con más densidad en lugares de riesgo (torre, fondo del pozo, puente). Qué arma sale y dónde lo decide el sistema aleatorio (docs/jugador-y-armas.md).
- Paleta y estilo: ver docs/arte.md (cyberpunk low poly de noche). El agua del canal y del pozo es oscura y refleja los neones.

## Render del voxel
- **Grilla dispersa** (`shared/voxelGrid.ts`): chunks de 32³ guardados como 32 capas de 32 × 32; una capa uniforme (toda aire, toda tierra) se comparte y no ocupa memoria. El mapa completo ocupa ~42 MB de capas (~21 MB son los pasillos del subnivel, que tocan 6 capas de casi todos los chunks) y se genera en ~0.3–0.4 s; una prueba avisa si pasa de 60 MB. El subnivel suma ~30 % de triángulos (308k contra 235k desde la bodega en preset Alto).
- **Web Worker** (`client/world/meshWorker.ts`): genera el mapa, calcula la luz una vez al cargar y arma la malla de cada chunk que le pide el hilo principal. El hilo principal genera su propia copia para las colisiones del jugador (`shared/physics.ts`), igual que hará el servidor: son ~43 MB más (revisar en celular, fase 12). El hilo principal (`client/world/world.ts`) pide los chunks dentro de la distancia de visión, primero los cercanos y los de enfrente, y descarga los que quedan lejos.
- **Greedy meshing** con **una malla por chunk**: une caras iguales (mismo bloque, misma luz y oclusión en las 4 esquinas). Los bloques tipo reja (rejilla, baranda, cerca, escalera de mano) van en un grupo aparte con recorte; el agua en otra malla translúcida.
- **Shader del mundo** (`client/render/worldMaterial.ts`): color, patrón y brillo de cada bloque salen de una textura de paleta (no hay colores por vértice). Dibuja paneles, grid holográfico, nervaduras de contenedor, rejas y pantallas usando la posición en el mundo, así se ven aunque la malla esté fusionada. Flat shading por cara, reflejos falsos en el piso mojado y niebla violeta.
- **Luz por voxel** (0–15, RGB): la emiten los bloques de neón y las luces del mapa, se propaga por el aire y tiñe las superficies del color del neón. La luz ambiental es 15 en todo el mapa y 0 en las zonas oscuras, que no dejan pasar ninguna luz (negro puro sin visión nocturna). Oclusión ambiental sutil en las esquinas.
- **Más allá de la distancia de visión** solo hay niebla, salvo el **letrero faro** (`client/render/beacon.ts`, su propia niebla nunca lo tapa del todo) y la **ciudad lejana** (`client/render/skyline.ts`, un anillo de siluetas a 1.3–2.1 km del centro, un solo draw call).
- Valores de estilo (colores, niebla, luz, letrero, ciudad) en `client/render/style.ts`; detalles visuales en docs/arte.md.
