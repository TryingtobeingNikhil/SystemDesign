import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'counting-at-scale',
  title: 'Counting at scale: exact when it matters, approximate when it does not',
  summary: 'Sharded counters, write batching, tumbling and sliding windows, HyperLogLog for distinct counts, count-min sketch for heavy hitters, and presence counts that decay on their own.',
  kind: 'pattern',
  minutes: 12,
  published: '2026-12-06',
  skills: ['Counting & aggregation', 'Time windows', 'Hot keys', 'Stream processing', 'Estimation'],
  practice: ['like-counter', 'page-viewer-count', 'most-shared-articles', 'top-k-rankings', 'web-analytics', 'metrics-aggregation', 'live-like-updates'],
  furtherReading: [
    { title: 'HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm', publisher: 'Flajolet, Fusy, Gandouet, Meunier (AofA 2007)', url: 'https://algo.inria.fr/flajolet/Publications/FlFuGaMe07.pdf', note: 'The original algorithm; the first two pages give the intuition and the error formula you need for a design discussion.' },
    { title: 'HyperLogLog in Practice: Algorithmic Engineering of a State of The Art Cardinality Estimation Algorithm', publisher: 'Google Research', url: 'https://research.google/pubs/hyperloglog-in-practice-algorithmic-engineering-of-a-state-of-the-art-cardinality-estimation-algorithm/', note: 'How a team that runs it at scale fixed small-range bias and memory use, a good reminder that the textbook version needs tuning.' },
    { title: 'Efficient Computation of Frequent and Top-k Elements in Data Streams', publisher: 'Metwally, Agrawal, El Abbadi (UCSB tech report)', url: 'https://www.cs.ucsb.edu/sites/default/files/documents/2005-23.pdf', note: 'Introduces the Space-Saving algorithm, a simple fixed-memory way to track heavy hitters that pairs well with the windowing ideas here.' },
    { title: 'Count-min sketch', publisher: 'Redis documentation', url: 'https://redis.io/docs/latest/develop/data-types/probabilistic/count-min-sketch/', note: 'A practical look at sizing a count-min sketch by error and probability, and at its overestimate-only behavior.' },
  ],
};

export default function Article() {
  return <>
    <p>Counting looks like the easiest thing in system design: add one. It gets interesting when millions of people add one to the same thing, when you need &quot;how many in the last hour&quot; rather than &quot;how many ever&quot;, or when the question is &quot;how many <em>different</em> people&quot;. Each of those has a standard tool, and each tool is a trade between accuracy, freshness and cost.</p>

    <h2>Start with who reads the number</h2>
    <p>Before choosing a structure, decide three things about the count:</p>
    <ul>
      <li><strong>How exact?</strong> An account balance or remaining inventory must be exact. A like count shown as &quot;1.2M&quot; can be off by thousands and nobody can tell. An analytics dashboard can be off by 1% if it says so.</li>
      <li><strong>How fresh?</strong> A viewer count that is 5 seconds old is fine. A rate limiter that is 5 seconds old lets an attacker through.</li>
      <li><strong>Can it go down?</strong> Unlikes, refunds and departures mean decrements, which some approximate structures cannot do.</li>
    </ul>
    <p>Writing these down usually rules out half the options. The <Q slug="like-counter">like counter</Q> needs durable, accurate-enough totals under hot keys. The <Q slug="page-viewer-count">page viewer count</Q> is presence, which decays. <Q slug="live-like-updates">Live like updates</Q> is about pushing changes to watchers. They sound alike and need different tools.</p>

    <h2>Exact counts: sharded counters</h2>
    <p>A single counter row is serialized by its lock. Assume one row sustains about 1,000 increments per second. A post going viral at 50,000 likes per second needs at least 50 rows working in parallel.</p>
    <p>A sharded counter keeps N rows per key, <code>(post_id, shard)</code> for shard 0 to N-1. Each increment picks a random shard. A read sums all N. Writes now scale with N; reads cost N lookups, so cache the sum for a second or two. You can start every key at 1 shard and grow N only for keys that run hot, which keeps reads cheap for the long tail.</p>
    <p>For likes specifically, the count is not the source of truth. The truth is the set of <code>(user_id, post_id)</code> pairs, protected by a unique constraint so a double tap cannot like twice. The counter is a derived, rebuildable view of that set. That framing makes retries safe and gives you a way to repair drift.</p>

    <h2>Batching and aggregation</h2>
    <p>The bigger win is not to send one write per event at all.</p>
    <ul>
      <li><strong>In-process batching:</strong> each API server accumulates deltas per key in memory and flushes every second. A post with 50,000 likes per second across 100 servers becomes 100 writes per second. If a server crashes, you lose up to a second of increments, which is acceptable for display counts only if you can rebuild from the source of truth.</li>
      <li><strong>Log then aggregate:</strong> write each event to a durable log first, then have aggregators consume it and apply summed deltas per key per window. The log is the record, so a crashed aggregator replays from its last committed offset.</li>
    </ul>
    <Diagram figure="FIG. 1" spec={{
      caption: 'Events are appended to a partitioned log; aggregators sum them per key per window and write one delta per window, while readers get cached totals.',
      nodes: [
        { id: 'clients', label: 'Clients', kind: 'client', col: 0, row: 1 },
        { id: 'ingest', label: 'Ingest API', kind: 'service', col: 1, row: 1 },
        { id: 'log', label: 'Event log', kind: 'queue', col: 2, row: 1, accent: true, note: 'keyed by post' },
        { id: 'agg', label: 'Aggregator', kind: 'worker', col: 3, row: 1, accent: true, note: '1 s windows' },
        { id: 'store', label: 'Count store', kind: 'store', col: 4, row: 1 },
        { id: 'cache', label: 'Count cache', kind: 'cache', col: 4, row: 3 },
        { id: 'reader', label: 'Viewers', kind: 'client', col: 2, row: 3 },
      ],
      edges: [
        { from: 'clients', to: 'ingest', label: 'like event', step: 1 },
        { from: 'ingest', to: 'log', label: 'append', step: 2 },
        { from: 'log', to: 'agg', label: 'consume', style: 'async', step: 3 },
        { from: 'agg', to: 'store', label: 'delta + offset', step: 4 },
        { from: 'cache', to: 'store', label: 'refresh 2 s', style: 'read', step: 5 },
        { from: 'reader', to: 'cache', label: 'read total', style: 'read', step: 6 },
      ],
    }} />
    <p>The subtle part is exactly-once application. If an aggregator writes a delta and crashes before committing its log offset, it will replay and apply the delta twice. Store the last applied offset in the same transaction as the delta, and skip anything at or below it. <ArticleLink slug="consistency-and-idempotency">Consistency and idempotency</ArticleLink> covers this pattern in general. Keying the log by post ID also keeps one post&apos;s events in one partition, which is the trick from <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>.</p>

    <h2>Time windows</h2>
    <p>&quot;Shares in the last hour&quot; is a different question from &quot;shares ever&quot;. Two window shapes cover most needs:</p>
    <ul>
      <li><strong>Tumbling windows</strong> are fixed and non-overlapping: 10:00 to 10:01, 10:01 to 10:02. Each event belongs to exactly one. They are cheap and good for rollups and charts.</li>
      <li><strong>Sliding windows</strong> answer &quot;the last 60 minutes as of now&quot;. Computing them event by event is expensive, so approximate: keep 60 one-minute tumbling buckets in a ring and sum them. The answer is accurate to within one bucket at the edge, and the work per query is 60 additions.</li>
    </ul>
    <p>For several horizons, roll up: one-minute buckets for the last hour, hourly buckets for the last week, daily buckets for the last year. A 30-day count then reads 30 values, not 43,200. This is the backbone of <Q slug="most-shared-articles">most-shared articles</Q> and <Q slug="metrics-aggregation">metrics aggregation</Q>.</p>
    <p>Late events are the catch. A phone that was offline sends a share stamped 10:00:58 at 10:03. Decide on a lateness allowance (say 2 minutes) after which a bucket is final, and either drop or separately count anything later. Stream processors call the moving cutoff a watermark; on paper it is enough to say &quot;buckets close 2 minutes after their end&quot;.</p>

    <h2>Distinct counts: HyperLogLog</h2>
    <p>&quot;How many unique visitors this week&quot; cannot be done by adding numbers: a person who visits on Monday and Tuesday must count once. Exact answers need a set of every visitor ID per page, which for a site with 10,000 popular pages and 5 million visitors each is far too much memory.</p>
    <p>HyperLogLog trades a small error for tiny, fixed memory. The intuition: hash each ID, and track the longest run of leading zeros you have seen. Seeing a hash that starts with 20 zeros suggests roughly a million distinct inputs. Doing this across many registers and averaging tames the luck. The standard error is about 1.04 divided by the square root of the register count. With 16,384 registers (around 12 KB), that is under 1%.</p>
    <p>Three properties make it a design tool, not just a trick:</p>
    <ul>
      <li><strong>Fixed size.</strong> 12 KB whether you saw ten visitors or ten billion.</li>
      <li><strong>Mergeable.</strong> The union of daily sketches gives a weekly sketch. Build one per page per day, and any range of days is a merge.</li>
      <li><strong>No removal.</strong> You cannot subtract a visitor. For presence that decays, use buckets (below).</li>
    </ul>
    <p>Use it in <Q slug="web-analytics">web analytics</Q> for unique visitors, and anywhere a dashboard says &quot;unique&quot; and can tolerate 1%.</p>

    <h2>Frequencies and heavy hitters: count-min sketch</h2>
    <p>Sometimes you need a count per item for millions of items, but only care about the big ones: the most-shared URLs, the IPs sending the most requests. A <strong>count-min sketch</strong> is a small grid of counters, d rows by w columns, with one hash function per row. To add an item, increment one counter in each row. To estimate, take the minimum across rows.</p>
    <p>Collisions only ever add, so estimates are never low, only sometimes high. Size it from the error you can accept: width w = e / ε and depth d = ln(1/δ). For estimates within 0.1% of the total stream with 99% confidence, that is about 2,720 by 5, roughly 13,600 counters or 54 KB. On a stream of 100 million shares, 0.1% is 100,000, which is useless for small items and fine for spotting anything with over a million.</p>
    <p>For top K, keep a count-min sketch alongside a min-heap of the K largest estimates seen so far, or use the Space-Saving algorithm, which tracks exactly K candidates with fixed memory. Pair either with tumbling buckets for windowed rankings. <Q slug="top-k-rankings">Top-K rankings</Q> adds anti-gaming and stable ordering on top; this gives you the raw candidates.</p>

    <h2>Presence: counts that decay</h2>
    <p>&quot;3,412 people are viewing this page&quot; is not a running total. It is how many sessions are alive right now, and the count must fall when people close the tab without saying goodbye. Heartbeats with expiry handle this:</p>
    <ul>
      <li>Each open page sends a heartbeat every 30 seconds with a session ID.</li>
      <li>The server records the session in the current 30-second bucket for that page.</li>
      <li>The viewer count is the number of distinct sessions in the current and previous bucket. Anyone who stopped heartbeating disappears within 60 seconds.</li>
    </ul>
    <p>Do the arithmetic. 10 million concurrent viewers with 30-second heartbeats is about 333,000 writes per second. That is manageable in a partitioned in-memory store, keyed by page. A single page with 2 million viewers is a hot key; switch its buckets to HyperLogLog sketches, which merge across shards and keep memory flat, and display a rounded number. Rounding to &quot;about 2.1M watching&quot; also hides the 1% noise.</p>
    <p>The same lease idea appears in <ArticleLink slug="reservations-and-contention">reservations and contention</ArticleLink> for concurrent stream limits, where the count is enforced, not just shown. Pushing the changing number to watchers is a delivery problem, covered in <ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink>.</p>

    <Compare rows={[
      ['Single counter row', 'Per-key write rate stays under about a thousand per second and the count must be exact.', 'One hot key serializes all writers.'],
      ['Sharded counter', 'Exact totals with a few very hot keys.', 'Reads sum N shards; you need logic to grow N for hot keys.'],
      ['Log plus windowed aggregation', 'High event volume, many keys, and seconds of staleness is fine.', 'Seconds of lag, an aggregation tier, and offset bookkeeping for exactly-once.'],
      ['HyperLogLog', 'Distinct counts where about 1% error is acceptable and windows must merge.', 'Approximate; no deletes; no per-item answers.'],
      ['Count-min sketch plus heap', 'Finding heavy hitters among millions of items in fixed memory.', 'Overestimates small items; needs a separate structure for the actual ranking.'],
      ['Heartbeat buckets', 'Live presence that must decay without explicit leave events.', 'Constant heartbeat traffic; count lags reality by up to two buckets.'],
    ]} />

    <Callout title="Try it on paper" tone="try">
      <p>A video platform records 2 billion likes per day, with one post peaking at 120,000 likes per second. Sketch the write path, decide where batching happens, and estimate how many writes per second reach the database. Then mark exactly what happens if an aggregator crashes between writing its delta and committing its offset.</p>
      <p>Second round: the product wants &quot;unique viewers this week&quot; on every video, for 50 million videos. Estimate memory with exact sets versus one 12 KB sketch per video per day, and decide what you would build.</p>
    </Callout>

    <Takeaways items={[
      'Decide how exact, how fresh and whether the count can decrease before you choose a structure.',
      'Keep the source of truth (who liked what) separate from the derived count, so counts can be rebuilt and retries are safe.',
      'Batch before the database: in-process deltas or a log plus aggregators turn per-event writes into per-window writes.',
      'Build sliding windows from tumbling buckets and roll up to coarser buckets for long horizons; set a lateness cutoff.',
      'Reach for HyperLogLog for distinct counts, count-min or Space-Saving for heavy hitters, and heartbeat buckets for presence.',
    ]} />
  </>;
}
