import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'like-counter',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent). Fixed the offset guard: a replay with different batch boundaries passed the old "last_offset lower than batch end" check and double counted, so aggregators now skip events at or below the stored offset and apply with a compare-and-set. Added a failure case for log repartitioning (offsets are per partition, so the guard breaks unless old partitions drain first and the guard carries a partition epoch), and made the recount use a consistent snapshot plus its matching log offset.' },
  framing: 'There are two different pieces of state: who liked what (must be exact, one row per user and post) and how many likes a post has (can lag, must converge). Keeping them separate is the whole design. The question tests whether you avoid a single hot counter row, make every step idempotent so replays do not drift the count, and explain where exactness is and is not needed.',
  assumptions: [
    'Peak 100,000 like or unlike actions per second overall, of which up to 50,000 per second may hit one post.',
    'Count reads peak at 1 million per second, heavily concentrated on the same popular posts that are receiving likes.',
    'A single row in a typical replicated database sustains a few thousand serialized updates per second at best.',
    'A stream log with per-partition ordering and consumer offsets is available.',
  ],
  invariants: [
    'At most one like edge exists per (user, post); the edge store is the source of truth for who liked what.',
    'Every committed edge change (created or removed) is counted exactly once in the post\'s count: +1 or -1, never both, never twice.',
    'The displayed count is derived only from committed edge changes, so it converges to the number of edges once the stream catches up.',
  ],
  estimates: [
    { quantity: 'Hot post write rate', value: '50,000 updates/s on one count', decision: 'Far beyond one row\'s serialized update rate, so the count cannot be updated per like; changes are batched per post before they reach the count store.' },
    { quantity: 'Edge table growth', value: '~2B actions/day, say 1.5B net new edges × ~40 B ≈ 60 GB/day ≈ 22 TB/year before replication', decision: 'Partition the edge table by user ID: writes for one hot post spread across every partition, and "did I like these 20 posts?" is a single-partition read.' },
    { quantity: 'Change events per hot post', value: '50,000/s × ~50 B ≈ 2.5 MB/s', decision: 'Comfortably within one stream partition, so partitioning the change log by post ID and batching in the consumer is enough; no per-post sub-sharding is needed at this rate.' },
    { quantity: 'Count reads', value: '1M/s, concentrated on a few hot posts', decision: 'Serve counts from a cache with a 1 to 2 second TTL plus a per-server local cache for the hottest posts.' },
  ],
  approaches: [
    {
      id: 'edges-plus-batched-log',
      name: 'Exact like edges, change log, batched idempotent counter',
      stance: 'recommended',
      summary: 'Write likes as edges with a conditional write, partitioned by user. A change stream from the edge store feeds aggregators partitioned by post, which sum deltas per post for about a second and apply one conditional increment per post, guarded by the log offset so replays are harmless.',
      sketch: {
        caption: 'Likes are written as edges partitioned by user; committed changes flow through a log to aggregators that apply one batched, offset-guarded increment per post, and reads come from a short-TTL count cache.',
        nodes: [
          { id: 'viewer', label: 'Viewer', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Like API', kind: 'service', col: 1, row: 1 },
          { id: 'edges', label: 'Like edges', kind: 'store', col: 2, row: 1, accent: true, note: 'key = user, post' },
          { id: 'log', label: 'Change log', kind: 'queue', col: 3, row: 1, note: 'partitioned by post' },
          { id: 'agg', label: 'Aggregators', kind: 'worker', col: 4, row: 1, accent: true, note: 'batch ~1 s' },
          { id: 'counts', label: 'Count store', kind: 'store', col: 3, row: 3, note: 'count + offset' },
          { id: 'cache', label: 'Count cache', kind: 'cache', col: 1, row: 3, note: 'TTL 1-2 s' },
          { id: 'recount', label: 'Recount job', kind: 'worker', col: 2, row: 2 },
        ],
        edges: [
          { from: 'viewer', to: 'api', label: 'like / unlike', step: 1 },
          { from: 'api', to: 'edges', label: 'set if newer', step: 2 },
          { from: 'edges', to: 'log', label: 'change stream', style: 'async', step: 3 },
          { from: 'log', to: 'agg', style: 'async', step: 4 },
          { from: 'agg', to: 'counts', label: '+delta, offset', step: 5 },
          { from: 'api', to: 'cache', label: 'get count', style: 'read', step: 6 },
          { from: 'cache', to: 'counts', label: 'on miss', style: 'read', step: 6 },
          { from: 'recount', to: 'counts', label: 'correct drift', style: 'async', step: 7 },
          { from: 'edges', to: 'recount', label: 'scan', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Client sends the desired state', detail: 'The app sends "set like = true" or "set like = false" for (post), with a client action counter that increases with each tap. It updates the heart and count on screen optimistically.' },
        { title: 'Conditional edge write', detail: 'The Like API writes to the edge table, partitioned by user ID, with a condition: apply only if the stored action counter is lower than the request\'s. A like inserts or revives the edge, an unlike marks it removed. If the state does not actually change (already liked), nothing is emitted. This makes retries and reordered taps safe.' },
        { title: 'Emit committed changes', detail: 'The edge store\'s change stream publishes one event per real transition, (post, +1 or -1), into a log partitioned by post ID. Because events come from committed changes, a crash between "write edge" and "publish event" cannot lose or invent a delta.' },
        { title: 'Batch per post', detail: 'Each aggregator owns some log partitions. It sums deltas per post in memory for about one second (or 10,000 events, whichever comes first). A post receiving 50,000 likes per second becomes one update per second.' },
        { title: 'Apply idempotently', detail: 'For each post, the aggregator knows the row\'s stored last_offset L (read when it first sees the post after starting, then kept in memory). It sums only events with offset above L, then does a compare-and-set on the count row: count += delta and last_offset = batch end, only if last_offset still equals L. Then it commits its consumer offset. After a crash, replayed events at or below L are skipped even if the new batch boundaries differ, and a stale aggregator that lost its partition fails the compare-and-set and re-reads.' },
        { title: 'Read through cache', detail: 'Post views read counts from a cache with a 1 to 2 second TTL, populated from the count store. The hottest posts are also held in each API server\'s local memory for a second, so no single cache node takes all the reads.' },
        { title: 'Reconcile', detail: 'A periodic job recounts edges for recently active posts from a consistent snapshot of the edge store (a secondary index by post or an offline export) taken at a known change-log position, and writes the corrected count together with that position as last_offset if the stored count drifted, for example because of a bug or a manual repair.' },
      ],
      components: [
        { name: 'Edge table', choice: 'Partitioned by user ID, row per (user, post) with state and action counter', why: 'Spreads a hot post\'s writes across all partitions, enforces one like per user with a conditional write, and answers "which of these 20 posts did I like?" in one partition read.' },
        { name: 'Change stream', choice: 'Change data capture from the edge store into a log partitioned by post ID', why: 'Ties count updates to committed edge changes, which is what makes the count converge, and puts all deltas for one post in one ordered partition.' },
        { name: 'Aggregators', choice: 'Per-partition in-memory batching with a one-second window', why: 'Turns 50,000 row updates per second into one, which is the only way a single counter row survives a hot post.' },
        { name: 'Offset guard', choice: 'Store the last applied log offset next to each count; skip events at or below it and update both with one compare-and-set', why: 'Makes replays after a crash idempotent without a separate transaction log or exactly-once stream framework. It relies on every event for one post living in one partition, because offsets are only comparable within a partition.' },
      ],
      failures: [
        { scenario: 'Aggregator applies a batch, then crashes before committing its consumer offset', response: 'The replacement reprocesses from the last committed offset. Each count row\'s last_offset already covers the applied events, so they are filtered out before summing and nothing is double counted, even if the new batches cut at different offsets.' },
        { scenario: 'A celebrity post: 50,000 likes per second plus 500,000 count reads per second', response: 'Writes spread across user partitions; the log partition carries about 2.5 MB/s; the count row gets one update per second. Reads hit local in-process caches first, then a replicated cache key, so the count store sees about one read per second per cache node.' },
        { scenario: 'Aggregators fall behind (consumer lag of minutes)', response: 'Counts lag but stay correct once caught up; the viewer\'s own heart is still right because it comes from the edge table. Alert on lag and add consumers per partition.' },
        { scenario: 'Count store row lost or corrupted', response: 'The recount job rebuilds it from a consistent edge snapshot and stores the change-log position that snapshot corresponds to as last_offset; aggregators then apply only changes after that position.' },
        { scenario: 'The change log is repartitioned (more partitions added) to handle growth', response: 'A post can move to a different partition, whose offsets have nothing to do with the old ones. The stored last_offset would then skip real deltas (if the new offsets are lower) or stop guarding replays (if higher), so the count drifts silently. Never re-key in place: stop producing to the old partitions, let aggregators drain them fully, then start the new layout with a new epoch, and store (epoch, offset) per row so the guard compares epoch first. Run the recount job on hot posts afterwards as a check.' },
      ],
      winsWhen: 'Counts can lag by a second or two, there are extreme hot keys, and you already run a change stream and log.',
      costs: 'Several moving parts (CDC, log, aggregators, reconciliation), counts that are eventually consistent, and edge storage that grows with every like ever made.',
    },
    {
      id: 'sharded-counter',
      name: 'Synchronous sharded counters',
      stance: 'alternative',
      summary: 'Keep N sub-counter rows per post (for example 64 for hot posts, 1 for normal ones). Each like increments one randomly chosen shard in the same transaction as the edge write; reads sum the shards.',
      flow: [
        { title: 'Write edge and shard together', detail: 'Insert the edge and increment a random sub-counter in one transaction, so the count is exact the moment the like commits.' },
        { title: 'Read by summing', detail: 'Read all N shards for the post (or a cached sum) and add them.' },
      ],
      components: [
        { name: 'Sub-counters', choice: 'N rows per post, N raised when a post gets hot', why: 'Spreads a hot post\'s increments so no single row is contended.' },
      ],
      failures: [
        { scenario: 'Post becomes hot before N is raised', response: 'Contention on its single row until the shard count is increased; resharding live is fiddly.' },
        { scenario: 'Edge and sub-counter on different partitions', response: 'The transaction becomes distributed, which is slow under load. Partitioning edges by post fixes that but recreates the hot partition.' },
      ],
      winsWhen: 'You need an exact count right after the write, have no streaming infrastructure, and hot posts are rare and predictable.',
      costs: 'Reads fan in across N rows, write transactions are larger, and the edge-plus-counter transaction either concentrates on hot partitions or needs distributed commits.',
    },
  ],
  followUpNotes: [
    'The naive hot spot is the post\'s count row (and, if edges are partitioned by post, the post\'s edge partition). Partition edges by user, batch deltas per post in the aggregator, and give hot counts local caches on the read side. Quantify: one row update per second instead of 50,000.',
    'From the edge table, not the count. Because edges are partitioned by user, one batched read of (user, post 1..20) hits a single partition. Cache it per viewer session if needed. A strong answer notes that the heart must be exact even when the count lags.',
    'The client sends desired state with an increasing action counter, and the conditional write keeps the latest one, so a delayed "like" cannot override a newer "unlike". Only real transitions emit deltas, so the count moves by at most one for that user. The screen shows the optimistic local state until the server confirms.',
    'Nothing breaks: events are replayed from the last committed offset, and the aggregator skips any event at or below each row\'s stored offset, so the replay adds nothing even if it batches differently. Contrast with a plain "increment and then commit offset" design, which double counts on every crash. Note that this guard only holds while a post stays in one log partition.',
    'Above 10,000 the display rounds, so 19 likes of drift is invisible and acceptable temporarily, but the design should converge: find whether it is lag or a lost delta, and run the recount job, which corrects from the edge table. Mention why approximate structures such as HyperLogLog do not fit (unlikes cannot be removed).',
  ],
  pitfalls: [
    'Incrementing one counter row per like and assuming the database will cope.',
    'Counting events from the request path rather than from committed edge changes, so retries and crashes drift the count forever.',
    'Using an approximate distinct counter for likes, which cannot handle unlikes.',
    'Making the viewer\'s heart depend on the lagging aggregated count rather than their own edge.',
  ],
};

export default approach;
