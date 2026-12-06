import { ArrowDown, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Clock3, NotebookPen, PencilLine, Printer, Search, X } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { questions, type Question } from './content/questions';

// Set before the editor is imported, including when served from a project subpath.
Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL(`${import.meta.env.BASE_URL}editor-assets/`, document.baseURI).href });
const SketchBoard = lazy(() => import('./SketchBoard'));
const featured = questions[0];
const questionUrl = (question: Question) => `#/questions/${question.slug}`;

function Blueprint() {
  return <div className="blueprint" aria-hidden="true">
    <div className="blueprint-label"><span>FIG. 01</span><span>THE FIRST DRAFT</span></div>
    <svg viewBox="0 0 500 240" fill="none">
      <defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M1 1L6 4 1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></marker></defs>
      <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d="M23 74Q64 71 131 75L135 132Q71 133 24 130Z" fill="#fffaf0" />
        <path d="M185 68Q242 65 294 69L297 129Q239 133 187 128Z" fill="#ffdfad" />
        <path d="M354 82L354 135C354 158 465 155 465 134L465 80" fill="#fffaf0" />
        <path d="M354 81C354 59 465 59 465 81C465 102 354 103 354 81Z" fill="#fffaf0" />
        <path d="M137 101Q157 95 180 99" markerEnd="url(#arrowhead)" />
        <path d="M300 100Q326 97 350 103" markerEnd="url(#arrowhead)" />
        <path d="M239 136Q239 156 240 175" strokeDasharray="4 5" markerEnd="url(#arrowhead)" />
        <path d="M194 182L286 178 289 223 194 226Z" fill="#e9eadc" />
        <path d="M352 203Q373 193 395 162" stroke="#aa4927" markerEnd="url(#arrowhead)" />
        <path d="M305 44l5-13m3 16 12-6m-14 14 14 2" stroke="#aa4927" />
      </g>
      <g fill="currentColor" textAnchor="middle" className="diagram-writing">
        <text x="78" y="109" transform="rotate(-3 78 109)">Client</text>
        <text x="241" y="105" transform="rotate(2 241 105)">API</text>
        <text x="409" y="125" transform="rotate(-2 409 125)">DB</text>
        <text x="242" y="208" transform="rotate(-3 242 208)">Cache?</text>
        <text x="388" y="221" className="diagram-note" transform="rotate(-7 388 221)">what breaks first?</text>
      </g>
    </svg>
  </div>;
}

function Header() {
  return <header className="site-header"><div className="wrap header-inner">
    <a className="brand" href="#/" aria-label="Sketchbook home"><span className="brand-mark"><NotebookPen size={19} /></span><span>sketchbook<span className="brand-dot">.</span></span></a>
    <div className="header-right"><a href="#/questions">Question bank</a><span className="open-label"><span /> Open source</span></div>
  </div></header>;
}

function Catalog() {
  const [query, setQuery] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('');
  const search = query.trim().toLowerCase();
  const matches = questions.filter((q) => (!difficulty || difficulty === q.difficulty) && (!category || category === q.category)
    && `${q.title} ${q.summary} ${q.category}`.toLowerCase().includes(search));
  if (sort === 'time') matches.sort((a, b) => a.minutes - b.minutes);
  if (sort === 'name') matches.sort((a, b) => a.title.localeCompare(b.title));
  return <>
    <section className="hero"><div className="wrap hero-grid"><div>
      <p className="eyebrow"><span /> SYSTEM DESIGN PRACTICE</p>
      <h1>Good design starts<br />with a <em>sketch.</em></h1>
      <p className="lede">Pick a system design question, sketch your approach, and explain your choices. A free whiteboard and a little room to think.</p>
      <div className="hero-actions"><a className="button primary" href={questionUrl(featured)}><PencilLine size={17} /> Start sketching <ArrowRight size={16} /></a><a className="text-link" href="#/questions">Browse questions <ArrowDown size={15} /></a></div>
    </div><Blueprint /></div></section>
    <section className="catalog wrap" aria-labelledby="catalog-title" id="question-bank" tabIndex={-1}>
      <div className="catalog-heading"><div><p className="eyebrow">THE QUESTION BANK</p><h2 id="catalog-title">Pick your next sketch.</h2></div><p>Every question starts with a blank board.<br className="wide-only" /> Prefer paper? Print the prompt.</p></div>
      <div className="filter-bar">
        <label className="search-box"><Search size={18} aria-hidden="true" /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search questions…" aria-label="Search questions" /></label>
        <label className="select-box"><select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Topic"><option value="">All topics</option>{[...new Set(questions.map((q) => q.category))].map((value) => <option key={value}>{value}</option>)}</select><ChevronDown size={15} /></label>
        <label className="select-box"><select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} aria-label="Difficulty"><option value="">All difficulties</option>{[...new Set(questions.map((q) => q.difficulty))].map((value) => <option key={value}>{value}</option>)}</select><ChevronDown size={15} /></label>
        <label className="select-box"><select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by"><option value="">Default order</option><option value="time">Shortest first</option><option value="name">Title A–Z</option></select><ChevronDown size={15} /></label>
      </div>
      <p className="result-count" role="status">{matches.length} {matches.length === 1 ? 'question' : 'questions'}{matches.length !== questions.length ? ` of ${questions.length}` : ''}</p>
      {matches.length ? <div className="question-grid">{matches.map((q) => <article className="question-card" key={q.slug}>
        <div className="card-meta"><span className={`chip ${q.difficulty.toLowerCase()}`}>{q.difficulty}</span><span className="inline"><Clock3 size={14} /> {q.minutes} min</span></div>
        <p className="card-category">{q.category}</p><h3><a href={questionUrl(q)}>{q.title}</a></h3><p>{q.summary}</p>
        <div className="card-actions"><a className="text-link" href={questionUrl(q)}>Sketch <ArrowUpRight size={16} /></a><a className="print-link" href={`${questionUrl(q)}/print`} aria-label={`Print ${q.title}`}><Printer size={16} /> Print</a></div>
      </article>)}</div> : <div className="empty"><Search size={24} /><h3>No matching questions</h3><p>Try a different search or clear the filters.</p><button className="button secondary" onClick={() => { setQuery(''); setDifficulty(''); setCategory(''); }}>Clear filters</button></div>}
    </section>
    <footer className="site-footer"><div className="wrap"><span><NotebookPen size={16} /> System Design Sketchbook</span><span>Free, open source, and no account required.</span></div></footer>
  </>;
}

function Prompt({ question }: { question: Question }) {
  return <><p>{question.summary}</p><h2>Requirements</h2><ul>{question.requirements.map((item) => <li key={item}>{item}</li>)}</ul><h2>Starting assumptions</h2><p>{question.assumptions}</p></>;
}

class BoardBoundary extends Component<{ children: ReactNode; printUrl: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="board-placeholder"><p>The drawing board didn’t load. Reload to try again, or <a href={this.props.printUrl}>use the paper worksheet</a>.</p></div> : this.props.children;
  }
}

function Workspace({ question }: { question: Question }) {
  const [visible, setVisible] = useState(0);
  const [example, setExample] = useState(false);
  const [prompt, setPrompt] = useState(true);
  return <main className="workspace wrap" id="main-content" tabIndex={-1}>
    <a className="back-link" href="#/questions"><ArrowLeft size={16} /> Question bank</a>
    <div className="workspace-header"><div><p className="eyebrow">{question.category}</p><h1>{question.title}</h1></div><a className="button secondary" href={`${questionUrl(question)}/print`}><Printer size={16} /> Paper worksheet</a></div>
    <div className="workspace-layout" data-prompt={prompt}>
      {prompt && <aside className="prompt-panel" id="prompt-panel" aria-label="Practice prompt">
        <div className="panel-heading"><span><BookOpen size={17} /> The prompt</span><button className="icon-button" aria-label="Hide prompt" onClick={() => setPrompt(false)}><X size={18} /></button></div>
        <div className="prompt-body">
          <Prompt question={question} />
          <div className="prompt-section"><h2>Interview follow-ups</h2><p>Start with your sketch, then reveal these one at a time.</p>
            <ol className="followups" aria-live="polite">{question.followUps.slice(0, visible).map((item) => <li key={item}>{item}</li>)}</ol>
            {visible < question.followUps.length && <button className="button secondary" onClick={() => setVisible(visible + 1)}>Reveal follow-up {visible + 1} <ArrowDownRight size={15} /></button>}
          </div>
          {question.references.length > 0 && <div className="prompt-section"><h2>Further reading</h2>{question.references.map(({ label, url }) => <a className="reference" key={url} href={url}>{label}<ArrowUpRight size={14} /></a>)}</div>}
        </div>
      </aside>}
      <div className="drawing-area">
        <div className="panel-heading board-bar"><div>{!prompt && <button className="button secondary small" onClick={() => setPrompt(true)}><BookOpen size={16} /> Show prompt</button>}<span className="canvas-label"><PencilLine size={17} /> Your sketch</span></div><button className="button secondary small" aria-expanded={example} aria-controls="worked-example" onClick={() => setExample(!example)}>{example ? 'Hide' : 'Reveal'} example <ChevronDown className={example ? 'turned' : ''} size={15} /></button></div>
        <div className={`drawing-layout${example ? ' comparing' : ''}`}>
          <BoardBoundary printUrl={`${questionUrl(question)}/print`}><Suspense fallback={<div className="board-placeholder">Opening the sketchbook…</div>}><SketchBoard slug={question.slug} /></Suspense></BoardBoundary>
          <section className="example-panel" id="worked-example" hidden={!example}><p className="eyebrow">ONE POSSIBLE APPROACH</p><h2>Worked example</h2><ol className="example-flow" aria-label="Example request path">{question.example.flow.map((step) => <li key={step}>{step}</li>)}</ol><p>{question.example.explanation}</p><h3>The trade-off</h3><p>{question.example.tradeoff}</p></section>
        </div>
      </div>
    </div>
  </main>;
}

function Worksheet({ question }: { question: Question }) {
  return <main className="worksheet" id="main-content" tabIndex={-1}>
    <div className="worksheet-toolbar"><a className="back-link" href={questionUrl(question)}><ArrowLeft size={16} /> Back to sketch</a><button className="button primary" onClick={() => window.print()}><Printer size={17} /> Print worksheet</button></div>
    <section className="worksheet-page"><p className="eyebrow">SYSTEM DESIGN SKETCHBOOK / PRACTICE SHEET</p><h1>{question.title}</h1><p className="worksheet-meta">{question.difficulty} · {question.minutes} min</p><Prompt question={question} /><h2>Draw your design</h2><div className="paper-grid" /><h2>Rough math and notes</h2><div className="paper-lines" /></section>
    <section className="worksheet-page follow-up-page"><p className="eyebrow">SYSTEM DESIGN SKETCHBOOK / FOLLOW-UPS</p><h2>{question.title}</h2><p>Finish your first sketch before answering these.</p><ol>{question.followUps.map((item) => <li key={item}>{item}<div className="paper-lines" /></li>)}</ol></section>
  </main>;
}

export function App() {
  const [route, setRoute] = useState(() => location.hash.slice(1) || '/');
  const shell = useRef<HTMLDivElement>(null);
  const isInitial = useRef(true);
  useEffect(() => {
    const update = () => setRoute(location.hash.slice(1) || '/');
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  const match = /^\/questions\/([a-z0-9-]+)(\/print)?$/.exec(route);
  const question = questions.find((item) => item.slug === match?.[1]);
  useEffect(() => {
    document.title = question ? `${question.title} · System Design Sketchbook` : 'System Design Sketchbook';
    if (route === '/questions') document.getElementById('question-bank')?.focus();
    else if (!isInitial.current) { window.scrollTo(0, 0); shell.current?.focus(); }
    isInitial.current = false;
  }, [route, question]);
  return <><a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a><Header />
    <div ref={shell} tabIndex={-1} className="route-shell" id={question ? undefined : 'main-content'}>
      {question ? match?.[2] ? <Worksheet key={question.slug} question={question} /> : <Workspace key={question.slug} question={question} /> : route === '/' || route === '/questions' ? <main><Catalog /></main> : <main className="wrap empty"><h1>That question isn’t here.</h1><a className="text-link" href="#/questions">Browse the question bank <ArrowRight size={16} /></a></main>}
    </div>
  </>;
}
