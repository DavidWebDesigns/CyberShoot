# Gestos y bailes (emotes)

Los jugadores pueden hacer gestos y bailes para saludar, celebrar o burlarse con humor. Es puramente visual: no cambia el combate.

## Lista inicial (8 gestos, una rueda completa)

| # | Nombre en el juego | Animación (`.glb`) | Duración | Tipo |
|---|---|---|---|---|
| 1 | Saludar | `emote_wave` | 2 s | una vez |
| 2 | Pulgar arriba | `emote_thumbs_up` | 1.5 s | una vez |
| 3 | Aplaudir | `emote_clap` | 3 s | una vez |
| 4 | Señalar ("¡tú!") | `emote_point` | 1.5 s | una vez |
| 5 | Reírse (se dobla de la risa) | `emote_laugh` | 3 s | una vez |
| 6 | Baile robot | `emote_dance_robot` | hasta 10 s | en bucle |
| 7 | Baile de celebración | `emote_dance_party` | hasta 10 s | en bucle |
| 8 | Gracioso: "error de sistema" (el soldado se traba como un glitch, sus líneas de luz parpadean y termina con un reinicio) | `emote_glitch` | 4 s | una vez |

Ideas para después: sentarse en el piso, flexiones, hacer el "muerto" falso, mirar el reloj impaciente, pose de victoria. Los bailes son originales (no copiar bailes famosos de otros juegos).

## Cómo se usan

- **Estilo de la rueda (como el menú de gestos de Fortnite):** círculo dividido en 8 porciones alrededor del centro de la pantalla, cada una con el icono y el nombre del gesto; la porción señalada se ilumina y crece un poco, y el centro muestra el nombre del gesto elegido. Fondo translúcido para no tapar el juego.
- **PC:** mantener **B** abre la rueda; mueves el mouse hacia uno y sueltas B. Atajos directos: teclas **5 a 8** para los 4 favoritos (no se usan F1–F4 porque el navegador las reserva).
- **Celular:** botón pequeño y translúcido de **gestos** arriba a la derecha (junto a ajustes, marcador y visión nocturna); al tocarlo abre la misma rueda en grande, y tocas el gesto.
- **Ajustes → Gestos:** elegir cuáles 8 van en la rueda y cuáles 4 son favoritos (cuando haya más de 8).

## Reglas

- Mientras haces un gesto, la **cámara pasa a tercera persona** (se aleja detrás del personaje) para que veas tu propio gesto. Al terminar vuelve a primera persona.
- **Moverte, disparar, recargar o recibir daño cancela el gesto** al instante. Estás expuesto mientras lo haces: es parte de la gracia.
- Espera de **3 s** entre gestos para evitar spam.
- Funcionan en todas partes: sala de espera, partida, congelación entre rondas, como espectador muerto no (el cuerpo ya no existe).
- **Pantalla final:** el ganador y el MVP aparecen en un podio y hacen un gesto automático de celebración; los demás jugadores pueden hacer gestos mientras tanto.
- Los gestos de los demás se ven en tu pantalla con su animación; si el personaje está lejos (más de 60 m), no se muestra para ahorrar rendimiento.

## Técnico

- Mensaje cliente → servidor `emote {id}`; el servidor valida la espera y que el jugador esté vivo, y lo reenvía en el snapshot (`players[].emote {id, startTick}`). El servidor cancela el gesto si el jugador se mueve o dispara.
- Las animaciones de gestos son de cuerpo completo y **reemplazan** temporalmente la mezcla de piernas y brazos; al terminar se vuelve suave (0.2 s) a la animación normal.
- Durante el gesto el arma se guarda en la espalda (se oculta) y reaparece al terminar.
- Las líneas de luz y el visor pueden animarse por código durante ciertos gestos (por ejemplo, parpadeo en `emote_glitch`, pulso al ritmo en los bailes).
- Sonido corto opcional por gesto (aplausos, risa digital, música breve en los bailes) generado con Web Audio, bajo y solo audible cerca.
- Mientras no exista el modelo de Blender, el maniquí procedural puede hacer versiones simples (saludar = brazo arriba y abajo) para probar la rueda y la red.
