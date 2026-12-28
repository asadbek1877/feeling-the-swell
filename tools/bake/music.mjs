// The soundtrack of the game, written and rendered here: six stems that start
// together and loop, so the game can fade them in and out with what happens.
// 100 beats a minute, 32 bars, D major. Used by tools/bake/audio.mjs.
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

export const RATE = 44100;
const BEAT = 0.6, BAR = 4 * BEAT, BARS = 32;
export const LENGTH = BARS * BAR;
const TAIL = 9, N = Math.round(LENGTH * RATE), ALL = N + TAIL * RATE;

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = () => rnd() * 2 - 1;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const track = () => [new Float32Array(ALL), new Float32Array(ALL)];

// Two bars each. [bass note, voicing]
const D = [38, [57, 62, 64, 66, 69]], AC = [37, [57, 61, 64, 69, 71]], BM = [35, [59, 62, 66, 69, 73]], G = [31, [59, 62, 67, 69, 74]];
const DF = [42, [57, 62, 66, 69, 74]], G2 = [43, [59, 62, 66, 69, 74]], EM = [40, [59, 62, 64, 67, 74]], A = [33, [57, 61, 64, 69, 76]], AS = [33, [57, 62, 64, 69, 74]];
const CHORDS = [D, AC, BM, G, DF, G2, EM, AS, BM, G, D, AC, BM, G, EM, A];
const chordAt = (bar) => CHORDS[Math.floor(bar / 2) % 16];

/** One-pole low-pass with a cutoff that may move. */
class Low {
  y = 0;
  run(x, f) { this.y += (x - this.y) * (1 - Math.exp((-6.2832 * f) / RATE)); return this.y; }
}
/** State-variable filter: returns [low, band, high]. */
class Filter {
  l = 0; b = 0;
  run(x, f, q) {
    const g = Math.tan((Math.PI * Math.min(f, 18000)) / RATE), k = 1 / q, a = 1 / (1 + g * (g + k));
    const h = (x - (g + k) * this.b - this.l) * a, bp = g * h + this.b, lp = g * bp + this.l;
    this.b = g * h + bp; this.l = g * bp + lp;
    return [lp, bp, h];
  }
}
const saw = (p, dt) => {
  let v = 2 * p - 1;
  if (p < dt) { const t = p / dt; v -= t + t - t * t - 1; } else if (p > 1 - dt) { const t = (p - 1) / dt; v -= t * t + t + t + 1; }
  return v;
};
const put = (out, i, v, pan) => {
  if (i >= ALL) return;
  out[0][i] += v * Math.cos(((pan + 1) * Math.PI) / 4) * 1.2;
  out[1][i] += v * Math.sin(((pan + 1) * Math.PI) / 4) * 1.2;
};

/** Plucked string: noise that goes round a delay line and loses its highs. */
function pluck(out, at, midi, level, { ring = 0.996, bright = 0.5, pan = 0, seconds = 3, vibrato = 0, pick = 0.18, muted = false, drive = 0 } = {}) {
  const f = hz(midi), size = RATE / f, n = Math.ceil(size) + 4, line = new Float32Array(n), start = Math.round(at * RATE), last = Math.min(ALL - start, Math.round(seconds * RATE));
  const soft = new Low();
  for (let i = 0; i < n; i++) line[i] = soft.run(noise(), 900 + 7000 * bright);
  // The pick is not at the end of the string: some overtones are missing.
  const gap = Math.max(1, Math.round(size * pick)), first = line.slice();
  for (let i = 0; i < n; i++) line[i] = (first[i] - first[(i + gap) % n]) * 0.7;
  let w = 0, before = 0;
  const body = new Filter(), loss = muted ? 0.972 : ring;
  for (let i = 0; i < last; i++) {
    const d = size * (1 + vibrato * 0.0035 * Math.sin(i / RATE * 34) * Math.min(1, i / RATE / 0.25)) - 0.5;
    let r = w - d; while (r < 0) r += n;
    const k = Math.floor(r), t = r - k, x = line[k % n] * (1 - t) + line[(k + 1) % n] * t;
    const y = (x * (0.5 + 0.5 * bright * 0.9) + before * (0.5 - 0.5 * bright * 0.9)) * loss;
    before = x; line[w] = y; w = (w + 1) % n;
    let v = x + 0.45 * body.run(x, 210, 1.2)[1];
    if (drive) v = Math.tanh(v * drive) / Math.tanh(drive);
    const end = Math.min(1, (last - i) / (0.02 * RATE));
    put(out, start + i, v * level * end, pan);
  }
}

/** Eight delay lines that feed each other: a hall. */
function reverb(input, { seconds = 3, damp = 4500, mix = 0.3, pre = 0.02, low = 120 }) {
  const size = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map((v) => Math.round(v * 1.55)), lines = size.map((s) => new Float32Array(s)), at = size.map(() => 0);
  const keep = size.map((s) => 10 ** ((-3 * s) / RATE / seconds)), d = size.map(() => new Low()), cut = [new Low(), new Low()], p = Math.round(pre * RATE);
  const out = [new Float32Array(ALL), new Float32Array(ALL)], r = new Float32Array(8);
  for (let i = 0; i < ALL; i++) {
    const inL = i >= p ? input[0][i - p] : 0, inR = i >= p ? input[1][i - p] : 0;
    let sum = 0;
    for (let k = 0; k < 8; k++) { r[k] = d[k].run(lines[k][at[k]], damp) * keep[k]; sum += r[k]; }
    sum *= 0.25;
    for (let k = 0; k < 8; k++) { lines[k][at[k]] = (k % 2 ? inR : inL) * 0.35 + r[k] - sum; at[k] = (at[k] + 1) % size[k]; }
    const l = r[0] + r[2] + r[4] + r[6], q = r[1] + r[3] + r[5] + r[7];
    out[0][i] = input[0][i] * (1 - mix * 0.5) + (l - cut[0].run(l, low)) * mix;
    out[1][i] = input[1][i] * (1 - mix * 0.5) + (q - cut[1].run(q, low)) * mix;
  }
  return out;
}
/** Echo that hops from side to side. */
function echo(input, time, feedback, mix) {
  const n = Math.round(time * RATE), l = new Float32Array(ALL), r = new Float32Array(ALL), a = new Low(), b = new Low();
  for (let i = 0; i < ALL; i++) {
    const pl = i >= n ? l[i - n] : 0, pr = i >= n ? r[i - n] : 0;
    l[i] = (input[0][i] + input[1][i]) * 0.5 + a.run(pr, 2600) * feedback;
    r[i] = b.run(pl, 2600) * feedback;
  }
  return [0, 1].map((c) => { const o = new Float32Array(ALL), e = c ? r : l; for (let i = 0; i < ALL; i++) o[i] = input[c][i] + (i >= n ? e[i - n] : 0) * mix; return o; });
}
/** The tail of the last bar rings on over the first one; then the level is set. */
function finish(t, rms, drive = 1) {
  const out = [new Float32Array(N), new Float32Array(N)];
  let sum = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) { const v = t[c][i] + (i < ALL - N ? t[c][N + i] : 0); out[c][i] = v; sum += v * v; }
  const gain = 10 ** (rms / 20) / Math.sqrt(sum / (2 * N));
  for (const c of out) for (let i = 0; i < N; i++) c[i] = Math.tanh(c[i] * gain * drive) / drive;
  return out;
}

// ---- 1. Warm strings under everything ----
function pad() {
  const out = track();
  for (let n = 0; n < 16; n++) {
    const [bass, notes] = CHORDS[n], start = Math.round(n * 2 * BAR * RATE), hold = 2 * BAR + 0.5;
    const voices = [bass + 12, ...notes];
    voices.forEach((m, v) => {
      for (let u = 0; u < 3; u++) {
        const f = hz(m) * 2 ** (((u - 1) * 7 + noise() * 2) / 1200), dt = f / RATE, pan = (u - 1) * 0.75 + (v - 2.5) * 0.08, f1 = new Low(), f2 = new Low();
        let p = rnd();
        const last = Math.round((hold + 2.6) * RATE);
        for (let i = 0; i < last; i++) {
          p += dt * (1 + 0.0012 * Math.sin(i / RATE * 5 + v)); if (p > 1) p -= 1;
          const t = i / RATE, swell = Math.min(1, t / 1.3) ** 1.5 * (t > hold ? Math.exp(-(t - hold) * 1.7) : 1);
          const cut = 420 + 620 * (0.5 - 0.5 * Math.cos((6.2832 * (t + n * 2 * BAR)) / (8 * BAR))) + (v > 3 ? 500 : 0);
          put(out, start + i, f2.run(f1.run(saw(p, dt), cut), cut * 1.4) * swell * (v === 0 ? 0.06 : 0.036), pan);
        }
      }
    });
    // Breath of air in the chord, like wind over the sea.
    const air = new Filter(), pick = hz(notes[4] + 12);
    for (let i = 0; i < 2 * BAR * RATE; i++) { const t = i / RATE; put(out, start + i, air.run(noise(), pick, 14)[1] * 0.012 * Math.sin((Math.PI * t) / (2 * BAR)) ** 2, Math.sin(t * 0.7) * 0.7); }
  }
  return finish(reverb(out, { seconds: 4.6, damp: 3800, mix: 0.5, pre: 0.03 }), -22);
}

// ---- 2. Clean guitar: open arpeggios with tremolo and echo ----
function guitar() {
  const out = track(), shape = [0, 2, 3, 4, 3, 2, 1, 3], other = [0, 3, 4, 2, 4, 3, 2, 1];
  for (let bar = 0; bar < BARS; bar++) {
    const [bass, notes] = chordAt(bar);
    if (bar % 2 === 0) pluck(out, bar * BAR, bass + 12, 0.34, { bright: 0.45, pan: -0.15, seconds: 4.2, ring: 0.9975 });
    (bar % 4 === 3 ? other : shape).forEach((k, i) => {
      const late = (i % 2 ? 0.018 : 0) + rnd() * 0.012;
      pluck(out, bar * BAR + (i * BEAT) / 2 + late, notes[k] + (bar >= 16 && i % 4 === 3 ? 12 : 0), (i % 4 === 0 ? 0.3 : 0.2) * (0.85 + rnd() * 0.3), { bright: 0.55 + rnd() * 0.12, pan: (k - 2) * 0.22, seconds: 2.6, ring: 0.9965 });
    });
  }
  for (let i = 0; i < ALL; i++) { const w = 0.86 + 0.14 * Math.sin((6.2832 * i) / RATE / (BEAT / 3)); out[0][i] *= w; out[1][i] *= 1.72 - w; }
  return finish(reverb(echo(out, BEAT * 0.75, 0.38, 0.32), { seconds: 2.8, damp: 5200, mix: 0.3 }), -23);
}

// ---- 3. Bass and palm-muted guitars: the drive ----
function pulse() {
  const out = track();
  const line = [0, 0, 0, 0, 0, 0, 7, 0];
  for (let bar = 0; bar < BARS; bar++) {
    const [bass, notes] = chordAt(bar);
    line.forEach((step, i) => {
      const f = hz(bass + (bass < 34 ? 12 : 0) + step), at = Math.round((bar * BAR + (i * BEAT) / 2) * RATE), dt = f / RATE, filter = new Filter();
      const last = Math.round(BEAT * 0.5 * RATE), accent = i % 4 === 0 ? 1 : 0.78;
      let p = 0;
      for (let k = 0; k < last; k++) {
        p += dt; if (p > 1) p -= 1;
        const t = k / RATE, e = Math.min(1, t / 0.004) * Math.exp(-t * 2.2) * Math.min(1, (last - k) / 500);
        const v = filter.run(saw(p, dt) * 0.6 + Math.sin(6.2832 * p) * 0.75, 260 + 900 * Math.exp(-t * 16) * accent, 1.1)[0];
        // Room for the kick.
        put(out, at + k, Math.tanh(v * 1.8) * 0.3 * e * accent * (i % 4 === 0 ? Math.min(1, 0.35 + t * 9) : 1), 0);
      }
    });
    for (let i = 0; i < 16; i++) {
      if (i % 8 === 4 || (i % 4 === 3 && bar % 2 === 0)) continue;
      const root = notes[0] - 12, m = [root, root + 7][i % 4 === 2 ? 1 : 0];
      for (const side of [-0.8, 0.8]) pluck(out, bar * BAR + (i * BEAT) / 4 + rnd() * 0.008, m, (i % 4 === 0 ? 0.24 : 0.14) * (0.8 + rnd() * 0.4), { muted: true, bright: 0.4, seconds: 0.22, pan: side, drive: 2.5, pick: 0.1 });
    }
  }
  return finish(reverb(out, { seconds: 0.9, damp: 3500, mix: 0.12, low: 260 }), -19, 1.2);
}

// ---- 4. Drums ----
function hit(out, at, make, seconds, pan = 0) {
  const start = Math.round(at * RATE), n = Math.round(seconds * RATE);
  for (let i = 0; i < n; i++) put(out, start + i, make(i / RATE) * Math.min(1, (n - i) / 200), pan);
}
const kick = (level) => { let p = 0; return (t) => { p += (46 + 120 * Math.exp(-t * 34)) / RATE; return (Math.sin(6.2832 * p) * Math.exp(-t * 7.5) + noise() * 0.25 * Math.exp(-t * 260)) * level; }; };
const snare = (level) => { const f = new Filter(), g = new Filter(); let p = 0; return (t) => { p += (182 + 60 * Math.exp(-t * 60)) / RATE; return (g.run(f.run(noise(), 1500, 0.6)[2], 7800, 0.7)[0] * 0.75 * Math.exp(-t * 15) + Math.sin(6.2832 * p) * 0.5 * Math.exp(-t * 24)) * level; }; };
const hat = (level, open) => { const f = new Filter(); return (t) => f.run(noise(), 7600, 0.9)[2] * Math.exp(-t * (open ? 9 : 55)) * level; };
const tom = (f, level) => { let p = 0; const low = new Low(); return (t) => { p += (f * (1 + 0.6 * Math.exp(-t * 28))) / RATE; return (Math.sin(6.2832 * p) * Math.exp(-t * 5.2) + low.run(noise(), 900) * 0.6 * Math.exp(-t * 30)) * level; }; };
const crash = (level) => { const f = new Filter(); return (t) => { const x = f.run(noise(), 5200, 0.6); return (x[2] * 0.7 + x[1] * 0.35) * Math.exp(-t * 1.7) * level; }; };
function drums() {
  const dry = track(), room = track();
  for (let bar = 0; bar < BARS; bar++) {
    const b = bar * BAR, last = bar % 8 === 7;
    for (const [s, v] of bar % 2 ? [[0, 1], [3, 0.6], [8, 0.95], [10, 0.75]] : [[0, 1], [6, 0.7], [8, 0.95]]) hit(dry, b + (s * BEAT) / 4, kick(0.66 * v), 0.6);
    if (!last) for (const s of [4, 12]) hit(room, b + (s * BEAT) / 4, snare(0.85), 0.4);
    else {
      hit(room, b + BEAT, snare(0.85), 0.4);
      [[8, 146], [9, 146], [10, 123], [11, 123], [12, 98], [13, 98], [14, 82], [15, 82]].forEach(([s, f], i) => hit(room, b + (s * BEAT) / 4, tom(f, 0.42 + i * 0.04), 0.7, 0.6 - i * 0.17));
    }
    for (let s = 0; s < 16; s++) if (!last || s < 8) hit(dry, b + (s * BEAT) / 4 + (s % 2 ? 0.014 : 0), hat((s % 4 === 2 ? 0.62 : s % 2 ? 0.26 : 0.42) * (0.85 + rnd() * 0.3), s === 14 && bar % 2 === 1), s === 14 ? 0.35 : 0.09, 0.3);
    if (bar % 8 === 0) hit(room, b, crash(0.8), 2.6, -0.25);
    if (bar % 16 === 8) hit(room, b, crash(0.6), 2.2, 0.35);
  }
  const wet = reverb(room, { seconds: 1.5, damp: 6500, mix: 0.34, low: 200 });
  for (let c = 0; c < 2; c++) for (let i = 0; i < ALL; i++) dry[c][i] += wet[c][i];
  return finish(dry, -19.5, 1.35);
}

// ---- 5. Tension: big low drums, a drone and a rising shimmer ----
function tension() {
  const out = track();
  for (let bar = 0; bar < BARS; bar++) {
    const b = bar * BAR;
    for (const [s, f, v] of bar % 2 ? [[0, 62, 1], [3, 70, 0.5], [6, 62, 0.75], [8, 55, 0.9], [11, 70, 0.55], [14, 78, 0.7]] : [[0, 62, 1], [6, 62, 0.65], [8, 55, 0.85], [14, 70, 0.5]]) hit(out, b + (s * BEAT) / 4, tom(f * 1.45, 0.4 * v), 1.1, (f - 64) * 0.03);
    for (let s = 0; s < 8; s++) hit(out, b + (s * BEAT) / 2, hat(0.16 + 0.16 * (bar % 4) / 3, false), 0.06, s % 2 ? 0.5 : -0.5);
  }
  const f = new Filter(), g = new Filter();
  let p = 0, q = 0, r = 0;
  for (let i = 0; i < N; i++) {
    const t = i / RATE, chord = chordAt(Math.floor(t / BAR)), four = (t % (4 * BAR)) / (4 * BAR);
    const base = hz(chord[0] < 34 ? chord[0] + 12 : chord[0]);
    p = (p + base / RATE) % 1; q = (q + (base * 1.4983) / RATE) % 1; r = (r + (base * 1.003) / RATE) % 1;
    const drone = f.run(saw(p, base / RATE) + saw(r, base / RATE) + 0.6 * saw(q, (base * 1.5) / RATE), 160 + 420 * four, 1.6)[0];
    put(out, i, drone * 0.075 * (0.8 + 0.2 * Math.sin(t * 6.2832 / (BEAT / 2))), 0);
    put(out, i, g.run(noise(), 900 + 5200 * four * four, 2.5)[1] * 0.16 * four * four, Math.sin(t * 1.9) * 0.6);
  }
  return finish(reverb(out, { seconds: 2.4, damp: 3000, mix: 0.3, low: 90 }), -21, 1.1);
}

// ---- 6. Surf guitar on top ----
// [bar, beat, note, beats, tremolo picking]
const TUNE = [
  [0, 0, 78, 1.5], [0, 1.5, 76, 0.5], [0, 2, 74, 2], [1, 0, 69, 1], [1, 1, 71, 0.5], [1, 1.5, 74, 2.5], [2, 0, 76, 1.5], [2, 1.5, 74, 0.5], [2, 2, 73, 1], [2, 3, 74, 1], [3, 0, 76, 3.5, 1],
  [4, 0, 78, 1.5], [4, 1.5, 81, 0.5], [4, 2, 78, 1], [4, 3, 76, 1], [5, 0, 74, 1], [5, 1, 73, 1], [5, 2, 71, 2], [6, 0, 74, 1.5], [6, 1.5, 71, 0.5], [6, 2, 69, 2], [7, 0, 67, 1], [7, 1, 69, 1], [7, 2, 71, 2, 1],
  [8, 0, 78, 1], [8, 1, 78, 0.5], [8, 1.5, 81, 1.5], [8, 3, 83, 1], [9, 0, 81, 2], [9, 2, 78, 2], [10, 0, 79, 1.5], [10, 1.5, 78, 0.5], [10, 2, 74, 2], [11, 0, 71, 1], [11, 1, 74, 1], [11, 2, 79, 2, 1],
  [12, 0, 79, 1], [12, 1, 78, 1], [12, 2, 76, 2], [13, 0, 74, 1], [13, 1, 76, 1], [13, 2, 71, 2], [14, 0, 74, 2], [14, 2, 76, 2], [15, 0, 73, 1], [15, 1, 76, 1], [15, 2, 81, 2, 1],
  [16, 0, 83, 2], [16, 2, 81, 1], [16, 3, 78, 1], [17, 0, 81, 3], [17, 3, 78, 1], [18, 0, 79, 2], [18, 2, 78, 1], [18, 3, 74, 1], [19, 0, 74, 4, 1],
  [20, 0, 78, 2], [20, 2, 81, 2], [21, 0, 86, 3, 1], [21, 3, 85, 1], [22, 0, 81, 1.5], [22, 1.5, 85, 0.5], [22, 2, 76, 2], [23, 0, 73, 1], [23, 1, 76, 1], [23, 2, 81, 2],
  [24, 0, 83, 1.5], [24, 1.5, 85, 0.5], [24, 2, 86, 2], [25, 0, 83, 1], [25, 1, 81, 1], [25, 2, 78, 2], [26, 0, 79, 2], [26, 2, 83, 2], [27, 0, 86, 4, 1],
  [28, 0, 86, 1], [28, 1, 83, 1], [28, 2, 79, 2], [29, 0, 78, 1], [29, 1, 76, 1], [29, 2, 74, 2], [30, 0, 73, 1], [30, 1, 76, 1], [30, 2, 81, 2, 1], [31, 0, 85, 2, 1], [31, 2, 81, 2, 1],
];
function lead() {
  const out = track();
  for (const [bar, beat, note, beats, fast] of TUNE) {
    const at = bar * BAR + beat * BEAT;
    if (fast) for (let i = 0; i < beats * 4; i++) pluck(out, at + (i * BEAT) / 4 + rnd() * 0.006, note, 0.2 + 0.12 * (i / (beats * 4)), { bright: 0.72, seconds: BEAT * 0.45, ring: 0.995, pick: 0.12, drive: 1.6, pan: 0.08 });
    else pluck(out, at, note, 0.34, { bright: 0.68, seconds: beats * BEAT + 0.5, ring: 0.9972, vibrato: beats > 1 ? 1 : 0.3, pick: 0.12, drive: 1.6, pan: 0.08 });
  }
  return finish(reverb(echo(out, BEAT * 0.5, 0.25, 0.22), { seconds: 2.6, damp: 5600, mix: 0.42, pre: 0.035 }), -22, 1.1);
}

const STEMS = { pad, guitar, pulse, drums, tension, lead };
export const STEM_NAMES = Object.keys(STEMS);

/** Renders one stem on a thread of its own; returns left and right. */
export const render = (name) =>
  new Promise((done, fail) => new Worker(new URL(import.meta.url), { workerData: { stem: name } }).once('message', done).once('error', fail));
if (!isMainThread && workerData?.stem) {
  const out = STEMS[workerData.stem]();
  parentPort.postMessage(out, out.map((c) => c.buffer));
}
