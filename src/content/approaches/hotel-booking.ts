import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'hotel-booking',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified invariants, idempotency scope, failure cases and estimates. Scoped the lock-wait re-check to PostgreSQL READ COMMITTED, added explicit ordered row locks (a multi-row UPDATE has no lock order), made cancel one transaction, fixed the hold flow so lazy expiry is actually safe, and completed the search read estimate.' },
  framing: 'This is an inventory problem over date ranges. The read path (search) can be stale and cached; the write path (confirm) must decrement several nightly counters atomically and never go below zero. The question tests whether you can model inventory so that one short transaction enforces the rule, and whether retries and cancellations stay correct.',
  assumptions: [
    'Inventory is a count per (property, room type, night), not individual rooms. Room assignment happens at check-in and is out of scope.',
    'Booking volume is small (20 per second at peak), so a relational database with row-level locking handles it; contention, not throughput, is the risk.',
    'A stay never spans properties, so all rows touched by one booking can live on the same partition if you partition by property.',
    'Confirmation is a single request with no slow external step in the middle (payments are out of scope). If a slow step appears, holds become attractive.',
  ],
  invariants: [
    'For every (property, room type, night), reserved never exceeds total.',
    'A booking reserves every night of the stay or none of them.',
    'A (guest, idempotency key) pair maps to at most one reservation, and a cancellation releases each night exactly once.',
  ],
  estimates: [
    { quantity: 'Inventory rows', value: '50,000 × 6 × 365 ≈ 110M rows × ~60 B ≈ 7 GB', decision: 'Fits on one primary with an index on (property, room type, night). Partition by property for headroom and so a stay is a single-partition transaction.' },
    { quantity: 'Booking row updates', value: '20 bookings/s × ~3 nights ≈ 60 row updates/s', decision: 'Throughput is trivial; design for correctness under contention on a few hot rows rather than for scale.' },
    { quantity: 'Search reads', value: '1,000/s × up to 14 nights × 6 types ≈ up to 84,000 row reads/s', decision: 'Too many row reads to hit the primary for every search; serve search from a cached availability view and accept up to a minute of staleness.' },
  ],
  approaches: [
    {
      id: 'db-enforced-inventory',
      name: 'Database-enforced nightly inventory',
      stance: 'recommended',
      summary: 'Keep one counter row per room type per night. Confirm a booking with a single transaction that conditionally increments every night of the stay, inserts the reservation and the idempotency record, and rolls back if any night is full. Search reads a cached availability view refreshed from a change feed.',
      sketch: {
        caption: 'Search reads a cached availability view; booking and cancellation run one conditional transaction on the inventory database, whose change feed refreshes the view.',
        nodes: [
          { id: 'guest', label: 'Guest app', kind: 'client', col: 0, row: 1 },
          { id: 'search', label: 'Search API', kind: 'service', col: 1, row: 0 },
          { id: 'view', label: 'Availability view', kind: 'cache', col: 2, row: 0, note: 'per property-month' },
          { id: 'booking', label: 'Booking API', kind: 'service', col: 1, row: 2 },
          { id: 'db', label: 'Inventory DB', kind: 'store', col: 3, row: 2, accent: true, note: 'row per type-night' },
          { id: 'feed', label: 'Change feed', kind: 'queue', col: 4, row: 1 },
        ],
        edges: [
          { from: 'guest', to: 'search', label: 'dates, guests', step: 1 },
          { from: 'search', to: 'view', label: 'lookup', style: 'read', step: 2 },
          { from: 'guest', to: 'booking', label: 'book / cancel', step: 3 },
          { from: 'booking', to: 'db', label: 'one transaction', step: 4 },
          { from: 'db', to: 'feed', label: 'row changes', style: 'async', step: 5 },
          { from: 'feed', to: 'view', label: 'refresh', style: 'async', step: 5, bend: 0.2 },
        ],
      },
      flow: [
        { title: 'Guest searches', detail: 'The guest sends property (or city), dates and party size. The search API expands the stay into nights: check-in through the night before checkout.' },
        { title: 'Read the cached availability view', detail: 'The view holds remaining = total - reserved per room type per night, grouped by property and month so one search reads one or two cache entries. A room type is shown as available only if every night has remaining > 0. Misses read a database replica.' },
        { title: 'Guest confirms or cancels with a key', detail: 'The app generates an idempotency key when the guest opens the confirm screen and sends it with POST /reservations (or the cancel call), so a retry carries the same key.' },
        { title: 'One conditional transaction', detail: 'Insert the idempotency row (unique on guest and key); on conflict, return the stored result. Lock the stay\'s night rows in ascending night order (SELECT ... ORDER BY night FOR UPDATE), then run UPDATE inventory SET reserved = reserved + 1 WHERE property = ? AND room_type = ? AND night >= ? AND night < ? AND reserved < total, and require the affected row count to equal the number of nights; otherwise roll back and report which night is full. Insert the reservation in the same transaction. A CHECK (reserved <= total) is the backstop. Cancel is the mirror, also in one transaction: flip the reservation from confirmed to cancelled with a conditional update, and only if that update matched, decrement each night.' },
        { title: 'Refresh the view', detail: 'Committed row changes flow through a change feed (or a transactional outbox) to a worker that rewrites the affected property-month entries in the availability view. Lag is usually seconds and bounded by the one-minute staleness budget.' },
      ],
      components: [
        { name: 'Inventory model', choice: 'Counter row per (property, room type, night) with total and reserved', why: 'Turns "is this room free for these dates" into a range of point rows, so one indexed UPDATE checks and claims every night. Individual room records with interval overlap queries work but make the check far more expensive and the locking harder to reason about.' },
        { name: 'Concurrency control', choice: 'Explicit row locks taken in night order, then a conditional UPDATE', why: 'Two bookings on the same night serialize on that row lock. In PostgreSQL at READ COMMITTED, the waiter then reads the latest committed version of the row, so its reserved < total check sees the winner\'s increment and the loser rolls back; at REPEATABLE READ or SERIALIZABLE it gets a serialization error instead and must retry the transaction. Other databases behave differently, so state your database and isolation level. Either way the affected-row-count check and the CHECK constraint make overselling impossible. A single multi-row UPDATE does not promise a lock order, so locking with ORDER BY night first is what prevents deadlocks between overlapping stays; if one still occurs, the database aborts one transaction and the API retries it.' },
        { name: 'Idempotency record', choice: 'Unique (guest_id, key) row with a request hash and the result, written inside the booking transaction', why: 'Because it commits or rolls back with the reservation, there is no window where the key is recorded but the booking is not, or the reverse. A retry with a different body is rejected rather than silently answered.' },
        { name: 'Partitioning', choice: 'By property id', why: 'Every night of a stay is on one partition, so the booking never needs a distributed transaction. Partitioning by date would split one stay across shards.' },
        { name: 'Availability view', choice: 'Cache keyed by property and month, refreshed from the change feed with a 60-second TTL', why: 'Keeps 1,000 searches per second off the primary and bounds staleness even if a refresh is lost.' },
      ],
      failures: [
        { scenario: 'Two guests race for the last room on overlapping nights', response: 'Both transactions try to lock the shared night. The second waits, then its WHERE reserved < total fails for that night, the affected row count comes up short, and it rolls back with "sold out for the night of the 14th".' },
        { scenario: 'Commit succeeds but the response is lost and the app retries', response: 'The retry hits the unique (guest, key) row, which committed with the reservation, and returns the stored confirmation. No second set of nights is reserved.' },
        { scenario: 'The booking service crashes between updating inventory and inserting the reservation', response: 'Both are in one transaction, so the database rolls the inventory change back when the connection drops. The client retries with the same key and starts clean.' },
        { scenario: 'The change feed lags and search shows a sold-out room as available', response: 'The guest finds out at confirmation, which is authoritative. Return the specific night that is full plus fresh availability for nearby dates, and invalidate that property-month entry immediately.' },
        { scenario: 'Hundreds of attempts per second on one property-night (overload on a hot row)', response: 'Requests queue on one row lock; each transaction holds it for a few milliseconds, so throughput caps at a few hundred per second. Set a short lock timeout (about 2 seconds), limit concurrent booking transactions per property at the API, and fail fast with "try again" instead of letting connections pile up. Once remaining hits zero, the API can reject from the cache without touching the row.' },
        { scenario: 'Primary fails over', response: 'In-flight bookings fail and clients retry with the same key. Use synchronous replication to at least one replica so a confirmed booking is not lost in failover.' },
      ],
      winsWhen: 'Confirmation is one fast step, booking volume is modest, and a stay lives on a single partition. The database alone enforces the invariant, so there is no expiry process to run or debug.',
      costs: 'Nothing is reserved while the guest fills in details, so they can lose the room at the last click. Hot property-nights serialize on row locks, and search is honestly stale for up to a minute.',
    },
    {
      id: 'hold-then-confirm',
      name: 'Hold-based reservation flow',
      stance: 'alternative',
      summary: 'When the guest starts checkout, place a time-limited hold that counts against inventory, then convert it to a reservation on confirm. Abandoned holds expire on their own, so the guest is promised the room during a slow checkout.',
      flow: [
        { title: 'Create a hold', detail: 'In one transaction, lock the stay\'s inventory rows in night order (SELECT ... FOR UPDATE), check that reserved + unexpired holds covering that night < total for every night, and insert a hold row (room type, nights, expires_at = now + 10 minutes from the database clock, hold id). The row locks serialize concurrent holds, so two guests cannot both see the last room as free.' },
        { title: 'Guest completes details', detail: 'The app shows a countdown. The hold id travels with the confirm request and doubles as the idempotency key.' },
        { title: 'Confirm', detail: 'UPDATE holds SET status = confirmed WHERE id = ? AND status = held AND expires_at > now(). If it matched, increment reserved for each night (the hold stops counting once confirmed, so the total claimed does not change) and insert the reservation in the same transaction. If it did not match, the hold expired and the guest must start over.' },
        { title: 'Expire', detail: 'A sweeper releases holds past expires_at with the same conditional update (status = held), so a confirm and an expiry cannot both win. Correctness does not depend on the sweeper running on time if the availability check ignores holds whose expires_at has passed.' },
      ],
      components: [
        { name: 'Hold record', choice: 'Row with status (held, confirmed, released) and server-side expires_at', why: 'One conditional status transition resolves the race between a late confirm and the sweeper; the database clock, not the client, decides expiry.' },
        { name: 'Expiry', choice: 'Lazy (ignore expired holds in checks) plus a periodic sweeper', why: 'Lazy expiry keeps inventory correct even if the sweeper is down; the sweeper keeps counters and the availability view tidy.' },
      ],
      failures: [
        { scenario: 'Guests abandon checkout en masse during a sale', response: 'Inventory looks sold out while holds are pending. Shorten the hold window for hot dates, cap holds per guest, and release holds when the app is closed.' },
        { scenario: 'Confirm arrives one second after expiry', response: 'The conditional update matches nothing, so the guest gets a clear "your hold expired" and fresh availability. Never extend a hold implicitly on confirm.' },
      ],
      winsWhen: 'Checkout includes a slow or external step (payment authorization, a third-party channel manager, a long guest form) and the business wants to promise the room during it.',
      costs: 'More states and an expiry process to run. Abandoned holds make inventory look scarcer than it is, and bots can hold rooms they never buy, so you need per-guest hold limits.',
    },
  ],
  followUpNotes: [
    'Name the enforcer: the conditional UPDATE in the booking transaction, with row locks taken in night order. Walk through the loser re-checking reserved < total after the lock wait and rolling back because the affected row count is short (that re-check is PostgreSQL READ COMMITTED behavior; at stricter isolation levels the loser gets a serialization error and retries). Mention the CHECK constraint as a backstop and why a read-then-write in two statements without locks oversells.',
    'The idempotency row is unique on guest and key and is written in the same transaction as the reservation, so the retry returns the original confirmation. Cover the in-progress case (second request waits on the unique index or gets a retry-later) and a reused key with a different body (reject).',
    'Search can be stale for a minute; the confirm transaction is the only authority. Return which night is full plus alternatives, and invalidate the cached entry on that error. The product page can also re-check the specific room type with a fresh replica read before showing the confirm button.',
    'Describe the hold alternative: a hold row with server-side expires_at counted against inventory, a conditional confirm (status = held and not expired), lazy expiry in the availability check, and a sweeper. Discuss hold length, per-guest limits, and the cost of inventory locked by abandoned holds.',
    'Contention lands on a handful of property-night rows. Each transaction holds the lock briefly, so you get a few hundred bookings per second per row at best. Short lock timeouts, per-property admission at the API, failing fast once remaining is zero, and a waiting room for extreme cases. Sharding does not help because the hot rows are one key.',
  ],
  pitfalls: [
    'Checking availability with a SELECT and then writing in a separate statement without a lock or a conditional update, which oversells under concurrency.',
    'Counting the checkout day as a night, or modelling stays as intervals on individual rooms and then struggling to write the overlap query under time pressure.',
    'Storing the idempotency key in a cache outside the transaction, so a crash between the two leaves a key with no booking or a booking with no key.',
    'Partitioning inventory by date, which turns every multi-night stay into a distributed transaction.',
  ],
};

export default approach;
