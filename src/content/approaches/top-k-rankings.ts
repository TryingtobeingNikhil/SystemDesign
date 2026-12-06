import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'top-k-rankings',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified chart count, decay factor, state and publish sizes, and versioned publish. Replaced the per-hour event-ID dedupe set (unsound across the hourly fold, sized for an average hour when a 20,000/s peak hour holds ~72M IDs, and not atomic with the count) with a library conditional insert for first acquisition plus a transactional count-and-offset commit; made verdict handling explicit (held table, idempotent adjustments table) and fixed the tie-break invariant to account for the stability margin.' },
  framing: 'Despite the name, the hard part is not finding the top K: the data is small enough to sort every hour. The question tests how you define a score that reflects demand, how you keep fraud (including late verdicts) out of it, how you make published rankings stable and consistent, and how you serve a very read-heavy, cacheable result.',
  assumptions: [
    'About 60 million (app, country) pairs have any activity in a week; the rest score zero and are never ranked.',
    'An hour of staleness is acceptable; developers care more about fairness and stability than minute-level freshness.',
    'A risk system scores installs and can issue a fraud verdict for an install up to 48 hours later.',
    'Refunds for paid apps arrive late too and are handled like fraud reversals for paid and grossing charts.',
  ],
  invariants: [
    'An install counts toward scores at most once per (account, app), and only if it passed validation. The library\'s conditional insert decides first acquisition; the validator\'s transactional commit stops replays from counting twice.',
    'An install later judged fraudulent has its exact contribution removed from the score.',
    'All 27,000 charts in a published version come from the same scoring run; readers never mix versions.',
    'Ordering is deterministic: given the same scores and the same previously published order, the ranker always produces the same chart (stability margin first, then score, then app ID).',
  ],
  estimates: [
    { quantity: 'Scoring state', value: '60M (app, country) pairs x up to 2 chart types x ~32 B ≈ 2-4 GB', decision: 'Small enough for one batch job per hour; no streaming top-K machinery is needed.' },
    { quantity: 'Hourly ranking work', value: 'Group 60M scored pairs by (chart, category, country) and keep the top 200 of each with a bounded heap', decision: 'Minutes on a modest batch cluster, well inside the hour; recompute everything rather than updating incrementally.' },
    { quantity: 'Published data per version', value: '27,000 charts x 200 entries x ~100 B ≈ 540 MB', decision: 'Write each version as immutable pages keyed by version, so CDNs cache them forever and 50,000 reads/s barely reach the origin.' },
    { quantity: 'Decay with a 48-hour half-life', value: 'Hourly factor 0.5^(1/48) ≈ 0.9857', decision: 'score = score x 0.9857 + new installs updates each pair in O(1) per hour, and a late fraud reversal subtracts its count x 0.9857^(age in hours).' },
  ],
  approaches: [
    {
      id: 'hourly-decayed-batch',
      name: 'Validated counts, decayed scores and an hourly versioned publish',
      stance: 'recommended',
      summary: 'Install and purchase events flow through a validator that deduplicates per account and drops or holds suspicious installs. It keeps an exponentially decayed score per (app, country). Late fraud verdicts and refunds subtract their decayed contribution. Every hour a batch ranker reads all scores, builds the top 200 for each chart with deterministic tie-breaks and a stability margin, writes them as a new immutable version and flips a pointer. Pages are served from a CDN keyed by version.',
      sketch: {
        caption: 'Events are validated and folded into decayed scores, late fraud verdicts reverse counts, an hourly ranker writes a new chart version and flips the pointer, and readers get charts through a CDN.',
        nodes: [
          { id: 'app', label: 'Store app', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Install API', kind: 'service', col: 1, row: 1 },
          { id: 'val', label: 'Validator', kind: 'worker', col: 2, row: 1, accent: true, note: 'dedupe, risk hold' },
          { id: 'risk', label: 'Risk system', kind: 'external', col: 2, row: 0, note: 'late verdicts' },
          { id: 'scores', label: 'Score table', kind: 'store', col: 3, row: 1, note: 'app x country' },
          { id: 'rank', label: 'Hourly ranker', kind: 'worker', col: 3, row: 2, accent: true },
          { id: 'charts', label: 'Chart versions', kind: 'store', col: 4, row: 2, note: 'pointer -> v' },
          { id: 'cdn', label: 'CDN', kind: 'edge', col: 5, row: 2 },
          { id: 'reader', label: 'Chart page', kind: 'client', col: 5, row: 1 },
        ],
        edges: [
          { from: 'app', to: 'api', label: 'install', step: 1 },
          { from: 'api', to: 'val', label: 'via log', style: 'async', step: 2 },
          { from: 'val', to: 'scores', label: 'add count', step: 3 },
          { from: 'risk', to: 'val', label: 'fraud / refund', style: 'async', step: 4 },
          { from: 'scores', to: 'rank', label: 'read all', style: 'read', step: 5 },
          { from: 'rank', to: 'charts', label: 'write v+1', step: 6 },
          { from: 'reader', to: 'cdn', label: 'GET chart', step: 7 },
          { from: 'cdn', to: 'charts', label: 'miss', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Install or purchase recorded', detail: 'The store records the install in the account\'s library (the source of truth) with a conditional insert on (account, app). Only the first acquisition is marked countable; reinstalls are recorded but flagged as repeats. The store emits an event with account, device, app, country, price, the countable flag and an event ID derived from (account, app).' },
        { title: 'Validator consumes from the log', detail: 'The validator drops events not flagged countable, checks per-device and per-account install rates, and attaches the risk system\'s score. High-risk installs go into a held table keyed by event ID (not counted) until a verdict; the rest count immediately.' },
        { title: 'Fold into decayed scores', detail: 'Counts for the current hour accumulate per (app, country, chart type). The validator commits each batch\'s count increments, held-table inserts and its log offsets in one transaction per partition, so a batch is applied exactly once. At the hour boundary each pair\'s score becomes score x 0.9857 + hour count. Grossing uses net revenue instead of installs.' },
        { title: 'Apply late verdicts and refunds', detail: 'Verdicts carry the event ID, app, country, install time and amount. A verdict for a held install deletes it from the held table (and, if cleared, adds 1 x 0.9857^h to the score). A fraud verdict or refund for a counted install made h hours ago subtracts 1 (or the amount) x 0.9857^h, or subtracts from the open hour count if the install is in the current hour. Each adjustment is a conditional insert into an adjustments table keyed by event ID in the same transaction as the score change, so applying it twice has no effect. Verdicts are a small fraction of installs, so this table stays small even with 72 hours of retention.' },
        { title: 'Hourly ranking run', detail: 'The ranker snapshots the score table, joins app metadata (category, paid or free, removed or not), groups by chart, keeps a top-200 heap per group with ties broken by app ID, and applies a stability rule: two adjacent apps swap only if the new leader\'s score is ahead by more than a small margin (for example 1%) or has been ahead for two runs.' },
        { title: 'Publish a new version', detail: 'The ranker writes every chart as immutable pages under version v+1, verifies counts, then atomically updates the "current version" pointer. Rank history appends one row per (app, chart, day) from the last run of the day.' },
        { title: 'Readers fetch charts', detail: 'Chart pages first read the small current-version pointer (cached for a minute), then fetch /charts/v/... from the CDN. Versioned URLs never change, so they are cached indefinitely.' },
      ],
      components: [
        { name: 'Score', choice: 'Exponentially decayed count with a 48-hour half-life, per (app, country, chart type)', why: 'Reflects recent demand without a cliff when yesterday\'s spike falls out of a 24-hour window, and needs only one number per pair.' },
        { name: 'Fraud handling', choice: 'Per-account dedupe, rate checks, holds for risky installs, and exact reversals by event ID', why: 'Bought installs are either never counted or removed with their exact decayed weight, so cheaters do not keep residual rank.' },
        { name: 'Stability rule', choice: 'Deterministic tie-break plus a swap margin or two-run persistence', why: 'Removes noise-driven flapping between neighbours while letting real movement through within an hour or two.' },
        { name: 'Publication', choice: 'Immutable versions with an atomic pointer flip', why: 'All charts change together, pagination can pin a version, and caches never serve a half-updated chart.' },
      ],
      failures: [
        { scenario: 'Ranker crashes after writing half of version v+1 but before flipping the pointer (partial failure)', response: 'Readers still see version v. The next run rewrites v+1 from scratch or a new run produces v+2; incomplete versions are garbage-collected. The pointer is only flipped after every chart is written and counted.' },
        { scenario: 'Validator crashes after updating scores but before committing its log offset (partial failure)', response: 'Because count increments and the log offset commit in one transaction, a crash before the commit applies nothing and the batch is replayed once; a crash after it leaves the offset advanced. No per-event ID set is needed. (A per-hour set of applied event IDs would be the wrong tool: at the 20,000/s peak an hour holds up to 72M IDs, not the 21M an average hour has, which is gigabytes in a hash set; it must outlive the hour boundary to catch replays across the fold; and its insert must be atomic with the count anyway.)' },
        { scenario: 'Launch-day burst for a popular app (overload)', response: 'Events are buffered in the log; validation and counting are cheap per event and scale by partitioning on app ID. Scores lag for minutes, which is invisible because charts are hourly.' },
        { scenario: 'Large fraud campaign detected a day late', response: 'Reversals subtract the exact decayed contributions, so the app falls back at the next hourly run. Repeat offenders can be excluded from charts entirely by policy.' },
      ],
      winsWhen: 'Charts are published on a schedule, fairness and stability matter more than freshness, and the scored set fits comfortably in one batch run.',
      costs: 'Up to an hour of staleness, a deliberately slow reaction to small changes because of the stability margin, and a held-install queue that delays counting for risky traffic.',
    },
    {
      id: 'streaming-live-ranks',
      name: 'Continuously updated live ranks',
      stance: 'alternative',
      summary: 'Keep per-chart ranked structures (sorted sets) updated on every validated install, so ranks move within seconds.',
      flow: [
        { title: 'Update on every event', detail: 'Each validated install increments the app\'s score in each chart it belongs to, in a sorted structure per chart.' },
        { title: 'Read live', detail: 'Chart pages read the top 200 directly from the sorted structures.' },
      ],
      components: [
        { name: 'Sorted sets per chart', choice: 'In-memory ranked structures sharded by chart', why: 'Instant rank updates and simple reads.' },
      ],
      failures: [
        { scenario: 'Popular charts become hot keys', response: 'Every install in a big country hits the same chart structure; it needs batching or sharding by sub-chart.' },
        { scenario: 'Fraud verdicts arrive late', response: 'Bought installs move ranks immediately, so the fraudster gets visibility before reversal.' },
      ],
      winsWhen: 'The product is a "trending now" view where freshness is the point and a short-lived spike is the signal.',
      costs: 'Ranks flap, fraud has an immediate payoff, decay must be applied continuously, and CDN caching is less effective because charts change constantly.',
    },
  ],
  followUpNotes: [
    'A 24-hour window has a cliff: a launch spike drops out all at once and ranks jump, and it ignores momentum. An exponentially decayed count (half-life around two days) weighs recent installs more, decays smoothly and needs one number per pair. Mention that grossing uses net revenue and that per-account dedupe comes before any score.',
    'Dedupe per account at the library (first acquisition only), cap per-device and per-account install rates, and hold high-risk installs until the risk system decides. A late verdict subtracts the exact decayed contribution by event ID, so the app drops at the next run. Strong answers also mention not counting installs from accounts or devices with no other activity.',
    'Deterministic tie-breaks plus hysteresis: swap neighbours only when the gap exceeds a margin or persists for two runs. The decayed score already smooths noise. State the cost: real movement can lag by up to an hour.',
    'Snapshot about 60 million scored pairs, join metadata, group by chart, keep a top-200 heap per group, and write 27,000 small sorted lists. This is minutes of batch work. Explain why a full recompute is simpler and safer than incremental updates.',
    'Pin pagination to a chart version: the first page response includes the version, and later pages request /charts/v/... for the same version. Old versions stay readable for a day, so a reader finishes a consistent list even after a new publish.',
  ],
  pitfalls: [
    'Building a streaming top-K system for data that fits in memory and changes on an hourly schedule.',
    'Ranking by lifetime downloads, which freezes the chart in favour of old apps.',
    'Removing fraudulent installs from counts without accounting for the decay applied since, leaving residual score.',
    'Publishing charts one at a time, so different categories reflect different runs and pagination shows duplicates.',
  ],
};

export default approach;
