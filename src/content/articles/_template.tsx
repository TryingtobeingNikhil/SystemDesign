// Copy to <slug>.tsx. Files starting with "_" are ignored.
import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'example-slug',
  title: 'Example title',
  summary: 'One or two sentences for the index card.',
  kind: 'pattern',
  minutes: 8,
  published: '2026-12-06',
  skills: ['Caching'],
  practice: ['url-shortener'],
  furtherReading: [{ title: 'Title', publisher: 'Publisher', url: 'https://example.org', note: 'What you get from it.' }],
};

export default function Article() {
  return <>
    <p>Lead paragraph. Link practice like <Q slug="url-shortener">the URL shortener</Q>.</p>
    <h2>A section</h2>
    <Callout title="Try it on paper" tone="try"><p>Prompt the reader to sketch something.</p></Callout>
    <Diagram figure="FIG. 1" spec={{ caption: 'Caption.', nodes: [{ id: 'a', label: 'Client', kind: 'client', col: 0, row: 0 }, { id: 'b', label: 'API', kind: 'service', col: 1, row: 0 }, { id: 'c', label: 'DB', kind: 'store', col: 2, row: 0 }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] }} />
    <Compare rows={[['Option A', 'wins when', 'costs']]} />
    <p>See also <ArticleLink slug="other-slug">another article</ArticleLink>.</p>
    <Takeaways items={['One', 'Two']} />
  </>;
}
