import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('prerendered pages use the device or saved theme before the app loads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.goto('/questions');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(27, 29, 24)');
  await page.evaluate(() => localStorage.setItem('sd-sketchbook:appearance', 'light'));
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(249, 246, 239)');
});

test('appearance persists across routes and tabs and System follows device changes', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 400, height: 820 });
  await page.goto('/');
  const appearance = page.getByRole('combobox', { name: 'Appearance' });
  await expect(appearance).toHaveValue('system');
  const secondTab = await context.newPage();
  await secondTab.goto('/learn');
  await appearance.selectOption('dark');
  await expect(secondTab.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Learn', exact: true }).first().click();
  await expect(appearance).toHaveValue('dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await page.goto('/learn/visual/follow-a-web-request');
  await page.getByRole('button', { name: /Start the guide/ }).click();
  const diagram = page.locator('.guide-figure .sketch svg');
  await expect(diagram).toHaveCSS('stroke', 'rgb(237, 232, 214)');
  await appearance.selectOption('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(diagram).toHaveCSS('stroke', 'rgb(53, 57, 45)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('changing the editor theme keeps the active drawing and printing uses light paper', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/questions/url-shortener');
  const editor = page.locator('.editor .excalidraw');
  const canvas = editor.locator('canvas.interactive');
  await canvas.click({ position: { x: 160, y: 150 } });
  await page.keyboard.press('r');
  await expect(page.getByRole('radio', { name: 'Rectangle' })).toBeChecked();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * .45, box.y + 165);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .65, box.y + 240, { steps: 8 });
  await page.mouse.up();
  const appearance = page.getByRole('combobox', { name: 'Appearance' });
  await appearance.selectOption('dark');
  await expect(editor).toHaveClass(/theme--dark/);
  await appearance.selectOption('light');
  await expect(editor).not.toHaveClass(/theme--dark/);
  await appearance.selectOption('dark');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export sketch' }).click();
  const file = await download;
  const scene = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(scene.elements).toEqual([expect.objectContaining({ type: 'rectangle', isDeleted: false })]);
  await page.getByRole('link', { name: 'Paper worksheet' }).click();
  const sheet = page.locator('.worksheet-page').first();
  await expect(sheet).toHaveCSS('background-color', 'rgb(37, 39, 32)');
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(sheet).toHaveCSS('color', 'rgb(0, 0, 0)');
});
