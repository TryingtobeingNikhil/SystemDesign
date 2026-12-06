import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'dispatch-matching',
  review: { status: 'checked', date: '2026-12-06', notes: 'Checked the offer-id compare-and-set, fencing and crash recovery, and recomputed index and scoring estimates. Added the missing rider-cancel and deadline transitions so the terminal-state invariant is enforced, noted re-adding released drivers to the index, and numbered the sketch edges.' },
  framing: 'Dispatch is a matching problem with a concurrency problem underneath. Finding good candidates is a geospatial query plus an ETA ranking; the part that breaks designs is exclusive assignment: two requests wanting one driver, a late accept racing a timeout, and a crashed dispatcher leaving offers in limbo. The question tests whether you put one authoritative, conditional state transition at the centre and make everything else rebuildable.',
  assumptions: [
    'Matching is local: a pickup only ever considers drivers in the same city or metro, so each city can be handled independently.',
    'Driver positions in memory may be a few seconds stale; the ETA ranking tolerates that, the assignment rule does not depend on it.',
    'Only one offer per driver is outstanding at a time, and one offer per ride at a time (sequential offers, not broadcasting to many drivers).',
    'The server clock decides when an offer expires; client clocks are not trusted.',
  ],
  invariants: [
    'A driver is in at most one of: available, offered (for exactly one ride), or on a ride.',
    'A ride is assigned to at most one driver, and only a driver holding that ride\'s current offer can accept it.',
    'An accept counts only if the server receives it before the offer\'s expiry.',
    'Every ride\'s search ends in exactly one outcome: assigned, cancelled by the rider, or no driver found. Cancelling an assigned ride releases its driver in the same transaction.',
  ],
  estimates: [
    { quantity: 'Driver index size', value: '1.5M drivers × ~64 B ≈ 100 MB worldwide', decision: 'Each city\'s index fits in memory on one node, so partition dispatch by city and keep the index in process.' },
    { quantity: 'Location updates', value: '375,000/s worldwide; the busiest city maybe 40,000/s', decision: 'A single in-memory index per city absorbs this; updates are overwrites, not appends.' },
    { quantity: 'Scoring work in the busiest city', value: '300 requests/s × 10 candidates = 3,000 ETA estimates/s', decision: 'Use a batched matrix call to the routing engine per request and cap candidates at about 10, chosen by straight-line distance first.' },
    { quantity: 'Offer contention', value: 'At peak, many requests in a dense area share the same few top drivers', decision: 'Expect conditional writes to fail often; reserving a driver must be a cheap compare-and-set followed by trying the next candidate, not a lock held while waiting for the driver.' },
  ],
  approaches: [
    {
      id: 'greedy-cas-offers',
      name: 'Per-request greedy matching with conditional offers',
      stance: 'recommended',
      summary: 'A dispatcher per city keeps an in-memory geo index of available drivers. For each request it ranks nearby candidates by ETA, then reserves the best one with a compare-and-set in a city-partitioned assignment store, sends the offer, and resolves accept, decline or timeout with further conditional transitions on the same rows.',
      sketch: {
        caption: 'The city dispatcher finds and scores candidates from an in-memory index, reserves a driver with a compare-and-set in the assignment store, and resolves accepts and timeouts with further conditional transitions.',
        nodes: [
          { id: 'rider', label: 'Rider app', kind: 'client', col: 0, row: 1 },
          { id: 'reqapi', label: 'Request API', kind: 'service', col: 1, row: 1 },
          { id: 'dispatch', label: 'City dispatcher', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'geo', label: 'Driver index', kind: 'cache', col: 2, row: 0, note: 'fed by location pings' },
          { id: 'eta', label: 'ETA estimates', kind: 'service', col: 3, row: 0 },
          { id: 'push', label: 'Push gateway', kind: 'edge', col: 4, row: 1 },
          { id: 'driver', label: 'Driver app', kind: 'client', col: 5, row: 1 },
          { id: 'state', label: 'Assignment\nstore', kind: 'store', col: 2, row: 3, accent: true, note: 'ride + driver rows' },
          { id: 'timers', label: 'Offer timers', kind: 'queue', col: 1, row: 3, note: '15 s' },
        ],
        edges: [
          { from: 'rider', to: 'reqapi', label: 'request ride', step: 1 },
          { from: 'reqapi', to: 'dispatch', label: 'new ride', step: 2 },
          { from: 'dispatch', to: 'geo', label: 'nearby', style: 'read', step: 3 },
          { from: 'dispatch', to: 'eta', label: 'rank', style: 'read', step: 3 },
          { from: 'dispatch', to: 'state', label: 'CAS offer', step: 4 },
          { from: 'dispatch', to: 'push', label: 'offer', step: 5, bend: -1.8 },
          { from: 'push', to: 'driver', step: 5 },
          { from: 'push', to: 'dispatch', label: 'accept', step: 6, bend: -1.8 },
          { from: 'timers', to: 'dispatch', label: 'expired', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Rider requests', detail: 'The rider app sends pickup, destination and a client request id. The request API deduplicates on (rider, request id) so a retried tap does not create two rides.' },
        { title: 'Persist the ride and route it to the city', detail: 'The ride row is created in the assignment store as searching, with a deadline two minutes out, and handed to the dispatcher that owns the pickup\'s city (looked up from a shard map).' },
        { title: 'Find and rank candidates', detail: 'The dispatcher queries its in-memory cell index for available drivers in rings around the pickup until it has about 10, skips drivers who recently declined this ride, and asks the routing engine for a batched ETA matrix. Candidates are sorted by ETA, with small adjustments (for example vehicle type).' },
        { title: 'Reserve the best driver with a compare-and-set', detail: 'In one transaction on the city partition: set driver to offered(ride, offer_id, expires_at) only if the driver is available, and set the ride to offering(offer_id) only if it is searching. If the driver is no longer available (another request took them), try the next candidate. The driver is also removed from the in-memory index so other requests skip them, and added back if the offer is released.' },
        { title: 'Send the offer', detail: 'The offer goes to the driver app through the push gateway with offer id and a 15-second countdown; a timer for expires_at is scheduled.' },
        { title: 'Driver accepts', detail: 'The accept carries the offer id. In one transaction: driver offered(offer_id) to on_ride, ride offering(offer_id) to assigned, only if both still match and the server time is before expires_at. Exactly one of accept, timeout and rider cancel can win because each transition checks the current offer id.' },
        { title: 'Decline, timeout or give up', detail: 'On decline or timer expiry: driver offered(offer_id) back to available and ride offering(offer_id) back to searching, again conditional on offer id, then return to step 3 with the next candidate. Past the two-minute deadline, the ride moves to no driver found (conditional on it still searching; an outstanding offer is expired first) and the rider is told. A rider cancel is the same kind of conditional transition: ride searching or offering(offer_id) to cancelled, and a driver holding that offer back to available, in one transaction; cancelling an assigned ride moves the driver from on_ride back to available the same way.' },
      ],
      components: [
        { name: 'Assignment store', choice: 'Transactional store partitioned by city, holding ride and driver state rows with offer ids', why: 'Ride and driver for one match always live on the same partition, so the two-row transition is a local transaction. Conditional writes on offer id are what enforce exclusive assignment; nothing else needs to be correct for the invariant to hold.' },
        { name: 'Driver index', choice: 'In-memory cell index per city inside the dispatcher', why: 'Candidate search is a few cell lookups in memory, far under 100 ms. It is a cache: losing it costs a few seconds of rebuild from the location stream, not correctness.' },
        { name: 'Ranking', choice: 'Straight-line prefilter, then a batched ETA matrix', why: 'A driver 400 m away across a river can be 15 minutes out. Prefiltering keeps routing calls to about 10 per request.' },
        { name: 'Offer timers', choice: 'Durable expires_at on the driver row plus an in-memory timer wheel', why: 'The timer wheel gives prompt expiry; the stored expires_at lets a new dispatcher find and expire offers after a crash, and lets accept compare against server time.' },
        { name: 'City ownership', choice: 'Lease per city shard with a fencing token checked by the store', why: 'If a dispatcher pauses and its lease moves, the store rejects writes carrying the old token, so a zombie cannot assign drivers.' },
      ],
      failures: [
        { scenario: 'Two requests pick the same driver at once', response: 'Both attempt the compare-and-set; one sees available and wins, the other sees offered and moves to its next candidate within milliseconds.' },
        { scenario: 'Accept arrives just after expiry while the ride is being re-offered', response: 'The timeout transition already changed the ride\'s offer id, so the late accept\'s conditions fail. The driver is told the offer expired. Whichever conditional write commits first wins; there is no state where both drivers hold the ride.' },
        { scenario: 'Dispatcher crashes between reserving a driver and sending the offer', response: 'The driver sits in offered with an expires_at that nobody is watching. The new owner of the city (after taking the lease with a higher fencing token) scans for offers past expiry and releases them, then resumes searching rides. Riders see a short delay, not a stuck request.' },
        { scenario: 'Push to the driver is lost', response: 'Indistinguishable from an ignored offer: the timer expires it and the next candidate gets an offer. Shorter offer windows trade acceptance rate for responsiveness.' },
        { scenario: 'Concert ends: 5,000 requests in one area within two minutes (overload)', response: 'Candidate sets overlap heavily, so compare-and-set failures rise. Limit concurrent searches per cell, prefer each request\'s nearest unreserved drivers rather than everyone racing for the global best, and widen the search radius as the queue grows. Requests past the deadline end cleanly with no driver found.' },
      ],
      winsWhen: 'Requests are spread out enough that greedy choices rarely conflict, latency to first offer matters most, and you want a simple, explainable rule.',
      costs: 'Greedy matching is locally optimal: the closest driver for request A may have been the only good driver for request B. Under high contention, many compare-and-set retries waste work.',
    },
    {
      id: 'batched-assignment',
      name: 'Batched matching per city',
      stance: 'alternative',
      summary: 'Collect requests in each city for a short window (for example 2 seconds), build a cost matrix of requests against candidate drivers using ETAs, solve a minimum-cost assignment, then send all offers. A single writer per city applies the results.',
      flow: [
        { title: 'Accumulate', detail: 'Requests and newly available drivers queue up for one batching window per city (or per zone in large cities).' },
        { title: 'Solve', detail: 'Build a sparse cost matrix (each request only against its k nearest drivers) and solve the assignment with the Hungarian algorithm, an auction algorithm, or a greedy pass over globally sorted edges.' },
        { title: 'Offer and resolve', detail: 'Send offers for the batch. Declines and timeouts return the ride to the next batch. The single writer means conditional writes rarely fail.' },
      ],
      components: [
        { name: 'City writer', choice: 'One process owns matching for a city zone during each window', why: 'Serializing decisions removes most contention and lets the solver see every request at once.' },
      ],
      failures: [
        { scenario: 'A batch becomes too large to solve in the window', response: 'Split the city into zones with overlap, cap k per request, or fall back to greedy-over-sorted-edges, which is near-linear.' },
        { scenario: 'City writer fails mid-batch', response: 'Offers already sent remain in the store with expiry; the replacement writer picks up the remaining requests next window.' },
      ],
      winsWhen: 'Dense, high-demand markets where requests compete for the same drivers and a slightly longer wait for a much better overall match (lower total pickup time) is worth it.',
      costs: 'Adds up to one window of latency to every request, needs a single writer per zone, and the solver is a CPU-heavy component to tune and operate.',
    },
  ],
  followUpNotes: [
    'The compare-and-set in the assignment store: driver available to offered(offer_id) together with the ride\'s transition, in one transaction on the city partition. Explain why the in-memory index cannot be the enforcer (it is stale and per process) and what the loser does next.',
    'Every transition checks the current offer id and the server-side expires_at. The timeout transition replaces the offer id, so a late accept fails cleanly; tell the driver it expired. Mention that a tiny grace period is a product choice, but whichever conditional write commits first wins.',
    'Batching helps in dense, contended areas: it reduces total pickup time and avoids stealing a driver from a request that had no alternative. It costs latency (the window), needs a single writer per zone, and a solver; greedy stays better in sparse areas. Hybrid: batch only where queue depth is high.',
    'Lost: the in-memory index and timer wheel. Kept: ride and driver rows with offer ids and expires_at. Recovery: the new owner takes the city lease with a higher fencing token, rebuilds the index from location pings within seconds, expires stale offers by scanning expires_at, and resumes searching rides. The fencing token stops the old process from writing if it wakes up.',
  ],
  pitfalls: [
    'Treating the geo index as the source of truth for availability and discovering double assignments when two dispatchers read the same stale entry.',
    'Holding a lock on a driver for the whole 15-second offer instead of recording an offered state with an expiry.',
    'Ranking by straight-line distance only, ignoring roads, one-way streets and rivers.',
    'Broadcasting each request to many drivers and letting the first accept win, without a rule that makes the other accepts fail cleanly.',
  ],
};

export default approach;
