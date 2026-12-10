import type { GunTone } from './gunModels';
import type { Part } from './lowPoly';

// Modelos low poly de las granadas y del botiquín (docs/arte.md → Granadas, docs/jugador-y-armas.md
// → Botiquines), con los mismos tonos que las armas: el cuerpo de metal, piezas oscuras y la franja
// de neón del color de su tipo (GRENADE_STYLE.neon, MEDKIT_STYLE.neon). Medidas en m.

/** Polígono regular de `n` puntas y radio `r` (perfil de un prisma). */
function polygon(n: number, r: number): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    points.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return points;
}

/** Granada: cuerpo octogonal, tapa y palanca oscuras y una franja de luz al medio. La base queda en y = 0. */
export const GRENADE_PARTS: Partial<Record<GunTone, Part[]>> = {
  metal: [
    { profile: polygon(8, 0.055), depth: 0.1, axis: 'y', at: [0, 0.055, 0] },
    { profile: polygon(8, 0.04), depth: 0.02, axis: 'y', at: [0, 0.115, 0] },
  ],
  dark: [
    { size: [0.04, 0.03, 0.04], at: [0, 0.135, 0] },
    { size: [0.018, 0.085, 0.024], at: [0.052, 0.085, 0], rotDeg: [0, 0, -10] },
  ],
  neon: [{ profile: polygon(8, 0.059), depth: 0.018, axis: 'y', at: [0, 0.06, 0] }],
};

/** Botiquín: caja clara con tapa, manija y una cruz de neón arriba y en los costados largos. */
export const MEDKIT_PARTS: Partial<Record<GunTone, Part[]>> = {
  light: [{ size: [0.38, 0.18, 0.26], at: [0, 0, 0] }],
  metal: [{ size: [0.39, 0.04, 0.27], at: [0, 0.1, 0] }],
  dark: [{ size: [0.14, 0.03, 0.04], at: [0, 0.135, 0] }],
  neon: [
    { size: [0.17, 0.012, 0.05], at: [0, 0.124, 0.05] },
    { size: [0.05, 0.012, 0.13], at: [0, 0.124, 0.05] },
    { size: [0.12, 0.04, 0.012], at: [0, 0, 0.132] },
    { size: [0.04, 0.12, 0.012], at: [0, 0, 0.132] },
    { size: [0.12, 0.04, 0.012], at: [0, 0, -0.132] },
    { size: [0.04, 0.12, 0.012], at: [0, 0, -0.132] },
  ],
};
