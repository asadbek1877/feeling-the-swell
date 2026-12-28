import crewVoices from '../../data/crewVoices.json';
import sounds from '../../data/sounds.json';
import voices from '../../data/voices.json';
import { addScaled, clamp, v3 } from '../core/vec';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import type { WaveState } from '../ocean/waveManager';
import type { Wave } from '../ocean/waveSpawner';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import type { Voiced } from '../game/emotion';
import { createImpulse, createNoise } from './noise';
import { SceneDirector, Soundtrack } from './soundtrack';
import { Space, type Ears, type Spot } from './space';

export interface Volumes {
  music: number;
  effects: number;
  /** The rider's own voice. */
  voice: number;
}
export type SoundState = 'calm' | 'approach' | 'takeoff' | 'ride' | 'wipeout' | 'recovery';
export type Shot = keyof typeof sounds.shots | keyof typeof voices.shots | keyof typeof crewVoices.shots;
const BEDS = ['surf', 'lap', 'cave', 'wind', 'buffet', 'rush', 'rocks'] as const;
type Bed = (typeof BEDS)[number];
interface Clip {
  buffer: AudioBuffer;
  at: number;
  seconds: number;
}

const NOISE_SECONDS = 7;
/** Waves that can be heard rolling at the same time. */
const VOICES = 4;
/** Surfers close by whose boards can be heard cutting the water. */
const BOARDS = 2;

interface Layer {
  gain: GainNode;
  filter: BiquadFilterNode;
}
interface WaveVoice extends Layer {
  spot: Spot;
  rumble: GainNode;
  wave: WaveState['wave'] | null;
  level: number;
}
interface Weather {
  /** All 0..1. */
  wind: number;
  storm: number;
  night: number;
  /** Seconds since the last lightning, and how near it was. */
  strike: { age: number; near: number };
}
export interface Other {
  position: Vec3;
  velocity: Vec3;
  /** On the water, not above or under it. */
  gliding: boolean;
}
/** What there is to hear besides the player and the waves. */
export interface Around {
  weather: Weather;
  paused: boolean;
  menu: boolean;
  combo: number;
  /** The pulse as it is seen, 0..1. */
  pulse: number;
  others: Other[];
  /** The nearest rock that stands in the sea. */
  rock: { at: Vec3; size: number } | null;
  /** The wave that comes from the side. */
  rogue: Wave | null;
  /** A gull somewhere near. */
  gull: () => Vec3 | null;
}
/** One bed that plays from a place, louder or softer. */
interface Source {
  spot: Spot;
  gain: GainNode;
  loop: AudioBufferSourceNode | null;
}
interface ShotOptions {
  /** Where it happens. Without a place it is right here. */
  at?: Vec3;
  /** Direction seen from the head instead: right, up, ahead. */
  from?: Vec3;
  /** Half as loud from this distance, m. */
  near?: number;
  rate?: number;
  delay?: number;
  /** Not muffled by the water. */
  dry?: boolean;
  /** Voices keep their pitch. */
  steady?: boolean;
}

/**
 * All sound of the game.
 *
 *   beds, waves, boards, wind, shots -> a place in space.ts -> air (muffled under water) -> effects
 *   deep hum, bubbles, heart --------------------------------------------------------> effects
 *   the rider's voice and breath -> throat --------------------------------------------> mouth
 *   three tracks (soundtrack.ts) -> tone -> lift --------------------------------------> music
 *   air + throat + music -> hall (inside the barrel), air + throat -> cliffs (between rocks)
 *   effects + mouth + music -> limiter -> out
 *
 * Recordings and music load in the background; until then the noise layers play alone.
 */
export class AudioManager {
  readonly volumes: Volumes = { music: 0.72, effects: 0.72, voice: 0.9 };
  muted = false;
  state: SoundState = 'calm';
  /** 0..1, how much the next wave is felt. */
  threat = 0;
  /** 0..1, a really big wave right in front of the board: everything holds its breath for it. */
  loom = 0;
  private ctx: AudioContext | null = null;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private air!: BiquadFilterNode;
  private effects!: GainNode;
  private music!: GainNode;
  private tone!: BiquadFilterNode;
  private lift!: BiquadFilterNode;
  private readonly director = new SceneDirector();
  private soundtrack: Soundtrack | null = null;
  private space!: Space;
  private hall!: GainNode;
  /** The music, sent into the barrel. */
  private hallMusic!: GainNode;
  private cliffs!: GainNode;
  private meter!: [AnalyserNode, AnalyserNode];
  private hiss!: Layer;
  private spray!: Layer;
  private wind!: Layer;
  private deep!: Layer;
  private boom!: Layer;
  private rain!: Layer;
  private struck = 99;
  /** 0..1, how far the music steps back for a blow, for a moment. */
  private duck = 0;
  private readonly voices: WaveVoice[] = [];
  /** Everything that sounds all the time; the recordings join when they are loaded. */
  private readonly beds: Partial<Record<Bed, Source[]>> = {};
  private boardSpot!: Spot;
  private readonly known = new WeakMap<object, Source>();
  /** 0..1, how much the wind roars in the ears. */
  private rushing = 0;
  private talk = 0;
  private cliff = 0;
  /** Vertical speed of the board without its bumps. */
  private ride = 0;
  private chatterAt = 0;
  private whirl = 0;
  private beat = 0;
  private cheeredAt = -9;
  private rogue: Wave | null = null;
  /** All takes of every kind of sound. */
  private readonly clips: Partial<Record<Shot, Clip[]>> = {};
  /** What is still to be played before a take may come again. */
  private readonly bags: Partial<Record<Shot, number[]>> = {};
  private mouth!: GainNode;
  private throat!: BiquadFilterNode;
  private speaking: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private panting: GainNode | null = null;
  /** 0..1, how out of breath the rider is. */
  effort = 0;
  private surfaced = -99;
  private felt = -99;
  private gullAt = 6;
  private readonly broken = new Set<number>();
  private last: Ears = { position: v3(), right: v3(1), up: v3(0, 1), ahead: v3(0, 0, -1), submerged: false };
  private body: Vec3 = v3();

  constructor(private readonly folder: string) {}

  /** Headphones or loudspeakers. */
  get speakers(): Space['speakers'] {
    return this.output;
  }
  set speakers(s: Space['speakers']) {
    this.output = s;
    if (this.ctx) this.space.speakers = s;
  }
  private output: Space['speakers'] = 'headphones';

  /** Browsers allow sound only after a key press or click: call it from one. */
  unlock(): void {
    if (!this.ctx) {
      this.build(new AudioContext());
      void this.load().catch((e: unknown) => console.warn('Sound files are missing', e));
    }
    void this.ctx!.resume();
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }
  /** Recordings and all tracks are there. */
  get loaded(): boolean {
    return !!this.clips.splash && !!this.clips.joy && !!this.clips.herJoy && !!this.soundtrack?.loaded;
  }

  // ---- Set-up ----
  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    this.white = createNoise(ctx, NOISE_SECONDS, false);
    this.brown = createNoise(ctx, NOISE_SECONDS, true);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 5;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const ears = ctx.createChannelSplitter(2);
    this.meter = [ctx.createAnalyser(), ctx.createAnalyser()];
    this.meter.forEach((m, i) => {
      m.fftSize = 2048;
      ears.connect(m, i);
    });
    // A little room is left above the limiter, so that nothing ever clips.
    const out = ctx.createGain();
    out.gain.value = 0.82;
    limiter.connect(out);
    out.connect(ears);
    out.connect(ctx.destination);
    this.space = new Space(ctx);
    this.space.speakers = this.output;
    this.effects = this.gain(0, limiter);
    this.music = this.gain(0, limiter);
    this.air = this.filter('lowpass', 18000, 0.5);
    this.air.connect(this.effects);
    this.tone = this.filter('lowpass', 18000, 0.6);
    // Takes the weight out of the music high in the air.
    this.lift = this.filter('highpass', 20, 0.7);
    this.tone.connect(this.lift).connect(this.music);
    // The mouth is close to the lens: clear above the water, a mumble below it.
    this.mouth = this.gain(0, limiter);
    this.throat = this.filter('lowpass', 18000, 0.6);
    this.throat.connect(this.mouth);
    this.panting = this.gain(0, this.throat);
    this.soundtrack = new Soundtrack(ctx, this.tone, this.folder);
    document.addEventListener('visibilitychange', () => this.soundtrack!.sleep(document.hidden));
    // Echo of the barrel: short and dark. Sea, voice and music are all in there together.
    const hall = ctx.createConvolver();
    hall.buffer = createImpulse(ctx, 1.2);
    this.hall = this.gain(0, hall);
    this.hallMusic = this.gain(0, hall);
    this.air.connect(this.hall);
    this.throat.connect(this.hall);
    this.lift.connect(this.hallMusic);
    hall.connect(this.effects);
    // Cliffs throw sound back late, from one side after the other.
    this.cliffs = this.gain(0, this.air);
    for (const [seconds, side, back] of [[0.17, -1, 0.5], [0.29, 1, 0.36]]) {
      const delay = ctx.createDelay(1), dull = this.filter('lowpass', 2300, 0.4), again = ctx.createGain();
      delay.delayTime.value = seconds;
      again.gain.value = back;
      this.throat.connect(delay);
      this.shouts.push(delay);
      delay.connect(dull).connect(again).connect(this.space.spot(this.cliffs, v3(side, 0.2, -0.2), true).node);
      again.connect(delay);
    }

    this.boardSpot = this.space.spot(this.air, v3());
    this.hiss = this.layer(this.white, 'bandpass', 1200, 0.7, this.boardSpot.node, 1.07);
    this.spray = this.layer(this.white, 'highpass', 2600, 0.5, this.boardSpot.node, 1.21);
    // What whistles past the ears when it gets really fast.
    this.wind = this.layer(this.white, 'bandpass', 900, 5, this.air, 0.83);
    this.boom = this.layer(this.brown, 'lowpass', 130, 0.6, this.air, 1);
    this.rain = this.layer(this.white, 'highpass', 4200, 0.4, this.air, 0.91);
    this.deep = this.layer(this.brown, 'lowpass', 190, 0.9, this.effects, 0.7);
    for (let i = 0; i < VOICES; i++) {
      const spot = this.space.spot(this.air, v3());
      const l = this.layer(this.white, 'lowpass', 900, 0.3, spot.node, 0.6 + i * 0.13);
      const rumble = this.gain(0, spot.node);
      const low = this.filter('lowpass', 110, 0.7);
      this.loop(this.brown, 0.8 + i * 0.11).connect(low).connect(rumble);
      this.voices.push({ ...l, spot, rumble, wave: null, level: 0 });
    }
    const place = (name: Bed, at: Vec3, tied: boolean) => {
      const spot = this.space.spot(this.air, at, tied);
      (this.beds[name] ??= []).push({ spot, gain: this.gain(0, spot.node), loop: null });
    };
    place('surf', v3(0, 0, 1e4), false);
    place('rocks', v3(), false);
    for (const side of [-1, 1]) for (const name of ['wind', 'buffet', 'lap'] as const) place(name, v3(side, 0, 0.6), true);
    place('rush', v3(), false);
    // Two of them inside the barrel: the roof, and the curtain that falls on the open side.
    place('cave', v3(), false);
    place('cave', v3(), false);
    for (let i = 0; i < BOARDS; i++) place('rush', v3(), false);
  }
  /** Lines that throw shouts back between cliffs. */
  private readonly shouts: DelayNode[] = [];

  private async load(): Promise<void> {
    const ctx = this.ctx!;
    const read = async (name: string) => {
      const r = await fetch(`${this.folder}/${name}.mp3`);
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return ctx.decodeAudioData(await r.arrayBuffer());
    };
    const reel = async (name: string, table: { click: number; shots: Record<string, number[][]> }) => {
      const b = await read(name);
      // The codec moves everything by a few hundredths of a second; the click at the start shows how much.
      const d = b.getChannelData(0), n = Math.min(d.length, Math.round(0.19 * b.sampleRate));
      let peak = 0;
      for (let i = 1; i < n; i++) if (Math.abs(d[i]) > Math.abs(d[peak])) peak = i;
      const shift = peak / b.sampleRate - table.click;
      for (const [kind, takes] of Object.entries(table.shots)) (this.clips[kind as Shot] ??= []).push(...takes.map(([at, seconds]) => ({ buffer: b, at: at + shift, seconds })));
    };
    const shots = reel('shots', sounds), cries = reel('voices', voices).then(() => this.breathing()), crew = reel('crew', crewVoices);
    const beds = BEDS.map(async (name) => {
      const b = await read(`bed-${name}`);
      this.beds[name]!.forEach((s, i) => {
        // Never the same moment twice, so left and right do not melt into one.
        s.loop = this.wrapped(b, (name === 'surf' ? 0.94 : 1) - 0.07 * i);
        s.loop.connect(s.gain);
      });
      if (name === 'surf') for (const v of this.voices) this.wrapped(b, 0.7 + 0.12 * this.voices.indexOf(v)).connect(v.filter);
    });
    await Promise.all([shots, cries, crew, ...beds, this.soundtrack!.load(this.director.scene === 'menu' ? 'swagger' : 'currents')]);
  }

  /** Panting runs all the time; only its loudness and pace follow the rider. */
  private breathing(): void {
    const takes = this.clips.pant;
    if (!takes) return;
    const play = (i: number) => {
      const c = takes[i % takes.length], s = this.ctx!.createBufferSource();
      s.buffer = c.buffer;
      s.playbackRate.value = 0.94 + 0.16 * this.effort + Math.random() * 0.06;
      s.connect(this.panting!);
      s.start(0, c.at, c.seconds);
      s.onended = () => play(i + 1);
    };
    play(0);
  }

  /** A loop whose ends overlap by `wrap` seconds in the file. */
  private wrapped(buffer: AudioBuffer, rate: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.loopStart = sounds.wrap;
    s.loopEnd = Math.round(buffer.duration - 2 * sounds.wrap) + sounds.wrap;
    s.playbackRate.value = rate;
    s.start(0, sounds.wrap + Math.random() * (s.loopEnd - s.loopStart));
    return s;
  }

  private gain(value: number, to: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }
  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }
  private loop(buffer: AudioBuffer, rate: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(0, Math.random() * NOISE_SECONDS);
    return s;
  }
  private layer(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number, to: AudioNode, rate: number): Layer {
    const filter = this.filter(type, frequency, q), gain = this.gain(0, to);
    this.loop(buffer, rate).connect(filter).connect(gain);
    return { gain, filter };
  }

  // ---- Every frame ----
  update(player: PlayerController, sea: OceanSimulation, ears: Ears, around: Around, dt: number): void {
    const { weather, paused, menu, combo } = around;
    this.sense(player, sea);
    const next = player.coming, meets = next && next.eta > 0 && player.mode === 'ride' && !player.rideFrame;
    const loom = meets ? clamp((next.height - 5) / 8, 0, 1) * clamp((4.5 - next.eta) / 4, 0, 1) : 0;
    this.loom += (loom - this.loom) * Math.min(1, dt * (loom > this.loom ? 2.5 : 5));
    this.duck = Math.max(0, this.duck - dt * 2.6);
    // Racing from crest to crest is surfing as much as a ride along the wall.
    const racing = player.mode === 'air' || (player.mode === 'ride' && player.speed > 10);
    const scene = this.director.step({
      menu, combo, riding: !!player.rideFrame || racing, barrel: player.inBarrel,
      fallen: player.mode === 'wipeout', height: player.rideFrame || racing ? player.surface.height : 0,
    }, dt);
    const ctx = this.ctx;
    if (!ctx) return;
    this.last = ears;
    this.body = player.pose.position;
    this.space.listen(ears, dt);
    const now = ctx.currentTime;
    const set = (p: AudioParam, v: number, time = 0.08) => p.setTargetAtTime(v, now, time);
    const on = this.muted ? 0 : 1, play = on * (paused ? 0 : 1);
    const riding = player.mode === 'ride' ? 1 : 0, air = player.mode === 'air' ? 1 : 0;
    const under = ears.submerged || (player.mode === 'wipeout' && player.wipeoutAge > 0.3 && player.sunk > 0.5);
    const pace = clamp((player.speed - 5) / 18, 0, 1), turn = Math.min(1, Math.abs(player.pose.lean)) * riding;
    const tube = player.inBarrel ? 1 : 0;
    this.talk += ((this.speaking ? 1 : 0) - this.talk) * Math.min(1, dt * (this.speaking ? 18 : 3));

    // --- The mix: sea, voice and music make room for each other.
    // The simulated head takes some loudness away.
    set(this.effects.gain, this.volumes.effects * (this.output === 'headphones' ? 1.08 : 0.85) * play * (1 - 0.14 * this.talk), 0.1);
    set(this.mouth.gain, this.volumes.voice * 1.1 * play, 0.1);
    set(this.throat.frequency, under ? 480 : 18000, 0.05);
    if (this.panting) set(this.panting.gain, under || this.speaking ? 0 : 0.75 * clamp((this.effort - 0.3) / 0.55, 0, 1), this.speaking ? 0.05 : 0.5);
    const lively = Math.max(pace, air), room = (1 - 0.38 * this.duck) * (1 - 0.24 * this.talk) * (1 - 0.3 * this.loom) * (menu ? 1 : 0.86 + 0.18 * lively);
    set(this.music.gain, this.volumes.music * on * (paused ? 0.4 : room), this.duck > 0.6 ? 0.02 : this.talk > 0.3 ? 0.06 : 0.18);
    // Under water everything above is a dull rumble.
    set(this.air.frequency, under ? 260 : air ? 7600 : 18000, under ? 0.04 : 0.16);
    // Dull while paused, under water and in a fall; opens up as a wave comes nearer. The barrel swallows it, and spits it out again.
    const open = this.state === 'calm' ? 7000 : this.state === 'approach' ? 7000 + 11000 * this.threat : 18000;
    set(this.tone.frequency, paused ? 1300 : menu ? 18000 : this.state === 'wipeout' ? 420 : under ? 700 : tube ? 1500 : this.state === 'recovery' ? 3200 : open, under || this.state === 'wipeout' ? 0.08 : tube ? 0.3 : this.state === 'ride' ? 0.16 : 0.5);
    // The bass thins out before a giant and in a long flight; the landing brings it back.
    set(this.lift.frequency, menu ? 20 : air && player.airTime > 0.7 ? 190 : 20 + 170 * this.loom, air || this.loom > 0.05 ? 0.35 : 0.02);
    set(this.deep.gain.gain, under ? 0.6 : 0, under ? 0.05 : 0.2);
    set(this.hall.gain, tube * 0.75, 0.25);
    set(this.hallMusic.gain, tube * 0.55, 0.3);
    // The heart: heard under water and when it gets serious.
    if (around.pulse > 0.42 && this.beat <= 0.42 && play) this.thump(0.5 * around.pulse * (under ? 1.3 : 0.8), 66, 38, 0.17);
    this.beat = around.pulse;

    // --- The board in the water, from where the board is.
    this.boardSpot.put(this.body);
    const cut = riding * (0.03 + 0.2 * pace) + (player.mode === 'paddle' ? 0.012 * Math.min(1, player.speed / 5) : 0);
    set(this.hiss.gain.gain, cut * 0.8);
    set(this.hiss.filter.frequency, 600 + 2100 * pace + 500 * turn);
    set(this.spray.gain.gain, riding * turn ** 1.4 * (0.07 + 0.25 * pace));
    set(this.spray.filter.frequency, 3400 - 1400 * turn);
    const [rush, ...boards] = this.beds.rush!;
    rush.spot.put(this.body);
    set(rush.gain.gain, riding * (0.04 + 0.55 * pace ** 1.3) * (1 + 0.35 * turn));
    if (rush.loop) set(rush.loop.playbackRate, 0.78 + 0.5 * pace + 0.12 * turn, 0.15);
    this.chatter(player, riding * pace, now, dt);

    this.blow(player, ears, weather, { under, air, tube }, now, set);
    set(this.rain.gain.gain, 0.055 * clamp((weather.storm - 0.25) / 0.6, 0, 1), 0.8);

    const near = player.surface.height > 1 ? Math.exp(-Math.max(0, player.surface.breakDistance) / 3) * clamp(player.surface.height / 7, 0, 1) : 0;
    set(this.boom.gain.gain, 0.07 + Math.max(0.8 * near, 0.95 * this.loom) + 0.3 * tube + 0.12 * weather.storm);
    set(this.boom.filter.frequency, 85 + 120 * Math.max(near, 0.7 * this.loom));

    const shore = clamp(1 - (560 - ears.position.z) / 500, 0, 1);
    const bed = (name: Bed, i: number, level: number, time: number) => set(this.beds[name]![i].gain.gain, level, time);
    this.beds.surf![0].spot.put(v3(ears.position.x, 0, ears.position.z + 300));
    bed('surf', 0, 0.2 + 0.45 * shore, 0.6);
    for (const i of [0, 1]) bed('lap', i, riding * pace > 0.1 || air ? 0 : 0.24, 0.5);
    // Inside: the roof overhead, and the curtain that comes down between the rider and the shore.
    const w = player.riding ?? next?.wave;
    if (w && tube) {
      const [roof, curtain] = this.beds.cave!;
      roof.spot.put(addScaled(ears.position, v3(-0.4 * w.dirX, 1, -0.4 * w.dirZ), 3));
      curtain.spot.put(addScaled(ears.position, v3(w.dirX, -0.1, w.dirZ), 4));
    }
    bed('cave', 0, tube * 0.75, 0.25);
    bed('cave', 1, tube * 0.65, 0.25);

    // --- Surf on the nearest rock, and the echo it gives.
    const rock = around.rock, reach = rock ? Math.max(0, Math.hypot(rock.at.x - ears.position.x, rock.at.z - ears.position.z) - rock.size) : 99;
    if (rock) this.beds.rocks![0].spot.put(rock.at);
    bed('rocks', 0, rock ? 0.75 * clamp(rock.size / 5, 0.3, 1.2) / (1 + (reach / 9) ** 1.5) : 0, 0.3);
    this.cliff += ((rock ? clamp(rock.size / 9, 0, 1) * clamp(1 - reach / 42, 0, 1) : 0) - this.cliff) * Math.min(1, dt * 2);
    set(this.cliffs.gain, under ? 0 : 0.85 * this.cliff, 0.2);

    // --- Boards that go by.
    const close = around.others.filter((o) => o.gliding).map((o) => ({ o, far: Math.hypot(o.position.x - ears.position.x, o.position.y - ears.position.y, o.position.z - ears.position.z) })).sort((a, b) => a.far - b.far).slice(0, BOARDS);
    for (const s of boards) {
      const mine = close.find((c) => this.known.get(c.o) === s) ?? close.find((c) => !boards.some((b) => this.known.get(c.o) === b));
      if (mine) {
        for (const c of close) if (c !== mine && this.known.get(c.o) === s) this.known.delete(c.o);
        this.known.set(mine.o, s);
        s.spot.put(mine.o.position);
        const v = mine.o.velocity, speed = Math.hypot(v.x, v.z), d = addScaled(mine.o.position, ears.position, -1), own = player.pose.velocity;
        const away = (d.x * (v.x - own.x) + d.z * (v.z - own.z)) / Math.max(1, mine.far);
        set(s.gain.gain, (0.55 * clamp(speed / 18, 0, 1.2)) / (1 + (mine.far / 7) ** 1.4), 0.12);
        if (s.loop) set(s.loop.playbackRate, ((0.85 + 0.25 * clamp(speed / 22, 0, 1)) * 340) / (340 + 1.6 * away), 0.1);
      } else set(s.gain.gain, 0, 0.3);
    }

    this.listenToWaves(sea, ears, around.rogue, dt, set);
    this.soundtrack!.update(scene);
    if (!paused && on) {
      if (weather.night < 0.4 && weather.storm < 0.4) this.gulls(now, under, shore, around.gull);
      if (weather.storm > 0.3 && weather.strike.age < this.struck) this.thunder(weather.strike.near * weather.storm);
      this.struck = weather.strike.age;
      this.spinning(player, dt);
    }
  }

  /**
   * The air that comes towards the rider: speed and weather together. At first it
   * only sighs, then it beats on the ears and in the end it whistles. The ear that
   * is turned into it hears more.
   */
  private blow(player: PlayerController, ears: Ears, weather: Weather, now: { under: boolean; air: number; tube: number }, time: number, set: (p: AudioParam, v: number, time?: number) => void): void {
    const v = player.pose.velocity, moving = player.mode !== 'wipeout' && player.mode !== 'dive' ? 1 : 0;
    const x = v.x * moving - player.wind.x, y = v.y * moving, z = v.z * moving - player.wind.z, speed = Math.hypot(x, y, z) || 1;
    const goal = clamp((speed - 6) / 20, 0, 1.15);
    this.rushing += (goal - this.rushing) * 0.12;
    const r = this.rushing, { wind, storm } = weather, gust = 0.5 + 0.3 * Math.sin(time * 0.53) + 0.2 * Math.sin(time * 1.37 + 1), side = (x * ears.right.x + z * ears.right.z) / speed;
    // Inside the barrel it is still, but for the breath of the wave.
    const shelter = 1 - 0.7 * now.tube, flutter = 0.82 + 0.18 * Math.sin(time * 6.1) * Math.sin(time * 2.3 + 1);
    [-1, 1].forEach((ear, i) => {
      const turned = clamp(1 + 0.75 * ear * side, 0.25, 1.75), swell = 1 + 0.22 * Math.sin(time * (0.7 + 0.2 * i) + i * 2);
      const sigh = this.beds.wind![i], beat = this.beds.buffet![i];
      set(sigh.gain.gain, (0.03 + 0.07 * wind + storm * (0.12 + 0.25 * gust) + 0.4 * r ** 1.3 + 0.16 * now.air * r) * turned * swell * shelter, now.air ? 0.1 : 0.22);
      set(beat.gain.gain, (0.62 * r ** 1.9 * flutter + 0.12 * storm * gust) * turned * shelter, 0.12);
      if (sigh.loop) set(sigh.loop.playbackRate, 0.86 + 0.42 * r + 0.1 * storm * gust, 0.25);
      if (beat.loop) set(beat.loop.playbackRate, 0.8 + 0.55 * r, 0.25);
    });
    set(this.wind.gain.gain, (0.3 * Math.max(0, r - 0.35) ** 1.6 + 0.05 * now.air * r + 0.05 * storm * gust) * shelter, 0.2);
    set(this.wind.filter.frequency, 420 + 44 * speed + 150 * storm * gust + 60 * Math.sin(time * 0.9) + 35 * Math.sin(time * 2.7), 0.12);
  }

  /** The belly of the board slaps on every ripple it runs over. */
  private chatter(player: PlayerController, fast: number, now: number, dt: number): void {
    const v = player.pose.velocity.y, bump = Math.abs(v - this.ride);
    this.ride += (v - this.ride) * (1 - Math.exp(-9 * dt));
    if (fast < 0.1 || bump < 0.45 || now < this.chatterAt || this.muted) return;
    this.chatterAt = now + 0.07 + 0.16 * Math.random();
    this.shot('slap', clamp(0.05 + 0.13 * bump, 0, 0.32) * (0.4 + 0.6 * fast), { at: this.body, near: 14, rate: 1.25 + 0.3 * Math.random() });
  }

  /** Every half turn in the air goes past the ears, left and right in turn. */
  private spinning(player: PlayerController, dt: number): void {
    const turned = player.mode === 'air' ? Math.abs(player.spin) + Math.abs(player.flip) : 0;
    if (turned < this.whirl) this.whirl = turned;
    if (turned - this.whirl < 2.7 || dt === 0) return;
    this.whirl = turned;
    this.swing = -this.swing;
    this.shot('whoosh', 0.5, { from: v3(this.swing, 0.25, 0.4), rate: 0.8 + 0.3 * this.rushing });
  }
  private swing = 1;

  /** Which of the six states the moment belongs to. */
  private sense(player: PlayerController, sea: OceanSimulation): void {
    const p = player.pose.position, now = sea.time;
    let threat = 0;
    for (const s of sea.waves.states) {
      if (s.amp < 1.1) continue;
      const w = s.wave, dx = p.x - s.x, dz = p.z - s.z;
      const ahead = dx * w.dirX + dz * w.dirZ, along = Math.abs(dx * w.dirZ - dz * w.dirX);
      if (ahead < -4 || along > w.halfWidth * 1.05) continue;
      const seconds = ahead / w.speed;
      threat = Math.max(threat, clamp((13 - seconds) / 9, 0, 1) * clamp((s.amp - 0.6) / 4, 0.15, 1));
    }
    this.threat = threat;
    if (player.mode === 'wipeout') {
      this.state = 'wipeout';
      this.surfaced = now;
    } else if (player.mode === 'ride' || player.mode === 'air') this.state = player.rideTime < 2 && player.mode === 'ride' ? 'takeoff' : 'ride';
    else if (now - this.surfaced < 7 && now >= this.surfaced) this.state = 'recovery';
    else {
      if (threat > 0.24) this.felt = now;
      // A wave that has just passed is not forgotten at once.
      this.state = threat > 0.24 || (now - this.felt < 5 && now >= this.felt) ? 'approach' : 'calm';
    }
  }

  /** The loudest rolling waves get a voice each, from where their foam is nearest. */
  private listenToWaves(sea: OceanSimulation, ears: Ears, rogue: Wave | null, dt: number, set: (p: AudioParam, v: number, time?: number) => void): void {
    const from = ears.position, heard: { s: WaveState; loud: number; at: Vec3; far: number }[] = [];
    for (const s of sea.waves.states) {
      if (s.amp < 0.7) continue;
      const w = s.wave, dx = from.x - s.x, dz = from.z - s.z;
      const along = dx * w.dirZ - dz * w.dirX;
      const left = Math.min(w.reachLeft, w.peelLeft * s.since), right = Math.min(w.reachRight, w.peelRight * s.since);
      const rolls = s.since > 0 && left > 0;
      const on = rolls ? clamp(along, -left, right) : clamp(along, -w.halfWidth, w.halfWidth);
      // It is heard from its crest, so a tall one stands over the ears.
      const at = v3(s.x + w.dirZ * on, 0.8 * s.amp, s.z - w.dirX * on), far = Math.hypot(at.x - from.x, at.z - from.z);
      // The one that is after the player is heard before it breaks.
      const loud = Math.max(rolls ? 1 : 0.13, w === rogue ? 0.7 : 0) * Math.min(1.5, (s.amp / 5) ** 1.15) / (1 + (far / 38) ** 1.35);
      heard.push({ s, loud, at, far });
      // The moment it throws: one crash, later the farther it is.
      if (rolls && s.since < 0.6 && !this.broken.has(w.breakTime)) {
        this.broken.add(w.breakTime);
        if (this.broken.size > 200) this.broken.clear();
        if (far < 420 && !ears.submerged) this.shot('crash', clamp(loud * 1.8, 0, 1), { at, near: 1e9, rate: clamp(1.25 - s.amp * 0.06, 0.6, 1.2) });
      }
      if (w === rogue && this.rogue !== rogue && !ears.submerged) {
        // A deep warning from the side it comes from.
        this.rogue = rogue;
        this.shot('crash', 0.75, { at, near: 1e9, rate: 0.5 });
        this.shot('big', 0.4, { at, near: 1e9, rate: 0.55 });
      }
    }
    if (!rogue) this.rogue = null;
    heard.sort((a, b) => b.loud - a.loud);
    const top = heard.slice(0, VOICES);
    for (const v of this.voices) {
      const mine = top.find((h) => h.s.wave === v.wave);
      if (mine) continue;
      if (v.level < 0.02) v.wave = top.find((h) => !this.voices.some((o) => o.wave === h.s.wave))?.s.wave ?? null;
    }
    for (const v of this.voices) {
      const h = heard.find((o) => o.s.wave === v.wave), goal = h && top.includes(h) ? h.loud : 0;
      v.level += (goal - v.level) * Math.min(1, dt * 3);
      set(v.gain.gain, v.level * 0.95, 0.12);
      set(v.rumble.gain, v.level * 1.05, 0.12);
      if (!h) continue;
      v.spot.put(h.at);
      // Air swallows the highs over distance; big waves sound lower.
      set(v.filter.frequency, clamp((5200 / (1 + h.far / 70)) * (1.3 - 0.06 * h.s.amp), 220, 6500), 0.2);
    }
  }

  private gulls(now: number, under: boolean, shore: number, gull: () => Vec3 | null): void {
    if (now < this.gullAt) return;
    this.gullAt = now + 4 + Math.random() * 13;
    const at = under ? null : gull();
    if (at) this.shot('gull', (0.3 + 0.35 * Math.random()) * (0.7 + 0.3 * shore), { at, near: 38, rate: 0.92 + Math.random() * 0.16, steady: true });
  }

  /** Rolls in after the light, later and duller the farther away it was. */
  private thunder(near: number): void {
    const t = this.ctx!.currentTime + 0.5 + 3.2 * (1 - near), seconds = 5.5 - 1.5 * near;
    const spot = this.space.spot(this.air, v3(Math.random() * 1.6 - 0.8, 0.7, 0.4), true);
    const s = this.ctx!.createBufferSource(), filter = this.filter('lowpass', 90, 0.5), gain = this.gain(0.0001, spot.node);
    s.buffer = this.brown;
    s.loop = true;
    s.connect(filter).connect(gain);
    filter.frequency.setValueAtTime(180 + 700 * near * near, t);
    filter.frequency.exponentialRampToValueAtTime(70, t + seconds * 0.7);
    const level = 0.3 + 0.65 * near;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.35 - 0.27 * near);
    // It rumbles on in a few waves.
    for (let i = 1; i <= 4; i++) gain.gain.linearRampToValueAtTime(level * 0.62 ** i * (i % 2 ? 0.7 : 1.5), t + (seconds * i) / 5);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.start(t, Math.random() * NOISE_SECONDS);
    s.stop(t + seconds);
    s.onended = () => {
      gain.disconnect();
      this.space.free(spot);
    };
  }
  /** Drops that reach the lens. */
  private drops(n: number, level: number): void {
    for (let i = 0; i < n; i++) this.shot('drip', level * (0.5 + 0.5 * Math.random()), { delay: 0.22 + Math.random() * 0.8, rate: 1.3 + Math.random() * 0.5, from: this.somewhere() });
  }
  private somewhere(): Vec3 {
    return v3(Math.random() * 2 - 1, Math.random() * 0.8 - 0.2, 0.5);
  }

  // ---- Things that happen ----
  /** A wave breaks on a rock. */
  impact(p: Vec3, power: number): void {
    if (!this.ctx || this.muted) return;
    this.shot('crash', power * 0.9, { at: p, near: 28, rate: 1.3 - 0.45 * power });
  }

  /** What the others do and shout. `her` = a woman's voice. */
  onOther(e: PlayerEvent | { type: 'cheer'; big: boolean }, at: Vec3, her: boolean, index: number): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const cry = (hers: Shot, his: Shot, level: number, delay = 0) => {
      if (now < this.cheeredAt) return;
      this.cheeredAt = now + 3.2;
      // Each of them has a voice of their own.
      this.shot(her ? hers : his, level, { at, near: 17, rate: 0.9 + 0.055 * ((index * 3) % 5), delay, steady: true });
      this.heard.push(her ? hers : his);
    };
    switch (e.type) {
      case 'cheer':
        // On the beat, like people who hear the same music.
        this.cheeredAt = Math.min(this.cheeredAt, now);
        cry(e.big && index % 3 === 0 ? 'herLaugh' : 'herJoy', 'joy', e.big ? 1 : 0.75, this.soundtrack!.until(8));
        if (e.big) this.shot('cheers', 0.4, { at, near: 17, steady: true });
        break;
      case 'launch':
        this.shot('splash', 0.35, { at, near: 9, rate: 1.1 });
        if (e.speed > 9 && Math.random() < 0.16) cry('herJoy', 'joy', 0.7, 0.35);
        break;
      case 'land':
        this.shot('slap', 0.5, { at, near: 9 });
        this.shot('splash', 0.6, { at, near: 11, rate: 0.95 });
        if (e.quality !== 'sketchy' && e.air > 1 && Math.random() < 0.2) cry(index % 4 ? 'herJoy' : 'herLaugh', index % 4 ? 'joy' : 'laugh', 0.6, 0.3);
        break;
      case 'turn':
        this.shot('wash', 0.4 * e.power, { at, near: 9, rate: 1.15 });
        break;
      case 'wipeout':
        cry('herGasp', 'no', 0.8);
        this.shot('big', 0.7, { at, near: 13, rate: 0.95 });
        break;
      case 'splash':
        this.shot('splash', 0.3 * e.power, { at, near: 9 });
        break;
    }
  }

  onEvent(e: PlayerEvent): void {
    if (!this.ctx || this.muted) return;
    const at = { ...this.body }, beside = (side: number) => addScaled(at, this.last.right, side);
    switch (e.type) {
      case 'stroke':
        this.shot('drip', 0.14 + 0.2 * e.power, { at: beside(1.6 * e.side), rate: 0.8 + Math.random() * 0.35 });
        break;
      case 'splash':
        this.shot('splash', clamp(0.2 + 0.6 * e.power, 0, 1), { at: e.position, near: 40, rate: 1.15 - 0.3 * e.power });
        break;
      case 'takeoff':
        this.sweep(0.22, 300, 1500, 0.7);
        this.shot('wash', 0.45, { at, near: 40, rate: 0.9 });
        break;
      case 'turn':
        this.shot('wash', 0.28 + 0.5 * e.power, { at, near: 40, rate: 1.2 - 0.2 * e.power });
        this.shot('slap', 0.3 * e.power, { at, near: 40, rate: 0.85 });
        if (e.power > 0.7) this.shot('splash', 0.35 * e.power, { at: beside(Math.random() < 0.5 ? 4 : -4), near: 40, rate: 1.25 });
        break;
      case 'stand':
        this.shot('drip', 0.35, { rate: 0.7 });
        break;
      case 'launch':
        this.sweep(0.26 + 0.012 * e.speed, 500, 3200, 0.5);
        this.shot('wash', 0.05 * Math.min(9, e.height), { rate: 1.25 });
        this.shot('slap', 0.45, { rate: 1.05 });
        if (e.over && e.height > 5) this.shot('big', 0.5, { rate: 1.2 });
        this.drops(3, 0.3);
        break;
      case 'board':
        this.sweep(0.17, e.kind === 'spin' ? 700 : 400, e.kind === 'spin' ? 2400 : 1200, e.kind === 'spin' ? 0.7 : 0.35);
        break;
      case 'land': {
        // From a hop to a drop from the sky.
        const hard = clamp((e.slam ?? 8) / 14, 0.35, 1.4) * (e.quality === 'sketchy' ? 1.15 : 1);
        this.shot('slap', 0.8 * hard, { rate: 0.95 - 0.2 * hard });
        this.shot('splash', 0.72 * hard, { rate: 0.98 - 0.2 * hard });
        if (hard > 0.6) this.shot('big', 0.75 * hard, { rate: 1.05 - 0.25 * hard, delay: 0.02 });
        // It comes down again on both sides.
        for (const side of [-1, 1]) this.shot('splash', 0.34 * hard, { rate: 1.2, at: beside(side * 6), near: 40, delay: 0.18 + Math.random() * 0.25 });
        this.shot('wash', 0.4 * hard, { rate: 1.1 });
        if (hard > 0.85) this.shot('crash', 0.42 * hard, { rate: 1.2 });
        this.thump(0.6 * hard, 125 - 20 * hard, 48 - 10 * hard, 0.22 + 0.14 * hard);
        this.drops(Math.round(5 * hard), 0.34);
        this.duck = Math.min(1, hard);
        if (e.quality !== 'sketchy') this.chime(e.quality === 'perfect' ? [880, 1174.7] : [880], 0.05, this.soundtrack!.until(8));
        break;
      }
      case 'barrel':
        this.chime([587.3, 880, 1174.7], 0.05, this.soundtrack!.until(8));
        // Out into the open: the air and the music come back at once.
        this.shot('whoosh', 0.8, { from: v3(0, 0.2, 1), rate: 0.6 });
        this.shot('wash', 0.5, { at, near: 40, rate: 1.1 });
        break;
      case 'dive':
        this.shot('splash', 0.45, { rate: 0.75 });
        this.shot('bubble', 0.6, { delay: 0.25, rate: 0.85, dry: true });
        break;
      case 'surface':
        this.shot('big', 0.5, { rate: 1.05 });
        this.shot('splash', 0.4, { rate: 0.95 });
        break;
      case 'swim':
        this.shot('splash', 0.5, { rate: 0.9 });
        break;
      case 'mounted':
        this.shot('drip', 0.35, { rate: 0.75 });
        this.thump(0.2, 150, 80, 0.14);
        break;
      case 'kickout':
        this.shot('wash', 0.3, {});
        break;
      case 'wipeout': {
        const size = clamp(e.height / 7, 0.35, 1);
        this.shot('crash', 0.9 * size, { rate: 1.05 - 0.35 * size });
        this.shot('big', 0.95, { rate: 0.75 });
        this.shot('slap', 0.8, { rate: 0.7 });
        this.thump(0.95 * size, 84, 28, 0.7);
        this.duck = 1;
        for (let i = 0; i < 5; i++) this.shot('bubble', 0.7 * size, { delay: 0.35 + i * 0.4 + Math.random() * 0.3, rate: 0.55 + Math.random() * 0.5, from: this.somewhere(), dry: true });
        break;
      }
    }
  }

  /** The next take: every one is heard once before any comes again, and never the same twice in a row. */
  private take(kind: Shot): Clip | null {
    const takes = this.clips[kind];
    if (!takes) return null;
    let bag = this.bags[kind];
    if (!bag?.length) {
      const last = bag ? this.lastTake[kind] : undefined;
      bag = takes.map((_, i) => i).sort(() => Math.random() - 0.5);
      if (bag.length > 1 && bag.at(-1) === last) bag.reverse();
      this.bags[kind] = bag;
    }
    return takes[(this.lastTake[kind] = bag.pop()!)];
  }
  private readonly lastTake: Partial<Record<Shot, number>> = {};

  /** The rider cries out. A new cry takes the breath from the one before. */
  speak(v: Voiced): void {
    if (!this.ctx || this.muted) return;
    const c = this.take(v.cry), t = this.ctx.currentTime;
    if (!c) return;
    this.speaking?.gain.gain.setTargetAtTime(0, t, 0.03);
    const s = this.ctx.createBufferSource(), gain = this.gain(0.3 + 0.7 * v.level, this.throat);
    s.buffer = c.buffer;
    // The same take never sounds quite the same.
    s.playbackRate.value = 0.94 + Math.random() * 0.11 + 0.03 * v.level;
    s.connect(gain);
    s.start(t, c.at, c.seconds);
    const mine = (this.speaking = { source: s, gain });
    s.onended = () => {
      gain.disconnect();
      if (this.speaking === mine) this.speaking = null;
    };
    this.heard.push(v.cry);
    if (this.heard.length > 30) this.heard.shift();
  }
  /** The last cries, for tests. */
  readonly heard: string[] = [];

  /** Plays one of the recordings of a kind: at its place, later and duller the farther away that is. */
  private shot(kind: Shot, level: number, { at, from, near = 40, rate = 1, delay = 0, dry = false, steady = false }: ShotOptions): void {
    const l = this.last.position, far = at ? Math.hypot(at.x - l.x, at.y - l.y, at.z - l.z) : 0, loud = level / (1 + (far / near) ** 1.3);
    const c = loud < 0.01 || this.playing >= 48 ? null : this.take(kind);
    if (!c) return;
    const ctx = this.ctx!, s = ctx.createBufferSource(), tone = this.filter('peaking', 700 * 5 ** Math.random(), 0.7), out = dry ? this.effects : this.air;
    const spot = at || from ? this.space.spot(out, (at ?? from)!, !at) : null, p = spot?.node ?? out;
    const dull = far > 25 ? this.filter('lowpass', clamp(16000 / (1 + far / 60), 900, 16000), 0.4) : null;
    dull?.connect(p);
    const g = this.gain(loud * 1.5 * (steady ? 1 : 0.85 + Math.random() * 0.3), dull ?? p);
    // Pitch, colour and loudness differ a little every time.
    tone.gain.value = steady ? 0 : Math.random() * 9 - 4.5;
    s.buffer = c.buffer;
    s.playbackRate.value = rate * (steady ? 0.98 + Math.random() * 0.04 : 0.88 + Math.random() * 0.24);
    s.connect(tone).connect(g);
    s.start(ctx.currentTime + delay + far / 340, c.at, c.seconds);
    this.playing++;
    s.onended = () => {
      this.playing--;
      g.disconnect();
      dull?.disconnect();
      if (spot) this.space.free(spot);
    };
  }
  /** Recordings that sound right now. */
  private playing = 0;

  private voice(type: BiquadFilterType, to: AudioNode) {
    const s = this.ctx!.createBufferSource(), filter = this.filter(type, 800, 1), gain = this.gain(0.0001, to);
    s.buffer = this.white;
    s.connect(filter).connect(gain);
    s.start(this.ctx!.currentTime, Math.random() * (NOISE_SECONDS - 3));
    s.onended = () => gain.disconnect();
    return { source: s, filter, gain };
  }
  private sweep(level: number, from: number, to: number, seconds: number): void {
    const t = this.ctx!.currentTime, { source, filter, gain } = this.voice('bandpass', this.air);
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds * 0.6);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + seconds * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.stop(t + seconds);
  }
  private note(type: OscillatorType, at: number, from: number, to: number, seconds: number, level: number, attack: number): void {
    const osc = this.ctx!.createOscillator(), gain = this.gain(0.0001, this.effects);
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(gain);
    osc.start(at);
    osc.stop(at + seconds);
    osc.onended = () => gain.disconnect();
  }
  private thump(level: number, from: number, to: number, seconds: number): void {
    this.note('sine', this.ctx!.currentTime, from, to, seconds, level, 0.008);
  }
  /** Notes of the soundtrack's key. */
  private chime(notes: number[], level: number, delay = 0): void {
    notes.forEach((f, i) => this.note('triangle', this.ctx!.currentTime + 0.03 + delay + i * 0.09, f, f, 0.7, level, 0.01));
  }

  /** Current output level, for tests: peak and RMS of the last 40 ms, and RMS at the left and the right ear. */
  level(): { peak: number; rms: number; ears: [number, number] } {
    if (!this.ctx) return { peak: 0, rms: 0, ears: [0, 0] };
    let peak = 0;
    const ears = this.meter.map((m) => {
      const data = new Float32Array(m.fftSize);
      m.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) {
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
      }
      return Math.sqrt(sum / data.length);
    }) as [number, number];
    return { peak, rms: Math.hypot(...ears) / Math.SQRT2, ears };
  }
  /** The music now, for tests. */
  tracks() {
    return { scene: this.soundtrack?.playing, ...this.soundtrack?.report() };
  }
}
