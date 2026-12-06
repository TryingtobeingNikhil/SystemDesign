/**
 * Local practice attempts. Everything stays in this browser; nothing is uploaded.
 *
 * Storage: IndexedDB database "sd-sketchbook", store "attempts". If IndexedDB is unavailable
 * (some private modes), a localStorage fallback keeps the same API.
 *
 * Migration: the beta saved one draft per question under `sd-sketchbook:v1:<slug>` in localStorage.
 * The first time a question opens, that draft becomes "Attempt 1". The old key is left in place
 * (read-only) so a downgrade or a failed migration never loses a sketch.
 */
export interface Attempt {
  id: string;
  slug: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Serialized Excalidraw scene (the same JSON as an exported .excalidraw file). */
  scene: string;
  /** Count of non-deleted elements, for lists. */
  elements: number;
}

export const legacyKey = (slug: string) => `sd-sketchbook:v1:${slug}`;
const migratedKey = (slug: string) => `sd-sketchbook:v1-migrated:${slug}`;
const activeKey = (slug: string) => `sd-sketchbook:active:${slug}`;
const fallbackKey = 'sd-sketchbook:v2:attempts';

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function countElements(scene: string) {
  try {
    const data = JSON.parse(scene);
    return Array.isArray(data?.elements) ? data.elements.filter((el: { isDeleted?: boolean }) => !el.isDeleted).length : 0;
  } catch { return 0; }
}

export function isScene(text: string) {
  try {
    const data = JSON.parse(text);
    return data?.type === 'excalidraw' && Array.isArray(data.elements);
  } catch { return false; }
}

/* ---------- backends ---------- */

interface Backend {
  all(): Promise<Attempt[]>;
  put(attempt: Attempt): Promise<void>;
  remove(id: string): Promise<void>;
}

function idbBackend(): Promise<Backend> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const open = indexedDB.open('sd-sketchbook', 1);
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore('attempts', { keyPath: 'id' });
      store.createIndex('slug', 'slug');
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const run = <T,>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((res, rej) => {
        const tx = db.transaction('attempts', mode);
        const req = fn(tx.objectStore('attempts'));
        tx.oncomplete = () => res(req.result);
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error ?? new Error('Transaction aborted'));
      });
      resolve({
        all: () => run('readonly', (s) => s.getAll() as IDBRequest<Attempt[]>),
        put: async (attempt) => { await run('readwrite', (s) => s.put(attempt)); },
        remove: async (id) => { await run('readwrite', (s) => s.delete(id)); },
      });
    };
  });
}

function localBackend(): Backend {
  const read = (): Attempt[] => { try { return JSON.parse(localStorage.getItem(fallbackKey) ?? '[]'); } catch { return []; } };
  const save = (list: Attempt[]) => localStorage.setItem(fallbackKey, JSON.stringify(list));
  return {
    all: async () => read(),
    put: async (attempt) => save([...read().filter((a) => a.id !== attempt.id), attempt]),
    remove: async (id) => save(read().filter((a) => a.id !== id)),
  };
}

let backendPromise: Promise<Backend> | null = null;
function backend() {
  backendPromise ??= idbBackend().catch(() => localBackend());
  return backendPromise;
}

/* ---------- cross-tab notifications ---------- */

type Message = { type: 'saved' | 'deleted'; id: string; slug: string; from: string };
const tabId = newId();
const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sd-sketchbook') : null;
const subscribers = new Set<(msg: Message) => void>();
channel?.addEventListener('message', (event: MessageEvent<Message>) => { if (event.data?.from !== tabId) subscribers.forEach((fn) => fn(event.data)); });
export function onRemoteChange(fn: (msg: Message) => void) { subscribers.add(fn); return () => { subscribers.delete(fn); }; }
const announce = (type: Message['type'], attempt: Pick<Attempt, 'id' | 'slug'>) => channel?.postMessage({ type, id: attempt.id, slug: attempt.slug, from: tabId });

/* ---------- API ---------- */

const byUpdated = (a: Attempt, b: Attempt) => b.updatedAt - a.updatedAt;

export async function allAttempts() {
  return (await (await backend()).all()).sort(byUpdated);
}

export async function attemptsFor(slug: string) {
  await migrateLegacy(slug);
  return (await allAttempts()).filter((a) => a.slug === slug).sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveAttempt(attempt: Attempt) {
  await (await backend()).put(attempt);
  announce('saved', attempt);
}

export async function deleteAttempt(attempt: Attempt) {
  await (await backend()).remove(attempt.id);
  announce('deleted', attempt);
  if (getActive(attempt.slug) === attempt.id) localStorage.removeItem(activeKey(attempt.slug));
}

export function getActive(slug: string) {
  try { return localStorage.getItem(activeKey(slug)); } catch { return null; }
}
export function setActive(slug: string, id: string) {
  try { localStorage.setItem(activeKey(slug), id); } catch { /* storage full or blocked: not critical */ }
}

export function blankAttempt(slug: string, name: string): Attempt {
  const now = Date.now();
  return { id: newId(), slug, name, createdAt: now, updatedAt: now, scene: '', elements: 0 };
}

/** Copy a beta draft into an attempt once. Leaves the old key untouched. */
export async function migrateLegacy(slug: string) {
  try {
    if (localStorage.getItem(migratedKey(slug))) return;
    const raw = localStorage.getItem(legacyKey(slug));
    if (raw && isScene(raw)) {
      const existing = (await (await backend()).all()).filter((a) => a.slug === slug);
      if (!existing.length) {
        const attempt = { ...blankAttempt(slug, 'Attempt 1'), scene: raw, elements: countElements(raw) };
        await (await backend()).put(attempt);
        setActive(slug, attempt.id);
      }
    }
    localStorage.setItem(migratedKey(slug), '1');
  } catch { /* if anything fails we try again next time; the legacy key is still there */ }
}

/* ---------- backups ---------- */

import type { GuideProgress } from './guideProgress';
import type { SavedItem } from './saved';

/** Version 2 adds the saved list and guide progress. Version 1 files (attempts only) still restore. */
export interface Backup { type: 'sketchbook-backup'; version: 1 | 2; exported: string; attempts: Attempt[]; saved?: SavedItem[]; guides?: Record<string, GuideProgress> }

export async function exportBackup(extra: { saved: SavedItem[]; guides: Record<string, GuideProgress> }): Promise<Backup> {
  return { type: 'sketchbook-backup', version: 2, exported: new Date().toISOString(), attempts: await allAttempts(), ...extra };
}

/** Parse a backup file with errors a person can act on. */
export function parseBackup(text: string): Backup {
  let data: Backup;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t valid JSON. Choose a file downloaded from “Download backup”.'); }
  if (isScene(text)) throw new Error('That’s a single sketch (.excalidraw), not a backup. Open its question and use “Import .excalidraw file” instead.');
  if (data?.type !== 'sketchbook-backup' || !Array.isArray(data.attempts)) throw new Error('That file isn’t a Sketchbook backup. Choose a file downloaded from “Download backup”.');
  if (data.version !== 1 && data.version !== 2) throw new Error('This backup was made by a newer version of Sketchbook. Reload the site and try again.');
  return data;
}

/** Restore attempts. Existing attempts with the same id are kept if newer. Returns how many were added or updated. */
export async function importAttempts(data: Backup) {
  const existing = new Map((await allAttempts()).map((a) => [a.id, a]));
  let added = 0;
  for (const attempt of data.attempts) {
    if (typeof attempt?.id !== 'string' || typeof attempt.slug !== 'string' || !isScene(attempt.scene)) continue;
    const current = existing.get(attempt.id);
    if (current && current.updatedAt >= attempt.updatedAt) continue;
    await saveAttempt({ ...attempt, elements: countElements(attempt.scene) });
    added++;
  }
  return added;
}

export async function deleteAllAttempts() {
  for (const a of await allAttempts()) await deleteAttempt(a);
}

export function download(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileSafe = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'attempt';
