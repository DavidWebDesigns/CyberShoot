// Tipos de bloque del mundo voxel. Aquí vive solo lo físico, que usan cliente y servidor
// (si tapa la vista, si es líquido...). Colores, patrones y luz de cada bloque viven en
// client/render/style.ts: el servidor no necesita saber de qué color es nada.

export const Block = {
  AIR: 0,
  // Suelos
  DIRT: 1,
  GRAVEL: 2,
  ASPHALT: 3,
  ROAD_LINE: 4,
  FLOOR_WET: 5,
  TECH_FLOOR: 6,
  // Concreto y estructura
  CONCRETE_DARK: 7,
  CONCRETE_MID: 8,
  CONCRETE_LIGHT: 9,
  TECH_WALL: 10,
  ROOF: 11,
  METAL: 12,
  METAL_PLATE: 13,
  PIPE: 14,
  TANK: 15,
  // Carga y cobertura
  SHELF: 16,
  CRATE: 17,
  CRATE_DARK: 18,
  PALLET: 19,
  CONTAINER_RUST: 20,
  CONTAINER_TEAL: 21,
  CONTAINER_OCHRE: 22,
  CONTAINER_SLATE: 23,
  VEHICLE: 24,
  VEHICLE_DARK: 25,
  ROCK: 26,
  RUBBLE: 27,
  // Recortados (se ve a través de ellos)
  FENCE: 28,
  GRATE: 29,
  RAILING: 30,
  LADDER: 31,
  // Líquido
  WATER: 32,
  // Emisivos (neones y lámparas del escenario)
  NEON_MAGENTA: 40,
  NEON_TURQUOISE: 41,
  NEON_ACID: 42,
  NEON_VIOLET: 43,
  LAMP_COLD: 44,
  LABEL_LIGHT: 45,
  SCREEN: 46,
  // Borde del área jugable de un modo (shared/playArea.ts): nunca se guarda en la grilla, lo
  // devuelve el mundo acotado fuera del área. Choca y detiene las balas como una pared.
  BOUNDARY: 47,
} as const;

export type BlockId = (typeof Block)[keyof typeof Block];

/** Tamaño de las tablas indexadas por id de bloque. */
export const BLOCK_TABLE_SIZE = 64;

/** Cómo se dibuja un bloque. */
export const RenderKind = {
  NONE: 0,
  /** Cubo opaco: tapa la vista y la luz. */
  OPAQUE: 1,
  /** Cubo con huecos (rejas, barandas, escaleras de mano): deja pasar vista y luz. */
  CUTOUT: 2,
  /** Agua: translúcida, se dibuja aparte. */
  LIQUID: 3,
} as const;

const CUTOUT_BLOCKS: readonly number[] = [Block.FENCE, Block.GRATE, Block.RAILING, Block.LADDER];

/** RenderKind de cada id de bloque. */
export const BLOCK_RENDER_KIND = new Uint8Array(BLOCK_TABLE_SIZE);
/** 1 si el bloque tapa la vista y la luz (cubo opaco). */
export const BLOCK_OPAQUE = new Uint8Array(BLOCK_TABLE_SIZE);
/** 1 si el bloque es líquido (agua). */
export const BLOCK_LIQUID = new Uint8Array(BLOCK_TABLE_SIZE);
/** 1 si el jugador choca con el bloque (todo menos aire, agua y escaleras de mano). */
export const BLOCK_SOLID = new Uint8Array(BLOCK_TABLE_SIZE);
/**
 * 1 si detiene las balas: los cubos opacos y el agua. Lo recortado (rejas, barandas, rejillas,
 * escaleras de mano) deja pasar las balas igual que la vista: si lo ves, le puedes dar.
 */
export const BLOCK_STOPS_BULLETS = new Uint8Array(BLOCK_TABLE_SIZE);

for (const id of Object.values(Block)) {
  if (id === Block.AIR) continue;
  if (id !== Block.WATER && id !== Block.LADDER) BLOCK_SOLID[id] = 1;
  if (id === Block.WATER) {
    BLOCK_RENDER_KIND[id] = RenderKind.LIQUID;
    BLOCK_LIQUID[id] = 1;
    BLOCK_STOPS_BULLETS[id] = 1;
  } else if (CUTOUT_BLOCKS.includes(id)) {
    BLOCK_RENDER_KIND[id] = RenderKind.CUTOUT;
  } else {
    BLOCK_RENDER_KIND[id] = RenderKind.OPAQUE;
    BLOCK_OPAQUE[id] = 1;
    BLOCK_STOPS_BULLETS[id] = 1;
  }
}
