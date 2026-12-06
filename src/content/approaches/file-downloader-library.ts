import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'file-downloader-library',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed transfer time, journal write rate and event rates, and checked resume, retry and Wi-Fi-only paths against the flow. Reworded the stitching invariant to match the documented no-validator-with-checksum resume path (a mix can never be reported Completed).' },
  framing: 'This is a client-side design question: the "system" is a library inside someone else\'s app. It tests API design (handles, states, observers), durable local state that survives process death, HTTP range semantics for safe resume, a scheduler with concurrency limits, retry policy, and integrity checks, all without flooding the app\'s UI thread.',
  assumptions: [
    'Servers usually support HTTP range requests and return an ETag or Last-Modified validator; the library must still work, more slowly, when they do not.',
    'The app may be killed at any moment without warning, so in-memory state can never be the only record of progress.',
    'A local embedded database (for example SQLite) and the file system are available; fsync is relatively expensive on mobile flash, so it is batched.',
    'The library runs while the app is in the foreground or holds a background execution grant; fully suspended transfers are delegated to the OS (see the alternative).',
  ],
  invariants: [
    'The journal never claims more bytes than are durably on disk: data is flushed before the committed offset is advanced.',
    'A download is reported Completed only after its bytes are verified (checksum if provided, otherwise size and validator) and atomically moved to the destination.',
    'A file stitched from two different versions of a remote file is never reported as Completed: a resume uses If-Range and a changed resource restarts from zero; without a validator, a resume is allowed only when a caller checksum will catch any mix, and otherwise it restarts.',
    'No more than the configured number of downloads run at once, overall and per host.',
  ],
  estimates: [
    { quantity: '20 GB over a 20 Mbps link', value: '20 × 10⁹ × 8 / 20 × 10⁶ ≈ 8,000 s ≈ 2.2 hours', decision: 'Interruptions are near certain on mobile, so durable, resumable progress is a core requirement, not an extra.' },
    { quantity: 'Journal commit granularity', value: 'every 1 MB or 1 s; at 2.5 MB/s that is ~2.5 small writes/s per download', decision: 'Meets the "re-download at most ~1 MB" target while keeping fsync and database writes cheap.' },
    { quantity: 'Raw read events', value: '64 KB reads at 100 Mbps ≈ 200 events/s per download, ~800/s for 4 downloads', decision: 'Coalesce progress off the UI thread and deliver at most 10 updates per second per download.' },
  ],
  approaches: [
    {
      id: 'journaled-ranged-scheduler',
      name: 'Journaled downloads with a ranged-request scheduler',
      stance: 'recommended',
      summary: 'Every enqueue creates a persistent record in a local journal and returns a handle. A scheduler starts downloads by priority within global, per-host and network-type limits. Workers fetch with Range and If-Range, write into a preallocated temp file, flush, then advance the committed offset. Retries use classified errors with exponential backoff and jitter. On completion the file is verified and atomically renamed.',
      sketch: {
        caption: 'The app enqueues through the manager, which persists a journal record; the scheduler hands slots to workers that fetch ranges, write to a temp file, commit offsets, and finally verify and rename into place while throttled progress flows back to the app.',
        nodes: [
          { id: 'app', label: 'App code', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Download\nmanager', kind: 'service', col: 2, row: 1, note: 'handles + observers' },
          { id: 'journal', label: 'Journal', kind: 'store', col: 3, row: 0, accent: true, note: 'SQLite, WAL' },
          { id: 'sched', label: 'Scheduler', kind: 'queue', col: 3, row: 2, note: '4 total, 2 per host' },
          { id: 'workers', label: 'Workers', kind: 'worker', col: 4, row: 1, accent: true },
          { id: 'server', label: 'HTTP server', kind: 'external', col: 5, row: 0 },
          { id: 'part', label: 'Temp .part file', kind: 'blob', col: 4, row: 3, note: 'preallocated' },
          { id: 'dest', label: 'Destination', kind: 'blob', col: 2, row: 3 },
        ],
        edges: [
          { from: 'app', to: 'api', label: 'enqueue', step: 1, bend: 1.3 },
          { from: 'api', to: 'journal', label: 'persist', step: 1 },
          { from: 'api', to: 'sched', label: 'queue', step: 2 },
          { from: 'sched', to: 'workers', label: 'slot free', step: 2 },
          { from: 'workers', to: 'server', label: 'Range + If-Range', step: 3 },
          { from: 'workers', to: 'part', label: 'write at offset', step: 4 },
          { from: 'workers', to: 'journal', label: 'commit offset', step: 4 },
          { from: 'api', to: 'app', label: 'progress ≤10/s', style: 'async', step: 5, bend: 1.3 },
          { from: 'part', to: 'dest', label: 'verify, rename', step: 6 },
        ],
      },
      flow: [
        { title: 'Enqueue and persist', detail: 'enqueue(request) validates the request, writes a journal row (id, url, destination, temp path, checksum, priority, constraints, state = Queued) and returns a DownloadHandle. If the caller passes an id that already exists, the existing handle is returned, so an app that re-enqueues on every launch does not create duplicates.' },
        { title: 'Schedule within limits', detail: 'The scheduler keeps a priority queue and starts a download only when a global slot (default 4) and a per-host slot (default 2) are free and constraints hold (for example Wi-Fi only). It listens to connectivity changes and moves blocked downloads to Paused(waiting for network) instead of failing them.' },
        { title: 'Request the next range', detail: 'For a fresh download the worker sends GET (or HEAD first for size and validators) and records ETag, Last-Modified and Content-Length. For a resume it sends Range: bytes=<committed>- with If-Range: <ETag>. 206 means continue; 200 means the resource changed, so truncate and start over; 416 means the offset is past the end, so re-check the size.' },
        { title: 'Write, flush, then commit', detail: 'Bytes are written at their offset into a temp file preallocated to the full size (which also fails early if the disk is too full). Every 1 MB or 1 second the worker flushes the file (fdatasync) and then updates committed_offset in the journal. A crash can leave extra bytes past the committed offset, never missing ones.' },
        { title: 'Report progress', detail: 'Workers publish raw byte counts to an in-memory aggregator off the UI thread. Observers receive coalesced updates (bytes, total, speed, state) on the executor they chose, at most 10 per second per download, plus every state transition immediately.' },
        { title: 'Verify and finish', detail: 'When all bytes are present, the worker checks the size, computes SHA-256 over the file if a checksum was supplied, flushes, and atomically renames the temp file to the destination. Only then is the journal row set to Completed and observers notified. A checksum mismatch deletes the temp file and retries once from zero before failing with an integrity error.' },
      ],
      components: [
        { name: 'Public API', choice: 'DownloadManager.enqueue(request) → DownloadHandle with pause, resume, cancel, observe(listener, executor); manager.restore() and list(tag) on launch', why: 'Handles give callers control without exposing threads. A typed state machine (Queued, Running, Paused(reason), Retrying(attempt, nextAt), Completed(path), Failed(error)) lets apps render accurate UI and distinguish "waiting for Wi-Fi" from "failed".' },
        { name: 'Journal', choice: 'Embedded database with downloads and segments tables, WAL mode', why: 'Survives process death, supports transactional state changes, and handles tens of small writes per second cheaply.' },
        { name: 'Resume safety', choice: 'Range with If-Range on a strong ETag (or Last-Modified), restart on 200', why: 'If-Range makes "resume only if unchanged" a single atomic server decision, so you never append new bytes to an old version.' },
        { name: 'Retry policy', choice: 'Error classification plus exponential backoff with full jitter (1 s base, 5 min cap), honoring Retry-After', why: 'Timeouts, resets, 408, 429 and 5xx are retried; 400, 401, 403, 404 and 410 fail fast (401 can call an auth-refresh hook). Jitter keeps thousands of devices from retrying in lockstep after an outage. Lost connectivity waits for a network signal and does not consume attempts; progress resets the attempt count.' },
        { name: 'Integrity', choice: 'Optional caller-supplied SHA-256, checked over the finished file', why: 'A streaming hash cannot survive a process restart or parallel segments without extra work, so hashing the complete file once is simpler and always correct; a 20 GB file takes tens of seconds on local flash, which is acceptable once per download.' },
      ],
      failures: [
        { scenario: 'App is killed between flushing bytes and committing the offset', response: 'On relaunch, restore() reads committed_offset, which is slightly behind the bytes on disk. The worker resumes from the committed offset and overwrites the extra bytes. At most ~1 MB is re-downloaded.' },
        { scenario: 'Crash after the rename but before the journal says Completed', response: 'On restore, a non-terminal record whose temp file is missing but whose destination exists with the expected size (and checksum, if given) is marked Completed. Otherwise the record restarts.' },
        { scenario: 'Server outage: hundreds of downloads fail at once', response: 'Each download backs off independently with jitter, and per-host slots cap how many hit the recovering server at once. Downloads to healthy hosts keep using the freed global slots.' },
        { scenario: 'Server has no range support or no validators', response: 'Without Accept-Ranges, a resume restarts from zero (and the library warns in diagnostics). Without a validator but with a caller checksum, it resumes and relies on the final hash; without either, it restarts, because stitching unverifiable bytes risks a corrupt file.' },
        { scenario: 'Disk fills up mid-download', response: 'Preallocation catches most cases up front. Otherwise the worker pauses the download with reason DiskFull, keeps the committed progress, and resumes when the app calls resume() or space is detected.' },
      ],
      winsWhen: 'The app needs control over prioritization, limits, integrity and progress, and runs in the foreground or with background execution time.',
      costs: 'You own a persistent state machine, platform-specific connectivity and power APIs, and edge cases in HTTP servers. Downloads stop when the OS suspends the app unless you add an OS-delegated path.',
    },
    {
      id: 'os-background-transfer',
      name: 'Delegate to the OS background transfer service',
      stance: 'alternative',
      summary: 'Hand each download to the operating system\'s background download facility, which keeps transferring while the app is suspended or terminated and wakes the app on completion. The library becomes a thin wrapper that maps OS events to handles.',
      flow: [
        { title: 'Submit to the OS', detail: 'The library creates a background transfer task with the URL and headers and stores the mapping from task ID to its own download ID in the journal.' },
        { title: 'Reattach on wake', detail: 'When the OS relaunches or resumes the app with completion events, the library looks up the mapping, verifies the file, moves it, and notifies observers.' },
      ],
      components: [
        { name: 'Mapping table', choice: 'Journal of OS task ID to library download ID and request metadata', why: 'The OS knows the transfer; only the library knows the caller\'s destination, checksum and tags.' },
      ],
      failures: [
        { scenario: 'OS defers the transfer for battery or network reasons', response: 'The library can only report "scheduled by system"; it cannot force progress or apply its own concurrency limits.' },
      ],
      winsWhen: 'Downloads must continue while the app is suspended or killed (large offline media, overnight sync), and fine-grained control over scheduling and parallel ranges matters less.',
      costs: 'Less control over priorities, per-host limits, retries and progress frequency; behavior differs by platform; and parallel segmented downloads are generally unavailable.',
    },
  ],
  followUpNotes: [
    'enqueue returns a handle with a stable id, persisted before returning. Observers receive a typed state machine (Queued, Running with bytes and total, Paused with a reason, Retrying with next attempt time, Completed with a path, Failed with a typed error) on a chosen executor. Strong answers mention idempotent enqueue by caller id and restore() on launch.',
    'The journal has the committed offset and the ETag; on launch the library resumes with Range and If-Range. 206 continues; 200 means the file changed, so it truncates and restarts. Explain why bytes are flushed before the offset is committed.',
    'Classify errors (transient network, 408, 429, 5xx versus 4xx and integrity failures), use exponential backoff with full jitter and a cap, honor Retry-After, do not count offline time as attempts, reset on progress, and give up after a bounded number of attempts or total time with a clear error.',
    'Parallel ranges help when one connection cannot fill the link (high latency, per-connection throttling), but they use per-host slots, add server load, and complicate state (a segments table with per-segment offsets). Integrity must be checked over the completed file (or per chunk if a manifest provides chunk hashes). Use them only for large files on servers that support ranges.',
    'The connectivity listener fires; the scheduler cancels the in-flight request, the worker flushes and commits the offset, and the download moves to Paused(waiting for Wi-Fi) with its slot freed for an eligible download. When Wi-Fi returns, it resumes with Range and If-Range. No retry attempts are consumed.',
  ],
  pitfalls: [
    'Keeping progress only in memory, so every app kill restarts multi-gigabyte downloads.',
    'Resuming with a plain Range request and no If-Range, silently stitching two versions of a file together.',
    'Firing a callback on the UI thread for every buffer read, which janks the app during large downloads.',
    'Retrying every error forever with a fixed delay, which hammers servers after outages and never surfaces a 404.',
  ],
};

export default approach;
