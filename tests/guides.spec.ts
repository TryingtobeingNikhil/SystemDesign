import { expect, test } from '@playwright/test';

const guides = ['follow-a-web-request', 'where-a-cache-helps', 'when-a-job-runs-twice'];

test('a guide steps forward with keys, deep links each step, and remembers progress', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn');
  await page.getByRole('link', { name: 'Where a cache helps' }).first().click();
  await expect(page).toHaveURL(/\/learn\/visual\/where-a-cache-helps$/);
  await page.getByRole('button', { name: /Start the guide/ }).click();
  await expect(page).toHaveURL(/\/learn\/visual\/where-a-cache-helps\/[a-z0-9-]+$/);
  const first = page.url();
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 1 OF');
  await page.locator('body').press('ArrowRight');
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 2 OF');
  await page.locator('body').press('ArrowRight');
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 3 OF');
  const third = page.url();
  expect(third).not.toBe(first);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 2 OF');
  await page.goto(third);
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 3 OF');
  await page.goto('/learn/visual/where-a-cache-helps');
  await expect(page.getByRole('button', { name: /Resume at step 3/ })).toBeVisible();
  const timeline = page.getByRole('list', { name: 'Step timeline' }).getByRole('link');
  expect(await timeline.count()).toBeGreaterThanOrEqual(4);
  await timeline.nth(1).click();
  await expect(page.locator('.guide-text .eyebrow')).toContainText('STEP 2 OF');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  expect(errors).toEqual([]);
});

test('reduced motion shows highlighted paths without moving packets', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/learn/visual/when-a-job-runs-twice');
  await page.getByRole('button', { name: /Start the guide/ }).click();
  for (let i = 0; i < 3; i++) await page.locator('body').press('ArrowRight');
  await expect(page.locator('.packet')).toHaveCount(0);
  await context.close();
});

test('every guide has a static version, a one-page printable recap, and a path to sketch', async ({ page }) => {
  for (const slug of guides) {
    await page.goto(`/learn/visual/${slug}/all`);
    const steps = await page.locator('.static-step').count();
    expect(steps, slug).toBeGreaterThanOrEqual(4);
    await expect(page.getByRole('heading', { name: 'What to remember' })).toBeVisible();
    await page.goto(`/learn/visual/${slug}/print`);
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ format: 'A4' });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g), slug).toHaveLength(1);
    await page.emulateMedia({ media: 'screen' });
  }
});

test('follow it, redraw it, apply it', async ({ page }) => {
  await page.goto('/learn/visual/when-a-job-runs-twice');
  await page.locator('body').press('End');
  await expect(page).toHaveURL(/\/finish$/);
  await expect(page.getByRole('heading', { name: 'What to remember' })).toBeVisible();
  await page.getByRole('link', { name: 'Redraw on a blank board' }).click();
  await expect(page.locator('canvas.interactive')).toBeVisible();
  await expect(page.getByText('Drafts stay in this browser')).toBeVisible();
  await page.getByRole('link', { name: /Apply it:/ }).click();
  await expect(page).toHaveURL(/\/questions\/message-queue$/);
  await expect(page.locator('canvas.interactive')).toBeVisible();
});

test('the guide works on a phone without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const slug of guides) {
    await page.goto(`/learn/visual/${slug}`);
    await page.getByRole('button', { name: /Start the guide/ }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), slug).toBeLessThanOrEqual(375);
  }
});
