import { clamp } from '../core/vec';
import type { SurferController, SurferEvent } from '../surfer/controller';

export interface Volumes {
  music: number;
  effects: number;
}

interface Layer {
  gain: GainNode;
  filter: BiquadFilterNode;
}

/** Seconds of noise in each loop; long enough that the repeat is not heard. */
const NOISE_SECONDS = 7;

/**
 * All game sound. Water, wind and impacts are synthesised from noise, so they
 * follow speed, lean and height continuously; music is a file.
 *
 *   ocean, break, board, spray -> water bus (muffled in the air) -> effects
 *   wind, one-shots ------------------------------------------> effects
 *   effects + music -> master (muffled under water) -> limiter -> out
 */
export class AudioEngine {
  readonly volumes: Volumes = { music: 0.6, effects: 0.55 };
  muted = false;
  private ctx: AudioContext | null = null;
  private music: HTMLAudioElement | null = null;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private master!: BiquadFilterNode;
  private musicGain!: GainNode;
  private effects!: GainNode;
  private water!: BiquadFilterNode;
  private echo!: GainNode;
  private meter!: AnalyserNode;
  private ocean!: Layer;
  private rumble!: Layer;
  private board!: Layer;
  private spray!: Layer;
  private wind!: Layer;
  private underUntil = 0;
  private duckUntil = 0;

  constructor(private readonly musicUrl: string) {}

  /** Browsers allow sound only after a key press or click: call it from one. */
  unlock(): void {
    if (!this.ctx) this.build(new AudioContext());
    void this.ctx!.resume();
    // A missing music file must not stop the game.
    this.music?.play().catch(() => undefined);
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    this.white = this.noise(ctx, false);
    this.brown = this.noise(ctx, true);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -5;
    limiter.knee.value = 4;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    this.master = this.lowpass(20000);
    this.master.connect(limiter).connect(this.meter).connect(ctx.destination);
    this.musicGain = this.gain(0, this.master);
    this.effects = this.gain(this.volumes.effects, this.master);
    this.water = this.lowpass(18000);
    this.water.connect(this.effects);

    // Tube echo: a short, dark reverb that opens up only inside the barrel.
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(ctx, 1.1);
    this.echo = this.gain(0, reverb);
    this.water.connect(this.echo);
    reverb.connect(this.effects);

    this.ocean = this.layer(this.white, 'lowpass', 650, 0.4, this.water, 0.9);
    this.rumble = this.layer(this.brown, 'lowpass', 140, 0.6, this.water, 1);
    this.board = this.layer(this.white, 'bandpass', 1200, 0.7, this.water, 1.07);
    this.spray = this.layer(this.white, 'highpass', 2600, 0.5, this.water, 1.21);
    this.wind = this.layer(this.white, 'bandpass', 500, 1.4, this.effects, 0.83);

    this.music = new Audio(this.musicUrl);
    this.music.loop = true;
    ctx.createMediaElementSource(this.music).connect(this.musicGain);
  }

  private gain(value: number, to: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  private lowpass(frequency: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = frequency;
    return f;
  }

  private noise(ctx: AudioContext, brown: boolean): AudioBuffer {
    const n = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    const fade = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const raw = new Float32Array(n + fade);
      let last = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        last = brown ? (last + 0.02 * w) / 1.02 : 0;
        raw[i] = brown ? last * 3.5 : w * 0.5;
      }
      // Cross-fade the end into the start so the loop has no click.
      const out = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) {
        const k = Math.min(1, i / fade);
        out[i] = i < fade ? raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k) : raw[i];
      }
    }
    return buffer;
  }

  private impulse(ctx: AudioContext, seconds: number): AudioBuffer {
    const n = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const out = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        low += (Math.random() * 2 - 1 - low) * 0.35;
        out[i] = low * Math.exp((-5 * i) / n);
      }
    }
    return buffer;
  }

  private layer(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number, to: AudioNode, rate: number): Layer {
    const source = this.ctx!.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.gain(0, to);
    source.connect(filter).connect(gain);
    source.start(0, Math.random() * NOISE_SECONDS);
    return { gain, filter };
  }

  /** Follows the ride; call once per frame. */
  update(s: SurferController, paused: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const set = (p: AudioParam, v: number, time = 0.06) => p.setTargetAtTime(v, now, time);
    const on = paused || this.muted ? 0 : 1;
    const riding = s.mode === 'ride' ? 1 : 0;
    const air = s.mode === 'air' ? 1 : 0;
    const under = now < this.underUntil;
    const pace = clamp((s.speed - 6) / 16, 0, 1);
    const turn = Math.abs(s.pose.lean) * riding;
    const near = Math.exp(-Math.max(0, s.surface.breakDistance) / 2.6);
    const tube = s.inBarrel ? 1 : 0;

    set(this.effects.gain, this.volumes.effects * on, 0.08);
    // The song is mastered quietly, so full volume needs a gain above 1.
    set(this.musicGain.gain, this.volumes.music * 1.9 * (this.muted ? 0 : 1) * (paused ? 0.35 : now < this.duckUntil ? 0.45 : 1), 0.15);
    // Off the water its sound falls away and wind takes over.
    set(this.water.frequency, air ? 480 : 18000, air ? 0.09 : 0.03);
    set(this.master.frequency, under ? 420 : 20000, under ? 0.02 : 0.25);
    set(this.echo.gain, tube * 0.7, 0.2);

    const swell = 0.85 + 0.15 * Math.sin(now * 0.7);
    set(this.ocean.gain.gain, 0.2 * swell);
    set(this.rumble.gain.gain, 0.35 + 0.95 * near + 0.3 * tube);
    set(this.rumble.filter.frequency, 110 + 130 * near);
    set(this.board.gain.gain, riding * (0.05 + 0.2 * pace));
    set(this.board.filter.frequency, 700 + 1700 * pace + 500 * turn);
    set(this.spray.gain.gain, riding * turn ** 1.5 * (0.05 + 0.13 * pace));
    set(this.spray.filter.frequency, 3400 - 1400 * turn);
    set(this.wind.gain.gain, air * 0.32 + pace * 0.06, air ? 0.12 : 0.05);
    set(this.wind.filter.frequency, 380 + 22 * s.speed + 60 * Math.sin(now * 5.1));
  }

  onEvent(e: SurferEvent): void {
    if (!this.ctx || this.muted) return;
    switch (e.type) {
      case 'pump':
        this.sweep(0.16 * e.power + 0.05, 500, 1500, 0.22);
        break;
      case 'launch':
        this.sweep(0.42, 500, 3200, 0.5);
        this.burst(0.2, 3000, 0.25);
        break;
      case 'board':
        this.sweep(0.2, e.kind === 'spin' ? 700 : 400, e.kind === 'spin' ? 2400 : 1200, e.kind === 'spin' ? 0.7 : 0.35);
        break;
      case 'land': {
        const hard = e.quality === 'sketchy' ? 1.25 : 1;
        this.burst(0.55 * hard, 1500, 0.55);
        this.thump(0.7 * hard, 110, 42, 0.28);
        if (e.quality === 'perfect') this.chime([659.3, 987.8], 0.09);
        else if (e.quality === 'clean') this.chime([659.3], 0.07);
        break;
      }
      case 'barrel':
        this.chime([523.3, 784, 1046.5], 0.09);
        break;
      case 'wipeout':
        this.burst(0.9, 900, 1.1);
        this.thump(0.9, 90, 30, 0.5);
        this.bubbles();
        this.underUntil = this.ctx.currentTime + 1.15;
        this.duckUntil = this.ctx.currentTime + 1.7;
        break;
    }
  }

  /** A splash: noise that starts sharp and gets darker as it dies away. */
  private burst(level: number, frequency: number, seconds: number): void {
    const ctx = this.ctx!, t = ctx.currentTime;
    const { source, filter, gain } = this.shot('lowpass', this.effects);
    filter.frequency.setValueAtTime(frequency * 4, t);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.5, t + seconds);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.stop(t + seconds);
  }

  private sweep(level: number, from: number, to: number, seconds: number): void {
    const t = this.ctx!.currentTime;
    const { source, filter, gain } = this.shot('bandpass', this.effects);
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds * 0.6);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + seconds * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.stop(t + seconds);
  }

  private shot(type: BiquadFilterType, to: AudioNode) {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.white;
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    const gain = this.gain(0.0001, to);
    source.connect(filter).connect(gain);
    source.start(this.ctx!.currentTime, Math.random() * (NOISE_SECONDS - 2));
    source.onended = () => gain.disconnect();
    return { source, filter, gain };
  }

  private tone(type: OscillatorType, at: number, from: number, to: number, seconds: number, level: number, attack: number, out: AudioNode): void {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const gain = this.gain(0.0001, out);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(gain);
    osc.start(at);
    osc.stop(at + seconds);
    osc.onended = () => gain.disconnect();
  }

  private thump(level: number, from: number, to: number, seconds: number): void {
    this.tone('sine', this.ctx!.currentTime, from, to, seconds, level, 0.008, this.effects);
  }

  private chime(notes: number[], level: number): void {
    notes.forEach((f, i) => this.tone('triangle', this.ctx!.currentTime + 0.05 + i * 0.08, f, f, 0.55, level, 0.01, this.effects));
  }

  private bubbles(): void {
    for (let i = 0; i < 16; i++) {
      const f = 180 + Math.random() * 420;
      this.tone('sine', this.ctx!.currentTime + 0.12 + Math.random() * 1.1, f, f * 1.7, 0.05 + Math.random() * 0.07, 0.13, 0.01, this.effects);
    }
  }

  /** Current output level, for tests: peak and RMS of the last 40 ms. */
  level(): { peak: number; rms: number } {
    if (!this.ctx) return { peak: 0, rms: 0 };
    const data = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(data);
    let peak = 0, sum = 0;
    for (const v of data) {
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    return { peak, rms: Math.sqrt(sum / data.length) };
  }

  get musicTime(): number {
    return this.music?.currentTime ?? 0;
  }
}
