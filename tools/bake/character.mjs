// Builds the surfer: node tools/bake/character.mjs <folder with the MakeHuman assets>
// A young, athletic man in boardshorts, see body.mjs.
// Writes public/world/surfer.bin, public/world/surfer/*.webp and data/rider.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildBody, packBody, root } from './body.mjs';

const source = process.argv[2];
if (!source) throw new Error('Give the folder with the MakeHuman assets, see CREDITS.md');
const { parts, bind, BONES } = buildBody({ source, onto: false });
const lines = Object.entries(bind).map(([k, v]) => `    "${k}": [${v.join(', ')}]`).join(',\n');
writeFileSync(new URL('data/rider.json', root), `{\n  "bind": {\n${lines}\n  },\n  "bones": [\n${[0, 5, 10, 15, 20].map((i) => '    ' + BONES.slice(i, i + 5).map((b) => `"${b}"`).join(', ')).join(',\n')}\n  ]\n}\n`);
const file = packBody(parts, BONES);
writeFileSync(new URL('public/world/surfer.bin', root), file);
console.log('surfer.bin', (file.length / 1024).toFixed(0), 'KB');

// ---- Pictures, resized and packed by Chrome ----
const { chromium } = await import('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const png = (file) => `data:image/png;base64,${readFileSync(`${source}/${file}`).toString('base64')}`;
const pictures = {
  skin: { size: [2048, 2048], draw: [[png('skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png'), 0, 0, 2048, 2048]], quality: 0.86 },
  hair: { size: [1024, 1024], draw: [[png('hair/short02/short02_diffuse.png'), 0, 0, 1024, 1024]], quality: 0.9 },
  eyes: { size: [512, 512], draw: [[png('eyes/materials/brown_eye.png'), 0, 0, 512, 512]], quality: 0.9 },
  lashes: { size: [1024, 512], draw: [[png('eyebrows/eyebrow001/eyebrow001.png'), 0, 0, 512, 512], [png('eyelashes/eyelashes02/eyelashes02.png'), 512, 0, 512, 512]], quality: 0.9 },
};
mkdirSync(new URL('public/world/surfer/', root), { recursive: true });
for (const [name, p] of Object.entries(pictures)) {
  const data = await page.evaluate(async ({ size, draw, quality }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] });
    const c = canvas.getContext('2d');
    for (const [src, ...box] of draw) { const i = new Image(); i.src = src; await i.decode(); c.drawImage(i, ...box); }
    return canvas.toDataURL('image/webp', quality);
  }, p);
  const file = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(new URL(`public/world/surfer/${name}.webp`, root), file);
  console.log(`${name}.webp`, (file.length / 1024).toFixed(0), 'KB');
}
await browser.close();
