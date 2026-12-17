// Pausa (docs/hud-movil-ajustes.md → Pausa): Esc en PC, el engranaje en móvil. El juego sigue
// corriendo detrás. Adentro va la tarjeta de la sala (código, link y jugadores).

export interface PauseActions {
  resume(): void;
  settings(): void;
}

export class PauseMenu {
  constructor(
    private readonly root: HTMLElement,
    actions: PauseActions,
  ) {
    root.querySelector('#pause-resume')!.addEventListener('click', () => actions.resume());
    root.querySelector('#pause-settings')!.addEventListener('click', () => actions.settings());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** `created`: recién creada la sala, se abre sola para compartir el link antes de empezar. */
  open(created = false): void {
    this.root.querySelector('#pause-title')!.textContent = created ? 'SALA CREADA' : 'PAUSA';
    this.root.querySelector('.note')!.textContent = created ? 'Comparte el link o el código para que entren.' : 'La partida sigue mientras tanto.';
    const resume = this.root.querySelector<HTMLElement>('#pause-resume')!;
    resume.textContent = created ? 'JUGAR' : 'VOLVER AL JUEGO';
    this.root.hidden = false;
    resume.focus();
  }

  close(): void {
    this.root.hidden = true;
  }
}
