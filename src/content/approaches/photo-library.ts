import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'photo-library',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed all storage and traffic estimates (consistent). Added the missing delete path so the blob-deletion invariant is enforced by a named step, with a purging state that stops a re-upload of the same hash from racing the blob delete; clarified that a known hash links the local photo to the existing item rather than creating a second one.' },
  framing: 'This is a storage and sync problem, not a feed problem. At hundreds of petabytes, every byte saved by dedupe, tiering and erasure coding is real money, while the experience depends on small derived assets (thumbnails, metadata, a per-user index) and a reliable change log for multi-device sync. The question tests whether you separate the huge cold originals from the small hot data, and whether sync converges when devices edit offline.',
  assumptions: [
    'About 1,600 uploads per second on average and roughly 5,000 at the evening peak, when phones charge on Wi-Fi.',
    'All of a user\'s metadata (items, albums, change log, search index) fits comfortably on one partition: 500,000 items × ~1 KB ≈ 500 MB at the extreme.',
    'Clients can compute a SHA-256 of each photo locally before uploading.',
    'Originals are read rarely after the first month; thumbnails are read constantly while scrolling.',
  ],
  invariants: [
    'Within one user\'s library, identical bytes are stored once: one blob per (user, content hash).',
    'A library item exists only if its original has been fully uploaded and its hash verified by the server.',
    'Every metadata change for a user gets a position in that user\'s change log, and any device that applies the log from its sync token converges to the same library state.',
    'A blob is deleted only when no item in that user\'s library still references it.',
  ],
  estimates: [
    { quantity: 'Storage of originals', value: '600 PB, growing ~420 TB/day (140M × 3 MB)', decision: 'Use erasure coding (for example 10 data + 4 parity, 1.4× overhead) instead of 3× replication for originals: roughly 840 PB raw instead of 1.8 EB.' },
    { quantity: 'Duplicate upload attempts', value: '15% of 140M/day ≈ 21M/day ≈ 63 TB/day', decision: 'Check the content hash before upload so duplicates cost one small metadata call instead of bytes on the wire and in storage.' },
    { quantity: 'Thumbnails', value: '~30 KB each × 200B photos ≈ 6 PB, about 1% of originals', decision: 'Keep thumbnails on a hot, replicated tier and serve them through a CDN with signed URLs; keep originals on cheaper tiers.' },
    { quantity: 'New-device bootstrap', value: '200,000 items × ~200 B of metadata ≈ 40 MB, less once compressed', decision: 'A new device downloads metadata and a snapshot cursor first, then thumbnails on demand while scrolling; originals only when opened.' },
  ],
  approaches: [
    {
      id: 'per-user-content-addressed',
      name: 'Per-user content addressing, change log sync, tiered storage',
      stance: 'recommended',
      summary: 'Clients hash photos and ask before uploading; the server stores each user\'s blobs by content hash and records items and album edits in a per-user metadata partition with an ordered change log. Async workers create thumbnails and search metadata. Devices sync by pulling the change log from their last token. Originals move to colder, erasure-coded storage over time.',
      sketch: {
        caption: 'The phone checks the content hash with the library API, uploads only new bytes, and the API commits an item and change-log entry; workers make thumbnails and search data, and other devices pull changes from their sync token.',
        nodes: [
          { id: 'phone', label: 'Phone', kind: 'client', col: 0, row: 1 },
          { id: 'laptop', label: 'Laptop', kind: 'client', col: 0, row: 3 },
          { id: 'blob', label: 'Original blobs', kind: 'blob', col: 1, row: 0, note: 'tiered, erasure-coded' },
          { id: 'api', label: 'Library API', kind: 'service', col: 1, row: 2 },
          { id: 'meta', label: 'Metadata + log', kind: 'store', col: 2, row: 2, accent: true, note: 'partitioned by user' },
          { id: 'queue', label: 'Media queue', kind: 'queue', col: 3, row: 2 },
          { id: 'workers', label: 'Thumb + ML workers', kind: 'worker', col: 4, row: 2 },
          { id: 'search', label: 'Per-user index', kind: 'store', col: 5, row: 2 },
          { id: 'thumbs', label: 'Thumbnails', kind: 'blob', col: 2, row: 4, note: 'hot tier + CDN' },
        ],
        edges: [
          { from: 'phone', to: 'api', label: 'have hash?', step: 1 },
          { from: 'api', to: 'meta', label: 'hash lookup', step: 2 },
          { from: 'phone', to: 'blob', label: 'upload chunks', step: 3 },
          { from: 'api', to: 'blob', label: 'verify hash', style: 'read', step: 4 },
          { from: 'meta', to: 'queue', label: 'outbox', style: 'async', step: 5 },
          { from: 'queue', to: 'workers', style: 'async', step: 5 },
          { from: 'workers', to: 'search', label: 'labels', style: 'async', step: 5 },
          { from: 'workers', to: 'thumbs', label: 'sizes', style: 'async', step: 5 },
          { from: 'laptop', to: 'api', label: 'changes since', style: 'read', step: 6 },
          { from: 'laptop', to: 'thumbs', label: 'thumbs', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Ask before uploading', detail: 'The phone computes SHA-256 of the photo and sends (hash, size, capture time, local ID) for a batch of photos to the library API.' },
        { title: 'Dedupe within the user', detail: 'The API looks up each hash in the user\'s hash index. Known hashes are answered "already stored" (and the phone links its local photo to the existing item; no second item is created). Unknown hashes get a resumable upload session for the key (user, hash).' },
        { title: 'Upload only new bytes', detail: 'The phone uploads in chunks to object storage, resuming from the last confirmed chunk after any interruption. Uploads run on Wi-Fi and charging by default.' },
        { title: 'Verify and commit', detail: 'When the upload completes, the API verifies the stored object\'s hash and size, then in one transaction on the user\'s partition inserts the item row (hash, capture time, size), the hash index entry and a change-log entry with the next per-user sequence. Retries are idempotent because (user, hash) is unique.' },
        { title: 'Derive assets', detail: 'An outbox relay queues the new item. Workers generate thumbnails and a screen-sized preview, extract EXIF (time, GPS), reverse-geocode the place, run the classifier for labels, write them to the user\'s search index, and append "assets ready" to the change log.' },
        { title: 'Sync other devices', detail: 'Each device keeps a sync token (the last change-log sequence it applied). It long-polls or receives a nudge, then pulls changes since the token in pages and applies them to its local database. A new device first downloads a compact snapshot of current metadata plus the token it corresponds to.' },
        { title: 'Browse', detail: 'The timeline is rendered from local metadata ordered by capture time; thumbnails are fetched by signed CDN URL for the rows on screen and a little ahead. Originals are fetched only when a photo is opened.' },
        { title: 'Tier over time', detail: 'A lifecycle policy moves originals not accessed for 30 days to an infrequent-access, erasure-coded class, and older ones to an archive class with a retrieval delay of seconds to minutes. Thumbnails and previews stay hot, so browsing never touches cold tiers. Deleting an item moves it to trash with a change-log entry. After 30 days a purge job, in one transaction on the user\'s partition, removes the item and marks its hash index entry purging, then deletes the blob and finally removes the entry. A hash check that hits a purging entry answers "retry later", so a re-upload can never race the blob delete.' },
      ],
      components: [
        { name: 'Blob keys', choice: 'Content hash scoped to the user: (user ID, SHA-256)', why: 'Makes upload idempotent, dedupes re-backups for free, and keeps one user\'s data independent of every other user\'s.' },
        { name: 'Metadata partition', choice: 'All of one user\'s items, albums, hash index and change log on one partition of a transactional store', why: 'An upload commit or album edit is a single-partition transaction, and the per-user sequence is trivially ordered.' },
        { name: 'Change log and sync token', choice: 'Append-only per-user log with a monotonically increasing sequence; compacted into a snapshot periodically', why: 'Devices need "what changed since I last looked", not a full listing of 500,000 items.' },
        { name: 'Per-user search index', choice: 'Small inverted index per user (labels, places, dates) stored with the user\'s data', why: 'Queries never cross users, so a per-user index is small, fast and naturally private; no global index to secure.' },
        { name: 'Storage classes', choice: 'Erasure coding for originals, replicated hot tier for thumbnails, lifecycle tiering by last access', why: 'Originals are 99% of bytes and rarely read; thumbnails are 1% of bytes and almost all reads.' },
      ],
      failures: [
        { scenario: 'Upload completes but the API crashes before the commit transaction', response: 'The blob exists without an item. The client retries the commit (same user and hash), which succeeds. If the client never returns, a sweeper deletes blobs older than a day that no item references.' },
        { scenario: 'A reinstall triggers a 20,000-photo re-backup on thousands of phones at once', response: 'Hash checks are batched (hundreds per call) and are metadata reads only. Rate limit per user and spread work across hours; no bytes move for photos already stored.' },
        { scenario: 'Evening peak of uploads plus a backlog in the classifier', response: 'Uploads and commits stay fast because derived work is queued. Thumbnails are prioritized ahead of labels so the timeline is complete; search for brand-new photos lags until the queue drains.' },
        { scenario: 'A device has been offline longer than the change-log retention', response: 'The server has compacted those entries, so it answers "token too old" and the device does a full resync from the latest snapshot, diffing against its local state.' },
      ],
      winsWhen: 'Libraries are private, storage cost dominates, and users have several devices that must converge after offline edits.',
      costs: 'No savings across users from identical files, a change log and snapshot process to maintain, and archive-tier originals that take noticeably longer to open.',
    },
    {
      id: 'global-dedupe',
      name: 'Global content-addressed dedupe across users',
      stance: 'alternative',
      summary: 'Store each unique set of bytes once for the whole service, keyed by hash, with a reference count. Users\' items point to shared blobs.',
      flow: [
        { title: 'Global hash check', detail: 'Before upload, the server checks the global hash index; if present it just increments the reference count and links the item.' },
        { title: 'Reference-counted delete', detail: 'Deleting an item decrements the count; the blob is removed when the count reaches zero, via a delayed garbage collector.' },
      ],
      components: [
        { name: 'Global blob index', choice: 'Hash → (blob location, reference count)', why: 'One copy of each popular file (memes, forwarded images) no matter how many users have it.' },
      ],
      failures: [
        { scenario: 'An attacker uploads a guess of someone\'s private file', response: 'A skipped upload confirms that someone has that exact file. Mitigate by always uploading the bytes and deduping server-side afterwards, which gives up the bandwidth saving.' },
        { scenario: 'Reference count drifts from a crash between link and increment', response: 'Needs periodic mark-and-sweep reconciliation across the whole service before anything can be safely deleted.' },
      ],
      winsWhen: 'A large share of content is identical across users (forwarded media, stock images) and the privacy and deletion trade-offs are acceptable.',
      costs: 'A global, very hot index; reference counting and garbage collection across users; harder legal deletion guarantees; and a side channel that leaks whether a file exists unless uploads always send bytes.',
    },
  ],
  followUpNotes: [
    'With hash-before-upload, it costs about 20,000 small metadata lookups batched into a few dozen calls and zero byte transfer. Without it, about 60 GB of uploads and the same storage again. Mention batching, per-user rate limits, and that the phone keeps a local table of uploaded hashes so most checks never leave the device.',
    'Metadata first: a compact snapshot (tens of megabytes) plus its sync token, then thumbnails on demand for whatever is on screen and a little ahead, prefetching recent months in the background. Originals only when opened. Usable within seconds to a minute, not hours.',
    'Both changes reach the server as operations with their own change-log positions. Decide merge rules: a delete wins over an album add for the same item (a tombstone; the album entry is dropped), and the laptop sees the deletion when it pulls. Mention a recoverable trash (deleted items kept 30 days) as the safety net.',
    'Storing it once saves space but leaks existence (a skipped upload confirms someone has the file), couples deletion across users through reference counts, and complicates legal deletion. Per-user dedupe is the safer default; cross-user dedupe server-side, after full upload, is a possible later optimization.',
    'Lifecycle tiering by last access: infrequent-access after 30 days, archive later, all erasure-coded. Keep thumbnails and previews hot so browsing is unaffected, and show the preview immediately while an archived original is restored. Quantify erasure coding versus replication.',
  ],
  pitfalls: [
    'Treating it as a social photo app and designing feeds and follows instead of storage efficiency and sync.',
    'Uploading first and deduplicating afterwards, which wastes the bandwidth that hash-first checks save.',
    'Syncing by listing the whole library on every device instead of using a change log with tokens.',
    'Putting search in one global index and then having to enforce per-user privacy on every query.',
  ],
};

export default approach;
