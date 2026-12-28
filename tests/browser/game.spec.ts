import { expect, test, type Page } from '@playwright/test';

/** A harmless note of the Direct3D compiler about the cloud and shadow loops. */
const HARMLESS = /X3595|GPU stall/;
function listen(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !HARMLESS.test(m.text()) && problems.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => problems.push(String(e)));
  return problems;
}
const ready = (page: Page) => page.waitForFunction(() => window.__game?.ready() && window.__game.frames() > 5, null, { timeout: 45_000 });
const mode = (page: Page, wanted: string, timeout = 15_000) => page.waitForFunction((m) => window.__game.player.mode === m, wanted, { timeout });
const place = (page: Page) => page.evaluate(() => ({ ...window.__game.player.pose.position }));

test('GPU and CPU surfaces agree within 2 cm', async ({ page }) => {
  await page.goto('/parity.html');
  const out = page.locator('#out');
  await expect(out).not.toHaveText('running', { timeout: 30_000 });
  const text = (await out.textContent()) ?? '';
  expect(text).not.toContain('error');
  const r = JSON.parse(text);
  console.log('parity', text);
  expect(r.samples).toBeGreaterThan(10_000);
  expect(r.onWaves).toBeGreaterThan(1000);
  expect(r.maxError).toBeLessThan(0.02);
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('menu, movement, dive, pause and restart with the keyboard', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=medium');
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Feeling the Swell' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Missions/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(button(page, 'Free ride')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#menu')).toBeHidden();
  await mode(page, 'ride'); // on the feet and moving from the first second

  // W and D lead to different places. Forwards and right of the camera, whatever the waves do in between.
  const go = async (key: string) => {
    const a = await place(page);
    await page.keyboard.down(key);
    await page.waitForTimeout(1300);
    await page.keyboard.up(key);
    const b = await place(page);
    return { x: b.x - a.x, z: b.z - a.z };
  };
  const first = await go('KeyW'), second = await go('KeyD');
  expect(Math.hypot(first.x, first.z)).toBeGreaterThan(1.5);
  expect(Math.hypot(second.x, second.z)).toBeGreaterThan(1.5);

  // On the wall of a wave C means crouching, so dive where no wave breaks.
  await page.evaluate(() => window.__game.player.spawn(1341, 4));
  await page.keyboard.down('KeyC');
  await mode(page, 'dive');
  await page.waitForFunction(() => window.__game.player.depth > 1);
  await page.keyboard.up('KeyC');
  await page.waitForFunction(() => window.__game.player.mode !== 'dive');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  const stopped = await page.evaluate(() => window.__game.time());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__game.time())).toBe(stopped);
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();
  await page.waitForFunction((t) => window.__game.time() > t + 0.3, stopped);

  await page.keyboard.press('Escape');
  await button(page, 'Restart').click();
  await expect(page.locator('#menu')).toBeHidden();
  await mode(page, 'ride'); // on the feet and moving from the first second
  await page.keyboard.press('Escape');
  await button(page, 'Main menu').click();
  await expect(page.getByRole('heading', { name: 'Feeling the Swell' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('settings and language work, stay after a reload, and every page fits the screen', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=low');
  await ready(page);
  await page.getByRole('button', { name: 'Русский' }).click();
  await expect(button(page, 'Свободная езда')).toBeVisible();
  for (const [open, back] of [['Миссии', 'Назад'], ['Магазин', 'Назад'], ['Настройки', 'Назад'], ['Управление', 'Назад']]) {
    await page.getByRole('button', { name: new RegExp(`^${open}`) }).click();
    await expect(button(page, back)).toBeInViewport({ ratio: 1 });
    // Nothing lies on top of the way back.
    const rows = page.locator('#menu .rows');
    if (await rows.count()) expect((await rows.boundingBox())!.y + (await rows.boundingBox())!.height).toBeLessThanOrEqual((await button(page, back).boundingBox())!.y + 1);
    // Only two languages: no Latin words but names of keys.
    expect((await page.locator('#menu h2').textContent()) ?? '').toMatch(/^[А-Яа-я ]+$/);
    await button(page, back).click();
  }
  await button(page, 'Настройки').click();
  await page.getByRole('tab', { name: 'Звук' }).click();
  await page.locator('input[data-set=music]').fill('0.2');
  await page.reload();
  await ready(page);
  await button(page, 'Настройки').click();
  await page.getByRole('tab', { name: 'Звук' }).click();
  await expect(page.locator('input[data-set=music]')).toHaveValue('0.2');
  expect(problems).toEqual([]);
});

test('a wave: climb, fly, turn the board, land and score; the score waits in the menu', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=medium&spot=reef&since=3');
  await ready(page);
  // The wall is on the left of a rider who goes right.
  await page.keyboard.down('KeyA');
  await page.waitForFunction(() => window.__game.player.mode === 'air' || window.__game.player.surface.xi < 0.55, null, { timeout: 6000 });
  await page.keyboard.press('Space', { delay: 60 });
  await mode(page, 'air', 3000);
  await page.keyboard.up('KeyA');
  await page.waitForTimeout(100);
  await page.keyboard.press('KeyQ', { delay: 60 });
  await expect(page.locator('#hud')).toContainText('Board Spin', { timeout: 8000 });
  await page.waitForFunction(() => window.__game.score.total > 300);
  await page.keyboard.press('Escape');
  await button(page, 'Main menu').click();
  const free = page.getByRole('button', { name: /^Free ride/ });
  await expect(free).toContainText('Score');
  await free.click();
  await expect(page.locator('#menu')).toBeHidden();
  await page.evaluate(() => (window.__game.score.total = 5000));
  await page.keyboard.press('Escape');
  await button(page, 'Restart').click();
  await expect(page.getByRole('heading', { name: 'Start over?' })).toBeVisible();
  await button(page, 'Start over').click();
  await expect(page.locator('#menu')).toBeHidden();
  await page.waitForFunction(() => window.__game.score.total < 1000);
  expect(problems).toEqual([]);
});

test('a mission: goal, clock, end card, coins, the next mission and the shop', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=low');
  await ready(page);
  await page.getByRole('button', { name: /^Missions/ }).click();
  await expect(page.locator('[data-mission="1"]')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('[data-mission="1"]').click({ force: true });
  await expect(page.getByRole('heading', { name: 'Missions' })).toBeVisible(); // locked: nothing happens
  await page.locator('[data-mission="0"]').click();
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#goal')).toContainText('Ride or jump waves: 2');
  await mode(page, 'ride');
  await page.evaluate(() => (window.__game.attempt()!.value = 5));
  await expect(page.getByRole('heading', { name: 'Mission complete' })).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: 'All missions' }).click();
  await expect(page.locator('[data-mission="1"]')).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  const shop = page.getByRole('button', { name: /^Surf shop/ });
  await expect(shop).toContainText('180');
  await shop.click();
  const buy = page.locator('[data-id="buy"]'), purse = page.locator('.purse');
  await page.getByRole('tab', { name: 'Boards' }).click();
  await page.locator('[data-id="board-gold"]').click();
  await expect(page.locator('.offer')).toContainText('You need 1,620 more coins');
  await buy.click({ force: true });
  await expect(purse).toContainText('180');
  // Choosing something only shows it. The button beside it buys, here with the keyboard.
  await page.getByRole('tab', { name: 'Shorts' }).click();
  await page.locator('[data-id="shorts-coral"]').click();
  await expect(purse).toContainText('180');
  await expect(page.locator('[data-id="shorts-coral"]')).toContainText('150');
  await expect(buy).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-id="shorts-coral"]')).toContainText('In use');
  await expect(purse).toContainText('30');
  await page.getByRole('tab', { name: 'Surfer' }).click();
  await page.locator('[data-id="skill-jump"]').click();
  await expect(page.locator('.offer')).toContainText('Flies higher and farther');
  await expect(page.locator('.offer')).toContainText('You need 170 more coins');
  await page.reload();
  await ready(page);
  await expect(shop).toContainText('30');
  expect(problems).toEqual([]);
});

test('Kai rides along and the clock ends the race', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=low');
  await ready(page);
  await page.evaluate(() => window.__game.mission('kai1'));
  await expect(page.locator('#goal')).toContainText('Kai');
  await page.waitForFunction(() => ['ride', 'air'].includes(window.__game.rival()!.player.mode));
  await page.evaluate(() => (window.__game.attempt()!.left = 0.5));
  await expect(page.getByRole('heading', { name: /Kai/ })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Main menu' }).click();
  await expect(page.getByRole('heading', { name: 'Feeling the Swell' })).toBeVisible();
  expect(await page.evaluate(() => window.__game.rival())).toBeNull();
  expect(problems).toEqual([]);
});

test('the music follows the game and changes on the bar', async ({ page }) => {
  const problems = listen(page);
  await page.goto('/?q=low');
  await ready(page);
  await page.keyboard.press('ShiftLeft');
  await page.waitForFunction(() => window.__game.audio.loaded, null, { timeout: 20_000 });
  const tracks = () => page.evaluate(() => window.__game.audio.tracks() as unknown as { scene: string } & Record<string, { level: number; bar: number }>);
  await expect.poll(async () => (await tracks()).swagger.level).toBeGreaterThan(0.3);
  await button(page, 'Free ride').click();
  // While both are heard, both stand at the same place of their bar.
  const step = await page.evaluate(async () => {
    const g = window.__game;
    for (;;) {
      const m = g.audio.tracks() as unknown as Record<string, { level: number; time: number; bar: number }>;
      if (m.currents.level > 0.02 && m.swagger.level > 0.02) return { a: m.currents, b: m.swagger };
      await new Promise((r) => setTimeout(r, 10));
    }
  });
  // The calm track begins with a pause before its first bar, so only the old one is on a bar for sure.
  expect(step.b.bar).toBeLessThan(0.12);
  await expect.poll(async () => (await tracks()).swagger.level, { timeout: 15_000 }).toBe(0);
  expect(problems).toEqual([]);
});

test('music and effects play, never clip, and M mutes them', async ({ page }) => {
  await page.goto('/?bot=1&q=low&spot=reef&since=3');
  await ready(page);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.audio.running && window.__game.audio.loaded);
  const hear = (ms: number) =>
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
  const loud = await hear(6000);
  console.log('audio', JSON.stringify(loud));
  expect(loud.rms).toBeGreaterThan(0.02);
  expect(loud.peak).toBeLessThanOrEqual(1);
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(1500);
  expect((await hear(300)).rms).toBeLessThan(0.002);
});

for (const q of ['low', 'medium', 'high', 'ultra']) {
  test(`preset ${q} draws the reef, the coast and the deep without errors`, async ({ page }) => {
    const problems = listen(page);
    await page.goto(`/?ui=0&q=${q}&bot=1&spot=reef&since=3`);
    await ready(page);
    await page.setViewportSize({ width: 900, height: 600 });
    await page.evaluate(() => {
      window.__game.player.spawn(1341, 4);
      window.__game.drive({ crouch: true, moveY: 1 }, 1.2);
    });
    await page.waitForTimeout(1200);
    const { triangles, textures } = await page.evaluate(() => window.__game.load());
    expect(triangles).toBeGreaterThan(50_000);
    expect(textures).toBeGreaterThan(15);
    expect(problems).toEqual([]);
  });
}
