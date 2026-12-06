import { ArrowDown, ArrowRight, BookOpen, Eye, PencilLine, PlayCircle, Printer, Search } from 'lucide-react';
import { ContinueStrip } from '../components/Continue';
import { openSearch } from '../components/Search';
import { publishedGuides } from '../data/guides';
import { Blueprint } from '../components/Shell';
import { articles, questions, summary } from '../data/catalog';
import { paths } from '../content/paths';
import { Link } from '../router';
import { Catalog } from './Catalog';

const featured = questions[0];
const firstGuide = publishedGuides[0];

export function Home({ search, setSearch, showHero }: { search: string; setSearch: (s: string) => void; showHero: boolean }) {
  return <>
    {showHero && <ContinueStrip />}
    {showHero && <section className="hero"><div className="wrap hero-grid"><div>
      <p className="eyebrow"><span /> SYSTEM DESIGN PRACTICE</p>
      <h1>Good design starts<br />with a <em>sketch.</em></h1>
      <p className="lede">Pick a system design question, sketch your approach on a blank board or a printed sheet, and explain your choices. Then compare with worked approaches. Free and open source.</p>
      <div className="start-options" role="list" aria-label="Ways to start">
        <Link role="listitem" className="start-option primary" to={`/questions/${featured.slug}`}><PencilLine size={18} aria-hidden="true" /><span><strong>Sketch on screen</strong><span>Blank board, {featured.title.replace(/^Design an? /, '')}, {featured.minutes} min</span></span><ArrowRight size={16} aria-hidden="true" /></Link>
        <Link role="listitem" className="start-option" to={`/questions/${featured.slug}/print`}><Printer size={18} aria-hidden="true" /><span><strong>Print a sheet</strong><span>Two pages, pen and paper</span></span><ArrowRight size={16} aria-hidden="true" /></Link>
        {firstGuide && <Link role="listitem" className="start-option" to={`/learn/visual/${firstGuide.slug}`}><PlayCircle size={18} aria-hidden="true" /><span><strong>Follow a short guide</strong><span>{firstGuide.title}, step by step</span></span><ArrowRight size={16} aria-hidden="true" /></Link>}
      </div>
      <p className="promise">No account, no sign-up. Sketches save in this browser. <Link to="/your-data">How that works</Link></p>
      <p className="hero-more"><Link className="text-link" to="/questions">Browse questions <ArrowDown size={15} /></Link><button type="button" className="text-link" onClick={openSearch}><Search size={15} /> Search everything</button></p>
    </div><Blueprint /></div></section>}
    {showHero && <section className="loop wrap" aria-label="How practice works">
      <ol>
        <li><span className="loop-n">1</span><h2>Pick a problem</h2><p>{summary.questionsPublished} original prompts with real numbers, from URL shorteners to payment ledgers.</p></li>
        <li><span className="loop-n">2</span><h2><PencilLine size={16} aria-hidden="true" /> Sketch it</h2><p>Open a blank board, or <Printer size={14} aria-label="print" /> print a two-page sheet and use a pencil.</p></li>
        <li><span className="loop-n">3</span><h2>Take the follow-ups</h2><p>Reveal interviewer questions one at a time. Cross things out. Explain why.</p></li>
        <li><span className="loop-n">4</span><h2><Eye size={16} aria-hidden="true" /> Compare</h2><p>Reveal worked approaches and alternatives, then go deeper with reviewed reading.</p></li>
      </ol>
    </section>}
    <section className="catalog wrap" aria-labelledby="catalog-title" id="question-bank" tabIndex={-1}>
      <div className="catalog-heading"><div><p className="eyebrow">THE QUESTION BANK</p><h2 id="catalog-title">Pick your next sketch.</h2></div><p>Every question starts with a blank board.<br className="wide-only" /> Prefer paper? Print the prompt.</p></div>
      <Catalog search={search} setSearch={setSearch} />
    </section>
    {showHero && articles.length > 0 && <section className="learn-teaser wrap" aria-labelledby="learn-teaser-title">
      <div className="catalog-heading"><div><p className="eyebrow">LEARN</p><h2 id="learn-teaser-title">Read a little, then sketch again.</h2></div><p><Link className="text-link" to="/learn"><BookOpen size={15} /> All guides and study paths</Link></p></div>
      <div className="path-strip">{paths.slice(0, 3).map((p) => <Link key={p.slug} className="path-card" to={`/learn#${p.slug}`}><p className="card-category">STUDY PATH · {p.steps.length} STEPS</p><h3>{p.title}</h3><p>{p.summary}</p></Link>)}</div>
    </section>}
  </>;
}
