import { renderToPipeableStream } from 'react-dom/server';
import { Writable } from 'node:stream';
import { App } from './App';
import { preload } from './data/load';
import { headFor } from './head';

/** Render one route to HTML after all content has loaded. Used by scripts/prerender.mjs. */
export async function render(path: string) {
  await preload(path);
  const html = await new Promise<string>((resolve, reject) => {
    let out = '';
    const sink = new Writable({ write(chunk, _enc, cb) { out += chunk.toString(); cb(); } });
    sink.on('finish', () => resolve(out));
    const stream = renderToPipeableStream(<App initial={{ path, search: '' }} />, {
      onAllReady() { stream.pipe(sink); },
      onShellError: reject,
      onError(error) { reject(error); },
    });
  });
  return { html, head: headFor(path) };
}
