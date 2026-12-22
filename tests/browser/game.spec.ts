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

test('keyboard steers the board and R restarts', async ({ page }) => {
  await page.goto('/?t=60');
  await page.waitForFunction(() => window.__game?.frames() > 5);
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.__game.rider().lean > 0.6);
  await page.keyboard.up('KeyD');
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.__game.rider().lean < -0.6);
  await page.keyboard.up('ArrowLeft');
  const before = await page.evaluate(() => window.__game.rider().recovers);
  await page.keyboard.press('KeyR');
  await page.waitForFunction((n) => window.__game.rider().recovers === n + 1, before);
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
