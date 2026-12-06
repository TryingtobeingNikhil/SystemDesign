import { articleBySlug, questionBySlug } from './data/catalog';
import { guideIndex } from './data/guides';
import { site } from './site';

/** Title and description per route. Used by the client and by the pre-renderer. */
export function headFor(path: string): { title: string; description: string } {
  const t = (title: string) => `${title} · ${site.name}`;
  let m = /^\/questions\/([a-z0-9-]+)(?:\/(print|review))?$/.exec(path);
  if (m) {
    const q = questionBySlug.get(m[1]);
    if (q) {
      if (m[2] === 'print') return { title: t(`${q.title} (printable worksheet)`), description: `Two-page paper worksheet: ${q.summary}` };
      if (m[2] === 'review') return { title: t(`${q.title}: worked approaches`), description: `Compare your sketch with worked approaches and trade-offs for: ${q.title}.` };
      return { title: t(q.title), description: `${q.summary} Sketch it on a blank board or print a sheet, then reveal follow-ups and worked approaches.` };
    }
  }
  m = /^\/learn\/visual\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(path);
  if (m) {
    const g = guideIndex.find((x) => x.slug === m![1]);
    if (g) return { title: t(`${g.title} (visual guide)`), description: g.summary };
  }
  m = /^\/learn\/([a-z0-9-]+)$/.exec(path);
  if (m) {
    if (m[1] === 'shelf') return { title: t('Reading shelf'), description: 'Free primary sources paired with our guides and practice questions, plus clearly marked optional books.' };
    const a = articleBySlug.get(m[1]);
    if (a) return { title: t(a.title), description: a.summary };
  }
  const fixed: Record<string, [string, string]> = {
    '/': [site.name, site.description],
    '/questions': ['Question bank', '55 original system design practice questions with blank boards, printable sheets, follow-ups and worked approaches.'],
    '/learn': ['Learn', 'Visual guides, written patterns and case studies for system design. Follow it, redraw it, apply it.'],
    '/coverage': ['Coverage ledger', 'How all 55 topics map to published questions, worked approaches, reading and company evidence.'],
    '/companies': ['Company evidence', 'Which companies have public candidate reports for each question, and how we label evidence.'],
    '/your-data': ['Your data and privacy', 'What Sketchbook stores in your browser, whether it syncs, and how to back up, restore or erase it. No account, nothing uploaded.'],
    '/sketches': ['My sketches', 'Your local practice attempts. Stored in this browser only.'],
  };
  const f = fixed[path === '/privacy' ? '/your-data' : path];
  return f ? { title: path === '/' ? f[0] : t(f[0]), description: f[1] } : { title: t('Not found'), description: site.description };
}
