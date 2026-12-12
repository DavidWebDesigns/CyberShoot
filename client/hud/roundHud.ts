import { MODES, sideSwapRound, type TeamId } from '@cybershoot/shared/modes';
import { HUD_STYLE } from '../render/style';
import { roundSecondsLeft, type MatchState, type SideLabel } from './matchHud';
import { teamLabel } from './scoreboard';

// Rondas (Duelo y Eliminación, docs/modos.md): el cartel del centro de la pantalla y el aviso de
// espectador. Congelación: "RONDA 3 · EMPIEZA EN 4" (con "CAMBIO DE LADO", "PUNTO DE PARTIDA" o
// "ÚLTIMA RONDA" cuando toca); al soltarse, "¡A PELEAR!"; al terminar, quién ganó la ronda y cómo
// va la partida; esperando, a quién falta. Muerto en medio de la ronda (o eliminado en Último en
// pie), abajo: a quién sigue la cámara y cómo pasar al siguiente. Los nombres siempre como texto.

/** Cuánto queda "¡A PELEAR!" en pantalla al terminar la congelación (ms). */
const FIGHT_BANNER_MS = 1200;

export interface RoundView {
  myTeam: TeamId | null;
  sides: readonly [SideLabel, SideLabel];
  /** Muerto en la ronda (o eliminado en Último en pie): a quién sigue la cámara (null = a nadie). */
  spectating: { name: string; color: string } | null;
}

export class RoundHud {
  private readonly title: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly note: HTMLElement;
  private readonly spectatorName: HTMLElement;
  private lastPhase = '';
  private fightUntilMs = 0;
  private lastText = '';

  constructor(
    private readonly banner: HTMLElement,
    private readonly spectator: HTMLElement,
  ) {
    const find = (root: HTMLElement, selector: string): HTMLElement => {
      const element = root.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`Falta ${selector} en #${root.id} (index.html)`);
      return element;
    };
    this.title = find(banner, '.round-title');
    this.subtitle = find(banner, '.round-subtitle');
    this.note = find(banner, '.round-note');
    this.spectatorName = find(spectator, '.spectator-name');
    banner.hidden = true;
    spectator.hidden = true;
  }

  update(match: MatchState | null, nowMs: number, view: RoundView): void {
    const round = match?.phase === 'playing' ? match.round : null;
    this.spectator.hidden = match?.phase !== 'playing' || !view.spectating;
    if (view.spectating && this.spectatorName.textContent !== view.spectating.name) {
      this.spectatorName.textContent = view.spectating.name;
      this.spectatorName.style.setProperty('--c', view.spectating.color);
    }
    if (!match || !round) {
      this.banner.hidden = true;
      this.lastPhase = '';
      this.lastText = '';
      return;
    }
    // Se soltó la congelación: "¡A PELEAR!" un momento.
    if (round.phase === 'live' && this.lastPhase === 'freeze') this.fightUntilMs = nowMs + FIGHT_BANNER_MS;
    this.lastPhase = round.phase;

    const info = MODES[match.mode];
    const wins = match.teamScores ?? [0, 0];
    let title = '';
    let subtitle = '';
    let note = '';
    let color: string = HUD_STYLE.text;
    let small = false;
    switch (round.phase) {
      case 'waiting': {
        small = true;
        title = info.teamColors ? 'ESPERANDO AL OTRO EQUIPO' : 'ESPERANDO UN RIVAL';
        subtitle = 'SE JUEGA LIBRE HASTA QUE HAYA ALGUIEN DE CADA LADO';
        break;
      }
      case 'freeze': {
        title = `RONDA ${round.number}`;
        subtitle = `EMPIEZA EN ${Math.max(1, Math.ceil(roundSecondsLeft(match, round, nowMs)))}`;
        const swap = sideSwapRound(info);
        if (swap > 0 && round.number === swap + 1) note = 'CAMBIO DE LADO';
        else if (round.number === info.maxRounds) note = 'ÚLTIMA RONDA';
        else if (wins[0] === match.scoreLimit - 1 || wins[1] === match.scoreLimit - 1) note = 'PUNTO DE PARTIDA';
        color = HUD_STYLE.accent;
        break;
      }
      case 'live': {
        if (nowMs < this.fightUntilMs) {
          title = '¡A PELEAR!';
          color = HUD_STYLE.accent;
        }
        break;
      }
      case 'over': {
        const winner = round.winner;
        if (winner === null) title = 'RONDA EMPATADA';
        else if (view.myTeam === null) title = `GANA ${teamLabel(winner, view.sides)}`;
        else title = winner === view.myTeam ? 'GANASTE LA RONDA' : 'PERDISTE LA RONDA';
        if (winner !== null && view.myTeam !== null) subtitle = `GANA ${teamLabel(winner, view.sides)}`;
        subtitle = [subtitle, `${wins[0]} – ${wins[1]}`].filter(Boolean).join(' · ');
        color = winner === null ? HUD_STYLE.text : view.sides[winner].color;
        break;
      }
    }
    const text = `${title}|${subtitle}|${note}|${color}|${small}`;
    if (text === this.lastText) return;
    this.lastText = text;
    this.banner.hidden = title === '';
    this.banner.classList.toggle('small', small);
    this.banner.style.setProperty('--c', color);
    this.title.textContent = title;
    this.subtitle.textContent = subtitle;
    this.subtitle.hidden = subtitle === '';
    this.note.textContent = note;
    this.note.hidden = note === '';
  }
}
