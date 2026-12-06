import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'search-autocomplete',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed request rate, index size and short-prefix count (consistent) and checked the versioned switch and serve-time filter. Fixed the 5-minute blocklist guarantee, which "a few minutes" of edge and client caching could exceed, by capping cache TTLs at 3 minutes, and noted that the string table must switch with the index version.' },
  framing: 'Autocomplete is a read path with a brutal latency budget, fed by an offline aggregation job. The key move is to do the expensive work (counting, ranking, filtering) ahead of time so a request becomes one in-memory lookup by prefix, then bolt on a small fast path for freshness and a filter that can veto anything instantly. The question tests whether you separate the slow-and-thorough path from the fast-and-small one and know where each check runs.',
  assumptions: [
    'Suggestions are whole past queries ranked by a popularity score with time decay; no fuzzy matching in the first design.',
    'Only prefixes up to 20 characters are materialized; longer inputs reuse the 20-character prefix and filter locally.',
    'Trending queries are a small set (thousands at any time), so they can be held entirely in memory on every serving node.',
    'A suggestion that is a few hours stale in rank order is fine; a blocked term that is still showing is not.',
  ],
  invariants: [
    'A suggestion is returned only if it passed the eligibility threshold (at least 50 distinct users) when the index or overlay was built.',
    'Every response the suggest service builds is filtered against the current blocklist at serve time, regardless of what the index or overlay contains; edge and client copies expire within 3 minutes, so a blocked term is gone everywhere within 5.',
    'A serving node answers from exactly one complete index version at a time; it never mixes shards from two builds in one response.',
    'If the suggestion system is slow or down, the search box still works; suggestions are optional.',
  ],
  estimates: [
    { quantity: 'Suggestion request rate', value: '5B searches × 5 requests ≈ 25B/day ≈ 290k/s average, ~700k/s at peak', decision: 'Every request must be a single in-memory lookup; anything that walks a large structure or touches disk per keystroke will not fit 30 ms at this rate.' },
    { quantity: 'Precomputed index size', value: '~100M eligible queries, ~500M distinct prefixes × ~100 B (15 suggestion ids plus key) ≈ 50 GB, plus a ~3 GB string table', decision: 'Fits in memory when split into a handful of shards by hash of prefix; replicate each shard for throughput instead of using a disk-backed store.' },
    { quantity: 'Short prefixes', value: '1-3 character prefixes number only ~20k but take a large share of requests (every search starts with them)', decision: 'Cache them at the edge and in the client with a TTL of at most 3 minutes (so blocklist changes still land within 5); that removes a big slice of load from the serving tier.' },
  ],
  approaches: [
    {
      id: 'precomputed-prefix-topk',
      name: 'Precomputed top-K per prefix, plus a trending overlay',
      stance: 'recommended',
      summary: 'A daily batch job aggregates 30 days of query logs with time decay and builds a map from every prefix to its top 15 completions (10 shown, 5 spares). Serving nodes hold it in memory, sharded by prefix hash. A streaming job maintains a small overlay of trending queries that is merged in at request time, and a blocklist filter runs last on every response.',
      sketch: {
        caption: 'Requests read a precomputed prefix map, merge a small trending overlay, and pass a blocklist filter; a daily batch build and a streaming counter feed the two data sources.',
        nodes: [
          { id: 'client', label: 'Search box', kind: 'client', col: 0, row: 1, note: 'debounce + cache' },
          { id: 'edge', label: 'Edge cache', kind: 'edge', col: 1, row: 1, note: 'short prefixes' },
          { id: 'svc', label: 'Suggest service', kind: 'service', col: 2, row: 1 },
          { id: 'index', label: 'Prefix index', kind: 'cache', col: 3, row: 1, accent: true, note: 'prefix → top 15' },
          { id: 'overlay', label: 'Trending overlay', kind: 'cache', col: 2, row: 0 },
          { id: 'block', label: 'Blocklist', kind: 'cache', col: 2, row: 2 },
          { id: 'logs', label: 'Query logs', kind: 'queue', col: 5, row: 1, note: 'from search' },
          { id: 'batch', label: 'Daily builder', kind: 'worker', col: 4, row: 2, accent: true },
          { id: 'stream', label: 'Trend counter', kind: 'worker', col: 4, row: 0, note: '5 min windows' },
        ],
        edges: [
          { from: 'client', to: 'edge', label: 'GET ?q=pri', step: 1 },
          { from: 'edge', to: 'svc', label: 'miss', step: 2 },
          { from: 'svc', to: 'index', label: 'lookup', style: 'read', step: 3 },
          { from: 'svc', to: 'overlay', label: 'merge', style: 'read', step: 4 },
          { from: 'svc', to: 'block', label: 'filter', style: 'read', step: 5 },
          { from: 'logs', to: 'batch', label: '30 days', style: 'async', step: 6 },
          { from: 'batch', to: 'index', label: 'new version', style: 'async', step: 7 },
          { from: 'logs', to: 'stream', label: 'live', style: 'async', step: 8 },
          { from: 'stream', to: 'overlay', label: 'push trends', style: 'async', step: 9 },
        ],
      },
      flow: [
        { title: 'Client debounces and checks its own cache', detail: 'The search box waits about 50 ms after the last keystroke, then requests suggestions for the normalized prefix (lowercased, trimmed). It keeps recent responses, so backspacing or retyping does not hit the network, and it can filter a cached list for "pri" locally when the user types "prin" while the request is in flight.' },
        { title: 'Edge cache, then the service', detail: 'Responses are cacheable by prefix for up to 3 minutes. Short prefixes are almost always edge hits; longer ones go to a stateless suggest service.' },
        { title: 'Look up the precomputed list', detail: 'The service hashes the prefix to pick a shard and reads the top 15 suggestion ids for that exact prefix from an in-memory map, then resolves ids to strings from the shared string table. One lookup, no tree walk.' },
        { title: 'Merge the trending overlay', detail: 'Every serving node holds the current trending set (a few thousand queries with scores) in a small in-memory trie. Trending queries that match the prefix are merged with the base list by score, and the top 10 are kept.' },
        { title: 'Filter against the blocklist', detail: 'Each candidate is checked against a blocklist of exact queries and banned terms, replicated to every node and refreshed every minute. Filtering happens after merging, so neither the index nor the overlay can bypass it. Extra candidates (the index stores 15, not 10) refill the list when something is removed.' },
        { title: 'Logs feed the daily build', detail: 'Search events (normalized query, user id hash, time) flow into a durable log. The daily builder reads 30 days of it.' },
        { title: 'Build and publish a new index version', detail: 'The builder counts distinct users per query, drops anything below 50 users or on the blocklist, scores with exponential time decay, then emits for every prefix its top 15 completions. Output is written as a versioned snapshot per shard; serving nodes load the new version (shards plus the matching string table, since ids are only meaningful within one build) beside the old one and switch atomically once every shard has loaded and passed sanity checks.' },
        { title: 'Logs also feed a streaming counter', detail: 'A stream job counts queries per 5-minute window, with distinct-user estimates, and compares each query\'s rate with its rate in the daily index.' },
        { title: 'Push trends to serving nodes', detail: 'Queries whose rate is far above their baseline and that pass the same distinct-user and blocklist checks are published as the new trending overlay every few minutes, so a breaking query is suggestible within 15 minutes.' },
      ],
      components: [
        { name: 'Serving structure', choice: 'Hash map from prefix to precomputed top-K ids, in memory, sharded by prefix hash', why: 'A request is one O(1) lookup with predictable latency. Hashing the full prefix spreads load evenly; sharding by first letter would make the "s" shard far hotter than the "x" shard.' },
        { name: 'Index build', choice: 'Daily batch aggregation with time decay and a distinct-user threshold', why: 'Counting a billion distinct queries and ranking every prefix is heavy but not urgent. Doing it offline keeps the serving path trivial, and the threshold keeps rare (often personal or spammy) queries out.' },
        { name: 'Freshness path', choice: 'Streaming windowed counts producing a small overlay merged at serve time', why: 'Rebuilding a 50 GB index every few minutes is wasteful when only a few thousand queries change rank sharply. A tiny overlay gets them in within minutes.' },
        { name: 'Safety filter', choice: 'Serve-time blocklist check on every response', why: 'Removal must take minutes, and an index rebuild takes hours. A filter at the last step is the only place that sees every response.' },
        { name: 'Caching', choice: 'Client cache, edge cache by prefix with a TTL of at most 3 minutes', why: 'Short prefixes are few and hot; caching them removes a large share of traffic. The TTL plus the 1-minute blocklist refresh bounds a blocked term to about 4 minutes in any cache, inside the 5-minute target.' },
      ],
      failures: [
        { scenario: 'A bad build (a log pipeline bug halves counts or drops a day)', response: 'Before publishing, compare the new snapshot with the current one: total size, overlap of top suggestions for the most common prefixes, and the share of prefixes whose list changed. If checks fail, keep serving the old version and alert. Nodes always keep the previous version loaded for instant rollback.' },
        { scenario: 'Rollout stops halfway, with some shards loaded at the new version and some not', response: 'Nodes do not switch until a coordinator records that every shard of version N has loaded. Until then they keep answering from version N-1, so one response never mixes builds.' },
        { scenario: 'Traffic spike or a slow shard during a news event', response: 'Edge caching takes the short prefixes. If a shard is slow, the service returns whatever it has before a 25 ms deadline (overlay results alone, or an empty list) rather than queueing. Autocomplete is optional, so shedding is invisible apart from missing suggestions.' },
        { scenario: 'The streaming counter is down', response: 'The overlay stops updating and ages out after an hour; the base index keeps working. Freshness degrades, correctness and latency do not.' },
        { scenario: 'People try to push a query into suggestions with bots', response: 'Counting distinct users rather than raw searches, ignoring traffic flagged by abuse systems, and requiring a minimum per-user spread make it expensive. Trending candidates can also require a human review queue for sensitive categories.' },
      ],
      winsWhen: 'Traffic is very high, suggestions are ranked mainly by global popularity, and you can tolerate rank order that is hours old outside a small trending set.',
      costs: 'The index is rebuilt and reloaded daily, memory is spent on duplicate lists for overlapping prefixes, and personalization or attribute filters do not fit a single precomputed list per prefix.',
    },
    {
      id: 'search-engine-ngrams',
      name: 'Edge n-gram index in a search engine',
      stance: 'alternative',
      summary: 'Index each candidate query (or product title) in a search engine with edge n-gram tokens, so a prefix matches documents directly. Rank at query time with a stored popularity field plus any filters or fuzziness the engine supports.',
      flow: [
        { title: 'Index candidates', detail: 'A pipeline writes each eligible suggestion as a document with its popularity score, category and other attributes. Edge n-gram analysis turns "printer" into "p", "pr", "pri" and so on.' },
        { title: 'Query by prefix', detail: 'The service sends the prefix as a term query on the n-gram field, sorted by popularity, with optional filters such as category or region.' },
        { title: 'Update incrementally', detail: 'Score changes and new suggestions are applied as document updates, so freshness is minutes without a separate overlay.' },
      ],
      components: [
        { name: 'Search engine', choice: 'Inverted index with edge n-gram analysis and a popularity field', why: 'Gives filtering, typo tolerance and incremental updates without custom serving code.' },
      ],
      failures: [
        { scenario: 'Short prefixes match millions of documents', response: 'Sorting a huge match set per keystroke is slow; cache short prefixes or precompute them separately.' },
        { scenario: 'Indexing backlog after a big update', response: 'Suggestions get stale but keep serving; throttle bulk reindexing so it does not starve queries.' },
      ],
      winsWhen: 'The corpus is items rather than past queries (products, places, contacts), traffic is thousands of requests per second rather than hundreds of thousands, and you need filters, fuzzy matching or per-tenant indexes.',
      costs: 'Query-time ranking over large match sets has a much higher and less predictable latency than a precomputed lookup, and running the engine at hundreds of thousands of requests per second takes far more hardware.',
    },
  ],
  followUpNotes: [
    'Debounce (about 50 ms), a client cache of recent prefixes, local filtering of the previous list while the next request is in flight, and edge caching for short prefixes. Then budget the server: network round trip is most of the 100 ms, so the server itself gets a few milliseconds for a single in-memory lookup, merge and filter. Strong answers cancel stale in-flight requests so responses never render out of order.',
    'A separate streaming path: count queries in short windows, detect ones far above their baseline, apply the same eligibility and blocklist checks, and push a small overlay to serving nodes that is merged by score at request time. Mention that rebuilding the full index every few minutes is the wrong tool for a few thousand changed queries.',
    'Serve-time filtering against a replicated blocklist refreshed every minute, so it covers the index, the overlay and anything cached in the service. Cached responses at the edge and in clients expire within the 3-minute TTL, or are purged by prefix, so the worst case is about 4 minutes. The next daily build also drops the query so it does not reappear if the blocklist entry is ever removed by mistake.',
    'Keep a short per-user history (last 50 searches) in a per-user key-value store or on the device itself. Fetch it in parallel with the global lookup and merge with a boost, or merge on the client, which avoids per-user data on the shared, cacheable path. Note that personalized responses cannot be edge-cached, so keep the global part cacheable and merge the personal part separately.',
  ],
  pitfalls: [
    'Walking a trie to find all completions and sorting them on every keystroke instead of storing the top-K at each prefix ahead of time.',
    'Sharding the prefix space by first letter, creating badly unbalanced shards.',
    'Counting raw searches instead of distinct users, which lets one bot or one person\'s repeated private query surface as a suggestion.',
    'Relying on the next index rebuild to remove an offensive suggestion instead of a serve-time filter.',
  ],
};

export default approach;
