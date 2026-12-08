# Mapa

## Formato de mapas

Cada mapa es un módulo en `shared/maps/` que exporta:

```ts
interface MapDef {
  id: string;
  name: string;
  size: { x: number; y: number; z: number };  // en voxeles
  build(grid: VoxelGrid): void;               // genera los voxeles por código
  palette: Record<number, string>;            // id de bloque → color
  spawns: { teamA: Vec3[]; teamB: Vec3[] };
  weaponSpawnPoints: Vec3[];                   // 40+ puntos candidatos repartidos por todo el mapa (el sistema elige al azar)
  ffaSpawns: Vec3[];                           // 30+ spawns repartidos para Último en pie
  botWaypoints: { pos: Vec3; links: number[] }[]; // grafo de navegación para bots
  zoneCenterCandidates: Vec3[];                // posibles centros finales de la zona
  hillZones: { center: Vec3; size: Vec3 }[];   // zonas para Rey de la Colina
  lights: { pos: Vec3; level: number }[];      // fuentes de luz para el cálculo por voxel
  darkZones: { min: Vec3; max: Vec3 }[];       // volúmenes sin luz (visión nocturna)
  medkitPoints: Vec3[];                        // 25+ puntos de botiquín, muchos escondidos
  water: { min: Vec3; max: Vec3 }[];           // pozo y canal
  playAreas: Record<ModeId, { min: Vec3; max: Vec3 }>; // área jugable por modo
}
```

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

**Lugares del mapa:**
- **Bodega principal (el núcleo):** estanterías altas en pasillos paralelos, cajas y pallets como cobertura, oficina en una esquina, tres caminos entre los spawns (largo, medio, corto).
- **Lugares altos:**
  - Pasarela elevada dentro de la bodega con dos escaleras.
  - **Torre de agua o grúa** en el patio, con escalera: el mejor punto de francotirador del mapa, pero muy expuesto.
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
  - El agua es un bloque translúcido azul claro con la superficie ondulando en el shader.
- **Puente:** cruza un **canal de agua** que divide el mapa en dos. Además hay:
  - Un puente principal ancho y expuesto, y una pasarela angosta de tubería como alternativa.
  - Debajo del puente, una zona de sombra con cobertura.
  - Caerse al canal no mata, pero te deja lento y vulnerable.
- **Patio de contenedores**, **zona de carga con camiones** (cobertura grande) y **cerca perimetral**.

**Puntos de armas y spawns:**
- Los puntos candidatos de armas se reparten por todas las zonas, con más densidad en lugares de riesgo (torre, fondo del pozo, puente). Qué arma sale y dónde lo decide el sistema aleatorio (docs/jugador-y-armas.md).
- Paleta y estilo: ver docs/arte.md (cyberpunk low poly de noche). El agua del canal y del pozo es oscura y refleja los neones.

## Render del voxel
- Mapa estático → generar **una malla por chunk (32 × 32 × 32)** con **greedy meshing**, flat shading y colores por vértice.
- Shader de grid: dibuja las líneas de cada celda voxel en las caras (usando la posición en el mundo), aunque la malla esté fusionada por greedy meshing.
- Nivel de luz por voxel (0–15) calculado al cargar el mapa; oclusión ambiental sutil; niebla violeta. Detalles en docs/arte.md.
