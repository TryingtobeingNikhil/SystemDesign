import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'price-alerts',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified storage, matching and hot-product estimates and the replay behavior after a mid-page crash. Closed a race where an alert created while a drop was being matched could miss the crossing and stay armed below its target: creation and the matcher\'s final catch-up pass now serialize on the product\'s last-processed price row.' },
  framing: 'The trick is to turn matching inside out: instead of checking every alert against current prices, store alerts sorted by threshold per product, so a price change from old to new selects exactly the alerts whose thresholds lie between the two. After that the question is about doing it once: an alert state machine that makes each crossing fire one notification even across crashes, retries and flapping prices, and a delivery path that can absorb millions of matches on one hot product.',
  assumptions: [
    'The pricing system publishes every price change with a per-product, increasing version number to a durable log, partitioned by product id.',
    'Percentage-drop alerts can be converted to an absolute target when created (current price × (1 - percentage)), which matches what users expect: "10% below what it was when I asked".',
    'Most price changes match zero alerts; a small share of products (the popular ones) hold most alerts.',
    'The notification service deduplicates on the idempotency key we provide.',
  ],
  invariants: [
    'An alert fires at most once per crossing: its state moves from ARMED to FIRED with a conditional update, and only a later rise above the re-arm price moves it back.',
    'Every alert that moved to FIRED results in a notification attempt, because the state change and the outbox row commit in the same transaction.',
    'Price events for a product are applied in version order; an older or duplicate event never moves an alert.',
    'A notification is not sent if the price has already risen back above the target by send time.',
  ],
  estimates: [
    { quantity: 'Alert storage', value: '200M alerts × ~120 B ≈ 24 GB plus indexes', decision: 'Fits a modest partitioned database. Partition by product id so one price change touches one partition, and index (product, state, target).' },
    { quantity: 'Matching work', value: '20M price changes/day ≈ 230/s average, bursts to ~5,000/s in sale events', decision: 'One indexed range query per change is cheap. Scanning all alerts per change, or re-checking all alerts periodically, would be 200M checks per pass and is never needed.' },
    { quantity: 'Hot product burst', value: '2M matches on one change, to be notified within 5 minutes ≈ 6,700 notifications/s from one product', decision: 'Match in pages and hand off through an outbox and queue so the notification service gets a smooth, rate-controlled stream instead of 2M calls at once.' },
  ],
  approaches: [
    {
      id: 'threshold-range-match',
      name: 'Alerts indexed by product and threshold, matched by price range',
      stance: 'recommended',
      summary: 'Store alerts partitioned by product with an index on target price. For each price change, select armed alerts whose target lies between the new price and the last processed price, flip them to FIRED in batches with an outbox row each, and let a dispatcher deliver through the notification service with idempotency keys after a quick current-price check.',
      sketch: {
        caption: 'Price changes flow through a log to a matcher that range-scans alerts by threshold and flips them to fired with outbox rows; a dispatcher rechecks the price and sends idempotent notifications.',
        nodes: [
          { id: 'user', label: 'Shopper app', kind: 'client', col: 0, row: 0 },
          { id: 'api', label: 'Alert API', kind: 'service', col: 1, row: 0 },
          { id: 'store', label: 'Alert store', kind: 'store', col: 2, row: 1, accent: true, note: '(product, state, target)' },
          { id: 'pricing', label: 'Pricing system', kind: 'service', col: 0, row: 2 },
          { id: 'log', label: 'Price changes', kind: 'queue', col: 1, row: 2, note: 'by product, versioned' },
          { id: 'matcher', label: 'Matcher', kind: 'worker', col: 2, row: 2, accent: true },
          { id: 'dispatch', label: 'Outbox dispatcher', kind: 'worker', col: 3, row: 1 },
          { id: 'prices', label: 'Current prices', kind: 'cache', col: 3, row: 0 },
          { id: 'notify', label: 'Notification svc', kind: 'external', col: 4, row: 1 },
        ],
        edges: [
          { from: 'user', to: 'api', label: 'set target', step: 1 },
          { from: 'api', to: 'store', label: 'alert ARMED', step: 1 },
          { from: 'pricing', to: 'log', label: 'price v42', style: 'async', step: 2 },
          { from: 'log', to: 'matcher', label: 'in order', style: 'async', step: 3 },
          { from: 'matcher', to: 'store', label: 'range + flip', step: 4 },
          { from: 'store', to: 'dispatch', label: 'outbox', style: 'async', step: 5 },
          { from: 'dispatch', to: 'prices', label: 'still below?', style: 'read', step: 6 },
          { from: 'dispatch', to: 'notify', label: 'send + key', step: 6 },
        ],
      },
      flow: [
        { title: 'Create an alert', detail: 'The API stores (alert id, user, product, target price, re-arm price, state ARMED, trigger count, expiry) in the partition for that product. A percentage alert is converted to an absolute target from the current price. In the same transaction the API takes a shared lock on the product\'s last-processed price row and compares against that price; if it is already at or below the target, the API tells the user immediately instead of arming an alert that would never cross.' },
        { title: 'Price change is published', detail: 'The pricing system writes each change to a durable log partitioned by product id, with the product\'s new price and an increasing version number.' },
        { title: 'Matcher consumes in order', detail: 'One matcher consumer owns each log partition, so a product\'s changes are processed in order. It keeps the last processed price and version per product in the alert store, ignores events with an older or equal version, and uses its own last processed price as the "old" price rather than trusting the event.' },
        { title: 'Range match and flip', detail: 'On a drop from old price P0 to new price P1, the matcher selects ARMED alerts with P1 ≤ target < P0, in pages of 10,000 ordered by target. For each page, one transaction sets state = FIRED (only where state is still ARMED), increments the trigger count, and inserts one outbox row per alert keyed by (alert id, trigger count). On a rise, it re-arms FIRED alerts whose re-arm price (target plus a 2% margin) is now below the price. Finally, in one transaction that locks the product\'s last-processed row, it repeats the flip for any ARMED alerts still in [P1, P0) (normally none; this catches alerts created while the pages ran) and records P1 and the version as last processed. Because alert creation takes the same lock, a new alert is either caught by this last pass or sees P1 when it is created.' },
        { title: 'Outbox to dispatcher', detail: 'A dispatcher reads outbox rows and feeds them through a queue at a rate the notification service accepts, spreading a hot product\'s 2M notifications over a few minutes.' },
        { title: 'Recheck and send', detail: 'Before sending, the dispatcher checks the current price in a price cache. If the price has gone back above the target, it drops the message and leaves the alert to re-arm normally. Otherwise it calls the notification service with idempotency key (alert id, trigger count) and marks the outbox row sent.' },
      ],
      components: [
        { name: 'Alert index', choice: 'Partition by product id; secondary index (product, state, target) and (product, state, re-arm price)', why: 'A price change becomes one bounded range scan that returns exactly the alerts that crossed, no matter how many alerts the product has in total.' },
        { name: 'Ordering', choice: 'Log partitioned by product id with per-product versions', why: 'Crossings depend on the previous price, so out-of-order or duplicate events would fire or re-arm the wrong alerts.' },
        { name: 'Once-per-crossing state machine', choice: 'ARMED → FIRED by conditional update; FIRED → ARMED only above a re-arm margin, at most once per 24 hours', why: 'The conditional update deduplicates retries, and hysteresis stops a price oscillating around a target from firing repeatedly.' },
        { name: 'Handoff', choice: 'Transactional outbox in the alert partition, drained by a rate-controlled dispatcher', why: 'State change and the intent to notify commit together, so a crash cannot leave an alert FIRED with no message, and the notification service never sees an unbounded burst.' },
        { name: 'Expiry', choice: 'Expiry timestamp with a daily cleanup job', why: 'Keeps abandoned alerts from accumulating; the matcher also ignores expired rows.' },
      ],
      failures: [
        { scenario: 'Matcher crashes halfway through the pages for one price change', response: 'It has not recorded the new last-processed version, so on restart it replays the event. Pages already committed have state FIRED, so the conditional update skips them and no duplicate outbox rows appear. The remaining pages are processed normally.' },
        { scenario: 'Dispatcher sends a notification, then crashes before marking the outbox row sent', response: 'The row is sent again after restart with the same idempotency key, and the notification service drops the duplicate.' },
        { scenario: 'Sale event: 1M products repriced in a few minutes', response: 'Log partitions spread the work across matchers; most changes match nothing, so each is one cheap range query. Outbox depth grows and the dispatcher drains at the notification service\'s limit, prioritizing larger drops; the 5-minute target may slip for low-priority alerts during the peak.' },
        { scenario: 'Hot product with 2M matches', response: 'Paged transactions keep each write small, and the dispatcher smooths sending. Because all matches are in one partition, that partition sees a write burst; schedule its pages with a small concurrency limit so other products on the same partition are not starved.' },
        { scenario: 'A price drop is a pricing error and is reversed a minute later', response: 'The send-time price check drops messages for alerts not yet sent. Those already sent cannot be recalled, which is a product decision (some sites wait a short debounce before matching large drops).' },
      ],
      winsWhen: 'Prices change hundreds to thousands of times a second, alerts are numerous but mostly idle, and minutes of latency are acceptable.',
      costs: 'A database range scan per price change, an ordered log, and an outbox to operate. Alerts with conditions beyond a single threshold (for example "drops 10% within a week") do not fit the index and need separate handling.',
    },
    {
      id: 'in-memory-symbol-books',
      name: 'In-memory threshold books per symbol (streaming)',
      stance: 'alternative',
      summary: 'Each stream processor owns a set of symbols and keeps, per symbol, two sorted structures of armed thresholds (above and below). Each tick moves the price, and the processor pops every threshold crossed between the previous and current price, emitting notifications. State is checkpointed and rebuilt from the alert store on failover.',
      flow: [
        { title: 'Load books', detail: 'On start, a processor loads armed alerts for its symbols into sorted arrays or heaps keyed by threshold.' },
        { title: 'Process ticks', detail: 'Ticks for a symbol arrive in order on one partition. Each tick pops all thresholds between the last and current price and emits events with (alert id, trigger count) keys.' },
        { title: 'Apply changes and checkpoint', detail: 'Alert creates and deletes arrive on a second stream partitioned the same way; state and input offsets are checkpointed together every few seconds.' },
      ],
      components: [
        { name: 'State', choice: 'Per-symbol sorted thresholds in memory, checkpointed', why: 'Matching costs microseconds per tick, which a database round trip per tick could not deliver at 10,000 ticks per second within 2 seconds.' },
      ],
      failures: [
        { scenario: 'Processor crash', response: 'Restore the last checkpoint and replay ticks from its offsets; replays can re-emit events, which downstream deduplicates by key.' },
        { scenario: 'A heavily watched symbol', response: 'One symbol\'s book lives on one processor; a big move can pop millions of thresholds at once, so emit in batches to a queue rather than calling delivery inline.' },
      ],
      winsWhen: 'Updates are continuous and latency targets are seconds, as with stock prices: a few thousand symbols, many ticks per second, and a working set that fits in memory.',
      costs: 'Stateful stream processing with checkpoints and rebalancing to operate, memory proportional to the number of alerts, and a second copy of alert state to keep consistent with the store.',
    },
  ],
  followUpNotes: [
    'Index alerts by (product, state, target). A drop from P0 to P1 selects ARMED alerts with P1 ≤ target < P0, which is exactly the set that crossed. Strong answers mention converting percentage alerts to absolute targets, handling the "already below target at creation" case, and using the last processed price rather than the event\'s claimed old price.',
    'One range scan returns 2M rows; page through them in ordered chunks, flipping state and writing outbox rows per page. The dispatcher spreads sends over a few minutes at the rate the notification service accepts, and rechecks the price before sending. Point out that the bottleneck is delivery, not matching.',
    'Hysteresis and cooldown: re-arm only when the price rises a margin above the target (for example 2%), and not more than once per 24 hours per alert. Optionally debounce matching for products whose price changes very frequently. The send-time price check also drops alerts whose deal disappeared before delivery.',
    'The new version was not recorded as processed, so the event is replayed. Already-committed pages are FIRED and are skipped by the conditional update; their outbox rows already exist; the rest are processed. Any duplicate send attempts carry the same idempotency key and are dropped by the notification service.',
    'Ticks are far more frequent and the latency target is seconds, so a database range query per tick is too slow. Move to in-memory sorted threshold books per symbol in a stream processor partitioned by symbol, with checkpoints and replay. Support both above and below targets, and emit to delivery through a queue.',
  ],
  pitfalls: [
    'Polling: re-checking all 200M alerts against current prices on a timer, which is both slow and wasteful when almost none match.',
    'Checking only "price ≤ target" on each change, which re-notifies every user below target on every further price change.',
    'Updating alert state and calling the notification service as two unrelated steps, so a crash loses or duplicates notifications.',
    'Ignoring event ordering, so a delayed older price event re-arms or fires alerts incorrectly.',
  ],
};

export default approach;
