import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'job-scheduler',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified shard, burst, history and lease estimates and the epoch, unique-run and attempt-number fencing. Filled three gaps: what happens to a non-overlapping run whose predecessor is still active (skipped or deferred), clearing active_run only if it points at this run, and who re-releases retried runs after backoff (the dispatcher, via retry_at).' },
  framing: 'A scheduler is two problems: deciding that a run is due (exactly once per scheduled time) and getting that run executed (at least once, despite crashes and pauses). The interesting parts are the edges between them: how due work is found without scanning, how ownership of a run is handed over safely when a worker stops responding, and what "on time" means after an outage. Strong answers use leases with fencing tokens and are honest that they reject a stale worker\'s writes rather than prevent it from running.',
  assumptions: [
    'Job definitions and run records live in a strongly consistent, replicated database (synchronous replication across zones), partitioned into a fixed number of shards by job id.',
    'Workers execute jobs by calling the owning team\'s handler (an HTTP endpoint or container entry point); handlers accept an idempotency key.',
    'Clock skew between machines is under a second, and all due-time decisions use the database\'s clock or a single dispatcher clock per shard.',
    'Most jobs tolerate a few seconds of jitter; a minority (for example billing cut-offs) need to start as close to the second as possible.',
  ],
  invariants: [
    'Each (job, scheduled time) produces at most one run record, enforced by a unique constraint in the run table.',
    'Every run eventually reaches a terminal state (succeeded, failed after max attempts, or skipped by policy); none is left running forever, because the sweeper reclaims expired leases.',
    'A completion or state change from a worker whose lease was superseded is rejected, because every write is conditional on the current attempt number (the fencing token).',
    'A job marked non-overlapping never has two attempts accepted as running at once: the claim sets the job\'s active run with a compare-and-set.',
    'A create or update is acknowledged only after it is committed to the replicated store.',
  ],
  estimates: [
    { quantity: 'Due-time lookups', value: '10M jobs over 64 shards ≈ 156k per shard; each dispatcher polls its shards once a second for next_run_at ≤ now + 10 s', decision: 'An index on (shard, next_run_at) turns "what is due" into a short range scan; never scan all jobs.' },
    { quantity: 'Top-of-the-minute burst', value: '20,000 runs due in one second ≈ 300 claim transactions per shard', decision: 'Claim runs up to 10 seconds early into an in-memory timing wheel, then release them to the queue at the exact second, so the burst is spread over the lookahead window instead of landing at once.' },
    { quantity: 'Run history volume', value: '30M runs/day × ~300 B ≈ 9 GB/day', decision: 'Partition the run table by day and drop old partitions after the retention period (for example 30 days) rather than deleting rows from the hot table.' },
    { quantity: 'Failure detection time', value: 'Lease 30 s, heartbeat every 10 s', decision: 'A crashed worker\'s run is retried within about 30 seconds even for hour-long jobs, at a cost of 3 heartbeats per running job per 30 s.' },
  ],
  approaches: [
    {
      id: 'sharded-dispatch-fenced-leases',
      name: 'Sharded dispatchers over a durable schedule, fenced worker leases',
      stance: 'recommended',
      summary: 'Jobs live in a replicated store indexed by next run time and split into shards. Each dispatcher owns some shards through a coordinator lease, claims due runs with a unique (job, scheduled time) record, and releases them to a queue on time. Workers lease each attempt, heartbeat, and complete with a conditional write keyed by the attempt number, which also acts as the fencing token passed to downstream handlers.',
      sketch: {
        caption: 'Dispatchers that own shards claim due runs from the job store and queue them on time; workers lease attempts with fencing tokens, and a sweeper retries expired leases.',
        nodes: [
          { id: 'team', label: 'Team service', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Scheduler API', kind: 'service', col: 1, row: 1 },
          { id: 'store', label: 'Jobs + runs', kind: 'store', col: 2, row: 1, accent: true, note: 'index: next_run_at' },
          { id: 'coord', label: 'Coordinator', kind: 'service', col: 3, row: 0, note: 'shard leases' },
          { id: 'disp', label: 'Dispatchers', kind: 'worker', col: 3, row: 1, note: 'timing wheel' },
          { id: 'queue', label: 'Ready queue', kind: 'queue', col: 4, row: 1, note: 'per tenant' },
          { id: 'workers', label: 'Workers', kind: 'worker', col: 3, row: 2, accent: true, note: 'heartbeat 10 s' },
          { id: 'sweeper', label: 'Lease sweeper', kind: 'worker', col: 1, row: 2 },
          { id: 'handler', label: 'Job handler', kind: 'external', col: 4, row: 3, note: 'idempotent' },
        ],
        edges: [
          { from: 'team', to: 'api', label: 'create job', step: 1 },
          { from: 'api', to: 'store', label: 'commit', step: 1 },
          { from: 'coord', to: 'disp', label: 'lease + epoch', step: 2 },
          { from: 'disp', to: 'store', label: 'claim runs', step: 3 },
          { from: 'disp', to: 'queue', label: 'at due time', style: 'async', step: 4 },
          { from: 'queue', to: 'workers', label: 'run id', style: 'async', step: 5 },
          { from: 'workers', to: 'store', label: 'lease, complete', step: 5 },
          { from: 'workers', to: 'handler', label: 'run + token', step: 6 },
          { from: 'sweeper', to: 'store', label: 'expired leases', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Register the job durably', detail: 'The API validates the cron expression and time zone, computes next_run_at in UTC (evaluating the cron in the job\'s zone, so 02:00 Berlin follows daylight saving), and commits the job row to its shard before acknowledging. Updates bump a job version and recompute next_run_at.' },
        { title: 'Own shards through leases', detail: 'Each dispatcher holds leases on a set of shards from a coordinator (a consensus-backed lock service). Every lease grant carries an increasing epoch number. If a dispatcher dies, its shards are reassigned when the lease expires.' },
        { title: 'Claim due runs', detail: 'Every second, a dispatcher range-scans its shards for jobs with next_run_at ≤ now + 10 s. For each, one transaction inserts a run (job id, scheduled time) under a unique constraint, advances next_run_at for recurring jobs (or marks one-off jobs done), and for non-overlapping jobs sets active_run to the new run only if it is empty; if the previous run is still active, the new run is recorded as skipped (or deferred, per the job\'s policy) instead of being released. The transaction also checks the shard\'s stored epoch matches the dispatcher\'s, so a dispatcher that lost its lease cannot claim.' },
        { title: 'Release on time', detail: 'Claimed runs wait in an in-memory timing wheel and are pushed to the ready queue at their scheduled second. Queues are per tenant (or weighted fair), so one team\'s burst cannot starve others. If the dispatcher crashes before releasing, the run row is still "scheduled" and the next owner of the shard re-releases it.' },
        { title: 'Worker leases an attempt', detail: 'A worker takes a run id from the queue and performs a conditional update: set state = running, attempt = attempt + 1, lease_until = now + 30 s, only if the run is scheduled or its lease has expired and the job has not been paused or cancelled since the run was claimed. The new attempt number is the worker\'s fencing token. Heartbeats extend lease_until only while the attempt number still matches.' },
        { title: 'Execute and complete with the token', detail: 'The worker calls the handler with an idempotency key (run id) and the attempt number, so downstream systems can reject writes from an older attempt. On finish it writes the outcome with a condition on its attempt number, records the run in history, and clears the job\'s active_run only if it still points at this run.' },
        { title: 'Retry and recover', detail: 'A sweeper finds runs whose lease expired or that failed, and sets them back to scheduled with a retry_at time from exponential backoff and jitter; the shard\'s dispatcher releases scheduled runs whose retry_at has passed, the same path it uses after a dispatcher crash. After max attempts the run is marked failed, the job\'s active_run is cleared if it points at this run, and the owner is alerted. Repeated failures across runs auto-pause the job.' },
      ],
      components: [
        { name: 'Schedule store', choice: 'Replicated relational store partitioned into 64 shards by job id, indexed on (shard, next_run_at)', why: 'Durable before acknowledgement, cheap range scans for due work, and transactions that tie "create run" and "advance schedule" together so a crash never skips or duplicates an occurrence.' },
        { name: 'Shard ownership', choice: 'Coordinator leases with an epoch checked inside the claim transaction', why: 'Two dispatchers can briefly both believe they own a shard; the epoch check makes the store, not the dispatcher, decide which one may write.' },
        { name: 'Run identity', choice: 'Unique key on (job id, scheduled time)', why: 'Turns any duplicate claim, from a retry or an overlapping dispatcher, into a constraint violation instead of a second run.' },
        { name: 'Attempt leases', choice: 'Lease with heartbeats; attempt number as fencing token', why: 'A paused worker cannot be stopped from running, but its late heartbeats and completion are rejected, and downstream handlers can reject its side effects using the same token.' },
        { name: 'Misfire policy', choice: 'Per job: run once now (coalesce), catch up up to N runs, or skip; plus a start deadline', why: 'After an outage, a nightly report should run once, a five-minute poller should not run five times back to back, and a time-sensitive job may be pointless if late.' },
      ],
      failures: [
        { scenario: 'Dispatcher crashes after claiming runs but before releasing them to the queue', response: 'The claimed runs sit in the store as "scheduled". When the shard lease moves, the new owner scans scheduled runs whose time has passed and releases them. The run record already exists, so nothing is claimed twice.' },
        { scenario: 'A worker freezes in a two-minute pause; its lease expires and another worker takes attempt 2', response: 'The first worker wakes up holding attempt 1. Its heartbeat and completion writes fail the attempt-number condition. Any side effect it attempts downstream carries attempt 1 and the run id, so an idempotent handler that has seen attempt 2 rejects or deduplicates it.' },
        { scenario: '20,000 runs due in the same second', response: 'Lookahead claiming spreads the database work over 10 seconds; the timing wheel releases on time; per-tenant queues and worker autoscaling absorb execution. Jobs that allow it can opt into a few seconds of jitter.' },
        { scenario: 'Scheduler down for 25 minutes', response: 'On recovery, dispatchers find jobs whose next_run_at is in the past and apply each job\'s misfire policy: coalesce to one run, catch up a bounded number, or skip if past the start deadline. History records skipped occurrences so owners can see them.' },
        { scenario: 'A job that always fails, with generous retries', response: 'The platform caps attempts and enforces backoff with jitter; per-tenant concurrency limits keep its retries from consuming shared workers; after a configurable number of consecutive failed runs, the job is auto-paused and its owner is alerted.' },
      ],
      winsWhen: 'Job counts are in the millions, bursts of thousands per second are normal, and you need durable schedules that survive any single node or zone failure.',
      costs: 'Several moving parts (coordinator, dispatchers, queue, sweeper) and careful conditional writes everywhere. Execution is at least once, so teams must write idempotent handlers. Start precision is bounded by the poll and lookahead design (about a second).',
    },
    {
      id: 'single-leader-timer',
      name: 'Single elected leader with an in-memory timer',
      stance: 'alternative',
      summary: 'One active scheduler, chosen by leader election, loads the upcoming schedule into an in-memory priority queue and dispatches from it; a standby takes over if the leader\'s lease lapses. Workers and run records work the same way as in the recommended design.',
      flow: [
        { title: 'Elect a leader', detail: 'Schedulers compete for a leader lease; the winner gets an epoch that it writes with every claim.' },
        { title: 'Load and dispatch', detail: 'The leader loads jobs due in the next hour into a heap keyed by run time, refreshes it periodically and on job changes, and claims and dispatches each run when it comes due.' },
        { title: 'Fail over', detail: 'The standby takes the lease after it expires, reloads the window from the store, and resumes; unique run keys prevent duplicates for runs the old leader already claimed.' },
      ],
      components: [
        { name: 'Leader lease', choice: 'Consensus-backed lock with an epoch checked on writes', why: 'Prevents an old leader that missed its lease expiry from claiming runs after a new one starts.' },
      ],
      failures: [
        { scenario: 'Leader dies', response: 'No runs start until the lease expires and the standby reloads, so there is a gap of tens of seconds; misfire policies handle what was missed.' },
        { scenario: 'Burst beyond one machine', response: 'Claim throughput is limited to one process; beyond a few thousand runs per second it falls behind and must be sharded.' },
      ],
      winsWhen: 'Run rates are modest (hundreds per second) and operational simplicity matters more than horizontal scale.',
      costs: 'A single throughput ceiling, a visible pause on every failover, and a rewrite to shards once the company outgrows it.',
    },
  ],
  followUpNotes: [
    'Store the cron expression, its time zone, the job version and a precomputed next_run_at in UTC, recomputed after each claim. Index (shard, next_run_at) so a dispatcher only scans the next few seconds. Strong answers evaluate cron in the job\'s zone so daylight saving shifts are handled, and keep one-off jobs in the same table with no recurrence.',
    'Nothing stops the paused worker from running; you make its writes ineffective. Every attempt gets an increasing number from a conditional update; heartbeats and completion are conditional on it, and the number plus the run id are passed downstream so the handler can reject a stale attempt. Mention that "exactly once" is achieved only as at-least-once execution plus idempotent effects.',
    'Next_run_at values in the past are found on restart. Apply the misfire policy: the nightly job coalesces to one run at 02:20 (within its start deadline), and the five-minute job runs once rather than five times. History records the skipped occurrences. Also note that dispatchers must not trust their own clocks after a long pause.',
    'The claim transactions and the queue push hit first. Claim with lookahead so the database work is spread over seconds, release from a timing wheel at the exact time, use per-tenant queues so the burst is shared fairly, autoscale workers on queue depth, and let jobs opt into jitter. Name the shard as the unit of parallelism for claims.',
    'Cap attempts and enforce exponential backoff with jitter at the platform, not in the job config alone. Isolate tenants with per-tenant queues and concurrency limits, dead-letter runs that exhaust attempts, auto-pause jobs after repeated failed runs, and alert the owning team.',
  ],
  pitfalls: [
    'Scanning the whole jobs table every second instead of indexing on next run time.',
    'Using a plain lock with a timeout and assuming a worker that lost its lock has stopped, with no fencing token on its writes.',
    'Claiming a run and advancing the schedule in two separate writes, so a crash between them skips or duplicates an occurrence.',
    'Ignoring missed runs, so a scheduler restart fires dozens of stale runs at once or silently skips the nightly job.',
  ],
};

export default approach;
