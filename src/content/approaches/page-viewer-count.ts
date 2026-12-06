import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'page-viewer-count',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent). Three 20-second buckets plus a 5-second publish let a departed viewer linger up to 65 seconds, past the 60-second requirement, so buckets are now 10 seconds with the last five kept (a 40 to 50 second window, out of the published count within 55 seconds). Hidden tabs now stop heartbeating instead of beating every 60 seconds (which flickered in and out of the window), leave beacons only fire for the last tab, and overload sampling is by viewer hash so scaling the estimate is valid.' },
  framing: 'This is presence, not counting events. The number is "how many distinct viewers have shown signs of life recently", so it must decay on its own when signals stop. The question tests heartbeats with a time window instead of +1/-1 counters, deduplication by viewer, treating the whole thing as soft state in memory, and handling one enormously popular page.',
  assumptions: [
    'Each open page sends a small heartbeat every 20 seconds while visible; hidden tabs stop, since a hidden tab is not viewing.',
    'A browser-level viewer ID (stored in local storage, shared by tabs) is good enough to dedupe tabs; signed-in users can use their user ID.',
    'Presence is soft state: losing it briefly is acceptable, and it rebuilds itself from the next round of heartbeats.',
    'Clients poll for the count; the heartbeat response is a natural place to return it.',
  ],
  invariants: [
    'A viewer contributes to a page\'s count only if a heartbeat from them for that page arrived within the last 50 seconds, so they leave the published count within 60 seconds of going silent.',
    'A viewer ID is counted at most once per page, however many tabs or heartbeats it sends.',
    'Nothing in the count depends on receiving a "leave" message, so missing goodbyes cannot inflate it.',
  ],
  estimates: [
    { quantity: 'Heartbeat rate', value: '50M viewers / 20 s = 2.5M heartbeats/s', decision: 'Too many for durable writes. Keep presence in memory on partitioned presence nodes; nothing is written to disk on the hot path.' },
    { quantity: 'Hottest page', value: '3M viewers / 20 s = 150k heartbeats/s on one page', decision: 'More than one node should own. Split hot pages into sub-shards by hash of viewer ID and merge counts.' },
    { quantity: 'Memory for exact sets', value: '50M viewers, each present in about 3 of the 5 live buckets, × ~40 B ≈ 6 GB across the fleet', decision: 'Exact sets are affordable for normal pages. Only pages above a few thousand viewers switch to an approximate distinct counter (about 12 KB each).' },
  ],
  approaches: [
    {
      id: 'heartbeat-windows',
      name: 'Heartbeats into time-bucketed sets, sharded by page',
      stance: 'recommended',
      summary: 'Clients heartbeat with (page, viewer ID). Presence nodes, partitioned by page, record the viewer in the current 10-second bucket. The count is the number of distinct viewers across the last five buckets, exact for small pages and HyperLogLog-based for large ones. Counts are published to a cache and returned in each heartbeat response.',
      sketch: {
        caption: 'Browsers heartbeat to an API that routes by page to in-memory presence shards; shards count distinct viewers over the last five 10-second buckets, publish counts to a cache, and the API returns the count in the heartbeat reply.',
        nodes: [
          { id: 'browser', label: 'Browser tabs', kind: 'client', col: 0, row: 1, note: 'one viewer ID' },
          { id: 'api', label: 'Heartbeat API', kind: 'service', col: 1, row: 1 },
          { id: 'presence', label: 'Presence shards', kind: 'store', col: 2, row: 1, accent: true, note: 'in memory, by page' },
          { id: 'hot', label: 'Hot page sub-shards', kind: 'store', col: 1, row: 3, note: 'by viewer hash' },
          { id: 'cache', label: 'Count cache', kind: 'cache', col: 2, row: 3, accent: true },
          { id: 'ttl', label: 'distinct IDs, last 50 s', kind: 'note', col: 2, row: 0 },
        ],
        edges: [
          { from: 'browser', to: 'api', label: 'heartbeat', step: 1 },
          { from: 'api', to: 'presence', label: 'route by page', step: 2 },
          { from: 'api', to: 'hot', label: 'hot page', step: 2 },
          { from: 'presence', to: 'cache', label: 'publish 5 s', style: 'async', step: 4 },
          { from: 'hot', to: 'cache', label: 'merged HLL', style: 'async', step: 4 },
          { from: 'api', to: 'cache', label: 'count in reply', style: 'read', step: 5 },
        ],
      },
      flow: [
        { title: 'Heartbeat', detail: 'Every 20 seconds while the page is visible, the client sends (page ID, viewer ID). All tabs share the viewer ID from local storage; a leader tab can send for all of them to save requests. When the last tab showing the page is hidden or closed, the client may send a best-effort leave beacon, but nothing relies on it.' },
        { title: 'Route by page', detail: 'The stateless heartbeat API routes each heartbeat to the presence node owning the page, using consistent hashing with virtual nodes. Pages flagged as hot are routed to one of N sub-shards chosen by hash(viewer ID), so each viewer always lands on the same sub-shard.' },
        { title: 'Record in the current bucket', detail: 'The node adds the viewer ID to the page\'s set for the current 10-second bucket. Only the last five buckets are kept and older ones are discarded wholesale. A viewer beating every 20 seconds always appears in at least two of them, with slack for a late beat, and a silent viewer drops out 40 to 50 seconds after their last beat. Dropping whole buckets is how departed viewers decay without per-viewer timers. A leave beacon removes the viewer from all buckets for a faster drop.' },
        { title: 'Count and publish', detail: 'Every 5 seconds each node computes, per page, the number of distinct IDs across the last five buckets (set union for small pages; HyperLogLog union for pages above a few thousand viewers) and writes it to the count cache. Sub-shards of a hot page publish their HLL sketches and the merged estimate is stored.' },
        { title: 'Return the count', detail: 'The heartbeat response includes the page\'s current cached count, so the client gets a fresh number every 20 seconds with no extra request. A first page load reads the count directly from the cache.' },
      ],
      components: [
        { name: 'Viewer identity', choice: 'Browser-scoped ID in local storage (or user ID when signed in)', why: 'Makes three tabs one viewer without any server-side session tracking.' },
        { name: 'Presence nodes', choice: 'In-memory, partitioned by page with consistent hashing; no replication', why: 'Presence is rebuilt from heartbeats within one interval, so replicating 2.5M writes per second would cost more than it saves.' },
        { name: 'Time buckets', choice: 'Five 10-second buckets per page, rotated on the clock', why: 'Gives a sliding 40 to 50 second window with O(1) expiry: drop the oldest bucket instead of tracking each viewer\'s last-seen time. Adding the 5-second publish delay keeps departures inside the 60-second target.' },
        { name: 'Distinct counting', choice: 'Exact sets for small pages, HyperLogLog above a threshold', why: 'Small counts are checkable by users and must be exact; large counts are rounded anyway, and an HLL of about 12 KB has under 1% typical error and merges losslessly across sub-shards and buckets.' },
      ],
      failures: [
        { scenario: 'A presence node restarts and loses its memory', response: 'Counts for its pages drop toward zero, then recover within one heartbeat interval (20 seconds). To hide the dip, the count cache keeps serving the last published value for up to 60 seconds when a node reports it is warming up.' },
        { scenario: 'Heartbeat reaches the node, but the reply with the count is lost', response: 'No harm: the viewer is recorded, and the next heartbeat brings the count. Heartbeats are idempotent because adding an ID to a set twice changes nothing.' },
        { scenario: 'A breaking story sends 3 million viewers to one page in minutes', response: 'The page owner sees the heartbeat rate cross a threshold and marks the page hot; the API starts splitting it across 16 sub-shards. Until the flag propagates, the owner sheds by keeping only viewers whose ID hash falls in 1 of k buckets and multiplying the distinct count by k, which is acceptable for a rounded number (sampling individual heartbeats would not scale correctly, because each viewer sends several per window).' },
        { scenario: 'Clients retry aggressively when the API is slow', response: 'Heartbeats carry no state worth retrying. Clients skip a missed beat instead of retrying, and the API can drop heartbeats under load with only a temporary dip in counts.' },
      ],
      winsWhen: 'Viewers are on ordinary HTTP pages without persistent connections, and an approximate, slightly delayed count is fine.',
      costs: 'A steady stream of heartbeats (2.5M per second) even when nothing changes, counts that lag by up to a minute when people leave, and approximate numbers for big pages.',
    },
    {
      id: 'connection-server-reports',
      name: 'Connection servers report local counts',
      stance: 'alternative',
      summary: 'If pages already hold a persistent connection, each connection server knows exactly which viewers it has per page. It reports its local per-page counts every 5 seconds with a TTL, and an aggregator sums the latest report from each server.',
      flow: [
        { title: 'Count locally', detail: 'Each connection server tracks viewer IDs per page from open connections; a closed or timed-out connection removes the viewer immediately.' },
        { title: 'Report and sum', detail: 'Servers send (page, local distinct count) every 5 seconds; the aggregator stores the latest report per server with a 15-second TTL and sums them.' },
      ],
      components: [
        { name: 'Report TTL', choice: 'Each server\'s report expires if not refreshed', why: 'A crashed server\'s viewers drop out of the count automatically.' },
      ],
      failures: [
        { scenario: 'One person\'s tabs are connected to two different servers', response: 'Summed local counts double count them. Route a viewer ID consistently, or have servers report HLL sketches instead of numbers so the aggregator can merge them.' },
      ],
      winsWhen: 'The product already keeps persistent connections (live video, chat, collaborative pages) and wants faster leave detection.',
      costs: 'Requires persistent connections for every viewer, and correct deduplication across servers needs mergeable sketches instead of plain counts.',
    },
  ],
  followUpNotes: [
    'Close events are unreliable: crashes, lost signal, closed lids and killed apps never send them, so a +1/-1 counter only drifts upward, and any lost or duplicated message corrupts it permanently. Presence has to be derived from recent signs of life that expire on their own.',
    'They stop counting when their last heartbeat ages out of the window: 40 to 50 seconds with 20-second heartbeats and five 10-second buckets, plus up to 5 seconds until the next publish, so inside the 60-second target. Explain the trade: shorter windows need more frequent heartbeats (more load); longer windows make the count sluggish. Mention that the page-hide event lets the client send a best-effort leave to speed this up.',
    'Use a viewer ID shared across tabs (local storage) and count distinct IDs, so extra tabs are free. Cost is storing IDs instead of a number: a set per page, or an HLL for big pages. Signed-in users across devices can be deduped by user ID if the product wants that.',
    'The hot key is the page\'s presence entry on its owning node, at 150,000 heartbeats per second. Split the page into sub-shards by hash of viewer ID, count each with an HLL, and merge the sketches when publishing. Reads are already cheap because the count is cached and piggybacked on heartbeat replies.',
    'Counts for that node\'s pages dip and recover within one heartbeat interval as heartbeats repopulate it. Serve the last published count from the cache while warming up. A strong answer explains why replicating soft state is not worth 2.5M writes per second.',
  ],
  pitfalls: [
    'Using +1 on open and -1 on close, and trusting close events to arrive.',
    'Writing every heartbeat to a durable database, which turns soft state into millions of writes per second.',
    'Confusing presence with a like counter: viewer counts must decay; likes must persist.',
    'Using HyperLogLog everywhere and showing "about 3 people viewing" when the true number is 2.',
  ],
};

export default approach;
