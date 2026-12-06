import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'microblog-timeline',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed all estimates (consistent). Timelines are now sorted sets keyed by post ID rather than prepend lists, so late or redelivered fan-out cannot reorder or duplicate entries (the old crash response did not actually dedupe). Replaced an overload response that silently changed the push threshold with deferring fan-out to less active followers, and spelled out how followers\' big-author sets change when an account crosses the threshold.' },
  framing: 'This question is about skew. Fan-out on write makes reads cheap but turns one celebrity post into a hundred million writes; fan-out on read makes writes cheap but turns every timeline open into a scatter-gather. A strong answer does the arithmetic, picks a hybrid with a clear threshold, and explains how merging, deletes and inactive users work at that boundary.',
  assumptions: [
    'About 6,000 posts per second on average (500M a day) and 20,000 at peak.',
    'Reads dominate: up to 300,000 timeline reads per second against 20,000 posts per second.',
    'Follower counts follow a power law: accounts above 100,000 followers are well under 0.1% of accounts but hold a large share of all follow edges.',
    'A typical user follows a few hundred accounts, of which only a handful are above the push threshold.',
    'Only users active in the last 30 days (roughly 400 million) need a precomputed timeline.',
  ],
  invariants: [
    'A follower\'s home timeline contains every post from accounts they follow (within the 800-post window), whether the post was pushed or pulled.',
    'A deleted post is never returned by a timeline read, even if its ID is still sitting in cached lists.',
    'Timelines are strictly ordered by post ID, which is time-ordered, so merging pushed and pulled posts cannot reorder them.',
    'The post store, not any timeline cache, is the source of truth; every cached timeline can be rebuilt.',
  ],
  estimates: [
    { quantity: 'Pure fan-out on write', value: '500M posts × 200 avg followers = 100B inserts/day ≈ 1.2M/s', decision: 'Fan-out is the dominant write load, so it must be asynchronous, batched per shard, and limited to active followers.' },
    { quantity: 'Worst single post', value: '150M inserts; at a 1M/s share of the fan-out fleet ≈ 150 s', decision: 'Violates the 5-second target and blocks other fan-out work, so accounts above ~100,000 followers are pulled at read time instead.' },
    { quantity: 'Timeline cache size', value: '400M active users × 800 IDs × 8 B ≈ 2.6 TB, roughly 5-6 TB with overhead and replicas', decision: 'A sharded in-memory cluster keyed by user ID, holding IDs only. Inactive users get no cached timeline at all.' },
    { quantity: 'Read-time merge cost', value: '~5 pulled accounts per read × 300k reads/s ≈ 1.5M cached list reads/s', decision: 'Big-author recent-post lists are tiny and extremely hot, so replicate them on many cache nodes or in each timeline server\'s local memory.' },
  ],
  approaches: [
    {
      id: 'hybrid-fanout',
      name: 'Hybrid: push for most accounts, pull for very large ones',
      stance: 'recommended',
      summary: 'Ordinary accounts fan out post IDs into each active follower\'s cached timeline. Accounts above a follower threshold only append to their own recent-posts list, which every reader merges in at read time. Deletes are filtered at read time with a tombstone check.',
      sketch: {
        caption: 'Posts go to the post store and a fan-out queue; workers push IDs into active followers\' timelines or, for big authors, into a big-author list that the timeline service merges at read time before hydrating posts.',
        nodes: [
          { id: 'author', label: 'Author', kind: 'client', col: 0, row: 1 },
          { id: 'postsvc', label: 'Post service', kind: 'service', col: 1, row: 1 },
          { id: 'queue', label: 'Fan-out queue', kind: 'queue', col: 2, row: 1 },
          { id: 'fanout', label: 'Fan-out workers', kind: 'worker', col: 3, row: 1, accent: true },
          { id: 'graph', label: 'Follower lists', kind: 'store', col: 3, row: 0, note: 'active only' },
          { id: 'timelines', label: 'Timeline cache', kind: 'cache', col: 4, row: 1, note: '800 IDs per user' },
          { id: 'big', label: 'Big-author posts', kind: 'cache', col: 3, row: 2, note: 'replicated' },
          { id: 'posts', label: 'Post store', kind: 'store', col: 2, row: 3, note: 'by post ID' },
          { id: 'tlsvc', label: 'Timeline service', kind: 'service', col: 4, row: 3, accent: true },
          { id: 'reader', label: 'Reader', kind: 'client', col: 5, row: 3 },
        ],
        edges: [
          { from: 'postsvc', to: 'posts', label: 'write post', step: 1 },
          { from: 'author', to: 'postsvc', label: 'publish', step: 1 },
          { from: 'postsvc', to: 'queue', label: 'enqueue', style: 'async', step: 2 },
          { from: 'queue', to: 'fanout', style: 'async', step: 3 },
          { from: 'fanout', to: 'graph', label: 'followers', style: 'read', step: 3 },
          { from: 'fanout', to: 'timelines', label: 'push IDs', style: 'async', step: 4 },
          { from: 'fanout', to: 'big', label: 'big author', style: 'async', step: 4 },
          { from: 'reader', to: 'tlsvc', label: 'GET home', step: 5 },
          { from: 'tlsvc', to: 'timelines', label: 'pushed IDs', style: 'read', step: 6 },
          { from: 'tlsvc', to: 'big', label: 'pulled IDs', style: 'read', step: 6 },
          { from: 'tlsvc', to: 'posts', label: 'hydrate', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Publish', detail: 'The post service assigns a time-ordered 64-bit post ID, writes the post to the post store (partitioned by post ID, with a secondary layout by author for user timelines), and appends it to the author\'s recent-posts list.' },
        { title: 'Enqueue fan-out', detail: 'The post service emits a fan-out event from the committed write (outbox or change stream), so a crash right after the write still produces the event.' },
        { title: 'Decide push or pull', detail: 'Fan-out workers check the author\'s follower count. Below the threshold (start at 100,000 and tune it), they page through the author\'s follower list, filtered to followers active in the last 30 days.' },
        { title: 'Write the IDs', detail: 'For push authors, workers group followers by timeline-cache shard and issue one pipelined batch per shard: insert the post ID into the follower\'s timeline (a sorted set keyed by post ID, so a late or repeated insert lands in the right place exactly once) and trim to 800. For big authors, the only write is the post ID on the big-author recent-posts list, which is replicated across cache nodes.' },
        { title: 'Read request', detail: 'The reader asks for their home timeline, optionally with a cursor (the oldest post ID they have seen).' },
        { title: 'Merge', detail: 'The timeline service reads the viewer\'s pushed list and, for each big author they follow (kept as a small per-user set), that author\'s recent-posts list. It k-way merges by post ID and takes the next page after the cursor.' },
        { title: 'Filter and hydrate', detail: 'It batch-reads post bodies from a post cache in front of the post store, drops IDs that are tombstoned (deleted) or whose authors the viewer no longer follows, and returns the page with the next cursor.' },
      ],
      components: [
        { name: 'Post IDs', choice: 'Time-ordered 64-bit IDs (timestamp, worker ID, sequence)', why: 'Sorting by ID is sorting by time, so pushed and pulled lists merge with a plain k-way merge and the cursor is just an ID.' },
        { name: 'Timeline cache', choice: 'Sharded in-memory sorted sets keyed by user ID, scored by post ID, IDs only, capped at 800, replicated once', why: 'One key read per timeline open. Capping and storing IDs keeps it to a few terabytes.' },
        { name: 'Push threshold', choice: 'Follower count above ~100,000 means pull, with hysteresis', why: 'Removes every pathological fan-out while keeping the read-time merge to a handful of lists for typical users.' },
        { name: 'Active-follower filter', choice: 'Only users seen in the last 30 days receive pushes', why: 'Cuts fan-out writes and cache memory for users who will not read them; inactive users get a timeline built on login.' },
        { name: 'Tombstones', choice: 'Replicated set of recently deleted post IDs checked during hydration', why: 'Deleting from millions of lists is slow; filtering at read time makes removal effective immediately.' },
      ],
      failures: [
        { scenario: 'Fan-out worker crashes halfway through a 90,000-follower post', response: 'It had not committed its queue offset, so the event is redelivered and the batch restarts. Timelines are sorted sets keyed by post ID, so re-inserting an ID that is already present is a no-op and a repeated batch never shows the post twice.' },
        { scenario: 'A burst of posts from many mid-size accounts during a live event', response: 'Fan-out lag grows. Queue the work per shard, prioritise authors with fewer followers (cheap and most numerous), and push first to followers active in the last day, deferring followers who have been away for weeks. Nothing is dropped; the least likely readers just see the post later.' },
        { scenario: 'A timeline-cache shard is lost', response: 'Users on that shard get timelines rebuilt on demand from their follow list and authors\' recent posts, with rebuilds rate limited. Until then the read path can serve a pull-only timeline, which is slower but correct.' },
        { scenario: 'One big author\'s recent-posts list becomes the hottest key in the system', response: 'It is read on most timeline opens. Keep copies on many cache nodes and a short-lived local copy in each timeline server so one cache node never takes all of it.' },
      ],
      winsWhen: 'The follow graph has heavy skew, reads outnumber writes by an order of magnitude, and a few seconds of staleness is acceptable.',
      costs: 'Two code paths (push and pull) that must agree, threshold tuning and migration when accounts cross it, a large cache fleet, and read-time filtering for deletes and unfollows.',
    },
    {
      id: 'pure-pull',
      name: 'Pure fan-out on read',
      stance: 'alternative',
      summary: 'Never precompute home timelines. Each read fetches recent post IDs for every followed account from per-author lists and merges them.',
      flow: [
        { title: 'Write', detail: 'A post is written once and appended to the author\'s recent-posts list. That is the whole write path.' },
        { title: 'Read', detail: 'The timeline service fetches the follow list, reads up to a few hundred per-author lists in parallel, merges, and hydrates.' },
      ],
      components: [
        { name: 'Per-author lists', choice: 'Cached recent-post IDs per author', why: 'Written once per post; shared by all followers.' },
      ],
      failures: [
        { scenario: 'A user follows 5,000 accounts', response: 'Each read touches 5,000 lists across most cache shards, so tail latency explodes. Needs a cap or a precomputed path for heavy followers.' },
      ],
      winsWhen: 'Early-stage products, read rates close to write rates, or graphs where everyone follows only a few dozen accounts.',
      costs: 'At 300,000 reads per second and ~200 follows each, that is about 60 million list reads per second, and p99 is set by the slowest of hundreds of parallel reads.',
    },
    {
      id: 'pure-push',
      name: 'Pure fan-out on write',
      stance: 'alternative',
      summary: 'Push every post ID into every follower\'s timeline, including the 150-million-follower accounts, and spread large fan-outs over a large worker pool.',
      flow: [
        { title: 'Fan out everything', detail: 'Every post becomes one insert per follower, partitioned into batches handled in parallel by many workers.' },
        { title: 'Read one list', detail: 'A timeline read is a single key lookup plus hydration.' },
      ],
      components: [
        { name: 'Fan-out fleet', choice: 'Very large worker pool and timeline write capacity sized for the biggest bursts', why: 'Reads become trivially cheap and uniform.' },
      ],
      failures: [
        { scenario: 'Several celebrities post within a minute', response: 'Hundreds of millions of inserts queue up and ordinary users\' posts wait behind them unless the queue is split by author size.' },
      ],
      winsWhen: 'No account has more than tens of thousands of followers (for example an enterprise or community network), so the worst fan-out is bounded.',
      costs: 'Write amplification proportional to follower count, multi-minute delivery for the largest accounts, and huge wasted work for inactive followers.',
    },
  ],
  followUpNotes: [
    'Do the math: 150M inserts at a realistic share of fan-out throughput takes minutes and starves other work. Under the hybrid, the post is one append to the big-author list and every follower sees it on their next read, within a second or two. A strong answer contrasts the two numbers explicitly.',
    'No: skip pushing to users inactive for 30 days and drop their cached timelines. On their next login, build the timeline by pulling recent posts from followed authors (slower once), then add them back to the active set. Mention the cache memory and write savings.',
    'Pushes only cover posts made after the follow. Either backfill on follow (fetch the new account\'s last N posts and merge them into the cached list) or treat the new followee as pulled for a short time. Unfollow is the mirror: filter at read time, clean the list lazily.',
    'Do not chase it through millions of lists. Write a tombstone, check tombstones during hydration (and the post store marks it deleted), and let the dead IDs age out of the capped lists. Push a cache invalidation for the post body itself.',
    'Pick the threshold from cost: push cost grows with follower count, pull cost grows with how many readers follow the account. Use hysteresis (for example push below 80,000, pull above 120,000) so accounts do not flap. When an account crosses upward, a background job first adds it to each follower\'s big-author set, and only then does fan-out stop pushing it; already-pushed IDs stay valid and the sorted merge dedupes any overlap. When crossing downward, start pushing first and keep it in followers\' big-author sets until the pushed entries cover the 800-post window, then remove it.',
  ],
  pitfalls: [
    'Choosing pure push or pure pull without doing the fan-out arithmetic for the largest account.',
    'Storing full post objects in timelines, which multiplies memory by 50× and makes deletes and edits impossible to apply.',
    'Forgetting that merged lists need a common sort key; wall-clock timestamps from different servers can interleave wrongly, time-ordered IDs do not.',
    'Treating the timeline cache as the source of truth with no rebuild path.',
  ],
};

export default approach;
