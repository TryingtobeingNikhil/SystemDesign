import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Clock3, Compass, Library, PlayCircle } from 'lucide-react';
import { articleBySlug, articles, questionBySlug } from '../data/catalog';
import { guideIndex, publishedGuides } from '../data/guides';
import { useArticle } from '../data/load';
import { paths } from '../content/paths';
import { curriculum } from '../content/guides/curriculum';
import { shelf } from '../content/shelf';
import { guideModules } from '../content/schema';
import { Link } from '../router';
import { DifficultyChip } from '../components/Shell';
import { readProgress } from '../storage/guideProgress';
import { useEffect, useState } from 'react';

const kindLabel = { guide: 'Guide', pattern: 'Pattern', 'case-study': 'Case study' } as const;
const accessLabel = { free: 'Free', signup: 'Free with sign-up', paid: 'Paid' } as const;

function StepLink({ step }: { step: { kind: 'article' | 'question'; slug: string } }) {
  if (step.kind === 'question') {
    const q = questionBySlug.get(step.slug);
    return q ? <Link to={`/questions/${q.slug}`}><span className="kind-tag practice">Sketch</span> {q.title}</Link> : null;
  }
  const a = articleBySlug.get(step.slug);
  return a ? <Link to={`/learn/${a.slug}`}><span className="kind-tag">{kindLabel[a.kind]}</span> {a.title}</Link> : null;
}

export function LearnIndex() {
  const [progress, setProgress] = useState<Record<string, string>>({});
  useEffect(() => {
    const p: Record<string, string> = {};
    for (const g of publishedGuides) { const r = readProgress(g.slug); if (r.finished) p[g.slug] = 'Finished'; else if (r.seen.length) p[g.slug] = `Step ${r.seen.length} of ${r.total || '?'}`; }
    setProgress(p);
  }, []);
  return <main className="learn wrap" id="main-content" tabIndex={-1}>
    <header className="page-intro">
      <p className="eyebrow">LEARN · FREE, NO SIGN-IN</p>
      <h1>Follow it. Redraw it. <em>Apply it.</em></h1>
      <p className="lede">Visual Guides walk through a system one step at a time. Then you close the guide, redraw it from memory on a blank board or paper, and apply the idea to a practice question. Written guides and case studies go deeper.</p>
    </header>

    <section aria-labelledby="visual-title" className="learn-section">
      <div className="catalog-heading"><div><p className="eyebrow"><PlayCircle size={13} /> VISUAL GUIDES</p><h2 id="visual-title">Watch a system move, one step at a time.</h2></div><p>{publishedGuides.length} published · {guideIndex.length - publishedGuides.length} planned</p></div>
      <div className="guide-grid">{publishedGuides.map((g) => {
        const first = g.practice[0] ? questionBySlug.get(g.practice[0]) : null;
        return <article className="guide-card" key={g.slug}>
          <p className="card-category">{g.module}</p>
          <h3><Link to={`/learn/visual/${g.slug}`}>{g.title}</Link></h3>
          <p>{g.summary}</p>
          {first && <p className="card-status"><span>Apply it: {first.title}</span>{progress[g.slug] && <span className="progress-mark">{progress[g.slug]}</span>}</p>}
          <div className="card-actions"><Link className="text-link" to={`/learn/visual/${g.slug}`}>{progress[g.slug] && progress[g.slug] !== 'Finished' ? 'Resume' : 'Start'} <ArrowRight size={15} /></Link><Link className="print-link" to={`/learn/visual/${g.slug}/print`}>Print recap</Link></div>
        </article>;
      })}</div>
      <details className="curriculum">
        <summary><Compass size={16} aria-hidden="true" /> The full Visual Guide map: {guideModules.length} modules</summary>
        <p className="notes-small">Planned guides are listed so you can see where the series is going. Until a guide ships, its practice questions and Learn articles already cover the idea.</p>
        <ol className="module-list">{curriculum.map((m) => <li key={m.module}><h3>{m.module}</h3><ul>{m.guides.map((g) => <li key={g.slug} className={g.status}>
          {g.status === 'published' && publishedGuides.some((p) => p.slug === g.slug) ? <Link to={`/learn/visual/${g.slug}`}>{g.title}</Link> : <span>{g.title}</span>}
          <span className="guide-status">{g.status === 'published' ? 'Published' : 'Planned'}</span>
          {g.practice.length > 0 && <span className="guide-practice">Practice: {g.practice.map((s, i) => { const q = questionBySlug.get(s); return q ? <span key={s}>{i ? ', ' : ''}<Link to={`/questions/${s}`}>{q.title.replace(/^Design (an?|the) /, '')}</Link></span> : null; })}</span>}
        </li>)}</ul></li>)}</ol>
      </details>
    </section>

    <section aria-labelledby="paths-title" className="learn-section">
      <div className="catalog-heading"><div><p className="eyebrow">STUDY PATHS</p><h2 id="paths-title">Short routes through reading and sketching.</h2></div></div>
      <div className="paths">{paths.map((p) => <article className="path" key={p.slug} id={p.slug}>
        <h3>{p.title}</h3><p>{p.summary}</p>
        <ol>{p.steps.map((s) => <li key={s.kind + s.slug}><StepLink step={s} /></li>)}</ol>
      </article>)}</div>
    </section>

    <section aria-labelledby="articles-title" className="learn-section">
      <div className="catalog-heading"><div><p className="eyebrow">WRITTEN GUIDES, PATTERNS AND CASE STUDIES</p><h2 id="articles-title">Original articles.</h2></div><p>Written by the Sketchbook project. Off-site reading is labeled separately.</p></div>
      {(['guide', 'pattern', 'case-study'] as const).map((kind) => {
        const list = articles.filter((a) => a.kind === kind);
        return list.length ? <div key={kind} className="article-group"><h3>{kind === 'case-study' ? 'Case studies' : `${kindLabel[kind]}s`}</h3>
          <div className="article-list">{list.map((a) => <Link key={a.slug} className="article-card" to={`/learn/${a.slug}`}><span className="card-category">{kindLabel[a.kind]} · {a.minutes} min</span><span className="article-card-title">{a.title}</span><span className="article-card-summary">{a.summary}</span></Link>)}</div></div> : null;
      })}
    </section>

    <section aria-labelledby="shelf-teaser" className="learn-section shelf-teaser">
      <div><p className="eyebrow"><Library size={13} /> READING SHELF</p><h2 id="shelf-teaser">Primary sources, paired with what you’re practicing.</h2>
        <p>{shelf.filter((s) => s.access === 'free').length} free papers, docs and books, plus a few clearly marked optional paid books.</p></div>
      <Link className="button secondary" to="/learn/shelf"><BookOpen size={16} /> Open the shelf</Link>
    </section>
  </main>;
}

export function ArticlePage({ slug }: { slug: string }) {
  const mod = useArticle(slug);
  const meta = mod.meta;
  const Body = mod.default;
  const index = articles.findIndex((a) => a.slug === slug);
  const next = articles[(index + 1) % articles.length];
  const practice = meta.practice.map((s) => questionBySlug.get(s)).filter(Boolean);
  return <main className="article wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to="/learn"><ArrowLeft size={16} /> Learn</Link>
    <header className="article-head">
      <p className="eyebrow">{kindLabel[meta.kind].toUpperCase()} · ORIGINAL</p>
      <h1>{meta.title}</h1>
      <p className="lede">{meta.summary}</p>
      <p className="article-meta"><span><Clock3 size={14} /> {meta.minutes} min read</span><span>Published {meta.published}{meta.updated ? ` · updated ${meta.updated}` : ''}</span><span>{meta.skills.join(' · ')}</span></p>
    </header>
    <div className="prose"><Body /></div>
    <section className="article-practice" aria-labelledby="practice-title">
      <p className="eyebrow">PRACTICE WITH THIS</p><h2 id="practice-title">Now sketch one.</h2>
      <ul className="related-list">{practice.map((q) => q && <li key={q.slug}><Link to={`/questions/${q.slug}`}><DifficultyChip value={q.difficulty} /> <span>{q.title}</span></Link><span className="related-why">{q.minutes} min</span></li>)}</ul>
    </section>
    {meta.furtherReading?.length ? <section className="article-reading" aria-labelledby="further-title">
      <p className="eyebrow">OFF-SITE READING · NOT WRITTEN BY US</p><h2 id="further-title">Further reading</h2>
      <ul className="reading-list">{meta.furtherReading.map((r) => <li key={r.url}><a className="reading-title" href={r.url} rel="noopener">{r.title} <ArrowUpRight size={14} /></a><p className="reading-meta"><span>{r.publisher}</span></p><p className="reading-note">{r.note}</p></li>)}</ul>
    </section> : null}
    {next && next.slug !== slug && <p className="next-article"><Link className="text-link" to={`/learn/${next.slug}`}>Next: {next.title} <ArrowRight size={15} /></Link></p>}
  </main>;
}

export function Shelf() {
  const free = shelf.filter((s) => !s.optional);
  const optional = shelf.filter((s) => s.optional);
  const Entry = ({ s }: { s: (typeof shelf)[number] }) => <li>
    <a className="reading-title" href={s.url} rel="noopener">{s.title} <ArrowUpRight size={14} /></a>
    <p className="reading-meta"><span>{s.author}</span><span>{s.kind.replace('-', ' ')}</span><span className={s.access === 'paid' ? 'paid' : ''}>{accessLabel[s.access]}</span></p>
    <p className="reading-note">{s.note}</p>
    <p className="shelf-pairs">Pairs with: {[
      ...s.pairs.guides.map((g) => { const x = guideIndex.find((i) => i.slug === g); return x ? <Link key={g} to={publishedGuides.some((p) => p.slug === g) ? `/learn/visual/${g}` : '/learn'}>{x.title}</Link> : null; }),
      ...s.pairs.articles.map((a) => { const x = articleBySlug.get(a); return x ? <Link key={a} to={`/learn/${a}`}>{x.title}</Link> : null; }),
      ...s.pairs.questions.map((q) => { const x = questionBySlug.get(q); return x ? <Link key={q} to={`/questions/${q}`}>{x.title}</Link> : null; }),
    ].filter(Boolean).reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, ' · ', el] : [el]), [])}</p>
  </li>;
  return <main className="learn wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to="/learn"><ArrowLeft size={16} /> Learn</Link>
    <header className="page-intro"><p className="eyebrow"><Library size={13} /> READING SHELF</p><h1>Read the sources.</h1>
      <p className="lede">Papers, docs and free books that pair with our guides and questions. Notes are ours; the works belong to their authors. Everything on Sketchbook itself stays free.</p></header>
    <section className="learn-section"><h2 className="section-title">Free primary sources</h2><ul className="reading-list">{free.map((s) => <Entry key={s.id} s={s} />)}</ul></section>
    {optional.length > 0 && <section className="learn-section"><h2 className="section-title">Optional books and paid resources</h2><p className="notes-small">Not required for anything on this site. Listed because people ask what to read next.</p><ul className="reading-list">{optional.map((s) => <Entry key={s.id} s={s} />)}</ul></section>}
  </main>;
}
