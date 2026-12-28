// Frame cost of typical places, on both GPUs of a laptop: node tools/bench.mjs [fast|slow] [quality...]
// The dev server must be running. For frame pacing while playing use tools/live.mjs.
// One page at a time per GPU, because parallel pages would slow each other down.
import { chromium } from '@playwright/test';

const [which = 'fast', ...names] = process.argv.slice(2);
const flag = which === 'fast' ? '--force_high_performance_gpu' : '--force_low_power_gpu';
const qualities = names.length ? names : which === 'fast' ? ['high', 'ultra'] : ['low', 'medium'];
const places = {
  bay: 'at=0,-60&t=80',
  reef: 'spot=reef&since=5',
  rocks: 'at=1342,2&t=80',
  jungle: 'at=560,-20&t=80',
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', flag] });
for (const q of qualities) {
  for (const [name, query] of Object.entries(places)) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', (e) => console.log('ERROR', e.message));
    await page.goto(`http://localhost:5173/?ui=0&paused=1&q=${q}&${query}`);
    await page.waitForFunction(() => window.__game?.ready() && window.__game.frames() > 8, null, { timeout: 60000 });
    const r = await page.evaluate((n) => {
      const g = window.__game;
      g.benchmark(n / 4); // lets the clocks rise
      const ms = g.benchmark(n).sort((a, b) => a - b), load = g.load();
      return { gpu: g.gpu, median: ms[n >> 1], p99: ms[Math.floor(n * 0.98)], cpu: g.processor(n / 2), load };
    }, which === 'fast' ? 120 : 40);
    if (name === 'bay' && q === qualities[0]) console.log(r.gpu.slice(0, 70));
    console.log(`${q.padEnd(7)}${name.padEnd(7)} median ${r.median.toFixed(1)} ms, p98 ${r.p99.toFixed(1)} | cpu rules ${r.cpu.rules.toFixed(2)} picture ${r.cpu.picture.toFixed(2)} hud ${r.cpu.hud.toFixed(2)} | ${(r.load.triangles / 1000).toFixed(0)}k triangles, ${r.load.calls} calls, ${r.load.textures} textures`);
    await page.close();
  }
}
await browser.close();
