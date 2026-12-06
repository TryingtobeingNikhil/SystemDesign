import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'url-shortener',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified estimates (4 creates/s, 400 redirects/s, 62^7 ≈ 3.5T), invariants, follow-ups and sketch. Added the missing create step (validation, insert-if-absent, ack after durable write, disabled rows never deleted) as flow step 6 with a sketch edge, added 404/410 handling, and cut the edge TTL to 30 s so disabled-list replication lag plus edge TTL stays inside the one-minute takedown window.' },
  framing: 'This is a read-path problem wearing a write-path costume. Creating aliases is easy and rare; the design is judged on how cheaply and safely you serve a hundred redirects per alias, how you keep aliases unique, and how a takedown beats your own caches.',
  assumptions: [
    'About 4 new aliases per second on average (10M / month), with peaks around 10× that.',
    'About 400 redirects per second on average, with a heavily skewed popularity curve: a small set of links takes most clicks.',
    'A mapping never changes destination once created; it can only be disabled.',
    'Redirect correctness matters more than freshness of anything except the disabled flag.',
  ],
  invariants: [
    'An alias maps to at most one destination, forever. A disabled alias is never reassigned.',
    'A disabled alias stops redirecting everywhere within the takedown window (one minute).',
    'Creating an alias either returns a working alias or an error; it never returns an alias that was not durably stored.',
  ],
  estimates: [
    { quantity: 'Aliases after 5 years', value: '~600M rows × ~500 B ≈ 300 GB', decision: 'Fits on one well-provisioned key-value cluster; shard by alias for headroom, not necessity.' },
    { quantity: 'Alias space with 7 base62 chars', value: '62⁷ ≈ 3.5 trillion', decision: 'Random aliases collide rarely enough that "insert if absent, retry on conflict" is simpler than a coordinated counter.' },
    { quantity: 'Peak redirects', value: '~4,000/s, mostly to a few thousand hot links', decision: 'A small in-memory cache absorbs most reads; the store only needs to handle misses.' },
  ],
  approaches: [
    {
      id: 'random-alias-cache',
      name: 'Random aliases, cache-fronted redirects',
      stance: 'recommended',
      summary: 'Generate a random 7-character alias and store it with a conditional insert. Serve redirects from a bounded cache in front of a key-value store, and make the disabled flag win over every cache with short TTLs plus an explicit purge.',
      sketch: {
        caption: 'The redirect path reads through a cache and checks a disabled list before answering; the create path writes a random alias with a conditional insert.',
        nodes: [
          { id: 'browser', label: 'Browser', kind: 'client', col: 0, row: 1 },
          { id: 'edge', label: 'Edge / CDN', kind: 'edge', col: 1, row: 1, note: 'caches 302s ≤ 30 s' },
          { id: 'api', label: 'Redirect + create API', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'cache', label: 'Alias cache', kind: 'cache', col: 2, row: 0, note: 'LRU, TTL 60 s' },
          { id: 'store', label: 'Alias store', kind: 'store', col: 3, row: 1, note: 'key = alias' },
          { id: 'deny', label: 'Disabled list', kind: 'cache', col: 3, row: 2 },
          { id: 'mod', label: 'Moderation tool', kind: 'client', col: 2, row: 2 },
        ],
        edges: [
          { from: 'browser', to: 'edge', label: 'GET /abc123', step: 1 },
          { from: 'edge', to: 'api', label: 'miss', step: 2 },
          { from: 'api', to: 'cache', label: 'lookup', style: 'read', step: 3 },
          { from: 'api', to: 'store', label: 'on miss', style: 'read', step: 4 },
          { from: 'api', to: 'deny', label: 'disabled?', style: 'read', bend: -0.3 },
          { from: 'mod', to: 'deny', label: 'disable', step: 5 },
          { from: 'mod', to: 'edge', label: 'purge', style: 'async', bend: 0.4 },
          { from: 'api', to: 'store', label: 'insert if absent', step: 6, bend: -3 },
        ],
      },
      flow: [
        { title: 'Visitor opens the short link', detail: 'The browser requests /abc123. The edge answers from its cache if it has a fresh 302 (cached for at most 30 seconds); otherwise it forwards to the API.' },
        { title: 'Edge miss reaches the API', detail: 'Stateless API servers handle both create and redirect. They are horizontally scaled behind the edge.' },
        { title: 'Read through the alias cache', detail: 'A bounded in-memory cache (per process or a shared cache tier) holds hot mappings with a 60-second TTL.' },
        { title: 'Fall back to the alias store', detail: 'On a miss, read the row by primary key from the key-value store, populate the cache, and answer with a 302 so browsers do not cache the redirect permanently. Before answering, check the disabled list; a disabled alias gets a 410 and an unknown alias gets a 404.' },
        { title: 'Takedown', detail: 'Moderation marks the row disabled, adds the alias to the disabled list (replicated to API servers within a few seconds and checked on every API redirect), and asks the edge to purge it. If a purge is lost, an edge copy survives at most replication lag plus the 30-second edge TTL, well inside the one-minute window. The row is never deleted.' },
        { title: 'Create an alias', detail: 'The API validates that the URL is HTTP or HTTPS, generates 7 random base62 characters, and writes the row with an insert-if-absent. On a conflict it retries with a new alias. It returns the alias only after the store acknowledges the durable write. Because disabled rows stay in the store, an insert can never take over a disabled alias.' },
      ],
      components: [
        { name: 'Alias generation', choice: '7 random base62 characters, conditional insert', why: 'No coordinator to run or fail over. Collisions are rare and detected atomically by the store, so a retry is the whole recovery story.' },
        { name: 'Alias store', choice: 'Key-value store keyed by alias', why: 'Every access is a point lookup by alias. No joins, no secondary indexes needed for the core path.' },
        { name: 'Redirect status', choice: '302 (temporary) instead of 301', why: 'Browsers cache 301s indefinitely, which would make takedowns impossible for anyone who has visited the link.' },
        { name: 'Disabled list', choice: 'Small replicated set checked on every redirect', why: 'Takedowns are rare, so the set stays tiny and fast; checking it separately means a stale mapping in a cache cannot bypass it.' },
      ],
      failures: [
        { scenario: 'A link goes viral (100× traffic on one key)', response: 'The edge and the in-process cache absorb it; the store sees roughly one read per TTL per node. Without the edge, a single cache shard could become hot, so replicate hot keys or keep a per-process cache.' },
        { scenario: 'Cache tier is down', response: 'API falls back to the store. Load shedding at the edge protects the store if a cold start coincides with a spike.' },
        { scenario: 'Purge to the edge is lost', response: 'The edge TTL (30 s) plus a few seconds of disabled-list replication caps exposure under a minute; the disabled list protects every request that reaches the API.' },
        { scenario: 'Create succeeds but the client times out', response: 'The client retries and gets a different alias. That leaks an unused row, which is harmless. If duplicates matter, accept a client request key and return the first alias for it.' },
      ],
      winsWhen: 'Write rates are modest, you want no coordination service, and aliases do not need to be sequential or guessable-resistant beyond randomness.',
      costs: 'Aliases are unordered, so you cannot range-scan by creation time without a secondary index. Each create may need a retry, and caches mean a takedown is "within a minute", not instant.',
    },
    {
      id: 'counter-ranges',
      name: 'Pre-allocated counter ranges',
      stance: 'alternative',
      summary: 'A small coordinator hands each API server a block of numeric IDs (for example 1,000 at a time). Servers encode the next number in base62 to form the alias, so inserts never collide.',
      flow: [
        { title: 'Lease a range', detail: 'On startup or when a block runs out, the server atomically increments a counter in the coordinator by the block size.' },
        { title: 'Encode locally', detail: 'Each create takes the next number from the local block and base62-encodes it.' },
        { title: 'Insert without retries', detail: 'The alias is unique by construction, so the insert does not need a conditional check (though keeping one is a cheap safety net).' },
      ],
      components: [
        { name: 'Range coordinator', choice: 'A strongly consistent counter (a database sequence or a consensus-backed key)', why: 'It is only touched once per block, so it never becomes a throughput bottleneck.' },
      ],
      failures: [
        { scenario: 'A server crashes mid-block', response: 'The unused IDs in its block are skipped forever. That is fine: the space is enormous.' },
        { scenario: 'Coordinator is unavailable', response: 'Servers keep creating until their current block runs out, which buys time to fail over.' },
      ],
      winsWhen: 'Write volume is high enough that collision retries show up in latency, or you want short aliases early on (sequential IDs stay short longer).',
      costs: 'Sequential aliases are guessable, which lets people enumerate links. Mix in a reversible shuffle or add random characters if enumeration matters.',
    },
  ],
  followUpNotes: [
    'Name the layer that absorbs it (edge cache, then an in-process cache) and why the store stays safe. Mention that a single shared cache shard can itself become a hot key, and how to spread it.',
    'Explain the order: write to the disabled list first so every API request respects it, then purge caches. State the worst-case window (list replication lag plus the edge TTL, which is why the edge TTL is 30 s rather than 60 s) and why 302 instead of 301 matters here.',
    'Compare random-with-retry against counters or pre-allocated ranges. A distributed generator needs either coordination (ranges) or collision detection (conditional writes); say which failure each one tolerates.',
    'Keep the redirect synchronous and emit the click to a log or queue asynchronously. Counts can lag and be approximate; the redirect must not wait on an analytics write.',
  ],
  pitfalls: [
    'Using a hash of the long URL as the alias and forgetting that two people shortening the same URL may need different aliases, or that truncated hashes collide.',
    'Returning 301 and then discovering takedowns do not work for repeat visitors.',
    'Designing a sharded SQL cluster for a dataset that fits on one machine, then running out of time to discuss caching and abuse.',
  ],
};

export default approach;
