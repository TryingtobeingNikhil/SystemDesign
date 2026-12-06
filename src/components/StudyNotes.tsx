import { ArrowUpRight, Flag } from 'lucide-react';
import type { ReactNode } from 'react';
import type { QuestionRecord } from '../content/schema';
import { articleBySlug, companyName, crawlDate, evidenceLabels, questionBySlug, readingLabels, type CatalogQuestion, type ReadingData } from '../data/catalog';
import { guidesForQuestion } from '../data/guides';
import { Link } from '../router';
import { issueUrl } from '../site';
import { DifficultyChip } from './Shell';

const depthLabel: Record<string, string> = {
  'full-walkthrough': 'Full walkthrough', partial: 'Partial', background: 'Background', paper: 'Paper',
  'mock-interview': 'Mock interview', 'interview-report': 'Interview report',
};
const accessLabel: Record<string, string> = { free: 'Free', signup: 'Free with sign-up', paid: 'Paid', unknown: 'Access unknown' };
const typeLabel: Record<string, string> = {
  article: 'Article', 'engineering-blog': 'Engineering blog', video: 'Video', paper: 'Paper', documentation: 'Docs',
  course: 'Course', 'mock-interview': 'Mock interview', discussion: 'Discussion', book: 'Book',
};

function Section({ id, eyebrow, title, children, aside }: { id: string; eyebrow: string; title: string; children: ReactNode; aside?: ReactNode }) {
  return <section className="notes-section" aria-labelledby={id}>
    <div className="notes-head"><div><p className="eyebrow">{eyebrow}</p><h2 id={id}>{title}</h2></div>{aside}</div>
    {children}
  </section>;
}

export function Reading({ meta, reading }: { meta: CatalogQuestion; reading: ReadingData }) {
  const dropped = reading.audit.filter((a) => a.decision === 'dropped');
  return <Section id="reading-title" eyebrow="OFF-SITE READING · OTHER PEOPLE’S WORK, OUR NOTES" title="Further reading"
    aside={<span className={`status-pill ${meta.reading}`} title={readingLabels[meta.reading].long}>{readingLabels[meta.reading].short}</span>}>
    <p className="notes-intro">{readingLabels[meta.reading].long} Links go to other sites; we credit and describe them rather than copy them.</p>
    {reading.gapNote && <p className="gap-note">{reading.gapNote}</p>}
    {reading.entries.length > 0 && <ol className="reading-list">{reading.entries.map((r) => <li key={r.id}>
      <a className="reading-title" href={r.url} rel="noopener">{r.title} <ArrowUpRight size={14} aria-hidden="true" /></a>
      <p className="reading-meta"><span>{r.publisher}{r.author ? ` · ${r.author}` : ''}</span><span>{typeLabel[r.type]}</span><span className={`depth ${r.depth}`}>{depthLabel[r.depth]}</span><span>{accessLabel[r.access]}</span><span className={`review ${r.review}`}>{r.review === 'vetted' ? 'Vetted' : 'Not yet reviewed'}</span></p>
      <p className="reading-note">{r.note}</p>
      <p className="reading-checked">Link checked {r.checked}{r.linkStatus === 'blocked-to-checker' ? ' (the site blocks automated checks; confirmed manually)' : ''}</p>
    </li>)}</ol>}
    <p className="notes-actions"><a href={issueUrl('bad-link', `Bad link on ${meta.title}`, `Question: ${meta.title} (/questions/${meta.slug})\nLink: \nWhat is wrong: `)}><Flag size={14} aria-hidden="true" /> Report a bad or misleading link</a></p>
    {reading.audit.length > 0 && <details className="audit">
      <summary>Reference audit: {reading.audit.filter((a) => a.decision === 'kept').length} of {reading.audit.length} links from the audited catalog kept</summary>
      {dropped.length ? <ul>{dropped.map((d) => <li key={d.url}><span className="audit-url">{d.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)}</span> {d.reason}</li>)}</ul> : <p>Every recommended link was kept.</p>}
      <p>We audited the public catalog at systemdesign.io on {crawlDate}. Dropped links are not linked here on purpose.</p>
    </details>}
  </Section>;
}

export function Companies({ meta, reading }: { meta: CatalogQuestion; reading: ReadingData }) {
  const reported = meta.companies.filter((c) => c.status !== 'catalog-tag');
  const tagOnly = meta.companies.filter((c) => c.status === 'catalog-tag');
  return <Section id="companies-title" eyebrow="COMPANY EVIDENCE · NOT A FREQUENCY CLAIM" title="Where it has been reported">
    {!meta.companies.length && <p className="notes-intro">Unknown. {meta.vagueCompanyTags ? 'The reference catalog only says “Some FAANG”, which is too vague to attribute. ' : ''}No public candidate report found yet.</p>}
    {reported.length > 0 && <>
      <h3>Candidate reports</h3>
      <ul className="evidence-list">{reported.map((c) => <li key={c.id}>
        <span className={`evidence ${c.status}`}>{evidenceLabels[c.status].short}</span> <strong>{companyName(c.id)}</strong>
        <ul>{reading.reports.filter((r) => r.company === c.id).map((r) => <li key={r.url}><a href={r.url} rel="noopener">{r.note}</a>{r.date ? ` · posted ${r.date}` : ''} · checked {r.checked}</li>)}</ul>
      </li>)}</ul>
    </>}
    {tagOnly.length > 0 && <>
      <h3>Catalog tags (unverified)</h3>
      <p className="tag-cloud">{tagOnly.map((c) => <span key={c.id} className="evidence catalog-tag">{companyName(c.id)}</span>)}</p>
      <p className="notes-small">Assigned by the <a href={meta.reference.url} rel="noopener">reference catalog</a> (audited {crawlDate}). We have not verified that these companies ask this question.{meta.vagueCompanyTags ? ' A vague “Some FAANG” label was also listed and is not shown.' : ''}</p>
    </>}
    <p className="notes-actions"><a href={issueUrl('attribution', `Attribution on ${meta.title}`, `Question: ${meta.title} (/questions/${meta.slug})\nCompany: \nEvidence link: \n`)}><Flag size={14} aria-hidden="true" /> Report or add attribution evidence</a> · <Link to="/companies">How we label evidence</Link></p>
  </Section>;
}

export function RelatedAndGuides({ meta }: { meta: CatalogQuestion; question: QuestionRecord }) {
  const related = meta.related.map((s) => questionBySlug.get(s)).filter(Boolean) as CatalogQuestion[];
  const guides = meta.guides.map((s) => articleBySlug.get(s)).filter(Boolean);
  const visual = guidesForQuestion(meta.slug);
  return <Section id="related-title" eyebrow="KEEP GOING" title="Related practice and guides">
    {(guides.length > 0 || visual.length > 0) && <><h3>From our Learn guides</h3><ul className="guide-links">
      {visual.map((g) => <li key={g.slug}><Link to={`/learn/visual/${g.slug}`}><span className="kind-tag">Visual guide</span> {g.title}</Link></li>)}
      {guides.map((g) => g && <li key={g.slug}><Link to={`/learn/${g.slug}`}><span className="kind-tag">{g.kind === 'case-study' ? 'Case study' : g.kind === 'pattern' ? 'Pattern' : 'Guide'}</span> {g.title}</Link></li>)}
    </ul></>}
    {related.length > 0 && <><h3>Related questions</h3><ul className="related-list">{related.map((q) => <li key={q.slug}><Link to={`/questions/${q.slug}`}><DifficultyChip value={q.difficulty} /> <span>{q.title}</span></Link><span className="related-why">{q.topic}</span></li>)}</ul></>}
  </Section>;
}
