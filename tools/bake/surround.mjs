// What surrounds the rider: wind, rushing water, surf on rocks, and the voices of the other surfers.
// node tools/bake/surround.mjs <folder with the clips as <id>.wav>
// All clips are CC0 recordings from Freesound, taken from the FSD50K collection; ids and authors: CREDITS.md.
// Needs ffmpeg. Writes public/audio/bed-{wind,buffet,rush,rocks}.mp3, public/audio/crew.mp3 and data/crewVoices.json.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Give the folder with the clips, see CREDITS.md');
const RATE = 44100, root = new URL('../../', import.meta.url), work = mkdtempSync(join(tmpdir(), 'surround-'));
/** Loops carry this much of their other end on both sides, so the delay of the codec cannot make a gap. */
const WRAP = 0.25;

const read = (id, high, from, to, more = '') => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', join(source, `${id}.wav`), '-ss', String(from), '-to', String(to), '-af', `highpass=f=${high}${more}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const write = (name, data, rate = '96k') => {
  const raw = join(work, `${name}.f32`), out = decodeURIComponent(new URL(`public/audio/${name}.mp3`, root).pathname.slice(process.platform === 'win32' ? 1 : 0));
  writeFileSync(raw, Buffer.from(data.buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', raw, '-c:a', 'libmp3lame', '-b:a', rate, out]);
  console.log(name, (data.length / RATE).toFixed(1), 's', (statSync(out).size / 1024).toFixed(0), 'KB');
};

/** Loudness made even over `window` seconds, so that only the game decides when it blows. */
function level(x, window, strength) {
  const n = Math.round(window * RATE), out = new Float32Array(x.length), mean = rms(x);
  let sum = 0;
  for (let i = -n; i < x.length; i++) {
    if (i + n < x.length) sum += x[i + n] ** 2;
    if (i - n >= 0) sum -= x[i - n] ** 2;
    if (i >= 0) out[i] = x[i] * (mean / Math.sqrt(Math.max(1e-9, sum / (Math.min(i, n) + Math.min(x.length - i, n))))) ** strength;
  }
  return out;
}
/** name: seconds of the loop, loudness (dB), evenness, [clip, high-pass, from, weight, more filters]. */
const BEDS = {
  'bed-wind': [16, -19, 0.55, [[344887, 90, 0.3, 1]]],
  'bed-buffet': [12, -17, 0.4, [[382591, 32, 0.4, 1, ',lowpass=f=1400']]],
  'bed-rush': [11, -19, 0.7, [[348825, 220, 1.6, 1], [82084, 90, 0.2, 0.85]]],
  'bed-rocks': [20, -19, 0.2, [[391974, 60, 1, 1]]],
};
for (const [name, [seconds, loud, even, list]] of Object.entries(BEDS)) {
  const n = seconds * RATE, fade = Math.round(1.4 * RATE), mix = new Float32Array(n + fade);
  for (const [id, high, from, weight, more] of list) {
    const x = level(read(id, high, from, from + seconds + 1.4, more), 0.9, even), k = weight / rms(x);
    if (x.length < mix.length - 4) throw new Error(`${id} is too short: ${x.length / RATE}`);
    for (let i = 0; i < mix.length && i < x.length; i++) mix[i] += x[i] * k;
  }
  const loop = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, i / fade);
    loop[i] = i < fade ? mix[i] * Math.sqrt(k) + mix[n + i] * Math.sqrt(1 - k) : mix[i];
  }
  const g = 10 ** (loud / 20) / rms(loop), w = Math.round(WRAP * RATE), out = new Float32Array(n + 2 * w);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(loop[(i - w + n) % n] * g);
  write(name, out);
}

/** kind: [clip, from, to (seconds)][], high-pass (Hz), loudness (dB). */
const KINDS = {
  herJoy: [[[353103, 0, 0.75], [242636, 0, 0.8], [235053, 0.4, 1.02], [235019, 0, 0.5]], 150, -17],
  herLaugh: [[[278107, 0, 0], [402395, 0, 0], [382998, 0, 0], [242688, 0.2, 1.65]], 150, -19],
  herGasp: [[[346213, 0, 0], [207325, 0, 0]], 170, -20],
  cheers: [[[380400, 0, 3.1], [380400, 3.6, 5.7]], 180, -20],
  whoosh: [[[398608, 0, 0], [398608, 1.2, 2.2], [398608, 2.6, 3.7], [243468, 0.2, 1.3], [243468, 1.4, 2.2], [243468, 2.9, 3.8]], 140, -20],
};
/** The loudest stretch of a clip without a start: everything round its peak that is not a pause. */
function phrase(x) {
  const k = Math.round(0.05 * RATE), bars = [];
  for (let i = 0; i + k <= x.length; i += k) bars.push(rms(x.subarray(i, i + k)));
  const top = Math.max(...bars);
  let a = bars.indexOf(top), b = a;
  const quiet = (i, d) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].every((j) => (bars[i + d * j] ?? 0) < top * 0.09);
  while (a > 0 && !quiet(a - 1, -1)) a--;
  while (b < bars.length - 1 && !quiet(b + 1, 1)) b++;
  return x.subarray(a * k, Math.min((b + 1) * k, a * k + Math.round(2.6 * RATE)));
}
const pieces = [], shots = {};
let at = 0.2;
for (const [kind, [list, high, loud]] of Object.entries(KINDS)) {
  shots[kind] = list.map(([id, from, to]) => {
    const whole = read(id, high, from, to || 60, ',afftdn=nr=10:nf=-45'), x = to ? whole : phrase(whole);
    let peak = 0, first = 0, last = x.length - 1;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    while (Math.abs(x[first]) < peak * 0.04) first++;
    while (Math.abs(x[last]) < peak * 0.02) last--;
    const cut = x.slice(Math.max(0, first - 300), last + 1), n = cut.length, g = Math.min(10 ** (loud / 20) / rms(cut), 1.6 / peak);
    for (let i = 0; i < n; i++) cut[i] = Math.tanh(cut[i] * g) * Math.min(1, i / 300, (n - i) / 3000);
    const mark = [+at.toFixed(4), +(n / RATE).toFixed(3)];
    pieces.push([at, cut]);
    at += n / RATE + 0.1;
    return mark;
  });
}
const all = new Float32Array(Math.ceil((at + 0.2) * RATE));
// The click tells the game how much the codec delays.
all[Math.round(0.05 * RATE)] = 0.95;
all[Math.round(0.05 * RATE) + 1] = -0.95;
for (const [t, cut] of pieces) all.set(cut, Math.round(t * RATE));
write('crew', all);
rmSync(work, { recursive: true });
writeFileSync(new URL('data/crewVoices.json', root), `{\n  "click": 0.05,\n  "shots": {\n${Object.entries(shots).map(([k, v]) => `    "${k}": ${JSON.stringify(v)}`).join(',\n')}\n  }\n}\n`);
