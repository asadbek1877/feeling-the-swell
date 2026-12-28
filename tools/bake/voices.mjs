// The rider's voice and more splashes: node tools/bake/voices.mjs <folder with the clips as <id>.wav>
// All clips are CC0 recordings from Freesound, taken from the FSD50K collection; ids and authors: CREDITS.md.
// Needs ffmpeg. Writes public/audio/voices.mp3 and data/voices.json.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Give the folder with the clips, see CREDITS.md');
const RATE = 44100, root = new URL('../../', import.meta.url);

/** kind: [clip, from, to (seconds)][], high-pass (Hz), loudness (dB). */
const KINDS = {
  joy: [[[345423, 0.05, 0.52], [345424, 0, 0.56], [155892, 0, 0.5], [54008, 0, 0.4], [161340, 0, 0.75], [400356, 0.15, 1.21]], 110, -17],
  laugh: [[[203719, 0, 2.2]], 110, -20],
  no: [[[345463, 0, 1.55], [345466, 0.05, 1.08], [399630, 0.33, 1.02]], 110, -17],
  scream: [[[416537, 0.05, 1.05], [416538, 0.03, 0.55], [416545, 0, 0.95], [345450, 0.05, 1.65]], 120, -17],
  effort: [[[218894, 0, 0.56], [218894, 2.3, 2.62], [218894, 8.04, 8.32], [218894, 9.18, 9.5], [218895, 2.62, 2.98], [218895, 8.3, 8.72], [218895, 9.72, 10.1], [218895, 11.1, 11.42], [422419, 0.14, 0.46]], 110, -20],
  hurt: [[[128227, 1.18, 1.72], [128227, 2.18, 2.5], [128227, 8.76, 9.16], [256603, 0.26, 0.94], [256603, 3.62, 4.22], [256603, 6.98, 7.64]], 120, -19],
  gasp: [[[344407, 0.1, 0.62], [344415, 0.08, 0.62], [344416, 0.18, 0.72], [317439, 1.36, 2.56]], 160, -21],
  pant: [[[345464, 0.42, 6.79], [317478, 0.02, 6.4]], 170, -24],
  breath: [[[345459, 2.12, 9.1]], 140, -26],
  cough: [[[317439, 0.36, 3.3], [318079, 4, 5], [272029, 0, 0.87]], 120, -20],
  sigh: [[[318081, 0.5, 2.6], [399641, 1.12, 2.1], [318083, 0.5, 3]], 140, -23],
  slap: [[[166973], [166972], [166971], [166970], [166977], [166976], [166975]], 90, -20],
  splash: [[[166960], [166961], [166966], [166967], [166969], [166980], [166981], [166984], [190081], [190101], [190128], [186746], [186747], [186748]], 90, -20],
  big: [[[190092], [243519], [9508], [399577], [166953]], 55, -18],
};

const read = (id, high, from = 0, to = 12) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', join(source, `${id}.wav`), '-ss', String(from), '-to', String(to), '-af', `highpass=f=${high},afftdn=nr=10:nf=-45`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const pieces = [], shots = {};
let at = 0.2;
for (const [kind, [list, high, loud]] of Object.entries(KINDS)) {
  shots[kind] = list.map(([id, from, to]) => {
    const x = read(id, high, from, to);
    let peak = 0;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    let first = 0, last = x.length - 1;
    while (Math.abs(x[first]) < peak * 0.025) first++;
    while (Math.abs(x[last]) < peak * 0.012) last--;
    const cut = x.slice(Math.max(0, first - 200), Math.min(last + 1, first + 7 * RATE)), n = cut.length;
    let sum = 0;
    for (const v of cut) sum += v * v;
    const g = Math.min(10 ** (loud / 20) / Math.sqrt(sum / n), 1.6 / peak);
    for (let i = 0; i < n; i++) cut[i] = Math.tanh(cut[i] * g) * Math.min(1, i / 180, (n - i) / 1600);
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
const work = mkdtempSync(join(tmpdir(), 'voices-')), out = new URL('public/audio/voices.mp3', root);
writeFileSync(join(work, 'all.f32'), Buffer.from(all.buffer));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', join(work, 'all.f32'), '-c:a', 'libmp3lame', '-b:a', '96k', decodeURIComponent(out.pathname.slice(process.platform === 'win32' ? 1 : 0))]);
rmSync(work, { recursive: true });
writeFileSync(new URL('data/voices.json', root), `{\n  "click": 0.05,\n  "shots": {\n${Object.entries(shots).map(([k, v]) => `    "${k}": ${JSON.stringify(v)}`).join(',\n')}\n  }\n}\n`);
console.log(at.toFixed(1), 's', (statSync(out).size / 1024).toFixed(0), 'KB');
