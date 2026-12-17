// Los gestos y bailes del juego (docs/emotes.md → Lista inicial). Por ahora solo los usa
// Ajustes → Gestos para elegir la rueda y los favoritos; las animaciones llegan en la fase 13.

export const EMOTE_IDS = ['wave', 'thumbsUp', 'clap', 'point', 'laugh', 'danceRobot', 'danceParty', 'glitch'] as const;

export type EmoteId = (typeof EMOTE_IDS)[number];

export const EMOTES: Readonly<Record<EmoteId, { name: string }>> = {
  wave: { name: 'Saludar' },
  thumbsUp: { name: 'Pulgar arriba' },
  clap: { name: 'Aplaudir' },
  point: { name: 'Señalar' },
  laugh: { name: 'Reírse' },
  danceRobot: { name: 'Baile robot' },
  danceParty: { name: 'Baile de celebración' },
  glitch: { name: 'Error de sistema' },
};

/** Gestos en la rueda y favoritos (teclas 5 a 8). */
export const EMOTE_WHEEL_SIZE = 8;
export const EMOTE_FAVORITES = 4;
