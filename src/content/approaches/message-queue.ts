import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'message-queue',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed disk, backlog and lease estimates and checked lease tokens, majority confirms and dead-letter ordering. Added that attempt counts are replicated so the dead-letter limit survives failover, stale-token lease extensions are rejected, and the disk estimate assumes little fan-out.' },
  framing: 'A message queue tracks the state of every individual message (ready, in flight, acknowledged, dead), which is exactly what a log avoids. The question tests whether you can make that per-message state durable and replicated, bound it with leases and prefetch limits, and be honest that the result is at-least-once delivery that consumers must make idempotent.',
  assumptions: [
    'Peak publish is about 200 MB/s (100,000 x 2 KB) across 5,000 queues, very unevenly spread.',
    'Consumers can make their side effects idempotent using a message ID; the broker promises at-least-once delivery.',
    'Strict ordering is not required by default; it is offered only per message group as a follow-up feature.',
    'A small consensus-backed metadata store holds exchanges, bindings and queue placement.',
  ],
  invariants: [
    'A publish is confirmed only after the message is committed on a majority of the queue\'s replicas.',
    'A message is in exactly one state per queue: ready, in flight (with a lease deadline), acknowledged or dead-lettered.',
    'An acknowledgement only counts if its lease token matches the current delivery, so a slow consumer cannot acknowledge a message that was already redelivered to someone else.',
    'A message is never removed from a queue until it is acknowledged or safely appended to its dead-letter queue.',
  ],
  estimates: [
    { quantity: 'Disk writes', value: '200 MB/s published x 3 replicas ≈ 600 MB/s if most messages route to one queue (fan-out multiplies this), plus a small replicated record per acknowledgement (100,000 more writes/s)', decision: 'Spread queues over many replica groups; batch replication and fsyncs every few milliseconds so per-message acknowledgements stay affordable.' },
    { quantity: 'Largest backlog', value: '50M x 2 KB ≈ 100 GB of bodies; an index entry of ~32 B per message ≈ 1.6 GB', decision: 'Bodies must live on disk with only a compact index in memory; a memory-only queue would be killed by its first long outage.' },
    { quantity: 'In-flight state on the busiest queue', value: '500 consumers x prefetch 10 = 5,000 leases', decision: 'Prefetch caps in-flight state and the size of the redelivery burst when a consumer dies; a timer wheel handles deadlines cheaply.' },
    { quantity: 'Busiest queue', value: '20,000 msgs/s ≈ 40 MB/s', decision: 'Within one replica group\'s capacity. A queue that outgrows a group is split into shards with consumers attached to all shards, which weakens even approximate FIFO.' },
  ],
  approaches: [
    {
      id: 'replicated-queue-leases',
      name: 'Replicated queues with leases, credits and dead letters',
      stance: 'recommended',
      summary: 'Each queue is owned by a 3-node replica group with a leader. A routing layer resolves bindings and forwards a copy to each target queue. The leader appends messages to a disk log, replicates to a majority, then confirms. Consumers get messages up to their prefetch credit under a lease with a deadline and token; acknowledgements are replicated, expired leases return messages to ready with an attempt count, and messages over the attempt limit move to a dead-letter queue.',
      sketch: {
        caption: 'A publish is routed to target queues, committed on a replica majority and confirmed; consumers receive leased messages, acknowledge with the lease token, and repeated failures move to a dead-letter queue.',
        nodes: [
          { id: 'prod', label: 'Producer', kind: 'client', col: 0, row: 1 },
          { id: 'router', label: 'Router', kind: 'service', col: 1, row: 1, note: 'exchanges' },
          { id: 'meta', label: 'Bindings store', kind: 'store', col: 1, row: 0, note: 'consensus' },
          { id: 'leader', label: 'Queue leader', kind: 'queue', col: 3, row: 1, accent: true, note: 'log + leases' },
          { id: 'rep', label: 'Replicas', kind: 'store', col: 3, row: 0 },
          { id: 'cons', label: 'Consumers', kind: 'worker', col: 5, row: 1, note: 'prefetch 10' },
          { id: 'dlq', label: 'Dead-letter queue', kind: 'queue', col: 3, row: 3, accent: true },
          { id: 'n', label: 'lease expiry =\nredelivery', kind: 'note', col: 4, row: 2 },
        ],
        edges: [
          { from: 'prod', to: 'router', label: 'publish', step: 1 },
          { from: 'router', to: 'meta', label: 'bindings', style: 'read', step: 1 },
          { from: 'router', to: 'leader', label: 'route copy', step: 2 },
          { from: 'leader', to: 'rep', label: 'replicate', step: 3 },
          { from: 'leader', to: 'cons', label: 'deliver + lease', step: 4, bend: -1.3 },
          { from: 'cons', to: 'leader', label: 'ack(token)', step: 5, bend: -1.3 },
          { from: 'leader', to: 'dlq', label: 'attempts > 5', style: 'async', step: 6 },
        ],
      },
      flow: [
        { title: 'Publish', detail: 'The producer sends {message ID, routing key, headers, body} to any broker. The router looks up bindings (cached from the metadata store, invalidated on change) and finds every queue the key matches.' },
        { title: 'Route a copy to each queue', detail: 'The router forwards the message to each target queue\'s leader. A publish to several queues is confirmed only when every target confirms; a producer retry uses the same message ID, and each queue drops IDs it has seen in the last few minutes.' },
        { title: 'Commit, then confirm', detail: 'The leader appends the message to the queue\'s segment log, replicates it to the followers, and confirms once a majority (2 of 3) has it on disk. It adds a small index entry (ID, offset, attempt count, not-before time) to the ready list.' },
        { title: 'Deliver under a lease', detail: 'Consumers hold an open channel with a credit (prefetch) count. The leader hands out ready messages up to the credit, marks each in flight with a deadline (the queue\'s visibility timeout) and a fresh lease token, and tracks deadlines in a timer wheel. Long jobs extend their lease with periodic heartbeats.' },
        { title: 'Acknowledge or redeliver', detail: 'An ack with a matching token is replicated and the message becomes deletable; segments are deleted once every message in them is acknowledged. A nack or an expired deadline returns the message to ready with attempt + 1 and a backoff not-before time; the new attempt count is replicated like an ack, so the dead-letter limit still holds after a failover. An ack or lease extension with a stale token is rejected.' },
        { title: 'Dead-letter', detail: 'When attempts exceed the queue\'s limit (for example 5), the leader appends the message with its last error and attempt history to the bound dead-letter queue, then acknowledges the original. Operators inspect it there and replay it to the original exchange after a fix.' },
      ],
      components: [
        { name: 'Queue storage', choice: 'Append-only segment log on disk plus an in-memory index of ready and in-flight messages', why: 'Sequential writes for bodies, small memory per message, and backlogs of 100 GB do not exhaust memory.' },
        { name: 'Replication', choice: 'Majority quorum per queue (Raft-style), with leader epochs', why: 'Confirmed messages survive any one node loss, and a deposed leader cannot keep accepting writes.' },
        { name: 'Delivery lease', choice: 'Visibility deadline plus a per-delivery token, extendable by heartbeat', why: 'Redelivers work from dead consumers without a separate failure detector and rejects late acknowledgements from consumers that already lost the lease.' },
        { name: 'Flow control', choice: 'Credit-based prefetch per consumer', why: 'Bounds in-flight state and stops a fast broker from flooding a slow consumer\'s memory.' },
        { name: 'Routing', choice: 'Exchanges with direct, topic-pattern and fan-out bindings in a consensus store', why: 'Producers stay decoupled from queue names; binding changes are rare and must be consistent across routers.' },
      ],
      failures: [
        { scenario: 'Consumer finishes the work but crashes before its ack arrives (partial failure)', response: 'The lease expires and the message is redelivered, so the side effect happens twice unless the consumer deduplicates on message ID (for example, an insert keyed by message ID in the same transaction as the work). This is the price of at-least-once.' },
        { scenario: 'Leader crashes after appending to the dead-letter queue but before acknowledging the original (partial failure)', response: 'The new leader still has the original as in flight or ready, so it may dead-letter it again. The dead-letter queue deduplicates by message ID, so operators see one entry.' },
        { scenario: 'Leader dies right after confirming a publish', response: 'The confirm waited for a majority, so a follower that has the message becomes leader. In-flight leases are not replicated, so their messages return to ready and are redelivered.' },
        { scenario: 'Consumers down for two hours, 50M messages queued (overload)', response: 'Bodies stay on disk and only index entries live in memory; above a high watermark the broker pages the oldest index ranges to disk as well. Publishers get flow-control pushback (slowed confirms) only when disk passes a threshold, rather than the broker crashing out of memory.' },
        { scenario: 'Redelivery storm when a consumer pool restarts', response: 'Prefetch caps how many leases each consumer held, and backoff not-before times on redelivered messages spread retries out instead of retrying everything at once.' },
      ],
      winsWhen: 'Work items are independent tasks with variable processing time, each needs individual retry and dead-letter handling, and you want competing consumers without managing partitions.',
      costs: 'Per-message state means more writes per message than a log and less throughput per node. No replay after acknowledgement. Ordering is weak: redelivery and competing consumers reorder messages unless you add message groups.',
    },
    {
      id: 'log-based-queue',
      name: 'Queue semantics on top of a partitioned log',
      stance: 'alternative',
      summary: 'Store messages in a partitioned log and give each consumer group a committed offset per partition. Retries go to separate retry topics with delays, and failures to a dead-letter topic.',
      flow: [
        { title: 'Consume in order per partition', detail: 'Each partition is read by one member of the group, which commits an offset after processing.' },
        { title: 'Retry by republishing', detail: 'A failed message is written to a retry topic with a delay and the offset moves on; after N retries it goes to a dead-letter topic.' },
      ],
      components: [
        { name: 'Partitioned log', choice: 'Offsets instead of per-message acknowledgement', why: 'Very high throughput and replay, with per-partition order.' },
      ],
      failures: [
        { scenario: 'One slow message', response: 'Blocks every message behind it in its partition (head-of-line blocking), so latency for unrelated work suffers.' },
        { scenario: 'More consumers than partitions', response: 'Extra consumers sit idle; parallelism is capped by partition count.' },
      ],
      winsWhen: 'Throughput is very high, processing time is uniform and short, and replay or per-key ordering matters more than per-message retry.',
      costs: 'Parallelism tied to partitions, head-of-line blocking, and retry and dead-letter logic pushed into client conventions.',
    },
    {
      id: 'db-table-queue',
      name: 'Queue table in a relational database',
      stance: 'alternative',
      summary: 'Store messages as rows with a status and visible-at column. Workers claim rows with a locking read that skips locked rows, and update status on completion.',
      flow: [
        { title: 'Enqueue in the same transaction', detail: 'The producer inserts the message row in the same transaction as its business change, so the message exists if and only if the change committed.' },
        { title: 'Claim and complete', detail: 'Workers select ready rows ordered by visible-at with row locks that skip locked rows, set visible-at to now plus the timeout, and delete or mark done on success.' },
      ],
      components: [
        { name: 'Relational table', choice: 'Index on (queue, visible_at)', why: 'Transactional enqueue with business data and no extra system to run.' },
      ],
      failures: [
        { scenario: 'Throughput grows to thousands per second', response: 'Index churn, vacuum or compaction and lock contention dominate; this design runs out well before 100,000 messages per second.' },
      ],
      winsWhen: 'Volume is modest (hundreds per second) and enqueueing atomically with a database change matters more than throughput.',
      costs: 'Does not scale to this question\'s rates and couples queue load to the primary database.',
    },
  ],
  followUpNotes: [
    'The lease deadline expires and the message returns to ready, then is redelivered with attempt + 1. For mixed job lengths, use a modest default (for example 60 s) and have long jobs heartbeat to extend the lease; a 10-minute timeout for everyone would delay recovery of 100 ms jobs. Mention the lease token that rejects late acknowledgements.',
    'Each failure returns it with a growing backoff and attempt count; after the limit it moves to the dead-letter queue with the error, so it stops consuming worker time. Without an attempt limit, a poison message cycles forever. Mention alerting on dead-letter growth and a replay tool.',
    'The confirm was sent only after a majority of replicas committed it, and the new leader is elected from that majority with a higher epoch, so the message exists on the new leader. Leases are not replicated, so in-flight messages are redelivered. A confirm after only a local write would lose it.',
    'Memory goes first if bodies or a full index sit in RAM. Keep bodies on disk, keep a compact index, page cold index ranges, and push back on publishers through flow control only near disk limits. Also mention that when consumers return, prefetch limits keep them from being flooded.',
    'Use message groups: hash the customer ID; a group with a message in flight is locked to that consumer until it is acknowledged. You give up parallelism within a customer, a poison message blocks its group until dead-lettered, and a hot customer becomes a throughput cap. Many groups still keep 500 consumers busy.',
  ],
  pitfalls: [
    'Promising exactly-once delivery from the broker instead of at-least-once plus idempotent consumers.',
    'Deleting a message when it is delivered rather than when it is acknowledged.',
    'Keeping the whole queue in memory and having no plan for a multi-hour consumer outage.',
    'Describing a partitioned log with offsets and calling it a per-message acknowledgement queue.',
  ],
};

export default approach;
