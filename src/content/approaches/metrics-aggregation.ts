import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'metrics-aggregation',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed storage, head memory and query point counts. Added head and query-time dedupe by (series, timestamp), put the late-data rollup rebuild into the flow, defined the shared approximate series limit (and softened its invariant), showed the rollup storage math, and tied log retention to the 2-hour offset commit.' },
  framing: 'This question tests whether you treat time series as a special shape of data: append-mostly, keyed by series, read as ranges, and worth far less per point as it ages. A strong answer compresses per series, keeps a hot in-memory head and cold immutable blocks, picks resolution at query time, and treats series cardinality (not sample rate) as the resource that actually runs out.',
  assumptions: [
    'About 5 million samples per second on average, 10 million at peak, from 50 million active series.',
    'Most queries touch the last few hours; long-range queries are rarer and tolerate seconds of latency.',
    'Samples for a series arrive mostly in timestamp order; up to 10 minutes of lateness must be accepted.',
    'Losing a few seconds of samples in a rare double failure is acceptable; silently wrong rollups are not.',
    'A cheap, durable object store is available and is the right place for anything older than a couple of hours.',
  ],
  invariants: [
    'A sample acknowledged to the upstream pipeline is durable in the ingest log before the acknowledgement.',
    'A sample is identified by (series, timestamp), so replays and duplicate deliveries never double-count.',
    'A rollup for a window is derived only from the raw samples of that window, and is recomputed if late samples for it arrive.',
    'No tenant can grow its active series meaningfully past its limit (the shared count is approximate, so overshoot is bounded to a small margin); excess series are rejected at the gateway, not stored.',
  ],
  estimates: [
    { quantity: 'Raw storage at 10-second resolution', value: '5M samples/s x ~1.5 B compressed ≈ 650 GB/day, ≈ 10 TB for 15 days (16 B uncompressed would be ~7 TB/day)', decision: 'Per-series compression (delta-of-delta timestamps, XOR floats) is mandatory, and old blocks live in object storage rather than replicated SSD.' },
    { quantity: 'In-memory head for the last 2 hours', value: '50M series x ~3 KB (chunk, labels, index entry) ≈ 150 GB per replica', decision: 'Shard series across roughly 20-30 ingester nodes by series hash, with 2 replicas so a node loss does not blank recent dashboards.' },
    { quantity: 'Points read by a 30-day, 2,000-series query', value: '518M samples at 10 s vs 1.44M at 1-hour rollups', decision: 'The query planner must choose the coarsest resolution that still gives about one point per pixel; raw data is never scanned for long ranges.' },
    { quantity: 'Rollup storage', value: '50M series x 25,920 five-minute points ≈ 1.3 trillion points x ~8 B compressed ≈ 10 TB over 90 days; 50M x 17,520 hourly points x ~8 B ≈ 7 TB over 2 years', decision: 'Rollups store min, max, sum, count and histogram buckets, not averages, so they stay mergeable across series and windows.' },
  ],
  approaches: [
    {
      id: 'log-ingesters-blocks',
      name: 'Durable log, in-memory head, immutable blocks with rollups',
      stance: 'recommended',
      summary: 'A gateway enforces limits and appends samples to a partitioned log keyed by series hash. Ingesters build compressed in-memory chunks per series and cut immutable 2-hour blocks to object storage. A compactor merges blocks, builds 5-minute and 1-hour rollups and applies retention. A query frontend splits queries by time, picks resolution and reads recent data from ingesters and older data from blocks.',
      sketch: {
        caption: 'Samples flow through a gateway and a partitioned log into ingesters that cut blocks to object storage; a compactor builds rollups; queries read the head from ingesters and history from blocks.',
        nodes: [
          { id: 'pipe', label: 'Upstream\npipeline', kind: 'client', col: 0, row: 1 },
          { id: 'gw', label: 'Ingest gateway', kind: 'edge', col: 1, row: 1, note: 'series limits' },
          { id: 'log', label: 'Ingest log', kind: 'queue', col: 2, row: 1, note: 'by series hash' },
          { id: 'ing', label: 'Ingesters', kind: 'worker', col: 3, row: 1, accent: true, note: 'WAL + 2h head' },
          { id: 'blob', label: 'Block store', kind: 'blob', col: 4, row: 1, note: 'object storage' },
          { id: 'comp', label: 'Compactor', kind: 'worker', col: 4, row: 2, note: '5m / 1h rollups' },
          { id: 'qf', label: 'Query frontend', kind: 'service', col: 4, row: 0, accent: true, note: 'split + cache' },
          { id: 'dash', label: 'Dashboards', kind: 'client', col: 5, row: 0 },
        ],
        edges: [
          { from: 'pipe', to: 'gw', label: 'batches', step: 1 },
          { from: 'gw', to: 'log', label: 'append', step: 2 },
          { from: 'log', to: 'ing', label: 'consume', style: 'async', step: 3 },
          { from: 'ing', to: 'blob', label: 'cut block', style: 'async', step: 4 },
          { from: 'comp', to: 'blob', label: 'merge, roll up', style: 'async', step: 5 },
          { from: 'dash', to: 'qf', label: 'range query', step: 6 },
          { from: 'qf', to: 'ing', label: 'recent', style: 'read', step: 7 },
          { from: 'qf', to: 'blob', label: 'history', style: 'read', step: 7, bend: 0.3 },
        ],
      },
      flow: [
        { title: 'Upstream sends batches', detail: 'The collection pipeline posts batches of samples (thousands per request) with a tenant ID. Batching keeps the per-sample overhead to a few bytes.' },
        { title: 'Gateway checks limits and appends', detail: 'The gateway hashes metric name plus sorted tags to a series ID, checks the tenant\'s active-series limit against an approximate per-tenant count shared by all gateway instances (for example a HyperLogLog sketch merged every few seconds), rejects new series over the limit, and appends accepted samples to a log partition chosen by series hash. It acknowledges only after the log confirms the write on a quorum of replicas.' },
        { title: 'Ingesters build the head', detail: 'Each partition is consumed by two ingester replicas. An ingester appends to a local write-ahead log, then to a per-series in-memory chunk compressed with delta-of-delta timestamps and XOR-encoded floats, and updates an in-memory inverted index from tag pairs to series IDs. Out-of-order samples within a 1-hour window go to a separate out-of-order chunk. A sample whose (series, timestamp) the head already holds is dropped, so retries and replays do not add points.' },
        { title: 'Cut immutable blocks', detail: 'Every 2 hours an ingester writes a block (compressed chunks plus its own tag index) to object storage, then commits its log offset. Blocks are immutable and named by time range and ingester.' },
        { title: 'Compact, roll up, expire', detail: 'The compactor merges the replicas\' overlapping blocks for the same window (deduplicating identical (series, timestamp) samples), merges small blocks into day blocks, and writes 5-minute and 1-hour rollup blocks storing min, max, sum, count and histogram buckets. A window is rolled up only after its blocks are final (window end plus the out-of-order allowance); a late block that overlaps an already rolled-up window marks it dirty, and the compactor rebuilds that rollup from raw. It deletes blocks past each resolution\'s retention.' },
        { title: 'Dashboard sends a range query', detail: 'The query frontend parses the expression, rejects queries whose estimated series x points exceeds a limit, and checks a results cache keyed by query and aligned time step.' },
        { title: 'Plan and fan out', detail: 'The frontend splits the range by day, picks the coarsest resolution that keeps roughly one point per pixel, reads the last 2 hours from ingesters and older ranges from blocks (through a block index cache), deduplicates the two replicas\' samples by (series, timestamp), merges partial aggregates, and caches the finished, aligned day slices.' },
      ],
      components: [
        { name: 'Ingest log', choice: 'Partitioned, replicated log keyed by series hash', why: 'It decouples bursty writes from ingester speed, gives a replay source after a crash, and keeps all samples of a series in one partition so one ingester owns its chunk.' },
        { name: 'Chunk encoding', choice: 'Delta-of-delta timestamps and XOR floats per series', why: 'Regular 10-second intervals and slowly changing values compress to around 1-2 bytes per sample, a 10x saving that sets the storage bill.' },
        { name: 'Tag index', choice: 'Inverted index from tag pairs to sorted series IDs, one per block', why: 'Queries filter by tags first; intersecting sorted posting lists finds the matching series without scanning data.' },
        { name: 'Rollup format', choice: 'min, max, sum, count, plus histogram buckets', why: 'These merge correctly across time and across series. Averages and precomputed percentiles do not.' },
        { name: 'Cardinality limiter', choice: 'Per-tenant and per-metric active-series limits at the gateway', why: 'Memory, index size and query cost scale with series count. Rejecting at the front keeps one bad deploy from filling every ingester.' },
      ],
      failures: [
        { scenario: 'Ingester crashes after consuming samples but before its block is uploaded (partial failure)', response: 'Offsets are committed only after the block upload, so a restarted ingester replays its WAL and then the log from the last committed offset. The second replica keeps serving recent queries meanwhile. Replayed samples produce the same (series, timestamp) entries, which the compactor deduplicates.' },
        { scenario: 'Gateway crashes after the log append but before acknowledging', response: 'The upstream pipeline retries the batch. Duplicates have the same series and timestamps, so they are absorbed as identical samples instead of extra counts.' },
        { scenario: 'Cardinality explosion from one tenant (overload)', response: 'The gateway rejects new series over the tenant limit with a clear error and a metric naming the offending metric and tag. Existing series keep flowing. Without the limit, ingester memory and the index grow until nodes are killed and everyone loses recent data.' },
        { scenario: 'Ingesters fall behind during a spike', response: 'The log absorbs the backlog (its retention is several hours, comfortably longer than the 2-hour block period that offsets wait on). Dashboards show slightly stale recent data; nothing is dropped. Add ingesters and rebalance partitions if lag persists.' },
        { scenario: 'Heavy queries during an incident', response: 'Per-query limits on series and points, per-tenant query concurrency, and the results cache for aligned day slices. Query and ingest run on separate nodes, and ingesters cap concurrent head reads so queries cannot starve appends.' },
      ],
      winsWhen: 'You must keep raw samples for ad-hoc queries over recent data, series identity is stable, and long-range queries can use rollups.',
      costs: 'Several moving parts (log, ingesters, compactor, frontend). Recent data is replicated in memory, which is the largest hardware cost. Late data beyond the out-of-order window is rejected, and rollups for a window lag until its blocks are compacted.',
    },
    {
      id: 'aggregate-on-ingest',
      name: 'Streaming pre-aggregation on ingest',
      stance: 'alternative',
      summary: 'Declare in advance which aggregates matter (for example request rate by service and region) and have stream processors compute them in 10-second windows, dropping high-cardinality tags such as host before storage. Only the aggregates are stored.',
      flow: [
        { title: 'Register aggregation rules', detail: 'Teams declare rules such as "sum http_requests by service, region, status" and "merge latency histograms by service".' },
        { title: 'Aggregate per window', detail: 'Stream workers keyed by the output series sum counters and merge histograms in 10-second tumbling windows, waiting a short grace period for late samples.' },
        { title: 'Store only outputs', detail: 'Aggregated series go to the same block storage. Raw per-host series are dropped or kept only for a few hours.' },
      ],
      components: [
        { name: 'Aggregation workers', choice: 'Stateful stream processors keyed by output series', why: 'Turns millions of per-host series into thousands of per-service series before anything hits storage.' },
      ],
      failures: [
        { scenario: 'Someone needs a breakdown that was not declared', response: 'It cannot be answered for the past. Add the rule and wait for new data, or keep a short raw retention for debugging.' },
        { scenario: 'Worker crashes mid-window', response: 'Window state must be checkpointed together with input offsets, otherwise counts are lost or doubled on replay.' },
      ],
      winsWhen: 'Cardinality from hosts, pods or containers is the dominant cost and the set of useful aggregates is known and fairly stable.',
      costs: 'Loses the ability to drill into a single host after the fact, and pushes exactly-once window state into the streaming layer. Many real systems combine both: raw for days, pre-aggregated for the long tail.',
    },
  ],
  followUpNotes: [
    'At 30 days, read 1-hour rollups (720 points per series) instead of 518M raw samples. Percentiles cannot be averaged across hosts or rolled up from per-window p99s. Store histogram buckets (or a mergeable sketch) in every rollup, merge them across hosts and hours, then compute p99 once. Mention the accuracy limit set by bucket boundaries.',
    'Ingester memory and index size grow with series, so they fail first, followed by queries that suddenly match millions of series. A per-tenant active-series limit at the gateway rejects new series, an alert names the metric and tag that grew, and existing series continue. Strong answers also mention a per-metric limit and tag allow lists for known-dangerous keys.',
    'Nothing acknowledged is lost: the gateway acknowledged only after a quorum log write, and the ingester commits offsets only after uploading the block. Recovery is WAL replay plus log replay from the last committed offset. The second replica serves queries during replay. Duplicate samples are deduplicated by (series, timestamp).',
    'Ingesters accept out-of-order samples inside a bounded window into a separate chunk. Rollups are built by the compactor after blocks for a window are final, and any late block for an already-rolled-up window marks that window dirty so the rollup is rebuilt. Samples later than the window are rejected and counted, so the loss is visible.',
    'Separate query and ingest resources, cache aligned day slices of results (a panel refresh only recomputes the newest slice), deduplicate identical in-flight queries, cap series x points per query, and limit concurrency per tenant. Ingesters bound concurrent reads so appends always win.',
  ],
  pitfalls: [
    'Storing each sample as a row in a general-purpose database with an index on timestamp, then discovering the write rate and storage cost are 10x off.',
    'Storing averages or p99 values in rollups, which makes cross-host and cross-window aggregation mathematically wrong.',
    'Sizing the system by samples per second and ignoring series cardinality, which is what actually exhausts memory and the index.',
    'Designing the agent and collection protocol at length when the question is about storage, rollups and queries.',
  ],
};

export default approach;
