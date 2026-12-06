import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'stock-price-feed',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed fan-out, frame bandwidth, edge count and full-stream size. Aligned the core flush interval to 100 ms so it matches the 10 updates/s stream estimate, made versions (owner epoch, counter) so a core owner restarting from a 100 ms-old snapshot cannot issue versions clients would discard, and removed a delayed-feed option that relied on history the snapshot store does not keep.' },
  framing: 'This is a fan-out problem where the right answer is to throw data away on purpose. Clients need the latest value, not every value, so conflation (keep only the newest update per symbol between sends) turns an unbounded tick stream into a bounded, per-client rate. The rest is a distribution tree that keeps the core small, per-symbol versions that make ordering and reconnects safe, and back-pressure that degrades slow clients instead of the whole system.',
  assumptions: [
    'The symbol universe is small (10,000) and a conflated full-market stream is only a few MB/s, so every edge server can afford to receive all symbols.',
    'Each exchange provides sequence numbers per feed and a way to recover gaps (retransmission or snapshot).',
    'Clients are satisfied with at most 4 screen updates per second per symbol.',
    'Prices are licensed per user; the platform knows each user\'s entitlement (real-time or delayed) at connect time.',
  ],
  invariants: [
    'For each symbol, every client applies updates in increasing version order and discards anything older than what it has shown.',
    'A client always receives the latest value of each subscribed symbol eventually: conflation may skip intermediate values but never the final one.',
    'A client without a real-time entitlement never receives a real-time price.',
    'A slow client cannot slow down the stream for any other client.',
  ],
  estimates: [
    { quantity: 'Unconflated fan-out', value: '5M clients × 20 symbols × ~30 updates/s for a typical watched symbol ≈ 3B messages/s', decision: 'Impossible to deliver and pointless to read, so conflate at every hop and cap per-client output.' },
    { quantity: 'Conflated, batched client output', value: 'One frame per client every 250 ms with only changed symbols: 5M × 4 = 20M frames/s, ~600 B each ≈ 12 GB/s', decision: 'Spread across ~100-150 edge servers at ~50,000 connections each; use a compact binary encoding and send only changed fields.' },
    { quantity: 'Full conflated market stream', value: '10,000 symbols × at most 10 updates/s × ~100 B ≈ 10 MB/s', decision: 'Small enough that every relay and edge takes the whole stream; no per-symbol subscription routing upstream of the edge.' },
    { quantity: 'Snapshot of all symbols', value: '10,000 × ~100 B ≈ 1 MB', decision: 'An edge or relay that reconnects can resync the whole market in one message, so recovery does not need replay.' },
  ],
  approaches: [
    {
      id: 'conflating-relay-tree',
      name: 'Sequenced core, regional relay tree, per-client conflation at the edge',
      stance: 'recommended',
      summary: 'Redundant feed handlers normalize exchange data into a price core where each symbol has a single writer and a monotonic version. The core publishes a conflated full-market stream to relays in each region, which feed edge servers holding a last-value table for every symbol. Edges hold client WebSockets, send a snapshot on subscribe, then batched changes at most every 250 ms per client.',
      sketch: {
        caption: 'Exchange feeds flow through redundant handlers into a sequenced price core, then through regional relays to edge servers that conflate per client and push over WebSockets.',
        nodes: [
          { id: 'feeds', label: 'Exchanges', kind: 'external', col: 0, row: 1 },
          { id: 'handlers', label: 'Feed handlers', kind: 'worker', col: 1, row: 1, note: 'A/B pairs' },
          { id: 'core', label: 'Price core', kind: 'service', col: 2, row: 1, accent: true, note: 'version per symbol' },
          { id: 'snap', label: 'Snapshot store', kind: 'cache', col: 2, row: 3 },
          { id: 'relays', label: 'Regional relays', kind: 'service', col: 3, row: 1 },
          { id: 'edge', label: 'Edge servers', kind: 'edge', col: 4, row: 1, accent: true, note: 'last-value table' },
          { id: 'clients', label: 'Clients', kind: 'client', col: 5, row: 1 },
          { id: 'rule', label: '≤ 4 frames/s\nper client', kind: 'note', col: 5, row: 2 },
        ],
        edges: [
          { from: 'feeds', to: 'handlers', label: 'multicast', step: 1 },
          { from: 'handlers', to: 'core', label: 'normalized', step: 2 },
          { from: 'core', to: 'snap', label: 'latest values', style: 'async', step: 3 },
          { from: 'core', to: 'relays', label: 'conflated', style: 'async', step: 4 },
          { from: 'relays', to: 'edge', label: 'full market', style: 'async', step: 5 },
          { from: 'edge', to: 'clients', label: 'WebSocket', step: 6 },
          { from: 'relays', to: 'snap', label: 'resync', style: 'read', bend: 0.5 },
        ],
      },
      flow: [
        { title: 'Receive exchange feeds on redundant handlers', detail: 'Each feed is consumed by an active and a standby handler (often on separate A and B lines). Handlers dedupe by exchange sequence number, detect gaps, and request retransmission or a snapshot when a gap appears.' },
        { title: 'Normalize into the price core', detail: 'Handlers translate exchange formats into one event type (symbol, price, size, bid, ask, exchange time, source sequence). The core is sharded by symbol; each symbol has exactly one owner, which applies the event to its last-value state and assigns a monotonic version.' },
        { title: 'Persist latest values', detail: 'The core writes each symbol\'s latest value and version to a replicated snapshot store, at most every 100 ms per symbol. This is used for relay and edge resync and for cold starts, not as a full history.' },
        { title: 'Publish a conflated stream', detail: 'Each core shard keeps a dirty set of symbols changed since the last flush and emits the current value of each dirty symbol every 100 ms. A symbol updating 2,000 times a second becomes at most 10 messages a second, while a quiet symbol is sent when it changes.' },
        { title: 'Relays fan out within a region', detail: 'One or two tiers of relays per region receive the full conflated stream over persistent links and forward it to the edge servers in that region. Crossing an ocean happens once per relay, not once per client.' },
        { title: 'Edges conflate per client and push', detail: 'Each edge server applies incoming updates to its in-memory last-value table (only if the version is newer). On subscribe it sends a snapshot of the requested symbols with versions. Every 250 ms it sends each client one frame with the symbols in that client\'s subscription that changed since its last frame. If no update for a symbol arrives within a threshold during market hours, it sends a stale flag.' },
      ],
      components: [
        { name: 'Ordering', choice: 'Single writer per symbol in the core, monotonic version carried end to end', why: 'Every hop and the client can discard older updates with one comparison, which makes duplicates, failover and reconnects safe. The version is (owner epoch, counter): a shard owner that takes over after a crash gets a higher epoch, so its versions beat anything the old owner emitted, even values newer than the last snapshot.' },
        { name: 'Conflation', choice: 'Dirty set plus latest value, flushed on a timer, at the core and again per client at the edge', why: 'Bounds output rate regardless of input bursts and naturally sheds load: a slower flush means fewer messages, never a growing queue.' },
        { name: 'Distribution', choice: 'Tree of regional relays, each edge receiving the full market stream', why: 'The stream is ~10 MB/s, so full replication is cheaper and simpler than tracking per-symbol interest upstream.' },
        { name: 'Client transport', choice: 'WebSocket with a compact binary frame, heartbeat every 5 s', why: 'Server push with low overhead; heartbeats let both sides detect dead connections and show stale state.' },
        { name: 'Entitlements', choice: 'Separate real-time and delayed streams, each with its own last-value table at the edge, chosen per connection from signed token claims', why: 'The edge is the last component the platform controls before data leaves, so enforcement there cannot be bypassed by a client.' },
      ],
      failures: [
        { scenario: 'Active feed handler crashes', response: 'The standby, already consuming the same feed, is promoted within a second. Events it forwards may overlap what the active sent; the core drops anything not newer by exchange sequence. If the standby has a gap, it recovers it from the exchange. Clients may see a pause of up to a second, then normal updates.' },
        { scenario: 'Link between the core and a region drops (partial failure between two hops)', response: 'Edges notice missing heartbeats from relays within 2 seconds and mark symbols stale to clients. When the link returns, the relay pulls a 1 MB full snapshot from the snapshot store, forwards it, and edges apply only newer versions before the live stream resumes.' },
        { scenario: 'Slow client on a weak mobile connection', response: 'The edge keeps a dirty set per client, not a queue, so a client that cannot keep up simply gets fewer, fresher frames. If its socket stays unwritable for 10 seconds the edge closes it, and the client reconnects and receives a snapshot.' },
        { scenario: 'Edge server dies and 50,000 clients reconnect at once (overload)', response: 'Clients reconnect with jittered exponential backoff; the load balancer spreads them across edges with connection slow-start. Snapshots come from the edge\'s own memory, so the reconnect storm never reaches the core.' },
        { scenario: 'Market open burst of 500,000 updates/s', response: 'Core shards each handle their slice of symbols; per-update work is an O(1) state update, so even the hottest symbol at 2,000/s is cheap. Conflation keeps everything downstream at its usual rate.' },
      ],
      winsWhen: 'The symbol universe is small enough to replicate everywhere, clients want the latest value rather than every tick, and audiences are spread across regions.',
      costs: 'Clients never see every trade, so this cannot feed anything that needs the full tape. Each edge processes the whole market even if its clients watch a few hundred symbols. Running relays in several regions is real operational work.',
    },
    {
      id: 'topic-pubsub',
      name: 'Per-symbol topics with interest-based routing',
      stance: 'alternative',
      summary: 'Treat each symbol as a pub/sub topic. Edges subscribe upstream only to symbols their clients watch, and brokers route each update only to interested edges.',
      flow: [
        { title: 'Client subscribes', detail: 'The edge adds the client to the symbol locally and, if this is the first local subscriber, subscribes upstream.' },
        { title: 'Broker routes by topic', detail: 'Updates for a symbol go only to edges with an interest in it.' },
        { title: 'Edge pushes to clients', detail: 'Same per-client conflation and snapshot handling as the recommended design.' },
      ],
      components: [
        { name: 'Broker mesh', choice: 'Topic-based brokers with subscription propagation', why: 'Bandwidth to each edge is proportional to what its clients watch rather than to the whole market.' },
      ],
      failures: [
        { scenario: 'Subscription churn during the open', response: 'Edges batch and debounce upstream subscribe and unsubscribe calls; a lost unsubscribe only wastes bandwidth.' },
        { scenario: 'First subscriber to a cold symbol', response: 'The edge must fetch a snapshot from the core before streaming, adding latency to that first view.' },
      ],
      winsWhen: 'The universe is huge (hundreds of thousands of option contracts or trading pairs) so the full stream is too large to send to every edge.',
      costs: 'Interest tracking across the tree, cold-symbol latency, and more complex failure handling when a broker loses its subscription state.',
    },
    {
      id: 'cdn-polling',
      name: 'Short-interval polling through a CDN',
      stance: 'alternative',
      summary: 'Clients poll a snapshot endpoint for their symbols every 1-2 seconds; responses are cached at the CDN for one second per symbol group.',
      flow: [
        { title: 'Client polls', detail: 'GET /quotes?symbols=... every 1-2 seconds while the screen is visible.' },
        { title: 'CDN answers most requests', detail: 'With a 1-second TTL on popular groups, the origin sees roughly one request per group per second per CDN location.' },
      ],
      components: [
        { name: 'CDN', choice: 'Short TTL caching keyed by normalized symbol list', why: 'No connection state anywhere, and existing HTTP infrastructure absorbs the load.' },
      ],
      failures: [
        { scenario: 'Watchlists are all different', response: 'Cache keys fragment; poll per symbol instead of per list, which raises request count.' },
      ],
      winsWhen: 'Delayed quotes, embedded widgets or low-traffic pages where a second or two of latency is fine and connection management is not worth it.',
      costs: 'Higher and less predictable latency, wasted requests when nothing changed, and battery cost on phones.',
    },
  ],
  followUpNotes: [
    'At most one value per frame, at most 4 frames a second, so roughly 4 updates per second for that symbol, always the latest one. Explain the dirty-set mechanism at the core (100 ms) and per client at the edge (250 ms), and why it never builds a queue. Mention that the final value before a quiet period is always delivered because a dirty symbol is always flushed.',
    'Subscribe with the symbol list; the edge replies with a snapshot carrying per-symbol versions from its last-value table, then streams deltas. The client applies an update only if its version is higher than the one shown. On reconnect the same thing happens; there is nothing to replay because only the latest value matters. Mention stale indicators while disconnected.',
    'A tree: the core sends one conflated stream per region to relays, relays to edges, edges to clients. Show the math (10 MB/s full market per edge, ~50,000 connections per edge, ~100-150 edges) and why sending the full market to every edge beats per-symbol routing at this universe size.',
    'Hot standby on the same feed, promotion within a second, dedupe by exchange sequence in the core, gap recovery from the exchange. Clients see a brief pause, never a backwards step, because versions only increase. If the pause exceeds the stale threshold, they see a stale flag.',
    'Produce a delayed stream in the core by holding conflated updates in a 15-minute buffer and publish it as a separate stream. Edges keep a separate last-value table for it, and pick the stream (and the table used for snapshots) per connection from signed entitlement claims and never sends real-time data on a delayed connection. Do not filter on the client, and log entitlement decisions for exchange reporting.',
  ],
  pitfalls: [
    'Pushing every tick to every client and then trying to scale the brokers, instead of conflating.',
    'Using an unbounded per-client queue, so one slow phone grows memory until the edge falls over.',
    'Forgetting versions, so a reconnect or failover can show a price going backwards.',
    'Fetching snapshots from the core on every reconnect, which turns an edge failure into a core outage.',
  ],
};

export default approach;
