import { ArrowRight, PencilLine, PlayCircle, Star, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { questionBySlug } from '../data/catalog';
import { guideIndex, publishedGuides } from '../data/guides';
import { Link } from '../router';
import { allAttempts, type Attempt } from '../storage/attempts';
import { allProgress } from '../storage/guideProgress';
import { toggleSaved, useSaved } from '../storage/saved';
import { DifficultyChip } from './Shell';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(t).toLocaleDateString();
};

export interface ContinueItem { key: string; kind: 'sketch' | 'guide'; title: string; detail: string; to: string; at: number }

/** Real drafts (with shapes) and unfinished guides, newest first. Client-only. */
export function useContinue(limit = 4) {
  const [items, setItems] = useState<ContinueItem[] | null>(null);
  useEffect(() => {
    let live = true;
    const progress = allProgress();
    const guides: ContinueItem[] = publishedGuides.flatMap((g) => {
      const p = progress[g.slug];
      if (!p || p.finished || !p.seen.length) return [];
      return [{ key: `g:${g.slug}`, kind: 'guide' as const, title: g.title, detail: `Visual guide · step ${p.seen.length} of ${p.total || '?'}`, to: `/learn/visual/${g.slug}${p.last ? `/${p.last}` : ''}`, at: p.updatedAt }];
    });
    allAttempts().catch(() => [] as Attempt[]).then((list) => {
      if (!live) return;
      const latest = new Map<string, Attempt>();
      for (const a of list) if (a.elements > 0 && !latest.has(a.slug)) latest.set(a.slug, a);
      const sketches: ContinueItem[] = [...latest.values()].map((a) => {
        const q = questionBySlug.get(a.slug);
        const g = a.slug.startsWith('guide-') ? guideIndex.find((x) => `guide-${x.slug}` === a.slug) : null;
        return { key: `a:${a.id}`, kind: 'sketch' as const, title: q?.title ?? (g ? `Redraw: ${g.title}` : a.slug), detail: `${a.name} · ${a.elements} shapes · ${ago(a.updatedAt)}`, to: q ? `/questions/${a.slug}` : g ? `/learn/visual/${g.slug}/redraw` : '/sketches', at: a.updatedAt };
      });
      setItems([...sketches, ...guides].sort((x, y) => y.at - x.at).slice(0, limit));
    });
    return () => { live = false; };
  }, [limit]);
  return items;
}

export function ContinueList({ items }: { items: ContinueItem[] }) {
  return <ul className="continue-list">{items.map((i) => <li key={i.key}>
    <Link to={i.to} className="continue-item">
      <span className="continue-icon" aria-hidden="true">{i.kind === 'sketch' ? <PencilLine size={16} /> : <PlayCircle size={16} />}</span>
      <span><span className="continue-title">{i.title}</span><span className="continue-detail">{i.detail}</span></span>
      <ArrowRight size={15} aria-hidden="true" className="continue-go" />
    </Link>
  </li>)}</ul>;
}

export function SavedList({ removable = false }: { removable?: boolean }) {
  const saved = useSaved();
  const items = saved.map((s) => questionBySlug.get(s.slug)).filter(Boolean);
  if (!items.length) return null;
  return <ul className="saved-list">{items.map((q) => q && <li key={q.slug}>
    <Link to={`/questions/${q.slug}`}><DifficultyChip value={q.difficulty} /> <span>{q.title}</span></Link>
    <span className="saved-meta">{q.minutes} min · <Link to={`/questions/${q.slug}/print`}>print</Link></span>
    {removable && <button type="button" className="icon-button" aria-label={`Remove ${q.title} from saved`} onClick={() => toggleSaved(q.slug)}><X size={15} /></button>}
  </li>)}</ul>;
}

/** Homepage strip. Renders nothing for first-time visitors. */
export function ContinueStrip() {
  const items = useContinue(3);
  const saved = useSaved();
  if (!items || (!items.length && !saved.length)) return null;
  return <section className="continue wrap" aria-labelledby="continue-title">
    <div className="continue-head"><h2 id="continue-title">Pick up where you left off</h2><Link className="text-link" to="/sketches">All my sketches <ArrowRight size={14} /></Link></div>
    <div className="continue-cols">
      {items.length > 0 && <div><p className="eyebrow">IN PROGRESS</p><ContinueList items={items} /></div>}
      {saved.length > 0 && <div><p className="eyebrow"><Star size={12} /> SAVED TO PRACTICE</p><SavedList /></div>}
    </div>
    <p className="notes-small">Kept in this browser only. <Link to="/your-data">What’s stored and how to back it up</Link></p>
  </section>;
}

export function StarButton({ slug, title, compact = false }: { slug: string; title: string; compact?: boolean }) {
  const saved = useSaved();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const on = mounted && saved.some((s) => s.slug === slug);
  return <button type="button" className={`star-button${compact ? ' compact' : ' button secondary'}${on ? ' on' : ''}`} aria-pressed={on}
    aria-label={compact ? `${on ? 'Remove' : 'Save'} ${title} ${on ? 'from' : 'to'} your practice list` : undefined}
    title={on ? 'Saved in this browser. Click to remove.' : 'Save to your practice list (this browser only)'} onClick={() => toggleSaved(slug)}>
    <Star size={16} aria-hidden="true" className={on ? 'star-on' : ''} />{!compact && (on ? 'Saved' : 'Save')}
  </button>;
}
