# Content guide

How questions, worked approaches, reading lists, company evidence and Learn articles are written and checked. The types live in [`src/content/schema.ts`](../src/content/schema.ts); `npm run content:check` enforces the rules that can be automated.

## The learning loop comes first

Every piece of content serves one loop: **pick a problem, sketch on a blank board or paper, reveal follow-ups, compare worked approaches, explore reading.** So:

- The prompt never contains the answer. Follow-ups are questions, not hints.
- Worked approaches are only shown after an explicit reveal and never placed on the learner's board.
- Everything must work on paper: a printed sheet has the prompt and constraints on page one and follow-ups on page two.

## Voice

- Original writing only. Do not copy or closely paraphrase other people's articles, course text, diagrams or video transcripts. Link and credit instead.
- Plain, direct sentences. Second person is fine. No hype ("blazing fast", "battle-tested").
- No em dashes. Use a comma, colon, parentheses or a new sentence.
- Name trade-offs honestly. A recommended approach is "recommended under these assumptions", never "the best design".
- Use concrete numbers. If you state a number, make it drive a decision.
- Avoid company names in titles unless the product is the clearest shorthand ("Pastebin-style"). Never imply a company uses a design unless you cite a public source from that company.

## Questions (`src/content/questions/<slug>.ts`)

- `slug` is permanent: it is the URL and the local draft key. Never rename one.
- `summary`: one sentence, under 140 characters, for cards and search.
- `prompt.context`: 2-3 sentences that set the scene from a user's point of view.
- `prompt.requirements`: 2-5 testable functional requirements.
- `prompt.constraints`: 3-6 concrete numbers or assumptions (traffic, sizes, latency, consistency needs). Enough to sketch without asking what is meant.
- `prompt.outOfScope`: what to leave out of the first sketch. Follow-ups can bring some of it back.
- `followUps`: 3-5, simplest first. Each forces a design decision or exposes a failure. They should make sense after a first sketch and can each be answered in 3-5 minutes.
- `difficulty` is our own judgment, not the reference catalog's: Foundations (one service, one store, clear read/write paths), Intermediate (a real consistency or scaling decision), Advanced (several interacting trade-offs or failure modes), Expert (distributed coordination, correctness under failure, or an unusual domain).
- `minutes`: a time box for a first sketch (20-60).
- `related`: 1-4 hand-picked slugs that test a neighbouring skill. Prefer pairs that contrast (for example, like counts vs live like updates).

### Keep distinct topics distinct

Several ledger rows sound alike but test different skills. Keep each one about its own skill:

| Pair | What separates them |
| --- | --- |
| Photo sharing app (3) vs photo library (45) | Social feed, follows and upload fan-out vs a private library: storage efficiency, dedupe, organization, search, sync across devices. |
| Microblog timeline (6) vs news feed (15) | Timeline delivery for a follow graph with extreme fan-out skew vs ranked feed assembly: candidate generation, ranking, privacy and mixing content types. |
| Like counter (33) vs live like updates (50) vs page viewer count (49) | Durable, accurate-enough counting under hot keys vs pushing count changes to watching clients vs presence (how many people are here now), which decays. |
| Most-shared articles (13) vs top-K rankings (22) | Sliding windows over a stream at several horizons vs periodic rankings by category with anti-gaming and stable ordering. |
| Metrics aggregation (10) vs server metrics collection (17) vs cluster health (39) vs web analytics (20) | Rollups, retention and queries over time series vs the collection path from thousands of hosts (agents, push/pull, back-pressure) vs failure detection and alerting vs a product analytics pipeline for websites (events, sessions, dashboards). |
| Distributed log (11) vs message queue (19) | Partitioned, replayable log with ordering per partition and consumer offsets vs per-message acknowledgement, routing, redelivery and dead letters. |
| Card payments (32) vs wire transfer API (47) | Authorization/capture with card networks, tokenization and settlement vs an internal ledger API: idempotent transfers, double-entry balances, holds and reconciliation. |
| Hotel booking (28) vs limited giveaway (42) | Date-range inventory and holds vs a single-burst, high-contention counter with fairness and abuse. |
| Ride ETA (27) vs dispatch matching (40) vs surge pricing (25) vs nearby search (16) | Location streaming and ETA updates to a rider vs choosing which driver gets which request vs computing price multipliers from supply and demand per area vs read-heavy geospatial search over mostly static places or friends. |
| Distributed tracing (41) vs metrics (10) | Request-scoped causal data, sampling, context propagation vs aggregated numeric series. |

## Worked approaches (`src/content/approaches/<slug>.ts`)

Each file is loaded only after the learner reveals it. It is the main teaching asset, so it must stand on its own when no good external reading exists.

- `framing`: what the question is really testing, 2-4 sentences.
- `assumptions`: the specific assumptions the recommendation depends on. If an assumption changes, an alternative should win.
- `invariants`: properties that must always hold (for example "a room-night is never sold beyond its inventory").
- `estimates`: only numbers that drive a decision. Each entry says which decision. 2-4 entries.
- `approaches`: 1-3. Exactly one is `recommended`. Add alternatives when the trade-off is real and commonly discussed (fan-out on write vs read, database-enforced inventory vs holds, partition ordering vs global ordering, push vs pull, exact vs approximate counts). Each approach has a request/data `flow`, `components` with reasons, `failures` (bottlenecks and failure modes with the response), `winsWhen`, and `costs`.
- `sketch` (required for the recommended approach, optional for alternatives): an original diagram described as data. 4-10 nodes on a grid of columns 0-5 and rows 0-4, one node per cell. Number edges with `step` to match `flow` entries (1-based). Keep node labels to 1-3 words and edge labels under 18 characters. Node kinds: `client`, `edge` (load balancer, CDN, gateway), `service`, `worker`, `store`, `cache`, `queue`, `blob` (object storage), `external` (third party), `note` (a red handwritten annotation, no box). Use `accent` on the one or two components the design hinges on. Edge styles: `sync` (default), `async` (queued or background), `read` (read path). Preview with `npx tsx scripts/render-sketch.tsx <slug>` and look at the PNG.
- `followUpNotes`: one per follow-up, same order. What a strong answer covers, not a script.
- `pitfalls`: 2-4 common interview mistakes.
- `review.status`: `draft` when written. A different person (or pass) checks it against the checklist below and sets `checked`. `expert` needs a named reviewer.

### Review checklist (for `checked`)

1. Every invariant is actually enforced somewhere in the recommended flow. Name the component that enforces it.
2. Every follow-up is answerable from the approach or its notes.
3. Numbers are internally consistent (per second vs per day, bytes vs bits, replication factors).
4. Failure cases include at least one partial failure (a crash or timeout between two steps) and one overload case.
5. The alternative is described fairly; `winsWhen` names a realistic situation.
6. Nothing claims a specific company uses this design without a cited public source.
7. The sketch matches the flow: step numbers line up, no orphan nodes, labels readable in the preview.

## Curation (`src/content/curation/<batch>.ts`)

A curation file exports `{ resources, reading, audit, reports }`.

- **Resources** are reusable records: title, publisher, URL, `type`, `depth`, `access`, `review`, `checked`, `linkStatus`, `origin`.
  - `depth` is about this resource, honestly: a background read is `background`, not a walkthrough. Interview reports are `interview-report`: evidence, not a solution.
  - `review: 'vetted'` only if you opened and read or watched enough to judge it. Otherwise `unreviewed`, and the UI will say so.
  - `access`: `free`, `signup` (free account needed), `paid`, or `unknown`.
  - `linkStatus`: `ok`, `redirected` (to the same content), `blocked-to-checker` (bot protection blocked our checker but the page exists, for example confirmed via search or a reader), never `broken` (drop broken links instead).
- **Reading lists**: per question, ordered by usefulness. Each entry has an original note: what the learner gets for this question ("Good on hold expiry and retries; skims search"). Add `gapNote` when there is no complete public walkthrough, so the UI can say so while our worked approach carries the topic.
- **Audit**: one keep/drop decision for every link the reference catalog listed for the question, with a reason (broken, paywalled course chapter, AI-generated, off-topic, thin, duplicate, superseded by a primary source...).
- Prefer primary sources: system papers, official documentation, and engineering blogs from teams that built the thing. A strong article, video or mock interview is welcome too.
- Link and credit; never mirror text, diagrams or transcripts.

## Company evidence

Company tags shown in the app come from two places and are always labeled:

1. **Catalog tag** (from `docs/systemdesign-reference-inventory.json`): a label the reference catalog assigned. Source-reported, unverified. Shown as such.
2. **Candidate report** (`reports` in curation files): a public post where a candidate says they were asked this question at this company. Record the URL, the post date if visible, and a paraphrase of what it says. Two or more distinct reports for the same company and question show as "multiple reports".

Never infer an attribution from a product name ("Design YouTube" is not evidence that Google asks it), a video title, a mock interview by a former employee, a vague label ("Some FAANG"), or a guess. Unknown is a valid state. Do not claim or market how often a question is asked.

Report a bad link or attribution with the GitHub issue templates.

## Learn articles (`src/content/articles/<slug>.tsx`)

- Export `meta: ArticleMeta` and a default component. Use the blocks in [`src/components/prose.tsx`](../src/components/prose.tsx): `Q` (link to a question), `ArticleLink`, `Callout`, `Diagram`, `Compare`, `Takeaways`, plus ordinary `p`, `h2`, `h3`, `ul`, `ol`, `code`, `pre`, `blockquote`.
- `practice` lists the questions the article genuinely helps with. Question pages link back automatically.
- Off-site reading goes in `meta.furtherReading`, rendered in its own labeled section.
- Aim for 1,200-2,500 words, at least one original diagram, and a "try it on paper" prompt.
