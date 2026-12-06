import type { GuideModule } from '../schema';

/**
 * The Visual Guides sequence. Each module builds on the one before it; within a module, guides go
 * from the simplest picture to the one with the most moving parts. `published` guides have a file
 * in this folder with the same slug; `planned` ones are listed so learners can see where they are going.
 * `practice` holds 1-3 question slugs from the ledger, main exercise first.
 */
export const curriculum: {
  module: GuideModule;
  guides: { slug: string; title: string; summary: string; status: 'published' | 'planned'; practice: string[] }[];
}[] = [
  {
    module: 'Foundations & estimation',
    guides: [
      { slug: 'follow-a-web-request', title: 'Follow a web request', summary: 'Trace one page load from name lookup to last byte and see which fixes remove which delays.', status: 'published', practice: ['weather-app', 'url-shortener', 'video-streaming'] },
      { slug: 'latency-and-throughput', title: 'Fast for one user, fast for everyone', summary: 'Separate how long one request takes from how many requests a system can finish, and see why queues form when the two get confused.', status: 'planned', practice: ['stock-price-feed', 'video-streaming'] },
      { slug: 'traffic-to-machines', title: 'Turn traffic into machines', summary: 'Go from daily users to requests per second, storage per year and a rough server count, keeping only the numbers that change a decision.', status: 'planned', practice: ['url-shortener', 'photo-sharing-app', 'pastebin'] },
      { slug: 'prompt-to-first-sketch', title: 'From prompt to first sketch', summary: 'Turn a vague prompt into requirements, constraints and a first box-and-arrow drawing in ten minutes on paper.', status: 'planned', practice: ['pastebin', 'weather-app'] },
    ],
  },
  {
    module: 'Scaling & caching',
    guides: [
      { slug: 'bigger-box-or-more-boxes', title: 'A bigger box or more boxes', summary: 'Watch one server hit its limit, then compare buying a larger machine with adding copies, including what each makes harder.', status: 'planned', practice: ['pastebin', 'key-value-store'] },
      { slug: 'spreading-requests', title: 'Spreading requests across servers', summary: 'Follow requests through a load balancer, see how it picks a server and notices a dead one, and where sticky routing helps or hurts.', status: 'planned', practice: ['url-shortener', 'chat-app'] },
      { slug: 'servers-that-forget', title: 'Servers that forget you', summary: 'Move session state out of the app server so any copy can answer any request, and see what that costs.', status: 'planned', practice: ['authentication', 'chat-app'] },
      { slug: 'where-a-cache-helps', title: 'Where a cache helps (and where it lies)', summary: 'Follow a redirect through a hit, a miss and a stale answer, then keep the cache honest with TTLs, purges and a deny-list.', status: 'published', practice: ['url-shortener', 'weather-app', 'search-autocomplete'] },
      { slug: 'content-near-users', title: 'Content near the user', summary: 'See what an edge network caches, how it fetches from the origin, and why video and images live close to viewers.', status: 'planned', practice: ['video-streaming', 'photo-sharing-app'] },
      { slug: 'where-big-files-live', title: 'Where big files live', summary: 'Keep large files in object storage, hand out upload and download links, and keep only metadata in the database.', status: 'planned', practice: ['photo-library', 'file-sync', 'pastebin'] },
    ],
  },
  {
    module: 'Data & consistency',
    guides: [
      { slug: 'choosing-a-data-model', title: 'Choosing how to store it', summary: 'Start from the queries you must answer, then compare relational tables, key-value records and documents for the same data.', status: 'planned', practice: ['marketplace-listings', 'key-value-store'] },
      { slug: 'how-an-index-finds-a-row', title: 'How an index finds a row', summary: 'Follow a lookup with and without an index, and see how storage engines trade write cost for read speed.', status: 'planned', practice: ['key-value-store', 'nearby-search'] },
      { slug: 'keeping-copies-in-step', title: 'Keeping copies in step', summary: 'Replicate writes to followers, read your own write from a lagging replica, and decide what happens when the leader dies.', status: 'planned', practice: ['key-value-store', 'database-control-plane'] },
      { slug: 'splitting-data-across-machines', title: 'Splitting data across machines', summary: 'Choose a partition key, move data when nodes join with consistent hashing, generate IDs that stay unique, and handle a hot partition.', status: 'planned', practice: ['key-value-store', 'distributed-log', 'url-shortener'] },
      { slug: 'when-nodes-disagree', title: 'When nodes disagree', summary: 'Cut the network between two replicas, choose between answering and staying correct, and see how a majority vote picks one leader.', status: 'planned', practice: ['database-control-plane', 'key-value-store'] },
      { slug: 'what-a-transaction-protects', title: 'What a transaction protects', summary: 'Run two bookings at once under different isolation levels and watch which anomalies each one allows.', status: 'planned', practice: ['hotel-booking', 'wire-transfer-api'] },
    ],
  },
  {
    module: 'APIs & queues',
    guides: [
      { slug: 'shaping-an-api', title: 'Shaping an API contract', summary: 'Design the same feature as resource URLs, remote calls and a query language, and compare caching, versioning and over-fetching.', status: 'planned', practice: ['pastebin', 'url-shortener'] },
      { slug: 'handing-work-to-workers', title: 'Handing slow work to workers', summary: 'Move slow work behind a queue, size the worker pool from the backlog, and keep the user informed while it runs.', status: 'planned', practice: ['web-crawler', 'notification-service'] },
      { slug: 'when-a-job-runs-twice', title: 'When a job runs twice', summary: 'Watch a lost acknowledgement cause a double charge, then make the retry a no-op with an idempotency key.', status: 'published', practice: ['message-queue', 'job-scheduler', 'notification-service'] },
      { slug: 'one-event-many-listeners', title: 'One event, many listeners', summary: 'Publish an event once for several consumers, and use an outbox table so the database write and the event never disagree.', status: 'planned', practice: ['notification-service', 'price-alerts'] },
      { slug: 'pushing-to-open-screens', title: 'Pushing updates to open screens', summary: 'Compare polling, long polling, server-sent events and WebSockets for getting a change onto a screen that is already open.', status: 'planned', practice: ['live-comments', 'chat-app', 'live-like-updates'] },
    ],
  },
  {
    module: 'Reliability & observability',
    guides: [
      { slug: 'surviving-a-dead-server', title: 'Surviving a dead server', summary: 'Kill one server, then one zone, and follow how health checks, spare capacity and failover keep requests flowing.', status: 'planned', practice: ['cluster-health-monitoring', 'key-value-store'] },
      { slug: 'saying-no-under-load', title: 'Saying no under load', summary: 'Limit how fast each caller can go, shed excess load early, and keep the important requests alive during a spike.', status: 'planned', practice: ['rate-limiter', 'limited-giveaway'] },
      { slug: 'timeouts-retries-and-stopping', title: 'Timeouts, retries and knowing when to stop', summary: 'Set a timeout, add retries with backoff and jitter, and trip a circuit breaker before retries make an outage worse.', status: 'planned', practice: ['card-payments', 'wire-transfer-api'] },
      { slug: 'seeing-inside-the-system', title: 'Seeing inside the system', summary: 'Follow one slow request through logs, metrics and a trace, and decide which signal should wake someone up.', status: 'planned', practice: ['distributed-tracing', 'metrics-aggregation', 'oncall-escalation'] },
    ],
  },
  {
    module: 'Architecture',
    guides: [
      { slug: 'one-deployable-or-many', title: 'One deployable or many', summary: 'Split a growing app into services only where teams or scaling needs differ, and see how services find and call each other.', status: 'planned', practice: ['marketplace-listings', 'dependency-injection'] },
      { slug: 'workflows-across-services', title: 'Workflows that span services', summary: 'Book a trip across three services without a shared transaction, and undo the finished steps when a later one fails.', status: 'planned', practice: ['hotel-booking', 'card-payments'] },
      { slug: 'batch-or-stream', title: 'Batch later or stream now', summary: 'Compute the same report as a nightly batch job and as a running stream, and compare freshness, cost and correctness.', status: 'planned', practice: ['web-analytics', 'most-shared-articles', 'sort-large-dataset'] },
    ],
  },
  {
    module: 'Defensive security',
    guides: [
      { slug: 'proving-who-is-calling', title: 'Proving who is calling', summary: 'Follow a login from password check to session or token, and see how each choice handles theft, expiry and logout.', status: 'planned', practice: ['authentication'] },
      { slug: 'deciding-what-a-caller-may-do', title: 'Deciding what a caller may do', summary: 'Check permissions on every request, model sharing with roles and per-item access, and avoid trusting the client.', status: 'planned', practice: ['document-management', 'file-sync'] },
      { slug: 'protecting-data', title: 'Protecting data in transit and at rest', summary: 'Encrypt traffic and stored data, keep keys separate from the data they protect, and limit who can read what.', status: 'planned', practice: ['file-sync', 'card-payments'] },
      { slug: 'spotting-and-containing-abuse', title: 'Spotting and containing abuse', summary: 'Detect automated abuse from signals you already collect, contain it without blocking real users, and keep an audit trail.', status: 'planned', practice: ['botnet-defense', 'rate-limiter', 'limited-giveaway'] },
    ],
  },
  {
    module: 'Testing & delivery',
    guides: [
      { slug: 'tests-that-catch-distributed-bugs', title: 'Tests that catch distributed bugs', summary: 'Go beyond unit tests: contract tests between services, fault injection and replaying duplicate or reordered messages.', status: 'planned', practice: ['message-queue', 'wire-transfer-api'] },
      { slug: 'shipping-changes-safely', title: 'Shipping changes safely', summary: 'Follow a change from commit to production through automated checks, a canary, feature flags and a fast rollback.', status: 'planned', practice: ['ab-testing-platform', 'database-control-plane'] },
      { slug: 'changing-data-while-serving', title: 'Changing data while it serves traffic', summary: 'Migrate a schema or a whole dataset with dual writes, backfills and verification, without a maintenance window.', status: 'planned', practice: ['cloud-data-migration', 'key-value-store'] },
    ],
  },
  {
    module: 'Applied system design',
    guides: [
      { slug: 'applied-read-heavy-lookups', title: 'Read-heavy lookups', summary: 'Put caching, IDs and takedowns together on questions where reads dwarf writes.', status: 'planned', practice: ['url-shortener', 'pastebin', 'search-autocomplete'] },
      { slug: 'applied-feeds-and-fan-out', title: 'Feeds and fan-out', summary: 'Combine fan-out on write and on read, ranking and celebrity accounts on feed-style questions.', status: 'planned', practice: ['microblog-timeline', 'news-feed', 'photo-sharing-app'] },
      { slug: 'applied-scarce-inventory-and-money', title: 'Scarce inventory and money', summary: 'Apply transactions, holds and idempotency to questions where overselling or double charging is the failure.', status: 'planned', practice: ['hotel-booking', 'limited-giveaway', 'wire-transfer-api'] },
      { slug: 'applied-streams-and-counts', title: 'Streams, windows and counts', summary: 'Use partitioned logs, windows and approximate counting on questions about what is popular right now.', status: 'planned', practice: ['most-shared-articles', 'top-k-rankings', 'like-counter'] },
      { slug: 'applied-location-and-matching', title: 'Location and matching', summary: 'Bring geospatial indexes, live location streams and contention together on map and dispatch questions.', status: 'planned', practice: ['nearby-search', 'ride-tracking-eta', 'dispatch-matching'] },
    ],
  },
];
