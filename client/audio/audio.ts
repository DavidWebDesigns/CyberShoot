import { Vector3, type Camera } from 'three';
import { FOOTSTEP_HEAR_RADIUS_M } from '@cybershoot/shared/constants';
import type { GrenadeId } from '@cybershoot/shared/weapons';
import { AUDIO_STYLE } from '../render/style';
import type { StepSound } from './footsteps';

// Sonido del juego con Web Audio, sin archivos (docs/hud-movil-ajustes.md → Sonido): pasos en
// 3D con un PannerNode (HRTF: se oye de qué lado vienen y se apagan a FOOTSTEP_HEAR_RADIUS_M),
// los pasos propios sin posición, y el sonido del hitmarker. El audio arranca con el primer
// clic, toque o tecla: los navegadores no dejan sonar nada antes. Las granadas suenan en 3D, y
// aturdido el resto del sonido se apaga (filtro grave) mientras suena un zumbido.

type HitKind = 'body' | 'head' | 'kill';

/** Volúmenes de Ajustes → Audio (0–1). Música y ambiente no están: todavía no hay sonidos de esos. */
export interface Volumes {
  master: number;
  effects: number;
  ui: number;
}

const NOISE_S = 1;

export class GameAudio {
  private ctx: AudioContext | null = null;
  /** Volumen general; de aquí cuelgan los efectos del mundo y los sonidos de la interfaz. */
  private output: GainNode | null = null;
  private master: GainNode | null = null;
  private ui: GainNode | null = null;
  private volumes: Volumes = { master: 1, effects: 1, ui: 1 };
  private muffle: BiquadFilterNode | null = null;
  private ring: { osc: OscillatorNode; gain: GainNode } | null = null;
  private noise: AudioBuffer | null = null;
  private readonly listenerPos = new Vector3();
  private readonly forward = new Vector3();
  private readonly up = new Vector3();

  constructor() {
    const unlock = (): void => {
      this.start();
    };
    for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) {
      window.addEventListener(type, unlock, { capture: true, passive: true });
    }
  }

  /** Crea el contexto (o lo reanuda) dentro de un gesto del usuario. */
  private start(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      this.output = this.ctx.createGain();
      this.master = this.ctx.createGain();
      this.ui = this.ctx.createGain();
      this.master.connect(this.output);
      this.ui.connect(this.output);
      this.applyVolumes();
      // Todo pasa por un filtro que el aturdido cierra; el zumbido va aparte (no se apaga).
      this.muffle = this.ctx.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = 20000;
      this.output.connect(this.muffle).connect(this.ctx.destination);
      const osc = this.ctx.createOscillator();
      osc.frequency.value = AUDIO_STYLE.stun.ringHz;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.ctx.destination);
      osc.start();
      this.ring = { osc, gain };
      // Ruido blanco para los pasos: se genera una vez y se reutiliza.
      const length = Math.floor(this.ctx.sampleRate * NOISE_S);
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolumes(volumes: Volumes): void {
    this.volumes = { ...volumes };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.output || !this.master || !this.ui) return;
    this.output.gain.value = AUDIO_STYLE.master * this.volumes.master;
    this.master.gain.value = this.volumes.effects;
    this.ui.gain.value = this.volumes.ui;
  }

  private get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** El oído va en la cámara: posición y hacia dónde mira. */
  setListener(camera: Camera): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    camera.getWorldPosition(this.listenerPos);
    camera.getWorldDirection(this.forward);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const l = ctx.listener;
    const p = this.listenerPos;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t);
      l.positionY.setValueAtTime(p.y, t);
      l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(this.forward.x, t);
      l.forwardY.setValueAtTime(this.forward.y, t);
      l.forwardZ.setValueAtTime(this.forward.z, t);
      l.upX.setValueAtTime(this.up.x, t);
      l.upY.setValueAtTime(this.up.y, t);
      l.upZ.setValueAtTime(this.up.z, t);
    } else {
      // Firefox: la API vieja.
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(this.forward.x, this.forward.y, this.forward.z, this.up.x, this.up.y, this.up.z);
    }
  }

  /**
   * Un paso. Con `pos` suena en 3D (otro jugador) y no se oye más allá de
   * FOOTSTEP_HEAR_RADIUS_M; sin `pos` es el propio, más bajo y sin posición.
   */
  footstep(step: StepSound, pos: Vector3 | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || !this.running) return;
    if (pos && pos.distanceTo(this.listenerPos) > FOOTSTEP_HEAR_RADIUS_M) return;
    const style = AUDIO_STYLE.footstep;
    const water = step.surface === 'water';
    const t = ctx.currentTime;
    const length = water ? AUDIO_STYLE.waterStep.lengthS : style.lengthS;
    let volume = (pos ? (water ? AUDIO_STYLE.waterStep.volume : style.volume) : style.ownVolume) * (0.85 + Math.random() * 0.3);
    if (step.landing) volume *= AUDIO_STYLE.landing.boost;

    // Salida: con posición pasa por el panner.
    let out: AudioNode = this.master;
    if (pos) {
      const panner = new PannerNode(ctx, {
        panningModel: 'HRTF',
        distanceModel: 'linear',
        refDistance: style.fullVolumeM,
        maxDistance: FOOTSTEP_HEAR_RADIUS_M,
        rolloffFactor: 1,
        positionX: pos.x,
        positionY: pos.y,
        positionZ: pos.z,
      });
      panner.connect(this.master);
      out = panner;
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    gain.connect(out);

    // Roce: ruido filtrado (grave en el piso, agudo y más largo en el agua).
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    if (water) {
      filter.type = 'bandpass';
      filter.frequency.value = AUDIO_STYLE.waterStep.bandpassHz * (0.8 + Math.random() * 0.4);
      filter.Q.value = 1.2;
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = style.lowpassHz * (0.8 + Math.random() * 0.4);
    }
    source.connect(filter).connect(gain);
    source.start(t, Math.random() * (NOISE_S - length - 0.01), length + 0.01);

    // Golpe del talón: un tono grave que cae.
    if (!water) {
      const thump = ctx.createOscillator();
      thump.frequency.setValueAtTime(style.thumpHz * (step.landing ? 0.8 : 1), t);
      thump.frequency.exponentialRampToValueAtTime(style.thumpHz * 0.5, t + length);
      thump.connect(gain);
      thump.start(t);
      thump.stop(t + length + 0.01);
    }
  }

  /** Confirmación de impacto (volumen de la interfaz): clic agudo, más agudo a la cabeza y más grave y largo si mató. */
  hitmarker(kind: HitKind): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.running) return;
    const style = AUDIO_STYLE.hitmarker;
    const t = ctx.currentTime;
    const hz = kind === 'head' ? style.headHz : kind === 'kill' ? style.killHz : style.bodyHz;
    const length = kind === 'kill' ? style.lengthS * 3 : style.lengthS;
    this.tone(hz, length, style.volume, 'triangle', t);
    if (kind === 'head') this.tone(hz * 1.5, length, style.volume * 0.6, 'sine', t + 0.03);
    if (kind === 'kill') this.tone(hz * 0.75, length, style.volume * 0.8, 'square', t + 0.05);
  }

  /** Aturdido (0–1): apaga el sonido y hace sonar el zumbido. */
  setStun(amount: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.muffle || !this.ring || !this.running) return;
    const t = ctx.currentTime;
    const a = Math.min(1, Math.max(0, amount));
    this.muffle.frequency.setTargetAtTime(20000 * Math.pow(AUDIO_STYLE.stun.muffleHz / 20000, a), t, 0.05);
    this.ring.gain.gain.setTargetAtTime(AUDIO_STYLE.stun.ringVolume * a * this.volumes.master * this.volumes.effects, t, 0.05);
  }

  /** Una granada que explota (o se activa) en `pos`: cada tipo con su sonido. */
  blast(kind: GrenadeId, pos: Vector3, water: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || !this.running) return;
    const style = AUDIO_STYLE.blast;
    if (pos.distanceTo(this.listenerPos) > style.hearM) return;
    const t = ctx.currentTime;
    const panner = new PannerNode(ctx, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: style.fullVolumeM,
      maxDistance: style.hearM,
      rolloffFactor: 1.2,
      positionX: pos.x,
      positionY: pos.y,
      positionZ: pos.z,
    });
    panner.connect(this.master);
    // Cada tipo: filtro del ruido, frecuencia, largo y volumen.
    const shape: Record<GrenadeId, { type: BiquadFilterType; hz: number; lengthS: number; volume: number; boomHz: number }> = {
      frag: { type: 'lowpass', hz: style.lowpassHz, lengthS: style.lengthS, volume: 1, boomHz: 55 },
      incendiary: { type: 'lowpass', hz: 1400, lengthS: 0.8, volume: 0.8, boomHz: 70 },
      flash: { type: 'highpass', hz: 2500, lengthS: 0.25, volume: 0.9, boomHz: 0 },
      smoke: { type: 'bandpass', hz: 3000, lengthS: 1.4, volume: 0.35, boomHz: 0 },
      poison: { type: 'bandpass', hz: 4200, lengthS: 0.3, volume: 0.5, boomHz: 0 },
      emp: { type: 'bandpass', hz: 900, lengthS: 0.6, volume: 0.6, boomHz: 0 },
      sensor: { type: 'bandpass', hz: 1500, lengthS: 0.12, volume: 0.3, boomHz: 0 },
      cryo: { type: 'highpass', hz: 3500, lengthS: 0.7, volume: 0.5, boomHz: 0 },
    };
    const s = shape[kind];
    const volume = style.volume * s.volume * (water ? 0.5 : 1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + s.lengthS);
    gain.connect(panner);
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = s.type;
    filter.frequency.value = water ? s.hz * 0.5 : s.hz;
    source.connect(filter).connect(gain);
    source.start(t, Math.random() * 0.5);
    source.stop(t + s.lengthS + 0.05);
    const tones: [number, number, OscillatorType][] =
      kind === 'emp' ? [[1800, 120, 'sawtooth']] : kind === 'sensor' ? [[1400, 1400, 'sine']] : s.boomHz > 0 ? [[s.boomHz * 2, s.boomHz * 0.5, 'sine']] : [];
    for (const [from, to, type] of tones) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(from, t);
      osc.frequency.exponentialRampToValueAtTime(to, t + s.lengthS);
      osc.connect(gain);
      osc.start(t);
      osc.stop(t + s.lengthS + 0.05);
    }
  }

  /** Terminó de usar el botiquín: dos notas que suben. */
  heal(): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const { volume, hz } = AUDIO_STYLE.heal;
    this.tone(hz, 0.15, volume, 'sine', ctx.currentTime);
    this.tone(hz * 1.5, 0.2, volume, 'sine', ctx.currentTime + 0.1);
  }

  /**
   * Último en pie: "glitch" digital al empezar a cerrarse la zona: unos pitidos cuadrados cortos a
   * saltos de frecuencia, como una señal que se corta.
   */
  glitch(): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const { volume, hz, steps, stepS } = AUDIO_STYLE.glitch;
    for (let i = 0; i < steps; i++) {
      const jump = [1, 2.5, 0.75, 3, 1.5, 0.5, 2][i % 7]!;
      this.tone(hz * jump, stepS * 0.8, volume * (1 - i / (steps * 1.5)), 'square', ctx.currentTime + i * stepS);
    }
  }

  /** Golpe sordo al recibir daño. */
  hurt(): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const style = AUDIO_STYLE.hurt;
    this.tone(style.hz, style.lengthS, style.volume, 'sine', ctx.currentTime, style.hz * 0.5, 'effects');
  }

  private tone(hz: number, lengthS: number, volume: number, type: OscillatorType, at: number, endHz = hz, bus: 'effects' | 'ui' = 'ui'): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, at);
    if (endHz !== hz) osc.frequency.exponentialRampToValueAtTime(endHz, at + lengthS);
    const gain = ctx.createGain();
    const out = bus === 'ui' ? this.ui! : this.master!;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, at + lengthS);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + lengthS + 0.01);
  }
}
