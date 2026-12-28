import music from '../../data/music.json';

/** Times of the first beat of every bar, in seconds. */
const BARS: Record<Track, number[]> = music;
type Track = keyof typeof music;
export type Scene = 'menu' | 'cruise' | 'ride' | 'peak';

interface Part {
  track: Track;
  /** Bars where a strong passage begins; every visit takes the next one. */
  cues: number[];
  /** Where a passage is over and the next cue follows. */
  ends: number[];
  level: number;
}
const PARTS: Record<Scene, Part> = {
  menu: { track: 'swagger', cues: [0], ends: [200.93], level: 0.72 },
  cruise: { track: 'currents', cues: [0], ends: [211.34], level: 0.85 },
  ride: { track: 'wave', cues: [26.16, 86.69, 150.63, 221.87], ends: [291], level: 0.95 },
  peak: { track: 'swagger', cues: [15.46, 136.92, 76.46], ends: [103, 178.24], level: 0.8 },
};
/** Away for less than this, the music goes on where it was. */
const REMEMBER = 12;

/** What the choice of music depends on. */
export interface Moment {
  menu: boolean;
  /** On a wave or in the air above it. */
  riding: boolean;
  barrel: boolean;
  fallen: boolean;
  /** Height of the wave under the board, m. */
  height: number;
  combo: number;
}

/** Decides which music fits. Short breaks between two waves do not interrupt it. */
export class SceneDirector {
  scene: Scene = 'cruise';
  private ridden = 0;
  private calm = 99;
  private peak = 0;
  /** Grows during the climax; when it gets too long the ears need a rest from it. */
  private tired = 0;
  private since = 99;

  step(m: Moment, dt: number): Scene {
    this.since += dt;
    if (m.menu) return this.go('menu');
    this.ridden = m.riding ? this.ridden + dt : 0;
    this.calm = m.riding ? 0 : this.calm + dt;
    this.peak = Math.max(0, this.peak - dt);
    this.tired = this.scene === 'peak' ? this.tired + dt : Math.max(0, this.tired - 2 * dt);
    if (m.fallen || this.tired > 50) this.peak = 0;
    else if (m.riding && (m.combo >= 4 || m.barrel || m.height >= 8) && (this.scene === 'peak' || this.tired < 10)) this.peak = 14;
    if (this.scene === 'menu') return this.go('cruise');
    if (this.peak > 0 && this.ridden > 0.6) return this.go('peak');
    if (this.since < 6) return this.scene;
    if (this.calm > (m.combo > 1 ? 12 : 7)) return this.go('cruise');
    if (this.ridden > 1 && this.peak === 0) return this.go('ride');
    return this.scene;
  }

  private go(scene: Scene): Scene {
    if (scene !== this.scene) this.since = 0;
    return (this.scene = scene);
  }
}

interface Deck {
  el: HTMLAudioElement;
  gain: GainNode;
  left: number;
}
interface Change {
  scene: Scene;
  /** Moment of the change on the audio clock, and the place the new music has then. */
  at: number;
  cue: number;
  done: boolean;
}

/** First bar of a track at or after `time`. */
export const nextBar = (track: Track, time: number): number => BARS[track].find((b) => b >= time) ?? time;

/**
 * Plays the three tracks like a DJ: each keeps its own player, and a change waits
 * for the next bar of what is playing, so the beat never stumbles.
 */
export class Soundtrack {
  playing: Scene | null = null;
  private readonly decks: Partial<Record<Track, Deck>> = {};
  private readonly turn: Record<Scene, number> = { menu: 0, cruise: 0, ride: 0, peak: 0 };
  private change: Change | null = null;
  /** A jump inside one track waits for its player to get there. */
  private jump: { deck: Deck; level: number; from: number } | null = null;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode, private readonly folder: string) {}

  get loaded(): boolean {
    return (Object.keys(BARS) as Track[]).every((t) => this.decks[t]);
  }

  /** The files are kept whole in memory (still packed), so every jump is immediate. */
  async load(first: Track): Promise<void> {
    const rest = (Object.keys(BARS) as Track[]).filter((t) => t !== first);
    await this.fetch(first);
    await Promise.all(rest.map((t) => this.fetch(t)));
  }
  private async fetch(track: Track): Promise<void> {
    const r = await fetch(`${this.folder}/track-${track}.mp3`);
    if (!r.ok) throw new Error(`track-${track}: ${r.status}`);
    const el = new Audio(URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' })));
    el.preload = 'auto';
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.ctx.createMediaElementSource(el).connect(gain).connect(this.out);
    this.decks[track] = { el, gain, left: -99 };
  }

  /** Everything stands still while the page is hidden, and goes on from the same beat. */
  sleep(on: boolean): void {
    if (on) {
      this.resting = Object.values(this.decks).filter((d) => !d.el.paused);
      for (const d of this.resting) d.el.pause();
      void this.ctx.suspend();
    } else {
      for (const d of this.resting) this.start(d);
      this.resting = [];
      void this.ctx.resume();
    }
  }
  private resting: Deck[] = [];

  /** Call every frame with the music that fits now. */
  update(wanted: Scene): void {
    const now = this.ctx.currentTime;
    if (this.jump) return this.land(now);
    if (this.change) return this.turnOver(this.change, now);
    const part = PARTS[wanted], deck = this.decks[part.track];
    if (!deck) return;
    if (!this.playing) {
      deck.el.currentTime = this.cue(wanted, deck, now);
      this.start(deck);
      deck.gain.gain.setTargetAtTime(part.level, now, 0.5);
      this.playing = wanted;
      return;
    }
    const from = PARTS[this.playing], old = this.decks[from.track]!, time = old.el.currentTime;
    if (wanted !== this.playing) {
      if (from.track === part.track) {
        // The same track goes on; only what is a good passage in it changes.
        this.playing = wanted;
        deck.gain.gain.setTargetAtTime(part.level, now, 0.5);
        return;
      }
      // Half a second at least, so the new player can fall into step unheard.
      const at = now + nextBar(from.track, time + 0.55) - time;
      this.change = { scene: wanted, at, cue: this.cue(wanted, deck, now), done: false };
      deck.el.currentTime = Math.max(0, this.change.cue - (at - now));
      this.start(deck);
      return;
    }
    if (old.el.ended || part.ends.some((e) => time >= e && time < e + 1)) {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setTargetAtTime(0, now, 0.06);
      this.jump = { deck: old, level: part.level, from: now };
    }
  }

  /** Seconds until the next of `parts` equal steps of the bar that is playing. */
  until(parts: number): number {
    const track = this.playing && PARTS[this.playing].track, deck = track && this.decks[track];
    if (!deck || deck.el.paused) return 0;
    const time = deck.el.currentTime, bars = BARS[track], i = bars.findIndex((b) => b > time);
    if (i < 1) return 0;
    const step = (bars[i] - bars[i - 1]) / parts;
    return step - ((time - bars[i - 1]) % step);
  }

  private cue(scene: Scene, deck: Deck, now: number): number {
    const { cues, track, ends } = PARTS[scene], t = deck.el.currentTime;
    // The calm track always goes on, the others only after a short break.
    const resume = deck.left > 0 && (scene === 'cruise' || now - deck.left < REMEMBER);
    if (resume && !ends.some((e) => t > e - 8 && t < e + 1)) return nextBar(track, t);
    return cues[this.turn[scene]++ % cues.length];
  }

  /** Brings the silent player into step, then swaps the two on the bar. */
  private turnOver(c: Change, now: number): void {
    const from = PARTS[this.playing!], to = PARTS[c.scene], a = this.decks[from.track]!, b = this.decks[to.track]!;
    const left = c.at - now;
    if (left > 0.12) {
      const late = c.cue - left - b.el.currentTime;
      b.el.playbackRate = Math.min(1.8, Math.max(0.4, 1 + late / Math.max(0.15, left - 0.12)));
      return;
    }
    if (!c.done) {
      c.done = true;
      b.el.playbackRate = 1;
      const at = Math.max(now, c.at), softer = c.scene === 'cruise';
      a.gain.gain.cancelScheduledValues(now);
      a.gain.gain.setTargetAtTime(0, at, softer ? 0.9 : 0.16);
      b.gain.gain.cancelScheduledValues(now);
      b.gain.gain.setTargetAtTime(to.level, at, softer ? 0.7 : 0.02);
    }
    // The old one fades to nothing before it stops.
    if (left > (c.scene === 'cruise' ? -4.5 : -1)) return;
    a.el.pause();
    a.gain.gain.cancelScheduledValues(now);
    a.gain.gain.value = 0;
    a.left = now;
    this.playing = c.scene;
    this.change = null;
  }

  private land(now: number): void {
    const { deck, level, from } = this.jump!, scene = this.playing!;
    if (now - from < 0.3) return;
    deck.left = -99;
    deck.el.currentTime = this.cue(scene, deck, now);
    this.start(deck);
    deck.gain.gain.cancelScheduledValues(now);
    deck.gain.gain.setTargetAtTime(level, now + 0.08, 0.05);
    this.jump = null;
  }

  private start(deck: Deck): void {
    deck.el.play().catch(() => undefined);
  }

  /** What is heard now, for tests: level, place and distance to the nearest bar of every track. */
  report(): Record<string, { level: number; time: number; bar: number }> {
    return Object.fromEntries(Object.entries(this.decks).map(([k, d]) => {
      const time = d.el.currentTime;
      return [k, { level: d.gain.gain.value, time, bar: Math.min(...BARS[k as Track].map((b) => Math.abs(b - time))) }];
    }));
  }
}
