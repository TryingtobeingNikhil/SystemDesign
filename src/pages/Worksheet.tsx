import { ArrowLeft, Eye, Printer } from 'lucide-react';
import { PromptBody } from '../components/Prompt';
import { questionBySlug } from '../data/catalog';
import { useQuestion } from '../data/load';
import { Link } from '../router';

/** Two printed pages: prompt + drawing space first, follow-ups second. Never includes answers. */
export function Worksheet({ slug }: { slug: string }) {
  const question = useQuestion(slug);
  const meta = questionBySlug.get(slug)!;
  return <main className="worksheet" id="main-content" tabIndex={-1}>
    <div className="worksheet-toolbar"><Link className="back-link" to={`/questions/${slug}`}><ArrowLeft size={16} /> Back to sketch</Link><button className="button primary" onClick={() => window.print()}><Printer size={17} /> Print worksheet</button></div>
    <section className="worksheet-page"><p className="eyebrow">SYSTEM DESIGN SKETCHBOOK / PRACTICE SHEET / NO. {String(meta.n).padStart(2, '0')}</p><h1>{question.title}</h1><p className="worksheet-meta">{question.difficulty} · {question.minutes} min · {question.topic}</p>
      <div className="worksheet-prompt"><PromptBody question={question} /></div><h2>Draw your design</h2><div className="paper-grid" /><h2>Rough math and notes</h2><div className="paper-lines" /></section>
    <section className="worksheet-page follow-up-page"><p className="eyebrow">SYSTEM DESIGN SKETCHBOOK / FOLLOW-UPS</p><h2>{question.title}</h2><p>Finish your first sketch before answering these. Cross out freely.</p><ol>{question.followUps.map((item) => <li key={item.question}>{item.question}<div className="paper-lines" /></li>)}</ol>
      <p className="worksheet-foot">Compare afterwards: worked approaches and reading at sketchbook /questions/{slug}/review</p></section>
    <p className="worksheet-after"><Link className="text-link" to={`/questions/${slug}/review`}><Eye size={15} /> Done on paper? Compare with the worked approaches</Link></p>
  </main>;
}
