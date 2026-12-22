// Real frame pacing while the bot plays: node tools/live.mjs [seconds]
// Unlike bench.mjs this counts what the player sees, including CPU spikes.
import { chromium } from '@playwright/test';

const seconds = Number(process.argv[2] ?? 15);
const cases = [
  ['fast GPU high', '--force_high_performance_gpu', 'high'],
  ['integrated low', '--force_low_power_gpu', 'low'],
];
// The two cases use different GPUs, so they can run together.
await Promise.all(
  cases.map(async ([label, flag, q]) => {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', flag] });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`http://localhost:5173/?ui=0&bot=1&q=${q}`);
    await page.waitForFunction(() => window.__game?.frames() > 60, null, { timeout: 30000 });
    const r = await page.evaluate(async (s) => {
      const gaps = [];
      const end = performance.now() + s * 1000;
      let last = performance.now();
      while (last < end) {
        const now = await new Promise(requestAnimationFrame);
        gaps.push(now - last);
        last = now;
      }
      gaps.shift();
      const sorted = [...gaps].sort((a, b) => a - b);
      return {
        fps: (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0),
        p99: sorted[Math.floor(sorted.length * 0.99)],
        worst: sorted.at(-1),
        late: gaps.filter((g) => g > 25).length,
        frames: gaps.length,
      };
    }, seconds);
    console.log(`${label}: ${r.fps.toFixed(1)} fps, p99 ${r.p99.toFixed(1)} ms, worst ${r.worst.toFixed(1)} ms, late ${r.late}/${r.frames}`);
    await browser.close();
  }),
);
