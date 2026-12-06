import { Component, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { Footer, Header } from './components/Shell';
import { questionBySlug } from './data/catalog';
import { headFor } from './head';
import { navigate, useLocation } from './router';
import { Home } from './pages/Home';
import { Review, Workspace } from './pages/Workspace';
import { Worksheet } from './pages/Worksheet';
import { ArticlePage, LearnIndex, Shelf } from './pages/Learn';
import { GuideAll, GuidePlayer, GuidePrint, GuideRedraw } from './pages/Guide';
import { CompaniesPage, Coverage, NotFound, Sketches } from './pages/Info';
import { YourData } from './pages/YourData';
import { SearchPalette } from './components/Search';
import { hasArticle } from './data/load';
import { publishedGuides } from './data/guides';

class ContentBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean; key: string }> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() { return { failed: true }; }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { key: string }) { return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null; }
  render() {
    return this.state.failed ? <main className="wrap empty" id="main-content"><h1>This page didn’t load.</h1><p>Check your connection and reload. Drafts you already saved are safe in this browser.</p></main> : this.props.children;
  }
}

function route(path: string, search: string, setSearch: (s: string) => void): ReactNode {
  if (path === '/' || path === '/questions') return <main id="main-content" tabIndex={-1}><Home search={search} setSearch={setSearch} showHero={path === '/'} /></main>;
  let m = /^\/questions\/([a-z0-9-]+)(?:\/(print|review))?$/.exec(path);
  if (m && questionBySlug.has(m[1])) return m[2] === 'print' ? <Worksheet key={m[1]} slug={m[1]} /> : m[2] === 'review' ? <Review key={m[1]} slug={m[1]} /> : <Workspace key={m[1]} slug={m[1]} />;
  if (path === '/learn') return <LearnIndex />;
  if (path === '/learn/shelf') return <Shelf />;
  m = /^\/learn\/visual\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(path);
  if (m && publishedGuides.some((g) => g.slug === m![1])) {
    const [, slug, sub] = m;
    if (sub === 'all') return <GuideAll key={slug} slug={slug} />;
    if (sub === 'print') return <GuidePrint key={slug} slug={slug} />;
    if (sub === 'redraw') return <GuideRedraw key={slug} slug={slug} />;
    return <GuidePlayer key={slug} slug={slug} stepId={sub ?? null} />;
  }
  m = /^\/learn\/([a-z0-9-]+)$/.exec(path);
  if (m && hasArticle(m[1])) return <ArticlePage key={m[1]} slug={m[1]} />;
  if (path === '/coverage') return <Coverage />;
  if (path === '/companies') return <CompaniesPage />;
  if (path === '/sketches') return <Sketches />;
  if (path === '/your-data' || path === '/privacy') return <YourData />;
  return <NotFound />;
}

export function App({ initial }: { initial?: { path: string; search: string } }) {
  const { path, search } = useLocation(initial);
  const shell = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const lastPath = useRef(path);
  const setSearch = (next: string) => {
    const pageChanged = new URLSearchParams(next).get('page') !== new URLSearchParams(search).get('page');
    navigate(`${path}${next}`, { replace: true });
    if (pageChanged) document.getElementById('question-bank')?.scrollIntoView({ block: 'start' });
  };
  useEffect(() => {
    const head = headFor(path);
    document.title = head.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', head.description);
    const guideStep = /^\/learn\/visual\/[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(path) && /^\/learn\/visual\//.test(lastPath.current) && path.split('/')[3] === lastPath.current.split('/')[3];
    if (path === '/questions' && !first.current) document.getElementById('question-bank')?.focus();
    else if (!first.current && !guideStep) { window.scrollTo(0, 0); shell.current?.focus(); }
    first.current = false;
    lastPath.current = path;
  }, [path]);
  const fullBleed = /^\/questions\/[^/]+$/.test(path) || /\/redraw$/.test(path);
  return <>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    <Header path={path} />
    <div ref={shell} tabIndex={-1} className="route-shell">
      <ContentBoundary resetKey={path}>
        <Suspense fallback={<main className="wrap loading-page" id="main-content"><p>Loading…</p></main>}>{route(path, search, setSearch)}</Suspense>
      </ContentBoundary>
    </div>
    {!fullBleed && !/\/print$/.test(path) && <Footer />}
    <SearchPalette />
  </>;
}
