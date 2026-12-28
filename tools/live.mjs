// Real frame pacing while the bot plays: node tools/live.mjs [seconds] [fast|integrated]
// Unlike bench.mjs this counts what the player sees, including CPU spikes and automatic quality.
import { chromium } from '@playwright/test';

const seconds = Number(process.argv[2] ?? 25);
// The two cases use different GPUs, so they can run together.
const only = process.argv[3];
await Promise.all(
  [['fast GPU', '--force_high_performance_gpu'], ['integrated', '--force_low_power_gpu']].filter(([label]) => !only || label.startsWith(only)).map(async ([label, flag]) => {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', flag] });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', (e) => console.log(label, 'ERROR', e.message));
    await page.goto('http://localhost:5173/?bot=1&at=520,-420&t=60');
    await page.waitForFunction(() => window.__game?.ready() && window.__game.frames() > 30, null, { timeout: 60000 });
    const r = await page.evaluate(async (s) => {
      const steps = [];
      const measure = async (time) => {
        const gaps = [], end = performance.now() + time * 1000;
        let last = performance.now();
        while (last < end) {
          const now = await new Promise(requestAnimationFrame);
          gaps.push(now - last);
          last = now;
          const q = `${window.__game.quality()} ${document.querySelector('canvas').width}px`;
          if (steps.at(-1) !== q) steps.push(q);
        }
        gaps.shift();
        const sorted = [...gaps].sort((a, b) => a - b);
        return { fps: (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0), median: sorted[gaps.length >> 1], p99: sorted[Math.floor(sorted.length * 0.99)], worst: sorted.at(-1), late: gaps.filter((g) => g > 25).length, frames: gaps.length };
      };
      const settle = await measure(12), play = await measure(s);
      return { settle, play, steps, modes: window.__game.player.mode };
    }, seconds);
    for (const part of ['settle', 'play']) {
      const q = r[part];
      console.log(`${label} ${part}: ${q.fps.toFixed(1)} fps, median ${q.median.toFixed(1)} ms, p99 ${q.p99.toFixed(1)}, worst ${q.worst.toFixed(1)}, late ${q.late}/${q.frames}`);
    }
    console.log(label, 'quality:', r.steps.join(' > '));
    await browser.close();
  }),
);
