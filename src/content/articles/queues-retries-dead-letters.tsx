import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'queues-retries-dead-letters',
  title: 'Queues, retries and dead letters',
  summary: 'At-least-once delivery, visibility timeouts and acks, exponential backoff with jitter, poison messages and dead-letter queues, ordering vs parallelism, idempotent consumers, and back-pressure.',
  kind: 'pattern',
  minutes: 12,
  published: '2026-12-06',
  skills: ['Message queues', 'Idempotency', 'Back-pressure', 'Scheduling', 'Failure detection'],
  practice: ['message-queue', 'notification-service', 'job-scheduler', 'web-crawler', 'oncall-escalation', 'price-alerts'],
  furtherReading: [
    { title: 'Amazon SQS visibility timeout', publisher: 'AWS documentation', url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html', note: 'Explains how a received message is hidden rather than removed, and how to size or extend the timeout for slow consumers.' },
    { title: 'Using dead-letter queues in Amazon SQS', publisher: 'AWS documentation', url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html', note: 'A concrete model of moving a message aside after a maximum receive count, and of redriving it once the bug is fixed.' },
    { title: 'Exponential Backoff And Jitter', publisher: 'AWS Architecture Blog', url: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/', note: 'A short simulation-backed post showing why adding randomness to backoff spreads retries out and cuts total work under contention.' },
    { title: 'Consumer Acknowledgements and Publisher Confirms', publisher: 'RabbitMQ documentation', url: 'https://www.rabbitmq.com/docs/confirms', note: 'How a broker decides a message is safely handled on both sides, including manual acks, requeue on connection loss, and prefetch limits.' },
  ],
};

export default function Article() {
  return <>
    <p>Queues show up in almost every design as the box between &ldquo;something happened&rdquo; and &ldquo;work gets done about it&rdquo;. Drawing the box is easy. The follow-ups are about what happens inside it when a consumer crashes halfway, when a message can never succeed, when work arrives faster than it can be done, or when order matters. This article is about those moments.</p>
    <p>It covers per-message work queues: each message is handled by one consumer and then acknowledged. Replayable partitioned logs with consumer offsets are a related but different tool, covered in <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>. The <Q slug="message-queue">message queue</Q> and <Q slug="distributed-log">distributed log</Q> questions exist to test that difference.</p>

    <h2>At-least-once is the normal promise</h2>
    <p>A consumer receives a message, does the work, then tells the queue it is done (acks). Something can fail between any two of those steps. If the consumer crashes after doing the work but before the ack, the queue cannot tell the difference between &ldquo;done but unacked&rdquo; and &ldquo;never started&rdquo;. The safe choice is to deliver it again. That is at-least-once delivery, and it is what most queues give you by default.</p>
    <p>The alternative, acking before doing the work, is at-most-once: a crash loses the message. That is acceptable for some telemetry and nothing else. So assume at-least-once and plan for duplicates from the start.</p>

    <h2>Visibility timeouts and acks</h2>
    <p>Queues avoid two consumers working on the same message at once by hiding a message when it is handed out. Two common models:</p>
    <ul>
      <li><strong>Lease with a visibility timeout</strong>: the message becomes invisible for, say, 60 seconds. If the consumer deletes it in time, it is gone. If not, it reappears and someone else gets it.</li>
      <li><strong>Connection-bound acks</strong>: the message stays assigned to a consumer until it acks, nacks, or its connection drops, at which point it is requeued.</li>
    </ul>
    <p>Sizing the visibility timeout is a real decision. Too short, and slow but healthy work reappears and runs twice in parallel. Too long, and a crashed consumer&apos;s messages sit hidden for minutes before anyone retries. A good default is several times the p99 processing time, plus a heartbeat that extends the lease for jobs that are legitimately long. For a <Q slug="web-crawler">web crawler</Q> fetching pages with a 10-second timeout, a 60-second visibility timeout is reasonable; for a video transcode that takes 20 minutes, extend the lease every minute instead of setting a 1-hour timeout.</p>
    <p>Limit how many unacked messages each consumer holds (often called prefetch). A consumer that grabs 1,000 messages and then crashes delays all 1,000 by a full timeout.</p>

    <Diagram figure="FIG. 6" spec={{
      caption: 'A work queue with retries: producers enqueue, workers lease and ack, failures go to a delay queue with growing backoff, and after a maximum number of attempts a message moves to the dead-letter queue for inspection and redrive.',
      nodes: [
        { id: 'p', label: 'Producer', kind: 'service', col: 0, row: 1 },
        { id: 'q', label: 'Work queue', kind: 'queue', col: 1, row: 1, note: 'visibility 60 s' },
        { id: 'w', label: 'Workers', kind: 'worker', col: 2, row: 1, accent: true, note: 'dedupe by msg id' },
        { id: 'db', label: 'Results store', kind: 'store', col: 3, row: 1 },
        { id: 'ext', label: 'Email provider', kind: 'external', col: 3, row: 0 },
        { id: 'delay', label: 'Retry delay', kind: 'queue', col: 2, row: 2, note: '2^n s + jitter' },
        { id: 'dlq', label: 'Dead letters', kind: 'queue', col: 3, row: 3, accent: true, note: 'after 6 tries' },
        { id: 'ops', label: 'Ops dashboard', kind: 'client', col: 4, row: 3 },
      ],
      edges: [
        { from: 'p', to: 'q', label: 'enqueue', step: 1 },
        { from: 'q', to: 'w', label: 'lease', step: 2 },
        { from: 'w', to: 'ext', label: 'send', step: 3 },
        { from: 'w', to: 'db', label: 'record + ack', step: 4 },
        { from: 'w', to: 'delay', label: 'transient fail', style: 'async', step: 5 },
        { from: 'delay', to: 'q', label: 'due', style: 'async', bend: 0.3 },
        { from: 'w', to: 'dlq', label: 'max attempts', style: 'async', step: 6, bend: -0.2 },
        { from: 'ops', to: 'dlq', label: 'inspect, redrive', style: 'read' },
      ],
    }} />

    <h2>Retries with exponential backoff and jitter</h2>
    <p>Most failures a consumer sees are transient: a timeout, a 503 from a dependency, a lock conflict. Retrying is right. Retrying immediately is usually wrong, because whatever caused the failure (an overloaded dependency) is made worse by an instant wave of retries.</p>
    <p>Exponential backoff waits longer after each failure: 1 s, 2 s, 4 s, 8 s, up to a cap. Jitter randomises each wait, for example a random value between zero and the exponential delay. Without jitter, a thousand messages that failed together retry together, at exactly 1 s, 2 s and 4 s, and the dependency sees synchronised spikes. With jitter, the retries spread out into a smooth trickle. The AWS post in further reading simulates this.</p>
    <p>Practical rules:</p>
    <ul>
      <li><strong>Cap the delay and the attempts.</strong> Six attempts with a cap of a few minutes covers most transient outages. Write the numbers next to the retry arrow.</li>
      <li><strong>Classify errors.</strong> Retry timeouts, throttling and 5xx responses. Do not retry validation errors, a 404 for a deleted user, or an invalid address; they will fail identically forever. Send them straight to the dead-letter queue or drop them with a log.</li>
      <li><strong>Retry at one layer.</strong> If the HTTP client retries 3 times, the worker retries 3 times, and the queue redelivers 3 times, one failing call becomes 27 attempts. Pick the layer that owns retries (usually the queue, for durable work) and keep the others shallow.</li>
      <li><strong>Use a delay queue, not a sleeping worker.</strong> A worker that sleeps for 60 seconds holds a slot and a lease doing nothing. Put the message on a delayed or scheduled queue and free the worker.</li>
    </ul>

    <h2>Poison messages and dead-letter queues</h2>
    <p>A poison message is one that fails every time: malformed data, a bug triggered by one specific input, a reference to something deleted. Without a limit, it is redelivered forever, burning worker time and, worse, blocking anything queued behind it if order is enforced.</p>
    <p>A dead-letter queue (DLQ) is where messages go after a maximum number of attempts. It turns an infinite loop into a visible, finite list. Make the DLQ useful:</p>
    <ul>
      <li>Store the original message, the attempt count, and the last error with each entry.</li>
      <li>Alert on DLQ depth or growth rate. A DLQ nobody watches is just a slower way to lose data.</li>
      <li>Support <strong>redrive</strong>: after the bug is fixed, move messages back into the main queue. Because consumers are idempotent, redriving something that partly succeeded is safe.</li>
      <li>Set a retention period that is longer than your team&apos;s realistic response time, such as 14 days, not 1 hour.</li>
    </ul>
    <p>For an <Q slug="oncall-escalation">on-call escalation</Q> system, a page landing in the DLQ is itself an incident. That is a good follow-up answer: the DLQ path for critical messages should alert a human through a separate channel.</p>

    <h2>Ordering vs parallelism</h2>
    <p>A queue with 50 workers processes messages in parallel, which means it does not preserve order. Usually that is fine: sending password reset emails in a slightly different order hurts nobody. When order matters, it almost always matters <em>per key</em>, not globally: updates to one account, events in one conversation, state changes of one job.</p>
    <Compare rows={[
      ['Unordered, many workers', 'Messages are independent: emails, thumbnails, crawl fetches', 'Out-of-order processing; consumers must tolerate it'],
      ['Ordered per key (group or partition by key)', 'Order matters within an entity but entities are independent', 'Parallelism limited by number of keys or partitions; a hot key or a stuck message blocks its group'],
      ['Single ordered queue, one consumer', 'Strict global order with low volume', 'No parallelism; one slow message stalls everything'],
      ['Unordered + version check in consumer', 'You want full parallelism but must not apply stale updates', 'Each message carries a version; consumer drops older ones, so intermediate states may be skipped'],
    ]} />
    <p>The last row is often the best trade. Instead of forcing order in the queue, give each message the entity&apos;s version and let the consumer apply it only if it is newer than what is stored. You keep parallel workers and still end in the right state. Per-key ordering also interacts badly with poison messages: a stuck message blocks its whole key until it is dead-lettered, so keep max attempts low on ordered queues.</p>

    <h2>Idempotent consumers</h2>
    <p>Duplicates come from redelivery after a crash, from a lease expiring on a slow worker, from redrive, and from producers that retry a publish. The consumer must make the second delivery harmless. In short: record the message id in the same transaction as the consumer&apos;s write and skip ids already seen, or make the write itself idempotent (an upsert, a &ldquo;set to&rdquo; rather than &ldquo;add&rdquo;, a version check). For side effects in external systems, pass an idempotency key through. <ArticleLink slug="consistency-and-idempotency">Consistency and idempotency</ArticleLink> covers this in depth; the short version is that at-least-once delivery plus an idempotent consumer gives each effect exactly once.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Sketch the send path of a <Q slug="notification-service">notification service</Q>: event, queue, worker, external email provider. Now play three scenarios in a second colour. One: the provider returns 503 for 10 minutes. Two: one message has an address that the provider always rejects. Three: the worker crashes after the provider accepted the email but before the ack. For each, write how many times the email is attempted, where the message ends up, and whether the user gets zero, one or two emails.</p>
    </Callout>

    <h2>Back-pressure</h2>
    <p>A queue absorbs bursts, which is its main job. But a queue that grows without bound is not absorbing a burst; it is hiding an outage. If producers add 2,000 messages per second and consumers finish 1,500, the backlog grows by 1.8 million messages an hour, and every new message waits longer than the last. At some point the data is too stale to be useful.</p>
    <p>Decide in advance what happens when consumers fall behind:</p>
    <ul>
      <li><strong>Autoscale consumers on queue age</strong>, not just depth. &ldquo;Oldest message is 30 seconds old&rdquo; is a clearer signal than &ldquo;10,000 messages&rdquo;, because it is what users feel.</li>
      <li><strong>Protect the downstream.</strong> Scaling workers is pointless if they all hammer the same database or a rate-limited provider. Cap concurrency to what the dependency can take; the queue holds the rest.</li>
      <li><strong>Push back on producers.</strong> Bound the queue, and when it is full, reject or slow new work at the edge (a 429 with retry-after) rather than accepting work you cannot do.</li>
      <li><strong>Shed or expire stale work.</strong> A <Q slug="price-alerts">price alert</Q> that arrives an hour late is worse than useless. Give messages a deadline and drop or downgrade them once it passes.</li>
      <li><strong>Separate priorities.</strong> Put password resets and marketing emails in different queues with different workers, so a bulk campaign cannot delay a login.</li>
    </ul>

    <Callout title="Common mistake" tone="warning">
      <p>Drawing a queue and saying &ldquo;it handles spikes&rdquo; without saying what happens when the spike lasts an hour. Write the consumer rate next to the worker and the oldest acceptable message age next to the queue. If producers can exceed the first for longer than the second allows, you need one of the back-pressure tactics above.</p>
    </Callout>

    <p>Queues sit under many other patterns. Fan-out workers in <ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink> consume from one, a <Q slug="job-scheduler">job scheduler</Q> is a queue with a clock in front of it, and the numbers for sizing consumers come from <ArticleLink slug="estimates-that-drive-decisions">estimates that drive decisions</ArticleLink>.</p>

    <Takeaways items={[
      'Assume at-least-once delivery: a crash between doing the work and acking means the message comes back.',
      'Size visibility timeouts to several times p99 processing time and extend leases for long jobs; limit prefetch.',
      'Retry transient errors with capped exponential backoff and jitter, at one layer only, using a delay queue.',
      'Send permanent failures and messages past max attempts to a DLQ that stores the error, alerts, and supports redrive.',
      'Order per key only where it matters, or use version checks in the consumer to keep full parallelism.',
      'Make every consumer idempotent by recording message ids with the write or making the write itself repeatable.',
      'Plan back-pressure: scale on queue age, cap concurrency for downstreams, bound the queue, and expire stale work.',
    ]} />
  </>;
}
