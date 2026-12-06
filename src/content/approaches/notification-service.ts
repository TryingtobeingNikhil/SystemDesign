import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'notification-service',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent) and traced the idempotency layers end to end. Fixed two ways the claim could lose a task: a redelivery that finds a live lease now delays instead of acking, and a retryable failure releases the claim before re-queueing. Also made the planner create the planned status rows, re-check opt-outs against the authoritative store, and flush digests on a timer.' },
  framing: 'The hard parts are not sending; providers do that. They are deciding (preferences, rate limits, collapsing), isolating priorities so a campaign never delays a security code, and making at-least-once queues plus flaky providers look like exactly-once to the user. Name where each idempotency key lives and what happens in the window between "provider accepted" and "we recorded it".',
  assumptions: [
    'Average 23,000 notifications per second; campaign bursts add about 83,000 per second for 10 minutes.',
    'Producers are internal services that can supply a stable idempotency key per logical notification.',
    'Push goes through platform push gateways that accept a collapse identifier; email and SMS go through commercial providers with per-account rate limits.',
    'Exactly-once delivery to the provider is impossible in general; the goal is at most one notification visible to the user per channel in practice.',
  ],
  invariants: [
    'One (producer, idempotency key) creates exactly one notification record.',
    'Each delivery attempt is keyed by (notification ID, channel, device or address); once marked sent it is never sent again.',
    'A notification is only sent on channels the user\'s preferences allow at the time the delivery task is planned, and opt-outs are re-checked just before sending.',
    'Critical categories (security codes, password resets) are never queued behind bulk categories.',
  ],
  estimates: [
    { quantity: 'Peak planned deliveries', value: '(23k + 83k)/s × ~1.3 deliveries each (multiple devices) ≈ 140k/s', decision: 'Planning and sending are separate stages with queues between them, scaled independently per channel.' },
    { quantity: 'SMS during a burst', value: '2% of 106k/s ≈ 2,100/s against a 1,000/s provider limit', decision: 'Per-provider token-bucket limiters in the senders, a second provider account or vendor, and bulk SMS allowed to lag while critical SMS keeps reserved capacity.' },
    { quantity: 'Dedupe state', value: '2B records/day × ~100 B ≈ 200 GB/day', decision: 'Keep idempotency records in a partitioned key-value store with a 7-day TTL rather than in an unbounded table.' },
  ],
  approaches: [
    {
      id: 'priority-queues-channel-senders',
      name: 'Durable intake, priority queues, planner, per-channel senders',
      stance: 'recommended',
      summary: 'Producers write an idempotent notification record. A planner applies preferences and rate limits and expands it into per-channel delivery tasks with deterministic IDs. Per-channel sender pools claim each task, call providers through limiters and circuit breakers, and record status. Separate queues per priority keep critical traffic fast.',
      sketch: {
        caption: 'Producers write an idempotent record, priority queues feed a planner that reads preferences and emits per-channel tasks, and channel senders claim each task before calling providers whose callbacks update delivery status.',
        nodes: [
          { id: 'producer', label: 'Producer', kind: 'client', col: 0, row: 1 },
          { id: 'intake', label: 'Intake API', kind: 'service', col: 1, row: 1 },
          { id: 'records', label: 'Notification records', kind: 'store', col: 1, row: 3, note: 'unique idempotency key' },
          { id: 'pq', label: 'Priority queues', kind: 'queue', col: 2, row: 1, note: 'critical / normal / bulk' },
          { id: 'planner', label: 'Planner', kind: 'worker', col: 3, row: 1, accent: true },
          { id: 'prefs', label: 'Prefs + limits', kind: 'cache', col: 3, row: 0 },
          { id: 'cq', label: 'Channel queues', kind: 'queue', col: 4, row: 1 },
          { id: 'senders', label: 'Channel senders', kind: 'worker', col: 4, row: 2, accent: true },
          { id: 'providers', label: 'Push / email / SMS', kind: 'external', col: 5, row: 2 },
          { id: 'status', label: 'Delivery status', kind: 'store', col: 4, row: 3 },
        ],
        edges: [
          { from: 'producer', to: 'intake', label: 'notify(key)', step: 1 },
          { from: 'intake', to: 'records', label: 'insert if new', step: 2 },
          { from: 'intake', to: 'pq', label: 'enqueue', style: 'async', step: 2 },
          { from: 'pq', to: 'planner', style: 'async', step: 3 },
          { from: 'planner', to: 'prefs', label: 'prefs, limits', style: 'read', step: 3 },
          { from: 'planner', to: 'cq', label: 'tasks', style: 'async', step: 4 },
          { from: 'cq', to: 'senders', style: 'async', step: 5 },
          { from: 'senders', to: 'status', label: 'claim task', step: 5 },
          { from: 'senders', to: 'providers', label: 'send', step: 6 },
          { from: 'providers', to: 'status', label: 'callbacks', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Producer calls notify', detail: 'The request carries user ID, category, template data and an idempotency key chosen by the producer (for example "order-123-shipped").' },
        { title: 'Record once, then enqueue', detail: 'The intake API does a conditional insert on (producer, idempotency key). If the row exists, it returns the existing notification ID. On a new row, an outbox entry in the same write is relayed onto the queue for the category\'s priority: critical, normal or bulk. The producer gets 202 Accepted.' },
        { title: 'Plan', detail: 'Planner workers consume critical first (separate consumers, never starved by bulk). They read the user\'s preferences and devices from a cache, drop disallowed channels, defer for quiet hours, and check per-user per-category counters (for example 5 social notifications per hour). Low-priority events over the limit are collapsed into a pending digest instead of sent.' },
        { title: 'Expand into delivery tasks', detail: 'Each allowed channel and device becomes a task with a deterministic delivery ID: hash(notification ID, channel, device or address). The planner inserts a planned row per delivery ID in the status store (insert if absent, so a re-plan after a crash creates nothing new), then puts the tasks onto per-channel queues, again split by priority. Collapsed digests are flushed by a scheduled job when their window closes.' },
        { title: 'Claim the task', detail: 'A sender does a conditional update in the status store: state planned → sending with a lease expiry. If the row is sent, it acknowledges and drops the message. If another sender holds a live lease, it does not acknowledge; it re-queues the message with a delay longer than the remaining lease, so the task is retried if that sender died. Just before claiming, it re-checks the opt-out flag for bulk categories against the preferences store, not the cache.' },
        { title: 'Call the provider', detail: 'The sender passes the delivery ID as the provider\'s idempotency or collapse key where supported (push collapse identifiers, email message IDs), goes through a token bucket sized to the provider\'s limit, and a circuit breaker per provider. On success it marks the task sent; on a retryable error it sets the row back to planned (releasing the lease) and re-queues with exponential backoff and jitter; on a permanent error (invalid token, bounced address) it marks failed and updates the user\'s device or address record.' },
        { title: 'Provider callbacks', detail: 'Delivery receipts, bounces and unregistered-device signals arrive by webhook and update the status store, which producers can query by notification ID.' },
      ],
      components: [
        { name: 'Intake idempotency', choice: 'Conditional insert keyed by (producer, idempotency key) with a 7-day TTL', why: 'Producer retries are the most common source of duplicates; catching them at the door means nothing downstream ever sees two notifications.' },
        { name: 'Priority isolation', choice: 'Separate queues and reserved consumer and provider capacity per priority', why: 'A single queue would put a reset code behind 50 million campaign messages. Physical separation makes the 5-second target independent of campaign size.' },
        { name: 'Delivery task claim', choice: 'Conditional state transition with a lease in the status store', why: 'Queues redeliver. The claim makes concurrent or repeated deliveries of the same task a no-op unless the previous attempt\'s lease expired.' },
        { name: 'Provider guard', choice: 'Token bucket per provider account plus a circuit breaker and a secondary provider', why: 'Respects provider limits instead of being throttled by them, and stops wasting retries on a provider that is down.' },
        { name: 'Rate limits and digests', choice: 'Per-user per-category counters in a fast store; overflow appended to a digest', why: 'Caps spam without dropping information: the user gets "Ana and 39 others liked your photo".' },
      ],
      failures: [
        { scenario: 'Provider accepts the message, then the sender crashes before marking it sent', response: 'The lease expires and another sender retries. This is the one duplicate window. Passing the delivery ID as the provider\'s collapse or idempotency key makes the retry replace rather than duplicate where supported; elsewhere accept a rare duplicate and keep the window short with a short lease.' },
        { scenario: 'Campaign burst of 50M recipients', response: 'Bulk queues absorb it and drain at the bulk share of sender and provider capacity. Critical and normal queues have their own consumers and reserved provider tokens, so their latency does not move. Queue age on bulk is the metric to watch, not depth.' },
        { scenario: 'SMS provider error rate jumps to 20%', response: 'Retries with backoff handle transient errors. When the error rate over a sliding window passes a threshold, the circuit breaker opens and new SMS tasks route to the secondary provider; the breaker probes the primary with a trickle of traffic before closing. Bulk SMS can be paused entirely to save capacity.' },
        { scenario: 'Preferences cache is down', response: 'Critical categories fall back to reading preferences from the store directly. Bulk planning pauses rather than guessing, because sending marketing to someone who opted out is worse than sending it late.' },
      ],
      winsWhen: 'Many producers, mixed priorities, several channels and providers that fail independently. This is the typical shape of a shared notification platform.',
      costs: 'Several queues and stages to operate, a status store written at least twice per delivery, and real latency for bulk traffic during bursts. Exactly-once is still best effort at the provider boundary.',
    },
    {
      id: 'task-table-polling',
      name: 'Database task table with polling workers',
      stance: 'alternative',
      summary: 'Store every delivery task as a row with state, priority and next-attempt time. Workers poll for due rows ordered by priority, claim them with a conditional update (or skip-locked select), send, and update the row.',
      flow: [
        { title: 'Insert tasks', detail: 'Intake and planning write delivery rows in one transaction, with a unique key per delivery ID.' },
        { title: 'Poll and claim', detail: 'Workers select due rows by priority and next-attempt time, lock them, send, and mark them done or reschedule.' },
      ],
      components: [
        { name: 'Task table', choice: 'Relational table indexed by (state, priority, next attempt)', why: 'Scheduling, quiet hours, retries and status queries all become simple queries on one table.' },
      ],
      failures: [
        { scenario: 'Campaign burst inserts 50M rows', response: 'Index churn and polling contention slow every priority level, unless bulk campaigns are partitioned into separate tables.' },
      ],
      winsWhen: 'Volume is in the hundreds per second, scheduling and querying matter more than throughput, and the team wants one store to reason about.',
      costs: 'Polling and row locking do not scale to tens of thousands of sends per second, and priority isolation is weaker because every priority shares the same table and indexes.',
    },
  ],
  followUpNotes: [
    'Two layers: the intake conditional insert on the producer\'s idempotency key catches producer retries; the deterministic delivery ID plus the claim in the status store catches queue redeliveries. Name the remaining window (provider accepted, crash before marking sent) and how collapse identifiers shrink it.',
    'Per-user per-category counters with a window, then collapse: the first notification goes out, later ones within the window are folded into an aggregated message ("and 39 others") sent when the window closes. Mention that critical categories bypass these limits.',
    'Physically separate queues, consumers and reserved provider capacity per priority. Campaigns are bulk, drained at a controlled rate. A strong answer says that a priority field inside one shared queue is not enough because head-of-line blocking still happens.',
    'Retries with exponential backoff and jitter for transient errors, a circuit breaker keyed on error rate, failover to a secondary provider, shedding or pausing bulk SMS, and an alert. Mention retry budgets so retries do not multiply load on a struggling provider.',
    'Preferences are read when tasks are planned, and the opt-out flag is re-checked at send time for bulk and marketing categories. Tasks already handed to the provider still go out; anything not yet claimed is cancelled. Transactional mail (receipts) is unaffected by a marketing opt-out.',
  ],
  pitfalls: [
    'Putting all priorities on one queue and promising security codes will be fast.',
    'Claiming exactly-once delivery without saying where duplicates can still occur.',
    'Retrying failed provider calls immediately and in lockstep, which turns a provider slowdown into an outage.',
    'Checking preferences only at intake, so opt-outs during a long campaign are ignored.',
  ],
};

export default approach;
