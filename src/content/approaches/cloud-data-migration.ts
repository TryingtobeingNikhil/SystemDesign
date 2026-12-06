import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'cloud-data-migration',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed network time (~53 days), appliance count, delta share, file rate, manifest size and database snapshot/CDC numbers. Extended cutover to freeze file-store writes before the final delta pass, exempt only the reverse-CDC user from the source read-only state, and add reverse file copy so the two-week rollback covers files too.' },
  framing: 'A migration is a long-running distributed job with a correctness proof at the end. The question tests whether you start from a transfer-time estimate (and pick physical shipping when the math says so), track every object in a manifest, separate bulk copy from change capture, verify with checksums rather than hope, and plan cutover and rollback as rehearsed, reversible steps.',
  assumptions: [
    'Physical transfer appliances (rugged storage devices of roughly 300 TB usable each) can be filled on site, shipped, and ingested into cloud object storage, with about two weeks per round trip.',
    'The source file store can report size and modification time cheaply for each file, and offers either a change log or fast metadata scans.',
    'The source database supports a consistent snapshot at a known log position and log-based change data capture (CDC) from that position.',
    'Applications can switch their file and database endpoints through configuration within a few minutes.',
  ],
  invariants: [
    'Every source file is in exactly one of these states in the manifest: pending, in flight, copied, verified; cutover requires every non-deleted file to be verified at its latest source version.',
    'A file is marked verified only when the checksum computed from the source read equals the checksum computed by the target on ingest.',
    'CDC applies database changes in log order per row, starting exactly at the snapshot\'s log position, so no change is skipped or applied twice with a different result.',
    'At any moment exactly one side (source or target) accepts database writes.',
  ],
  estimates: [
    { quantity: 'All 4 PB over the network', value: '4 × 10¹⁵ B × 8 / 7 × 10⁹ bit/s ≈ 4.6 × 10⁶ s ≈ 53 days at perfect utilization', decision: 'Realistically 65 to 75 days with retries and contention, leaving no slack in 90 days for verification and rehearsals. Ship the cold 80% (3.2 PB) on about 11 appliances; send the hot 0.8 PB (~11 days) and deltas over the network.' },
    { quantity: 'Daily change volume', value: '2 TB/day ≈ 2,300 s of link time per day', decision: 'Deltas use under 3% of the link, so the network lane can keep the target current indefinitely once bulk copy is done.' },
    { quantity: 'Per-file overhead', value: '2 billion files over ~60 days ≈ 400 files/s sustained, average ~2 MB', decision: 'Per-request latency dominates small files, so the network lane needs hundreds of parallel streams and a manifest database (≈ 2 billion rows, ~400 GB) that can handle thousands of state updates per second.' },
    { quantity: 'Database volume', value: '20 TB snapshot ≈ 6 h at 7 Gbps; CDC at 5,000 writes/s × ~1 KB ≈ 40 Mbps', decision: 'The database goes over the network (no shipping), and CDC bandwidth is negligible; the hard part is the cutover window, not throughput.' },
  ],
  approaches: [
    {
      id: 'manifest-hybrid-cdc',
      name: 'Manifest-driven hybrid transfer with CDC and reversible cutover',
      stance: 'recommended',
      summary: 'Inventory every file into a manifest, ship cold data on appliances and stream hot data and deltas over the network, all verified by end-to-end checksums. Move the database with a snapshot plus log-based CDC, cut over by freezing writes and draining lag to zero, and keep reverse CDC running so the old environment stays current for rollback.',
      sketch: {
        caption: 'Files are inventoried into a manifest, then copied through a physical lane (cold data) and a network lane (hot data and deltas) and verified by checksum; the database moves by snapshot plus CDC, with reverse CDC after cutover for rollback.',
        nodes: [
          { id: 'src', label: 'Source files', kind: 'store', col: 0, row: 1, note: '4 PB, 2B files' },
          { id: 'manifest', label: 'Manifest', kind: 'store', col: 1, row: 0, accent: true, note: 'state + checksum' },
          { id: 'verifier', label: 'Verifier', kind: 'worker', col: 3, row: 0 },
          { id: 'workers', label: 'Copy workers', kind: 'worker', col: 2, row: 1, note: 'network lane' },
          { id: 'appliance', label: 'Shipped appliances', kind: 'external', col: 2, row: 2, note: 'cold 80%' },
          { id: 'target', label: 'Cloud storage', kind: 'blob', col: 4, row: 1 },
          { id: 'srcdb', label: 'Source DB', kind: 'store', col: 0, row: 4 },
          { id: 'cdc', label: 'CDC stream', kind: 'queue', col: 2, row: 4, accent: true, note: 'from snapshot LSN' },
          { id: 'tgtdb', label: 'Target DB', kind: 'store', col: 4, row: 4 },
        ],
        edges: [
          { from: 'src', to: 'manifest', label: 'inventory', step: 1 },
          { from: 'src', to: 'appliance', label: 'cold bulk', step: 2 },
          { from: 'appliance', to: 'target', label: 'ship + ingest', style: 'async', step: 2 },
          { from: 'manifest', to: 'workers', label: 'lease files', step: 3 },
          { from: 'workers', to: 'target', label: 'hot + deltas', step: 3 },
          { from: 'srcdb', to: 'cdc', label: 'snapshot + log', step: 4 },
          { from: 'cdc', to: 'tgtdb', label: 'apply in order', step: 4 },
          { from: 'verifier', to: 'target', label: 'checksums', style: 'read', step: 5 },
          { from: 'verifier', to: 'manifest', label: 'mark / requeue', step: 5 },
          { from: 'tgtdb', to: 'srcdb', label: 'reverse CDC', style: 'async', step: 6, bend: 3.6 },
        ],
      },
      flow: [
        { title: 'Inventory into a manifest', detail: 'Scan the source and record each file\'s path, size, modification time and assigned lane: physical if unchanged for six months, network otherwise. The manifest lives in a scalable database sharded by path hash and is the single source of truth for progress.' },
        { title: 'Physical lane for cold data', detail: 'Copy cold files onto appliances in parallel, computing a checksum from the bytes read at the source and storing it in the manifest. Appliances are encrypted, shipped, and ingested into cloud storage, where the target computes its own checksum per object. Files stay "in flight" until verified, so a lost or damaged device only means re-copying its files.' },
        { title: 'Network lane for hot data and deltas', detail: 'Hundreds of workers lease batches of manifest entries, read each file, compute its checksum while streaming, and upload with that checksum so the target rejects corrupted transfers. Uploads are idempotent (same key, overwrite), so a retry after a crash is safe. Change detection (the source change log, or a daily metadata scan comparing size and modification time with the manifest) re-queues modified files and records deletions.' },
        { title: 'Database snapshot plus CDC', detail: 'Take a consistent snapshot at log position L0, load it into the target, then stream changes from L0 onward. Apply them in log order per primary key (parallel across keys), idempotently, recording the last applied position. Monitor replication lag continuously.' },
        { title: 'Verify', detail: 'The verifier compares source and target checksums for every file and marks entries verified or re-queues them. Before cutover, a full reconciliation lists both sides, sorts by path, and diffs (path, size, checksum). For the database, compare row counts and hashes over primary-key ranges on both sides at the same log position.' },
        { title: 'Cut over and keep a way back', detail: 'In a rehearsed window: stop application writes to the database and the file store (the source database is set read-only for application users), let CDC lag reach zero, run a final file delta pass, record the final position, run fast verification on critical tables, switch application endpoints, start reverse CDC from target to source (its user is the only one allowed to write to the source), and open writes on the target. For two weeks the source database stays current via reverse CDC, and the network lane copies new and changed cloud files back to the source file store using the same manifest in the reverse direction.' },
      ],
      components: [
        { name: 'Manifest', choice: 'Sharded database with one row per file: state, source version (size, mtime), checksums, lane, attempts', why: 'Makes progress measurable, retries targeted, and "are we done?" a query rather than a guess. Copy work is resumable from it after any crash.' },
        { name: 'Transfer lanes', choice: 'Appliances for cold bulk, network for hot data and deltas', why: 'The estimate shows the network alone barely fits in 90 days; moving 80% of bytes physically frees the link for data that changes and for the database.' },
        { name: 'Integrity', choice: 'End-to-end checksums: computed from the source read, checked by the target on ingest', why: 'Catches corruption in transit, on the appliance, or in software; size and timestamps alone cannot prove content matches.' },
        { name: 'Database move', choice: 'Snapshot at a log position plus log-based CDC, then reverse CDC after cutover', why: 'Keeps the target within seconds of the source so the write freeze only has to drain a tiny lag, and reverse CDC keeps rollback possible without data loss.' },
        { name: 'Throttling', choice: 'Token-bucket rate limits on source reads and link usage, adjusted by time of day', why: 'The source is still in production; migration must never starve live traffic of disk or network.' },
      ],
      failures: [
        { scenario: 'A worker crashes after uploading a file but before marking it copied', response: 'The lease expires and another worker re-uploads the same key with the same checksum. The duplicate upload is harmless and the manifest ends in the right state.' },
        { scenario: 'A file changes while it is being copied', response: 'The worker records size and modification time before and after reading; if they differ, it discards the attempt and re-queues the file. Change detection also catches it on the next pass, so a torn copy never reaches verified.' },
        { scenario: 'Migration traffic slows production', response: 'Source read rate limits and link QoS cap migration usage during business hours. Bulk copy shifts to nights and weekends; the schedule has slack because cold data went physically.' },
        { scenario: 'CDC lag grows during a peak and cutover is due', response: 'Do not freeze writes until lag is below a threshold (for example 10 seconds), so the drain fits the 15-minute window. Parallelize apply by key while preserving per-row order; if lag will not shrink, postpone the window.' },
        { scenario: 'Corruption after cutover replicates to the old environment through reverse CDC', response: 'Reverse CDC protects against environment problems, not logical bugs. Keep point-in-time recovery on the target and retain the change log so you can restore to just before the bug and replay only good writes; optionally run reverse CDC with a delay of an hour or more.' },
      ],
      winsWhen: 'Data is in the petabytes, the link would barely finish in the deadline, systems stay in production during the move, and leadership needs proof of integrity plus a rollback path.',
      costs: 'Two transfer lanes, a large manifest database, appliance logistics, and weeks of CDC and reverse CDC to operate. Every cutover step needs a rehearsal.',
    },
    {
      id: 'network-only',
      name: 'Network-only transfer',
      stance: 'alternative',
      summary: 'Send everything over the network with the same manifest, checksums, CDC and cutover plan, but no appliances.',
      flow: [
        { title: 'Copy everything online', detail: 'Workers stream all 4 PB from the manifest, cold data first at night, hot data and deltas continuously.' },
        { title: 'Same verification and cutover', detail: 'Checksums, reconciliation, CDC and reverse CDC as in the recommended design.' },
      ],
      components: [
        { name: 'Link', choice: 'Temporarily add bandwidth (a second link or a higher tier)', why: 'Doubling usable bandwidth to 14 Gbps brings the bulk copy to about 27 days, which restores schedule slack.' },
      ],
      failures: [
        { scenario: 'Link outages or contention push transfer past the deadline', response: 'There is no parallel path, so any lost day of transfer directly delays cutover.' },
      ],
      winsWhen: 'The data set is a few hundred TB, or more bandwidth can be bought cheaply, so the network finishes with comfortable slack and you avoid appliance logistics and chain-of-custody concerns.',
      costs: 'At 4 PB and 7 Gbps, the schedule has almost no margin, migration competes with production traffic for months, and the link is a single point of failure for the plan.',
    },
  ],
  followUpNotes: [
    'Show the arithmetic: 4 PB at 7 Gbps is about 53 days at perfect utilization, more like 65 to 75 in practice. Physical shipping wins when transfer time approaches the deadline or the link must stay available for other traffic; then send cold, unchanging data physically and changing data over the network.',
    'Track source versions in the manifest and detect changes with the source change log or periodic metadata scans. "Caught up" means the backlog of changed files is small and stable relative to the daily change rate; a final delta pass during cutover closes the gap.',
    'End-to-end checksums: computed from the source read, verified by the target on ingest, recorded in the manifest. Then a full listing-and-diff reconciliation of both sides (a large sort and merge-join). Mismatches are re-queued automatically and escalated after repeated failures.',
    'Lower lag first; freeze writes; wait for CDC lag to hit zero; record the final position; quick verification; switch endpoints; start reverse CDC; open writes. Risks: lag that will not drain, applications still writing to the old side (enforce read-only at the database), DNS or connection pools caching the old endpoint, and sequences or auto-increment values not advanced on the target.',
    'Reverse CDC keeps the source current, but it also replicates the corruption. Rolling back needs point-in-time recovery to before the bug plus selective replay of good writes from the retained change log, or a delayed reverse replica. Strong answers note that rollback after writes on the new side is a migration in reverse, not a switch flip.',
  ],
  pitfalls: [
    'Skipping the transfer-time estimate and assuming the network will be fine.',
    'Using application dual writes to keep both databases in sync, which drifts on partial failures; log-based CDC is ordered and replayable.',
    'Verifying by file counts and sizes only, without content checksums.',
    'Treating cutover as one switch with no rehearsal and no reverse replication, so rollback means data loss.',
  ],
};

export default approach;
