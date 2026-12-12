# Modos de juego

Arquitectura: cada modo es una clase en `server/modes/` que implementa una interfaz común (`server/modes/gameMode.ts`). La sala (`server/room.ts`) no sabe de reglas; solo le pregunta al modo activo. Lo que el cliente necesita saber de cada modo (nombre, descripción, si es por equipos, si los neones van del color del equipo, metas, área del mapa, si se gana por bajas, por puntos de la colina o por rondas, rondas máximas y duración de cada una, segundos para reaparecer) está en `shared/modes.ts` (`MODES`).

```ts
interface GameMode {
  readonly info: ModeInfo;                       // shared/modes.ts: id, nombre, equipos, metas, área, objective, respawnS
  readonly elapsedS: number;
  onPlayerJoin(others: ModePlayer[]): TeamId | null;   // equipo del que entra (null = sin equipos)
  onPlayerDeath(victim: ModePlayer, killer: ModePlayer | null): void;  // bajas, suicidio, puntos del equipo
  canRespawn(p: ModePlayer): boolean;
  areEnemies(a: ModePlayer, b: ModePlayer): boolean;
  canDamage(attacker: ModePlayer | null, victim: ModePlayer, cause: DamageCause): boolean;  // fuego amigo
  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean;
  tick(dt: number, players: ModeActor[]): ModeChanges;  // reloj, zona de la colina y rondas; dice si hay que mandar `match` o `score`, o empezar una ronda (`newRound`)
  timeLeftS(): number;                           // 0 = sin reloj de partida (por rondas, el reloj va en `round()`)
  teamScores(): [number, number] | null;         // bajas, puntos de la colina o rondas ganadas de cada equipo
  hill(): HillState | null;                      // Rey de la Colina: zona activa, siguiente y quién la controla
  spawnAllowed(x: number, z: number): boolean;   // Rey de la Colina: no reaparecer en la zona ni junto a ella
  spawnBase(team: TeamId | null): TeamId | null; // en qué base (`teamSpawns`) aparece un equipo: por rondas cambian de lado a la mitad
  round(): RoundState | null;                    // por rondas: número, fase, segundos, quién ganó la última, vivos y jugadores de cada lado, si cambiaron de lado
  royale(): RoyaleState | null;                  // Último en pie: esperando o jugando, vivos, jugadores, segundos para entrar vivo y la zona
  royaleZone(): { circle: ZoneCircle; dps: number } | null;  // Último en pie: el borde de la zona ahora y el daño por segundo afuera (la sala lo cobra)
  locked(): boolean;                             // todo congelado (por rondas: congelación y fin de ronda)
  checkWinCondition(players: ModePlayer[]): MatchResult | null;
  reset(): void;                                 // partida nueva
}
```

`ModeActor` es un `ModePlayer` con `alive` y `body` (pies en m): lo que el modo necesita para saber quién está en la zona y cuántos quedan vivos de cada lado. Lo que cambia en el mundo al empezar una ronda (llevar a todos a su base, drops nuevos, borrar granadas) lo hace la sala cuando el modo avisa `newRound`; mientras el modo dice `locked()`, la sala no aplica movimiento, saltos, disparos, granadas, botiquines ni recoger, y nadie recibe daño.

`createMode(id, map, random, options)` (`server/modes/index.ts`) da la clase de cada modo (`map` aporta las `hillZones`, y en Último en pie su tamaño y los `zoneCenterCandidates`; `random` es el generador con semilla de la sala; `options.zoneSchedule` acorta los tiempos de la zona en las pruebas). Hoy (fase 11) existen `deathmatch`, `teamDeathmatch`, `kingOfTheHill`, `teamKingOfTheHill`, `duel` y `elimination` (los dos con la clase `Rounds` de `server/modes/rounds.ts`), `lastStanding` (`server/modes/lastStanding.ts`) y `practice` (práctica libre: la clase de Deathmatch sin límites, en todo el mapa, con las herramientas de prueba).

El modo se elige al crear la sala (menú inicial → modo → "Crear partida" → link para compartir). El menú recuerda el último modo elegido.

### Flujo de una partida (fase 8)
1. La sala arranca jugando apenas se crea. Quien entra a mitad de partida aparece enseguida (modos con reaparición); por rondas, queda de espectador hasta la ronda siguiente. En Último en pie se espera a tener dos jugadores y después solo se entra vivo en los primeros 90 s.
2. Cada tick el modo cuenta el tiempo (y en Rey de la Colina, la zona y sus puntos) y la sala le pregunta si alguien ganó (`checkWinCondition`).
3. **Fin de partida:** la sala pasa a `ended`: nadie se mueve ni dispara (los comandos se confirman pero no se aplican), las granadas y los estados se detienen y todos ven la **pantalla de fin de partida** (quién ganó, el MVP con sus bajas, muertes y daño, el marcador final y la cuenta para la próxima).
4. **Reinicio automático** a los `MATCH_END_SCREEN_S` (15 s): estadísticas en cero, granadas y zonas borradas, drops nuevos (otra semilla) y todos reaparecen con la pistola (por equipos, en la base de su equipo; por rondas, empieza la ronda 1 con su congelación).
- **MVP:** el de más bajas; desempate por más daño, luego menos muertes. En Rey de la Colina, antes que todo, el de más tiempo en la colina.
- El servidor manda el mensaje `match` al entrar, al empezar y al terminar, cada vez que cambian los puntos de los equipos, en Rey de la Colina cada vez que la zona se mueve o cambia quién la controla y, por rondas, cada vez que cambia la fase de la ronda o cuántos quedan vivos de cada lado. El reloj (de la partida, de la rotación y de la ronda) lo cuenta el cliente desde el último `match`.

## Deathmatch y Deathmatch por equipos (inspirado en CoD Free-for-All / Halo Slayer)
- Hasta 12 jugadores, cada uno por su cuenta, **con reaparición** (3 s). Se juega solo en el **núcleo de la bodega** (`playAreas.warehouse`, docs/mapa.md → Áreas jugables).
- **Dónde reapareces:** al azar entre los puntos de aparición de Deathmatch (`ffaSpawns`) que quedan casi tan lejos de los enemigos vivos como el más lejano (al menos `SPAWN_FAR_FRACTION` = 75 % de esa distancia); así no es siempre el mismo punto.
- Gana el primero en **25 bajas** o el que tenga más a los 10 minutos. Si a los 10 minutos hay empate arriba, es empate.
- **Suicidio** (caída, granada propia): −1 baja (`SUICIDE_PENALTY`). En práctica libre no resta.
- Reapareces con pistola + drops aleatorios del mapa activos (solo los puntos dentro del área).
- Variante **Deathmatch por equipos** (CoD Team Deathmatch / Halo Team Slayer): misma regla, 2 equipos (**azul** y **naranja**), primero en **50 bajas del equipo**; a los 10 minutos gana el equipo con más, o empate. El suicidio también le resta 1 al equipo.
  - **Equipos:** quien entra va al equipo con menos jugadores; si son iguales, al que va perdiendo. Al empezar cada partida, cada equipo aparece en su base (`teamSpawns`: azul al oeste, naranja al este).
  - **Sin fuego amigo:** las balas atraviesan a los compañeros; las granadas no les hacen daño ni les aplican estados, salvo la cegadora, que sí ciega a los aliados. Lo propio siempre te afecta.
  - Todos los neones de un equipo van de su color (docs/arte.md); el marcador se agrupa por equipo.

### Bots de prueba (`?bots=N`, fase 8)
Para probar los modos sin más personas: abrir el juego con `?bots=N` (por ejemplo `http://localhost:3000/?bots=7`) y crear una partida; la sala se llena con N bots (`BOTS_MAX` = 23, nunca más que los cupos del modo menos uno: el Duelo con `?bots=1`, el 5v5 lleno con `?bots=9`). Si entra una persona y la sala está llena, sale un bot (por equipos, del equipo más grande). Una sala con solo bots se borra igual que una vacía.
- Salen en la lista y el marcador como "BOT Nombre" con un color propio. Son jugadores como cualquiera para el servidor: mandan sus comandos y disparos por el mismo camino y con la misma validación (cadencia, munición, compensación de lag).
- **Se mueven** por el grafo `botWaypoints` del mapa (A*), van por un arma si solo tienen la pistola, persiguen al enemigo que vieron (o al más cercano, `BOT_HUNT_CHANCE`) y si no, recorren el mapa. Si se traban, saltan y luego buscan otro camino.
- **Disparan con puntería imperfecta:** ven en un cono de `BOT_FOV_DEG` hasta `BOT_SIGHT_M` sin paredes en medio (cegados no ven), reaccionan en `BOT_REACTION_MIN_S`–`BOT_REACTION_MAX_S`, apuntan al pecho con un error de `BOT_AIM_ERROR_DEG` que se corrige en `BOT_AIM_SETTLE_S`, con temblor y un giro máximo, y disparan solo cuando la mira está a menos de `BOT_FIRE_CONE_DEG`. Se mueven de lado mientras pelean, recargan y cambian a la pistola si se quedan sin balas.
- **En Último en pie** usan el grafo automático del mapa completo (`server/navGrid.ts`, docs/mapa.md) en vez de `botWaypoints`. Buscan armas hasta `BOT_ROYALE_LOOT_RADIUS_M` (solo las que están dentro de la zona), persiguen y pasean solo dentro del próximo círculo y, si quedan fuera de él (o del borde), van a un punto al azar dentro (`BOT_ZONE_DEPTH`); si los alcanza el borde peleando, se mueven hacia el centro mientras disparan. Cuando la zona cambia rehacen el camino, cada uno en un momento distinto (`BOT_REPLAN_SPREAD_S`).
- **En Rey de la Colina** van a la zona casi siempre (`BOT_HILL_CHANCE`), la siguen cuando se mueve, una vez dentro se mueven a otro lugar de la zona y pelean sin salir de ella. Para que lleguen, el centro de cada zona tiene que verse en línea recta desde algún punto del grafo (lo revisa `server/botNav.test.ts`).
- **Por rondas** pelean como en Deathmatch por equipos; durante la congelación y el fin de ronda no piensan (se quedan quietos) y al empezar cada ronda olvidan a quién perseguían.
- No lanzan granadas ni usan botiquines (fuera del MVP: "bots inteligentes").

## Rey de la Colina (inspirado en Halo King of the Hill y CoD Hardpoint)
- Dos opciones en el menú: **Rey de la Colina** (todos contra todos) y **Rey de la Colina por equipos** (azul contra naranja, hasta 5v5). Hasta 10 jugadores (`KOTH_MAX_PLAYERS`), con reaparición a los 5 s (`KOTH_RESPAWN_S`). Se juega en el **núcleo de la bodega** (`playAreas.warehouse`). Código: `server/modes/kingOfTheHill.ts`; las reglas puras (quién está dentro, quién controla, puntos, siguiente zona) en `shared/hill.ts`.
- Hay una **zona** (una de las `hillZones` del mapa, docs/mapa.md) marcada en el piso (grilla holográfica con borde) con una **columna de luz** visible desde lejos (docs/arte.md). Estás dentro si tus pies están dentro de su caja.
- **Puntos:** un jugador (o un equipo) **suma 1 punto por segundo** (`HILL_POINTS_PER_S`) mientras esté dentro **sin enemigos**. Por equipos cuenta el tiempo que el equipo controla la zona: dos compañeros dentro no suman el doble. Los muertos no cuentan.
- **Disputada:** si hay dentro gente de dos bandos (por equipos, de los dos equipos; todos contra todos, dos jugadores o más), nadie suma y la zona se pone **blanca parpadeante**.
- **La zona rota** cada 60 s (`HILL_ROTATE_S`), como el Hardpoint de CoD. Cada partida empieza en la primera zona (`centro`, a la misma distancia de las dos bases); la **siguiente** se sortea al azar (nunca la misma que la activa) y se conoce desde antes. `HILL_WARNING_S` (10 s) antes de moverse hay **aviso** en pantalla y la siguiente zona aparece tenue en el mapa y en el HUD, con su flecha.
- **Reaparición:** nadie aparece a menos de `HILL_SPAWN_CLEAR_M` (10 m) de la zona activa ni, durante el aviso, de la siguiente (si no queda ningún punto libre, se usa cualquiera). Por equipos, cada uno en su base como en Deathmatch por equipos.
- Las **bajas** no dan puntos y el suicidio no resta. Fuego amigo como en Deathmatch por equipos.
- Gana el primero en **150 puntos** (`KOTH_SCORE_LIMIT`) o quien vaya ganando a los 10 min (`KOTH_TIME_LIMIT_S`); si hay empate arriba, es empate.
- **MVP:** el de más tiempo en la colina; desempate como en Deathmatch (bajas, daño, muertes).
- **HUD** (docs/hud-movil-ajustes.md): por equipos, barras de puntos hacia la meta; la zona del color de quien la controla; arriba al centro el nombre de la zona con una **flecha** que apunta hacia ella y la distancia, quién suma o si está disputada, cuánto falta para que se mueva y, durante el aviso, la flecha a la **siguiente**.
- En el marcador se agrega la columna **Tiempo en la colina** (los segundos en que sumaste puntos).

## Eliminación 5 contra 5 (estilo Counter-Strike)
- 2 equipos (**azul** y **naranja**) de hasta 5 (`ELIM_MAX_PLAYERS` = 10). Se puede empezar con menos (mínimo 1 por lado). Se juega en el **núcleo de la bodega** (`playAreas.warehouse`). Código: `server/modes/rounds.ts` (la clase `Rounds`, la misma del Duelo); las reglas puras son `roundOutcome` (quién gana la ronda), `matchOutcome` (quién gana la partida) y `sideSwapRound` (`shared/modes.ts`, cuándo se cambia de lado).
- **Por rondas, sin reaparecer dentro de la ronda.** Cada ronda pasa por estas fases (`RoundState.phase`, en el mensaje `match`):
  1. **Esperando** (`waiting`): mientras a un lado no le quede nadie (la sala recién creada o se fue todo un equipo) se juega libre, con reaparición a los 3 s, hasta que haya alguien en los dos lados. Lo que pase ahí no cuenta: el marcador se pone en cero al empezar la ronda 1.
  2. **Congelación** (`freeze`, `ROUND_FREEZE_S` = 5 s): todos aparecen en la base de su equipo con vida llena y sin estados. Se puede mirar alrededor, recargar y cambiar de arma, pero no caminar, saltar, disparar, lanzar granadas, usar el botiquín ni recoger, y nadie recibe daño. Sin protección al aparecer: la congelación ya deja a cada equipo en su base.
  3. **Ronda** (`live`, `ELIM_ROUND_S` = 2 min): gana la ronda el equipo que elimina al otro; al acabarse el tiempo, el que tiene más vivos. Con los mismos vivos (o si mueren los últimos de los dos lados en el mismo instante) es **empate**: cuenta como jugada y nadie la suma.
  4. **Fin de ronda** (`over`, `ROUND_END_S` = 5 s): todo quieto, como en la congelación, con el cartel de quién la ganó. Después, la siguiente ronda (o la pantalla de fin de partida).
- Gana la partida el primero en **8 rondas** (`ELIM_ROUNDS_TO_WIN`). Si se juegan las **15** (`ELIM_MAX_ROUNDS`; puede pasar con rondas empatadas), gana el que ganó más, o es empate. **MVP** como en Deathmatch (más bajas, luego daño, luego menos muertes).
- **Cambio de lado** después de la ronda 7 (`sideSwapRound`: la mitad de las rondas máximas, redondeada hacia abajo): desde la ronda 8 cada equipo aparece en la base del otro (`teamSpawns`; al principio azul al oeste y naranja al este). El cartel de la congelación lo avisa.
- **Al empezar cada ronda** (la sala, cuando el modo avisa `newRound`): se borran las granadas y sus zonas, los **drops del mapa se regeneran** con otra semilla (armas, munición, granadas y botiquines; lo soltado al morir desaparece) y, dentro de la ronda, lo que se recoge **no reaparece**. Quienes murieron (y quienes entraron durante la ronda) empiezan con la pistola; quienes sobrevivieron **conservan** lo que llevaban (armas con su munición, granadas y botiquines), con vida llena. En la ronda 1 todos empiezan de cero.
- **Quien entra a mitad de ronda** (o vuelve después de desconectarse) queda fuera, de espectador, hasta la siguiente. Va al equipo con menos jugadores; si son iguales, al que va perdiendo.
- **Al morir: modo espectador.** A los 2 s (`COMBAT_FEEL.spectator` en `client/render/style.ts`) la cámara sigue a un **compañero vivo** desde atrás y un poco arriba, mirando hacia donde él apunta y sin atravesar paredes (si no te queda ninguno, a cualquiera vivo). **Clic o espacio** pasa al siguiente. Abajo al centro dice a quién sigues.
- Las bajas no dan rondas y el suicidio no resta. **Fuego amigo desactivado** como en Deathmatch por equipos (la cegadora sí ciega a los aliados; las reglas de granadas están en docs/jugador-y-armas.md). Los neones van del color del equipo.
- **HUD** (docs/hud-movil-ajustes.md): arriba al centro las rondas ganadas de cada equipo con un punto por jugador (lleno = vivo), el reloj de la ronda y "RONDA n · GANA EL PRIMERO EN 8"; en el centro de la pantalla el cartel de la congelación ("RONDA n · EMPIEZA EN 5", "CAMBIO DE LADO", "ÚLTIMA RONDA") y el del fin de ronda ("GANASTE LA RONDA", "PERDISTE LA RONDA" o "RONDA EMPATADA", con el resultado).

## Duelo 1 contra 1
- La misma lógica de rondas que Eliminación (`server/modes/rounds.ts`), con 1 jugador por lado (`DUEL_MAX_PLAYERS` = 2), en el núcleo de la bodega.
- Gana el primero en **5 rondas** (`DUEL_ROUNDS_TO_WIN`); como mucho se juegan **9** (`DUEL_MAX_ROUNDS`). Rondas de **90 s** (`DUEL_ROUND_S`), con la misma congelación y fin de ronda. Cambio de lado después de la ronda 4.
- Cada uno aparece en una base, en extremos opuestos de la bodega (`teamSpawns`). Drops del mapa activos (pelear por el francotirador es parte del duelo), nuevos en cada ronda.
- Para el servidor son dos lados (azul y naranja), pero cada jugador **conserva el color de neón que eligió** (`teamColors: false` en `MODES`): en el HUD, el marcador y la pantalla final cada lado lleva el nombre y el color de su jugador ("GANÓ <nombre>").
- Si el rival se va, se espera a otro ("ESPERANDO UN RIVAL") jugando libre.

## Último en pie (estilo Fortnite)
- Hasta **24 jugadores** (`ROYALE_MAX_PLAYERS`), sin equipos, **sin reaparecer**. Al crear la sala desde el menú se rellena con **23 bots** (sin `?bots` en la URL; `?bots=N` pone N y `?bots=0` ninguno); si entra una persona con la sala llena, sale un bot (primero los eliminados).
- **Esperando jugadores:** con menos de `ROYALE_MIN_PLAYERS` (2) se juega libre (con reaparición y sin zona; el HUD dice "ESPERANDO JUGADORES"). Al haber dos empieza la partida: todos aparecen a la vez con la pistola, drops nuevos y corre la zona.
- **Entrar tarde:** quien entra a la sala en los primeros `ROYALE_JOIN_WINDOW_S` (90 s) de la partida aparece vivo en un spawn; después entra de espectador hasta la próxima partida.
- Todos empiezan **solo con pistola** en **spawns aleatorios** repartidos por el mapa: puntos del grafo automático del mapa (docs/mapa.md) en un anillo de 60–420 m alrededor del centro, al menos a 50 m de los demás (`ROYALE_SPAWN_GAP_M`), mirando al centro. Las armas se consiguen saqueando: este modo activa **más drops a la vez** (`ROYALE_DROPS_ACTIVE` 20 de los `weaponSpawnPoints`, con más cajas de munición: `ROYALE_LOOT_TABLE`), 10 paquetes de granadas y 15 botiquines, solo de los puntos dentro del primer círculo y **sin reaparición** (lo que se suelta al morir sí queda en el piso).
- **Zona que se cierra** (siempre activa por ahora; falta la opción de la sala para desactivarla). Valores exactos en docs/constantes.md:
  - Empieza como un círculo de **500 m de radio** centrado en el mapa. Las esquinas quedan fuera desde el inicio y ahí no aparece nadie.
  - **3 minutos quieta** (fase de saqueo, con cuenta regresiva en el HUD).
  - Luego, **cada 2 minutos el borde avanza 100 m** hacia adentro (se mueve durante 30 s y queda quieto 90 s, con aviso): 500 → 400 → 300 → 200 → 100 m → mínimo.
  - **Nunca se cierra a cero:** se detiene en un área mínima de **100 m²** (radio ≈ 5.6 m) y ahí el daño de afuera sigue subiendo hasta que quede uno.
  - Cada círculo nuevo queda **dentro** del anterior, y su centro se desplaza hacia un centro final elegido al azar de `zoneCenterCandidates` (nunca dentro de una pared ni de una zona oscura), así no es predecible.
  - **Daño fuera de la zona** por segundo, según la fase: 1 → 2 → 4 → 8 → 15 → 25 en el mínimo, donde sigue subiendo `ZONE_FINAL_DPS_PER_S` (1) por cada segundo. El servidor lo cobra cada `ZONE_DAMAGE_INTERVAL_S` (1 s) a los vivos con los pies fuera del borde (causa `zone`, sin atacante; no resta bajas).
  - Partida completa: ≈ 13 minutos como máximo (la zona llega al mínimo a los 11:30). Con 23 bots y la zona real, una partida de prueba terminó a los 9:15.
  - Código: las cuentas puras (radios, calendario, borde a medio camino, daño, círculos anidados) en `shared/zone.ts`; el modo en `server/modes/lastStanding.ts`; el daño en la sala (`server/room.ts`).
- Gana el **último vivo**. Cada uno queda en el **puesto** en que cayó (los que caen en el mismo tick lo comparten); si los últimos caen juntos, empate. MVP: el de más bajas. Pantalla final con posición ("#3 DE 24" o "¡ÚLTIMO EN PIE!"), quién ganó, tus bajas y quién te eliminó; la tabla va por puesto. El suicidio (caída, granada propia, zona) no resta bajas.
- Los eliminados pasan a **espectador siguiendo a otro jugador** (el mismo de las rondas: clic o Espacio para cambiar a quién); el servidor les manda todos los vivos aunque estén lejos. El espectador libre queda para después.

### Animación de la zona que se cierra: "el mundo se des-renderiza"

Encaja con la estética cyberpunk: lo que queda fuera de la zona se "desconecta" de la red, como si el sistema borrara esa parte del mundo. Tres capas, de la más barata a la más espectacular:

1. **Pared de escaneo** (`client/render/zoneView.ts`, hecho en la fase 11): un cilindro de grid rojo `#FF3B3B` translúcido, con una franja que sube como un escáner, que se desvanece hacia arriba y con la distancia; el próximo círculo se ve como una pared blanca tenue. Se cruza; afuera haces daño. *(Falta el zumbido grave al acercarse: fase 14.)*
2. **El exterior pierde la textura** (hecho en la fase 11, en el shader del mundo, `client/render/worldMaterial.ts`, con un uniforme de centro y radio de la zona): todo lo que queda fuera pasa a **wireframe** (solo las líneas del grid de los voxeles, sin caras), en gris y con parpadeos; a lo lejos las líneas se apagan para no hacer ruido. En una franja de ~7 m pasado el borde los bloques se apagan de a uno, con un brillo rojo, así el corte avanza "bloque por bloque". El agua de afuera también. Se ve claramente qué está "fuera" sin necesidad de minimapa.
3. **El terreno se desintegra y cae:** en el borde que avanza, los bloques se separan en pequeños cubos que **caen al vacío girando y se apagan**, como si el mapa se borrara. Se hace en el shader (desplazamiento por vértice según la distancia al borde), no con física real, así que no afecta el rendimiento. *(Pulido opcional.)*

- **Cuenta regresiva** en el HUD antes de cada fase ("LA RED SE DESCONECTA EN 0:15", que parpadea en rojo los últimos 15 s; "LA RED SE ESTÁ CERRANDO" mientras avanza), y un sonido de "glitch" digital cuando arranca (`AUDIO_STYLE.glitch`). Fuera del borde: aviso rojo con flecha hacia adentro, el daño por segundo y los metros que faltan, y la pantalla teñida de rojo; dentro pero fuera del próximo círculo, una flecha tenue hacia él (`client/hud/zoneHud.ts`).
- Las colisiones y el daño **no dependen de la animación**: el servidor solo usa el centro y el radio de la zona. La animación es puramente visual.
- Fase final: en el radio mínimo el borde se queda quieto vibrando.

## Marcador (scoreboard)

Se abre manteniendo **Tab**. Columnas comunes a todos los modos:

| Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping |
|---|---|---|---|---|---|---|---|

En Rey de la Colina va además **Tiempo en la colina** (m:ss) después del jugador.

(En PC el kill feed va arriba a la derecha; la ubicación exacta de cada elemento está en docs/hud-movil-ajustes.md.)

- **Hoy (fase 8):** K/D = bajas ÷ muertes (sin muertes, igual a las bajas). **Daño total** = el daño que de verdad quitaste (no cuenta el que sobra al matar). **Headshots** = bajas con disparo a la cabeza. **Ping** = el último que midió el cliente. Orden: más bajas, luego menos muertes, luego más daño. Morir por caída o por tu propia granada suma una muerte y resta una baja (en práctica libre, Rey de la Colina, por rondas y Último en pie no resta).
- En Deathmatch por equipos: agrupado por equipo (azul arriba), con las bajas del equipo en su encabezado.
- **Rey de la Colina (fase 9):** columna **Tiempo en la colina** (los segundos en que sumaste puntos, en m:ss); el orden es primero por ese tiempo y después como en Deathmatch. Por equipos, el encabezado de cada equipo dice sus **puntos**. La pantalla de fin de partida muestra la misma columna y el tiempo en la colina del MVP.

- **Por rondas (fase 10):** agrupado por lado, con las **rondas ganadas** en el encabezado de cada uno (en el Duelo, con el nombre y el color de cada jugador) y una **calavera** junto a los muertos de la ronda en juego. La pantalla de fin de partida dice "LLEGÓ A 8 RONDAS" (o "SE JUGARON LAS 15 RONDAS").
- **Último en pie (fase 11):** ordenado por bajas, con columna de **posición** (#3; los vivos, "—") y los vivos que quedan en el título ("MARCADOR · VIVOS 7").
- Asistencia = hacer 40+ de daño a alguien que mató otro.
- **Kill feed** (asesino, causa —arma, granada, estado, caída o zona—, víctima, icono de headshot).
- **Pantalla de fin de partida (fase 8, `client/hud/matchEnd.ts`):** VICTORIA / DERROTA / EMPATE (o "GANÓ <nombre>"), por qué terminó (llegó a la meta o se acabó el tiempo), el MVP con sus números, el marcador final (hasta 8 filas, más la tuya) y "SIGUIENTE PARTIDA EN 0:15".
- Todas las estadísticas viven en el servidor (`server/stats.ts`) y viajan en el mensaje `score`.

## Catálogo de modos (para después del MVP)

Todos se construyen sobre la misma interfaz `GameMode`. Cuando el sistema de modos existe, cada modo nuevo es un archivo pequeño.

| Modo | Inspiración | Idea central | Estado |
|---|---|---|---|
| Deathmatch | CoD FFA, Halo Slayer | Todos contra todos, reaparición, gana quien más mata | **MVP** |
| Deathmatch por equipos | CoD TDM, Halo Team Slayer | Lo mismo por equipos | **MVP** |
| Rey de la Colina | Halo KOTH, CoD Hardpoint | Controlar una zona que rota | **MVP** |
| Eliminación 5v5 | Counter-Strike | Rondas, sin reaparición dentro de la ronda | **MVP** |
| Duelo 1v1 | CS aim duels | Rondas uno contra uno | **MVP** |
| Último en pie | Fortnite, battle royale | Sin reaparición, botín, zona que se cierra | **MVP** |
| Gun Game | CoD Gun Game, CS Arms Race | Cada baja te cambia al arma siguiente; gana quien mate con la última | Siguiente (muy fácil con armas data-driven) |
| Baja confirmada | CoD Kill Confirmed | La baja solo cuenta si recoges la placa que suelta el muerto | Siguiente (reusa el sistema de drops) |
| Dominación | CoD Domination | 3 banderas (A, B, C), puntos por cada una controlada | Siguiente (reusa la lógica de zona de la colina) |
| Juggernaut | Halo Juggernaut | Un jugador con mucha vida; quien lo mata se convierte en él | Después |
| Oddball | Halo Oddball | Sostener la "calavera" suma puntos, pero solo puedes usar pistola | Después |
| Captura la bandera | Halo CTF | Robar la bandera rival y llevarla a tu base | Después (necesita mapa simétrico) |
| Buscar y destruir | CS Defuse, CoD S&D | Plantar o desactivar bomba, una vida por ronda | Después |

Necesidades del mapa por modo: `hillZones` (5–6 posiciones para la colina, en lugares variados; en el mapa 1 son 6, todas en la bodega: docs/mapa.md), y para Dominación más adelante `flagPoints`.
