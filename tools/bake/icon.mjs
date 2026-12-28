// Makes the icons of the game from the logo: node tools/bake/icon.mjs [picture]
// Cuts the white corners off, then writes docs/media/logo.png, public/icon.png and tools/app/icon.ico.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const root = new URL('../../', import.meta.url);
const source = readFileSync(process.argv[2] ?? new URL('docs/media/logo.png', root));
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const draw = async (size) => Buffer.from(await page.evaluate(async ([data, n]) => {
  const i = new Image();
  i.src = `data:image/*;base64,${data}`;
  await i.decode();
  const c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.beginPath();
  g.roundRect(0, 0, n, n, n * 0.18);
  g.clip();
  g.drawImage(i, 0, 0, n, n);
  return c.toDataURL('image/png').split(',')[1];
}, [source.toString('base64'), size]), 'base64');
const SIZES = [16, 24, 32, 48, 64, 128, 256], pictures = [];
for (const n of SIZES) pictures.push(await draw(n));
const logo = await draw(1024);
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
mkdirSync(new URL('docs/media/', root), { recursive: true });
if (process.argv[2]) writeFileSync(new URL('docs/media/logo.png', root), logo);
writeFileSync(new URL('tools/app/icon.ico', root), Buffer.concat([head, ...pictures]));
writeFileSync(new URL('public/icon.png', root), pictures.at(-1));
