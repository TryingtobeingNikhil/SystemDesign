import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'paper-first-interview',
  title: 'How to run a paper-first practice session',
  summary: 'A 45-minute structure for practising system design on a blank board or a printed sheet, alone or with a friend: scope, request path, follow-ups one at a time, then compare.',
  kind: 'guide',
  minutes: 10,
  published: '2026-12-06',
  skills: ['API design', 'Estimation', 'Data modeling'],
  practice: ['url-shortener', 'pastebin', 'rate-limiter', 'notification-service', 'hotel-booking'],
  furtherReading: [
    { title: 'Non-Abstract Large System Design', publisher: 'Google SRE Workbook', url: 'https://sre.google/workbook/non-abstract-design/', note: 'A chapter that walks one design from a single machine to a distributed one, re-checking the numbers at every step; a good model for iterating on paper.' },
    { title: 'System Design Delivery Framework', publisher: 'Hello Interview', url: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/delivery', note: 'An interview-oriented outline of the order to cover requirements, entities, API and high-level design, useful to compare against your own pacing.' },
  ],
};

export default function Article() {
  return <>
    <p>Most people practise system design by reading. They watch a walkthrough, nod along, and feel ready. Then in a real interview, with a blank whiteboard and someone waiting, the ideas that felt obvious refuse to come out in order. Reading builds recognition. Drawing builds recall, and recall is what you need when the pen is in your hand.</p>
    <p>This site is built around one loop: <strong>pick a problem, sketch on a blank board or a printed sheet, reveal follow-ups one at a time, compare with worked approaches, then go to the reading.</strong> This guide is about running that loop well, in 45 minutes, whether you are alone at a kitchen table or practising with a friend over a video call.</p>

    <h2>Why paper first</h2>
    <p>Paper is slow in a useful way. You cannot drag boxes around or paste in a diagram you half-remember, so every box you draw is a decision you made. It also matches the real setting: whiteboards and shared drawing tools in interviews reward the same skill, which is putting a rough, honest picture down quickly and then improving it while talking.</p>
    <p>Paper also leaves a trail. When you cross something out instead of erasing it, the page shows how your thinking changed. That trail is the most valuable thing you take away from a session, because it shows exactly where your first instinct was wrong.</p>

    <h2>Before you start</h2>
    <ul>
      <li><strong>Pick one question and one time box.</strong> Foundations questions like <Q slug="url-shortener">the URL shortener</Q> or <Q slug="pastebin">text sharing</Q> fit 25 minutes of sketching. Something with real contention, like <Q slug="hotel-booking">hotel booking</Q>, needs the full 45.</li>
      <li><strong>Print the sheet or open the blank board.</strong> Page one of a printed sheet has the prompt and constraints. Page two has the follow-ups. Fold page two under, or ask your friend to hold it.</li>
      <li><strong>Use one pen and one colour for the first pass.</strong> Keep a second colour for changes you make after a follow-up. Later you will see at a glance what you knew on your own and what you only thought of when prompted.</li>
      <li><strong>Do not open the worked approach.</strong> It stays hidden until you reveal it on purpose, and it never lands on your board. Keep it that way. Looking early turns a practice session into a reading session.</li>
    </ul>

    <h2>The 45-minute structure</h2>
    <Compare headers={['Minutes', 'What you do', 'What you should have on paper']} rows={[
      ['0-5', 'Read the prompt, restate it, clarify scope', 'Two or three requirements in your words, an out-of-scope list, the numbers you will use'],
      ['5-10', 'Sketch the request path for the main action', 'Client, entry point, one service, one store, arrows numbered in order'],
      ['10-20', 'Add the second path and label reads and writes', 'Write path and read path drawn differently, data model notes beside the store'],
      ['20-35', 'Reveal follow-ups one at a time', 'Changes in a second colour, crossed-out choices, a one-line reason next to each'],
      ['35-40', 'Explain one choice out loud', 'A circled decision with its trade-off written beside it'],
      ['40-45', 'Compare with a worked approach, then pick reading', 'Two or three notes: what you missed, what you did differently on purpose'],
    ]} />
    <p>The times are a guide. If you finish the first sketch in 7 minutes instead of 15, move on. If a follow-up opens a big hole, spend the time there and skip the last one. The structure exists so you never spend 30 minutes polishing a load balancer.</p>

    <h3>Minutes 0-5: clarify scope</h3>
    <p>Read the prompt once, then write a one-line restatement at the top of the page in your own words. If you cannot restate it, you do not understand it yet. Then write down:</p>
    <ul>
      <li><strong>The one or two actions that matter most.</strong> For text sharing, that is &ldquo;create a paste&rdquo; and &ldquo;read a paste&rdquo;. Everything else waits.</li>
      <li><strong>The numbers you will design to.</strong> Copy them from the constraints. Do not invent extra precision. You only need the ones that change a decision; <ArticleLink slug="estimates-that-drive-decisions">estimates that drive decisions</ArticleLink> covers how to tell which.</li>
      <li><strong>What is out of scope.</strong> Write it as a short list in the corner. It protects you from yourself when you feel the urge to add analytics or user accounts.</li>
    </ul>
    <p>If you are practising with a friend, this is where they play the interviewer. Ask them real questions (&ldquo;Do pastes expire?&rdquo;, &ldquo;Is reading anonymous?&rdquo;) and let them answer from the prompt. If the prompt does not say, pick an assumption, say it out loud, and write it down. A stated assumption beats a long silence every time.</p>

    <h3>Minutes 5-10: sketch the request path first</h3>
    <p>Draw the path of a single request for the most important action, left to right: who sends it, where it enters, what handles it, where the data lands. Number the arrows. Four or five boxes is plenty.</p>
    <p>Starting with the request path keeps you honest. It is very tempting to start by drawing a big box labelled &ldquo;microservices&rdquo; or a cluster of databases. A numbered path forces you to say what actually happens, in order, and that order is where most of the interesting problems hide.</p>

    <Diagram figure="FIG. 1" spec={{
      caption: 'A first sketch for text sharing: the write path is numbered 1 to 3, the read path 4 to 6 is drawn as a separate labelled route, and a crossed-out choice stays visible with its reason.',
      nodes: [
        { id: 'user', label: 'Browser', kind: 'client', col: 0, row: 1 },
        { id: 'lb', label: 'Load balancer', kind: 'edge', col: 1, row: 1 },
        { id: 'api', label: 'Paste API', kind: 'service', col: 2, row: 1, accent: true },
        { id: 'meta', label: 'Paste metadata', kind: 'store', col: 3, row: 0, note: 'key = paste id' },
        { id: 'blob', label: 'Paste bodies', kind: 'blob', col: 3, row: 2, note: 'up to 1 MB each' },
        { id: 'cache', label: 'Read cache', kind: 'cache', col: 2, row: 3 },
        { id: 'x', label: 'bodies in SQL? no: size', kind: 'note', col: 4, row: 1 },
      ],
      edges: [
        { from: 'user', to: 'lb', label: 'POST /pastes', step: 1 },
        { from: 'lb', to: 'api', label: 'create', step: 2 },
        { from: 'api', to: 'blob', label: 'write body', step: 3 },
        { from: 'api', to: 'meta', label: 'write row', bend: -0.2 },
        { from: 'user', to: 'cache', label: 'GET /p/abc', style: 'read', step: 4, bend: 0.3 },
        { from: 'cache', to: 'api', label: 'miss', style: 'read', step: 5 },
        { from: 'api', to: 'meta', label: 'lookup', style: 'read', step: 6, bend: 0.3 },
      ],
    }} />

    <h3>Minutes 10-20: label the read and write paths</h3>
    <p>Now draw the second path. Use a different line style for reads (dashed works well on paper) so anyone looking can tell the two apart. Next to each store, write a short data model note: the key, the main fields, and roughly how big a row is. &ldquo;key = paste id, ~300 bytes plus a 10 KB body&rdquo; is enough.</p>
    <p>Labelling the paths separately matters because they almost always have different needs. Reads are usually far more frequent and tolerate a little staleness; writes need durability and sometimes uniqueness. Once they are drawn apart, you will naturally ask which one needs a cache, which one needs a queue, and which one needs a conditional write. Those are exactly the questions follow-ups probe.</p>
    <p>Stop when every requirement has a path. You do not need replicas, regions or a monitoring stack yet. If your sketch has more than about eight boxes at this point, you have probably drawn things the prompt did not ask for.</p>

    <h3>Minutes 20-35: follow-ups, one at a time</h3>
    <p>Reveal only the first follow-up. Read it, then look at your drawing and answer one question before you touch the pen: <em>which part of my sketch does this hit?</em> Point at it. Then change the sketch in your second colour.</p>
    <p>Follow-ups on this site are ordered simplest first, and each one is meant to be answerable in 3 to 5 minutes. They are questions, not hints. &ldquo;One alias suddenly gets 100&times; more traffic. Which part of your drawing takes the load?&rdquo; does not tell you to add a cache; it asks you to find the weak spot. Sometimes the right answer is &ldquo;nothing changes, here is why&rdquo;, and saying that clearly is a strong answer.</p>
    <p>Do not read ahead. Seeing the third follow-up while answering the first leaks information and makes your first answer look smarter than it was. If you are with a friend, they reveal each one only after you have finished talking about the last.</p>

    <h3>Cross things out, never erase</h3>
    <p>When a follow-up shows a choice was wrong, draw a single line through it and write the reason next to it in a few words: &ldquo;bodies in SQL? no: 1 MB rows&rdquo;, or &ldquo;sync email send? no: provider timeouts&rdquo;. Erasing hides the most useful information on the page. A crossed-out box with a reason is evidence that you can recognise a problem and recover from it, which is exactly what interviewers look for. In your own review, those crossings are the list of things to study.</p>

    <Callout title="A mistake that costs whole sessions" tone="warning">
      <p>Starting over on a clean sheet after the first follow-up. It feels tidy, but you lose the record of what changed, and you spend 10 minutes redrawing boxes that were fine. Keep one sheet per session. Messy is the point.</p>
    </Callout>

    <h3>Minutes 35-40: explain one choice out loud</h3>
    <p>Pick the decision your design hinges on, circle it, and explain it out loud as if to an interviewer: what you chose, the alternative you rejected, and the condition under which the alternative would win. Use this shape:</p>
    <blockquote><p>I chose X because of Y. The cost is Z. If the numbers changed to W, I would switch to the alternative.</p></blockquote>
    <p>For example, on a <Q slug="rate-limiter">rate limiter</Q>: &ldquo;I chose a counter per user in a shared cache because the limit must hold across all API servers. The cost is a network hop on every request. If limits only needed to be roughly right, a local counter per server with a divided budget would avoid that hop.&rdquo; Saying this out loud is harder than it sounds. Alone, record yourself on your phone and listen back once. You will hear every &ldquo;um, so basically&rdquo; and every place you skipped the trade-off.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Take <Q slug="notification-service">the notification service</Q> and give yourself exactly 10 minutes. Draw only the path of one notification from the moment an event happens to the moment a phone buzzes, with numbered arrows. Then, in a second colour, mark every arrow where a failure could cause the user to get the notification twice or not at all. Count your marks before you open the follow-ups.</p>
    </Callout>

    <h3>Minutes 40-45: compare, then read</h3>
    <p>Only now reveal the worked approach. Read it with your sheet next to you, and make three short notes in the margin:</p>
    <ol>
      <li><strong>What did I miss entirely?</strong> A failure mode, a number, a component. These go on your study list.</li>
      <li><strong>What did I do differently on purpose?</strong> A worked approach is recommended under its stated assumptions, not the one true answer. If your design differs, check whether you assumed something different. If you can name the assumption, your design may be just as valid.</li>
      <li><strong>Which invariant did I not enforce?</strong> Worked approaches list properties that must always hold. For each one, find the box on your sketch that enforces it. If there is no box, that is the gap.</li>
    </ol>
    <p>Then pick one item from the reading list for the topic you missed. One, not five. A focused 20 minutes on <ArticleLink slug="caching-and-hot-keys">hot keys</ArticleLink> or <ArticleLink slug="consistency-and-idempotency">idempotency</ArticleLink> after a session where you missed it will stick far better than a long reading binge.</p>

    <h2>Practising alone vs with a friend</h2>
    <Compare rows={[
      ['Alone', 'You want volume, you are working on structure and pacing, or your schedule is unpredictable', 'Nobody pushes back on vague answers; you must be strict about not reading ahead and about talking out loud'],
      ['With a friend', 'You want practice explaining, handling interruptions, and answering questions you did not choose', 'Needs coordination; a friend who knows the answer may lead you, so give them the printed follow-ups and ask them to only read, not hint'],
    ]} />
    <p>With a friend, swap roles every session. Playing the interviewer teaches more than you would expect. You notice when an answer sounds confident but skips the hard part, and you will start catching it in yourself. A good interviewer friend does three things: reads the follow-ups word for word, asks &ldquo;why?&rdquo; at least twice, and stays quiet while you draw.</p>
    <p>Alone, use a timer you can see and set it per phase, not just for the whole session. The most common failure when practising solo is spending 25 minutes on the first sketch because nobody is waiting. The phase timer is your interviewer.</p>

    <h2>Building a habit</h2>
    <p>Three sessions a week beats one long weekend marathon. Keep your sheets in a folder or photograph them. After five or six sessions, flip through the crossed-out notes and look for repeats. If &ldquo;forgot retries&rdquo; or &ldquo;no idea how big a row is&rdquo; shows up three times, that is your next topic. Pattern articles like <ArticleLink slug="queues-retries-dead-letters">queues, retries and dead letters</ArticleLink> or <ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink> are written to be read right after a session that exposed the gap.</p>
    <p>Revisit a question after two or three weeks without looking at your old sheet. If your first sketch now includes what you previously learned from the follow-ups, it stuck. If not, that is useful to know too, and the second attempt will be faster.</p>
    <p>Finally, be kind to your first sketches. They are supposed to be incomplete. The interview, and the real job, are about what you do when someone points at a box and asks what happens when it fails. Paper practice is how you get comfortable with that moment.</p>

    <Takeaways items={[
      'Restate the prompt, write the numbers you will use, and list what is out of scope before drawing anything.',
      'Draw the request path for the main action first, with numbered arrows, in four or five boxes.',
      'Draw read and write paths differently and put a key and row size next to every store.',
      'Reveal follow-ups one at a time and point at the part of the sketch each one hits before changing anything.',
      'Cross out with a reason instead of erasing; those crossings are your study list.',
      'Explain one decision as choice, cost, and the condition where the alternative wins.',
      'Compare with the worked approach last, check every invariant against a box on your sheet, then read one focused source.',
    ]} />
  </>;
}
