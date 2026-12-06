import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'oncall-escalation',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified storm, page-rate and timer estimates, the conditional ack-versus-timer transition and fenced timer shards. Fixed a lost-page window (incident created at ingest separately from its timer and outbox rows) by creating the incident in the same transaction, and replaced the region-failover claim that monitoring would resend already-accepted alerts with a synchronously replicated alert log that the standby replays.' },
  framing: 'The question tests durable timers and state machines under failure. Every incident is a small state machine (triggered, acknowledged, resolved, with an escalation level) driven by two kinds of events that race: humans acknowledging and timers firing. Strong answers store timers as data rather than in memory, make every transition a conditional write, use an outbox so a committed decision always becomes a page, and treat third-party providers as unreliable.',
  assumptions: [
    'Incident volume is modest in absolute terms (thousands per minute at worst), so one strongly consistent, replicated database can hold incidents, timers and the outbox.',
    'Duplicate pages are acceptable; missing pages are not. Every design choice leans toward at-least-once.',
    'Schedules change rarely compared to how often they are read, so who-is-on-call can be precomputed.',
    'Contact methods per user: push app, SMS, voice; users choose delays per method (push now, SMS after 1 minute, call after 3).',
  ],
  invariants: [
    'Every incident in the triggered state has exactly one live escalation timer for its current level.',
    'A transition happens only from the state it was decided in: an acknowledged or resolved incident is never escalated.',
    'Every page the engine decides to send is written in the same transaction as the decision, so it is eventually attempted even if the deciding process crashes.',
    'Each page attempt ends either in a delivery receipt, an acknowledgement, or a retry on another channel or provider.',
  ],
  estimates: [
    { quantity: 'Alert storm', value: '50,000 alerts / 120 s ≈ 420 alerts/s', decision: 'Dedupe at ingest by (service, dedup key) with a conditional insert, so work scales with incidents (perhaps 2,000 across 500 teams), not alerts.' },
    { quantity: 'Pages in the storm', value: '~2,000 incidents × ~3 contact methods ≈ 6,000 notifications in a few minutes, ~50/s', decision: 'Fits within typical provider rate limits if sent through per-provider rate-limited queues, but bundling per user is still needed for usability.' },
    { quantity: 'Live timers', value: 'Thousands of open incidents, one timer each', decision: 'A timers table with an index on due time, scanned every second by sharded workers, meets the 15-second firing bound; no separate scheduler cluster is needed.' },
    { quantity: 'Schedule lookups', value: '20,000 teams, each read on every page; materialized shifts for 14 days ≈ a few hundred thousand rows', decision: 'Precompute shift intervals in UTC whenever a rotation or override changes; the page path is an indexed interval lookup.' },
  ],
  approaches: [
    {
      id: 'db-state-machine-durable-timers',
      name: 'Incident state machine with database timers and an outbox',
      stance: 'recommended',
      summary: 'Each incident is a row with state, escalation level and a version. Every transition is a single transaction that conditionally updates the row, inserts the next timer, and inserts outbox rows for pages. Timer workers fire due timers with the same conditional update, so acknowledgements and escalations cannot both win. A dispatcher drains the outbox to rate-limited provider queues with failover.',
      sketch: {
        caption: 'Alerts are deduplicated into incidents; the engine reads on-call shifts and commits state, timer and outbox rows together; timer workers escalate conditionally; a dispatcher sends pages and acknowledgements stop escalation.',
        nodes: [
          { id: 'mon', label: 'Monitoring', kind: 'external', col: 0, row: 1 },
          { id: 'ingest', label: 'Ingest API', kind: 'edge', col: 1, row: 1, note: 'dedup key' },
          { id: 'engine', label: 'Incident\nengine', kind: 'service', col: 2, row: 1 },
          { id: 'shifts', label: 'On-call shifts', kind: 'store', col: 2, row: 0, note: 'UTC intervals' },
          { id: 'db', label: 'Incident DB', kind: 'store', col: 3, row: 1, accent: true, note: 'state, timers, outbox' },
          { id: 'timers', label: 'Timer workers', kind: 'worker', col: 3, row: 0, accent: true, note: 'leased shards' },
          { id: 'dispatch', label: 'Dispatcher', kind: 'worker', col: 4, row: 1 },
          { id: 'providers', label: 'SMS / voice / push', kind: 'external', col: 5, row: 1 },
          { id: 'eng', label: 'Engineer', kind: 'client', col: 5, row: 3 },
        ],
        edges: [
          { from: 'mon', to: 'ingest', label: 'POST alert', step: 1 },
          { from: 'ingest', to: 'engine', label: 'new incident' },
          { from: 'engine', to: 'shifts', label: 'who is on call', style: 'read', step: 2 },
          { from: 'engine', to: 'db', label: 'transaction', step: 3 },
          { from: 'db', to: 'dispatch', label: 'outbox', style: 'async', step: 4 },
          { from: 'dispatch', to: 'providers', label: 'send', step: 4 },
          { from: 'providers', to: 'eng', label: 'page' },
          { from: 'timers', to: 'db', label: 'cond. escalate', step: 5 },
          { from: 'eng', to: 'engine', label: 'ack', step: 6, bend: 0.6 },
        ],
      },
      flow: [
        { title: 'Ingest and dedupe the alert', detail: 'Monitoring posts an alert with a service key and a dedup key. The ingest API writes the raw alert durably (replicated across zones, and also appended to a small alert log in the standby region) before returning 202, then hands it to the engine. The engine processes each alert until it commits: if an open incident for (service, dedup key) exists, the alert is attached to it and no new page is sent; otherwise the incident is created in step 3.' },
        { title: 'Find the targets', detail: 'The engine loads the service\'s escalation policy and looks up level-1 targets in the materialized shifts table: the interval covering now for each schedule layer, with overrides taking precedence.' },
        { title: 'Commit state, timer and pages together', detail: 'In one transaction: conditionally insert the incident for (service, dedup key) as triggered at level 1 with version v, insert a timer row (incident, level 1, version v, due now + 5 min), and insert outbox rows for each target and contact method with their per-method delays. If the transaction commits, the pages and the escalation are both guaranteed to happen. If the engine crashes before it commits, the alert is reprocessed and the conditional insert creates the incident then; because creation and the first pages are one transaction, there is no window where an incident exists without its pages.' },
        { title: 'Dispatch pages', detail: 'The dispatcher claims outbox rows whose send time has come, routes them to per-channel, per-provider queues with rate limits, and records each attempt and provider message id. Provider delivery receipts and failures are written back to the attempt rows.' },
        { title: 'Fire due timers', detail: 'Timer workers each hold a lease on a shard of the timers table (with a fencing token) and poll for rows due within the next second. Firing is a conditional update: move to level 2 only if the incident is still triggered at level 1 with version v. On success, the same transaction inserts the level-2 timer and outbox rows. On failure (already acknowledged or escalated), the timer is simply deleted.' },
        { title: 'Acknowledge from any channel', detail: 'Push app button, SMS reply code, or voice keypress reaches the engine, which runs a conditional update from triggered to acknowledged. Pending outbox rows for that incident are cancelled, and the live timer becomes a no-op when it fires.' },
      ],
      components: [
        { name: 'Incident DB', choice: 'Strongly consistent SQL database with synchronous replication across three zones', why: 'Conditional updates and multi-row transactions (state + timer + outbox) are the whole correctness story, and volumes are small enough for one cluster.' },
        { name: 'Durable timers', choice: 'Timer rows indexed by due time, polled by leased shard workers', why: 'Timers survive any process crash, firing is idempotent, and lag is bounded by the poll interval plus lease takeover time.' },
        { name: 'Transactional outbox', choice: 'Pages written as rows in the same transaction as the decision', why: 'Removes the crash window between "decided to page" and "sent to a provider".' },
        { name: 'Materialized shifts', choice: 'Shift intervals in UTC computed from rotations in the team\'s IANA time zone', why: 'Daylight saving and override logic run once at edit time; the page path is a simple interval lookup.' },
        { name: 'Provider routing', choice: 'Two SMS and voice providers behind per-provider queues, health scores and circuit breakers', why: 'Providers fail in different ways, including silently; switching must be automatic.' },
      ],
      failures: [
        { scenario: 'Timer worker dies at minute 4 (partial failure)', response: 'Its shard lease expires after ~10 seconds and another worker takes the shard. The timer row is still there and fires at minute 5 within the 15-second bound. If the old worker was mid-fire and resumes, its fencing token is stale and its conditional update fails, so the incident cannot escalate twice.' },
        { scenario: 'Dispatcher crashes after calling the provider but before recording the attempt', response: 'The outbox row is reclaimed and sent again: a duplicate page, which the requirements accept. Providers that support idempotency keys get (incident, level, user, method, attempt) to suppress the duplicate.' },
        { scenario: 'Alert storm of 50,000 alerts in 2 minutes (overload)', response: 'Dedupe collapses alerts into incidents at ingest. Per-user bundling sends the first 3 pages normally and then one summary page per few minutes ("14 more incidents"). High-urgency services are dispatched first; low-urgency incidents are held until business hours per policy. Ingest stays fast because it only does a durable write and a conditional insert.' },
        { scenario: 'Provider accepts messages but stops delivering', response: 'Each attempt expects a delivery receipt within 60 seconds. Missing receipts lower the provider\'s health score; past a threshold the breaker routes new SMS to the secondary, and individual pages with no receipt are retried on the other provider and on the next contact method. A synthetic canary page to a test number every minute catches silent failure even when traffic is low.' },
        { scenario: 'The whole primary region fails', response: 'A standby region with an asynchronously replicated database takes over. Incident state from the last few seconds may be missing, so the standby replays the synchronously replicated alert log from shortly before the failure through the same idempotent dedupe: no accepted alert is lost, and some incidents may page twice, which is acceptable. An external heartbeat (a dead man\'s switch hosted elsewhere) pages the platform\'s own on-call if the system stops answering.' },
      ],
      winsWhen: 'Incident volume fits one consistent database, correctness under crashes matters more than raw throughput, and the team wants to reason about every transition as a database write.',
      costs: 'Polling adds up to about a second of timer lag and steady database load. Only the raw alert log is replicated synchronously across regions (tens of milliseconds per alert, well inside the 30-second budget); incident state is asynchronous, so a regional failover can repeat pages. The single database is a scaling ceiling if volume grew by orders of magnitude.',
    },
    {
      id: 'durable-workflows',
      name: 'One durable workflow per incident',
      stance: 'alternative',
      summary: 'Run each incident as a workflow in a durable execution engine: the code says page level 1, sleep 5 minutes or until acknowledged, page level 2, and the engine persists every step and timer.',
      flow: [
        { title: 'Start a workflow per incident', detail: 'Ingest starts a workflow keyed by the incident id, so a duplicate start is rejected.' },
        { title: 'Page and wait', detail: 'The workflow sends pages as activities, then waits on a durable timer or an acknowledgement signal, whichever comes first.' },
        { title: 'Escalate or stop', detail: 'On timeout it moves to the next level; on the acknowledgement signal it ends the escalation loop.' },
      ],
      components: [
        { name: 'Workflow engine', choice: 'Durable execution service with event-sourced history per workflow', why: 'Timers, retries and the ack-versus-timeout race are handled by the engine and read as straight-line code.' },
      ],
      failures: [
        { scenario: 'Worker crash mid-step', response: 'The engine replays history and resumes; activities must be idempotent because they can run twice.' },
        { scenario: 'Changing escalation logic for running incidents', response: 'Needs workflow versioning so in-flight histories still replay deterministically.' },
      ],
      winsWhen: 'Policies grow complex (conditional routing, business-hours rules, multi-step approvals) and the organization already runs a durable workflow engine.',
      costs: 'Another critical dependency that must be at least as available as the paging system itself, plus versioning discipline for long-running workflows.',
    },
  ],
  followUpNotes: [
    'Store rotations in the team\'s IANA time zone with local handoff times, and generate concrete shift intervals by converting each local handoff to UTC per occurrence. Handle the nonexistent hour in spring (shift to the next valid time) and the repeated hour in autumn (pick the first occurrence) explicitly. Layer overrides on top by cutting their intervals out of the rotation. Materialize 14 days ahead and recompute on edit, so 03:00 is a lookup.',
    'In the database as a row, not in a process. Leased shard workers poll for due rows; if the holder dies at minute 4, the lease expires and another worker fires it on time. Firing is a conditional update on incident state, level and version, so a zombie worker or a double fire cannot escalate twice. Mention the timing budget: poll interval plus lease expiry must stay under 15 seconds.',
    'Both are conditional writes on the same incident row; whichever commits first wins. If the ack wins, the timer\'s condition fails and nobody else is paged. If the escalation wins, level 2 is paged and the ack then succeeds; send level 2 a follow-up saying it was acknowledged. Either outcome is correct; the important part is that the row, not timing in application code, decides.',
    'Dedupe alerts into incidents by dedup key at ingest; group related incidents per service; bundle per user after a few pages into a periodic summary; respect per-provider rate limits with queues; and order by urgency so high-urgency incidents for other teams are not stuck behind one team\'s flood. Every affected team still gets its first page quickly because work is per incident, not per alert.',
    'Track delivery receipts per attempt with a deadline, compute provider health from receipt rate and latency, and run a synthetic canary through each provider. On degradation, open a breaker to the secondary, retry unreceipted pages on the other provider and on the next contact method (voice after SMS), and alert the platform team. Accepted by the API is not the same as delivered.',
  ],
  pitfalls: [
    'Keeping escalation timers in memory (a sleep in a thread or an in-process timer wheel) with no durable record, so a deploy or crash silently cancels escalations.',
    'Sending the page and then writing the incident state in separate steps, leaving a crash window that loses either the page or the record.',
    'Resolving ack-versus-timer races with application-level checks instead of conditional writes.',
    'Computing on-call from rotation rules on every page and getting daylight saving wrong at exactly the hour people are asleep.',
  ],
};

export default approach;
