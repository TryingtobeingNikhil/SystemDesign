import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'web-analytics',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed storage, scan size and HLL error. Made the replay story cover raw tables as well as rollups (transactional output or keyed overwrites) and corrected sketch sizing to note sparse encoding for small cells.' },
  framing: 'This is a product analytics pipeline: messy client events in, a handful of trusted numbers out. The question tests the collection edge (cheap, lossy-tolerant beacons), sessionization as stateful stream work, the fact that unique counts do not add up (so you store mergeable sketches), and the split between fast pre-aggregated reports and flexible raw queries. Freshness and correctness are separated: streaming for the realtime view, a daily batch pass for the final numbers.',
  assumptions: [
    'About 4.3 billion events per day (50,000/s average); an enriched event is ~500 B as JSON and ~50 B in a compressed columnar store.',
    'Almost every dashboard view uses a standard report (totals, time series, top-N breakdowns); arbitrary multi-filter queries are a minority.',
    'Losing a small fraction of events (ad blockers, network drops) is acceptable; double-counting a retried batch is not.',
    'Reports for yesterday can be corrected within 24 hours as late and bot-filtered events are reconciled.',
  ],
  invariants: [
    'Each event is counted at most once: events carry a client-generated event ID, and the stream and batch layers deduplicate on (site, event ID).',
    'Every event belongs to exactly one session, defined by (site, visitor) and a 30-minute inactivity gap.',
    'Unique visitor counts for any range come from merging per-period sketches, never from summing per-period counts.',
    'A site owner can only query their own site\'s data; site ID is part of every partition key and every query.',
  ],
  estimates: [
    { quantity: 'Raw event storage', value: '4.3B events/day x ~50 B compressed ≈ 215 GB/day, ≈ 85 TB for 13 months', decision: 'A columnar store partitioned by site and day and sorted by (site, time) so a site\'s range query reads only its own slices.' },
    { quantity: 'Raw rows behind a 30-day report for the largest site', value: '30% x 4.3B x 30 days ≈ 39 billion events', decision: 'Standard reports must come from hourly rollups (thousands of rows), not raw scans; raw is reserved for ad-hoc filters, ideally on a sample.' },
    { quantity: 'Unique visitor sketch', value: 'HyperLogLog with 2^14 registers ≈ 12-16 KB dense, about 0.8% standard error. Most (site, hour, value) cells see only a handful of visitors, so sparse encoding keeps them to tens of bytes; only busy cells pay the dense size', decision: 'Store a sketch per (site, hour) and per (site, hour, top dimension value); any range merges sketches and stays inside the 2% target.' },
    { quantity: 'Largest site at peak', value: '90,000 events/s', decision: 'Partition the log by hash of (site, visitor), not site alone, so one site spreads across many partitions while each visitor\'s events stay together for sessionization.' },
  ],
  approaches: [
    {
      id: 'stream-plus-batch',
      name: 'Streaming sessions and rollups, corrected by a daily batch pass',
      stance: 'recommended',
      summary: 'The snippet batches events and sends them with a beacon to a stateless collection edge that enriches them and appends to a log keyed by (site, visitor). A stream processor deduplicates, builds sessions with a 30-minute gap, updates realtime counters and writes events, sessions and hourly rollups (counts plus unique-visitor sketches) to a columnar store. A nightly batch job recomputes yesterday from raw events. The dashboard reads rollups for standard reports and raw tables for ad-hoc filters.',
      sketch: {
        caption: 'Beacons reach a collection edge and a log keyed by site and visitor; a stream processor sessionizes, writes raw events and hourly rollups to a columnar store and updates realtime counters; a nightly job recomputes each day; the dashboard API reads rollups, raw tables and the realtime cache.',
        nodes: [
          { id: 'js', label: 'JS snippet', kind: 'client', col: 0, row: 1, note: 'batched beacon' },
          { id: 'edge', label: 'Collection edge', kind: 'edge', col: 1, row: 1, note: 'enrich, 204' },
          { id: 'log', label: 'Event log', kind: 'queue', col: 2, row: 1, note: 'site + visitor' },
          { id: 'stream', label: 'Stream job', kind: 'worker', col: 3, row: 1, accent: true, note: 'dedupe, sessions' },
          { id: 'rt', label: 'Realtime cache', kind: 'cache', col: 3, row: 0, note: 'active visitors' },
          { id: 'store', label: 'Columnar store', kind: 'store', col: 4, row: 1, accent: true, note: 'raw + hourly rollups' },
          { id: 'batch', label: 'Nightly batch', kind: 'worker', col: 4, row: 2, note: 'recompute day' },
          { id: 'api', label: 'Dashboard API', kind: 'service', col: 5, row: 1, note: 'query cache' },
          { id: 'owner', label: 'Site owner', kind: 'client', col: 5, row: 0 },
        ],
        edges: [
          { from: 'js', to: 'edge', label: 'POST batch', step: 1 },
          { from: 'edge', to: 'log', label: 'append', step: 2 },
          { from: 'log', to: 'stream', label: 'consume', style: 'async', step: 3 },
          { from: 'stream', to: 'store', label: 'write', style: 'async', step: 4 },
          { from: 'stream', to: 'rt', label: 'active', style: 'async', step: 4 },
          { from: 'batch', to: 'store', label: 'rebuild day', style: 'async', step: 5 },
          { from: 'owner', to: 'api', label: 'report', step: 6 },
          { from: 'api', to: 'store', label: 'query', style: 'read', step: 7, bend: -0.7 },
          { from: 'api', to: 'rt', label: 'active now', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Snippet batches and sends', detail: 'The script loads asynchronously, queues events in memory with a client event ID, the visitor ID and a timestamp, and flushes every few seconds or on page hide using a beacon request (or a keepalive fetch), which the browser completes even as the tab closes. It retries a failed batch once with the same event IDs.' },
        { title: 'Edge enriches and appends', detail: 'Stateless collection servers near users validate the site key, drop obvious bots by user agent, derive country from IP (then discard the IP), parse device from user agent, append to a log partitioned by hash of (site, visitor), and return 204 immediately.' },
        { title: 'Stream processor dedupes and sessionizes', detail: 'Keyed by (site, visitor), it drops event IDs seen recently, assigns each event to an open session or starts one, and closes a session after 30 minutes without events (an event-time timer with a few minutes of allowed lateness), emitting a session record with duration, page count and bounce flag.' },
        { title: 'Write raw data, rollups and realtime counts', detail: 'It writes enriched events and session records to the columnar store, updates hourly rollups per (site, hour, dimension, value) with counts and a unique-visitor sketch, and adds each visitor to a per-site, per-minute sketch in the realtime cache.' },
        { title: 'Nightly batch correction', detail: 'After the day closes plus a grace period, a batch job re-reads that day\'s raw events, deduplicates, applies the latest bot rules, rebuilds sessions across midnight properly, and atomically replaces that day\'s rollup partition.' },
        { title: 'Owner opens a report', detail: 'The dashboard API authorizes the owner for the site and checks a query cache keyed by site, report, range and filters.' },
        { title: 'Plan the query', detail: 'Standard reports read daily and hourly rollups and merge sketches for unique visitors. Filter combinations that rollups cannot answer go to the raw tables, scanning only that site\'s partitions, using a sample for the largest sites. The realtime panel merges the last five per-minute sketches.' },
      ],
      components: [
        { name: 'Beacon transport', choice: 'Batched beacon or keepalive fetch, flushed on page hide', why: 'Does not block rendering, survives tab close, and turns many events into one request.' },
        { name: 'Log partition key', choice: 'Hash of (site, visitor)', why: 'Spreads the largest site over many partitions while keeping each visitor\'s events in order for sessionization.' },
        { name: 'Sessionization', choice: 'Session windows with a 30-minute gap in a stateful stream processor, state checkpointed with offsets', why: 'Sessions depend on gaps between events, which only a keyed, stateful operator can see as events arrive.' },
        { name: 'Unique counts', choice: 'HyperLogLog sketches per hour and dimension value', why: 'Mergeable across any range and filter on the rollup, with small fixed size and about 1% error.' },
        { name: 'Storage', choice: 'Columnar store with raw tables and rollup tables, partitioned by site and day', why: 'Compression and column pruning make raw scans affordable for ad-hoc queries, while rollups make standard reports cheap.' },
      ],
      failures: [
        { scenario: 'Stream processor crashes after writing rollups but before checkpointing its offsets (partial failure)', response: 'On restart it replays from the last checkpoint and would re-add those events. Raw events, session records and rollup deltas are written as transactional output committed with the checkpoint, or as rows keyed by (site, event ID) and by (rollup key, checkpoint epoch) that a replay overwrites instead of adding to, so replay does not double-count in either raw tables or rollups. Sketch inserts are idempotent anyway. The nightly batch rebuild corrects anything that slipped through.' },
        { scenario: 'Traffic spike from a viral page on the largest site (overload)', response: 'The edge scales horizontally and the log absorbs bursts. Because partitions are keyed by visitor, the load spreads across all stream workers. If the stream falls behind, the realtime panel lags and is labeled as delayed; no events are lost.' },
        { scenario: 'Client retries a batch after a timeout', response: 'The repeated batch carries the same event IDs and is dropped by the stream deduplication window and again by the batch job.' },
        { scenario: 'Heavy ad-hoc query from a big site', response: 'Per-site query limits, sampling for large raw scans, and result caching. Standard report queries run on a separate pool from ad-hoc scans.' },
      ],
      winsWhen: 'Most dashboard traffic is standard reports, freshness matters for a realtime view, and final numbers can be corrected within a day.',
      costs: 'Two code paths (streaming and batch) that must agree on definitions such as session and bounce. Rollups fix the set of fast dimensions. Numbers for today can shift slightly after the nightly correction.',
    },
    {
      id: 'raw-columnar-only',
      name: 'Query-time aggregation over raw events',
      stance: 'alternative',
      summary: 'Skip rollups: store enriched events and sessions in a columnar store and compute every report at query time with aggregate functions, including approximate distinct counts.',
      flow: [
        { title: 'Ingest raw', detail: 'Collection edge and a light stream job (dedupe, sessionize) write events and sessions only.' },
        { title: 'Aggregate per query', detail: 'Each dashboard request runs a grouped query over the site\'s partitions for the date range.' },
      ],
      components: [
        { name: 'Columnar engine', choice: 'Partitioned by site and day, sorted by time', why: 'One storage model; any filter combination works the same way.' },
      ],
      failures: [
        { scenario: 'Largest site asks for 30 days', response: 'Tens of billions of rows to scan; even at high scan rates this misses a 2-second target without sampling.' },
      ],
      winsWhen: 'Sites are small or traffic is moderate, flexible filtering is the main feature, and you want one pipeline to reason about.',
      costs: 'Query cost grows with traffic, so the largest customers get the slowest dashboards and the highest compute bill.',
    },
    {
      id: 'batch-only',
      name: 'Hourly batch pipeline only',
      stance: 'alternative',
      summary: 'Land events in object storage and run hourly batch jobs that sessionize and aggregate, with no streaming layer.',
      flow: [
        { title: 'Land files', detail: 'The edge writes compressed event files per partition every minute to object storage.' },
        { title: 'Aggregate hourly', detail: 'A batch job processes each closed hour, building sessions and rollups.' },
      ],
      components: [
        { name: 'Batch engine', choice: 'Hourly jobs over immutable files', why: 'Simple, easy to re-run, and one definition of every metric.' },
      ],
      failures: [
        { scenario: 'Realtime panel requirement', response: 'Cannot be met; data is at least an hour old.' },
      ],
      winsWhen: 'Nobody needs data fresher than an hour and the team wants the fewest moving parts.',
      costs: 'No realtime view, and sessions that cross hour boundaries need extra handling.',
    },
  ],
  followUpNotes: [
    'Load the script asynchronously, queue events in memory, and flush batches every few seconds and on page hide using a beacon or keepalive request, which the browser finishes after the page unloads. Respond 204 with no body. Each event has a client ID so a retry does not double-count. Accept that some loss is inevitable (blockers, offline).',
    'The same visitor appears on many days, so summing daily uniques overcounts. Exact distinct counts would need raw scans. Store a HyperLogLog sketch per (site, hour) and per dimension value, merge sketches for the range, and quote the error (about 1% with 16 KB).',
    'In the stream processor keyed by (site, visitor), with event-time session windows and a gap of 30 minutes. A session that crosses midnight is attributed by its start time, and the nightly batch job rebuilds sessions across the day boundary with all late events. Out-of-order events within the allowed lateness merge into the right session; later ones are fixed by the batch pass.',
    'Ingestion: partitioning by site alone would make one hot partition, so key by (site, visitor). Queries: its raw tables are huge, so standard reports must come from rollups, ad-hoc queries use sampling, and its rollup cardinality (many distinct pages) is capped to top values plus "other" per hour.',
    'Rollups per single dimension cannot answer an arbitrary combination (counts by country and by device do not give counts by both). Either pre-build a few popular combinations or send the query to raw tables restricted to the site and range, with sampling for big sites. Say which you would choose and why.',
  ],
  pitfalls: [
    'Summing daily unique visitors to get a monthly figure.',
    'Partitioning ingestion by site ID only and letting the largest customer overload one partition.',
    'Sending one synchronous request per event from the page, which slows pages and drops events on tab close.',
    'Designing realtime and batch paths with different definitions of a session, so numbers jump after the nightly run with no explanation.',
  ],
};

export default approach;
