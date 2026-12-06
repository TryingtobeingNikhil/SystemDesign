import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'file-sync',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified estimates (500 PB, 250B files, ~1,200 commits/s, 25M connections), conflict and retry handling, and sketch. Closed a GC race where a chunk reported as present could be swept before commit: the ask and commit now refresh lastSeen in the namespace shard and GC tombstones transactionally; fixed a pitfall that contradicted storing chunk lists in metadata.' },
  framing: 'The question tests whether you separate metadata (the tree, versions, and an ordered change log) from bytes (content-addressed chunks), and whether you can make sync correct rather than merely fast: atomic commits, a cursor-based change feed that tolerates missed notifications, and conflict handling that never drops a user\'s edit.',
  assumptions: [
    'Files are mostly edited in place by ordinary applications, so the client sees "this file changed" and must work out which bytes changed itself.',
    'A user\'s files form one namespace. All devices of a user sync the same namespace, and namespaces do not interact (sharing is out of scope).',
    'Concurrent edits to the same file are rare per file but common across 100 million changes a day, so the conflict path must be correct, not fast.',
    'Object storage gives durable, immutable blobs; the metadata store gives transactions within a shard.',
  ],
  invariants: [
    'Another device never sees a partially uploaded file: a new version becomes visible only through a single atomic metadata commit that references chunks already stored.',
    'A commit based on a stale version never overwrites the newer one. It is kept as a separate conflicted copy.',
    'Every device that applies the change log in order from its cursor reaches the same tree as the server at that sequence number.',
    'A chunk referenced by any live or retained (30-day) version is never deleted.',
  ],
  estimates: [
    { quantity: 'Logical bytes stored', value: '50M users × 10 GB ≈ 500 PB', decision: 'Bytes go to an erasure-coded blob tier, never to the metadata database. Even modest dedupe within accounts saves petabytes, so chunks are content-addressed.' },
    { quantity: 'Metadata rows', value: '50M × 5,000 files ≈ 250 billion files, ~75 TB with revisions', decision: 'Shard metadata by namespace. Keeping a namespace on one shard lets one counter order its change log and one transaction cover a commit.' },
    { quantity: 'Upload for a small edit to a 2 GB file', value: '~4 MB with 4 MB content-defined chunks, versus 2 GB whole-file', decision: 'Chunking is mandatory for large files; content-defined boundaries keep an insertion from shifting every later chunk.' },
    { quantity: 'Change rate', value: '100M / day ≈ 1,200 commits/s average, ~5,000/s peak', decision: 'Commit load is small per shard; the harder problem is keeping ~25M devices connected for 10-second notifications, so notifications are tiny hints, not data.' },
  ],
  approaches: [
    {
      id: 'chunks-plus-journal',
      name: 'Content-addressed chunks, per-namespace journal, conditional commits',
      stance: 'recommended',
      summary: 'Clients split files into content-defined chunks named by SHA-256, upload only chunks the server lacks, then commit a new file version with a conditional write against the version they started from. Each namespace has an ordered change journal; devices are poked through a push channel and pull changes since their cursor.',
      sketch: {
        caption: 'Device A uploads missing chunks to the chunk store and commits a version through the metadata service; Device B is poked, pulls changes since its cursor, and downloads only the chunks it lacks.',
        nodes: [
          { id: 'devA', label: 'Device A', kind: 'client', col: 0, row: 2, note: 'local sync DB' },
          { id: 'meta', label: 'Metadata service', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'metadb', label: 'Metadata DB', kind: 'store', col: 1, row: 0, note: 'sharded by namespace' },
          { id: 'chunks', label: 'Chunk store', kind: 'blob', col: 2, row: 3, note: 'key = SHA-256', accent: true },
          { id: 'notify', label: 'Notification svc', kind: 'service', col: 3, row: 0 },
          { id: 'devB', label: 'Device B', kind: 'client', col: 5, row: 2, note: 'cursor = seq 812' },
        ],
        edges: [
          { from: 'devA', to: 'meta', label: 'which hashes?', step: 1 },
          { from: 'devA', to: 'chunks', label: 'PUT missing', step: 2 },
          { from: 'meta', to: 'metadb', label: 'commit if rev=N', step: 3 },
          { from: 'meta', to: 'notify', label: 'ns changed', style: 'async', step: 4 },
          { from: 'notify', to: 'devB', label: 'poke', style: 'async', step: 5 },
          { from: 'devB', to: 'meta', label: 'changes since', style: 'read', step: 6 },
          { from: 'devB', to: 'chunks', label: 'GET chunks', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Chunk, hash, and ask', detail: 'Device A splits the changed file into content-defined chunks (average 4 MB, min 1 MB, max 16 MB) and hashes each with SHA-256. It sends the list of hashes to the metadata service, which answers which ones the namespace does not already have and refreshes lastSeen on the chunk-index rows it reports as present.' },
        { title: 'Upload only missing chunks', detail: 'Using short-lived signed URLs, the device PUTs missing chunks straight to object storage. Each chunk upload is independent, so a dropped connection resumes at chunk granularity.' },
        { title: 'Commit the version conditionally', detail: 'The device sends commit(fileId, baseRevision, chunkList, size, clientCommitId). In one shard-local transaction the service checks every chunk is live in the namespace\'s chunk index (adding rows for newly uploaded chunks after a HEAD against object storage) and refreshes its lastSeen, checks the file\'s current revision equals baseRevision, writes the new revision, and appends a journal entry with the next sequence number for the namespace. A mismatch takes the conflict path instead (see failures).' },
        { title: 'Publish a hint', detail: 'After the commit, the service publishes "namespace N is at sequence S" to the notification service. The hint carries no file data.' },
        { title: 'Poke online devices', detail: 'Each online device keeps one long-lived connection (WebSocket or long poll) to the notification tier, which forwards the hint. Devices also poll every few minutes as a backstop, so a lost hint only delays sync.' },
        { title: 'Pull changes since the cursor', detail: 'Device B requests journal entries after its stored cursor, paginated. It applies them in order to its local database, which tracks three views: the last synced tree, the server tree, and the local disk.' },
        { title: 'Download missing chunks', detail: 'For each new revision Device B fetches only chunks it does not already have locally, reassembles the file in a temp location, verifies the file hash, and atomically renames it into place.' },
      ],
      components: [
        { name: 'Chunking', choice: 'Content-defined chunking with a rolling hash, average 4 MB', why: 'Fixed-size chunks shift every boundary after an insertion, turning a one-line edit into a full re-upload. Content-defined boundaries move only near the edit.' },
        { name: 'File identity', choice: 'Stable fileId with name and parentId as attributes', why: 'Renames and moves become small metadata changes, and a rename on one device does not conflict with an edit on another.' },
        { name: 'Metadata store', choice: 'Relational shards keyed by namespace: files, revisions (chunk lists), and a journal(ns, seq, op)', why: 'A commit needs a multi-row transaction (check base revision, write revision, append journal) and the journal needs a strict per-namespace order. Both are easy inside one shard.' },
        { name: 'Chunk store', choice: 'Object storage, key = namespace + SHA-256', why: 'Immutable, content-addressed blobs make uploads idempotent and dedupe free within the namespace. Bytes never touch the metadata tier.' },
        { name: 'Change feed', choice: 'Cursor (last applied sequence) per device, pull-based', why: 'Pull by cursor is correct no matter how many notifications were lost or how long the device was offline; push only decides when to pull.' },
        { name: 'Garbage collection', choice: 'Mark-and-sweep per namespace with a grace period, not live reference counts', why: 'Refcounts drift on crashes and retries. Periodically mark chunks reachable from live and 30-day retained versions. For each unmarked chunk, a shard transaction tombstones its index row only if lastSeen is older than 24 hours; only then is the object deleted. Because the ask and the commit refresh lastSeen in the same shard, a chunk a device was just told exists cannot be tombstoned under it, and a commit that finds a tombstoned chunk treats it as missing so the device re-uploads.' },
      ],
      failures: [
        { scenario: 'Device uploads all chunks, then crashes before committing', response: 'Nothing is visible to other devices because the commit never happened. The chunks are unreferenced; they are reused if the device retries, or collected by GC after the 24-hour grace period.' },
        { scenario: 'Commit succeeds but the response is lost, and the device retries', response: 'The retry carries the same clientCommitId, so the service returns the existing revision instead of comparing baseRevision again. Without this, the retry would look stale and create a bogus conflicted copy of the device\'s own edit.' },
        { scenario: 'Concurrent edit: baseRevision no longer matches', response: 'The service commits the incoming version as a new sibling file, "report (conflicted copy, Laptop 2, date)", in the same folder and journals it. Both edits survive and the user resolves them. Edit-versus-delete keeps the edited file.' },
        { scenario: 'Notification tier restarts and 25M devices reconnect at once', response: 'Clients reconnect with exponential backoff and jitter, and the tier sheds load by telling clients to fall back to slow polling. Sync correctness is unaffected because pulls use cursors.' },
        { scenario: 'Device offline longer than journal retention (journal compacted after 90 days)', response: 'The cursor is rejected as too old. The device fetches a full snapshot of the namespace tree, diffs it against its synced view, and resumes from the snapshot\'s sequence number.' },
      ],
      winsWhen: 'Files are large or edited in place, devices go offline for long periods, and you need exact, auditable sync with cheap incremental transfers.',
      costs: 'Client complexity is high: chunking, a local three-way state database, and careful rename and conflict handling. GC needs a grace period and periodic full marks, and chunk metadata adds billions of small references.',
    },
    {
      id: 'whole-file-versions',
      name: 'Whole-file versions with object versioning',
      stance: 'alternative',
      summary: 'Upload every changed file whole as a new object version, and keep only a file table plus the same per-namespace journal for change notification and conflicts. No chunk layer, no chunk GC.',
      flow: [
        { title: 'Upload the whole file', detail: 'The client uploads the new content as one object (multipart for large files) under a fresh version key.' },
        { title: 'Commit and notify', detail: 'Same conditional commit against baseRevision and the same journal and cursor-based pull as the recommended design.' },
      ],
      components: [
        { name: 'Storage', choice: 'One object per file version, old versions expired after 30 days by a lifecycle rule', why: 'Retention and deletion become storage-native policies instead of a custom GC.' },
      ],
      failures: [
        { scenario: 'A user repeatedly saves a 2 GB file', response: 'Each save uploads and stores 2 GB. Bandwidth and the 30-day version retention multiply quickly; this is where chunking pays for itself.' },
      ],
      winsWhen: 'Files are mostly small office documents and photos (a few MB), so whole-file transfer costs little and the simpler server and client are worth more than incremental sync.',
      costs: 'Large-file edits re-upload and re-store everything, interrupted large uploads restart at multipart-part granularity, and there is no dedupe between versions.',
    },
  ],
  followUpNotes: [
    'Walk through content-defined chunking, hashing, the "which hashes are missing" call, and uploading only those chunks. Explain why fixed-size chunks fail on insertions and that the commit is a metadata-only operation listing chunk hashes.',
    'Separate the hint from the data: a long-lived connection delivers "namespace at sequence S", and devices pull journal entries after their cursor. A week-offline phone just pages through the journal (or takes a snapshot if the cursor is older than retention). Mention the periodic poll backstop.',
    'Conditional commit on baseRevision detects the conflict; the losing commit becomes a conflicted copy so both edits survive. Strong answers cover the retry-with-clientCommitId case that would otherwise create a fake conflict, and edit-versus-delete.',
    'Deleting moves files to a 30-day retained state; space is reclaimed by mark-and-sweep after retention ends, only for chunks no live or retained version references. Mention the grace period (a lastSeen timestamp refreshed by the ask and the commit, checked transactionally before a chunk is tombstoned) that protects chunks a device was told exist but has not committed yet.',
    'Cross-user dedupe saves storage, but if the client skips uploading known chunks it reveals whether anyone already has a file (a confirmation side channel), and it couples users\' data for deletion and per-user encryption. Keep client-visible dedupe within a namespace; if global dedupe is wanted, do it server-side after upload.',
  ],
  pitfalls: [
    'Storing file bytes in the metadata database, so it has to grow with 500 PB of content.',
    'Using last-writer-wins on file versions, which silently destroys one of two offline edits.',
    'Treating push notifications as the source of truth, so a missed message means a device never syncs.',
    'Reference-counting chunks synchronously and then deleting a chunk that an in-flight upload was told already existed.',
  ],
};

export default approach;
