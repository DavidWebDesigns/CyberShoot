import type { BotWaypoint } from '../mapDef';
import { G } from './layout';

// Grafo de caminos de los bots en el núcleo de la bodega (fase 8, docs/mapa.md → botWaypoints).
// Cada punto está en voxeles (pies apoyados en esa capa, centro del voxel, como los spawns) y
// cada enlace se camina en línea recta: server/bots.test.ts recorre todos los enlaces en los dos
// sentidos con la física compartida y el mismo volante que usan los bots.
//
// Columnas: oeste (x 907, junto al portón) y este (x 1092); filas por los pasillos entre las
// estanterías y por el centro; la pasarela (y G + 10) con sus dos escaleras; el pasillo oscuro;
// la oficina con su escalera al cuarto frío; y el pasillo del sótano, que sube al noroeste.

const CATWALK = G + 10;
const BASEMENT = 4;

const NODES: Record<string, readonly [number, number, number]> = {
  // Columna oeste (x 907) y columna este (x 1092), de sur a norte.
  W1: [907, G, 935],
  W2: [907, G, 947],
  W3: [907, G, 955],
  W4: [907, G, 974],
  W5: [907, G, 986],
  W6: [907, G, 1000],
  W7: [907, G, 1013],
  W8: [907, G, 1022],
  W9: [907, G, 1042],
  W10: [907, G, 1055],
  W11: [907, G, 1062],
  E1: [1092, G, 935],
  E2: [1092, G, 947],
  E3: [1092, G, 955],
  E4: [1092, G, 974],
  E5: [1092, G, 986],
  E6: [1092, G, 1000],
  E7: [1092, G, 1013],
  E8: [1092, G, 1022],
  E9: [1092, G, 1042],
  // Pasillo oscuro bajo la pasarela y sus tres puertas al pasillo sur.
  D1: [959, G, 935],
  D2: [998.5, G, 935],
  D3: [1039, G, 935],
  S1: [933, G, 947],
  S2: [959, G, 947],
  S3: [998.5, G, 947],
  S4: [1039, G, 947],
  S5: [1066, G, 947],
  // Escaleras de la pasarela (abajo y arriba) y la pasarela.
  SWb: [933, G, 942],
  SWt: [914, CATWALK, 942],
  SEb: [1066, G, 942],
  SEt: [1085, CATWALK, 942],
  K1: [914, CATWALK, 936],
  K2: [959, CATWALK, 936],
  K3: [999, CATWALK, 936],
  K4: [1039, CATWALK, 936],
  K5: [1085, CATWALK, 936],
  // Pasillos entre estanterías y filas del centro (pasillo central: x 1007 al sur, x 993 al norte).
  A1a: [958, G, 955],
  A1b: [1007, G, 955],
  A1c: [1042, G, 955],
  A2a: [958, G, 974],
  A2b: [1007, G, 974],
  A2c: [1042, G, 974],
  R1a: [958, G, 986],
  R1b: [1007, G, 986],
  R1c: [1042, G, 986],
  Ca: [958, G, 1000],
  C0: [1000, G, 1000],
  Cb: [1042, G, 1000],
  R2a: [958, G, 1013],
  R2b: [993, G, 1013],
  R2c: [1042, G, 1013],
  A3a: [958, G, 1022],
  A3b: [993, G, 1022],
  A3c: [1042, G, 1022],
  A4a: [958, G, 1042],
  A4b: [993, G, 1042],
  A4c: [1042, G, 1042],
  A4d: [1058, G, 1042],
  A4e: [1065, G, 1042],
  // Lado norte.
  N1: [958, G, 1062],
  N2: [993, G, 1062],
  N3: [1040, G, 1062],
  N4: [1058, G, 1062],
  // Oficina y su escalera al cuarto frío.
  O1: [1065, G, 1047],
  O2: [1064, G, 1058],
  O3: [1064, G, 1064],
  // Dentro de la oficina, por el pasillo entre los escritorios (zona de la colina "oficina").
  O4: [1070, G, 1053],
  O5: [1081, G, 1053],
  // Cuarto frío, pasillo del sótano y escalera del noroeste.
  B1: [1084, BASEMENT, 1064],
  B2: [1084, BASEMENT, 1060],
  B3: [1066, BASEMENT, 1060],
  B4: [1063, BASEMENT, 1055],
  B5: [1040, BASEMENT, 1053],
  B6: [1000, BASEMENT, 1053],
  B7: [950, BASEMENT, 1053],
  B8: [926, BASEMENT, 1054],
};

const LINKS: readonly (readonly [string, string])[] = [
  // Columnas.
  ...chain('W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10', 'W11'),
  ...chain('E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'),
  // Pasillo oscuro y sus puertas.
  ...chain('W1', 'D1', 'D2', 'D3', 'E1'),
  ['D1', 'S2'],
  ['D2', 'S3'],
  ['D3', 'S4'],
  // Pasillo sur, escaleras y pasarela.
  ...chain('W2', 'S1', 'S2', 'S3', 'S4', 'S5', 'E2'),
  ...chain('S1', 'SWb', 'SWt', 'K1', 'K2', 'K3', 'K4', 'K5', 'SEt', 'SEb', 'S5'),
  // Pasillos y filas, y el pasillo central que los une.
  ...chain('W3', 'A1a', 'A1b', 'A1c', 'E3'),
  ...chain('W4', 'A2a', 'A2b', 'A2c', 'E4'),
  ...chain('W5', 'R1a', 'R1b', 'R1c', 'E5'),
  ...chain('W6', 'Ca', 'C0', 'Cb', 'E6'),
  ...chain('W7', 'R2a', 'R2b', 'R2c', 'E7'),
  ...chain('W8', 'A3a', 'A3b', 'A3c', 'E8'),
  ...chain('W9', 'A4a', 'A4b', 'A4c', 'A4d', 'A4e', 'E9'),
  ...chain('W11', 'N1', 'N2', 'N3', 'N4'),
  ...chain('S3', 'A1b', 'A2b', 'R1b', 'C0', 'R2b', 'A3b', 'A4b', 'N2'),
  ['R1a', 'Ca'],
  ['Cb', 'R2c'],
  ['A4d', 'N4'],
  // Oficina, cuarto frío, sótano y vuelta por la escalera del noroeste.
  ...chain('A4e', 'O1', 'O2', 'O3', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'W10'),
  ...chain('O1', 'O4', 'O5'),
  ['O2', 'O4'],
];

function chain(...names: string[]): [string, string][] {
  return names.slice(1).map((name, i) => [names[i]!, name]);
}

/** Arma el grafo: los nombres pasan a índices y cada enlace queda en los dos puntos. */
function buildGraph(): { waypoints: BotWaypoint[]; names: string[] } {
  const names = Object.keys(NODES);
  const index = new Map(names.map((name, i) => [name, i]));
  const links = names.map(() => new Set<number>());
  for (const [a, b] of LINKS) {
    const ia = index.get(a);
    const ib = index.get(b);
    if (ia === undefined || ib === undefined) throw new Error(`Enlace de bots con un punto que no existe: ${a}–${b}`);
    links[ia]!.add(ib);
    links[ib]!.add(ia);
  }
  const waypoints = names.map((name, i) => {
    const [x, y, z] = NODES[name]!;
    return { pos: { x, y, z }, links: [...links[i]!].sort((p, q) => p - q) };
  });
  return { waypoints, names };
}

const graph = buildGraph();

export const WAREHOUSE_BOT_WAYPOINTS: readonly BotWaypoint[] = graph.waypoints;
/** Nombre de cada punto (mismo orden): para los mensajes de las pruebas. */
export const WAREHOUSE_BOT_WAYPOINT_NAMES: readonly string[] = graph.names;
