// Side-by-side image: node tools/compare.mjs <reference> <screenshot> <out.jpg>
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [ref, shot, out] = process.argv.slice(2);
const url = (p) => `data:image/${p.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(p).toString('base64')}`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 536 } });
await page.setContent(
  `<body style="margin:0;display:flex">${[ref, shot].map((p) => `<img style="width:960px;height:536px" src="${url(p)}">`).join('')}`,
);
await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
await browser.close();
