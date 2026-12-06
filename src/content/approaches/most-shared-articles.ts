import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'most-shared-articles',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed window state, bucket error and read load; confirmed the partition-by-article merge is exact. Fixed the Bloom filter math (24 filters checked per lookup need ~0.04% each, ~1.7 GB), cut compute interval and CDN TTL to 5 s to meet the 10-second staleness limit, and noted the dedupe-then-append crash undercount.' },
  framing: 'This is a sliding-window counting problem at three horizons at once. The question tests whether you can make shares both enter and leave a window cheaply (bucketed counts with subtraction), whether you partition so that merging partial top lists stays correct, and whether you do the memory math before reaching for approximate sketches.',
  assumptions: [
    'Peak 50,000 shares per second; at the 10,000 per second average that is about 864 million per day; each event is about 100 bytes.',
    'Each article\'s shares can be routed to one owner, so per-article counts are never split across workers (except a hot-key combiner, covered below).',
    'Bucketing by event time with a few seconds of allowed lateness is acceptable precision at the window edges.',
    'Readers accept a list up to 10 seconds old, so the list is precomputed rather than computed per request.',
  ],
  invariants: [
    'A (user, article) pair contributes at most one share per 24 hours.',
    'Every counted share is in a window\'s total exactly while its bucket is inside that window, and is subtracted exactly once when the bucket expires.',
    'All of an article\'s counts for a window live in one aggregator, so a merge of per-aggregator top 10 lists equals the true global top 10.',
    'A published list comes from one consistent snapshot of a window, never half-updated.',
  ],
  estimates: [
    { quantity: 'Exact state for the 24-hour window', value: '288 five-minute buckets x ~300k articles active per bucket x ~16 B ≈ 1.4 GB, plus running totals for 10M articles ≈ 160 MB', decision: 'Exact counting fits in memory across a handful of workers, so start exact and keep sketches for when dimensions multiply.' },
    { quantity: 'Bucket sizes per window', value: '10 s buckets for 5 min (30), 1 min for 1 h (60), 5 min for 24 h (288)', decision: 'Edge error is at most one bucket: 10 s on a 5-minute window (about 3%), 5 minutes on a day (about 0.3%). Bucket size is chosen per window, not globally.' },
    { quantity: 'Dedupe set for (user, article) over 24 h', value: '864M entries; a key-value set with TTL and compact hashed keys ≈ 15-20 GB (several times more in a general-purpose cache), or 24 hourly Bloom filters ≈ 1.7 GB. Each lookup checks all 24, so each filter must be sized near 0.04% false positives (about 16 bits per entry) to keep the combined rate near 1%', decision: 'Dedupe sits at the share API before counting. Bloom filters are cheaper but occasionally drop a real share, which is fine for a popularity box.' },
    { quantity: 'Read load', value: '100k reads/s for 3 small lists', decision: 'Serve precomputed lists from a cache and CDN; reads never touch the counting path.' },
  ],
  approaches: [
    {
      id: 'bucketed-exact-counts',
      name: 'Article-partitioned bucketed counts with exact merge',
      stance: 'recommended',
      summary: 'Share events go into a log partitioned by article ID. Each aggregator keeps, per window, a ring of sparse per-bucket count maps plus a running total per article: add on arrival, subtract a whole bucket when it ages out. Every 5 seconds each aggregator scans its running totals for its local top 10 per window, and a merger combines them. Because an article lives in exactly one partition, the merge is exact.',
      sketch: {
        caption: 'Shares are deduplicated and logged by article ID; aggregators maintain bucket rings and running totals per window and send local top lists to a merger, which publishes the three lists to a cache read by the page.',
        nodes: [
          { id: 'user', label: 'Reader app', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Share API', kind: 'service', col: 1, row: 1 },
          { id: 'dedupe', label: 'Dedupe set', kind: 'cache', col: 1, row: 0, note: 'user+article, 24h' },
          { id: 'log', label: 'Share log', kind: 'queue', col: 2, row: 1, note: 'by article ID' },
          { id: 'agg', label: 'Aggregators', kind: 'worker', col: 3, row: 1, accent: true, note: 'bucket rings' },
          { id: 'ckpt', label: 'Checkpoints', kind: 'blob', col: 3, row: 2 },
          { id: 'merge', label: 'Top-K merger', kind: 'service', col: 4, row: 1, accent: true },
          { id: 'cache', label: 'List cache', kind: 'cache', col: 5, row: 1, note: '3 windows' },
          { id: 'page', label: 'Home page', kind: 'client', col: 5, row: 2 },
        ],
        edges: [
          { from: 'user', to: 'api', label: 'share', step: 1 },
          { from: 'api', to: 'dedupe', label: 'first time?', step: 1 },
          { from: 'api', to: 'log', label: 'append', step: 2 },
          { from: 'log', to: 'agg', label: 'consume', style: 'async', step: 3 },
          { from: 'agg', to: 'merge', label: 'local top 10', style: 'async', step: 4 },
          { from: 'merge', to: 'cache', label: 'publish', step: 5 },
          { from: 'page', to: 'cache', label: 'read lists', style: 'read', step: 6 },
          { from: 'agg', to: 'ckpt', label: 'state + offset', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Share arrives and is deduplicated', detail: 'The share API authenticates the user and does a set-if-absent on (user, article) with a 24-hour TTL. A repeat share is accepted for the product but not forwarded to counting. If the API crashes between the set-if-absent and the append, that share is never counted; for a popularity box this rare undercount is accepted, since the rule is at most once.' },
        { title: 'Append to the share log', detail: 'The API appends {article, event time} to a log partitioned by hash of article ID. Each API node combines events for very hot articles into (article, count) records once per second, so a viral article costs one record per API node per second.' },
        { title: 'Aggregators update windows', detail: 'For each window, an aggregator keeps a ring of buckets, each a sparse map article -> count, plus a running-total map. An event adds to the bucket for its event time and to the running total. Events later than the allowed lateness (for example 30 s) are dropped and counted.' },
        { title: 'Expire buckets, compute local top 10', detail: 'When the watermark passes a bucket boundary, the bucket leaving the window is subtracted from the running totals in one pass and freed; totals that reach zero are deleted. Every 5 seconds the aggregator scans running totals (a few hundred thousand entries) for its top 10 per window and sends them with the window end time.' },
        { title: 'Merge and publish', detail: 'The merger waits for all partitions\' lists for the same window end time, merges them (exact, since articles do not span partitions), attaches titles from the article service, and writes the three lists to the cache in one versioned write.' },
        { title: 'Page reads the lists', detail: 'The home page reads the cached lists through a CDN with a 5-second TTL. A 5-second compute interval plus a 5-second cache TTL keeps the box within the 10-second staleness budget. No read ever touches the aggregators.' },
        { title: 'Checkpoint', detail: 'Every minute each aggregator snapshots its bucket rings together with the log offset they reflect to object storage, so recovery restores state and offset as a pair.' },
      ],
      components: [
        { name: 'Window state', choice: 'Ring of sparse per-bucket maps plus running totals, per window', why: 'Adding is O(1), expiry is one subtraction pass per bucket, and the query is a scan of totals instead of summing hundreds of buckets per article.' },
        { name: 'Partitioning', choice: 'Log and aggregators partitioned by article ID', why: 'Makes the merge of local top lists exact and keeps each article\'s state in one place.' },
        { name: 'Hot-key combiner', choice: 'Per-second pre-aggregation at the API tier', why: 'Caps any single article at one record per API node per second, so a viral story cannot overload its partition.' },
        { name: 'Checkpoints', choice: 'Periodic snapshot of window state with its input offset', why: 'Recovery restores a consistent pair, then replays only the tail, so nothing is counted twice or lost.' },
      ],
      failures: [
        { scenario: 'Aggregator crashes after applying events but before its next checkpoint (partial failure)', response: 'On restart it loads the last snapshot and replays the log from the offset stored with that snapshot. Events applied after the snapshot were lost with the process memory and are applied again exactly once from the replay. Log retention is at least 25 hours so a total loss can rebuild the day window from scratch.' },
        { scenario: 'A viral article takes 40% of shares (overload on one partition)', response: 'The API combiner turns 20,000 events per second into a few hundred (article, count) records per second, so the owning partition stays within capacity. Without it, one aggregator would fall behind and every window would go stale for that partition.' },
        { scenario: 'Merger is missing one partition\'s list for a window end time', response: 'It waits up to a short timeout, then publishes using that partition\'s previous list and marks the snapshot partial. The page keeps showing a list a few seconds older rather than an empty box.' },
        { scenario: 'Bot farm shares one article from many accounts', response: 'Dedupe stops repeats per account; new-account and per-IP share rate limits at the API cap the burst, and suspicious shares are tagged and excluded from counting while still being accepted.' },
      ],
      winsWhen: 'The number of distinct items per window fits comfortably in memory across the workers, and you want exact counts and a simple, provable merge.',
      costs: 'Memory grows with distinct items per bucket times number of buckets. Window edges are only as sharp as the bucket size. A stateful streaming tier needs checkpointing and replay to be correct.',
    },
    {
      id: 'heavy-hitter-sketches',
      name: 'Approximate heavy hitters per bucket',
      stance: 'alternative',
      summary: 'Instead of exact maps, each bucket keeps a fixed-size heavy-hitter summary such as Space-Saving with 1,000 counters (or a Count-Min sketch plus a small heap). Window results come from merging the summaries of the buckets inside the window.',
      flow: [
        { title: 'Update the bucket summary', detail: 'Each event increments its item in the current bucket\'s summary. Space-Saving replaces the smallest counter when a new item arrives and the summary is full, inheriting its count as an error bound.' },
        { title: 'Merge buckets for a window', detail: 'Summaries are mergeable, so a window\'s top 10 comes from merging the bucket summaries in it. Workers can hold any mix of items because summaries also merge across workers.' },
      ],
      components: [
        { name: 'Summary', choice: 'Space-Saving with k counters per bucket', why: 'Fixed memory regardless of distinct items; any item with frequency above N/k is guaranteed to be kept, with overestimate at most N/k.' },
      ],
      failures: [
        { scenario: 'Close race between rank 10 and rank 11', response: 'The error bound can swap them. Show counts rounded or increase k for the published windows.' },
        { scenario: 'Many small buckets merged for a day window', response: 'Errors add up across merges; use coarser buckets for long windows so fewer summaries are merged.' },
      ],
      winsWhen: 'Dimensions multiply (per country, per category, per language) so exact state no longer fits, or events cannot be partitioned by item.',
      costs: 'Counts are approximate with a bound, items near the cut-off may be wrong, and explaining why an article is ranked is harder.',
    },
  ],
  followUpNotes: [
    'Keep 30 ten-second buckets, each a map of article to count, and a running total. Add on arrival, subtract the whole oldest bucket when it leaves. "Exactly 5 minutes" really means "within one bucket", so state the edge error (10 s) and that bucketing is by event time with a watermark.',
    'Exact when each article\'s count lives in one worker (partition by article ID): the true top 10 must appear in some worker\'s local top 10. Wrong when an article\'s count is spread across workers (random partitioning): an article ranked 11th everywhere can be first globally. Fix by partitioning by item, or merge full partial counts for candidates.',
    'Its partition and aggregator fall behind, making all windows stale for every article in that partition. Pre-aggregate at the API or a combiner stage (one (article, count) record per node per second), or salt the hot key across sub-partitions and merge its partial counts in the merger.',
    'Restore the last snapshot of bucket rings and the log offset it reflects, then replay from that offset. Because state and offset were saved together, each event is applied once. If snapshots are lost, rebuild from the log, which must retain at least 24 hours plus margin.',
    'Estimate before switching: 200 countries multiplies keys, but most articles are shared in few countries, so distinct (country, article) pairs per bucket may still fit (a few GB). Use Space-Saving or Count-Min plus a heap if it does not fit, or for further dimensions, and say what the error bound means for rank 10 vs 11.',
  ],
  pitfalls: [
    'Storing every share with a timestamp and running "count where time > now - 24h group by article" on each page load.',
    'Using tumbling windows (resetting every 5 minutes) when the requirement says sliding, and not noticing the list empties at each boundary.',
    'Merging per-worker top 10 lists while partitioning randomly and claiming the result is exact.',
    'Jumping straight to Count-Min sketches without computing that exact state fits in a couple of gigabytes.',
  ],
};

export default approach;
