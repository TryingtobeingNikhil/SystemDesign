import { ArrowDownRight, ArrowLeft, BookOpen, ChevronDown, Download, Eye, EyeOff, FilePlus2, Maximize2, MoreHorizontal, PencilLine, Printer, Upload, X } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApproachView } from '../components/ApproachView';
import { PromptBody } from '../components/Prompt';
import { DifficultyChip } from '../components/Shell';
import { Companies, Reading, RelatedAndGuides } from '../components/StudyNotes';
import { Timer } from '../components/Timer';
import { StarButton } from '../components/Continue';
import type { QuestionRecord } from '../content/schema';
import { questionBySlug } from '../data/catalog';
import { hasApproach, preloadApproach, useApproach, useQuestion, useReading } from '../data/load';
import { Link } from '../router';
import type { BoardHandle } from '../SketchBoard';
import {
  attemptsFor, blankAttempt, countElements, deleteAttempt, download, fileSafe, getActive, isScene, onRemoteChange, saveAttempt, setActive, type Attempt,
} from '../storage/attempts';

const SketchBoard = lazy(() => import('../SketchBoard'));

class BoardBoundary extends Component<{ children: ReactNode; printUrl: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="board-placeholder"><p>The drawing board didn’t load. Reload to try again, or <Link to={this.props.printUrl}>use the paper worksheet</Link>.</p></div> : this.props.children;
  }
}

function FollowUps({ question }: { question: QuestionRecord }) {
  const [visible, setVisible] = useState(0);
  return <div className="prompt-section"><h2>Interview follow-ups</h2><p>Start with your sketch, then reveal these one at a time.</p>
    <ol className="followups" aria-live="polite">{question.followUps.slice(0, visible).map((item) => <li key={item.question}>{item.question}</li>)}</ol>
    {visible < question.followUps.length && <button className="button secondary" onClick={() => setVisible(visible + 1)}>Reveal follow-up {visible + 1} <ArrowDownRight size={15} /></button>}
  </div>;
}

/** Named local attempts plus the board. The board is client-only; the server renders a placeholder. */
export function Attempts({ slug, printUrl, children }: { slug: string; printUrl: string; children: (bar: ReactNode) => ReactNode }) {
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [current, setCurrent] = useState<Attempt | null>(null);
  const [status, setStatus] = useState('Drafts stay in this browser');
  const board = useRef<BoardHandle | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let live = true;
    attemptsFor(slug).then((list) => {
      if (!live) return;
      const active = list.find((a) => a.id === getActive(slug)) ?? list[list.length - 1];
      setAttempts(list);
      setCurrent(active ?? blankAttempt(slug, 'Attempt 1'));
    }).catch(() => { if (live) { setAttempts([]); setCurrent(blankAttempt(slug, 'Attempt 1')); setStatus('Browser storage is unavailable. Export your sketch to keep it.'); } });
    return () => { live = false; };
  }, [slug]);

  useEffect(() => onRemoteChange((msg) => {
    if (current && msg.id === current.id) setStatus(msg.type === 'saved' ? 'This attempt changed in another tab. Reload to see the latest.' : 'This attempt was deleted in another tab.');
  }), [current?.id]);

  const list = attempts && current && !attempts.some((a) => a.id === current.id) ? [...attempts, current] : attempts ?? [];

  async function persist(scene: string) {
    if (!current) return;
    const next = { ...current, scene, elements: countElements(scene), updatedAt: Date.now() };
    await saveAttempt(next);
    setActive(slug, next.id);
    setCurrent((c) => (c?.id === next.id ? { ...c, scene, elements: next.elements, updatedAt: next.updatedAt } : c));
    setAttempts((all) => (all ? [...all.filter((a) => a.id !== next.id), next].sort((a, b) => a.createdAt - b.createdAt) : all));
  }

  function switchTo(attempt: Attempt) {
    board.current?.serialize();
    setCurrent(attempt);
    if (attempts?.some((a) => a.id === attempt.id)) setActive(slug, attempt.id);
  }

  function nextName() {
    const used = new Set(list.map((a) => a.name));
    let n = list.length + 1;
    while (used.has(`Attempt ${n}`)) n++;
    return `Attempt ${n}`;
  }

  function closeMenu() { if (menu.current) menu.current.open = false; }

  async function importFile(file: File) {
    const text = await file.text();
    if (!isScene(text)) { setStatus(text.includes('sketchbook-backup') ? 'That’s a full backup. Restore it from Your data (footer link), not here.' : 'That file isn’t an Excalidraw sketch. Choose a .excalidraw file, for example one made with Export sketch.'); return; }
    const attempt = { ...blankAttempt(slug, file.name.replace(/\.(excalidraw|json)$/i, '').slice(0, 40) || nextName()), scene: text, elements: countElements(text) };
    await saveAttempt(attempt);
    setAttempts((all) => [...(all ?? []), attempt]);
    setActive(slug, attempt.id);
    board.current?.serialize();
    setCurrent(attempt);
    setStatus(`Imported “${attempt.name}”`);
  }

  function exportCurrent() {
    const scene = board.current?.serialize();
    if (!scene || !current) return;
    const saved = list.filter((a) => a.elements > 0 || a.id === current.id);
    download(saved.length > 1 ? `${slug}-${fileSafe(current.name)}.excalidraw` : `${slug}.excalidraw`, scene);
  }

  async function rename() {
    closeMenu();
    if (!current) return;
    const name = window.prompt('Name this attempt', current.name)?.trim();
    if (!name) return;
    const next = { ...current, name: name.slice(0, 60) };
    setCurrent(next);
    if (attempts?.some((a) => a.id === next.id)) { await saveAttempt(next); setAttempts((all) => all!.map((a) => (a.id === next.id ? next : a))); }
  }

  async function remove() {
    closeMenu();
    if (!current || !window.confirm(`Delete “${current.name}” from this browser? This can’t be undone.`)) return;
    await deleteAttempt(current);
    const rest = (attempts ?? []).filter((a) => a.id !== current.id);
    setAttempts(rest);
    setCurrent(rest[rest.length - 1] ?? blankAttempt(slug, 'Attempt 1'));
    setStatus('Attempt deleted');
  }

  const ready = Boolean(current && attempts);
  const bar = <div className="attempt-bar">
    <label className="select-box attempt-select"><span className="sr-only">Attempt</span>
      <select value={current?.id ?? ''} disabled={!ready} onChange={(e) => { const a = list.find((x) => x.id === e.target.value); if (a) switchTo(a); }} aria-label="Attempt">
        {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        {!ready && <option value="">Loading…</option>}
      </select><ChevronDown size={14} /></label>
    <button type="button" className="button secondary small" disabled={!ready} onClick={() => switchTo(blankAttempt(slug, nextName()))} title="Start a new blank attempt"><FilePlus2 size={15} /> <span className="wide-label">New</span></button>
    <details className="menu" ref={menu}>
      <summary className="button secondary small" aria-label="More attempt actions"><MoreHorizontal size={16} /></summary>
      <div className="menu-panel">
        <button type="button" onClick={() => { closeMenu(); fileInput.current?.click(); }}><Upload size={15} /> Import .excalidraw file</button>
        <button type="button" onClick={rename}><PencilLine size={15} /> Rename attempt</button>
        <Link to="/sketches"><BookOpen size={15} /> All my sketches</Link>
        <button type="button" className="danger" onClick={remove}><X size={15} /> Delete attempt</button>
      </div>
    </details>
    <input ref={fileInput} type="file" accept=".excalidraw,application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }} />
  </div>;

  return <>{children(bar)}
    <section className="board" aria-label="Drawing board">
      <BoardBoundary printUrl={printUrl}>
        {ready && current ? <Suspense fallback={<div className="board-placeholder">Opening the sketchbook…</div>}>
          <SketchBoard key={current.id} attemptKey={current.id} initialScene={current.scene} onSave={persist} onStatus={setStatus} handle={(h) => { board.current = h; }} />
        </Suspense> : <div className="board-placeholder">Opening the sketchbook…</div>}
      </BoardBoundary>
      <div className="board-footer"><span role="status">{status}</span><button className="text-link" onClick={exportCurrent} disabled={!ready}><Download size={15} /> Export sketch</button></div>
    </section>
  </>;
}

function ApproachPanel({ question }: { question: QuestionRecord }) {
  const approach = useApproach(question.slug);
  return <ApproachView question={question} approach={approach} />;
}

export function Workspace({ slug }: { slug: string }) {
  const question = useQuestion(slug);
  const reading = useReading(slug);
  const meta = questionBySlug.get(slug)!;
  const [compare, setCompare] = useState(false);
  const [prompt, setPrompt] = useState(true);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const url = `/questions/${slug}`;
  const approachReady = hasApproach(slug);

  return <main className="workspace wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to="/questions"><ArrowLeft size={16} /> Question bank</Link>
    <div className="workspace-header">
      <div><p className="eyebrow">No. {String(meta.n).padStart(2, '0')} · {question.topic}</p><h1>{question.title}</h1>
        <p className="workspace-meta"><DifficultyChip value={question.difficulty} /><span>{question.minutes} min</span><span className="skills">{question.skills.join(' · ')}</span></p></div>
      <div className="workspace-actions"><StarButton slug={slug} title={question.title} />{mounted && <Timer minutes={question.minutes} />}<Link className="button secondary" to={`${url}/print`}><Printer size={16} /> Paper worksheet</Link></div>
    </div>
    <div className="workspace-layout" data-prompt={prompt && !compare} data-compare={compare}>
      {prompt && !compare && <aside className="prompt-panel" id="prompt-panel" aria-label="Practice prompt">
        <div className="panel-heading"><span><BookOpen size={17} /> The prompt</span><button className="icon-button" aria-label="Hide prompt" onClick={() => setPrompt(false)}><X size={18} /></button></div>
        <div className="prompt-body"><PromptBody question={question} /><FollowUps question={question} /></div>
      </aside>}
      <div className="drawing-area">
        {mounted ? <Attempts slug={slug} printUrl={`${url}/print`}>{(bar) => <div className="panel-heading board-bar">
          <div className="board-bar-left">{(!prompt || compare) && <button className="button secondary small" onClick={() => { setPrompt(true); setCompare(false); }}><BookOpen size={16} /> Show prompt</button>}<span className="canvas-label"><PencilLine size={17} /> Your sketch</span>{bar}</div>
          {approachReady && <button className="button secondary small reveal" aria-expanded={compare} aria-controls="worked-example" onMouseEnter={() => preloadApproach(slug)} onFocus={() => preloadApproach(slug)} onClick={() => setCompare(!compare)}>{compare ? <EyeOff size={15} /> : <Eye size={15} />} {compare ? 'Hide' : 'Reveal'} worked approach</button>}
        </div>}</Attempts>
          : <><div className="panel-heading board-bar"><div className="board-bar-left"><span className="canvas-label"><PencilLine size={17} /> Your sketch</span></div></div><section className="board" aria-label="Drawing board"><div className="board-placeholder">Opening the sketchbook…</div><div className="board-footer"><span role="status">Drafts stay in this browser</span></div></section></>}
      </div>
      {compare && <section className="example-panel" id="worked-example" aria-label="Worked approach">
        <div className="panel-heading"><span><Eye size={16} /> Compare</span><span className="panel-actions"><Link className="text-link small-link" to={`${url}/review`}><Maximize2 size={14} /> Full page</Link><button className="icon-button" aria-label="Hide worked approach" onClick={() => setCompare(false)}><X size={18} /></button></span></div>
        <div className="example-scroll"><Suspense fallback={<p className="loading">Loading the worked approach…</p>}><ApproachPanel question={question} /></Suspense></div>
      </section>}
    </div>
    <div className="study-notes">
      <Reading meta={meta} reading={reading} />
      <Companies meta={meta} reading={reading} />
      <RelatedAndGuides meta={meta} question={question} />
    </div>
  </main>;
}

/** Full-page worked approach, still behind an explicit reveal. Also the paper-first path's "compare" step. */
export function Review({ slug }: { slug: string }) {
  const question = useQuestion(slug);
  const [shown, setShown] = useState(false);
  return <main className="review wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to={`/questions/${slug}`}><ArrowLeft size={16} /> Back to the sketch</Link>
    <p className="eyebrow">COMPARE YOUR SKETCH</p><h1>{question.title}</h1>
    {!shown ? <div className="reveal-gate">
      <p>Sketch first, on the board or on paper. When you have a design and answers to the follow-ups, reveal the worked approaches to compare.</p>
      <div className="hero-actions"><button className="button primary" onMouseEnter={() => preloadApproach(slug)} onClick={() => setShown(true)}><Eye size={16} /> Reveal worked approaches</button><Link className="text-link" to={`/questions/${slug}/print`}><Printer size={15} /> Print the worksheet first</Link></div>
    </div> : <Suspense fallback={<p className="loading">Loading the worked approach…</p>}><ReviewBody question={question} /></Suspense>}
  </main>;
}

function ReviewBody({ question }: { question: QuestionRecord }) {
  const approach = useApproach(question.slug);
  return <ApproachView question={question} approach={approach} wide />;
}
