import { expect, test } from '@playwright/test';

test('a first visit offers three ways to start and states the no-account promise', async ({ page }) => {
  await page.goto('/');
  const starts = page.getByRole('list', { name: 'Ways to start' });
  await expect(starts.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText('No account, no sign-up.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pick up where you left off' })).toHaveCount(0);
  await starts.getByRole('listitem').nth(1).click();
  await expect(page).toHaveURL(/\/questions\/url-shortener\/print$/);
});

test('one keyboard search finds questions, guides, articles and paths, and hands off to the catalog', async ({ page }) => {
  await page.goto('/learn');
  await page.locator('body').press('/');
  const box = page.getByRole('combobox', { name: 'Search' });
  await expect(box).toBeFocused();
  await box.fill('cache');
  const options = page.getByRole('option');
  await expect(options.filter({ hasText: 'Visual guide' }).first()).toBeVisible();
  await expect(options.filter({ hasText: 'Article' }).first()).toBeVisible();
  await expect(options.filter({ hasText: 'Question' }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await box.fill('money');
  await expect(options.filter({ hasText: 'Study path' }).first()).toBeVisible();
  await box.fill('rate limit');
  await page.getByRole('option', { name: /See all/ }).click();
  await expect(page).toHaveURL(/\/questions\?q=rate(\+|%20)limit/);
  await expect(page.getByRole('searchbox')).toHaveValue('rate limit');
  await page.keyboard.press('Control+k');
  await box.fill('zzqx');
  await expect(page.getByText('Nothing matched')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await box.fill('hotel');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/questions\/hotel-booking$/);
});

test('drafts, saved questions and guide progress come back on the homepage and My sketches', async ({ page }) => {
  await page.goto('/questions/chat-app');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const canvas = page.locator('canvas.interactive');
  await canvas.click({ position: { x: 160, y: 150 } });
  await page.keyboard.press('r');
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(b.x + 200, b.y + 160); await page.mouse.down(); await page.mouse.move(b.x + 320, b.y + 240, { steps: 6 }); await page.mouse.up();
  await expect(page.getByText('Saved in this browser')).toBeVisible();
  await page.goto('/learn/visual/where-a-cache-helps');
  await page.getByRole('button', { name: /Start the guide/ }).click();
  await page.locator('body').press('ArrowRight');
  await page.goto('/');
  const strip = page.getByRole('region', { name: 'Pick up where you left off' });
  await expect(strip.getByRole('link', { name: /Design a chat app.*shapes/ })).toBeVisible();
  await expect(strip.getByRole('link', { name: /Where a cache helps.*step 2/ })).toBeVisible();
  await expect(strip.getByText('SAVED TO PRACTICE')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('link', { name: 'Mine' }).click();
  await expect(page.getByRole('heading', { name: 'Your practice desk.' })).toBeVisible();
  await page.getByRole('button', { name: /Remove Design a chat app from saved/ }).click();
  await expect(page.getByText('Tap', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('Your data explains storage, backs up, restores with clear errors, and erases only what it names', async ({ page }) => {
  await page.goto('/questions/url-shortener');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.goto('/your-data');
  await expect(page.getByText('No sync.')).toBeVisible();
  await expect(page.getByText('Not offline.')).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const file = await dl;
  const backup = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8'));
  expect(backup).toMatchObject({ type: 'sketchbook-backup', version: 2, saved: [expect.objectContaining({ slug: 'url-shortener' })] });
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  await expect(page.getByText('isn’t valid JSON')).toBeVisible();
  await input.setInputFiles({ name: 'one.excalidraw', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ type: 'excalidraw', elements: [] })) });
  await expect(page.getByText('single sketch')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Clear saved questions' }).click();
  await expect(page.getByText('0 saved')).toBeVisible();
  await input.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByText(/Restored .*1 saved/)).toBeVisible();
  await expect(page.getByText('1 saved', { exact: true })).toBeVisible();
});

test('broken links lead somewhere useful and the palette works in dark mode on a phone', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/questions/does-not-exist');
  await expect(page.getByRole('heading', { name: 'That page isn’t here.' })).toBeVisible();
  await page.getByRole('button', { name: 'Search Sketchbook' }).click();
  const box = page.getByRole('combobox', { name: 'Search' });
  await expect(box).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close search' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Your sketches stay here.' })).toBeVisible();
});

test('catalog and data pages never load the whiteboard', async ({ page }) => {
  const editor: string[] = [];
  page.on('request', (r) => { if (/excalidraw|SketchBoard/i.test(r.url())) editor.push(r.url()); });
  for (const p of ['/', '/questions', '/sketches', '/your-data', '/learn/caching-and-hot-keys']) { await page.goto(p); await page.waitForLoadState('networkidle'); }
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search' }).fill('queue');
  expect(editor).toEqual([]);
});
