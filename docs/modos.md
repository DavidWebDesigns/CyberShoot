# Modos de juego

Arquitectura: cada modo es una clase en `server/modes/` que implementa una interfaz común (`server/modes/gameMode.ts`). La sala (`server/room.ts`) no sabe de reglas; solo le pregunta al modo activo. Lo que el cliente necesita saber de cada modo (nombre, descripción, si es por equipos, metas, área del mapa) está en `shared/modes.ts` (`MODES`).

```ts
interface GameMode {
  readonly info: ModeInfo;                       // shared/modes.ts: id, nombre, equipos, metas, área
  readonly elapsedS: number;
  onPlayerJoin(others: ModePlayer[]): TeamId | null;   // equipo del que entra (null = sin equipos)
  onPlayerDeath(victim: ModePlayer, killer: ModePlayer | null): void;  // bajas, suicidio, puntos del equipo
  canRespawn(p: ModePlayer): boolean;
  areEnemies(a: ModePlayer, b: ModePlayer): boolean;
  canDamage(attacker: ModePlayer | null, victim: ModePlayer, cause: DamageCause): boolean;  // fuego amigo
  canApplyStatus(source: ModePlayer | null, victim: ModePlayer, status: StatusId): boolean;
  tick(dt: number): void;                        // reloj de la partida (luego zona, rondas)
  timeLeftS(): number;
  teamScores(): [number, number] | null;
  checkWinCondition(players: ModePlayer[]): MatchResult | null;
  reset(): void;                                 // partida nueva
}
```

`createMode(id)` (`server/modes/index.ts`) da la clase de cada modo. Hoy (fase 8) existen `deathmatch`, `teamDeathmatch` y `practice` (práctica libre: la misma clase sin límites, en todo el mapa, con las herramientas de prueba). Los demás se suman en su fase.

El modo se elige al crear la sala (menú inicial → modo → "Crear partida" → link para compartir). El menú recuerda el último modo elegido.

### Flujo de una partida (fase 8)
1. La sala arranca jugando apenas se crea. Quien entra a mitad de partida aparece enseguida (modos con reaparición).
2. Cada tick el modo cuenta el tiempo y la sala le pregunta si alguien ganó (`checkWinCondition`).
3. **Fin de partida:** la sala pasa a `ended`: nadie se mueve ni dispara (los comandos se confirman pero no se aplican), las granadas y los estados se detienen y todos ven la **pantalla de fin de partida** (quién ganó, el MVP con sus bajas, muertes y daño, el marcador final y la cuenta para la próxima).
4. **Reinicio automático** a los `MATCH_END_SCREEN_S` (15 s): estadísticas en cero, granadas y zonas borradas, drops nuevos (otra semilla) y todos reaparecen con la pistola (por equipos, en la base de su equipo).
- **MVP:** el de más bajas; desempate por más daño, luego menos muertes.
- El servidor manda el mensaje `match` al entrar, al empezar y al terminar, y cada vez que cambian los puntos de los equipos. El reloj lo cuenta el cliente desde el último `match`.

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
Para probar los modos sin más personas: abrir el juego con `?bots=N` (por ejemplo `http://localhost:3000/?bots=7`) y crear una partida; la sala se llena con N bots (`BOTS_MAX` = 23, nunca más que los cupos del modo menos uno). Si entra una persona y la sala está llena, sale un bot (por equipos, del equipo más grande). Una sala con solo bots se borra igual que una vacía.
- Salen en la lista y el marcador como "BOT Nombre" con un color propio. Son jugadores como cualquiera para el servidor: mandan sus comandos y disparos por el mismo camino y con la misma validación (cadencia, munición, compensación de lag).
- **Se mueven** por el grafo `botWaypoints` del mapa (A*), van por un arma si solo tienen la pistola, persiguen al enemigo que vieron (o al más cercano, `BOT_HUNT_CHANCE`) y si no, recorren el mapa. Si se traban, saltan y luego buscan otro camino.
- **Disparan con puntería imperfecta:** ven en un cono de `BOT_FOV_DEG` hasta `BOT_SIGHT_M` sin paredes en medio (cegados no ven), reaccionan en `BOT_REACTION_MIN_S`–`BOT_REACTION_MAX_S`, apuntan al pecho con un error de `BOT_AIM_ERROR_DEG` que se corrige en `BOT_AIM_SETTLE_S`, con temblor y un giro máximo, y disparan solo cuando la mira está a menos de `BOT_FIRE_CONE_DEG`. Se mueven de lado mientras pelean, recargan y cambian a la pistola si se quedan sin balas.
- No lanzan granadas ni usan botiquines (fuera del MVP: "bots inteligentes").

## Rey de la Colina (inspirado en Halo King of the Hill y CoD Hardpoint)
- Por equipos (hasta 5v5) o todos contra todos, con reaparición (5 s).
- Hay una **zona** marcada en el piso (cuadro luminoso + columna de luz visible desde lejos). Un jugador o equipo **suma 1 punto por segundo** mientras esté dentro **sin enemigos** en ella.
- Si hay enemigos de dos bandos dentro: zona **disputada**, nadie suma (se pone en color blanco parpadeante).
- **La zona rota** cada 60 s a otra posición del mapa (como el Hardpoint de CoD), con aviso 10 s antes y flecha en el HUD que apunta a la siguiente.
- Gana el primero en **150 puntos** o quien vaya ganando a los 10 min.
- HUD: barra de puntos por equipo, color de la zona según quién la controla, tiempo hasta la rotación.
- En el marcador se agrega la columna **Tiempo en la colina**.

## Duelo 1 contra 1
- Misma lógica de rondas que 5v5, pero 1 jugador por lado.
- Gana el primero en **5 rondas**. Rondas de 90 s.
- Spawns en extremos opuestos del mapa. Drops del mapa activos (pelear por el francotirador es parte del duelo).

## Eliminación 5 contra 5 (estilo Counter-Strike)
- 2 equipos de hasta 5. Se puede empezar con menos (mínimo 1 por lado).
- **Por rondas, sin reaparecer dentro de la ronda.** Gana la ronda el equipo que elimine al otro o el que tenga más vivos al acabar el tiempo (2 min).
- Gana la partida el primero en **8 rondas** (máximo 15). Cambio de lado a la mitad.
- Al inicio de cada ronda: 5 s de "congelación"; quienes murieron empiezan con pistola y se **regeneran los drops** del mapa (armas, granadas y botiquines). Los que sobreviven conservan lo que llevaban.
- Al morir: modo espectador siguiendo a un compañero vivo.
- Fuego amigo desactivado (las reglas de granadas están en docs/jugador-y-armas.md).

## Último en pie (estilo Fortnite)
- Hasta **24 jugadores** (se rellena con bots), sin equipos, **sin reaparecer**.
- Todos empiezan **solo con pistola** en spawns aleatorios repartidos por el mapa. Las armas se consiguen saqueando: este modo activa **más puntos de drop a la vez** (~20 de los `weaponSpawnPoints`), con más cajas de munición y sin reaparición de armas.
- **Zona que se cierra** (activada por defecto; se puede desactivar en las opciones de la sala). Valores exactos en docs/constantes.md:
  - Empieza como un círculo de **500 m de radio** centrado en el mapa. Las esquinas quedan fuera desde el inicio y ahí no aparece nadie.
  - **3 minutos quieta** (fase de saqueo, con cuenta regresiva en el HUD).
  - Luego, **cada 2 minutos el borde avanza 100 m** hacia adentro (se mueve durante 30 s y queda quieto 90 s, con aviso): 500 → 400 → 300 → 200 → 100 m → mínimo.
  - **Nunca se cierra a cero:** se detiene en un área mínima de **100 m²** (radio ≈ 5.6 m) y ahí el daño de afuera sigue subiendo hasta que quede uno.
  - Cada círculo nuevo queda **dentro** del anterior, y su centro se desplaza hacia un centro final elegido al azar de `zoneCenterCandidates` (nunca dentro de una pared ni de una zona oscura), así no es predecible.
  - **Daño fuera de la zona** por segundo, según la fase: 1 → 2 → 4 → 8 → 15 → 25 en el mínimo.
  - Partida completa: ≈ 13 minutos.
- Gana el **último vivo**. Pantalla final con posición ("#3 de 24"), bajas y quién te eliminó.
- Los eliminados pasan a espectador libre o siguiendo a otro jugador.

### Animación de la zona que se cierra: "el mundo se des-renderiza"

Encaja con la estética cyberpunk: lo que queda fuera de la zona se "desconecta" de la red, como si el sistema borrara esa parte del mundo. Tres capas, de la más barata a la más espectacular:

1. **Pared de escaneo:** un cilindro de grid rojo `#FF3B3B` translúcido, con líneas horizontales que suben como un escáner y un zumbido grave al acercarse. Se cruza; afuera haces daño. *(Lo mínimo, fase 11.)*
2. **El exterior pierde la textura:** todo lo que queda fuera de la zona pasa en 2 s a **wireframe** (solo las líneas del grid, sin caras), en gris y con parpadeos. Se ve claramente qué está "fuera" sin necesidad de minimapa. Se hace en el mismo shader del mundo, con un uniforme de centro y radio de la zona; no cuesta casi nada.
3. **El terreno se desintegra y cae:** en el borde que avanza, los bloques se separan en pequeños cubos que **caen al vacío girando y se apagan**, como si el mapa se borrara. Se hace en el shader (desplazamiento por vértice según la distancia al borde), no con física real, así que no afecta el rendimiento. *(Pulido opcional.)*

- **Cuenta regresiva** en el HUD antes de cada fase ("La red se desconecta en 0:15"), y un sonido de "glitch" digital cuando arranca.
- Las colisiones y el daño **no dependen de la animación**: el servidor solo usa el centro y el radio de la zona. La animación es puramente visual.
- Fase final: en el radio mínimo el borde se queda quieto vibrando.

## Marcador (scoreboard)

Se abre manteniendo **Tab**. Columnas comunes a todos los modos:

| Jugador | Bajas | Muertes | Asistencias | K/D | Daño total | Headshots | Ping |
|---|---|---|---|---|---|---|---|

(En PC el kill feed va arriba a la derecha; la ubicación exacta de cada elemento está en docs/hud-movil-ajustes.md.)

- **Hoy (fase 8):** K/D = bajas ÷ muertes (sin muertes, igual a las bajas). **Daño total** = el daño que de verdad quitaste (no cuenta el que sobra al matar). **Headshots** = bajas con disparo a la cabeza. **Ping** = el último que midió el cliente. Orden: más bajas, luego menos muertes, luego más daño. Morir por caída o por tu propia granada suma una muerte y resta una baja (en práctica libre no resta).
- En Deathmatch por equipos: agrupado por equipo (azul arriba), con las bajas del equipo en su encabezado.

- En 5v5 y 1v1: agrupado por equipo, con **rondas ganadas** arriba de cada equipo y un icono de calavera para los muertos de la ronda actual.
- En Último en pie: ordenado por bajas, con columna de **posición** y contador de "vivos restantes".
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

Necesidades del mapa por modo: `hillZones` (5–6 posiciones para la colina, en lugares variados: pasarela, oficina, patio de contenedores, pasillo central), y para Dominación más adelante `flagPoints`.
