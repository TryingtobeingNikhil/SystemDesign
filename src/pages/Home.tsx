import { ArrowDown, ArrowRight, BookOpen, Eye, PencilLine, Printer } from 'lucide-react';
import { Blueprint } from '../components/Shell';
import { articles, questions, summary } from '../data/catalog';
import { paths } from '../content/paths';
import { Link } from '../router';
import { Catalog } from './Catalog';

const featured = questions[0];

export function Home({ search, setSearch, showHero }: { search: string; setSearch: (s: string) => void; showHero: boolean }) {
  return <>
    {showHero && <section className="hero"><div className="wrap hero-grid"><div>
      <p className="eyebrow"><span /> SYSTEM DESIGN PRACTICE</p>
      <h1>Good design starts<br />with a <em>sketch.</em></h1>
      <p className="lede">Pick a system design question, sketch your approach on a blank board or a printed sheet, and explain your choices. Then compare with worked approaches. Free, open source, no account.</p>
      <div className="hero-actions"><Link className="button primary" to={`/questions/${featured.slug}`}><PencilLine size={17} /> Start sketching <ArrowRight size={16} /></Link><Link className="text-link" to="/questions">Browse questions <ArrowDown size={15} /></Link></div>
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
