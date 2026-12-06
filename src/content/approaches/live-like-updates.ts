import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'live-like-updates',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent). The own-like invariant relied on knowing which server version includes the like, which the async counter cannot tell the client, so it is now an explicit local floor with a bounded timeout. Closed a subscribe race (register upstream before reading the snapshot) and corrected the push-versus-poll crossover, whose formula cancelled out to nothing.' },
  framing: 'The count already exists; this question is about delivering a fast-changing value to a fast-changing audience. It tests coalescing (send the latest value, not every change), subscription management that absorbs scroll churn close to the client, versioning so stale values never win, and knowing when polling is simpler than push.',
  assumptions: [
    'Clients hold a persistent connection to one of about 500 connection servers (100,000 clients each).',
    'The like counter emits (post ID, count, version) after each aggregation batch, where version increases per post.',
    'Most posts on screen change rarely; a small number of viral posts change constantly.',
    'Missing an intermediate value is fine; showing a stale value for more than a couple of seconds is not.',
  ],
  invariants: [
    'Each post\'s displayed count only moves to a value with a higher version than the one shown.',
    'A post receives updates on a connection only while that client is subscribed to it.',
    'Any post sends at most one update per second to any client, however fast its count changes.',
    'The viewer\'s own like is applied locally as a floor (an unlike as a ceiling) that server updates cannot undo until the server count reaches it or a timeout longer than the normal counting lag passes.',
  ],
  estimates: [
    { quantity: 'Subscription churn', value: '50M clients × 1 change per 5 s = 10M sub/unsub ops/s', decision: 'Absorb churn on each connection server: only the first local subscriber to a post registers it upstream and only the last leaving (after a linger) deregisters, so global registry traffic is a small fraction.' },
    { quantity: 'Viral post without coalescing', value: '50,000 changes/s × (say) 1M watchers = 50 billion messages/s', decision: 'Coalesce per post to at most one update per second before fan-out: 1M messages/s for that post, spread across connection servers.' },
    { quantity: 'Dispatch per update', value: 'One message per connection server that subscribes (at most ~500)', decision: 'Route by server, not by client; servers fan out locally from an in-memory post → connections map.' },
  ],
  approaches: [
    {
      id: 'coalesce-and-route',
      name: 'Per-post coalescing with server-level subscriptions',
      stance: 'recommended',
      summary: 'Count changes go to a coalescer partitioned by post that emits the latest count at most once per second. A router sends each update to the connection servers that have a subscriber for the post. Clients subscribe to visible posts, get a snapshot on subscribe, and apply updates only when the version is newer.',
      sketch: {
        caption: 'The like counter feeds a per-post coalescer that emits at most one update per second; a router finds subscribed connection servers, which push versioned counts to visible clients and fetch a snapshot when a client subscribes.',
        nodes: [
          { id: 'counter', label: 'Like counter', kind: 'service', col: 0, row: 1 },
          { id: 'coalescer', label: 'Coalescer', kind: 'worker', col: 1, row: 1, accent: true, note: '≤ 1 update/s per post' },
          { id: 'router', label: 'Update router', kind: 'service', col: 2, row: 1 },
          { id: 'registry', label: 'Subscription map', kind: 'cache', col: 3, row: 0, note: 'post → servers' },
          { id: 'servers', label: 'Connection servers', kind: 'edge', col: 3, row: 1, accent: true, note: 'local post → clients' },
          { id: 'clients', label: 'Clients', kind: 'client', col: 5, row: 1, note: 'visible posts' },
          { id: 'snapshot', label: 'Count cache', kind: 'cache', col: 3, row: 3 },
        ],
        edges: [
          { from: 'counter', to: 'coalescer', label: 'count changes', style: 'async', step: 1 },
          { from: 'coalescer', to: 'router', label: 'latest only', style: 'async', step: 2 },
          { from: 'router', to: 'registry', label: 'which servers?', style: 'read', step: 3 },
          { from: 'router', to: 'servers', label: 'update', style: 'async', step: 3 },
          { from: 'servers', to: 'clients', label: 'push if newer', step: 4 },
          { from: 'servers', to: 'registry', label: 'first sub / last', step: 5 },
          { from: 'servers', to: 'snapshot', label: 'snapshot', style: 'read', step: 6 },
        ],
      },
      flow: [
        { title: 'Count changes arrive', detail: 'The like counter publishes (post ID, count, version) to a stream partitioned by post ID each time a batch is applied.' },
        { title: 'Coalesce per post', detail: 'Coalescer workers own partitions of posts. For each post they keep only the latest (count, version) and emit it at most once per second, or immediately if the post has not changed in the last second (so slow posts feel instant). A viral post becomes one update per second.' },
        { title: 'Route to subscribed servers', detail: 'The router looks up which connection servers have at least one subscriber for the post in the subscription map (post → set of servers), and sends the update to each. Posts with no subscribers are dropped here, which is most posts.' },
        { title: 'Local fan-out', detail: 'Each connection server looks up its in-memory map of post → local connections and writes the update to each. Updates for several posts are batched into one frame per connection per second. The client applies an update only if its version is higher than what it shows. For a post the viewer just liked, it shows the larger of the server count and the count at the tap plus one, until the server count reaches that floor or about 30 seconds pass (an unlike works the same way with a ceiling). The counter is asynchronous, so the client cannot know which version includes its like; the floor is what keeps a stale update from undoing it.' },
        { title: 'Subscribe as the user scrolls', detail: 'The client watches which posts are visible (debounced by about 500 ms so a fast fling does not subscribe to everything it passes) and sends subscribe and unsubscribe messages. The connection server updates its local map; only the first local subscriber for a post adds the server to the global map (waiting for that write to succeed before step 6), and only the last one leaving removes it, after a 30-second linger.' },
        { title: 'Snapshot on subscribe', detail: 'On subscribe, the server returns the current (count, version) from a count cache (shared with the regular read path), so the client is correct immediately and subsequent pushes are deltas in time, not in value. Because the server registered upstream before reading the snapshot, any change after the snapshot reaches it as a push, and the version check discards a push older than the snapshot.' },
      ],
      components: [
        { name: 'Coalescer', choice: 'Partitioned by post ID, latest-value-wins with a one-second flush', why: 'Turns an unbounded change rate into a bounded update rate per post, which bounds every later stage.' },
        { name: 'Subscription map', choice: 'Post → set of connection servers, updated only on first join and last leave per server', why: 'Global state tracks servers, not clients, so 10M client subscription changes per second become a small number of map updates.' },
        { name: 'Versioned values', choice: 'Each update carries the counter\'s per-post version; clients keep the highest seen', why: 'Updates can arrive out of order (snapshot versus push, reconnects, retries). Comparing versions is simpler and safer than relying on delivery order.' },
        { name: 'Client visibility tracking', choice: 'Visibility observer with debounce, unsubscribe on background', why: 'Subscriptions match what the user can actually see, which saves battery and server work.' },
      ],
      failures: [
        { scenario: 'A connection server with 200,000 clients restarts', response: 'Clients reconnect with jittered backoff to other servers, resubscribe to visible posts and receive snapshots from the count cache. The restarted server\'s entries in the subscription map expire by TTL or are removed when membership notices it left. Load lands on the count cache (one read per subscription), which is cheap and can be served from local caches.' },
        { scenario: 'Router sends an update to a server that just lost its last subscriber', response: 'The server finds no local connections and drops it. The linger window makes this common and harmless.' },
        { scenario: 'A viral post: 50,000 changes per second and 1 million watchers', response: 'The coalescer emits one update per second, the router sends it to about 500 servers, each fans out to its share of watchers in one batched frame. Load is about 1M small frames per second for that post across the whole fleet.' },
        { scenario: 'Coalescer partition crashes', response: 'Another worker takes over the partition and continues from the stream; the first emitted value for each post is the latest count. Clients may miss one or two seconds of updates, then catch up because every update carries the full count, not a delta.' },
      ],
      winsWhen: 'Clients already hold persistent connections and a meaningful share of on-screen posts change every few seconds.',
      costs: 'Stateful connection servers and a subscription map to maintain, extra moving parts compared with polling, and updates that are intentionally delayed by up to a second.',
    },
    {
      id: 'batched-polling',
      name: 'Batched polling of visible posts',
      stance: 'alternative',
      summary: 'Every few seconds, the client asks for current counts of the posts on screen in one request. Responses are served from a count cache with a one-second TTL and can be cached at the edge per post.',
      flow: [
        { title: 'Poll', detail: 'Every 5 seconds (and immediately when new posts come into view) the client sends one request with the visible post IDs.' },
        { title: 'Serve from cache', detail: 'The API answers from the count cache. No subscription state exists anywhere.' },
      ],
      components: [
        { name: 'Count cache', choice: 'Short TTL cache shared with the normal read path', why: 'Absorbs the polling load and is already needed to render counts.' },
      ],
      failures: [
        { scenario: '50M clients polling every 5 seconds', response: '10M requests per second, most returning unchanged counts. Mitigate with conditional responses (only changed posts) and longer intervals when the app is idle.' },
      ],
      winsWhen: 'Most visible posts rarely change, latency of a few seconds is fine, or persistent connections are not available.',
      costs: 'Constant request load even when nothing changes, update latency equal to the poll interval, and more radio wake-ups on phones.',
    },
  ],
  followUpNotes: [
    'At most one per second per post, because the coalescer emits the latest value at most once a second and connection servers batch updates into one frame per connection. Show the arithmetic: 50,000 changes per second become 1 update per second per watcher.',
    'About 60 subscribe and unsubscribe messages from that client, reduced by debouncing visibility so posts that flash past are skipped. They are absorbed by the connection server\'s local map; the global map only changes when a server gains its first or loses its last subscriber for a post, and lingering avoids flapping.',
    'Keep 1,005: every update carries a per-post version from the counter, and the client ignores anything not newer than what it shows. The user\'s own like is a local floor (count at tap plus one) that holds until the server count reaches it or a timeout passes, because the async counter cannot say which version includes it. Mention that unlikes are a real decrease and still have a higher version, so they apply.',
    'Clients detect the drop, reconnect with jittered backoff spread over tens of seconds, resubscribe and read snapshots. The rest of the system sees a burst of subscribes and count-cache reads, not counter writes. Stale subscription map entries expire. Admission control on connection servers prevents a thundering herd.',
    'Compare cost per viewer per post on screen. Push costs a subscribe, an unsubscribe, a map entry and one message per actual change (capped at one a second); polling costs one request per interval whether or not anything changed, though one request covers all visible posts. If clients already hold a connection, a quiet post costs almost nothing to push. Polling wins when there is no connection to keep, or posts are on screen so briefly that the subscription bookkeeping outweighs the one or two polls it replaces. A reasonable hybrid: subscribe only to posts with recent activity (the snapshot carries a "hot" hint) and refresh others on a slow poll.',
  ],
  pitfalls: [
    'Forwarding every like event to every watcher instead of coalescing to the latest value.',
    'Tracking subscriptions per client in a global store, which turns scrolling into millions of writes per second.',
    'Sending deltas (+3) instead of absolute values with versions, so any lost or reordered message leaves the count permanently wrong.',
    'Re-designing durable like counting here, which is a different question.',
  ],
};

export default approach;
