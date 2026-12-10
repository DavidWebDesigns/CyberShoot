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
}
```

- Los bloques son ids de `shared/blocks.ts` (qué es opaco, recortado tipo reja, o líquido). **Los colores no están en el mapa**: cada id de bloque tiene su color, patrón y brillo en `client/render/style.ts`, y los tintes de luz (`magenta`, `turquoise`, `acid`, `violet`, `cold`) también.
- **`weaponSpawnPoints` (fase 6):** 49 puntos en el mapa 1 (`WEAPON_SPAWN_POINTS` en `industrialComplex.ts`), cada uno justo sobre el piso (el `y` es la primera capa de aire) y a 15 m o más de todo spawn: 19 en la bodega (pasarela, pasillo oscuro, pasillos entre estanterías, centro, oficina y sótano), la torre de agua (plataforma y base), el pozo y el túnel, el puente del canal, el puente de tuberías, el patio de contenedores, la zona de carga, las bodegas chicas (adentro y en el techo), el depósito, los caminos y 4 fuera del complejo. Una prueba revisa que cada punto tenga piso, aire encima y quede al alcance de un jugador parado ahí. El servidor elige cuáles se activan (docs/jugador-y-armas.md → Drops aleatorios); los modos con área de juego reducida (fase 8) usarán solo los de su área.
- **`medkitPoints` (fase 7):** 23 puntos en el mapa 1 (`MEDKIT_POINTS`), muchos escondidos o en lugares de riesgo: el sótano oscuro, la pasarela y el pasillo oscuro de la bodega, el túnel de drenaje y las repisas bajo el puente, el techo de la bodega chica, lo alto de la torre de agua y entre los contenedores, la subestación y la zona de carga. Una prueba revisa que tengan piso y aire encima y que al menos 8 estén fuera de la bodega. El servidor activa `MEDKITS_ACTIVE` al azar (docs/jugador-y-armas.md → Botiquines). Las granadas no tienen puntos propios: salen en los `weaponSpawnPoints`, en un sorteo aparte del de las armas.
- Se agregan en su fase, cada uno en su documento: `ffaSpawns`, `botWaypoints`, `zoneCenterCandidates`, `hillZones` y `playAreas` por modo.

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

**Áreas jugables por modo** (`playAreas` en el mapa):
- **Último en pie:** el complejo completo, con la zona que se cierra.
- **Deathmatch, Rey de la Colina, 5v5 y 1v1:** solo el **núcleo de la bodega** (~100 × 70 m), delimitado por paredes de grid. Así esos modos tienen ritmo rápido de Counter-Strike y no hay que esperar a encontrarse.

**Código del mapa 1** (`shared/maps/`): `industrialComplex.ts` arma el `MapDef`; en `industrial/` están `layout.ts` (el plano: dónde va cada cosa, en voxeles), `warehouse.ts` (la bodega) y `outdoors.ts` (terreno, caminos y exteriores). Orden de construcción: terreno → caminos → bodega → exteriores. Norte = +z, este = +x; la bodega está en el centro (x 900–1100, z 930–1070). El suelo está en y = 12 (`groundLevel`): bajo él hay 12 capas para el agua (y 2–6), el sótano y el túnel.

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
- **Pozo con agua:** pozo redondo amplio, al que se baja por una rampa o se salta. Dentro del agua:
  - Te mueves al 50 %, no puedes saltar y el sonido se oye apagado.
  - Si te sumerges con Ctrl, eres casi invisible desde arriba, pero no puedes disparar.
  - El fondo del pozo conecta con el túnel oscuro: una ruta secreta.
  - El agua es un bloque translúcido oscuro que refleja los neones, con la superficie ondulando en el shader.
- **Puente:** cruza un **canal de agua** que divide el mapa en dos. Además hay:
  - Un puente principal ancho y expuesto, y una pasarela angosta de tubería como alternativa.
  - Debajo del puente, una zona de sombra con cobertura.
  - Caerse al canal no mata, pero te deja lento y vulnerable.
- **Patio de contenedores** (pilas de hasta tres, algunos abiertos y oscuros por dentro), **zona de carga con camiones** junto al portón oeste (cobertura grande), tres **bodegas pequeñas** al sur, un **depósito** al este del canal, **farolas** en todos los caminos y **cerca perimetral** con aberturas para los caminos y el canal.
- **Afuera del complejo:** terreno con lomas suaves, parches de grava y cobertura dispersa (rocas, ruinas, vehículos), con caminos que llegan a los bordes. En el horizonte, la silueta de una ciudad con ventanas y neones (solo decorado).

**Puntos de armas y spawns:**
- **Spawns (fase 4):** 8 puntos dentro de la bodega, 4 junto al portón oeste (x 907, mirando al este) y 4 junto al portón este (x 1093, mirando al oeste), en z 993, 997, 1003 y 1007, sobre el piso. El servidor elige el más lejos de los demás jugadores. Una prueba revisa que cada uno quede sobre el piso y que desde ahí se pueda caminar.
- Los puntos candidatos de armas se reparten por todas las zonas, con más densidad en lugares de riesgo (torre, fondo del pozo, puente). Qué arma sale y dónde lo decide el sistema aleatorio (docs/jugador-y-armas.md).
- Paleta y estilo: ver docs/arte.md (cyberpunk low poly de noche). El agua del canal y del pozo es oscura y refleja los neones.

## Render del voxel
- **Grilla dispersa** (`shared/voxelGrid.ts`): chunks de 32³ guardados como 32 capas de 32 × 32; una capa uniforme (toda aire, toda tierra) se comparte y no ocupa memoria. El mapa completo pesa ~43 MB.
- **Web Worker** (`client/world/meshWorker.ts`): genera el mapa, calcula la luz una vez al cargar y arma la malla de cada chunk que le pide el hilo principal. El hilo principal genera su propia copia para las colisiones del jugador (`shared/physics.ts`), igual que hará el servidor: son ~43 MB más (revisar en celular, fase 12). El hilo principal (`client/world/world.ts`) pide los chunks dentro de la distancia de visión, primero los cercanos y los de enfrente, y descarga los que quedan lejos.
- **Greedy meshing** con **una malla por chunk**: une caras iguales (mismo bloque, misma luz y oclusión en las 4 esquinas). Los bloques tipo reja (rejilla, baranda, cerca, escalera de mano) van en un grupo aparte con recorte; el agua en otra malla translúcida.
- **Shader del mundo** (`client/render/worldMaterial.ts`): color, patrón y brillo de cada bloque salen de una textura de paleta (no hay colores por vértice). Dibuja paneles, grid holográfico, nervaduras de contenedor, rejas y pantallas usando la posición en el mundo, así se ven aunque la malla esté fusionada. Flat shading por cara, reflejos falsos en el piso mojado y niebla violeta.
- **Luz por voxel** (0–15, RGB): la emiten los bloques de neón y las luces del mapa, se propaga por el aire y tiñe las superficies del color del neón. La luz ambiental es 15 en todo el mapa y 0 en las zonas oscuras, que no dejan pasar ninguna luz (negro puro sin visión nocturna). Oclusión ambiental sutil en las esquinas.
- **Más allá de la distancia de visión** solo hay niebla, salvo el **letrero faro** (`client/render/beacon.ts`, su propia niebla nunca lo tapa del todo) y la **ciudad lejana** (`client/render/skyline.ts`, un anillo de siluetas a 1.3–2.1 km del centro, un solo draw call).
- Valores de estilo (colores, niebla, luz, letrero, ciudad) en `client/render/style.ts`; detalles visuales en docs/arte.md.
