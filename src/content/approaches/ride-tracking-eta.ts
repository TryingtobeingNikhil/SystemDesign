import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'ride-tracking-eta',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed connection, bandwidth and routing CPU estimates. Made history durable before the driver ack so the history invariant holds, published only after a successful compare-and-set plus a client-side staleness check so positions never go backwards, closed channels at trip end, softened an unsupported "many systems" claim, and numbered the sketch edges.' },
  framing: 'This is a one-to-one real-time delivery problem on bad networks. Each driver\'s stream has essentially one subscriber, so bandwidth is small; the hard parts are holding two million persistent connections, routing each update to the right one, behaving well when phones drop and reconnect, and spending routing CPU only when the ETA could actually have changed.',
  assumptions: [
    'Only the latest position matters to the rider; older points matter for trip history and fare distance, not for the map.',
    'The planned route is known when the trip starts (from the routing engine), so progress can be measured along it.',
    'Riders accept a few seconds of lag and an ETA that is refreshed every 30 seconds or on a meaningful change.',
    'Both apps can hold a persistent connection (WebSocket or a long-lived HTTP/2 stream) while in the foreground.',
  ],
  invariants: [
    'The rider never sees the driver move backwards in time: a point older than the last one shown is never displayed.',
    'Only participants of the trip (and people the rider explicitly shared with) can read its location, and only while the trip is active.',
    'Every accepted driver point is kept in trip history, even if it arrived late in a batch.',
  ],
  estimates: [
    { quantity: 'Location traffic', value: '250,000 updates/s × 100 B ≈ 25 MB/s in, about the same out', decision: 'Bandwidth is not the bottleneck; connection count and routing are.' },
    { quantity: 'Persistent connections', value: '1M drivers + 1M riders = 2M; ~50,000 per gateway node', decision: 'About 40 gateway nodes plus headroom, which forces an explicit way to route an update from one node to another.' },
    { quantity: 'Routing CPU', value: 'Per update: 250,000 × 20 ms ≈ 5,000 cores. Every 30 s: 33,000/s × 20 ms ≈ 670 cores', decision: 'Recompute on a timer or on a trigger (deviation, long stop), never per update; interpolate on the client in between.' },
    { quantity: 'Latest-location state', value: '1M trips × ~200 B ≈ 200 MB', decision: 'Fits in a small in-memory store with a TTL, so a reconnecting rider gets the current position with one read.' },
  ],
  approaches: [
    {
      id: 'trip-pubsub-push',
      name: 'Trip-keyed pub/sub with pushed updates',
      stance: 'recommended',
      summary: 'Drivers upload to a location gateway that validates points, writes the latest one to an in-memory store, and publishes to a channel keyed by trip id. The rider\'s gateway subscribes to that channel and pushes updates down the rider\'s connection. An ETA service consumes the same stream and recomputes on a timer or when the driver deviates, publishing ETA updates to the channel.',
      sketch: {
        caption: 'Driver points flow through a location gateway into a trip-keyed pub/sub channel that the rider\'s gateway subscribes to; an ETA service recomputes on triggers and publishes to the same channel.',
        nodes: [
          { id: 'driver', label: 'Driver app', kind: 'client', col: 0, row: 1 },
          { id: 'dgw', label: 'Location\ngateway', kind: 'edge', col: 1, row: 1 },
          { id: 'last', label: 'Latest location', kind: 'cache', col: 2, row: 0, note: 'TTL 2 min' },
          { id: 'bus', label: 'Trip pub/sub', kind: 'queue', col: 2, row: 1, accent: true, note: 'channel per trip' },
          { id: 'eta', label: 'ETA service', kind: 'worker', col: 2, row: 3, accent: true },
          { id: 'routing', label: 'Routing engine', kind: 'service', col: 3, row: 3 },
          { id: 'rgw', label: 'Rider gateway', kind: 'edge', col: 3, row: 1 },
          { id: 'rider', label: 'Rider app', kind: 'client', col: 4, row: 1 },
        ],
        edges: [
          { from: 'driver', to: 'dgw', label: 'GPS batch', step: 1 },
          { from: 'dgw', to: 'last', label: 'newest point', step: 2 },
          { from: 'dgw', to: 'bus', label: 'publish', step: 3 },
          { from: 'bus', to: 'rgw', label: 'trip:123', step: 4 },
          { from: 'rgw', to: 'rider', label: 'push', step: 4 },
          { from: 'bus', to: 'eta', label: 'consume', style: 'async', step: 5, bend: 3.5 },
          { from: 'eta', to: 'routing', label: 'route', step: 5 },
          { from: 'eta', to: 'bus', label: 'ETA update', style: 'async', step: 6, bend: 3.5 },
          { from: 'rgw', to: 'last', label: 'on reconnect', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Driver uploads points', detail: 'The driver app sends a fix every 4 seconds over its persistent connection, each tagged with trip id, a per-trip sequence number, device timestamp and accuracy. When offline it buffers fixes and sends them as one batch on reconnect. When the car is stopped it drops to one fix every 15 seconds.' },
        { title: 'Validate and store the newest point', detail: 'The gateway checks the driver is assigned to this trip, rejects fixes with poor accuracy or impossible speed, appends all accepted points to a durable trip-history log (a partitioned append-only log, not a database row per point) and acknowledges the batch to the driver only after that append succeeds, then writes the newest point to the latest-location store only if its timestamp is newer than what is there (compare-and-set on timestamp).' },
        { title: 'Publish to the trip channel', detail: 'Only the newest point of a batch is published to channel trip:{id}, and only if its compare-and-set succeeded, so a late batch never publishes an older position. The pub/sub tier is sharded by trip id with consistent hashing, so all messages for one trip go through one broker node in order.' },
        { title: 'Deliver to the rider', detail: 'When the rider connects, their gateway subscribes to trip:{id} after checking the rider belongs to the trip. Updates are pushed down the rider\'s connection. If the connection is slow, the gateway keeps only the latest unsent point per trip (conflation) rather than queueing every one. The rider app also ignores any point older than the one on screen, which covers the race between a reconnect snapshot and a channel message. When the trip ends, the trip channel is closed and gateways drop its subscribers.' },
        { title: 'Recompute the ETA on triggers', detail: 'The ETA service consumes trip channels, snaps points to the planned route, and tracks progress. It calls the routing engine when 30 seconds have passed, the driver is more than about 100 m off the route, or the car has been stopped for over a minute. Otherwise it only adjusts remaining time by elapsed time and progress.' },
        { title: 'Publish the ETA', detail: 'New ETAs (with the route polyline when it changed) are published to the same trip channel, so the rider gets position and ETA through one subscription. The client counts the ETA down between updates.' },
        { title: 'Reconnect reads a snapshot', detail: 'A rider who reconnects first reads the latest location and ETA from the store, then resubscribes. They jump straight to the present instead of replaying missed points.' },
      ],
      components: [
        { name: 'Connection routing', choice: 'Pub/sub channel per trip, subscribed by the rider\'s gateway', why: 'Gateways stay stateless about other gateways: whoever holds the rider subscribes, whoever holds the driver publishes. Moving a connection to another node is just a resubscribe.' },
        { name: 'Latest-location store', choice: 'In-memory key-value store keyed by trip, with a TTL and timestamp compare-and-set', why: 'Gives reconnecting clients and the share page an instant snapshot, and the compare-and-set keeps a late batch from overwriting a newer point.' },
        { name: 'Delivery policy', choice: 'Latest-wins conflation per subscriber', why: 'A position that is 20 seconds old is useless. Dropping superseded points protects gateways from slow clients without unbounded queues.' },
        { name: 'ETA triggers', choice: 'Timer plus deviation and stop detection', why: 'Cuts routing CPU by about 7× compared with per-update recomputation while still reacting quickly when the driver takes a different road.' },
        { name: 'Smoothing', choice: 'Snap to the planned route on the server, animate between points on the client', why: 'Snapping removes most jitter cheaply because the expected road is known; client animation hides the 4-second update gap.' },
      ],
      failures: [
        { scenario: 'Driver goes through a 40-second tunnel', response: 'The rider\'s app dead-reckons along the route at the last speed for about 15 seconds, then freezes the marker with "updated 30 s ago". On reconnect the driver sends a batch; all points go to history, only the newest is published, and the ETA service recomputes immediately.' },
        { scenario: 'Gateway crashes after writing the latest location but before publishing', response: 'The rider misses one update; the next fix 4 seconds later supersedes it. The driver\'s app reconnects to another gateway and resends unacknowledged points, which are deduplicated by (trip, sequence number).' },
        { scenario: 'A pub/sub broker node fails', response: 'Its trips rehash to other nodes; gateways see the subscription drop and resubscribe, reading the latest-location store to fill the gap. Messages in flight are lost, which is fine because only the latest point matters.' },
        { scenario: 'Rush hour plus a stadium letting out (overload)', response: 'Gateways shed by conflation first, then by lowering the push rate to riders (every 8 seconds). The ETA service lengthens its timer from 30 to 60 seconds and keeps deviation triggers, so routing load degrades gracefully. Driver upload intervals can be raised by a server hint.' },
        { scenario: 'Routing engine is slow or down', response: 'Keep counting down the last ETA, adjusted by progress along the route; mark it as estimated and retry with backoff. Never block position delivery on ETA.' },
      ],
      winsWhen: 'Updates must appear within a few seconds, most trips have exactly one watcher, and clients can hold persistent connections.',
      costs: 'Two million long-lived connections to operate and drain during deploys, a pub/sub tier with its own failure modes, and mobile OS limits on background connections that force a fallback.',
    },
    {
      id: 'rider-polling',
      name: 'Rider polls the latest-location store',
      stance: 'alternative',
      summary: 'Drivers still upload to a gateway that writes the latest point and ETA to a store, but riders fetch GET /trips/{id}/location every few seconds over plain HTTP instead of holding a push connection.',
      flow: [
        { title: 'Driver writes', detail: 'Same validation and compare-and-set on the latest-location store as the recommended design.' },
        { title: 'Rider polls', detail: 'The rider app polls every 3 to 5 seconds while the map is visible, using a conditional request so unchanged positions return a tiny response.' },
      ],
      components: [
        { name: 'Read path', choice: 'Stateless HTTP endpoints over the latest-location store', why: 'No pub/sub tier, no connection routing, and it works through any proxy or browser.' },
      ],
      failures: [
        { scenario: '1M riders polling every 3 seconds', response: 'About 330,000 requests per second, many returning nothing new. Cheap per request but more total work and battery than push.' },
      ],
      winsWhen: 'Web share links, low-traffic markets, or clients that cannot keep a socket open in the background. A common split is push for the app and polling for the share page.',
      costs: 'Lag up to the poll interval, wasted requests when nothing moved, and more battery and data on the rider\'s phone.',
    },
  ],
  followUpNotes: [
    'Rider side: dead-reckon along the route for a short time, then show a stale indicator. Driver side: buffer points with sequence numbers and timestamps, upload as a batch, store all in history, publish only the newest, compare-and-set so the batch cannot overwrite a newer point, and trigger an ETA recompute.',
    'Explain the trip-keyed pub/sub channel: the driver\'s gateway publishes, the rider\'s gateway subscribes after an authorization check. Compare with a connection registry (rider id to gateway node) plus direct forwarding, and say what happens when a node dies in each.',
    'Triggers: a 30-second timer, off-route by about 100 m, stopped over a minute, and reconnect after a gap. Between recomputes the client counts down and the server adjusts by progress along the route. Back it with the CPU estimate.',
    'Each share link is a separate read-only subscriber with a scoped, expiring token tied to the trip; revoke it when the trip ends. Fan-out per trip grows from one to up to four, which is still tiny. Web viewers can poll instead of holding sockets. Hide exact pickup and home addresses where appropriate.',
    'Server: reject low-accuracy and impossible-speed fixes, snap to the planned route (or run map matching over recent points when off-route), and enforce monotonic progress. Client: animate between snapped points. Fixing it only on the client means the ETA service still works from bad data.',
  ],
  pitfalls: [
    'Writing every location update to a durable database on the hot path, then sizing a database for 250,000 writes per second that nobody reads.',
    'Queueing every point for slow clients, so a rider who reconnects watches the car replay the last minute.',
    'Recomputing the route for every update and discovering the routing bill is thousands of cores.',
    'Forgetting authorization on the subscription, so anyone who guesses a trip id can watch a car.',
  ],
};

export default approach;
