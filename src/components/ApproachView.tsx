import { useState } from 'react';
import type { QuestionRecord, WorkedApproach } from '../content/schema';
import { Sketch } from './Sketch';
import { issueUrl } from '../site';

const reviewText = (a: WorkedApproach) => a.review.status === 'expert'
  ? `Reviewed by ${a.review.reviewer} on ${a.review.date}.`
  : a.review.status === 'checked'
    ? `Checked against our review checklist on ${a.review.date}. Not an expert sign-off.`
    : `Draft written ${a.review.date}. Not yet checked by a second reviewer.`;

/** The worked approaches for one question. Only rendered after the learner explicitly reveals it. */
export function ApproachView({ question, approach, wide = false }: { question: QuestionRecord; approach: WorkedApproach; wide?: boolean }) {
  const [tab, setTab] = useState(0);
  const current = approach.approaches[tab];
  const tabId = (i: number) => `approach-tab-${approach.slug}-${i}`;
  return <div className={`approach${wide ? ' wide' : ''}`}>
    <p className="eyebrow">WORKED APPROACHES · RECOMMENDED UNDER THESE ASSUMPTIONS</p>
    <h2>How we would sketch it</h2>
    <p className="approach-review">{reviewText(approach)} <a href={issueUrl('content-correction', `Worked approach: ${question.title}`)}>Spotted a mistake?</a></p>
    <p className="approach-framing">{approach.framing}</p>
    <div className="approach-cols">
      <section><h3>Assumptions</h3><ul>{approach.assumptions.map((x) => <li key={x}>{x}</li>)}</ul></section>
      <section><h3>Must always hold</h3><ul className="invariants">{approach.invariants.map((x) => <li key={x}>{x}</li>)}</ul></section>
    </div>
    {approach.approaches.length > 1 && <div className="approach-tabs" role="tablist" aria-label="Approaches">
      {approach.approaches.map((ap, i) => <button key={ap.id} id={tabId(i)} role="tab" type="button" aria-selected={tab === i} aria-controls={`${tabId(i)}-panel`} tabIndex={tab === i ? 0 : -1} className={tab === i ? 'selected' : ''}
        onClick={() => setTab(i)}
        onKeyDown={(e) => {
          const n = approach.approaches.length;
          const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : -1;
          if (next >= 0) { e.preventDefault(); setTab(next); document.getElementById(tabId(next))?.focus(); }
        }}>
        <span className="tab-kind">{ap.stance === 'recommended' ? 'Recommended' : 'Alternative'}</span>{ap.name}
      </button>)}
    </div>}
    <section className="approach-body" role={approach.approaches.length > 1 ? 'tabpanel' : undefined} id={`${tabId(tab)}-panel`} aria-labelledby={approach.approaches.length > 1 ? tabId(tab) : undefined}>
      {approach.approaches.length === 1 && <p className="tab-kind">{current.stance === 'recommended' ? 'Recommended under these assumptions' : 'Alternative'}</p>}
      <h3 className="approach-name">{current.name}</h3>
      <p>{current.summary}</p>
      {current.sketch && <Sketch spec={current.sketch} figure={`FIG. ${question.slug.toUpperCase().replace(/-/g, ' ')}`} />}
      <h4>Request and data flow</h4>
      <ol className="flow-steps">{current.flow.map((s) => <li key={s.title}><strong>{s.title}.</strong> {s.detail}</li>)}</ol>
      <h4>Component choices</h4>
      <dl className="components">{current.components.map((c) => <div key={c.name}><dt>{c.name}</dt><dd><strong>{c.choice}.</strong> {c.why}</dd></div>)}</dl>
      <h4>Bottlenecks and failures</h4>
      <ul className="failures">{current.failures.map((f) => <li key={f.scenario}><strong>{f.scenario}.</strong> {f.response}</li>)}</ul>
      <div className="tradeoff-grid">
        <div><h4>Wins when</h4><p>{current.winsWhen}</p></div>
        <div><h4>What it costs</h4><p>{current.costs}</p></div>
      </div>
    </section>
    {approach.estimates.length > 0 && <section><h3>Estimates that change a decision</h3>
      <div className="table-wrap"><table className="estimates"><thead><tr><th scope="col">Quantity</th><th scope="col">Rough value</th><th scope="col">Decision it drives</th></tr></thead>
        <tbody>{approach.estimates.map((e) => <tr key={e.quantity}><th scope="row">{e.quantity}</th><td>{e.value}</td><td>{e.decision}</td></tr>)}</tbody></table></div></section>}
    <section><h3>What strong follow-up answers cover</h3>
      <ol className="followup-notes">{question.followUps.map((f, i) => <li key={f.question}><p className="fu-q">{f.question}</p><p>{approach.followUpNotes[i]}</p></li>)}</ol></section>
    <section><h3>Common pitfalls</h3><ul>{approach.pitfalls.map((p) => <li key={p}>{p}</li>)}</ul></section>
  </div>;
}
