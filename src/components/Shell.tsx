import { ChevronDown, Github, NotebookPen, SunMoon } from 'lucide-react';
import { setAppearance, useAppearance, type Appearance } from '../appearance';
import { Link } from '../router';
import { site } from '../site';

function AppearanceControl() {
  const appearance = useAppearance();
  return <label className="appearance-control" title="Site appearance">
    <SunMoon size={16} aria-hidden="true" />
    <select aria-label="Appearance" value={appearance} onChange={(event) => setAppearance(event.target.value as Appearance)}>
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
    <ChevronDown className="appearance-chevron" size={13} aria-hidden="true" />
  </label>;
}

export function Header({ path }: { path: string }) {
  const at = (prefix: string) => (path === prefix || path.startsWith(prefix + '/') ? 'page' : undefined);
  return <header className="site-header"><div className="wrap header-inner">
    <Link className="brand" to="/" aria-label="Sketchbook home"><span className="brand-mark"><NotebookPen size={19} /></span><span>sketchbook<span className="brand-dot">.</span></span></Link>
    <nav className="header-right" aria-label="Main">
      <Link to="/questions" aria-current={at('/questions')}>Questions</Link>
      <Link to="/learn" aria-current={at('/learn')}>Learn</Link>
      <Link to="/sketches" aria-current={at('/sketches')} className="nav-sketches">My sketches</Link>
      <a className="open-label" href={site.repo}><span /> Open source</a>
      <AppearanceControl />
    </nav>
  </div></header>;
}

export function Footer() {
  return <footer className="site-footer"><div className="wrap footer-grid">
    <div><p className="footer-brand"><NotebookPen size={16} /> System Design Sketchbook</p><p>Free, open source, and no account required. Drafts stay in your browser.</p></div>
    <nav aria-label="Footer">
      <Link to="/questions">Question bank</Link>
      <Link to="/learn">Learn</Link>
      <Link to="/coverage">Coverage ledger</Link>
      <Link to="/companies">Company evidence</Link>
      <Link to="/sketches">My sketches</Link>
      <a href={site.repo}><Github size={14} /> Source and issues</a>
    </nav>
  </div></footer>;
}

export function Blueprint() {
  return <div className="blueprint" aria-hidden="true">
    <div className="blueprint-label"><span>FIG. 01</span><span>THE FIRST DRAFT</span></div>
    <svg viewBox="0 0 500 240" fill="none">
      <defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M1 1L6 4 1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></marker></defs>
      <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d="M23 74Q64 71 131 75L135 132Q71 133 24 130Z" fill="var(--diagram-node)" />
        <path d="M185 68Q242 65 294 69L297 129Q239 133 187 128Z" fill="var(--diagram-focus)" />
        <path d="M354 82L354 135C354 158 465 155 465 134L465 80" fill="var(--diagram-node)" />
        <path d="M354 81C354 59 465 59 465 81C465 102 354 103 354 81Z" fill="var(--diagram-node)" />
        <path d="M137 101Q157 95 180 99" markerEnd="url(#arrowhead)" />
        <path d="M300 100Q326 97 350 103" markerEnd="url(#arrowhead)" />
        <path d="M239 136Q239 156 240 175" strokeDasharray="4 5" markerEnd="url(#arrowhead)" />
        <path d="M194 182L286 178 289 223 194 226Z" fill="var(--diagram-cache)" />
        <path d="M352 203Q373 193 395 162" stroke="var(--diagram-accent)" markerEnd="url(#arrowhead)" />
        <path d="M305 44l5-13m3 16 12-6m-14 14 14 2" stroke="var(--diagram-accent)" />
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

export function DifficultyChip({ value }: { value: string }) {
  return <span className={`chip ${value.toLowerCase().replace(/\s+/g, '-')}`}>{value}</span>;
}
