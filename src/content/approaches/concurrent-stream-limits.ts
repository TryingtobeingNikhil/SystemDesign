import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'concurrent-stream-limits',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified heartbeat, lease, state and latency estimates, the single-key CAS race, session-id and device-id idempotency, and the provisional cross-region path. Fixed the overload response: issuing 5-minute tokens while shedding renewals would have let 100-second leases expire under live streams and over-admit, so leases are now extended to match, with the slower slot release stated as the cost.' },
  framing: 'This is a distributed semaphore with unreliable holders. The count must be decided atomically per account (two TVs racing), slots must free themselves when a holder disappears (leases, not just "stop" calls), and enforcement must not depend on trusting the client. The second half is choosing where to bend: across regions and during outages you trade a little over-admission for never blocking paying customers. It differs from a viewer count, which only estimates presence; here a decision is made and enforced per stream.',
  assumptions: [
    'Each account has a home region holding its authoritative session record; most streams start in the home region.',
    'Players send a heartbeat while playing and can be stopped by refusing to renew a short-lived playback token that the license server or CDN checks.',
    'Every device has a stable device id, and each playback attempt carries a client-generated session id that is reused on retries.',
    'The session store offers linearizable single-key compare-and-set within a region (quorum replication across zones).',
  ],
  invariants: [
    'Within the home region, an account never has more live (unexpired) sessions than its plan allows; the compare-and-set on the account record enforces it.',
    'A device holds at most one session per account: starting again from the same device replaces its session instead of adding one.',
    'A session whose lease expires stops counting toward the limit, so a vanished device frees its slot within one lease period (100 seconds).',
    'Playback continues only while the stream holds a valid token, and tokens are issued only for sessions present in the account record (or provisional ones during a home-region outage).',
  ],
  estimates: [
    { quantity: 'Heartbeat rate', value: '40M streams ÷ 40 s ≈ 1M renewals/s globally', decision: 'Renewals, not play starts, size the store. Make each a single-key in-memory conditional update and shard by account id; about 15-20 shards per region at ~50k writes/s each.' },
    { quantity: 'Lease length', value: 'Heartbeat every 40 s, lease 100 s (2.5 missed heartbeats)', decision: 'Meets the 2-minute release target while tolerating one lost heartbeat on a flaky network without killing playback.' },
    { quantity: 'Session state', value: '40M sessions × ~100 B ≈ 4 GB', decision: 'Fits in memory; replicate for availability rather than shard for size.' },
    { quantity: 'Admission latency', value: 'In-region round trip a few ms; cross-region 80-150 ms', decision: 'Home-region starts can check synchronously. Starts from another region cannot fit 100 ms synchronously, so they admit provisionally from a replicated view and confirm with the home region asynchronously.' },
  ],
  approaches: [
    {
      id: 'home-region-leases',
      name: 'Per-account lease record with compare-and-set, enforced by short-lived tokens',
      stance: 'recommended',
      summary: 'Keep one record per account in its home region listing active sessions with lease expiry times. Starts and renewals are compare-and-set updates on that record. Admission returns a playback token valid for two minutes; the player renews it with each heartbeat, so a removed or expired session stops playing on its own.',
      sketch: {
        caption: 'Devices start and renew sessions through a stream service that compare-and-sets a per-account lease record; playback needs a short-lived token, and other regions get an async view for provisional starts.',
        nodes: [
          { id: 'phone', label: 'Phone', kind: 'client', col: 0, row: 0 },
          { id: 'tv', label: 'TV player', kind: 'client', col: 0, row: 1 },
          { id: 'svc', label: 'Stream service', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'plan', label: 'Plan limits', kind: 'cache', col: 2, row: 0 },
          { id: 'store', label: 'Account sessions', kind: 'store', col: 3, row: 1, accent: true, note: 'home region, CAS' },
          { id: 'gate', label: 'License / CDN', kind: 'edge', col: 1, row: 2, note: 'checks token' },
          { id: 'regions', label: 'Other regions', kind: 'store', col: 4, row: 1, note: 'read-only view' },
          { id: 'lease', label: 'lease 100 s,\nheartbeat 40 s', kind: 'note', col: 3, row: 2 },
        ],
        edges: [
          { from: 'tv', to: 'svc', label: 'start', step: 1, bend: -0.9 },
          { from: 'svc', to: 'plan', label: 'limit', style: 'read' },
          { from: 'svc', to: 'store', label: 'CAS admit', step: 2 },
          { from: 'tv', to: 'gate', label: 'token', step: 3 },
          { from: 'tv', to: 'svc', label: 'heartbeat', step: 4, bend: 0.9 },
          { from: 'phone', to: 'svc', label: 'stop TV', step: 5 },
          { from: 'store', to: 'regions', label: 'account view', style: 'async', step: 6 },
        ],
      },
      flow: [
        { title: 'Device asks to start', detail: 'The player sends account id, device id and a fresh session id. The stream service in the nearest region routes the call to the account\'s home region (usually the same region) and reads the plan limit from a cached plan table.' },
        { title: 'Atomic admission', detail: 'The service reads the account record (version plus a list of sessions with device id and lease expiry), drops expired sessions, then: if this device already has a session, replaces it; else if live sessions are below the limit, adds the new one with lease = now + 100 s; else refuses and returns the active devices. The write is a compare-and-set on the version, retried a few times on conflict. If the session id is already present (a retry), it returns the earlier result.' },
        { title: 'Issue a playback token', detail: 'On admission the service returns a signed token bound to account, session and device, valid for 2 minutes. The license server and CDN check it before handing out keys or segments, so a modified client that skips heartbeats stops playing when its token expires.' },
        { title: 'Heartbeat and renew', detail: 'Every 40 seconds (with jitter) the player sends a heartbeat. The service extends the session\'s lease with a conditional update that succeeds only if the session is still in the record, and returns a fresh token. If the session is gone, renewal fails and the player shows "playback stopped on this device".' },
        { title: 'Release or remote stop', detail: 'Pressing stop or closing the app deletes the session immediately. A remote stop from another device deletes the target session; the target stops at its next renewal (within 2 minutes), or sooner if a push message reaches it.' },
        { title: 'Replicate a view for other regions', detail: 'Account records are replicated asynchronously to other regions as a read-only view. A start in a non-home region admits provisionally if that view shows a free slot, records the provisional session locally, and confirms with the home region in the background; if the home region refuses, the next renewal fails and that stream stops within about a minute.' },
      ],
      components: [
        { name: 'Session record', choice: 'One record per account in an in-memory, quorum-replicated store, sharded by account id', why: 'All sessions for an account sit under one key, so a single compare-and-set makes the count-and-admit decision atomic without distributed locks.' },
        { name: 'Liveness', choice: 'Leases with expiry, renewed by heartbeats', why: 'A crashed or offline device never sends "stop", so slots must expire on their own. Expired entries are pruned lazily during the next update for that account.' },
        { name: 'Enforcement', choice: 'Short-lived playback tokens checked by license server and CDN', why: 'Admission alone trusts the client to stop. Tying content access to a token that is renewed only for live sessions enforces the limit server-side.' },
        { name: 'Idempotency', choice: 'Client-generated session id plus one session per device id', why: 'Retries after a lost response and app restarts on the same device cannot consume extra slots.' },
        { name: 'Cross-region policy', choice: 'Home region authoritative; provisional admission elsewhere, confirmed asynchronously', why: 'Keeps the start path under 100 ms for travelers while bounding over-admission to the confirmation delay.' },
      ],
      failures: [
        { scenario: 'The admission write commits but the response to the TV is lost', response: 'The TV retries with the same session id. The service finds that session already present and returns the same admission and a token, so no second slot is used.' },
        { scenario: 'Two TVs press play on the last free slot at the same moment', response: 'Both read version 7 with one live session. The first compare-and-set writes version 8 with two sessions; the second fails, rereads version 8, sees the limit reached and refuses with the device list.' },
        { scenario: 'The session store in the home region is unavailable for a minute', response: 'Renewals fail open: the service issues renewed tokens without updating leases, and when the store returns, leases are treated as extended by the outage so active streams are not expired. New starts are admitted only if the last replicated view shows a free slot, accepting brief over-admission.' },
        { scenario: 'After a regional failover, millions of players reconnect and renew at once', response: 'Heartbeats carry jitter, tokens still have up to 2 minutes left, and under load the service issues tokens with longer validity (for example 5 minutes) and extends leases to match, so shed or delayed renewals do not expire sessions that are still playing and let extra starts in. Admission calls get priority over renewals. The cost is that, in this degraded mode, a vanished device holds its slot for up to 5 minutes instead of 2.' },
        { scenario: 'A premiere drives 100,000 starts per second', response: 'Starts are spread across millions of accounts and therefore across shards; each is one or two small conditional writes. The plan table is cached, so the only shared hot spot is the token signing, which is stateless and scales horizontally.' },
      ],
      winsWhen: 'The limit is a product promise worth enforcing precisely, most accounts stream from one region, and you can gate content access on a renewable token.',
      costs: 'A million small writes per second for heartbeats, a home-region dependency for authoritative decisions, and careful grace rules so outages do not stop paying customers mid-episode.',
    },
    {
      id: 'region-local-crdt-counts',
      name: 'Region-local leases with merged counts',
      stance: 'alternative',
      summary: 'Each region keeps the sessions it admitted and admits based on its own sessions plus the latest replicated counts from other regions (a per-region counter merged like a CRDT). Excess streams found after merging are stopped by refusing their next renewal.',
      flow: [
        { title: 'Admit locally', detail: 'A region admits if its own live sessions plus the last known counts from other regions are below the limit.' },
        { title: 'Replicate counts', detail: 'Every few seconds, regions exchange per-account live counts; each region owns its own counter, so merging never conflicts.' },
        { title: 'Resolve excess', detail: 'If the merged total exceeds the limit, the newest sessions are refused at their next renewal.' },
      ],
      components: [
        { name: 'Counts', choice: 'Per-region counters per account, merged by taking each region\'s latest value', why: 'No cross-region call on the start path and no single home region to lose.' },
      ],
      failures: [
        { scenario: 'Regions partitioned from each other', response: 'Each admits against stale counts; an account can exceed its limit by up to one stream per region until the partition heals.' },
        { scenario: 'A stream is stopped after it started', response: 'A user may see playback cut after a minute, which is worse than a clear refusal at start; reserve it for real excess.' },
      ],
      winsWhen: 'Accounts are often used from several regions at once, or availability of every region independently matters more than precise limits.',
      costs: 'Over-admission that is systematic during partitions, streams stopped after they started instead of refused up front, and more complex reasoning about which stream to stop.',
    },
  ],
  followUpNotes: [
    'A session entry under the account key: session id, device id, start time, lease expiry. The player heartbeats every 40 seconds to extend a 100-second lease, and expired entries are ignored and pruned. The phone in the tunnel simply stops renewing, so its slot frees within 100 seconds. Strong answers mention why an explicit "stop" call is not enough.',
    'Both requests do read-modify-write on the same account record with compare-and-set on its version. Only one write wins; the loser rereads, sees the limit reached and is refused. Point out that a separate counter plus a separate session list would need a transaction, which is why everything sits under one key.',
    'Sessions are keyed by device id, so a restart from the same device replaces its old session, and the client reuses the session id when retrying the same start so a retry is recognized. A different device always needs a new slot.',
    'Either refuse (strict, but blocks a paying customer because of your outage) or admit provisionally from the last replicated view and reconcile later (risking one extra stream for a short time). Given the stated tolerance, admit provisionally, cap provisional sessions per account, and stop extras at the next renewal once the home region confirms.',
    'Decide the product rule explicitly. A reasonable answer: new starts follow the new limit immediately; existing streams over the limit are allowed to finish the current title or a grace period, after which renewals for the newest sessions are refused until the count fits. Enforcement happens at renewal, so no extra machinery is needed.',
  ],
  pitfalls: [
    'Counting streams with an increment on start and a decrement on stop, so every crashed device leaks a slot forever.',
    'Doing "read count, then insert session" as two separate operations, letting racing devices both get in.',
    'Relying on the client to stop playback when told, with no server-side token that expires.',
    'Requiring a synchronous cross-region round trip on every start, blowing the latency budget and making every region depend on one.',
  ],
};

export default approach;
