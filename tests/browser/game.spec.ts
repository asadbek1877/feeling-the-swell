import { expect, test } from '@playwright/test';

test('GPU and CPU surfaces agree within 2 cm', async ({ page }) => {
  await page.goto('/parity.html');
  const out = page.locator('#out');
  await expect(out).not.toHaveText('running');
  const text = (await out.textContent()) ?? '';
  expect(text).not.toContain('error');
  const r = JSON.parse(text);
  console.log('parity', text);
  expect(r.samples).toBe(16000);
  expect(r.maxError).toBeLessThan(0.02);
});

test('keyboard: start screen, take-off, restart', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__game?.frames() > 5);
  await expect(page.locator('#title')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toBeHidden();
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__game.rider().lean > 0.6);
  await page.waitForFunction(() => window.__game.rider().mode === 'air', null, { timeout: 5000 });
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyK', { delay: 80 });
  // Air 80 points; only the board spin brings more.
  await page.waitForFunction(() => window.__game.score() > 300, null, { timeout: 8000 });
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.__game.rider().lean < -0.6);
  await page.keyboard.up('ArrowLeft');
  const before = await page.evaluate(() => window.__game.rider().recovers);
  await page.keyboard.press('KeyR');
  await page.waitForFunction((n) => window.__game.rider().recovers === n + 1, before);
});

test('music and effects play, never clip, and M mutes them', async ({ page }) => {
  await page.goto('/?bot=1&q=low');
  await page.waitForFunction(() => window.__game?.frames() > 5);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.audio.running);
  const listen = (ms: number) =>
    page.evaluate(async (time) => {
      const end = performance.now() + time;
      let peak = 0, sum = 0, n = 0;
      while (performance.now() < end) {
        const l = window.__game.audio.level();
        peak = Math.max(peak, l.peak);
        sum += l.rms;
        n++;
        await new Promise((r) => setTimeout(r, 30));
      }
      return { peak, rms: sum / n };
    }, ms);
  const loud = await listen(6000);
  console.log('audio', JSON.stringify(loud));
  expect(loud.rms).toBeGreaterThan(0.02);
  expect(loud.peak).toBeLessThanOrEqual(1);
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(1500);
  expect((await listen(300)).rms).toBeLessThan(0.002);
});

test('scenery loads and every preset renders without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text().slice(0, 400)));
  for (const q of ['low', 'medium', 'high', 'ultra']) {
    await page.goto(`/?ui=0&t=60&bot=1&q=${q}`);
    await page.waitForFunction(() => window.__game?.ready() && window.__game.frames() > 15);
  }
  expect(errors).toEqual([]);
});

test('game starts, runs and logs no errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/?t=60');
  await page.waitForFunction(() => window.__game?.frames() > 30);
  const before = await page.evaluate(() => window.__game.time());
  await page.keyboard.press('KeyC');
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForFunction((t) => window.__game.time() > t + 0.5, before);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(100);
  const paused = await page.evaluate(() => window.__game.time());
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__game.time())).toBe(paused);
  expect(problems).toEqual([]);
});
