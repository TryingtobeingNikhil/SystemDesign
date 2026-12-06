import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'rate-limiter',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified the GCRA math (burst count, Retry-After, remaining), shard and memory estimates, and the deny cache against the 50k/s key. Fixed the cross-region share and store-outage fallback, which could reject keys under their limit (forbidden by the prompt): an exhausted share now keeps admitting while an async top-up runs, and the fallback bucket never drops below the burst size.' },
  framing: 'The algorithm is the easy part; the question is really about where the counter lives. A limit that applies to a key across 300 servers needs shared state, but shared state costs a network hop, can fail, and can be overwhelmed by the very client you are trying to limit. Strong answers pick an algorithm with a tiny per-key state, keep the shared check inside one region, protect the store from hot keys, and decide deliberately what happens when the store is unavailable.',
  assumptions: [
    'Gateways and a regional in-memory store sit in the same region with sub-millisecond round trips; cross-region round trips are 60-150 ms.',
    'Most keys are used from one region at a time; keys active in several regions at once are a small minority.',
    'Losing limiter state (a store node restarts empty) is acceptable: it causes a brief burst of over-admission, not an outage.',
    'Limits protect capacity and fairness. They are not a billing record, so approximate enforcement within about 10% is fine.',
  ],
  invariants: [
    'Within a region, a key is never admitted faster than its rate plus its burst allowance while the store is healthy (enforced by the atomic check on the store).',
    'A key that is under its limit is not rejected because of limiter bookkeeping: on fail-open groups, uncertainty (store errors, an exhausted regional share) resolves toward admitting, accepting brief over-admission instead.',
    'Every rejection carries a Retry-After that is accurate to the bucket state, so well-behaved clients back off correctly instead of retrying blindly.',
    'Endpoints marked fail-closed (for example, sending SMS or password attempts) never admit requests without a successful limiter check.',
  ],
  estimates: [
    { quantity: 'Limiter operations', value: '2M requests/s ≈ 700k checks/s per region if every request checks the store', decision: 'Use a dedicated in-memory store sharded by key hash, about 10-12 shards per region at ~100k ops/s each with headroom. If that cost is too high, switch to local buckets with leased batches (the alternative).' },
    { quantity: 'State size', value: '50k active keys × 5 endpoint groups × ~64 B ≈ 16 MB; all 5M keys would still be ~1.6 GB', decision: 'Memory is not a constraint. Keep entries with a TTL and skip persistence: a restart only resets buckets.' },
    { quantity: 'One abusive key', value: '50k requests/s on one key lands on one shard, about half its capacity', decision: 'Gateways must cache denials locally until the Retry-After time so a rejected key stops generating store traffic.' },
    { quantity: 'Latency budget', value: '2 ms p99 versus 0.3-0.5 ms in-region round trip and 60-150 ms cross-region', decision: 'The per-request check must stay in-region. Cross-region coordination happens asynchronously by splitting each key\'s budget between regions.' },
  ],
  approaches: [
    {
      id: 'regional-gcra-store',
      name: 'Atomic token bucket (GCRA) in a regional store, with a local deny cache',
      stance: 'recommended',
      summary: 'Each gateway runs one atomic script per request against a regional in-memory store that holds a single timestamp per key and endpoint group (the generic cell rate algorithm, a token bucket in disguise). Denials are cached locally until their retry time. Keys active in several regions get a share of their limit per region, rebalanced every few seconds.',
      sketch: {
        caption: 'Gateways check a local deny cache, then run an atomic bucket update on a regional store before forwarding or rejecting; a rebalancer splits budgets for keys active in several regions.',
        nodes: [
          { id: 'client', label: 'API client', kind: 'client', col: 0, row: 1 },
          { id: 'gw', label: 'Gateway', kind: 'edge', col: 2, row: 1, note: '300 nodes' },
          { id: 'config', label: 'Limits config', kind: 'service', col: 2, row: 0 },
          { id: 'deny', label: 'Deny cache', kind: 'cache', col: 1, row: 2, note: 'in-process' },
          { id: 'store', label: 'Bucket store', kind: 'store', col: 3, row: 2, accent: true, note: 'per region, key → TAT' },
          { id: 'api', label: 'Backend API', kind: 'service', col: 4, row: 1 },
          { id: 'rebal', label: 'Budget rebalancer', kind: 'worker', col: 4, row: 3 },
          { id: 'regions', label: 'Other regions', kind: 'external', col: 5, row: 2 },
        ],
        edges: [
          { from: 'client', to: 'gw', label: 'request + key', step: 1, bend: 0.8 },
          { from: 'gw', to: 'deny', label: 'denied?', style: 'read', step: 2 },
          { from: 'gw', to: 'store', label: 'atomic check', step: 3 },
          { from: 'gw', to: 'api', label: 'allowed', step: 4 },
          { from: 'gw', to: 'client', label: '429 Retry-After', step: 4, bend: 1.4 },
          { from: 'config', to: 'gw', label: 'push limits', style: 'async', step: 5 },
          { from: 'store', to: 'rebal', label: 'usage', style: 'async', step: 6 },
          { from: 'rebal', to: 'regions', label: 'share budgets', style: 'async', step: 6 },
        ],
      },
      flow: [
        { title: 'Request arrives at a gateway', detail: 'The gateway authenticates the API key and maps the route to an endpoint group. The key\'s plan and limits come from an in-memory config snapshot, so no lookup is needed on the request path.' },
        { title: 'Check the local deny cache', detail: 'If this key and group were rejected recently, the gateway holds a "denied until T" entry. Requests before T are rejected immediately with the remaining wait as Retry-After, without touching the store.' },
        { title: 'Atomic bucket update in the regional store', detail: 'The gateway runs one script on the shard that owns hash(key, group). The script stores a theoretical arrival time (TAT) per key. With interval I = 1/rate and burst allowance B = I × (burst - 1), it reads the store\'s own clock as now, sets TAT = max(TAT, now), and admits if TAT - now ≤ B, writing TAT + I with a TTL. On rejection it returns the wait time TAT - B - now. Using the store\'s clock avoids skew between gateways.' },
        { title: 'Forward or reject', detail: 'Admitted requests go to the backend with RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset headers (remaining is derived from B minus TAT - now). Rejected requests get 429 with Retry-After, and the gateway caches the denial until that time.' },
        { title: 'Limit changes are pushed', detail: 'Plan changes are written to a config service that pushes snapshots to gateways (or gateways poll every 30 seconds). Since the bucket stores only a timestamp, a new rate applies on the next request without migrating state.' },
        { title: 'Cross-region budgets', detail: 'A rebalancer reads per-region request rates for keys seen in more than one region and assigns each region a share of the limit proportional to its recent traffic plus headroom (shares may sum to 110%), pushed as a per-region multiplier. Keys seen in one region keep the full limit there. A region that exhausts its share does not start rejecting: it keeps admitting up to the full key limit and sends the rebalancer one top-up request (at most one per key per second, never per request), which moves unused share from the other regions or confirms the key is over its global limit.' },
      ],
      components: [
        { name: 'Algorithm', choice: 'Token bucket implemented as GCRA (one timestamp per key)', why: 'Allows bursts up to a set size while holding the long-run rate, has no boundary spikes like fixed windows, and needs one 8-byte value per key, updated in a single atomic step.' },
        { name: 'Shared state', choice: 'Regional in-memory store, sharded by hash of key and group, replicated asynchronously', why: 'Sub-millisecond atomic scripts at hundreds of thousands of ops per shard. Durability is unnecessary because losing a bucket only resets it.' },
        { name: 'Hot-key protection', choice: 'Per-gateway deny cache keyed by key and group, expiring at Retry-After', why: 'An over-limit client is exactly the one sending the most traffic; caching its denial turns 50k store ops/s into a handful per gateway.' },
        { name: 'Failure policy', choice: 'Per endpoint group: fail-open with a local fallback bucket, or fail-closed', why: 'For capacity protection, rejecting everyone because the limiter broke is worse than brief over-admission. For abuse-sensitive endpoints (SMS, login), letting traffic through unchecked costs real money or security.' },
        { name: 'Client contract', choice: '429 with Retry-After plus RateLimit-* headers on every response', why: 'Clients can pace themselves before hitting the limit, and a precise Retry-After stops synchronized retry storms.' },
      ],
      failures: [
        { scenario: 'The store shard for a key is unreachable or slow (over 1 ms)', response: 'Fail-open groups fall back to a local bucket per gateway sized to the key\'s limit divided by the number of gateways in the region, times a slack factor of 2-3 and never below the key\'s burst size. That errs toward over-admission (a client on one gateway still gets its full burst) while roughly holding the limit until the shard returns. Fail-closed groups return 503 with Retry-After. A circuit breaker stops gateways from waiting on a dead shard.' },
        { scenario: 'The script runs and consumes a token, but the gateway times out before reading the reply', response: 'The gateway treats the request as admitted (fail-open) or rejected (fail-closed) per policy. At worst the key is charged for one request it was not served, which is within the tolerance.' },
        { scenario: 'A store shard fails over to a replica that missed recent writes', response: 'Buckets on that shard briefly look fuller than they are, so keys get up to one extra burst. Acceptable and self-correcting within a second or two.' },
        { scenario: 'One key sends 50k requests per second', response: 'After the first rejection, each gateway answers from its deny cache until Retry-After. The shard sees roughly one check per gateway per retry interval instead of 50k per second.' },
        { scenario: 'A key moves its traffic from one region to another suddenly', response: 'The new region exhausts its share within a second. Instead of rejecting, it admits up to the full key limit while its top-up request is in flight (one cross-region round trip, 60-150 ms) and the next rebalance settles the split. The cost is brief over-admission bounded by about one round trip of traffic, which fits the 10% tolerance; a wrongful rejection would not.' },
      ],
      winsWhen: 'You need limits that hold across many gateways within a region, the store can be co-located with gateways, and an extra sub-millisecond hop per request fits the latency budget.',
      costs: 'A store tier sized for one operation per request, a per-request network hop, a failure mode to design for, and cross-region limits that are approximate during traffic shifts.',
    },
    {
      id: 'leased-token-batches',
      name: 'Local buckets with leased token batches',
      stance: 'alternative',
      summary: 'Each gateway keeps a local bucket per active key and takes tokens from the shared store in batches (for example 10% of the key\'s per-second limit at a time). Requests are admitted locally; the store sees one operation per batch rather than per request.',
      flow: [
        { title: 'Admit locally', detail: 'If the gateway\'s local bucket for the key has tokens, it admits and decrements in memory.' },
        { title: 'Lease more tokens', detail: 'When the local balance runs low, the gateway atomically takes a batch from the key\'s shared bucket. If the shared bucket is empty, it starts rejecting.' },
        { title: 'Return unused tokens', detail: 'Leases expire after a second, so tokens stranded on a gateway that stopped seeing the key are effectively returned.' },
      ],
      components: [
        { name: 'Batch size', choice: 'Adaptive: larger for busy keys, a single token for keys with tiny limits', why: 'Large batches cut store traffic but strand tokens on idle gateways, causing early rejections for low-limit keys.' },
      ],
      failures: [
        { scenario: 'Shared store unavailable', response: 'Gateways keep spending their current leases, then fall back to a local per-gateway limit.' },
        { scenario: 'Traffic spread thinly across many gateways', response: 'Each holds a partial batch, so the key can be rejected while tokens sit unused elsewhere; shrink batches for such keys.' },
      ],
      winsWhen: 'Request volume per key is high enough that one store operation per request is too expensive, or the store is farther away than the latency budget allows.',
      costs: 'Less precise: limits can be exceeded by up to one batch per gateway, and low-limit keys can be rejected early because tokens are stranded. More logic lives in every gateway.',
    },
    {
      id: 'sliding-window-log',
      name: 'Sliding-window log for exact limits',
      stance: 'alternative',
      summary: 'Store the timestamp of every admitted request for a key in a sorted set and count entries within the last window before admitting. Exact, with no burst approximation, but memory grows with the limit.',
      flow: [
        { title: 'Trim and count', detail: 'Atomically remove timestamps older than the window and count what remains.' },
        { title: 'Admit and record', detail: 'If the count is under the limit, add the current timestamp; otherwise reject with Retry-After equal to when the oldest entry leaves the window.' },
      ],
      components: [
        { name: 'Storage', choice: 'Sorted set per key with a TTL equal to the window', why: 'Exact counts within any window, at the cost of one entry per admitted request.' },
      ],
      failures: [
        { scenario: 'High-limit keys', response: 'A limit of 10,000 per minute means 10,000 entries per key; use this only for low-limit, high-value actions.' },
      ],
      winsWhen: 'Limits are small and must be exact, such as 5 password attempts per 15 minutes or 3 SMS codes per hour per phone number.',
      costs: 'Memory and CPU scale with the limit itself, so it does not fit high-rate API limits.',
    },
  ],
  followUpNotes: [
    'Compare fixed window (a client can send 2× the limit across a window boundary), sliding window log (exact, memory per request), sliding window counter (two counters with weighting, small and close), and token bucket (explicit burst control). Strong answers state the stored bytes per key for their choice and show the update is one atomic operation, not read-then-write from the gateway.',
    'It depends on what the limit protects. Capacity limits fail open with a conservative local fallback bucket per gateway, so the API keeps working; abuse or cost limits (SMS, login, expensive exports) fail closed. Add a circuit breaker so gateways do not spend their latency budget waiting on a dead store, and alert on the fallback being active.',
    'The key maps to one shard, so its traffic concentrates there. Protect it with a local deny cache that honours Retry-After, so once the key is over its limit most requests never reach the store. Optionally, put blatant abusers on a gateway-level block list. Mention that sharding by key cannot spread a single key, which is why caching the decision matters.',
    'Do not coordinate per request across regions. Split the key\'s limit into per-region shares based on recent traffic, rebalanced every few seconds, with headroom. When a region runs out of its share it keeps admitting and asks for a top-up asynchronously, so shifts cause brief over-admission rather than wrongful rejection. A key used in one region simply gets the full limit there.',
    'A monthly billed quota must be exact and durable, unlike a per-second limit. Record each admitted call as a usage event with a request id to a durable log, aggregate with deduplication for billing, and enforce the quota from a periodically refreshed usage total with a small soft overage, or reserve quota in chunks. The per-second limiter stays in memory and approximate.',
  ],
  pitfalls: [
    'Reading the counter on the gateway and writing it back in a second call, which lets concurrent requests on 300 gateways all pass the check.',
    'Choosing a fixed one-second window without noticing that bursts at the boundary double the effective rate.',
    'Making the per-request check cross regions, which blows the 2 ms budget by two orders of magnitude.',
    'Never deciding what happens when the limiter store is down, so a limiter outage becomes a full API outage.',
  ],
};

export default approach;
