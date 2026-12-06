import { useSyncExternalStore } from 'react';

/** Practice queue: questions a learner starred to come back to. Stored in this browser only. */
export const savedKey = 'sd-sketchbook:saved';
const event = 'sketchbook:saved';
export interface SavedItem { slug: string; savedAt: number }

function read(): SavedItem[] {
  try {
    const data = JSON.parse(localStorage.getItem(savedKey) ?? '[]');
    return Array.isArray(data) ? data.filter((x) => typeof x?.slug === 'string') : [];
  } catch { return []; }
}
let cache: SavedItem[] | null = null;
const snapshot = () => (cache ??= read());
function write(list: SavedItem[]) {
  cache = list;
  try { localStorage.setItem(savedKey, JSON.stringify(list)); } catch { /* still works for this tab */ }
  window.dispatchEvent(new Event(event));
}
function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === savedKey || e.key === null) { cache = null; cb(); } };
  window.addEventListener(event, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(event, cb); window.removeEventListener('storage', onStorage); };
}
const none: SavedItem[] = [];
export const useSaved = () => useSyncExternalStore(subscribe, snapshot, () => none);
export const isSaved = (slug: string) => snapshot().some((s) => s.slug === slug);
export function toggleSaved(slug: string) {
  const list = snapshot();
  write(list.some((s) => s.slug === slug) ? list.filter((s) => s.slug !== slug) : [{ slug, savedAt: Date.now() }, ...list]);
}
export function replaceSaved(list: SavedItem[]) { write(list); }
export function clearSaved() { write([]); }
