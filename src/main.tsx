import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import { startAppearance } from './appearance';
import { preload } from './data/load';
import { href } from './router';
import './styles.css';

const stopAppearance = startAppearance();
import.meta.hot?.dispose(stopAppearance);

// Editor assets are served locally, including when the site lives on a project subpath.
Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL(`${import.meta.env.BASE_URL}editor-assets/`, document.baseURI).href });

// Beta links used hash routes (#/questions/<slug> and #/questions/<slug>/print). Keep them working.
const legacy = /^#(\/.*)$/.exec(location.hash);
if (legacy) history.replaceState(null, '', href(legacy[1] === '/' ? '/' : legacy[1]));

const root = document.getElementById('root')!;
const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const path = location.pathname.slice(base.length).replace(/\/+$/, '').replace(/\/index\.html$/, '') || '/';
// Hydrate only when the pre-rendered HTML was rendered for exactly this URL; otherwise render fresh.
const prerendered = root.dataset.path;
preload(path).catch(() => {}).finally(() => {
  if (prerendered === path && !location.search && !legacy) hydrateRoot(root, <App />);
  else { root.textContent = ''; createRoot(root).render(<App />); }
});
