/**
 * Pre-render every public route to static HTML after `vite build` and the SSR build.
 * Each route becomes dist/<route>/index.html, so any static host or CDN can serve it
 * and search engines can index questions, guides and articles. The client hydrates on top.
 *
 *   SITE_URL=https://example.org   (optional) adds canonical links, og:url and a sitemap.
 */
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const siteUrl = (process.env.SITE_URL ?? (vercelDomain ? `https://${vercelDomain}` : '')).replace(/\/$/, '');
const base = (process.env.SITE_BASE ?? '/').replace(/\/?$/, '/');
const template = readFileSync(join(dist, 'index.html'), 'utf8');
const { render } = await import(pathToFileURL(join(root, 'dist-ssr/entry-server.js')).href);
const catalog = JSON.parse(readFileSync(join(root, 'src/generated/catalog.json'), 'utf8'));
const routes = JSON.parse(readFileSync(join(root, 'src/generated/routes.json'), 'utf8'));

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function page(path, html, head) {
  const url = siteUrl ? `${siteUrl}${base}${path === '/' ? '' : path.slice(1)}` : '';
  const meta = [
    `<title>${esc(head.title)}</title>`,
    `<meta name="description" content="${esc(head.description)}" />`,
    `<meta property="og:title" content="${esc(head.title)}" />`,
    `<meta property="og:description" content="${esc(head.description)}" />`,
    `<meta property="og:type" content="website" />`,
    url ? `<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />` : '',
  ].filter(Boolean).join('\n    ');
  return template
    .replace(/<title>.*?<\/title>/s, '')
    .replace(/<meta name="description"[^>]*>/, meta)
    .replace('<div id="root"></div>', `<div id="root"${path ? ` data-path="${path}"` : ''}>${html}</div>`);
}

let count = 0;
for (const path of routes) {
  const { html, head } = await render(path);
  const dir = path === '/' ? dist : join(dist, path.slice(1));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), page(path, html, head));
  count++;
}
// Unknown paths (and old bookmarks on hosts without rewrites) get the app shell, which routes client-side.
writeFileSync(join(dist, '404.html'), page('', '', { title: 'Not found · System Design Sketchbook', description: 'This page is not here.' }));
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n${siteUrl ? `Sitemap: ${siteUrl}${base}sitemap.xml\n` : ''}`);
if (siteUrl) {
  const indexable = routes.filter((r) => !/\/(print|redraw)$/.test(r) && r !== '/sketches' && r !== '/your-data');
  writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable.map((r) => `  <url><loc>${siteUrl}${base}${r === '/' ? '' : r.slice(1)}</loc></url>`).join('\n')}\n</urlset>\n`);
}
rmSync(join(root, 'dist-ssr'), { recursive: true, force: true });
console.log(`pre-rendered ${count} routes for ${catalog.questions.length} questions${siteUrl ? ` with sitemap for ${siteUrl}${base}` : ''}`);
process.exit(0);
