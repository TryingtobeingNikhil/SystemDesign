import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'pastebin',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified arithmetic (23 creates/s, 7 TB/year, 62^16 ≈ 4.8e28), follow-ups and sketch. Added the missing delete-token flow (step 7, with sketch edge and sweeper bucket), made the blob PUT create-only so an ID collision cannot overwrite another paste, and capped CDN max-age at 50 s plus a 10 s metadata cache so deletions also stay inside one minute; replaced the confusing orphan-cleanup wording.' },
  framing: 'It looks like the URL shortener, but the payload is the content itself, so the interesting decisions are where bytes live (database row or object storage), how expiry is enforced on reads versus reclaimed in storage, and how long an ID must be when the link is the only access control.',
  assumptions: [
    'About 23 creates per second on average (2M / day) with peaks around 10× that; about 230 reads per second on average with a heavily skewed tail.',
    'A paste is immutable after creation. It can only expire or be deleted.',
    'Expiry is fixed at creation time, so the deletion time of every paste is known when it is written.',
    'Most pastes are small (median a few KB) but sizes stretch to 1 MB, so a design must handle both without special-casing the read API.',
  ],
  invariants: [
    'A link returns exactly the bytes that were submitted, or an error. Never another paste\'s content and never a truncated body.',
    'An expired or deleted paste is never served more than 1 minute after its expiry or deletion, regardless of whether storage has been reclaimed yet.',
    'A paste ID is never reused, so an old link can never start showing someone else\'s text.',
  ],
  estimates: [
    { quantity: 'New content per year', value: '2M × 10 KB ≈ 20 GB / day ≈ 7 TB / year', decision: 'Keep content in object storage and only small metadata rows in the database, so the database stays small, cheap to replicate and fast to back up.' },
    { quantity: 'Pastes alive after 3 years (worst case, all "never")', value: '~2.2 billion', decision: 'Sets the ID length: guessing resistance, not collisions, drives it.' },
    { quantity: 'ID space with 16 base62 characters', value: '62¹⁶ ≈ 4.8 × 10²⁸ (about 95 bits)', decision: 'With 2.2 billion live pastes a random guess hits with probability ~5 × 10⁻²⁰, so enumeration is hopeless even without rate limits. 8 characters (~2 × 10¹⁴) would be guessable at scale.' },
  ],
  approaches: [
    {
      id: 'metadata-plus-blob',
      name: 'Metadata rows plus object storage, expiry checked on read',
      stance: 'recommended',
      summary: 'Write the text to object storage under a random 16-character ID, then insert a small metadata row (expiresAt, size, hash, delete-token hash). Every read checks expiresAt before serving, so correctness never depends on how fast the cleanup job runs. A CDN caches public reads with a max-age capped by the time left before expiry.',
      sketch: {
        caption: 'Create writes the blob first and the metadata row second; reads go through a CDN to the API, which checks expiry before fetching the blob; a sweeper reclaims expired and deleted pastes by hour bucket.',
        nodes: [
          { id: 'client', label: 'Browser / CLI', kind: 'client', col: 0, row: 2 },
          { id: 'cdn', label: 'CDN', kind: 'edge', col: 1, row: 1, note: 'max-age ≤ 50 s' },
          { id: 'api', label: 'Paste API', kind: 'service', col: 2, row: 2, accent: true },
          { id: 'meta', label: 'Metadata store', kind: 'store', col: 3, row: 1, note: 'key = paste id', accent: true },
          { id: 'blob', label: 'Object storage', kind: 'blob', col: 3, row: 3, note: 'immutable bodies' },
          { id: 'sweeper', label: 'Expiry sweeper', kind: 'worker', col: 4, row: 2, note: 'hourly buckets' },
        ],
        edges: [
          { from: 'client', to: 'api', label: 'POST text', step: 1 },
          { from: 'api', to: 'blob', label: 'PUT body', step: 2 },
          { from: 'api', to: 'meta', label: 'insert if absent', step: 3 },
          { from: 'client', to: 'cdn', label: 'GET /id', style: 'read', step: 4 },
          { from: 'cdn', to: 'api', label: 'miss', style: 'read', step: 5 },
          { from: 'sweeper', to: 'meta', label: 'expired ids', style: 'async', step: 6 },
          { from: 'sweeper', to: 'blob', label: 'delete', style: 'async', step: 6 },
          { from: 'client', to: 'api', label: 'DELETE + token', step: 7, bend: -2.2 },
        ],
      },
      flow: [
        { title: 'Client submits text', detail: 'POST with the body and an expiry choice. The API validates size (≤ 1 MB) and generates a random 16-character base62 ID plus a separate random delete token.' },
        { title: 'Store the body first', detail: 'PUT the bytes to object storage at key pastes/<id> with a create-only condition (If-None-Match: *), so even a colliding ID can never overwrite an existing body, and record a SHA-256 of the content. Writing the immutable body before the metadata means a row never points at a missing object.' },
        { title: 'Insert the metadata row', detail: 'Conditional insert (fail if the ID exists) of id, blob key, size, content hash, createdAt, expiresAt, and a hash of the delete token. Also add the ID to an expiry bucket keyed by the hour it expires. Only after this succeeds does the API return the link and delete token.' },
        { title: 'Reader opens the link', detail: 'The CDN serves a cached copy if it has one. The API sets Cache-Control max-age to min(50 s, seconds until expiry). Add the API\'s 10-second metadata cache and no copy can outlive the paste, or a deletion, by more than a minute.' },
        { title: 'CDN miss reaches the API', detail: 'Read the metadata row by ID (hot rows come from a small in-process cache with a 10-second TTL). If it is missing, deleted, or expiresAt is in the past, return 404 immediately. Otherwise stream the blob (or redirect to a short-lived signed URL for large bodies) and verify the hash on the way out.' },
        { title: 'Sweeper reclaims storage', detail: 'Every few minutes the sweeper reads the expiry buckets for hours already past, deletes each blob, then deletes the row and the bucket entry. It is idempotent: deleting something already gone is a no-op, so reruns are safe.' },
        { title: 'Creator deletes the paste', detail: 'DELETE with the delete token. The API compares the token\'s hash with the stored hash, marks the row deleted (reads now return 404), adds the ID to the current hour\'s expiry bucket so the sweeper reclaims it, and asks the CDN to purge the ID. If the purge is lost, the max-age and metadata-cache TTLs still bound the window to a minute.' },
      ],
      components: [
        { name: 'Content storage', choice: 'Object storage, one immutable object per paste', why: 'Cheap per GB, sized for 7 TB a year without operating disks, and handles 1 MB bodies as easily as 200-byte ones. Immutability makes caching trivially safe.' },
        { name: 'Metadata store', choice: 'Key-value or relational table keyed by paste ID', why: 'Every read is a point lookup. Rows are about 200 bytes, so even billions of rows are hundreds of GB, which one replicated cluster handles.' },
        { name: 'Expiry index', choice: 'Buckets keyed by expiry hour, each holding the IDs that expire then', why: 'Expiry times are known at write time, so the sweeper reads exactly the due bucket instead of scanning all rows or relying on a secondary index over expiresAt.' },
        { name: 'IDs', choice: '16 random base62 characters from a cryptographic RNG', why: 'The link is the only access control for unlisted pastes. Random IDs leak nothing about creation order and collisions are effectively impossible, so the conditional insert is a safety net, not a hot path.' },
        { name: 'Small-paste inlining (optional)', choice: 'Store bodies under ~4 KB directly in the metadata row', why: 'Saves one object-storage round trip for the common case. Worth it only if read latency on small pastes matters; it adds a second code path.' },
      ],
      failures: [
        { scenario: 'API crashes after the blob PUT but before the metadata insert', response: 'The client sees an error and retries with a new ID. The orphan blob has no row, so it is never served. A daily job lists objects older than a day and deletes the ones with no matching row.' },
        { scenario: 'Sweeper falls behind or is down for hours', response: 'Nothing user-visible breaks because reads check expiresAt. Storage reclamation lags; alert when the oldest unprocessed bucket is older than a few hours, since the requirement is reclaiming within a day.' },
        { scenario: 'A paste goes viral (50,000 views a minute)', response: 'The CDN absorbs it. With a 50-second max-age each edge location makes a little over one origin request a minute for that ID. If the paste expires in 5 minutes, max-age shrinks accordingly, so traffic shifts to the origin near expiry; the API\'s own in-process cache of hot metadata rows keeps the store safe.' },
        { scenario: 'Create floods from one source (abuse or a broken script)', response: 'Rate limit creates per IP and per API key at the edge and cap total bytes per minute per source. Reads are cheap; writes cost storage forever if the expiry is "never".' },
      ],
      winsWhen: 'Content sizes vary widely, total volume grows into terabytes, and you want the database to stay small and boring while object storage carries the bytes.',
      costs: 'Two systems to write on create and a cleanup path for orphans. Reads of small pastes pay an extra hop unless you inline them. Expiry is enforced on read, so the sweeper is a cost-control job you still have to monitor.',
    },
    {
      id: 'single-database',
      name: 'Everything in one database with native TTL',
      stance: 'alternative',
      summary: 'Store the text in the same row as the metadata in a database that supports per-row TTL, and let the database expire rows on its own. Reads are a single point lookup.',
      flow: [
        { title: 'Insert one row', detail: 'Conditional insert of id, body, and a TTL equal to the chosen expiry. No second system to keep consistent.' },
        { title: 'Read by ID', detail: 'One lookup returns body and metadata. Still check expiresAt in the application, because native TTL deletion is usually lazy and can lag by hours.' },
      ],
      components: [
        { name: 'Store', choice: 'A key-value store with per-item TTL and values up to at least 1 MB', why: 'Removes the sweeper and the orphan problem entirely, since data and metadata are written atomically.' },
      ],
      failures: [
        { scenario: 'Large rows slow down compaction and replication', response: 'Watch value-size distribution. If 1 MB values become common, move bodies above a threshold to object storage, which is the recommended design.' },
        { scenario: 'TTL deletion lags behind expiry', response: 'Read-time expiry checks still enforce the 1-minute rule; the lag only affects storage cost.' },
      ],
      winsWhen: 'Volume is modest (tens or hundreds of GB) and bodies are mostly small, so one store with atomic writes is simpler to run than two.',
      costs: 'Database storage per GB is usually far more expensive than object storage, large values hurt compaction and cache efficiency, and backups grow with every paste kept forever.',
    },
  ],
  followUpNotes: [
    'Explain the split: metadata in a small indexed store, bodies in object storage, with the cost and operational reasons from the 7 TB/year estimate. A strong answer mentions inlining tiny bodies as an optional optimization and keeps one read API either way.',
    'Separate the two jobs: correctness comes from checking expiresAt on every read (and capping CDN max-age by remaining lifetime); reclamation comes from expiry buckets written at create time so the sweeper reads only due buckets. Mention idempotent deletes and alerting on sweeper lag.',
    'Immutable content makes CDN caching safe, so the edge serves almost all reads with roughly one origin fetch per edge location per max-age window. Note the interaction with expiry (max-age shrinks near expiry) and that an in-process metadata cache protects the store.',
    'Burn-after-read pastes must bypass the CDN (Cache-Control: no-store) and use an atomic claim: a conditional update from state=unread to state=read, or a conditional delete. Only the request that wins the condition streams the body. If the server crashes after claiming but before sending, the paste is lost; say that failing closed is the right choice for this feature.',
  ],
  pitfalls: [
    'Reusing the URL shortener\'s 7-character IDs. When the link is the only access control, ID length is a security decision, not a uniqueness one.',
    'Relying on a background delete job, or native TTL, to enforce expiry. Deletion is usually lazy; the read path must check.',
    'Caching pastes at the CDN with long TTLs and then discovering deletion and expiry do not work for cached copies.',
    'Writing the metadata row before the body exists, so a crash leaves a link that returns errors or empty content.',
  ],
};

export default approach;
