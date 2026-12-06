/** Visual Guide progress, kept in this browser only. */
export interface GuideProgress { last: string | null; seen: string[]; total: number; finished: boolean; redrawn: boolean; updatedAt: number }
const key = (slug: string) => `sd-sketchbook:guide:${slug}`;
const empty: GuideProgress = { last: null, seen: [], total: 0, finished: false, redrawn: false, updatedAt: 0 };

export function readProgress(slug: string): GuideProgress {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(key(slug)) ?? '{}') }; } catch { return { ...empty }; }
}

export function writeProgress(slug: string, patch: Partial<GuideProgress>) {
  const next = { ...readProgress(slug), ...patch, updatedAt: Date.now() };
  try { localStorage.setItem(key(slug), JSON.stringify(next)); } catch { /* not critical */ }
  return next;
}

export function markStep(slug: string, stepId: string, total: number) {
  const p = readProgress(slug);
  return writeProgress(slug, { last: stepId, total, seen: p.seen.includes(stepId) ? p.seen : [...p.seen, stepId] });
}

export function resetProgress(slug: string) {
  try { localStorage.removeItem(key(slug)); } catch { /* ignore */ }
}

const prefix = 'sd-sketchbook:guide:';
/** Every guide with saved progress in this browser. */
export function allProgress(): Record<string, GuideProgress> {
  const out: Record<string, GuideProgress> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) out[k.slice(prefix.length)] = readProgress(k.slice(prefix.length));
    }
  } catch { /* storage blocked */ }
  return out;
}
export function clearAllProgress() {
  try { Object.keys(allProgress()).forEach((slug) => localStorage.removeItem(prefix + slug)); } catch { /* ignore */ }
}
export function restoreProgress(all: Record<string, GuideProgress>) {
  for (const [slug, p] of Object.entries(all ?? {})) if (/^[a-z0-9-]+$/.test(slug) && p && Array.isArray(p.seen)) writeProgress(slug, p);
}
