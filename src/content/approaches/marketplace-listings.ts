import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'marketplace-listings',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed photo, index and update estimates and checked idempotent publish and versioned index sync. Added the missing expiry job, restated the visibility invariant to match the 30-second removal budget, replaced the impossible "lifecycle rule for unreferenced uploads" with a staging prefix plus copy on processing, and numbered the sketch edges.' },
  framing: 'This is a classic write-to-database, read-from-search-index design with two twists: listings must pass moderation before anyone sees them, and they leave the market quickly when sold. The interesting decisions are how photos get uploaded without touching your API servers, how listing state flows from the source of truth into a geo-aware search index, and how you keep stale results from embarrassing you.',
  assumptions: [
    'Buyers search locally; almost every query has a distance filter of 50 km or less.',
    'The listings database is the source of truth for status; the search index is a derived, slightly stale copy.',
    'Most listings (around 95%) pass automated moderation within a minute; the rest go to human review.',
    'Photos are immutable once uploaded; editing a listing\'s photos means adding or removing photo references.',
  ],
  invariants: [
    'A listing never appears in search before it passes moderation, leaves search within 30 seconds of being sold, deleted or expired, and its detail page always shows its live status.',
    'Every photo referenced by an active listing exists in storage and has been processed into display sizes.',
    'Creating a listing is idempotent per (seller, draft id): a retried publish never creates a duplicate listing.',
  ],
  estimates: [
    { quantity: 'Photo ingest', value: '5M listings × 4 × 2 MB ≈ 40 TB/day of originals', decision: 'Upload directly to object storage with presigned URLs, never through API servers. Resize to display sizes (about 400 KB total per photo), serve through a CDN, and move originals to cold storage.' },
    { quantity: 'Search index', value: '100M listings × ~2 KB indexed ≈ 200 GB, plus replicas', decision: 'Shard the index by metro area so a local query hits one shard group instead of scatter-gathering across all of them; replicate shards for the 30,000 queries per second.' },
    { quantity: 'Index write rate', value: '200 creates/s peak plus edits, sold and expiry updates ≈ 1,000 updates/s', decision: 'Comfortable for near-real-time indexing with a refresh interval of about 1 second, so the 30-second removal target is easy if the pipeline does not lag.' },
  ],
  approaches: [
    {
      id: 'db-plus-geo-search-index',
      name: 'Listings database with a CDC-fed geo search index',
      stance: 'recommended',
      summary: 'Photos go straight to object storage via presigned URLs. The listing service writes drafts and status changes to a listings database. Moderation runs asynchronously and flips listings to active. A change stream feeds an indexer that upserts or deletes documents in a search index sharded by metro, with a geo-point field, filters and sort fields. Search queries hit the index and re-check status when a listing is opened.',
      sketch: {
        caption: 'Sellers upload photos directly to storage and publish drafts; moderation activates listings, and a change stream keeps a metro-sharded search index in sync for buyers.',
        nodes: [
          { id: 'seller', label: 'Seller app', kind: 'client', col: 0, row: 1 },
          { id: 'blob', label: 'Photo storage', kind: 'blob', col: 0, row: 0, note: 'CDN in front' },
          { id: 'api', label: 'Listing API', kind: 'service', col: 1, row: 1 },
          { id: 'mod', label: 'Moderation', kind: 'worker', col: 1, row: 0, accent: true },
          { id: 'db', label: 'Listings DB', kind: 'store', col: 2, row: 1, note: 'source of truth' },
          { id: 'cdc', label: 'Change\nstream', kind: 'queue', col: 3, row: 1 },
          { id: 'index', label: 'Search index', kind: 'store', col: 4, row: 1, accent: true, note: 'sharded by metro' },
          { id: 'search', label: 'Search API', kind: 'service', col: 4, row: 3 },
          { id: 'buyer', label: 'Buyer app', kind: 'client', col: 2, row: 3 },
        ],
        edges: [
          { from: 'seller', to: 'blob', label: 'presigned PUT', step: 1 },
          { from: 'seller', to: 'api', label: 'publish draft', step: 2 },
          { from: 'api', to: 'db', label: 'pending', step: 3 },
          { from: 'api', to: 'mod', label: 'moderate', style: 'async', step: 4 },
          { from: 'mod', to: 'blob', label: 'scan', style: 'read', step: 4 },
          { from: 'mod', to: 'db', label: 'activate', step: 5 },
          { from: 'db', to: 'cdc', label: 'changes', style: 'async', step: 6 },
          { from: 'cdc', to: 'index', label: 'apply', style: 'async', step: 6 },
          { from: 'buyer', to: 'search', label: 'query', step: 7 },
          { from: 'search', to: 'index', label: 'geo + filters', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Upload photos directly', detail: 'The app creates a draft id locally, asks the listing API for one presigned upload URL per photo, and uploads each photo to object storage with resumable multipart upload. Each photo succeeds or retries on its own, so a weak connection never blocks the others.' },
        { title: 'Publish the draft', detail: 'The app sends title, price, category, location and the uploaded photo keys with the draft id. The listing API checks that each photo object exists and belongs to this seller.' },
        { title: 'Write as pending', detail: 'The listing row is inserted with status pending_review, keyed by a unique (seller, draft id) so a retried publish returns the same listing. Location is stored as coordinates plus the metro id used for index sharding.' },
        { title: 'Moderate asynchronously', detail: 'Moderation workers generate display sizes, run image checks (known-bad perceptual hashes, prohibited items), text checks, price sanity, and duplicate detection against the seller\'s and recent global listings using perceptual hashes and text similarity. Uncertain results go to a human review queue.' },
        { title: 'Activate', detail: 'On approval the worker sets status to active with a conditional update (only if still pending and not deleted meanwhile) and sets expires_at to 30 days out. An expiry job later moves listings past expires_at to expired with the same kind of conditional update, so expiry flows through the change stream like any other status change; search also filters on expires_at as a backstop.' },
        { title: 'Sync the search index', detail: 'The change stream delivers every status and field change. The indexer upserts active listings (geo point, category, price, created_at, condition, text) into the metro shard and deletes anything no longer active, with the row version as the document version so out-of-order events cannot resurrect a sold listing. Sold and delete events go through a priority lane.' },
        { title: 'Buyer searches', detail: 'The search API routes to the buyer\'s metro shard group (neighbouring metros too if the radius crosses a border) and runs a query with geo-distance, category, price filters and the requested sort. Results are cached for 30 seconds per normalized query. Opening a listing reads its current status from the database or a short-TTL cache.' },
      ],
      components: [
        { name: 'Photo upload', choice: 'Presigned direct uploads to a staging prefix in object storage, resumable, with a 24-hour lifecycle rule on that prefix', why: 'Keeps 40 TB a day off API servers and lets each photo retry independently. Lifecycle rules cannot see which photos a listing references, so moderation writes display sizes and the kept original to a permanent prefix; anything left in staging (abandoned drafts) expires automatically.' },
        { name: 'Source of truth', choice: 'Relational or document database sharded by listing id', why: 'Listing edits are single-row operations with conditional status transitions; secondary queries (my listings) use an index on seller id.' },
        { name: 'Search index', choice: 'Inverted index with geo-point, numeric and keyword fields, sharded by metro', why: 'One engine answers text relevance, geo-distance filters, facets and sorts together. Metro sharding keeps queries local and makes a dense city its own scaling unit.' },
        { name: 'Index sync', choice: 'Change data capture with versioned upserts and deletes', why: 'The application cannot forget to update the index, retries are safe, and the row version stops an old event from overwriting a newer state.' },
        { name: 'Moderation', choice: 'Asynchronous pipeline before activation, plus human review queue', why: 'Keeps bad listings from ever being visible without slowing the publish request, and gives a natural place for duplicate and scam detection.' },
      ],
      failures: [
        { scenario: 'Publish succeeds but the app times out and retries', response: 'The unique (seller, draft id) key returns the existing listing instead of inserting a second one.' },
        { scenario: 'Indexer crashes between reading a change and writing it to the index', response: 'It restarts from its last committed stream offset and replays; versioned upserts make replays harmless. A nightly reconciliation compares active ids in the database with the index and fixes drift.' },
        { scenario: 'A listing sells while cached in result pages', response: 'The delete reaches the index within seconds; cached pages expire within 30 seconds. A buyer who opens it anyway sees the live status ("sold") because detail pages read the database, and the stale entry is purged from the cache.' },
        { scenario: 'Moderation backlog after a spam wave', response: 'Listings stay pending (safe default). Scale workers, prioritize trusted sellers, and rate-limit new accounts at the listing API so the queue cannot be flooded.' },
        { scenario: 'Weekend evening search peak in big cities (overload)', response: 'Dense metros get more replicas of their shard group. Result caching absorbs repeated queries; under extreme load, cap the radius and disable expensive sorts (relevance with many facets) before rejecting requests.' },
      ],
      winsWhen: 'Search combines text, filters and geography at high read volume, and you can accept a few seconds of lag between the database and search.',
      costs: 'Two stores to keep in sync, a CDC pipeline and reconciliation job to run, and a search cluster sized and sharded by geography that has to be rebalanced as cities grow.',
    },
    {
      id: 'database-only-search',
      name: 'Search directly in the database',
      stance: 'alternative',
      summary: 'Use one relational database with a spatial index and built-in full-text search; listings, status and search all live in the same tables, scaled with read replicas.',
      flow: [
        { title: 'Query', detail: 'A single SQL query combines a spatial predicate (within distance), full-text match, category and price filters, and ORDER BY created_at or distance.' },
        { title: 'Read replicas', detail: 'Search traffic goes to replicas; writes and status changes go to the primary.' },
      ],
      components: [
        { name: 'Database', choice: 'Relational database with spatial and full-text indexes', why: 'Status is always consistent with search (no sync pipeline) and the system is one component.' },
      ],
      failures: [
        { scenario: 'Combined text, geo and sort queries get slow as data grows', response: 'The planner can only use one or two indexes well per query; you end up adding composite indexes per sort and then moving search out.' },
      ],
      winsWhen: 'A launch in one country or a few cities, under a few million listings and hundreds of searches per second, with a small team.',
      costs: 'Weaker relevance ranking and faceting, and search load competes with transactional writes for the same database.',
    },
  ],
  followUpNotes: [
    'Draft id created on the device, presigned resumable uploads per photo, publish references photo keys, server verifies them, unique (seller, draft id) makes publish idempotent. Orphans: uploads land in a staging prefix with a 24-hour lifecycle rule, and only photos of a published listing are copied to the permanent prefix during processing. Thumbnails are generated asynchronously and the listing waits in pending until they exist.',
    'Metro shard, then a filter on category and price plus a geo-distance filter, sorted by created_at; if the engine supports index-time sorting, shards keep documents sorted by created_at so it can stop early once it has a page. In a dense city the filters cut candidates quickly; in a village, return what exists and suggest widening the radius or include neighbouring metros.',
    'Sold flips status in the database, the change stream triggers an index delete on a priority lane (seconds), and result caches expire within 30 seconds. Opening the listing reads live status and shows "sold", and that click purges the stale cache entry. Versioned deletes stop a late upsert from bringing it back.',
    'Conversation keyed by (listing id, buyer id), unique, so 50 inquiries are 50 threads grouped under the listing in the seller\'s inbox. Messages are stored per conversation in time order. Marking the listing sold posts a notice to open threads. Keep it simple; the real-time chat delivery problem is a separate design.',
    'In moderation before activation: perceptual hashes of photos and text similarity against recent listings, across sellers and cities; new-account and posting-rate limits at the listing API; and seller-level actions (remove all listings from the account) when a cluster is detected. Buyer reports feed back as a signal.',
  ],
  pitfalls: [
    'Uploading photos through the API servers, which turns them into a 40 TB per day proxy.',
    'Writing to the database and the search index from the request path separately, so a crash between the two leaves them disagreeing forever.',
    'Showing listings before moderation and trying to clean them up afterwards.',
    'Scatter-gathering every query across all index shards even though nearly every search is local.',
  ],
};

export default approach;
