// Sound files of the game: node tools/bake/audio.mjs [folder with the CC0 recordings] [stems|sounds]
// Recordings are cut, cleaned and levelled; the soundtrack comes from music.mjs.
// Chrome decodes and encodes (AAC). The game plays MP3: afterwards run
// ffmpeg -i x.aac -c:a libmp3lame -b:a 160k x.mp3 for every file. Sources: CREDITS.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { LENGTH, RATE, render, STEM_NAMES } from './music.mjs';

const [source, only] = process.argv.slice(2);
const root = new URL('../../public/audio/', import.meta.url);
mkdirSync(root, { recursive: true });
/** Loops carry this much of their other end on both sides, so the delay of the codec cannot make a gap. */
const WRAP = 0.25;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const files = new Map();
await page.route('http://localhost:5999/**', (r) => {
  const body = files.get(new URL(r.request().url()).pathname);
  return r.fulfill(body ? { status: 200, body, headers: { 'access-control-allow-origin': '*' } } : { status: 200, contentType: 'text/html', body: '' });
});
// WebCodecs works on localhost; every request there is answered by the route above.
await page.goto('http://localhost:5999/');
await page.addScriptTag({ content: `
  const get = async (path) => (await fetch('http://localhost:5999' + path)).arrayBuffer();
  async function encode(channels, rate, bitrate) {
    const chunks = [];
    const encoder = new AudioEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); }, error: (e) => { throw e; } });
    const config = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: channels.length, bitrate, aac: { format: 'adts' } };
    if (!(await AudioEncoder.isConfigSupported(config)).supported) throw new Error('This Chrome cannot write AAC');
    encoder.configure(config);
    const n = channels[0].length, block = 8192;
    for (let i = 0; i < n; i += block) {
      const m = Math.min(block, n - i), data = new Float32Array(m * channels.length);
      channels.forEach((c, k) => data.set(c.subarray(i, i + m), k * m));
      encoder.encode(new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: m, numberOfChannels: channels.length, timestamp: Math.round((i / rate) * 1e6), data }));
    }
    await encoder.flush();
    const all = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    let text = '';
    for (let i = 0; i < all.length; i += 32768) text += String.fromCharCode(...all.subarray(i, i + 32768));
    return btoa(text);
  }
  /** Adds the other end on both sides. */
  const wrapped = (channels, rate, wrap) => channels.map((c) => { const w = Math.round(wrap * rate), o = new Float32Array(c.length + 2 * w); o.set(c.subarray(c.length - w)); o.set(c, w); o.set(c.subarray(0, w), w + c.length); return o; });
` });
const save = (name, text) => {
  const data = Buffer.from(text, 'base64');
  writeFileSync(new URL(name, root), data);
  console.log(name, (data.length / 1024).toFixed(0), 'KB');
};
const describe = {};

if (only !== 'sounds') {
  // Three threads are enough: the computer stays usable meanwhile.
  const queue = [...STEM_NAMES], made = {};
  await Promise.all([1, 2, 3].map(async () => { for (let n = queue.shift(); n; n = queue.shift()) made[n] = await render(n); }));
  for (const [name, [l, r]] of Object.entries(made)) {
    files.set('/l', Buffer.from(l.buffer)); files.set('/r', Buffer.from(r.buffer));
    save(`music-${name}.aac`, await page.evaluate(async ({ rate, wrap, bitrate }) => encode(wrapped([new Float32Array(await get('/l')), new Float32Array(await get('/r'))], rate, wrap), rate, bitrate), { rate: RATE, wrap: WRAP, bitrate: name === 'pad' || name === 'tension' ? 96000 : 128000 }));
  }
}

if (only !== 'stems' && source) {
  // Long beds: [file, start, seconds, cross-fade, high-pass, loudness]
  const beds = {
    surf: ['austral/AustralWaves_CC0_Ambience_Pack/05_Ocean_Surf_Chuburna.mp3', 20, 48, 5, 70, -21],
    cave: ['austral/AustralWaves_CC0_Ambience_Pack/06_Cavern_Waves_Pico.mp3', 12, 24, 4, 45, -21],
    lap: ['VistulaShort_0.mp3', 8, 22, 4, 120, -24],
  };
  for (const [name, [file, start, seconds, fade, high, loud]] of Object.entries(beds)) {
    if (!existsSync(`${source}/${file}`)) { console.log('missing', file); continue; }
    files.set('/in', readFileSync(`${source}/${file}`));
    save(`bed-${name}.aac`, await page.evaluate(async ({ start, seconds, fade, high, loud, wrap }) => {
      const rate = 44100, take = seconds + fade;
      const probe = new OfflineAudioContext(2, 1, rate), a = await probe.decodeAudioData(await get('/in'));
      const c = new OfflineAudioContext(2, Math.round(take * rate), rate), s = c.createBufferSource(), h = c.createBiquadFilter();
      s.buffer = a; h.type = 'highpass'; h.frequency.value = high;
      s.connect(h).connect(c.destination); s.start(0, Math.min(start, Math.max(0, a.duration - take)));
      const b = await c.startRendering(), n = Math.round(seconds * rate), f = Math.round(fade * rate);
      const out = [0, 1].map((k) => { const x = b.getChannelData(k), o = x.slice(0, n); for (let i = 0; i < f; i++) { const t = i / f; o[i] = x[i] * Math.sqrt(t) + x[n + i] * Math.sqrt(1 - t); } return o; });
      let sum = 0; for (const o of out) for (const v of o) sum += v * v;
      const g = 10 ** (loud / 20) / Math.sqrt(sum / (2 * n));
      for (const o of out) for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] * g * 1.2) / 1.2;
      return encode(wrapped(out, rate, wrap), rate, 96000);
    }, { start, seconds, fade, high, loud, wrap: WRAP }));
  }

  // One-shots share a file. A click at 0.05 s tells the game how much the codec delays.
  const crash = (id, n) => `wave_0${n}_cc0-18363__jasinski__alkaibeach.flac`;
  const shots = {
    crash: [1, 2, 3, 4].map((n) => [crash('alki', n), 90, -20]),
    wash: [2, 3, 4].map((n) => [`wave_0${n}_cc0-11505__transitking__wavesound.flac`, 180, -23]),
    splash: ['02', '03', '04', '08', '11', '13'].map((n) => [`slime/splash_${n}.ogg`, 110, -20]),
    drip: ['01', '05', '06', '07', '12', '14', '15'].map((n) => [`slime/splash_${n}.ogg`, 300, -24]),
    plunge: ['09', '10'].map((n) => [`slime/splash_${n}.ogg`, 60, -20]),
    bubble: [['slime/bubble_01.ogg', 60, -24], ['slime/bubble_02.ogg', 60, -24], ['slime/loop_bubbles_1.ogg', 80, -26], ['slime/loop_bubbles_02.ogg', 80, -26]],
    gull: [3, 4, 5].map((n) => [`Seagull_Ambient_${n}.wav`, 700, -25]).concat([['Seagull_Big_Ambient_2.wav', 700, -26]]),
  };
  const parts = [];
  for (const [kind, list] of Object.entries(shots)) for (const [file, high, loud] of list) {
    files.set(`/s${parts.length}`, readFileSync(`${source}/${file}`));
    parts.push({ kind, high, loud });
  }
  const { text, marks } = await page.evaluate(async (parts) => {
    const rate = 44100, marks = [], pieces = [];
    let at = 0.2;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], a = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await get('/s' + i));
      const c = new OfflineAudioContext(1, Math.min(a.length * rate / a.sampleRate, 7 * rate) | 0, rate), s = c.createBufferSource(), h = c.createBiquadFilter();
      s.buffer = a; h.type = 'highpass'; h.frequency.value = p.high; s.connect(h).connect(c.destination); s.start();
      const x = (await c.startRendering()).getChannelData(0);
      let peak = 0, sum = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
      let first = 0; while (first < x.length && Math.abs(x[first]) < peak * 0.02) first++;
      let last = x.length - 1; while (last > first && Math.abs(x[last]) < peak * 0.006) last--;
      const cut = x.slice(Math.max(0, first - 60), last + 1), n = cut.length; for (const v of cut) sum += v * v;
      const g = Math.min(10 ** (p.loud / 20) / Math.sqrt(sum / n), 2.2 / peak);
      for (let k = 0; k < n; k++) cut[k] = Math.tanh(cut[k] * g) * Math.min(1, k / 40, (n - k) / 900);
      marks.push({ kind: p.kind, at, seconds: n / rate }); pieces.push([at, cut]); at += n / rate + 0.12;
    }
    const all = new Float32Array(Math.ceil((at + 0.2) * rate));
    all[Math.round(0.05 * rate)] = 0.95; all[Math.round(0.05 * rate) + 1] = -0.95;
    for (const [t, cut] of pieces) all.set(cut, Math.round(t * rate));
    return { text: await encode([all], rate, 96000), marks };
  }, parts);
  save('shots.aac', text);
  const kinds = {};
  for (const m of marks) (kinds[m.kind] ??= []).push([+m.at.toFixed(4), +m.seconds.toFixed(3)]);
  describe.shots = kinds;
  writeFileSync(new URL('../../data/sounds.json', import.meta.url), JSON.stringify({ wrap: WRAP, click: 0.05, musicSeconds: LENGTH, beat: 0.6, shots: kinds }, null, 1) + '\n');
}
await browser.close();
