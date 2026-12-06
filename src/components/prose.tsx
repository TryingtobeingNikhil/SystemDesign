import type { ReactNode } from 'react';
import { Link } from '../router';
import { Sketch } from './Sketch';
import type { SketchSpec } from '../content/schema';

/** Building blocks for Learn articles. Keep articles to these plus ordinary HTML elements. */

/** Link to a practice question: <Q slug="hotel-booking">hotel booking</Q> */
export function Q({ slug, children }: { slug: string; children: ReactNode }) {
  return <Link className="q-link" to={`/questions/${slug}`}>{children}</Link>;
}

/** Link to another Learn article. */
export function ArticleLink({ slug, children }: { slug: string; children: ReactNode }) {
  return <Link to={`/learn/${slug}`}>{children}</Link>;
}

/** A margin note. tone="warning" for a common mistake. */
export function Callout({ title, tone = 'note', children }: { title: string; tone?: 'note' | 'warning' | 'try'; children: ReactNode }) {
  return <aside className={`callout ${tone}`}><p className="callout-title">{title}</p>{children}</aside>;
}

/** An original hand-drawn style diagram, same format as worked-approach sketches. */
export function Diagram({ spec, figure }: { spec: SketchSpec; figure?: string }) {
  return <div className="article-figure"><Sketch spec={spec} figure={figure} /></div>;
}

/** A compact comparison table: rows of [option, wins when, costs]. */
export function Compare({ rows, headers = ['Option', 'Wins when', 'Costs'] }: { rows: [string, string, string][]; headers?: [string, string, string] }) {
  return <div className="table-wrap"><table className="compare">
    <thead><tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row[0]}><th scope="row">{row[0]}</th><td>{row[1]}</td><td>{row[2]}</td></tr>)}</tbody>
  </table></div>;
}

/** End-of-article checklist. */
export function Takeaways({ items }: { items: string[] }) {
  return <section className="takeaways" aria-label="Takeaways"><p className="eyebrow">TAKE THIS TO YOUR NEXT SKETCH</p><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></section>;
}
