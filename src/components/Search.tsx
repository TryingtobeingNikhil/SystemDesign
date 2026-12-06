import { ArrowRight, BookOpen, CornerDownLeft, Map, PencilLine, PlayCircle, Search as SearchIcon, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { articles, questions } from '../data/catalog';
import { publishedGuides } from '../data/guides';
import { paths } from '../content/paths';
import { navigate } from '../router';
import { useSaved } from '../storage/saved';

type Kind = 'question' | 'guide' | 'article' | 'path';
interface Entry { kind: Kind; title: string; detail: string; to: string; text: string; slug: string }

const kindLabel: Record<Kind, string> = { question: 'Question', guide: 'Visual guide', article: 'Article', path: 'Study path' };
const kindIcon: Record<Kind, ReactNode> = {
  question: <PencilLine size={15} aria-hidden="true" />, guide: <PlayCircle size={15} aria-hidden="true" />,
  article: <BookOpen size={15} aria-hidden="true" />, path: <Map size={15} aria-hidden="true" />,
};

const index: Entry[] = [
  ...questions.map((q) => ({ kind: 'question' as const, slug: q.slug, title: q.title, detail: `No. ${String(q.n).padStart(2, '0')} · ${q.difficulty} · ${q.minutes} min`, to: `/questions/${q.slug}`, text: [q.title, q.summary, q.topic, q.ledgerTopic, ...q.skills].join(' ') })),
  ...publishedGuides.map((g) => ({ kind: 'guide' as const, slug: g.slug, title: g.title, detail: `${g.module} · step by step`, to: `/learn/visual/${g.slug}`, text: [g.title, g.summary, g.module].join(' ') })),
  ...articles.map((a) => ({ kind: 'article' as const, slug: a.slug, title: a.title, detail: `${a.kind === 'case-study' ? 'Case study' : a.kind === 'pattern' ? 'Pattern' : 'Guide'} · ${a.minutes} min read`, to: `/learn/${a.slug}`, text: [a.title, a.summary, ...a.skills].join(' ') })),
  ...paths.map((p) => ({ kind: 'path' as const, slug: p.slug, title: p.title, detail: `${p.steps.length} steps`, to: `/learn#${p.slug}`, text: [p.title, p.summary].join(' ') })),
];

function score(e: Entry, tokens: string[]) {
  const title = e.title.toLowerCase();
  const text = e.text.toLowerCase();
  let s = 0;
  for (const t of tokens) {
    if (title.split(/\W+/).some((w) => w.startsWith(t))) s += 6;
    else if (title.includes(t)) s += 4;
    else if (text.includes(t)) s += 1;
    else if (t.length >= 4 && text.split(/\W+/).some((w) => w.startsWith(t.slice(0, -1)))) s += 1; // "cache" finds "Caching"

    else return 0;
  }
  return s;
}

const openEvent = 'sketchbook:search';
export const openSearch = () => window.dispatchEvent(new Event(openEvent));

/** Header button. Shows the shortcut on wide screens. */
export function SearchButton() {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return <button type="button" className="search-trigger" onClick={openSearch} aria-label="Search questions, guides and articles" aria-keyshortcuts="Control+K Meta+K /">
    <SearchIcon size={16} aria-hidden="true" /><span className="search-trigger-label">Search</span><kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
  </button>;
}

/** One search surface for questions, Visual Guides, articles and study paths. Ctrl/⌘+K or "/" opens it. */
export function SearchPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const saved = useSaved();

  useEffect(() => {
    const show = () => { returnFocus.current = document.activeElement as HTMLElement; setOpen(true); };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || Boolean(t.closest?.('.excalidraw'));
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); show(); }
      else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); show(); }
    };
    window.addEventListener(openEvent, show);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(openEvent, show); window.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => { if (open) { setActive(0); requestAnimationFrame(() => input.current?.focus()); } }, [open]);

  const close = () => { setOpen(false); setQuery(''); returnFocus.current?.focus?.(); };
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = useMemo(() => {
    if (!tokens.length) {
      const savedSet = new Set(saved.map((s) => s.slug));
      const starred = index.filter((e) => e.kind === 'question' && savedSet.has(e.slug));
      return [...starred, ...index.filter((e) => e.kind === 'guide'), ...index.filter((e) => e.kind === 'question' && !savedSet.has(e.slug)).slice(0, 4)];
    }
    const hits = index.map((e) => ({ e, s: score(e, tokens) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    // Keep every result type visible: up to 6 questions plus the best 2 of each other kind, best first.
    const cap: Record<Kind, number> = { question: 6, guide: 2, article: 3, path: 2 };
    const seen: Record<Kind, number> = { question: 0, guide: 0, article: 0, path: 0 };
    return hits.filter((x) => seen[x.e.kind]++ < cap[x.e.kind]).map((x) => x.e);
  }, [query, saved]);
  const questionHits = tokens.length ? index.filter((e) => e.kind === 'question' && score(e, tokens) > 0).length : 0;
  const allHref = `/questions?q=${encodeURIComponent(query.trim())}`;
  const go = (to: string) => { setOpen(false); setQuery(''); navigate(to); };
  if (!open) return null;

  const savedSet = new Set(saved.map((s) => s.slug));
  return <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="palette" role="dialog" aria-modal="true" aria-label="Search Sketchbook" onKeyDown={(e) => {
      // Keep focus inside the dialog: Tab moves between the field and the close button.
      if (e.key !== 'Tab') return;
      const items = [...e.currentTarget.querySelectorAll<HTMLElement>('input, button')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    }}>
      <div className="palette-input">
        <SearchIcon size={18} aria-hidden="true" />
        <input ref={input} value={query} placeholder="Search questions, guides, articles, study paths…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="palette-results"
          aria-activedescendant={results[active] ? `palette-${active}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - (tokens.length && questionHits ? 0 : 1))); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); const r = results[active]; if (r) go(r.to); else if (questionHits) go(allHref); }
          }} />
        <button type="button" className="icon-button" aria-label="Close search" onClick={close}><X size={18} /></button>
      </div>
      <p className="palette-hint">{tokens.length ? `${results.length ? '' : 'No matches. '}↑ ↓ to move, Enter to open, Esc to close` : saved.length ? 'Starred questions first, then Visual Guides' : 'Try “cache”, “payments”, “queue” or a company name on the question bank'}</p>
      <ul id="palette-results" role="listbox" className="palette-results">
        {results.map((r, i) => <li key={r.kind + r.slug} id={`palette-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}
          onMouseMove={() => setActive(i)} onClick={() => go(r.to)}>
          <span className={`palette-kind kind-${r.kind}`}>{kindIcon[r.kind]} {kindLabel[r.kind]}</span>
          <span className="palette-title">{r.title}{savedSet.has(r.slug) && r.kind === 'question' && <Star size={13} className="star-on" aria-label="Starred" />}</span>
          <span className="palette-detail">{r.detail}</span>
        </li>)}
        {tokens.length > 0 && questionHits > 0 && <li id={`palette-${results.length}`} role="option" aria-selected={active === results.length} className={`palette-all${active === results.length ? ' active' : ''}`} onMouseMove={() => setActive(results.length)} onClick={() => go(allHref)}>
          <span className="palette-title">See all {questionHits} matching questions in the question bank, with filters <ArrowRight size={14} /></span>
        </li>}
        {tokens.length > 0 && !results.length && <li className="palette-empty">Nothing matched “{query}”. Try a broader word, or <button type="button" className="text-link" onClick={() => go('/questions')}>browse all 55 questions</button>.</li>}
      </ul>
      <p className="palette-foot"><CornerDownLeft size={12} aria-hidden="true" /> open · Esc close · searches titles, summaries and skills on this device</p>
    </div>
  </div>;
}
