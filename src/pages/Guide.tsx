import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, FileText, Pause, PencilLine, Play, Printer, RotateCcw, SquarePen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Sketch } from '../components/Sketch';
import { DifficultyChip } from '../components/Shell';
import type { GuideStep, VisualGuide } from '../content/schema';
import { articleBySlug, questionBySlug } from '../data/catalog';
import { useGuide } from '../data/load';
import { Link, navigate } from '../router';
import { markStep, readProgress, resetProgress, writeProgress, type GuideProgress } from '../storage/guideProgress';
import { Attempts } from './Workspace';

export const guideSpecialRoutes = ['finish', 'all', 'print', 'redraw'] as const;
const base = (slug: string) => `/learn/visual/${slug}`;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}

function Timing({ step }: { step: GuideStep }) {
  if (!step.timing?.length) return null;
  const total = step.timing.reduce((n, t) => n + t.ms, 0);
  return <div className="timing" aria-label="Illustrative timing">
    <p className="timing-head"><span>Where the time goes</span><span className="illustrative">Illustrative · see assumptions</span></p>
    <ul>{step.timing.map((t) => <li key={t.label} className={t.tone ?? 'normal'}>
      <span className="timing-label">{t.label}</span>
      <span className="timing-track"><span className="timing-bar" style={{ width: `${Math.max(2, (t.ms / Math.max(total, 1)) * 100)}%` }} /></span>
      <span className="timing-ms">{t.ms} ms</span>
    </li>)}</ul>
    <p className="timing-total">Total ≈ {total} ms</p>
  </div>;
}

function StepText({ step, n, total }: { step: GuideStep; n: number; total: number }) {
  return <>
    <p className="eyebrow">STEP {n} OF {total} · {step.label.toUpperCase()}</p>
    <h2 className="guide-step-title" id={`step-${step.id}`}>{step.title}</h2>
    {step.body.map((p) => <p key={p}>{p}</p>)}
    <p className="why"><strong>Why it matters.</strong> {step.why}</p>
  </>;
}

function PracticeList({ guide }: { guide: VisualGuide }) {
  return <ul className="related-list">{guide.practice.map((p, i) => {
    const q = questionBySlug.get(p.slug);
    return q ? <li key={p.slug} className={i === 0 ? 'primary' : ''}><Link to={`/questions/${q.slug}`}><DifficultyChip value={q.difficulty} /> <span>{q.title}</span></Link><span className="related-why">{p.why}</span></li>
      : <li key={p.slug}><span>{p.slug}</span><span className="related-why">Practice page coming soon</span></li>;
  })}</ul>;
}

function Sources({ guide }: { guide: VisualGuide }) {
  return <section className="article-reading" aria-labelledby="guide-sources">
    <p className="eyebrow">OFF-SITE SOURCES · NOT WRITTEN BY US</p><h2 id="guide-sources">Sources and further reading</h2>
    <ul className="reading-list">{guide.sources.map((s) => <li key={s.url}><a className="reading-title" href={s.url} rel="noopener">{s.title} <ArrowUpRight size={14} /></a>
      <p className="reading-meta"><span>{s.publisher}</span><span>{s.kind}</span><span>{s.access === 'free' ? 'Free' : s.access === 'signup' ? 'Free with sign-up' : 'Paid'}</span></p><p className="reading-note">{s.note}</p></li>)}</ul>
  </section>;
}

function Finish({ guide }: { guide: VisualGuide }) {
  useEffect(() => { writeProgress(guide.slug, { finished: true, total: guide.steps.length }); }, [guide.slug]);
  const first = questionBySlug.get(guide.practice[0]?.slug ?? '');
  return <div className="guide-finish">
    <section className="recap" aria-labelledby="recap-title"><p className="eyebrow">RECAP</p><h2 id="recap-title">What to remember</h2><ul>{guide.recap.map((r) => <li key={r}>{r}</li>)}</ul></section>
    <section className="redraw-card" aria-labelledby="redraw-title">
      <p className="eyebrow"><PencilLine size={13} /> NOW CLOSE THE GUIDE AND REDRAW IT</p>
      <h2 id="redraw-title">{guide.redraw.prompt}</h2>
      <p>Check your drawing against this list afterwards, not before:</p>
      <ul className="checklist">{guide.redraw.checklist.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="hero-actions"><Link className="button primary" to={`${base(guide.slug)}/redraw`}><SquarePen size={16} /> Redraw on a blank board</Link><Link className="button secondary" to={`${base(guide.slug)}/print`}><Printer size={16} /> Print the recap and redraw on paper</Link></div>
    </section>
    <section className="apply" aria-labelledby="apply-title"><p className="eyebrow">APPLY IT</p><h2 id="apply-title">{first ? `Sketch ${first.title.replace(/^Design /, '').replace(/^an? /, 'a ')}` : 'Practice questions'}</h2><PracticeList guide={guide} /></section>
    {guide.articles.length > 0 && <section className="apply"><p className="eyebrow">GO DEEPER WITH OUR GUIDES</p><ul className="guide-links">{guide.articles.map((a) => { const m = articleBySlug.get(a); return m ? <li key={a}><Link to={`/learn/${a}`}><span className="kind-tag">Article</span> {m.title}</Link></li> : null; })}</ul></section>}
    <Sources guide={guide} />
  </div>;
}

/** The step player. Path: /learn/visual/<slug>[/<step-id>|/finish] */
export function GuidePlayer({ slug, stepId }: { slug: string; stepId: string | null }) {
  const guide = useGuide(slug);
  const total = guide.steps.length;
  const index = stepId === 'finish' ? total : stepId ? guide.steps.findIndex((s) => s.id === stepId) : -1;
  const step = index >= 0 && index < total ? guide.steps[index] : null;
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  const [replay, setReplay] = useState(0);
  const [progress, setProgress] = useState<GuideProgress | null>(null);
  const live = useRef<HTMLParagraphElement>(null);
  const pathFor = (i: number) => (i < 0 ? base(slug) : i >= total ? `${base(slug)}/finish` : `${base(slug)}/${guide.steps[i].id}`);
  const go = (i: number) => navigate(pathFor(Math.max(-1, Math.min(total, i))), { replace: true });

  useEffect(() => { setProgress(readProgress(slug)); }, [slug]);
  useEffect(() => { if (step) setProgress(markStep(slug, step.id, total)); setReplay((r) => r + 1); }, [step?.id]);

  // Autoplay: advance after the packet animation plus reading time. Stops at the recap.
  useEffect(() => {
    if (!playing) return;
    if (index >= total) { setPlaying(false); return; }
    const motion = step?.motion?.length ?? 0;
    const words = step ? step.body.join(' ').split(/\s+/).length : 40;
    const t = window.setTimeout(() => go(index + 1), Math.max(5000, motion * 900 + words * 160));
    return () => window.clearTimeout(t);
  }, [playing, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setPlaying(false); go(index + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setPlaying(false); go(index - 1); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(total); }
      else if ((e.key === 'r' || e.key === 'R') && step) setReplay((r) => r + 1);
      else if (e.key === ' ' && t.tagName !== 'BUTTON' && t.tagName !== 'A') { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, total, step?.id]);

  const resumeAt = progress && !progress.finished && progress.last ? guide.steps.findIndex((s) => s.id === progress.last) : -1;
  const lastStep = guide.steps[total - 1];
  const shownState = step ?? (index >= total ? { ...lastStep, motion: [] } : { show: guide.steps[0]?.show, motion: [] });

  return <main className="guide wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to="/learn"><ArrowLeft size={16} /> Learn</Link>
    <div className="guide-head">
      <div><p className="eyebrow">VISUAL GUIDE · {guide.module.toUpperCase()}</p><h1>{guide.title}</h1></div>
      <p className="guide-links-top"><Link to={`${base(slug)}/all`}><FileText size={14} /> Read as one page</Link><Link to={`${base(slug)}/print`}><Printer size={14} /> Print recap</Link></p>
    </div>
    <p className="sr-only" aria-live="polite" ref={live}>{step ? `Step ${index + 1} of ${total}: ${step.title}` : index >= total ? 'Recap' : 'Introduction'}</p>
    <div className="guide-layout">
      <nav className="guide-chapters" aria-label="Guide steps">
        <ol>
          <li><Link to={base(slug)} aria-current={index === -1 ? 'step' : undefined} className={index === -1 ? 'current' : ''}><span className="chap-n">·</span> The problem</Link></li>
          {guide.steps.map((s, i) => <li key={s.id}><Link to={pathFor(i)} aria-current={i === index ? 'step' : undefined} className={`${i === index ? 'current' : ''}${progress?.seen.includes(s.id) ? ' seen' : ''}`}><span className="chap-n">{progress?.seen.includes(s.id) && i !== index ? <Check size={12} /> : i + 1}</span> {s.title}</Link></li>)}
          <li><Link to={pathFor(total)} aria-current={index === total ? 'step' : undefined} className={index === total ? 'current' : ''}><span className="chap-n">✎</span> Recap and redraw</Link></li>
        </ol>
      </nav>
      <div className="guide-stage">
        <div className="guide-figure">
          <Sketch spec={guide.diagram} state={shownState} animate={!reduced && Boolean(step)} replay={replay} figure={step ? `STEP ${index + 1} / ${total}` : index >= total ? 'THE WHOLE PICTURE' : 'THE CAST'} />
          {step && <Timing step={step} />}
        </div>
        <div className="guide-controls" role="group" aria-label="Playback">
          <button type="button" className="button secondary small" onClick={() => { setPlaying(false); go(index - 1); }} disabled={index < 0}><ChevronLeft size={16} /> Back</button>
          {step && step.motion?.length && !reduced ? <button type="button" className="button secondary small" onClick={() => setReplay((r) => r + 1)}><RotateCcw size={15} /> Replay step</button> : null}
          {index < total && <button type="button" className="button secondary small" aria-pressed={playing} onClick={() => { if (index < 0) go(0); setPlaying(!playing); }}>{playing ? <><Pause size={15} /> Pause</> : <><Play size={15} /> Play</>}</button>}
          <button type="button" className="button primary small" onClick={() => { setPlaying(false); go(index + 1); }} disabled={index >= total}>{index < 0 ? 'Start' : index === total - 1 ? 'Recap' : 'Next'} <ChevronRight size={16} /></button>
          <span className="guide-pos">{step ? `${index + 1} / ${total}` : index >= total ? 'Recap' : 'Intro'}</span>
        </div>
        <ol className="guide-timeline" aria-label="Step timeline">
          {guide.steps.map((s, i) => <li key={s.id}><Link to={pathFor(i)} aria-label={`Step ${i + 1}: ${s.label}`} aria-current={i === index ? 'step' : undefined} className={`${i === index ? 'current' : ''}${i < index ? ' done' : ''}`}><span className="dot" aria-hidden="true" /><span className="tl-label">{s.label}</span></Link></li>)}
        </ol>
        <p className="key-hint" aria-hidden="true">Keys: ← → to move · space to play or pause · R to replay</p>
        <article className="guide-text">
          {index === -1 && <>
            <p className="eyebrow">THE PROBLEM</p><h2 className="guide-step-title">{guide.summary}</h2><p>{guide.problem}</p>
            <h3>By the end you can</h3><ul>{guide.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
            {guide.assumptions.length > 0 && <><h3>Assumptions behind the numbers</h3><ul className="assumptions">{guide.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></>}
            <div className="hero-actions">
              <button type="button" className="button primary" onClick={() => go(resumeAt > 0 ? resumeAt : 0)}>{resumeAt > 0 ? <>Resume at step {resumeAt + 1} <ArrowRight size={15} /></> : <>Start the guide <ArrowRight size={15} /></>}</button>
              {resumeAt > 0 && <button type="button" className="text-link" onClick={() => { resetProgress(slug); setProgress(readProgress(slug)); go(0); }}>Start over</button>}
              {guide.practice[0] && <Link className="text-link" to={`/questions/${guide.practice[0].slug}`}>Skip to the practice question <ArrowRight size={15} /></Link>}
            </div>
          </>}
          {step && <StepText step={step} n={index + 1} total={total} />}
          {index >= total && <Finish guide={guide} />}
        </article>
      </div>
    </div>
  </main>;
}

/** Static, readable version: every step stacked, no motion. Good for reading, screen readers, and slow devices. */
export function GuideAll({ slug }: { slug: string }) {
  const guide = useGuide(slug);
  return <main className="guide guide-all wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to={base(slug)}><ArrowLeft size={16} /> Step-by-step version</Link>
    <p className="eyebrow">VISUAL GUIDE · ONE-PAGE VERSION</p><h1>{guide.title}</h1>
    <p className="lede">{guide.problem}</p>
    <h2 className="section-title">By the end you can</h2><ul>{guide.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
    {guide.assumptions.length > 0 && <><h2 className="section-title">Assumptions behind the numbers</h2><ul>{guide.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></>}
    {guide.steps.map((s, i) => <section key={s.id} className="static-step" id={s.id}>
      <Sketch spec={guide.diagram} state={s} figure={`STEP ${i + 1} / ${guide.steps.length}`} />
      <Timing step={s} />
      <div className="guide-text"><StepText step={s} n={i + 1} total={guide.steps.length} /></div>
    </section>)}
    <Finish guide={guide} />
  </main>;
}

/** One printed page: objectives, the full diagram, recap, the redraw prompt with space, and the practice question. */
export function GuidePrint({ slug }: { slug: string }) {
  const guide = useGuide(slug);
  const last = guide.steps[guide.steps.length - 1];
  const first = questionBySlug.get(guide.practice[0]?.slug ?? '');
  return <main className="worksheet guide-print" id="main-content" tabIndex={-1}>
    <div className="worksheet-toolbar"><Link className="back-link" to={base(slug)}><ArrowLeft size={16} /> Back to the guide</Link><button className="button primary" onClick={() => window.print()}><Printer size={17} /> Print recap</button></div>
    <section className="worksheet-page recap-page"><p className="eyebrow">SYSTEM DESIGN SKETCHBOOK / VISUAL GUIDE RECAP</p><h1>{guide.title}</h1>
      <p className="worksheet-meta">{guide.module} · free to copy and share</p>
      <div className="recap-cols">
        <div><h2>What to remember</h2><ul>{guide.recap.map((r) => <li key={r}>{r}</li>)}</ul></div>
        <div className="recap-figure"><Sketch spec={guide.diagram} state={{ ...last, motion: [] }} compact /></div>
      </div>
      <h2>Redraw from memory (fold the page so the figure is hidden)</h2><p>{guide.redraw.prompt}</p><div className="paper-grid recap-grid" />
      <p className="recap-check"><strong>Check afterwards:</strong> {guide.redraw.checklist.join(' · ')}</p>
      {first && <p className="recap-check"><strong>Apply it:</strong> {first.title} (No. {String(first.n).padStart(2, '0')} in the question bank)</p>}
    </section>
  </main>;
}

/** Redraw on a blank board. The guide diagram is never placed on the board. */
export function GuideRedraw({ slug }: { slug: string }) {
  const guide = useGuide(slug);
  const [mounted, setMounted] = useState(false);
  const [peek, setPeek] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => { if (mounted) writeProgress(slug, { redrawn: true }); }, [mounted]);
  const first = questionBySlug.get(guide.practice[0]?.slug ?? '');
  return <main className="workspace wrap" id="main-content" tabIndex={-1}>
    <Link className="back-link" to={`${base(slug)}/finish`}><ArrowLeft size={16} /> Back to the recap</Link>
    <div className="workspace-header"><div><p className="eyebrow">REDRAW FROM MEMORY</p><h1>{guide.title}</h1></div>
      <div className="workspace-actions">{first && <Link className="button primary" to={`/questions/${first.slug}`}>Apply it: {first.title.replace(/^Design /, '')} <ArrowRight size={15} /></Link>}</div></div>
    <div className="workspace-layout" data-prompt="true">
      <aside className="prompt-panel" aria-label="Redraw prompt"><div className="panel-heading"><span><PencilLine size={17} /> The prompt</span></div>
        <div className="prompt-body"><p className="prompt-context">{guide.redraw.prompt}</p>
          <h2>Then check</h2><ul className="checklist">{guide.redraw.checklist.map((c) => <li key={c}><label><input type="checkbox" /> {c}</label></li>)}</ul>
          <div className="prompt-section"><h2>Stuck?</h2><button type="button" className="button secondary" aria-expanded={peek} onClick={() => setPeek(!peek)}>{peek ? 'Hide' : 'Peek at'} the guide’s diagram</button>
            {peek && <div className="peek"><Sketch spec={guide.diagram} state={{ ...guide.steps[guide.steps.length - 1], motion: [] }} compact /></div>}</div>
        </div></aside>
      <div className="drawing-area">
        {mounted ? <Attempts slug={`guide-${slug}`} printUrl={`${base(slug)}/print`}>{(bar) => <div className="panel-heading board-bar"><div className="board-bar-left"><span className="canvas-label"><PencilLine size={17} /> Your redraw</span>{bar}</div></div>}</Attempts>
          : <section className="board"><div className="board-placeholder">Opening the sketchbook…</div></section>}
      </div>
    </div>
  </main>;
}
