import type { QuestionRecord } from '../content/schema';

export function PromptBody({ question, headingLevel = 2 }: { question: QuestionRecord; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as 'h2';
  const p = question.prompt;
  return <>
    <p className="prompt-context">{p.context}</p>
    <H>Requirements</H><ul>{p.requirements.map((item) => <li key={item}>{item}</li>)}</ul>
    <H>Constraints and assumptions</H><ul>{p.constraints.map((item) => <li key={item}>{item}</li>)}</ul>
    <H>Out of scope for the first sketch</H><p>{p.outOfScope.join(' · ')}</p>
  </>;
}
