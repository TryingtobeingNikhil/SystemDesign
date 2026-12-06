import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'consistency-and-idempotency',
  title: 'Consistency and idempotency in practice',
  summary: 'What read-your-writes, linearizable and eventual consistency mean for a real feature, why retries create duplicates, and how idempotency keys and idempotent consumers make "effectively once" possible.',
  kind: 'pattern',
  minutes: 12,
  published: '2026-12-06',
  skills: ['Consistency models', 'Idempotency', 'Transactions', 'API design', 'Concurrency control'],
  practice: ['wire-transfer-api', 'card-payments', 'hotel-booking', 'limited-giveaway', 'notification-service', 'key-value-store'],
  furtherReading: [
    { title: 'Designing robust and predictable APIs with idempotency', publisher: 'Stripe blog', url: 'https://stripe.com/blog/idempotency', note: 'A payments team explains why network failures make retries unavoidable and how client-supplied keys let a server answer a retry with the original result.' },
    { title: 'Idempotent requests (API reference)', publisher: 'Stripe documentation', url: 'https://docs.stripe.com/api/idempotent_requests', note: 'A concrete, production contract for idempotency keys, including how long keys are kept and what happens when a retry carries different parameters.' },
    { title: 'Making retries safe with idempotent APIs', publisher: 'Amazon Builders’ Library', url: 'https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/', note: 'Covers client request tokens, what to return when a token is reused with different input, and how to record the token atomically with the side effect.' },
    { title: 'Consistency Models', publisher: 'Jepsen', url: 'https://jepsen.io/consistency', note: 'A clickable map of consistency models and how they relate, with short definitions of linearizability, sequential consistency and session guarantees.' },
    { title: 'Eventually Consistent', publisher: 'Werner Vogels, All Things Distributed', url: 'https://www.allthingsdistributed.com/2008/12/eventually_consistent.html', note: 'A short essay from Amazon’s CTO on client-side guarantees such as read-your-writes and monotonic reads under eventual consistency.' },
  ],
};

export default function Article() {
  return <>
    <p>Two questions come up in almost every design that moves money, holds inventory, or sends messages. First: when one person changes something, who sees the change, and when? Second: when a request is retried, does the action happen twice? The first is about consistency. The second is about idempotency. They are separate ideas, but they meet at the same spot on your sketch: the write to the store that holds the truth.</p>
    <p>This article skips formal definitions where a concrete feature makes the point better, and focuses on what to draw and say.</p>

    <h2>Consistency guarantees, by what the user sees</h2>
    <h3>Eventual consistency</h3>
    <p>Replicas accept the write at different times, and if writes stop, they all converge. In between, a reader can see old data, and two readers can see different data. That is fine for a like count, a profile photo, or a follower list: a few seconds of staleness costs nothing.</p>
    <p>What eventual consistency does not tell you is <em>how long</em> or <em>in what order</em>. If a user posts a comment and then reloads the page, a plain eventually consistent read might not show the comment. That feels broken even though nothing is wrong with the data.</p>

    <h3>Read-your-writes and other session guarantees</h3>
    <p>Read-your-writes promises that a user always sees their own writes, even if others see them later. It is often all a product needs. Common ways to get it:</p>
    <ul>
      <li>Route a user&apos;s reads to the primary for a short window (say 10 seconds) after they write.</li>
      <li>Have the client remember the version or log position of its last write and ask for a replica that has caught up to at least that point.</li>
      <li>Show the write optimistically on the client from local state while the server catches up.</li>
    </ul>
    <p>Close relatives: <strong>monotonic reads</strong> (you never see data go backwards, usually done by sticking a session to one replica) and <strong>consistent prefix</strong> (you never see a reply before the message it answers, which matters in <Q slug="chat-app">chat</Q>).</p>

    <h3>Linearizable</h3>
    <p>Linearizability means the system behaves as if there is one copy of each item and every operation takes effect at a single instant between its start and its end. Once a write completes, every later read, from anyone, sees it. This is what you need when two people race for the same thing: the last seat, the last unit of a <Q slug="limited-giveaway">limited giveaway</Q>, a username, a lock.</p>
    <p>It costs coordination. A linearizable write needs agreement from a leader or a quorum, so it is slower and becomes unavailable on the minority side of a network partition. Do not ask for it everywhere. Ask for it on the one or two keys where a race would break an invariant.</p>

    <h3>Conditional writes: the tool you actually reach for</h3>
    <p>In practice you rarely say &ldquo;make the database linearizable&rdquo;. You use a single-key atomic operation that the store already provides:</p>
    <ul>
      <li><strong>Insert if absent</strong>: create a short alias or a username only if nobody has it.</li>
      <li><strong>Compare-and-set on a version</strong>: update the document only if its version is still 17.</li>
      <li><strong>Conditional decrement</strong>: <code>UPDATE stock SET n = n - 1 WHERE id = ? AND n &gt; 0</code>, then check that one row changed.</li>
    </ul>
    <p>These give you linearizable behaviour exactly where it matters, scoped to one row or key, without making the rest of the system pay. On <Q slug="hotel-booking">hotel booking</Q> or a giveaway, naming the conditional write that enforces &ldquo;never oversell&rdquo; is usually the strongest single thing you can say. <ArticleLink slug="reservations-and-contention">Reservations and contention</ArticleLink> goes deeper on holds and hot inventory.</p>

    <Compare rows={[
      ['Eventual', 'Staleness is harmless: counts, feeds, profiles, search indexes', 'Users may not see their own change; ordering surprises without extra care'],
      ['Read-your-writes', 'Users edit their own data and expect to see it on reload', 'Session routing or version tracking; others can still see old data'],
      ['Conditional write on one key', 'A single item has an invariant: unique name, stock never below zero', 'Contention on hot keys; only covers one key at a time'],
      ['Linearizable across many keys (transactions)', 'An invariant spans items: debit one account and credit another', 'Coordination latency, lower availability under partition, harder to scale'],
    ]} />

    <h2>Why retries create duplicates</h2>
    <p>Here is the failure that idempotency exists to fix. A client sends &ldquo;transfer 100 from A to B&rdquo;. The server does the transfer, commits it, and starts sending the response. The connection drops. From the client&apos;s point of view, the request timed out. It has no way to know whether the transfer happened.</p>
    <p>It has two choices. Give up, and maybe the transfer never happened. Retry, and maybe it happens twice. Every layer has this problem: mobile apps retry, load balancers retry, SDKs retry, queue consumers get redelivered messages. You cannot make the network reliable, so you must make the retry safe.</p>
    <p>Some operations are naturally safe to repeat. &ldquo;Set the display name to Ana&rdquo; leaves the same state if applied twice. &ldquo;Add 100 to the balance&rdquo;, &ldquo;send an email&rdquo;, and &ldquo;charge the card&rdquo; are not. The design work is turning the second kind into the first.</p>

    <h2>Idempotency keys</h2>
    <p>The client generates a unique key (a random UUID is fine) for each logical operation and sends it with every attempt of that operation. The server records the key together with the outcome. If the same key arrives again, the server returns the stored outcome instead of doing the work again.</p>

    <Diagram figure="FIG. 3" spec={{
      caption: 'An idempotent transfer: the API claims the idempotency key and applies the ledger change in one transaction, so a retry with the same key returns the stored result instead of moving money twice.',
      nodes: [
        { id: 'app', label: 'Client app', kind: 'client', col: 0, row: 1, note: 'key = uuid per action' },
        { id: 'api', label: 'Transfer API', kind: 'service', col: 1, row: 1 },
        { id: 'db', label: 'Ledger DB', kind: 'store', col: 3, row: 1, accent: true, note: 'one transaction' },
        { id: 'keys', label: 'Idempotency keys', kind: 'store', col: 3, row: 0, note: 'unique (account, key)' },
        { id: 'out', label: 'Outbox', kind: 'queue', col: 3, row: 2 },
        { id: 'notify', label: 'Notifier', kind: 'worker', col: 4, row: 2 },
        { id: 'n', label: 'retry = same key', kind: 'note', col: 0, row: 2 },
      ],
      edges: [
        { from: 'app', to: 'api', label: 'POST + key', step: 1 },
        { from: 'api', to: 'keys', label: 'claim key', step: 2 },
        { from: 'api', to: 'db', label: 'debit + credit', step: 3 },
        { from: 'db', to: 'out', label: 'same txn', step: 4 },
        { from: 'out', to: 'notify', label: 'at least once', style: 'async', step: 5 },
        { from: 'api', to: 'app', label: 'stored result', style: 'read', bend: 0.4 },
      ],
    }} />

    <h3>Record the key atomically with the effect</h3>
    <p>The key is only useful if &ldquo;key recorded&rdquo; and &ldquo;work done&rdquo; cannot disagree. If you check a cache for the key, do the transfer, then write the key, a crash between the last two steps loses the key and the next retry transfers again. Put the key row and the ledger rows in the same database transaction, with a unique constraint on the key. A concurrent duplicate then fails the constraint and waits for, or reads, the first attempt&apos;s result.</p>
    <p>When the effect is in another system you cannot share a transaction with (a card network, an email provider), pass your key through if the provider supports one, and record the attempt state (started, succeeded, failed) so a retry knows whether to resume, wait or return. <Q slug="card-payments">Card payments</Q> is a good place to practise this.</p>

    <h3>Scope</h3>
    <p>Keys must be scoped to whoever generated them. Make the unique constraint <code>(account_id, key)</code>, not just <code>key</code>, so one client cannot collide with or probe another&apos;s keys. Also store a hash of the request parameters: if the same key comes back with a different amount, that is a client bug, and the right answer is an error, not silently returning the old result.</p>

    <h3>Expiry</h3>
    <p>Keys cannot live forever, and they do not need to. They exist to cover the retry window. If clients retry for at most a few minutes, keeping keys for 24 hours gives a wide margin. Pick a number based on the longest realistic retry, including a phone that goes offline and resumes the next morning, and write it down as a contract. For money movement, some teams keep the key for as long as the record itself; storage is cheap compared with a double payment.</p>

    <h2>Dedupe when you cannot control the sender</h2>
    <p>Sometimes the duplicate comes from a source that will not send a key: a webhook provider, a sensor, an upstream queue. Then derive one. Use the provider&apos;s event id if it has one; otherwise hash the fields that define &ldquo;the same event&rdquo; (source, type, natural id, timestamp bucket). Keep a dedupe table or set with a TTL slightly longer than the source&apos;s maximum redelivery window.</p>
    <p>Be honest about what natural dedupe catches. Two legitimately separate events with identical fields will be merged. That is usually acceptable for notifications and analytics, and usually not acceptable for payments, which is why payment APIs insist on explicit keys.</p>

    <h2>At-least-once plus idempotent consumer equals effectively once</h2>
    <p>Messaging systems offer roughly three delivery promises. At-most-once can lose messages. Exactly-once delivery across independent systems is not something a network can promise end to end. At-least-once never loses a message but may deliver it more than once. The practical recipe is: <strong>use at-least-once delivery, and make the consumer idempotent</strong>. The result is that each message&apos;s effect happens once, even if the message arrives three times.</p>
    <p>An idempotent consumer does one of these:</p>
    <ul>
      <li>Records the message id in the same transaction as its write, and skips ids it has already processed.</li>
      <li>Makes the write itself idempotent: an upsert keyed by a natural id, or &ldquo;set status to shipped&rdquo; instead of &ldquo;advance status by one step&rdquo;.</li>
      <li>Uses a version check: apply the update only if the stored version is older than the message&apos;s version, which also handles out-of-order delivery.</li>
    </ul>
    <p>The transactional outbox in Fig. 3 is the same idea on the producer side. Instead of writing to the database and then publishing an event (a crash in between loses the event), write the event to an outbox table in the same transaction and let a relay publish it at least once. Downstream consumers dedupe. This is how a <Q slug="notification-service">notification service</Q> avoids both missed and doubled sends. <ArticleLink slug="queues-retries-dead-letters">Queues, retries and dead letters</ArticleLink> covers the delivery side in more detail.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Sketch the <Q slug="wire-transfer-api">wire transfer API</Q> with four boxes: client, API, ledger database, notifier. Now draw a lightning bolt on every arrow and, for each one, write what happens if the connection dies right after the receiver finishes its work. For each bolt, write the one mechanism that prevents a double transfer or a double notification. If any bolt has no answer, add the box that fixes it.</p>
    </Callout>

    <Callout title="Common mistake" tone="warning">
      <p>Checking the idempotency key in a cache before the write, and storing it after. Two concurrent retries both see &ldquo;not found&rdquo; and both do the work. The check and the effect must be one atomic step, usually a unique constraint inside the same transaction.</p>
    </Callout>

    <h2>Putting it on the board</h2>
    <p>When a question involves money, inventory or messages, add three small things to your sketch: the conditional write or transaction that enforces the invariant (accent that box), the idempotency key with its scope and expiry written next to the API, and &ldquo;at least once, consumer dedupes by id&rdquo; written next to every async arrow. That is often enough to answer the first two follow-ups before they are asked. For how per-key ordering and partitioning interact with this, see <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>; for why the <ArticleLink slug="case-study-dynamo-paper">Dynamo paper</ArticleLink> chose eventual consistency for a shopping cart, see that case study.</p>

    <Takeaways items={[
      'Pick consistency per feature: eventual for counts and feeds, read-your-writes for users editing their own data, conditional writes for single-key invariants.',
      'Ask for linearizable behaviour only on the keys where a race breaks an invariant, and name the conditional write that enforces it.',
      'Timeouts make the outcome unknown, so every client retries; design every non-idempotent write to survive a retry.',
      'Store the idempotency key in the same transaction as the effect, with a unique constraint scoped to the caller.',
      'Give keys an expiry longer than the longest realistic retry and reject a reused key with different parameters.',
      'At-least-once delivery plus an idempotent consumer gives each effect exactly once; use an outbox to publish events reliably.',
    ]} />
  </>;
}
