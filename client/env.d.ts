/// <reference types="vite/client" />

// Variables de compilación del cliente (Vite solo expone las que empiezan con VITE_).
interface ImportMetaEnv {
  /** Servidor del juego cuando la página se publica aparte (GitHub Pages). Vacío = el mismo host. */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
