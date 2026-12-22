// Screenshots for visual comparison: node tools/shoot.mjs <outDir> <name=query>...
// The dev server must be running. The special name "profiles" plots cross-sections.
import { chromium } from '@playwright/test';

const [outDir, ...shots] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const said = new Set(); // every message once
await Promise.all(
  shots.map(async (shot) => {
    const [name, query = ''] = shot.split(/=(.*)/s);
    const page = await browser.newPage({ viewport: { width: 1600, height: 893 } });
    page.on('console', (m) => {
      const text = m.text().slice(0, 900);
      if (!['error', 'warning'].includes(m.type()) || said.has(text)) return;
      said.add(text);
      console.log(name, text);
    });
    if (name === 'profiles') {
      await page.goto('http://localhost:5173/parity.html');
      await page.evaluate(async () => {
        const { buildProfileNet, evalProfile } = await import('/src/ocean/profile.ts');
        const net = buildProfileNet();
        const cells = [9, 5, 3, 2, 1, 0.3, -0.3, -0.8, -1.4, -2.2, -3, -4, -4.8, -6, -8, -13].map((d) => {
          let path = '';
          for (let xi = -5.5; xi <= 3.5; xi += 0.02) {
            const o = [0, 0];
            evalProfile(net, xi, d, o);
            path += `${path ? 'L' : 'M'}${(xi + o[0]).toFixed(4)} ${(-o[1]).toFixed(4)}`;
          }
          return `<svg width="396" height="220" viewBox="-2.4 -1.25 5 1.6"><text x="-2.3" y="-1" font-size=".18">d ${d}</text><path d="${path}" fill="none" stroke="#046" stroke-width=".015"/></svg>`;
        });
        document.body.innerHTML = cells.join('');
        document.body.style.margin = '0';
      });
    } else {
      await page.goto(`http://localhost:5173/?ui=0&paused=1&${query}`);
      await page.waitForFunction(() => window.__game?.frames() > 4 && window.__game.ready(), null, { timeout: 30000 });
      if (shots[0] === shot) console.log(await page.evaluate(() => window.__game.gpu));
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${outDir}/${name}.png` });
  }),
);
await browser.close();
