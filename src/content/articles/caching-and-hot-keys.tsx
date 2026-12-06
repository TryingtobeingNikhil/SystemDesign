import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'caching-and-hot-keys',
  title: 'Caching and hot keys',
  summary: 'Cache-aside vs write-through, TTLs and invalidation, stampede protection, hot-key tactics, negative caching, and how to make a takedown beat your own caches.',
  kind: 'pattern',
  minutes: 12,
  published: '2026-12-06',
  skills: ['Caching', 'Hot keys', 'Blob storage & CDN', 'Consistency models'],
  practice: ['url-shortener', 'pastebin', 'like-counter', 'weather-app', 'search-autocomplete', 'video-streaming'],
  furtherReading: [
    { title: 'Scaling Memcache at Facebook (NSDI 2013)', publisher: 'USENIX / Facebook', url: 'https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf', note: 'A primary source on running a huge look-aside cache: leases to stop stale sets and thundering herds, invalidation driven by database commits, and regional replication.' },
    { title: 'Caching challenges and strategies', publisher: 'Amazon Builders’ Library', url: 'https://aws.amazon.com/builders-library/caching-challenges-and-strategies/', note: 'Practical lessons on local vs external caches, negative caching, and what happens to a service when its cache goes cold or disappears.' },
    { title: 'Optimal Probabilistic Cache Stampede Prevention (VLDB 2015)', publisher: 'Vattani, Chierichetti, Lowenstein', url: 'https://cseweb.ucsd.edu/~avattani/papers/cache_stampede.pdf', note: 'The paper behind probabilistic early recomputation: each reader may refresh slightly before expiry, so a hot key rarely expires for everyone at once.' },
  ],
};

export default function Article() {
  return <>
    <p>A cache is a copy you are allowed to be wrong about for a while. That framing helps more than any list of cache products: every caching decision is really two decisions. How wrong can this copy be, and for how long? And what happens to the system behind it when the copy is missing?</p>
    <p>This article covers the patterns you will draw most often, the failure modes interviewers like to poke at, and the specific case of one key getting far more traffic than the rest.</p>

    <h2>Where a cache sits</h2>
    <p>Most read-heavy designs end up with three layers, and it helps to draw them separately because each has a different job:</p>
    <ul>
      <li><strong>Edge or CDN</strong>: closest to users, great for public, identical responses (images, video segments, redirects, public pages). You control it mainly through TTLs and purge calls.</li>
      <li><strong>Local in-process cache</strong>: a small map inside each service instance. No network hop, so it is the fastest layer, but every instance has its own copy and they drift apart.</li>
      <li><strong>Shared cache tier</strong>: a cluster of in-memory nodes, partitioned by key. One copy per key (plus replicas), so invalidation is easier, but every read costs a network round trip.</li>
    </ul>

    <Diagram figure="FIG. 4" spec={{
      caption: 'A layered read path: edge cache, a small local cache per API instance for hot keys, a partitioned shared cache, and the database; hot keys are copied to several cache nodes and invalidations flow from the database change stream.',
      nodes: [
        { id: 'c', label: 'Clients', kind: 'client', col: 0, row: 1 },
        { id: 'cdn', label: 'Edge cache', kind: 'edge', col: 1, row: 1, note: 'public responses' },
        { id: 'api', label: 'API + local cache', kind: 'service', col: 2, row: 1, accent: true, note: 'hot keys, 1-5 s' },
        { id: 'sc', label: 'Shared cache', kind: 'cache', col: 3, row: 1, note: 'sharded by key' },
        { id: 'rep', label: 'Hot key copies', kind: 'cache', col: 3, row: 0, note: 'key#1..key#8' },
        { id: 'db', label: 'Database', kind: 'store', col: 4, row: 1 },
        { id: 'inv', label: 'Invalidator', kind: 'worker', col: 4, row: 2 },
      ],
      edges: [
        { from: 'c', to: 'cdn', label: 'GET', style: 'read', step: 1 },
        { from: 'cdn', to: 'api', label: 'miss', style: 'read', step: 2 },
        { from: 'api', to: 'sc', label: 'get', style: 'read', step: 3 },
        { from: 'api', to: 'rep', label: 'hot: any copy', style: 'read', bend: -0.2 },
        { from: 'sc', to: 'db', label: 'miss: load', style: 'read', step: 4 },
        { from: 'db', to: 'inv', label: 'change stream', style: 'async', step: 5 },
        { from: 'inv', to: 'sc', label: 'delete key', style: 'async', step: 6 },
      ],
    }} />

    <h2>Cache-aside vs write-through</h2>
    <p><strong>Cache-aside</strong> (also called look-aside or lazy loading): the application reads the cache; on a miss it reads the database and puts the value in the cache. On a write, the application updates the database and then deletes the cache entry. The cache only ever holds data someone asked for, and if it dies the system still works, just slower.</p>
    <p><strong>Write-through</strong>: every write goes to the cache and the database together, so the cache is always populated with the latest value. Reads right after writes hit the cache. The cost is that you cache things nobody reads, and writes are slower because they touch two systems.</p>
    <p><strong>Write-behind</strong> (write-back) takes writes into the cache and flushes to the database later. It absorbs write bursts, which is why it shows up in counters, but a cache node failure can lose acknowledged writes. Only use it where losing a few seconds of updates is acceptable, as in some <Q slug="like-counter">like counter</Q> designs.</p>

    <Compare rows={[
      ['Cache-aside, delete on write', 'Read-heavy, data changes occasionally, cache failure must not break correctness', 'First read after a write or eviction is a miss; a race can briefly re-cache an old value'],
      ['Write-through', 'Reads usually follow writes closely and must see the new value', 'Caches cold data; write latency includes the cache; still needs eviction'],
      ['Write-behind', 'Very high write rates to a few keys where a small loss is acceptable', 'Acknowledged writes can be lost on cache failure; harder to reason about'],
      ['TTL only, no invalidation', 'Data tolerates fixed staleness (weather, rankings, public pages)', 'Every reader may see data up to one TTL old; no way to force freshness except purge'],
    ]} />
    <p>Why delete on write instead of updating the cache with the new value? Because two concurrent writers can apply their cache updates in the opposite order from their database commits, leaving the old value cached indefinitely. Deleting is safer: the next reader loads whatever the database holds. There is still a smaller race (a slow reader loads an old value and writes it after the delete), which is why a TTL is a useful backstop even on invalidated keys. The Facebook memcache paper in further reading describes using leases to close this gap.</p>

    <h2>TTLs and invalidation</h2>
    <p>A TTL is a promise about maximum staleness. Choose it from the product, not from habit:</p>
    <ul>
      <li>A <Q slug="weather-app">weather forecast</Q> updates every 10 to 15 minutes upstream, so a TTL of a few minutes loses nothing and serves almost every read from cache.</li>
      <li>A redirect in a <Q slug="url-shortener">URL shortener</Q> never changes destination, but it can be disabled. The TTL is set by the takedown requirement (for example, 60 seconds), not by the data.</li>
      <li><Q slug="search-autocomplete">Autocomplete</Q> suggestions can be minutes or hours old. Long TTLs at the edge make the read path almost free.</li>
    </ul>
    <p>Explicit invalidation (delete on write, or a worker consuming the database change stream) gives fresher data than a TTL, but it is another moving part that can fail. Use both: invalidate for freshness, and keep a TTL so a lost invalidation heals on its own.</p>

    <h2>Stampedes</h2>
    <p>A stampede (thundering herd) happens when a popular key expires or is evicted and thousands of concurrent requests all miss at once, all hit the database, and all try to rebuild the same value. A key read 20,000 times per second with a 100 ms rebuild means about 2,000 requests pile onto the database in that window. Three defences, usually combined:</p>
    <ol>
      <li><strong>Request coalescing</strong> (single-flight): only one request per key rebuilds the value; the others wait for its result. Do it per process (cheap, a map of in-flight futures) and, if needed, across processes with a short lock or lease in the shared cache.</li>
      <li><strong>Jittered expiry</strong>: add a random 0-20% to every TTL so keys written at the same moment (a deploy, a cache warm-up) do not expire at the same moment.</li>
      <li><strong>Refresh ahead of expiry</strong>: serve the cached value while one background request refreshes it shortly before the TTL ends. Probabilistic early refresh does this without coordination: each reader has a small chance of refreshing that grows as expiry approaches.</li>
    </ol>
    <p>A fourth, often forgotten: <strong>serve stale on error</strong>. If the database is slow or down, returning a value that is a minute old is usually better than returning an error. Store the value with a soft expiry and a longer hard expiry.</p>

    <h2>Hot keys</h2>
    <p>A shared cache partitions keys across nodes. That works until one key is hot enough to saturate the node that owns it: a viral link, a celebrity profile, the homepage config. At roughly 100,000 operations per second per cache node, a key that gets 300,000 reads per second cannot be served by one node no matter how big the cluster is. Adding nodes does not help, because the key still lives on one.</p>
    <h3>Local caches for the hottest keys</h3>
    <p>Keep a small in-process cache with a short TTL (1 to 5 seconds). With 200 API instances and a 2-second TTL, the shared cache sees at most about 100 reads per second for that key regardless of traffic. This is the cheapest fix and handles most cases. The cost is that each instance can be a couple of seconds behind.</p>
    <h3>Replicate the key</h3>
    <p>Store copies under derived keys, <code>link:abc#1</code> through <code>link:abc#8</code>, which hash to different nodes. Readers pick one at random; writers update or delete all eight. Use this only for keys you have detected as hot, because it multiplies write and invalidation cost.</p>
    <h3>Split the key for writes</h3>
    <p>When the hot path is writes (a counter getting thousands of increments per second), split the value itself into shards: <code>likes:post42:0..15</code>. Each write picks a random shard; reads sum them, ideally from a cached total refreshed every second. <ArticleLink slug="counting-at-scale">Counting at scale</ArticleLink> covers this in detail.</p>
    <h3>Detect hotness</h3>
    <p>All of these need you to know a key is hot. Sample requests in each API instance, track the top keys over a short window, and promote anything over a threshold into the local cache or replica set. Writing &ldquo;hot-key detector: top-K over 10 s&rdquo; next to the cache on your sketch is a good answer to the inevitable follow-up.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Draw the read path for <Q slug="pastebin">text sharing</Q>: client, edge, API, cache, metadata store, blob store. Now one paste is linked from a front page and gets 50,000 reads per second. Trace a single request through your drawing and write, next to each box, how many requests per second it sees for that paste. Then do it again for the minute right after the paste&apos;s cache entry expires. Where does the number jump, and what one change brings it back down?</p>
    </Callout>

    <h2>Negative caching</h2>
    <p>Misses for keys that do not exist go straight to the database every time, because there is nothing to cache. A scraper probing random short links, or a bug requesting a deleted id in a loop, can push more load onto the database than all real traffic. Cache the absence: store a &ldquo;not found&rdquo; marker with a short TTL (tens of seconds). Keep it short, because a key that does not exist now might be created a moment later, and a stale &ldquo;not found&rdquo; is a visible bug. For huge key spaces under attack, a Bloom filter of existing keys can reject most invalid lookups before they reach the cache.</p>

    <h2>Takedowns and staleness you must beat</h2>
    <p>Some data must stop being served quickly even though caches hold copies: an abusive link, a leaked document, a removed video, revoked access. The trap is that every cache layer you added for speed is now a place the takedown has to reach. Three rules make it work:</p>
    <ul>
      <li><strong>Bound every layer with a TTL no longer than the takedown requirement.</strong> If links must die within a minute, no cache, edge included, may hold a redirect longer than a minute. Avoid responses that browsers cache indefinitely (a permanent redirect, for example).</li>
      <li><strong>Check a small deny-list on every request that reaches your service.</strong> Takedowns are rare, so the list is tiny and can be replicated to every instance. A stale cached mapping cannot bypass it.</li>
      <li><strong>Purge actively, but do not rely on purge alone.</strong> Send purge requests to the edge and delete from the shared cache, but treat them as best effort. The TTL bound is what guarantees the deadline when a purge is lost.</li>
    </ul>
    <p>The same thinking applies to private data. A response that depends on who is asking must never be cached at a shared layer keyed only by URL. If you see an edge cache in your sketch, write which responses are allowed in it.</p>

    <Callout title="Common mistake" tone="warning">
      <p>Adding a cache and declaring the read path solved. The follow-up is always about the cache failing, going cold after a deploy, or holding something it should not. Size the database for the miss rate you would see with a cold cache, or add load shedding so a cold start does not cascade.</p>
    </Callout>

    <p>Caching interacts with almost every other pattern. Fan-out on write is really pre-computing a cache of each user&apos;s timeline (<ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink>), and whether a cache is worth it at all comes down to the working-set estimate in <ArticleLink slug="estimates-that-drive-decisions">estimates that drive decisions</ArticleLink>. For a primary source on CDN-fronted media storage, see the <ArticleLink slug="case-study-haystack-photo-storage">Haystack case study</ArticleLink>. For <Q slug="video-streaming">video streaming</Q>, the edge layer is the design; the database barely matters.</p>

    <Takeaways items={[
      'For every cache, write down how stale it may be and what happens behind it when it is empty.',
      'Default to cache-aside with delete on write plus a TTL backstop; pick write-through or write-behind only for a stated reason.',
      'Set TTLs from product requirements, especially takedown deadlines, and jitter them.',
      'Stop stampedes with request coalescing, refresh ahead of expiry, and serving stale on error.',
      'A hot key saturates one node; use short-lived local caches first, then replicate or split the key.',
      'Cache "not found" briefly so missing keys cannot hammer the database.',
      'Make takedowns reliable with bounded TTLs everywhere and a deny-list checked on every request, with purge as best effort.',
    ]} />
  </>;
}
