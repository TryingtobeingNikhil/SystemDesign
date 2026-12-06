import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { questions } from '../src/content/questions';

test('find a question, reveal a follow-up, and compare with an example', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Browse questions' }).click();
  await expect(page.locator('#question-bank')).toBeFocused();
  await page.getByRole('combobox', { name: 'Difficulty' }).selectOption('Intermediate');
  await page.getByRole('searchbox').fill('reconnect');
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('link', { name: 'Design a chat app', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Design a chat app' })).toBeVisible();
  const followup = page.getByText('The recipient is offline', { exact: false });
  await expect(followup).toBeHidden();
  await page.getByRole('button', { name: 'Reveal follow-up 1' }).click();
  await expect(followup).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Worked example' })).toBeHidden();
  await page.getByRole('button', { name: 'Reveal example' }).click();
  await expect(page.getByRole('heading', { name: 'Worked example' })).toBeVisible();
});

test('a real drawing saves on navigation and exports as editable Excalidraw', async ({ page }) => {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => { if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:4173/')) external.push(request.url()); });
  await page.goto('/#/questions/url-shortener');
  const canvas = page.locator('canvas.interactive');
  await expect(canvas).toBeVisible();
  await canvas.click({ position: { x: 160, y: 150 } });
  await page.keyboard.press('r');
  await expect(page.getByRole('radio', { name: 'Rectangle' })).toBeChecked();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * .45, box.y + 165);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .65, box.y + 240, { steps: 8 });
  await page.mouse.up();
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
  await page.goto('/#/questions/chat-app');
  await expect(page.getByText('Drafts stay in this browser')).toBeVisible();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('each worksheet is directly accessible and prints two pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const question of questions) {
    await page.emulateMedia({ media: 'screen' });
    await page.goto(`/#/questions/${question.slug}/print`);
    await expect(page.getByRole('heading', { name: question.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Draw your design' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Print worksheet' })).toBeHidden();
    const pdf = await page.pdf({ format: 'A4' });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g), question.title).toHaveLength(2);
  }
});

test('the narrow workspace allows hiding the prompt without overflowing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#/questions/url-shortener');
  await expect(page.locator('canvas.interactive')).toBeVisible();
  await page.getByRole('button', { name: 'Hide prompt' }).click();
  await expect(page.getByRole('complementary', { name: 'Practice prompt' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'Show prompt' }).click();
  await expect(page.getByRole('complementary', { name: 'Practice prompt' })).toBeVisible();
});
