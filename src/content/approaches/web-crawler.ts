import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'web-crawler',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed bandwidth, connection, lookup and big-host estimates and checked politeness under crashes. Corrected the fencing claim (epochs fence frontier writes, but web servers cannot check them, so the new owner waits out the old lease plus drift), tied lease length to the fetch timeout, softened the per-IP cap to a per-shard limit, and stated the robots.txt cache staleness in the invariant.' },
  framing: 'A crawler is a scheduler disguised as a downloader. Fetching is easy; the design is judged on the frontier: how it enforces per-host politeness while keeping throughput high, how it avoids re-fetching the same content under many URLs, and how it spends a fixed fetch budget between discovery and recrawl.',
  assumptions: [
    'Politeness is per host (per hostname). Many virtual hosts on one IP address can land on different shards, so a per-IP cap is a softer, per-shard limit layered on top, not a hard guarantee.',
    'Throughput is limited by politeness and network, not CPU: parsing 100 KB of HTML is cheap compared with waiting on remote servers.',
    'Freshness matters more for important, frequently changing pages than for the long tail, so the budget should be skewed toward them.',
    'Losing a small amount of frontier state in a crash is acceptable (URLs are rediscovered); hitting a host harder than allowed is not.',
  ],
  invariants: [
    'No host receives more than its allowed rate (default 1 request/s, slower if robots.txt crawl-delay or 429/503 responses ask for it), even across crashes and shard reassignment.',
    'No URL disallowed by the host\'s robots.txt, as of the cached copy (at most 24 hours old), is fetched.',
    'Each URL is owned by exactly one crawler shard at a time, so politeness state for a host lives in one place.',
  ],
  estimates: [
    { quantity: 'Bandwidth at peak', value: '1,000 pages/s × 100 KB ≈ 100 MB/s ≈ 800 Mbps', decision: 'A few machines with async I/O can do it; plan network egress and use conditional GETs (304 Not Modified) on recrawls to save bytes.' },
    { quantity: 'Open connections', value: '~1,000 concurrent at ~1 s average fetch time', decision: 'Async, event-driven fetchers rather than a thread per request. Politeness also means at least ~1,000 distinct hosts must be ready every second.' },
    { quantity: 'Link checks', value: '1,000 pages/s × 50 links = 50,000 URL lookups/s', decision: 'The seen-URL check must be in memory or batched: an in-memory Bloom filter in front of an on-disk fingerprint store, sharded by host.' },
    { quantity: 'One large host at 1 req/s', value: '10M pages takes ~116 days', decision: 'Full coverage of big sites is impossible at polite rates, so each host gets a priority-ordered budget rather than a FIFO queue.' },
  ],
  approaches: [
    {
      id: 'host-partitioned-frontier',
      name: 'Host-partitioned shards with a two-level frontier',
      stance: 'recommended',
      summary: 'Assign each host to one crawler shard by consistent hashing. Inside a shard, a priority layer chooses which URLs matter and per-host queues with a "next allowed fetch time" heap enforce politeness. Fetched pages are fingerprinted for duplicates, links are normalized and routed to the owning shard, and a recrawl scheduler re-enqueues URLs whose adaptive interval has passed.',
      sketch: {
        caption: 'The frontier releases one URL per ready host to async fetchers; pages are parsed, deduplicated and stored; new links pass the seen-URL filter back into the frontier, and a recrawl scheduler feeds due URLs.',
        nodes: [
          { id: 'sched', label: 'Recrawl scheduler', kind: 'worker', col: 0, row: 2 },
          { id: 'frontier', label: 'Frontier', kind: 'queue', col: 1, row: 1, accent: true, note: 'per-host queues' },
          { id: 'fetcher', label: 'Fetchers', kind: 'worker', col: 2, row: 1, note: 'async I/O' },
          { id: 'robots', label: 'Robots + DNS cache', kind: 'cache', col: 2, row: 0 },
          { id: 'web', label: 'Web servers', kind: 'external', col: 3, row: 0 },
          { id: 'parser', label: 'Parser + dedupe', kind: 'worker', col: 3, row: 1, accent: true },
          { id: 'store', label: 'Page store', kind: 'blob', col: 4, row: 1, note: 'compressed batches' },
          { id: 'seen', label: 'Seen-URL filter', kind: 'store', col: 2, row: 2, note: 'Bloom + disk' },
        ],
        edges: [
          { from: 'frontier', to: 'fetcher', label: 'next URL', step: 1 },
          { from: 'fetcher', to: 'robots', label: 'allowed?', style: 'read', step: 2 },
          { from: 'fetcher', to: 'web', label: 'GET page', step: 3 },
          { from: 'fetcher', to: 'parser', label: 'body', style: 'async', step: 4 },
          { from: 'parser', to: 'store', label: 'if not dup', step: 5 },
          { from: 'parser', to: 'seen', label: 'links', step: 6 },
          { from: 'seen', to: 'frontier', label: 'new URLs', style: 'async', step: 7 },
          { from: 'sched', to: 'frontier', label: 'due recrawls', style: 'async', step: 8 },
        ],
      },
      flow: [
        { title: 'Frontier releases the next ready host', detail: 'Each shard keeps a back queue per active host and a min-heap of hosts keyed by next_allowed_time. A fetcher pops a host whose time has passed, takes that host\'s highest-priority URL under a lease, and the host is not offered again until the fetch finishes and its next time is set.' },
        { title: 'Check robots.txt and DNS', detail: 'The shard caches each host\'s parsed robots.txt for 24 hours and DNS answers for their TTL. A URL disallowed by robots is dropped. If robots.txt has never been fetched, that fetch happens first and counts against the host\'s rate.' },
        { title: 'Fetch politely', detail: 'Fetch with connect and total timeouts (5 s and 30 s), a 10 MB size cap, and conditional headers (If-None-Match, If-Modified-Since) on recrawls. Afterwards set next_allowed_time = now + max(1 s, crawl-delay, a multiple of the response time); on 429 or 503, back off exponentially and honor Retry-After.' },
        { title: 'Hand the body to the parser', detail: 'Fetchers push bodies onto a bounded local queue so slow parsing never holds a connection. If the queue is full, the frontier stops releasing hosts (back-pressure).' },
        { title: 'Deduplicate and store', detail: 'Compute an exact hash of the normalized body and a 64-bit SimHash. An exact match or a SimHash within Hamming distance 3 of a stored page marks this URL as a duplicate: store only a pointer and lower its recrawl priority. New content is appended, compressed, to large batch files in object storage with URL, fetch time, status and headers.' },
        { title: 'Normalize and filter links', detail: 'Resolve relative links, lowercase scheme and host, drop fragments and default ports, sort query parameters, strip known tracking parameters, and apply per-host URL length and depth limits to avoid crawler traps. Batch links by owning shard and check each shard\'s Bloom filter and fingerprint store.' },
        { title: 'Enqueue new URLs', detail: 'Unseen URLs are added to the owning shard\'s frontier with a priority from signals such as inbound links, host importance, and depth. Per-host queues are capped; when full, the lowest-priority URLs are dropped (they can be rediscovered).' },
        { title: 'Schedule recrawls', detail: 'Each fetched URL stores next_fetch_at. If the content changed since the last fetch, its interval halves (minimum 1 hour); if not, it grows by 1.5× (maximum 60 days). The scheduler moves due URLs into the frontier, ordered by priority × staleness, within the shard\'s share of the fetch budget.' },
      ],
      components: [
        { name: 'Partitioning', choice: 'Consistent hashing of hostname to shard, with ownership held by a lease that carries an epoch', why: 'All politeness state for a host lives on one shard, so rate limits need no cross-machine coordination. The epoch fences a zombie owner\'s writes to the persisted frontier. Web servers cannot check epochs, so the fetch side relies on timing: an owner stops fetching when its lease lapses by its own clock, and a new owner waits out the old lease plus a margin for clock drift.' },
        { name: 'Frontier', choice: 'Two levels: priority front queues feeding per-host back queues, plus a next_allowed_time heap', why: 'Separates "what is important" from "what is allowed now". Fetchers never spin on a host that is cooling down, and high-priority URLs on a host go first.' },
        { name: 'Seen-URL set', choice: 'In-memory Bloom filter (~1% false positives) over an on-disk set of 64-bit URL fingerprints, per shard', why: '50,000 lookups a second cannot each hit a database. A false positive only means skipping one new URL, which is acceptable.' },
        { name: 'Near-duplicate detection', choice: 'SimHash with banded lookup tables', why: 'Exact hashes miss pages that differ only in ads or timestamps. Banding (splitting the 64 bits into blocks) finds candidates within a small Hamming distance without comparing against every page.' },
        { name: 'Page storage', choice: 'Compressed, append-only batch files in object storage, with an index of URL to (file, offset)', why: 'A billion small objects a month is expensive per request; a few large files per minute are cheap to write and efficient for the indexing team to scan.' },
      ],
      failures: [
        { scenario: 'A fetcher crashes while holding leased URLs', response: 'Leases expire after a few minutes (well beyond the 30-second fetch timeout, so a slow but live fetcher has given up before its lease can lapse) and the URLs return to their host queues. The host\'s next_allowed_time lives in the frontier, not the fetcher, so the retry still respects the rate. A fetch that completed but was not acknowledged may be repeated once, which is harmless.' },
        { scenario: 'A whole shard dies and its hosts move to another shard', response: 'The new owner acquires the hosts\' lease with a higher epoch, loads the persisted frontier, and starts each host with a fresh delay. If the old shard was only partitioned, it fails to renew its lease and stops fetching when the lease lapses by its own clock; the new owner waits out that lease plus a drift margin before its first fetch, and the epoch rejects any late frontier writes from the old shard. So a host is never served by two shards at once.' },
        { scenario: 'Discovery outpaces fetching (50,000 new links/s versus 1,000 fetches/s)', response: 'Frontier queues are capped per host and spill to disk; the lowest-priority URLs are dropped. Link routing between shards is batched and bounded, so a backlog slows parsing instead of exhausting memory.' },
        { scenario: 'robots.txt fetch times out or returns 5xx', response: 'Treat the host as fully disallowed and retry robots.txt later with backoff; if a previous copy exists, keep using it for a limited time. A 404 on robots.txt means no restrictions.' },
        { scenario: 'Crawler trap (infinite calendar or session-ID URLs)', response: 'Per-host URL budgets, maximum path depth and URL length, and detection of repeating path segments cap the damage to one host\'s budget.' },
      ],
      winsWhen: 'You crawl millions of hosts at high throughput and need strict per-host politeness with no shared rate-limiter on the hot path.',
      costs: 'Host skew makes shards uneven (a few giant hosts), cross-shard link routing adds traffic, and shard reassignment needs leases and fencing to keep politeness correct.',
    },
    {
      id: 'shared-queue-limiter',
      name: 'Shared URL queue with a central per-host rate limiter',
      stance: 'alternative',
      summary: 'Put all URLs on one partitioned work queue consumed by stateless fetchers. Before fetching, a fetcher asks a shared rate-limiter (token bucket per host in an in-memory store) for permission; if denied, it requeues the URL with a delay.',
      flow: [
        { title: 'Pop any URL', detail: 'Stateless fetchers pull from a shared queue partitioned by URL hash.' },
        { title: 'Ask the limiter', detail: 'An atomic token-bucket check per host. Granted: fetch. Denied: put the URL back with a visibility delay.' },
        { title: 'Parse and enqueue', detail: 'Same dedupe and normalization; new URLs go back to the shared queue.' },
      ],
      components: [
        { name: 'Rate limiter', choice: 'Token bucket per host in a replicated in-memory store', why: 'Keeps fetchers stateless and easy to scale; politeness is enforced in one place.' },
      ],
      failures: [
        { scenario: 'Many URLs for one big host sit in the queue', response: 'Fetchers keep popping and requeueing them, wasting work and limiter calls. Mitigate by grouping URLs by host before enqueueing, which drifts toward the recommended design.' },
        { scenario: 'Limiter unavailable', response: 'Fetchers must stop (fail closed) or risk overloading hosts; the limiter becomes a critical dependency on every fetch.' },
      ],
      winsWhen: 'The crawl is small or focused (thousands of hosts, a few million pages a day) and you want stateless workers on an existing queue and cache, with little custom frontier code.',
      costs: 'An extra network round trip per fetch, wasted pops and requeues for busy hosts, and a single dependency whose outage stops the crawl.',
    },
  ],
  followUpNotes: [
    'Be conservative: a 5xx or timeout means "do not crawl yet", a 404 means no rules. Cache parsed rules for about 24 hours, keep the last good copy for a bounded time, and count robots fetches against the host\'s rate.',
    'Explain the per-host back queues and the next_allowed_time heap, so throughput comes from many hosts in parallel rather than speed on one. Mention adaptive slowdown on 429/503, per-IP caps for shared hosting, and that big hosts get a priority-ordered budget.',
    'URL normalization and tracking-parameter stripping prevent most duplicates before fetching; rel=canonical and content fingerprints (exact hash plus SimHash) catch the rest after. Duplicates store a pointer and get recrawled rarely.',
    'An adaptive interval per URL (shrink on change, grow when unchanged, with bounds), weighted by importance, chosen under a total budget split between discovery and recrawl. Conditional GETs make unchanged recrawls cheap.',
    'Leases on URLs return them to the frontier after expiry, and because politeness timing lives in the frontier the retry is still rate-limited. For whole-shard failure, ownership leases with epochs prevent two shards from crawling the same host at once.',
  ],
  pitfalls: [
    'One global FIFO queue with "sleep one second per host" logic in the fetcher, which stalls throughput or breaks politeness once fetchers scale out.',
    'Ignoring URL normalization and traps, so the crawler spends its budget on session IDs and infinite calendars.',
    'Checking every extracted link against a remote database instead of a sharded in-memory filter, turning 50,000 lookups a second into the bottleneck.',
    'Treating a failed robots.txt fetch as permission to crawl everything.',
  ],
};

export default approach;
