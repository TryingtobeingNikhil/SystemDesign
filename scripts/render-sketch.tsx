/**
 * Preview worked-approach sketches as PNGs, without running the app.
 *   npx tsx scripts/render-sketch.tsx url-shortener [more-slugs...]   -> /tmp/sketches/<slug>-<approach>.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from '@playwright/test';
import { Sketch } from '../src/components/Sketch';
import type { WorkedApproach } from '../src/content/schema';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.SKETCH_OUT ?? '/tmp/sketches';
mkdirSync(out, { recursive: true });
const css = (await import('node:fs')).readFileSync(join(root, 'src/styles.css'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
for (const slug of process.argv.slice(2)) {
  const mod = await import(pathToFileURL(join(root, 'src/content/approaches', `${slug}.ts`)).href);
  const approach = mod.default as WorkedApproach;
  for (const ap of approach.approaches) {
    if (!ap.sketch) continue;
    const html = `<!doctype html><html><head><style>${css} body{padding:20px;background:#f9f6ef;width:1000px}</style></head><body><div class="review-sheet">${renderToStaticMarkup(<Sketch spec={ap.sketch} figure={`FIG. ${slug}`} />)}</div></body></html>`;
    await page.setContent(html);
    const file = join(out, `${slug}-${ap.id}.png`);
    await page.locator('figure').screenshot({ path: file });
    console.log(file);
  }
}
await browser.close();
