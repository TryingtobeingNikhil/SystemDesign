import { ArrowUpRight, Check, ChevronDown, Clock3, ListOrdered, Printer, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { difficulties, skills as allSkills, topics as allTopics } from '../content/schema';
import { companyIndex, companyName, questions, readingLabels, type CatalogQuestion, type ReadingStatus } from '../data/catalog';
import { Link } from '../router';
import { allAttempts } from '../storage/attempts';
import { DifficultyChip } from '../components/Shell';
import { StarButton } from '../components/Continue';

const slugify = (value: string) => value.toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const readingOrder: ReadingStatus[] = ['walkthrough', 'partial', 'background', 'none', 'unreviewed'];
const sorts = { number: 'Ledger order', time: 'Shortest first', title: 'Title A–Z', easiest: 'Easiest first', hardest: 'Hardest first' } as const;
type SortKey = keyof typeof sorts;
const pageSizes = ['12', '24', '48', 'all'] as const;

export interface Filters {
  q: string; topic: string[]; skill: string[]; level: string[]; company: string[]; evidence: 'any' | 'reports'; reading: string[];
  sort: SortKey; per: (typeof pageSizes)[number]; page: number;
}
const empty: Filters = { q: '', topic: [], skill: [], level: [], company: [], evidence: 'any', reading: [], sort: 'number', per: '24', page: 1 };

export function parseFilters(search: string): Filters {
  const p = new URLSearchParams(search);
  const list = (key: string) => (p.get(key) ?? '').split(',').filter(Boolean);
  const sort = p.get('sort') as SortKey;
  const per = p.get('per') as Filters['per'];
  return {
    q: p.get('q') ?? '', topic: list('topic'), skill: list('skill'), level: list('level'), company: list('company'),
    evidence: p.get('evidence') === 'reports' ? 'reports' : 'any', reading: list('reading'),
    sort: sort in sorts ? sort : 'number', per: pageSizes.includes(per) ? per : '24', page: Math.max(1, Number(p.get('page')) || 1),
  };
}

function toSearch(f: Filters) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  for (const key of ['topic', 'skill', 'level', 'company', 'reading'] as const) if (f[key].length) p.set(key, f[key].join(','));
  if (f.evidence !== 'any') p.set('evidence', f.evidence);
  if (f.sort !== 'number') p.set('sort', f.sort);
  if (f.per !== '24') p.set('per', f.per);
  if (f.page > 1) p.set('page', String(f.page));
  const s = p.toString();
  return s ? `?${s}` : '';
}

const haystack = new Map(questions.map((q) => [q.slug, [q.n, q.title, q.summary, q.topic, q.ledgerTopic, ...q.skills, ...q.companies.map((c) => companyName(c.id))].join(' ').toLowerCase()]));

type Group = 'q' | 'topic' | 'skill' | 'level' | 'company' | 'reading';
function matches(q: CatalogQuestion, f: Filters, skip?: Group) {
  if (skip !== 'q' && f.q.trim()) {
    const text = haystack.get(q.slug)!;
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((token) => text.includes(token))) return false;
  }
  if (skip !== 'topic' && f.topic.length && !f.topic.includes(slugify(q.topic))) return false;
  if (skip !== 'skill' && f.skill.length && !f.skill.some((s) => q.skills.some((k) => slugify(k) === s))) return false;
  if (skip !== 'level' && f.level.length && !f.level.includes(slugify(q.difficulty))) return false;
  if (skip !== 'company' && f.company.length && !q.companies.some((c) => f.company.includes(c.id) && (f.evidence === 'any' || c.status !== 'catalog-tag'))) return false;
  if (skip !== 'company' && !f.company.length && f.evidence === 'reports' && !q.companies.some((c) => c.status !== 'catalog-tag')) return false;
  if (skip !== 'reading' && f.reading.length && !f.reading.includes(q.reading)) return false;
  return true;
}

function sortList(list: CatalogQuestion[], sort: SortKey) {
  const level = (q: CatalogQuestion) => difficulties.indexOf(q.difficulty);
  const sorted = [...list];
  if (sort === 'time') sorted.sort((a, b) => a.minutes - b.minutes || a.n - b.n);
  if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'easiest') sorted.sort((a, b) => level(a) - level(b) || a.n - b.n);
  if (sort === 'hardest') sorted.sort((a, b) => level(b) - level(a) || a.n - b.n);
  return sorted;
}

/** A multi-select popover built on <details>, so it works with keyboard and without custom focus traps. */
function Facet({ label, selected, children, onClear }: { label: string; selected: number; children: ReactNode; onClear: () => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Close when interaction moves elsewhere. Ignore focus landing on an ancestor (a click on plain text inside the panel can do that).
    const close = (event: Event) => {
      const target = event.target as Node;
      if (ref.current?.open && !ref.current.contains(target) && !(event.type === 'focusin' && target.contains(ref.current))) ref.current.open = false;
    };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape' && ref.current?.open) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('focusin', close); document.removeEventListener('keydown', esc); };
  }, []);
  return <details className="facet" ref={ref}>
    <summary aria-label={`${label}${selected ? `, ${selected} selected` : ''}`}><span>{label}</span>{selected > 0 && <span className="facet-count">{selected}</span>}<ChevronDown size={15} aria-hidden="true" /></summary>
    <div className="facet-panel" role="group" aria-label={label}>
      {children}
      {selected > 0 && <button type="button" className="text-link facet-clear" onClick={onClear}>Clear {label.toLowerCase()}</button>}
    </div>
  </details>;
}

function Option({ checked, count, onChange, children }: { checked: boolean; count: number; onChange: () => void; children: ReactNode }) {
  return <label className={`facet-option${count === 0 && !checked ? ' muted' : ''}`}>
    <input type="checkbox" checked={checked} onChange={onChange} />
    <span className="facet-box" aria-hidden="true">{checked && <Check size={12} />}</span>
    <span className="facet-label">{children}</span>
    <span className="facet-n">{count}</span>
  </label>;
}

function QuestionCard({ q, progress }: { q: CatalogQuestion; progress?: number }) {
  const url = `/questions/${q.slug}`;
  return <article className="question-card">
    <div className="card-meta"><DifficultyChip value={q.difficulty} /><span className="inline"><StarButton slug={q.slug} title={q.title} compact /><span className="card-no">No. {String(q.n).padStart(2, '0')}</span><Clock3 size={14} aria-hidden="true" /> {q.minutes} min</span></div>
    <p className="card-category">{q.topic}</p><h3><Link to={url}>{q.title}</Link></h3><p>{q.summary}</p>
    <p className="card-status">
      {q.approach && <span>{q.approach.count > 1 ? `${q.approach.count} worked approaches` : 'Worked approach'}</span>}
      <span>{readingLabels[q.reading].short}</span>
      {progress ? <span className="progress-mark">{progress === 1 ? 'Sketch in progress' : `${progress} attempts`}</span> : null}
    </p>
    <div className="card-actions"><Link className="text-link" to={url}>Sketch <ArrowUpRight size={16} /></Link><Link className="print-link" to={`${url}/print`} aria-label={`Print ${q.title}`}><Printer size={16} /> Print</Link></div>
  </article>;
}

export function Catalog({ search, setSearch }: { search: string; setSearch: (search: string) => void }) {
  const f = useMemo(() => parseFilters(search), [search]);
  const [query, setQuery] = useState(f.q);
  const [progress, setProgress] = useState<Record<string, number>>({});
  useEffect(() => { setQuery(f.q); }, [f.q]);
  useEffect(() => {
    allAttempts().then((list) => {
      const counts: Record<string, number> = {};
      for (const a of list) if (a.elements > 0) counts[a.slug] = (counts[a.slug] ?? 0) + 1;
      setProgress(counts);
    }).catch(() => {});
  }, []);
  // Debounce typing into the URL so history and screen readers are not flooded.
  useEffect(() => {
    if (query === f.q) return;
    const t = window.setTimeout(() => update({ q: query }), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  const update = (patch: Partial<Filters>) => setSearch(toSearch({ ...f, page: 1, ...patch }));
  const toggle = (key: 'topic' | 'skill' | 'level' | 'company' | 'reading', value: string) => update({ [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] });
  const count = (group: Group, test: (q: CatalogQuestion) => boolean) => questions.filter((q) => matches(q, f, group) && test(q)).length;

  const results = sortList(questions.filter((q) => matches(q, f)), f.sort);
  const per = f.per === 'all' ? results.length || 1 : Number(f.per);
  const pages = Math.max(1, Math.ceil(results.length / per));
  const page = Math.min(f.page, pages);
  const shown = results.slice((page - 1) * per, page * per);
  const active: { label: string; clear: () => void; group: Group }[] = [
    ...(f.q ? [{ label: `“${f.q}”`, clear: () => { setQuery(''); update({ q: '' }); }, group: 'q' as Group }] : []),
    ...f.topic.map((v) => ({ label: allTopics.find((t) => slugify(t) === v) ?? v, clear: () => toggle('topic', v), group: 'topic' as Group })),
    ...f.skill.map((v) => ({ label: allSkills.find((t) => slugify(t) === v) ?? v, clear: () => toggle('skill', v), group: 'skill' as Group })),
    ...f.level.map((v) => ({ label: difficulties.find((t) => slugify(t) === v) ?? v, clear: () => toggle('level', v), group: 'level' as Group })),
    ...f.company.map((v) => ({ label: companyName(v), clear: () => toggle('company', v), group: 'company' as Group })),
    ...(f.evidence === 'reports' ? [{ label: 'Candidate reports only', clear: () => update({ evidence: 'any' }), group: 'company' as Group }] : []),
    ...f.reading.map((v) => ({ label: readingLabels[v as ReadingStatus]?.short ?? v, clear: () => toggle('reading', v), group: 'reading' as Group })),
  ];
  const clearAll = () => { setQuery(''); setSearch(f.sort !== 'number' || f.per !== '24' ? toSearch({ ...empty, sort: f.sort, per: f.per }) : ''); };
  const companies = [...companyIndex].sort((a, b) => b.tagged + b.reported - (a.tagged + a.reported) || a.name.localeCompare(b.name));
  const relaxations = [...new Set(active.map((a) => a.group))].map((group) => ({ group, n: questions.filter((q) => matches(q, f, group)).length })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  const groupName: Record<Group, string> = { q: 'the search text', topic: 'topic filters', skill: 'skill filters', level: 'difficulty filters', company: 'company filters', reading: 'study material filters' };

  return <>
    <div className="filter-bar">
      <label className="search-box"><Search size={18} aria-hidden="true" /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search 55 questions, skills, companies…" aria-label="Search questions" /></label>
      <label className="select-box"><select value={f.sort} onChange={(e) => update({ sort: e.target.value as SortKey })} aria-label="Sort by">{Object.entries(sorts).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><ChevronDown size={15} /></label>
    </div>
    <div className="facet-row">
      <Facet label="Topic" selected={f.topic.length} onClear={() => update({ topic: [] })}>
        {allTopics.map((t) => <Option key={t} checked={f.topic.includes(slugify(t))} count={count('topic', (q) => q.topic === t)} onChange={() => toggle('topic', slugify(t))}>{t}</Option>)}
      </Facet>
      <Facet label="Skill" selected={f.skill.length} onClear={() => update({ skill: [] })}>
        {allSkills.map((s) => ({ s, n: count('skill', (q) => q.skills.includes(s)) })).filter(({ n, s }) => n > 0 || f.skill.includes(slugify(s))).map(({ s, n }) => <Option key={s} checked={f.skill.includes(slugify(s))} count={n} onChange={() => toggle('skill', slugify(s))}>{s}</Option>)}
      </Facet>
      <Facet label="Difficulty" selected={f.level.length} onClear={() => update({ level: [] })}>
        {difficulties.map((d) => <Option key={d} checked={f.level.includes(slugify(d))} count={count('level', (q) => q.difficulty === d)} onChange={() => toggle('level', slugify(d))}>{d}</Option>)}
      </Facet>
      <Facet label="Company" selected={f.company.length + (f.evidence === 'reports' ? 1 : 0)} onClear={() => update({ company: [], evidence: 'any' })}>
        <p className="facet-help">Tags come from a public catalog and are unverified unless a candidate report backs them. <Link to="/companies">How we label evidence</Link></p>
        <label className="facet-option evidence-toggle"><input type="checkbox" checked={f.evidence === 'reports'} onChange={() => update({ evidence: f.evidence === 'reports' ? 'any' : 'reports' })} /><span className="facet-box" aria-hidden="true">{f.evidence === 'reports' && <Check size={12} />}</span><span className="facet-label">Only candidate reports</span></label>
        <div className="facet-scroll">
          {companies.map((c) => <Option key={c.id} checked={f.company.includes(c.id)} count={count('company', (q) => q.companies.some((x) => x.id === c.id && (f.evidence === 'any' || x.status !== 'catalog-tag')))} onChange={() => toggle('company', c.id)}>{c.name}{c.reported > 0 && <span className="facet-tag">reported</span>}</Option>)}
        </div>
      </Facet>
      <Facet label="Study material" selected={f.reading.length} onClear={() => update({ reading: [] })}>
        {readingOrder.map((r) => ({ r, n: count('reading', (q) => q.reading === r) })).filter(({ r, n }) => n > 0 || f.reading.includes(r)).map(({ r, n }) => <Option key={r} checked={f.reading.includes(r)} count={n} onChange={() => toggle('reading', r)}>{readingLabels[r].short}</Option>)}
      </Facet>
      {active.length > 0 && <button type="button" className="text-link clear-all" onClick={clearAll}>Clear all</button>}
    </div>
    {active.length > 0 && <ul className="active-filters" aria-label="Active filters">{active.map((a) => <li key={a.label}><button type="button" onClick={a.clear} aria-label={`Remove filter ${a.label}`}>{a.label} <X size={13} aria-hidden="true" /></button></li>)}</ul>}
    <div className="results-bar">
      <p className="result-count" role="status">{results.length} {results.length === 1 ? 'question' : 'questions'}{results.length !== questions.length ? ` of ${questions.length}` : ''}{pages > 1 ? ` · page ${page} of ${pages}` : ''}</p>
      <details className="quick-jump">
        <summary><ListOrdered size={15} aria-hidden="true" /> Quick jump</summary>
        <ol className="jump-list">{questions.map((q) => <li key={q.slug} value={q.n}><Link to={`/questions/${q.slug}`}>{q.title.replace(/^Design (an?|the) /, '').replace(/^Design /, '')}</Link></li>)}</ol>
      </details>
    </div>
    {shown.length ? <div className="question-grid">{shown.map((q) => <QuestionCard key={q.slug} q={q} progress={progress[q.slug]} />)}</div>
      : <div className="empty"><Search size={24} aria-hidden="true" /><h3>No questions match all of these</h3>
        {relaxations.length ? <p>Try removing {relaxations.slice(0, 2).map((r, i) => <span key={r.group}>{i ? ' or ' : ''}<button type="button" className="text-link inline-button" onClick={() => { if (r.group === 'q') setQuery(''); update(r.group === 'q' ? { q: '' } : r.group === 'company' ? { company: [], evidence: 'any' } : { [r.group]: [] }); }}>{groupName[r.group]}</button> ({r.n} {r.n === 1 ? 'question' : 'questions'})</span>)}.</p> : <p>Try a different search.</p>}
        <button className="button secondary" onClick={clearAll}>Clear filters</button></div>}
    <div className="pager-row">
      {pages > 1 && <nav className="pager" aria-label="Pages">
        <button type="button" className="button secondary small" disabled={page === 1} onClick={() => update({ page: page - 1 })}>Previous</button>
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => <button type="button" key={n} className={`page-number${n === page ? ' current' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => update({ page: n })}>{n}</button>)}
        <button type="button" className="button secondary small" disabled={page === pages} onClick={() => update({ page: page + 1 })}>Next</button>
      </nav>}
      <label className="per-page">Show <span className="select-box"><select value={f.per} onChange={(e) => update({ per: e.target.value as Filters['per'] })} aria-label="Questions per page">{pageSizes.map((s) => <option key={s} value={s}>{s === 'all' ? 'All' : s}</option>)}</select><ChevronDown size={15} /></span> per page</label>
    </div>
  </>;
}
