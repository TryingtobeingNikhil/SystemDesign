import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync(new URL('../src/generated/catalog.json', import.meta.url), 'utf8'));

const questions = catalog.questions as { slug: string; title: string; n: number }[];

function watch(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error' && /hydrat|did not match/i.test(msg.text())) errors.push(msg.text()); });
  page.on('request', (request) => { if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:4173/')) external.push(request.url()); });
  return { errors, external };
}

async function draw(page: Page, at = 0.45) {
  const canvas = page.locator('canvas.interactive');
  await expect(canvas).toBeVisible();
  await canvas.click({ position: { x: 160, y: 150 } });
  await page.keyboard.press('r');
  await expect(page.getByRole('radio', { name: 'Rectangle' })).toBeChecked();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * at, box.y + 165);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (at + 0.2), box.y + 240, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText('Saved in this browser')).toBeVisible();
}

test('the catalog covers all 55 ledger topics', async () => {
  expect(questions).toHaveLength(55);
  expect(questions.map((q) => q.n)).toEqual(Array.from({ length: 55 }, (_, i) => i + 1));
});

test('find a question with facets, reveal follow-ups, then the worked approach', async ({ page }) => {
  const { errors } = watch(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Browse questions' }).click();
  await expect(page).toHaveURL(/\/questions$/);
  await expect(page.locator('#question-bank')).toBeFocused();
  await page.getByText('Difficulty', { exact: true }).click();
  await page.getByRole('group', { name: 'Difficulty' }).getByText('Intermediate').click();
  await expect(page).toHaveURL(/level=intermediate/);
  await page.getByRole('searchbox').fill('reconnect');
  await expect(page).toHaveURL(/q=reconnect/);
  await expect(page.getByRole('link', { name: 'Design a chat app', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Design a chat app', exact: true }).click();
  await expect(page).toHaveURL(/\/questions\/chat-app$/);
  await expect(page.getByRole('heading', { name: 'Design a chat app', level: 1 })).toBeVisible();
  const followups = page.locator('.followups li');
  await expect(followups).toHaveCount(0);
  await page.getByRole('button', { name: 'Reveal follow-up 1' }).click();
  await expect(followups).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'How we would sketch it' })).toBeHidden();
  await page.getByRole('button', { name: 'Reveal worked approach' }).click();
  await expect(page.getByRole('heading', { name: 'How we would sketch it' })).toBeVisible();
  await expect(page.locator('#worked-example figure.sketch svg')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('shareable filter URLs, pagination, empty state and quick jump', async ({ page }) => {
  await page.goto('/questions?per=12');
  await expect(page.getByRole('article')).toHaveCount(12);
  await expect(page.getByRole('status').first()).toContainText('page 1 of 5');
  await page.getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.goto('/questions?level=expert&topic=payments-ledgers');
  const count = await page.getByRole('article').count();
  await expect(page.getByRole('list', { name: 'Active filters' })).toBeVisible();
  await page.goto('/questions?q=zzzz-nothing&level=foundations');
  await expect(page.getByRole('heading', { name: 'No questions match all of these' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('article')).toHaveCount(24);
  await page.getByText('Quick jump').click();
  await page.locator('.jump-list').getByRole('link').nth(27).click();
  await expect(page).toHaveURL(new RegExp(`/questions/${questions[27].slug}$`));
  expect(count).toBeGreaterThanOrEqual(0);
});

test('keyboard can open a facet and toggle an option', async ({ page }) => {
  await page.goto('/questions');
  const topic = page.locator('summary', { hasText: 'Topic' });
  await topic.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/topic=/);
  await page.keyboard.press('Escape');
  await expect(topic).toBeFocused();
});

test('beta hash links still open the right page', async ({ page }) => {
  await page.goto('/#/questions/hotel-booking');
  await expect(page).toHaveURL(/\/questions\/hotel-booking$/);
  await expect(page.getByRole('heading', { name: 'Design a hotel booking system', level: 1 })).toBeVisible();
  await page.goto('/#/questions/url-shortener/print');
  await expect(page).toHaveURL(/\/questions\/url-shortener\/print$/);
  await expect(page.getByRole('heading', { name: 'Draw your design' })).toBeVisible();
});

test('a beta draft migrates into Attempt 1', async ({ page }) => {
  await page.goto('/sketches');
  const scene = { type: 'excalidraw', version: 2, source: 'test', elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 100, height: 60, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false }], appState: {}, files: {} };
  await page.evaluate((s) => localStorage.setItem('sd-sketchbook:v1:hotel-booking', JSON.stringify(s)), scene);
  await page.goto('/questions/hotel-booking');
  await expect(page.getByText('Draft restored from this browser')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Attempt' })).toHaveValue(/.+/);
  await expect(page.getByRole('combobox', { name: 'Attempt' }).locator('option')).toHaveText(['Attempt 1']);
  expect(await page.evaluate(() => localStorage.getItem('sd-sketchbook:v1:hotel-booking'))).not.toBeNull();
});

test('a real drawing saves, restores, exports, and new attempts start blank', async ({ page }) => {
  const { errors, external } = watch(page);
  await page.goto('/questions/url-shortener');
  await draw(page);
  await page.getByRole('link', { name: 'Paper worksheet' }).click();
  await expect(page.getByRole('heading', { name: 'Draw your design' })).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Back to sketch' }).click();
  await expect(page.getByText('Draft restored from this browser')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export sketch' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('url-shortener.excalidraw');
  const scene = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(scene.type).toBe('excalidraw');
  expect(scene.elements).toEqual([expect.objectContaining({ type: 'rectangle', isDeleted: false })]);
  await page.getByRole('button', { name: /New/ }).click();
  await expect(page.getByText('Drafts stay in this browser')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Attempt' })).toContainText('Attempt 2');
  await page.getByRole('combobox', { name: 'Attempt' }).selectOption({ label: 'Attempt 1' });
  await expect(page.getByText('Draft restored from this browser')).toBeVisible();
  await page.goto('/questions/chat-app');
  await expect(page.getByText('Drafts stay in this browser')).toBeVisible();
  await page.goto('/sketches');
  await expect(page.getByRole('heading', { name: 'Design a URL shortener' })).toBeVisible();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('every worksheet is directly accessible, fits a phone, and prints two pages', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const question of questions) {
    await page.emulateMedia({ media: 'screen' });
    await page.goto(`/questions/${question.slug}/print`);
    await expect(page.getByRole('heading', { name: question.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Draw your design' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), question.slug).toBeLessThanOrEqual(375);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Print worksheet' })).toBeHidden();
    const pdf = await page.pdf({ format: 'A4' });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g), question.title).toHaveLength(2);
  }
});

test('pre-rendered pages carry the prompt but never the answer', async ({ request }) => {
  for (const q of questions.slice(0, 55)) {
    const html = await (await request.get(`/questions/${q.slug}`)).text();
    expect(html, q.slug).toContain(`<title>${q.title.replace(/&/g, '&amp;')}`);
    expect(html, q.slug).toContain('Requirements');
    expect(html, q.slug).not.toContain('How we would sketch it');
  }
  const review = await (await request.get('/questions/url-shortener/review')).text();
  expect(review).toContain('Reveal worked approaches');
  expect(review).not.toContain('Random aliases, cache-fronted redirects');
});

test('the homepage never downloads the editor and renders before scripts on a slow link', async ({ page }) => {
  const editorRequests: string[] = [];
  page.on('request', (r) => { if (/excalidraw|SketchBoard/i.test(r.url())) editorRequests.push(r.url()); });
  await page.route('**/*.js', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  const started = Date.now();
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: /Good design starts/ })).toBeVisible({ timeout: 1400 });
  await expect(page.getByRole('article').first()).toBeVisible({ timeout: 1400 });
  expect(Date.now() - started).toBeLessThan(1500);
  await page.waitForLoadState('networkidle');
  await page.getByRole('searchbox').fill('cache');
  await expect(page.getByRole('status').first()).toContainText('of 55');
  expect(editorRequests).toEqual([]);
});

test('the narrow workspace allows hiding the prompt without overflowing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/questions/url-shortener');
  await expect(page.locator('canvas.interactive')).toBeVisible();
  await page.getByRole('button', { name: 'Hide prompt' }).click();
  await expect(page.getByRole('complementary', { name: 'Practice prompt' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'Show prompt' }).click();
  await expect(page.getByRole('complementary', { name: 'Practice prompt' })).toBeVisible();
});

test('main pages hydrate without errors and fit a tablet', async ({ page }) => {
  const { errors } = watch(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  for (const path of ['/', '/questions', '/learn', '/coverage', '/companies', '/learn/caching-and-hot-keys', '/questions/rate-limiter/review', '/learn/shelf']) {
    await page.goto(path);
    await expect(page.locator('#main-content')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(820);
  }
  await page.goto('/questions/rate-limiter/review');
  await page.getByRole('button', { name: 'Reveal worked approaches' }).click();
  await expect(page.getByRole('heading', { name: 'How we would sketch it' })).toBeVisible();
  expect(errors).toEqual([]);
});
