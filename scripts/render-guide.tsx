/**
 * Preview every step of a Visual Guide as PNGs (static, no motion; motion edges are highlighted).
 *   npx tsx scripts/render-guide.tsx follow-a-web-request   -> /tmp/guides/<slug>-<nn>-<step>.png
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from '@playwright/test';
import { Sketch } from '../src/components/Sketch';
import type { VisualGuide } from '../src/content/schema';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.GUIDE_OUT ?? '/tmp/guides';
mkdirSync(out, { recursive: true });
const css = readFileSync(join(root, 'src/styles.css'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
for (const slug of process.argv.slice(2)) {
  const guide = (await import(pathToFileURL(join(root, 'src/content/guides', `${slug}.ts`)).href)).default as VisualGuide;
  for (const [i, step] of guide.steps.entries()) {
    const bars = step.timing ? `<ul style="font:13px system-ui;margin:8px 0">${step.timing.map((t) => `<li>${t.label}: ${t.ms} ms (${t.tone ?? 'normal'})</li>`).join('')}</ul>` : '';
    const html = `<!doctype html><html><head><style>${css} body{padding:20px;background:#f9f6ef;width:1000px}</style></head><body><p style="font:600 15px system-ui">${i + 1}. ${step.title}</p>${renderToStaticMarkup(<Sketch spec={guide.diagram} state={step} figure={`STEP ${i + 1}`} />)}${bars}</body></html>`;
    await page.setContent(html);
    const file = join(out, `${slug}-${String(i + 1).padStart(2, '0')}-${step.id}.png`);
    await page.locator('body').screenshot({ path: file });
    console.log(file);
  }
}
await browser.close();
