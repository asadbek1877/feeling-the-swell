// Frame-time check on both GPUs of a laptop: node tools/bench.mjs
// For what the player sees over time, use tools/live.mjs.
// Runs one case at a time, because parallel runs would slow each other down.
import { chromium } from '@playwright/test';

const cases = [
  ['fast GPU', '--force_high_performance_gpu', 'high'],
  ['fast GPU', '--force_high_performance_gpu', 'ultra'],
  ['integrated', '--force_low_power_gpu', 'low'],
  ['integrated', '--force_low_power_gpu', 'medium'],
];
for (const [label, flag, q] of cases) {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', flag],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`http://localhost:5173/?ui=0&t=60&q=${q}&cam=barrel`);
  await page.waitForFunction(() => window.__game?.frames() > 60, null, { timeout: 30000 });
  const r = await page.evaluate(() => {
    window.__game.benchmark(40); // warm-up, lets clocks rise
    const ms = window.__game.benchmark(200).sort((a, b) => a - b);
    return { gpu: window.__game.gpu, median: ms[100], p99: ms[198] };
  });
  console.log(`${label} ${q}: median ${r.median.toFixed(1)} ms (${(1000 / r.median).toFixed(0)} fps), p99 ${r.p99.toFixed(1)} ms | ${r.gpu.slice(0, 60)}`);
  await browser.close();
}
