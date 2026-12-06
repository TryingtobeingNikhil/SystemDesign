import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'reservations-and-contention',
  title: 'Reservations and contention: selling what you have, exactly once',
  summary: 'How to sell finite inventory without overselling: conditional updates and row locks, holds that expire, pre-split tokens for burst giveaways, and waiting rooms that keep it fair.',
  kind: 'pattern',
  minutes: 11,
  published: '2026-12-06',
  skills: ['Concurrency control', 'Transactions', 'Hot keys', 'Idempotency', 'Back-pressure'],
  practice: ['hotel-booking', 'limited-giveaway', 'concurrent-stream-limits', 'dispatch-matching', 'wire-transfer-api'],
  furtherReading: [
    { title: 'Explicit Locking', publisher: 'PostgreSQL documentation', url: 'https://www.postgresql.org/docs/current/explicit-locking.html', note: 'The reference for row-level lock modes, SELECT FOR UPDATE and how deadlocks are detected, which is exactly what a database-enforced booking path leans on.' },
    { title: 'Transaction Isolation', publisher: 'PostgreSQL documentation', url: 'https://www.postgresql.org/docs/current/transaction-iso.html', note: 'Read the sections on Read Committed and Serializable to see which check-then-act races each level does and does not stop.' },
    { title: 'Working with items and attributes (conditional writes)', publisher: 'Amazon DynamoDB documentation', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItems.html', note: 'Shows the same compare-and-set idea in a key-value store: a write that only applies when a condition on the current item holds.' },
  ],
};

export default function Article() {
  return <>
    <p>Every reservation system protects one sentence: <strong>never sell more than you have</strong>. A hotel has 40 king rooms on the night of the 14th. A giveaway has 10,000 units. An account may stream on 4 screens. A driver can carry one rider. The design work is in two places: making that sentence true when many requests arrive at once, and keeping it true without turning one database row into a queue that everyone waits in.</p>
    <p>This article walks through the tools in the order you should reach for them. Start with the database enforcing the rule. Add holds when a purchase takes minutes, not milliseconds. Pre-split the inventory only when a single row truly cannot keep up. Put a waiting room in front when demand dwarfs supply and fairness becomes part of the product.</p>

    <h2>First, name the unit of inventory</h2>
    <p>Before any locking discussion, write down what exactly is scarce. Getting this wrong is the most common reason a sketch oversells.</p>
    <ul>
      <li><strong>Hotel booking:</strong> a room type on a date (a room-night), not a room. A three-night stay consumes three units, and all three must succeed together. See <Q slug="hotel-booking">hotel booking</Q>.</li>
      <li><strong>Limited giveaway:</strong> one unit of one item, plus a second limit you must also enforce: one per account. See <Q slug="limited-giveaway">limited giveaway</Q>.</li>
      <li><strong>Concurrent streams:</strong> a slot on an account, which is held for as long as playback continues and must be released when a device goes silent. See <Q slug="concurrent-stream-limits">concurrent stream limits</Q>.</li>
      <li><strong>Dispatch:</strong> a driver&apos;s availability. The scarce thing is a person, and you must never offer one driver to two riders at once. See <Q slug="dispatch-matching">dispatch matching</Q>.</li>
    </ul>
    <p>Once the unit is named, the invariant becomes checkable: <em>for every unit, confirmed plus held is at most capacity</em>. Every design below is a different place to enforce that inequality.</p>

    <h2>Database-enforced inventory</h2>
    <h3>The conditional update</h3>
    <p>The simplest correct design keeps a counter per unit and lets the database refuse the write that would break the rule:</p>
    <pre><code>{`UPDATE inventory
   SET reserved = reserved + 1
 WHERE room_type = 'king' AND night = '2026-12-14'
   AND reserved < capacity;
-- 1 row affected: you got it. 0 rows: sold out.`}</code></pre>
    <p>The check and the increment happen in one statement on one row, so two requests cannot both see 39 and both write 40. You do not need a special isolation level for this. You do need to read the affected-row count and treat zero as sold out.</p>
    <Callout title="The race that hides in plain sight" tone="warning">
      <p>Reading the count in one query and inserting a booking in a second query is a check-then-act race. Under the default isolation level of most relational databases, two transactions can both read 39, both decide there is room, and both insert. Either fold the check into the write (conditional update, unique constraint) or lock the row before you read it.</p>
    </Callout>

    <h3>Row locks and lock ordering</h3>
    <p>When the decision needs more logic than a <code>WHERE</code> clause can express, lock first and decide second: <code>SELECT ... FOR UPDATE</code> on the inventory rows, run your checks, write, commit. A multi-night stay locks one row per night. Here is the trap: guest A locks the 14th then the 15th while guest B locks the 15th then the 14th. Each waits on the other, and the database kills one as a deadlock.</p>
    <p>The fix is boring and reliable: <strong>always lock in a fixed order</strong>, for example by (room type, night) ascending. If every transaction acquires locks in the same order, no cycle can form. An alternative is a single statement that updates all three nights with the capacity condition and checks that exactly three rows changed; if not, roll back.</p>

    <h3>Unique constraints as inventory</h3>
    <p>Some limits are not counters at all. &quot;One per account&quot; is a unique index on <code>(giveaway_id, user_id)</code>. Assigned seating is a unique index on <code>(event_id, seat_id)</code>. A unique constraint is the cheapest lock you will ever take, and it doubles as idempotency: a retried request hits the constraint and you return the existing claim instead of a second one. <ArticleLink slug="consistency-and-idempotency">Consistency and idempotency</ArticleLink> goes deeper on retry-safe writes.</p>

    <h3>When one row becomes the bottleneck</h3>
    <p>A row lock serializes writers. If a transaction holds the lock for about 2 ms (a network round trip plus the write), one row tops out near 500 updates per second, and less once commits wait on replication. That number drives the decision:</p>
    <ul>
      <li>A popular hotel room-night might see a few booking attempts per minute. One row is plenty for decades.</li>
      <li>A giveaway of 10,000 units where 1 million people click in the first 10 seconds sends 100,000 requests per second at one row. That is 200 times what it can absorb. Requests pile up, time out, retry and make it worse.</li>
    </ul>
    <p>Database enforcement is the right default. It stops being enough only when the contention on a single unit is extreme, which is a burst-giveaway problem, not a hotel problem.</p>

    <h2>Holds with expiry</h2>
    <p>Many purchases are not one step. A guest picks a room, then spends two to eight minutes entering card details. If you only decrement at payment, two guests can both reach the payment page for the last room and one gets an apology after paying. If you decrement at selection and never give it back, abandoned carts quietly sell you out.</p>
    <p>A hold splits the purchase in two:</p>
    <ol>
      <li><strong>Reserve:</strong> conditionally increment <code>held</code> and insert a hold row with <code>expires_at = now + 10 minutes</code>. The capacity check counts holds and confirmed bookings together.</li>
      <li><strong>Confirm:</strong> after payment succeeds, convert the hold to a booking in one conditional statement that also checks the hold is still active. If it expired and the unit was resold, you refund instead of overselling.</li>
      <li><strong>Release:</strong> a sweeper deletes expired holds and decrements <code>held</code>. Reads can also ignore expired holds lazily, so a slow sweeper costs a little availability, never correctness.</li>
    </ol>
    <Diagram figure="FIG. 1" spec={{
      caption: 'A hold-based booking flow: the inventory store enforces capacity on reserve and on confirm, payment happens between them, and a sweeper returns expired holds.',
      nodes: [
        { id: 'guest', label: 'Guest', kind: 'client', col: 0, row: 1 },
        { id: 'api', label: 'Booking API', kind: 'service', col: 1, row: 1 },
        { id: 'inv', label: 'Inventory DB', kind: 'store', col: 3, row: 1, accent: true, note: 'held + sold ≤ cap' },
        { id: 'pay', label: 'Payment provider', kind: 'external', col: 1, row: 3 },
        { id: 'sweep', label: 'Hold sweeper', kind: 'worker', col: 3, row: 3 },
        { id: 'ttl', label: 'TTL 10 min', kind: 'note', col: 4, row: 2 },
      ],
      edges: [
        { from: 'guest', to: 'api', label: 'pick room', step: 1 },
        { from: 'api', to: 'inv', label: 'reserve hold', step: 2 },
        { from: 'api', to: 'pay', label: 'charge', step: 3 },
        { from: 'api', to: 'inv', label: 'confirm if held', step: 4, bend: 0.35 },
        { from: 'sweep', to: 'inv', label: 'release expired', style: 'async', step: 5 },
      ],
    }} />
    <p>Choosing the TTL is a real trade-off. If 30% of holds are abandoned and holds last 10 minutes, then during a busy hour a noticeable share of your inventory is invisible to shoppers. Shorten the TTL and some honest guests lose their room mid-payment. A practical pattern is a short TTL (5 to 10 minutes) with an extension when the guest reaches the payment form.</p>
    <p>Make the confirm step idempotent with a key tied to the hold. The payment callback may arrive twice, or arrive after the guest&apos;s browser already retried. The same discipline shows up in the <Q slug="wire-transfer-api">wire transfer API</Q>, where a hold on funds plays the role a hold on a room plays here.</p>

    <h2>Burst giveaways: split the counter</h2>
    <p>When one unit gets hundreds of thousands of attempts per second, stop asking one row to decide. Split the decision so each part is uncontended.</p>
    <h3>Pre-split tokens</h3>
    <p>Before the drop, mint 10,000 tokens and spread them across 100 shards of 100, each shard a key in an in-memory store. A request picks a random shard and atomically decrements it. If the result is zero or below, it tries one or two other shards, then reports sold out. Each shard now sees about 1% of the traffic. A winner gets a signed claim, and an asynchronous worker writes the order to the durable database, where a unique <code>(giveaway_id, user_id)</code> constraint enforces one per account.</p>
    <p>The property you want: the tokens are the authority, and the total minted equals the stock. If a shard crashes and loses its remaining 37 tokens, you undersell by 37, which you can fix by re-minting after an audit. You never oversell, because no path creates a token. Shards drain unevenly near the end, so let a small rebalancer move leftovers, or accept a slightly ragged sell-out.</p>
    <h3>Token buckets for admission</h3>
    <p>The same idea, applied to rate rather than stock, is a token bucket in front of the purchase path: let in only as many requests per second as the backend can finish. That is admission control, and it pairs naturally with a waiting room.</p>

    <h2>Queueing users and fairness</h2>
    <p>With 1 million people and 10,000 units, 99% of visitors will lose no matter what you build. The design question becomes how they lose and whether it feels fair.</p>
    <ul>
      <li><strong>Waiting room:</strong> visitors get a position and a page that polls. A gate admits them at the rate the purchase path can serve, say 2,000 per second, and hands each a signed admission token that expires in a few minutes. The purchase API rejects requests without a valid token, so bots that skip the page gain nothing.</li>
      <li><strong>First come, first served</strong> rewards fast networks and scripts. It is simple to explain, and it turns your launch into a latency contest.</li>
      <li><strong>Lottery:</strong> collect entries for a window (say 5 minutes), dedupe by account and payment instrument, then draw winners. Arrival time stops mattering, the backend load becomes flat, and abuse moves to account creation, which you can attack with verification.</li>
    </ul>
    <p>Whichever you choose, say it in the product. People accept losing a lottery more easily than losing a race they could not see. The broader patterns for shedding load sit in <ArticleLink slug="queues-retries-dead-letters">queues, retries and dead letters</ArticleLink>.</p>

    <h2>The same pattern in disguise</h2>
    <h3>Concurrent stream limits</h3>
    <p>A stream slot is a hold that renews itself. Starting playback acquires a lease row with a conditional insert (active leases for the account under 4). The player heartbeats every 30 seconds and each heartbeat extends the lease to 90 seconds out. A crashed TV simply stops renewing, and its slot frees itself without anyone calling &quot;stop&quot;. The interesting decisions are the lease length (how long a dead device blocks a live one) and what to do at the limit: refuse, or let the newest device evict the oldest. Presence-style counting with heartbeats is covered in <ArticleLink slug="counting-at-scale">counting at scale</ArticleLink>.</p>
    <h3>Dispatch matching</h3>
    <p>Here the inventory is a driver. The matcher picks a candidate and then claims them with a conditional update: set state from <code>available</code> to <code>offered</code> for this trip, only if the state is still <code>available</code>. If zero rows change, another matcher got there first; pick the next candidate. The offer carries an expiry (say 15 seconds) so a driver who ignores it returns to the pool. Finding candidates is a geospatial problem (see <ArticleLink slug="geospatial-indexing">geospatial indexing</ArticleLink>); claiming them is a reservation problem.</p>

    <Compare rows={[
      ['Conditional update or row lock', 'Each unit sees modest contention (hundreds of writes per second or less) and the purchase is one quick step.', 'One hot row caps throughput near a few hundred writes per second. Multi-row locks need a fixed order to avoid deadlocks.'],
      ['Hold with expiry, then confirm', 'Purchase spans minutes (payment, form filling) and you must not let two people pay for the last unit.', 'Abandoned holds hide inventory for the TTL. Needs a sweeper, idempotent confirm and a refund path for late payments.'],
      ['Pre-split tokens across shards', 'A single burst far beyond one row\u2019s capacity, such as a timed giveaway.', 'Uneven drain at the end, an extra in-memory tier, and asynchronous order writes you must reconcile.'],
      ['Waiting room or lottery in front', 'Demand is 10x to 1000x supply and fairness or bot resistance matters.', 'More product surface (positions, tokens, messaging) and a slower experience for everyone.'],
    ]} />

    <Callout title="Try it on paper" tone="try">
      <p>Sketch a hotel with one king room left on the 15th. Guest A wants the 14th to 16th; guest B wants the 15th only. Write the exact statements each request runs, then draw a timeline where both arrive within 1 ms. Show which statement fails for whom and why no deadlock occurs.</p>
      <p>Then change the problem: 50,000 sneakers, 2 million people, drop at 10:00. Estimate requests per second in the first 10 seconds, decide how many token shards you need if each shard comfortably handles 20,000 operations per second, and mark where &quot;one pair per account&quot; is enforced.</p>
    </Callout>

    <Takeaways items={[
      'Name the scarce unit first (room-night, item, slot, driver) and write the invariant as an inequality you can point to.',
      'Default to the database enforcing it: a conditional update, a row lock taken in a fixed order, or a unique constraint.',
      'Use holds with a TTL when buying takes minutes. Confirm with a conditional write that checks the hold is still valid, and keep a refund path.',
      'Only split inventory into pre-minted tokens when one row cannot keep up; make tokens the authority so failures undersell rather than oversell.',
      'When demand dwarfs supply, design the losing experience: a waiting room with signed admission tokens, or a lottery.',
    ]} />
  </>;
}
