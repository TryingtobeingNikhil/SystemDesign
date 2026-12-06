import { cpSync } from 'node:fs';

cpSync(new URL('../node_modules/@excalidraw/excalidraw/dist/prod/fonts/', import.meta.url),
  new URL('../public/editor-assets/fonts/', import.meta.url), { recursive: true });
