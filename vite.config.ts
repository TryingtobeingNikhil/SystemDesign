import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * `vite preview` falls back to the root index.html for paths without a trailing slash.
 * Static hosts (GitHub Pages, Netlify, Cloudflare Pages) serve dist/<path>/index.html instead.
 * Mirror that so local previews and tests see the same pre-rendered pages as production.
 */
function prerenderedPreview(): Plugin {
  return {
    name: 'prerendered-preview',
    configurePreviewServer(server) {
      const outDir = server.config.build.outDir;
      const base = server.config.base;
      server.middlewares.use((req, _res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname;
        if (path && !path.includes('.') && !path.endsWith('/') && existsSync(join(outDir, path, 'index.html'))) {
          req.url = `${url.pathname}/index.html${url.search}`;
        }
        next();
      });
    },
  };
}

// SITE_BASE sets the public path, e.g. "/SystemDesign/" for a GitHub Pages project site. Defaults to "/".
export default defineConfig({
  base: process.env.SITE_BASE ?? '/',
  build: { chunkSizeWarningLimit: 2000 },
  plugins: [prerenderedPreview()],
});
