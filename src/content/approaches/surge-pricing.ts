import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'surge-pricing',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed ingest, state, snapshot and quote estimates. Partitioned driver events by driver id with a re-key by cell so a driver crossing cells counts once, scoped the cap invariant to after propagation and applied caps at request time, clarified the stale-snapshot fallback, and numbered the sketch edges.' },
  framing: 'Surge pricing is a stream aggregation problem with a product promise attached. You count distinct available drivers and distinct demanding riders per area in short windows, turn the ratio into a multiplier that is stable enough to show people, and publish it so quotes are fast. Then you must keep the promise: the price shown is the price charged, even though the multiplier keeps moving.',
  assumptions: [
    'A pricing function f(demand, supply) returns a target multiplier; the question is about computing its inputs and serving its output, not about economics.',
    'Prices may lag reality by up to a minute or so; flicker and unfair quotes are worse than slight lag.',
    'Areas are fixed hexagonal cells; each cell has six neighbours, which makes spatial smoothing simple.',
    'Location events carry the driver id, status (available, on trip, offline) and event time; quote requests carry rider id and pickup point.',
  ],
  invariants: [
    'A rider who requests with a valid, unexpired quote is charged that quote\'s multiplier, and a quote can be used for at most one ride.',
    'Once an operator cap has propagated (seconds, inside the one-minute budget), no new quote shows a multiplier above it, and no ride is charged above it.',
    'Each driver counts as supply in at most one cell per window, and each rider counts as demand at most once per cell per window.',
    'Quote servers always serve a complete multiplier snapshot from a single version, never a mix of two.',
  ],
  estimates: [
    { quantity: 'Location ingest', value: '375,000 events/s × ~100 B ≈ 37 MB/s', decision: 'Needs a partitioned log and a parallel stream processor, but supply only needs one event per driver per window, so pings can be coalesced early.' },
    { quantity: 'Aggregation state', value: '1.5M drivers × ~50 B ≈ 75 MB, plus per-cell counters', decision: 'Keyed state fits comfortably in memory across a few workers; checkpointing it is cheap.' },
    { quantity: 'Multiplier table', value: '500,000 cells × ~16 B ≈ 8 MB', decision: 'Small enough to push the whole snapshot to every quote server every 30 seconds, so a quote never makes a remote call for the multiplier.' },
    { quantity: 'Live quotes', value: '100,000/s × 300 s validity ≈ 30M outstanding', decision: 'Do not look quotes up in a shared store on the hot path; make the quote a signed token the request can verify, and log quotes asynchronously for audit.' },
  ],
  approaches: [
    {
      id: 'windowed-stream-snapshot',
      name: 'Windowed stream aggregation with a published snapshot',
      stance: 'recommended',
      summary: 'Stream driver locations and quote requests into a partitioned log. A stream processor keeps distinct counts per cell in 30-second event-time windows. A multiplier service applies the pricing function, smooths in time and space, applies caps, and publishes a versioned snapshot that quote servers hold in memory. Quotes are signed tokens that the ride request verifies.',
      sketch: {
        caption: 'Supply and demand events are windowed per cell, turned into smoothed multipliers, and published as a snapshot that quote servers keep locally; ride requests carry a signed quote.',
        nodes: [
          { id: 'drivers', label: 'Driver apps', kind: 'client', col: 0, row: 0 },
          { id: 'log', label: 'Event log', kind: 'queue', col: 1, row: 1, note: 'keyed by driver / cell' },
          { id: 'agg', label: 'Window aggregator', kind: 'worker', col: 2, row: 1, accent: true },
          { id: 'pricer', label: 'Multiplier service', kind: 'service', col: 3, row: 1 },
          { id: 'ops', label: 'Ops console', kind: 'client', col: 3, row: 0 },
          { id: 'table', label: 'Multiplier snapshot', kind: 'cache', col: 4, row: 1, note: 'versioned' },
          { id: 'riders', label: 'Rider app', kind: 'client', col: 0, row: 3 },
          { id: 'quote', label: 'Quote service', kind: 'service', col: 4, row: 3, accent: true },
          { id: 'request', label: 'Ride request', kind: 'service', col: 2, row: 4 },
        ],
        edges: [
          { from: 'drivers', to: 'log', label: 'location pings', style: 'async', step: 1 },
          { from: 'riders', to: 'log', label: 'demand events', style: 'async', step: 1 },
          { from: 'log', to: 'agg', label: '30 s windows', step: 2 },
          { from: 'agg', to: 'pricer', label: 'cell counts', step: 3 },
          { from: 'pricer', to: 'table', label: 'publish v812', step: 4 },
          { from: 'table', to: 'quote', label: 'push', style: 'async', step: 4 },
          { from: 'riders', to: 'quote', label: 'get quote', step: 5 },
          { from: 'riders', to: 'request', label: 'signed quote', step: 6 },
          { from: 'ops', to: 'pricer', label: 'cap / freeze', step: 7 },
        ],
      },
      flow: [
        { title: 'Ingest supply and demand', detail: 'Drivers\' location pings and rider demand events (app opens and quote requests, recorded server-side with rider id and pickup cell) land in a log. Driver events are partitioned by driver id, so one worker owns each driver\'s state even as the driver crosses cells; demand events are partitioned by cell. The location gateway coalesces pings so at most one event per driver per 10 seconds reaches the pricing stream; dispatch still gets every ping.' },
        { title: 'Count distinct drivers and riders per cell per window', detail: 'The aggregator keeps keyed state: driver id to (cell, status, last event time) and per-cell sets of rider ids. At each 30-second window close, every driver worker assigns each available driver to the one cell of its latest position and emits partial counts per cell, which are summed by cell (a re-key step), so a driver who crossed a boundary counts once. The result per active cell is the number of distinct available drivers and distinct riders who asked for a quote in the last two minutes (a sliding view built from four 30-second buckets). Watermarks allow 10 seconds of lateness; later events are dropped, which pricing tolerates.' },
        { title: 'Compute, smooth and cap', detail: 'For each cell, compute the raw target f(demand, supply). Shrink low-count cells toward the average of their neighbour ring, blend with the previous value (exponential smoothing), limit how fast it can rise or fall per minute, and only change the published value when it moves by at least 0.2. Then apply operator caps and round to 0.1.' },
        { title: 'Publish a versioned snapshot', detail: 'The multiplier service writes the full table as version N to a replicated store and pushes it to quote servers, which swap their in-memory copy atomically. Each snapshot carries computed_at so staleness is visible.' },
        { title: 'Quote from the local snapshot', detail: 'The quote service maps the pickup point to a cell, reads the multiplier from memory, computes the fare estimate, and returns a token containing quote id, rider id, pickup cell, multiplier, fare and expiry, signed with an HMAC key identified by key id. The quote is logged asynchronously for audit and disputes.' },
        { title: 'Request with the signed quote', detail: 'The ride request service checks the signature, expiry, rider id, and that the pickup is in the quoted cell or within a short distance. It inserts the ride with a unique constraint on quote id, so a quote buys at most one ride, and charges the quoted multiplier. An expired quote gets a fresh quote that the rider must accept if the price rose.' },
        { title: 'Operator overrides', detail: 'Caps and freezes are stored as rules (city or cell set, max multiplier, expiry) in the multiplier service and applied on every compute. An emergency cap also triggers an immediate out-of-cycle snapshot so it is live within seconds rather than the next window, and the ride request service charges the lower of the quoted multiplier and any active cap, so quotes issued just before the cap never charge above it.' },
      ],
      components: [
        { name: 'Area model', choice: 'Fixed hexagonal cells (about 1 km²) with neighbour rings', why: 'Equal-sized cells with uniform neighbours make counts comparable and smoothing a simple weighted average. Rider and driver positions map to a cell with a cheap function.' },
        { name: 'Stream processor', choice: 'Event-time windows with watermarks and checkpointed keyed state', why: 'Phones send late and out-of-order events. Event time keeps windows correct; checkpoints that store state and log offsets together let a restarted worker resume without double counting.' },
        { name: 'Distinct counting', choice: 'Keyed state by driver id; exact rider sets per cell', why: 'A driver pings about seven times per window and riders refresh quotes, so raw event counts overstate both. Per-cell sets stay small, so exact distinct counts are affordable; approximate sketches are not needed.' },
        { name: 'Smoothing', choice: 'Spatial shrinkage plus exponential smoothing, rate limits and a change threshold', why: 'Small cells have tiny samples; a jump from one rider to two should not double the price. Time smoothing and hysteresis stop flicker; rate limits stop dramatic swings.' },
        { name: 'Quote format', choice: 'HMAC-signed token with expiry, plus an asynchronous audit log', why: 'Verification needs no lookup in a 30-million-entry store, and rotating key ids allows key changes without invalidating live quotes.' },
      ],
      failures: [
        { scenario: 'The aggregator crashes after emitting some cells of a window but not others', response: 'It restarts from the last checkpoint and re-emits the window. Results are keyed by (cell, window start), so the multiplier service upserts and duplicates overwrite identical values.' },
        { scenario: 'Processing falls three minutes behind', response: 'Quote servers keep serving the last snapshot and see its computed_at age. Beyond two minutes they keep the last values but clamp them to the city cap and a staleness ceiling (for example 2.0), so a stale surge cannot linger at its peak, and consumer lag alerts page the on-call. Prices freeze rather than guess.' },
        { scenario: 'A snapshot push reaches only some quote servers', response: 'Each server swaps whole versions atomically, so it serves either version N or N+1, never a mix. Two riders side by side may briefly see different versions; their quotes are each honoured.' },
        { scenario: 'New Year\'s Eve: pings and quote requests triple (overload)', response: 'Coalescing at the gateway caps pricing-stream volume at one event per driver per 10 seconds regardless of ping rate. Add partitions and workers ahead of known peaks. Quote servers read memory only, so their load scales with quote traffic, not with computation.' },
        { scenario: 'A stadium cell generates far more events than others', response: 'Volume per cell is still small after coalescing; if a partition runs hot, pre-aggregate per gateway before the log or split the stream by a finer key and merge counts per cell.' },
      ],
      winsWhen: 'Quote traffic is high, prices may lag by tens of seconds, and you want one consistent multiplier per area that operators can reason about, cap and audit.',
      costs: 'Cell edges create discontinuities (two pickups 50 m apart may differ), the pipeline has several stages to operate, and prices react with deliberate lag.',
    },
    {
      id: 'compute-at-quote-time',
      name: 'Compute supply and demand at quote time',
      stance: 'alternative',
      summary: 'For each quote, query a live geo index of available drivers and a recent-requests index around the exact pickup point, compute the ratio within a radius, and price from that. No precomputed table.',
      flow: [
        { title: 'Query around the pickup', detail: 'Count available drivers within, say, 2 km and quote requests in the last two minutes within the same radius.' },
        { title: 'Price and sign', detail: 'Apply the pricing function, smoothing against a short history of recent results for that location, then sign the quote as before.' },
      ],
      components: [
        { name: 'Geo indexes', choice: 'In-memory driver and request indexes per city', why: 'Gives a ratio centred on the rider instead of on a cell, which removes edge discontinuities.' },
      ],
      failures: [
        { scenario: '100,000 quotes per second each running two radius queries', response: 'The indexes become the bottleneck; you end up caching results per small area, which brings back cells by another name.' },
      ],
      winsWhen: 'A small market or early launch with low quote rates, where avoiding a stream pipeline matters more than efficiency and smoothing.',
      costs: 'Expensive per quote, hard to smooth over time, hard to cap and audit per area, and neighbours a few metres apart can see different prices from sample noise.',
    },
  ],
  followUpNotes: [
    'Time smoothing (exponential blend with the previous value), hysteresis (publish only on changes of 0.2 or more), and rate limits on rises and falls. Mention that the sliding two-minute view already damps single-window spikes, and that a quoted price is fixed anyway, so flicker mostly hurts trust on the map.',
    'They pay the quoted multiplier if the signed quote is valid and unexpired, in either direction. The request service verifies the HMAC, expiry, rider id and pickup proximity, and a unique constraint on quote id prevents reuse. Discuss why a signed token beats a lookup at this volume, and how key rotation works.',
    'Snapshots carry computed_at; quote servers keep serving the last good version and apply a conservative ceiling after a staleness threshold. Detection comes from consumer lag and snapshot age metrics. A frozen price is safer than one computed from partial data.',
    'Small samples make the ratio swing on one rider. Shrink low-count cells toward their neighbour ring or city average (more weight on neighbours when counts are small), require a minimum count before surging, and smooth over time. Optionally merge quiet cells into coarser parent cells at night.',
    'Overrides live in the multiplier service as rules with scope and expiry, applied as the last step of every compute. An emergency triggers an out-of-cycle snapshot push. Quote servers can also apply city caps locally as defence in depth. Decide what happens to outstanding quotes above the cap: charging the lower of quote and cap at request time keeps the "never pay more than shown" promise. Log who set the cap and when.',
  ],
  pitfalls: [
    'Counting raw location pings as supply, so drivers who ping more often look like more drivers.',
    'Looking up the current multiplier again at request time instead of honouring the quote, which charges riders a price they never saw.',
    'Recomputing the multiplier synchronously inside the quote API, which couples quote latency to the stream pipeline.',
    'Ignoring late and out-of-order mobile events, or using processing time so a backlog dumps hours of pings into one window.',
  ],
};

export default approach;
