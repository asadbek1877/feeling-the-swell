// Draws the icon of the game: node tools/bake/icon.mjs
// A breaking wave in front of a low sun. Writes public/icon.png and tools/app/icon.ico.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const root = new URL('../../', import.meta.url);
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b3f9e"/><stop offset=".5" stop-color="#2f8fe0"/><stop offset=".78" stop-color="#ffd08a"/></linearGradient>
    <linearGradient id="wave" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#59f0e4"/><stop offset=".35" stop-color="#12a5d8"/><stop offset="1" stop-color="#063a86"/></linearGradient>
    <linearGradient id="in" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a5fae"/><stop offset="1" stop-color="#04265e"/></linearGradient>
    <clipPath id="r"><rect x="6" y="6" width="244" height="244" rx="56"/></clipPath>
  </defs>
  <g clip-path="url(#r)">
    <rect width="256" height="256" fill="url(#sky)"/>
    <circle cx="190" cy="118" r="31" fill="#fff3cf"/>
    <path d="M-10 214 C36 200 48 120 86 78 C116 45 166 38 204 72 C176 66 156 78 150 98 C142 128 168 158 206 160 C232 161 250 152 266 142 L266 266 L-10 266Z" fill="url(#wave)"/>
    <path d="M204 72 C176 66 156 78 150 98 C142 128 168 158 206 160 C176 176 128 158 126 114 C125 84 160 60 204 72Z" fill="url(#in)"/>
    <path d="M80 86 C112 44 168 34 210 78 C196 70 186 74 184 84 C176 74 166 76 162 88 C150 74 128 70 104 84 C94 78 84 80 80 86Z" fill="#fff"/>
    <path d="M-10 226 C40 206 70 214 108 224 C160 238 206 216 266 206 L266 266 L-10 266Z" fill="#fff" opacity=".9"/>
  </g>
</svg>`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const draw = (size) => page.evaluate(async ([svg, n]) => {
  const i = new Image();
  i.src = `data:image/svg+xml;base64,${btoa(svg)}`;
  await i.decode();
  const c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(i, 0, 0, n, n);
  return c.toDataURL('image/png').split(',')[1];
}, [SVG, size]);
const SIZES = [16, 24, 32, 48, 64, 128, 256], pictures = [];
for (const n of SIZES) pictures.push(Buffer.from(await draw(n), 'base64'));
await browser.close();
// ICO: a list of PNG pictures behind a directory.
const head = Buffer.alloc(6 + 16 * SIZES.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(SIZES.length, 4);
let at = head.length;
SIZES.forEach((n, i) => {
  const o = 6 + 16 * i;
  head[o] = head[o + 1] = n % 256;
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pictures[i].length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += pictures[i].length;
});
mkdirSync(new URL('tools/app/', root), { recursive: true });
writeFileSync(new URL('tools/app/icon.ico', root), Buffer.concat([head, ...pictures]));
writeFileSync(new URL('public/icon.png', root), pictures.at(-1));
