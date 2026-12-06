import { ArrowUpRight, Download, Flag, Search, Star, Trash2 } from 'lucide-react';
import { ContinueList, SavedList, useContinue } from '../components/Continue';
import { openSearch } from '../components/Search';
import { useSaved } from '../storage/saved';
import { useEffect, useState } from 'react';
import { DifficultyChip } from '../components/Shell';
import { companyIndex, companyName, crawlDate, evidenceLabels, questionBySlug, questions, readingLabels, summary } from '../data/catalog';
import { guideIndex } from '../data/guides';
import { Link } from '../router';
import { issueUrl, site } from '../site';
import { allAttempts, deleteAttempt, download, fileSafe, type Attempt } from '../storage/attempts';

const approachLabel = { draft: 'Draft', checked: 'Checked', expert: 'Expert reviewed' } as const;

export function Coverage() {
  const s = summary;
  return <main className="info wrap" id="main-content" tabIndex={-1}>
    <header className="page-intro"><p className="eyebrow">COVERAGE LEDGER</p><h1>All 55 topics, accounted for.</h1>
      <p className="lede">Every topic from the audited reference catalog maps to one original question page here. This table is generated from the content files and checked on every build, so a missing page, approach or reading list fails the build instead of quietly disappearing.</p></header>
    <dl className="stat-row">
      <div><dt>Questions published</dt><dd>{s.questionsPublished} / {s.ledgerRows}</dd></div>
      <div><dt>Worked approaches</dt><dd>{s.approaches.total}<span> · {s.approaches.checked} checked, {s.approaches.draft} draft, {s.approaches.alternatives} alternatives</span></dd></div>
      <div><dt>Resources</dt><dd>{s.resources.total}<span> · {s.resources.vetted} vetted, {s.resources.added} added</span></dd></div>
      <div><dt>Reference links audited</dt><dd>{s.referenceAudit.decided} / {s.referenceAudit.links}<span> · {s.referenceAudit.kept} kept, {s.referenceAudit.dropped} dropped</span></dd></div>
      <div><dt>Candidate reports</dt><dd>{s.companyEvidence.reports}<span> · on {s.companyEvidence.questionsWithCandidateReports} questions</span></dd></div>
      <div><dt>Learn</dt><dd>{s.articles}<span> articles · {guideIndex.filter((g) => g.status === 'published').length} visual guides</span></dd></div>
    </dl>
    <div className="table-wrap"><table className="ledger">
      <thead><tr><th scope="col">No.</th><th scope="col">Topic</th><th scope="col">Our question</th><th scope="col">Worked approach</th><th scope="col">Study material</th><th scope="col">Company evidence</th><th scope="col">Reference</th></tr></thead>
      <tbody>{questions.map((q) => <tr key={q.slug}>
        <td className="mono">{String(q.n).padStart(2, '0')}</td>
        <td>{q.ledgerTopic}</td>
        <td><Link to={`/questions/${q.slug}`}>{q.title}</Link> <DifficultyChip value={q.difficulty} /></td>
        <td>{q.approach ? `${approachLabel[q.approach.status]}${q.approach.count > 1 ? ` · ${q.approach.count} approaches` : ''}` : <strong>Missing</strong>}</td>
        <td>{readingLabels[q.reading].short} <span className="muted">({q.readingCount})</span></td>
        <td>{q.companies.some((c) => c.status !== 'catalog-tag') ? `${q.companies.filter((c) => c.status !== 'catalog-tag').length} reported` : q.companies.length ? 'Catalog tags only' : 'Unknown'}</td>
        <td><a href={q.reference.url} rel="noopener">systemdesign.io <ArrowUpRight size={12} /></a> <span className="muted">{q.reference.kept}/{q.reference.links} kept</span></td>
      </tr>)}</tbody>
    </table></div>
    <p className="notes-small">Reference catalog audited {crawlDate}. Its difficulty labels and company tags are recorded as research data only; our difficulty is our own judgment. <a href={`${site.repo}/blob/main/docs/content-guide.md`}>How content is written and reviewed</a>.</p>
  </main>;
}

export function CompaniesPage() {
  const sorted = [...companyIndex].sort((a, b) => b.reported - a.reported || b.tagged - a.tagged || a.name.localeCompare(b.name));
  const unknown = questions.filter((q) => !q.companies.length);
  return <main className="info wrap" id="main-content" tabIndex={-1}>
    <header className="page-intro"><p className="eyebrow">COMPANY EVIDENCE</p><h1>Who asks what, and how we know.</h1>
      <p className="lede">Company names here are research evidence, not marketing. We never infer an attribution from a product name, a video title, a vague “FAANG” label, or a guess, and we don’t claim how often anything is asked.</p></header>
    <section className="learn-section"><h2 className="section-title">Evidence levels</h2>
      <dl className="evidence-legend">{(['multiple-reports', 'candidate-report', 'catalog-tag'] as const).map((s) => <div key={s}><dt><span className={`evidence ${s}`}>{evidenceLabels[s].short}</span></dt><dd>{evidenceLabels[s].long}</dd></div>)}
        <div><dt><span className="evidence unknown">Unknown</span></dt><dd>No specific company evidence. This is a normal, honest state for many good practice questions.</dd></div></dl>
      <p className="notes-small">Catalog tags come from the public catalog at systemdesign.io, audited {crawlDate}. Candidate reports are public posts (forums, blogs) where the author says they were asked the question; we record the link, the post date when visible, and what it says.</p>
      <p className="notes-actions"><a href={issueUrl('attribution', 'Attribution evidence')}><Flag size={14} /> Add evidence or report a wrong attribution</a></p>
    </section>
    <section className="learn-section"><h2 className="section-title">Companies</h2>
      <div className="table-wrap"><table className="ledger"><thead><tr><th scope="col">Company</th><th scope="col">Questions with candidate reports</th><th scope="col">Questions with catalog tags</th><th scope="col"></th></tr></thead>
        <tbody>{sorted.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.reported || '–'}</td><td>{c.tagged || '–'}</td><td><Link to={`/questions?company=${c.id}`}>Browse</Link>{c.reported ? <> · <Link to={`/questions?company=${c.id}&evidence=reports`}>Reported only</Link></> : null}</td></tr>)}</tbody></table></div>
    </section>
    {unknown.length > 0 && <section className="learn-section"><h2 className="section-title">Questions with no company evidence</h2><p>{unknown.map((q, i) => <span key={q.slug}>{i ? ' · ' : ''}<Link to={`/questions/${q.slug}`}>{q.title}</Link></span>)}</p></section>}
  </main>;
}

export function Sketches() {
  const [list, setList] = useState<Attempt[] | null>(null);
  const continueItems = useContinue(6);
  const saved = useSaved();
  const refresh = () => allAttempts().then(setList).catch(() => setList([]));
  useEffect(() => { refresh(); }, []);
  const grouped = new Map<string, Attempt[]>();
  for (const a of list ?? []) grouped.set(a.slug, [...(grouped.get(a.slug) ?? []), a]);
  const title = (slug: string) => questionBySlug.get(slug)?.title ?? (slug.startsWith('guide-') ? `Visual guide redraw: ${guideIndex.find((g) => `guide-${g.slug}` === slug)?.title ?? slug.slice(6)}` : slug);
  const link = (slug: string) => (questionBySlug.has(slug) ? `/questions/${slug}` : slug.startsWith('guide-') ? `/learn/visual/${slug.slice(6)}/redraw` : '/questions');
  const nothing = list !== null && !list.length && !saved.length && continueItems !== null && !continueItems.length;
  return <main className="info wrap" id="main-content" tabIndex={-1}>
    <header className="page-intro"><p className="eyebrow">MY SKETCHES · THIS BROWSER ONLY</p><h1>Your practice desk.</h1>
      <p className="lede">Drafts, saved questions and unfinished guides, kept on this device with no account. <Link to="/your-data">Back up, restore or erase</Link>.</p>
    </header>
    {nothing ? <div className="empty"><h2>Nothing here yet</h2><p>Open a question and draw, or tap the star on any question to save it for later. It all shows up here.</p>
      <div className="hero-actions center"><Link className="button primary" to={`/questions/${questions[0].slug}`}>Start with {questions[0].title.replace(/^Design /, '')}</Link><Link className="button secondary" to="/questions">Browse questions</Link><Link className="text-link" to="/your-data">Restore a backup</Link></div></div> : <>
      {continueItems && continueItems.length > 0 && <section className="learn-section"><h2 className="section-title">Continue</h2><ContinueList items={continueItems} /></section>}
      <section className="learn-section"><h2 className="section-title">Saved to practice</h2>
        {saved.length ? <SavedList removable /> : <p className="notes-small">Tap <Star size={13} aria-label="the star" /> on any question to queue it here.</p>}</section>
      {list && list.length > 0 && <section className="learn-section"><h2 className="section-title">All attempts</h2><div className="sketch-log">{[...grouped.entries()].map(([slug, attempts]) => <section key={slug} className="log-group"><h3><Link to={link(slug)}>{title(slug)}</Link></h3>
        <ul>{attempts.map((a) => <li key={a.id}><span className="log-name">{a.name}</span><span className="muted">{a.elements ? `${a.elements} shapes` : 'blank'} · updated {new Date(a.updatedAt).toLocaleString()}</span>
          <span className="log-actions"><button type="button" className="text-link" onClick={() => download(`${slug}-${fileSafe(a.name)}.excalidraw`, a.scene)} disabled={!a.scene}><Download size={14} /> Export</button>
            <button type="button" className="text-link danger" onClick={async () => { if (window.confirm(`Delete “${a.name}” for ${title(slug)}? Only this attempt is removed. This can’t be undone.`)) { await deleteAttempt(a); refresh(); } }}><Trash2 size={14} /> Delete this attempt</button></span></li>)}</ul></section>)}</div></section>}
    </>}
  </main>;
}

export function NotFound() {
  return <main className="wrap empty" id="main-content" tabIndex={-1}><h1>That page isn’t here.</h1><p>The link may be mistyped or the page may have moved. Every question keeps its original link.</p>
    <div className="hero-actions center"><button type="button" className="button primary" onClick={openSearch}><Search size={16} /> Search Sketchbook</button><Link className="button secondary" to="/questions">Browse questions</Link><Link className="text-link" to="/">Home</Link></div></main>;
}

export { companyName };
