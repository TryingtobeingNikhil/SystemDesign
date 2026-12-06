import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'weather-app',
  review: { status: 'checked', date: '2026-12-06', notes: 'Checked the geohash claim: precision 5 is ~4.9 × 4.9 km only at the equator and narrows with latitude (~4.9 × 3.7 km at 40°), so the cell count is now 420,000-550,000 and cache size 4-6 GB; refresh, edge and fan-out math hold. Also fixed the exactly-once push claim, which the pending-row sweeper could break, by adding a collapse id.' },
  framing: 'Two different problems share one app. The forecast path is a caching problem: thousands of nearby users want the same data, upstream calls are scarce and billed, and freshness is measured in minutes. The alert path is a geospatial fan-out problem with a hard latency bound and an exactly-once expectation. Good answers key the cache by a location grid, treat staleness as a labelled state rather than an error, and index subscriptions by the same grid.',
  assumptions: [
    'Forecast model resolution is several kilometres, so two users 2 km apart can be shown the same forecast without anyone noticing.',
    'Users are concentrated: of roughly 500,000 grid cells in the region, around 100,000 have any user on a given day.',
    'The provider returns current conditions plus hourly and daily forecasts for one point in one call.',
    'Push delivery goes through the mobile platforms\' push services, which accept high request rates from a well-behaved sender.',
  ],
  invariants: [
    'Every forecast shown carries the time it was issued; the client never presents stale data as current.',
    'Upstream calls stay under the provider limit regardless of user traffic: user requests never call the provider directly.',
    'Each device inside the polygon at fan-out time is sent one push per alert id and version: the dedupe row prevents repeat sends, and the rare sweeper retry carries a collapse id so the phone shows one notification.',
    'An alert that has been cancelled or has expired is never pushed.',
  ],
  estimates: [
    { quantity: 'Grid cells with geohash precision 5 (~4.9 km × 4.9 km at the equator; cells narrow east-west with latitude, ~4.9 × 3.7 km at 40°)', value: '10M km² / 18-24 km² ≈ 420,000-550,000 cells; ~10 KB each ≈ 4-6 GB', decision: 'The whole region fits in one replicated in-memory cache, so key everything by cell rather than by raw coordinates.' },
    { quantity: 'Upstream calls with refresh-ahead', value: '100,000 active cells: forecasts hourly ≈ 28/s, current conditions every 10 min ≈ 170/s', decision: 'About 200 calls/s is well under the 500/s limit, so refresh active cells proactively and only fetch cold cells on demand.' },
    { quantity: 'Alert fan-out', value: '400,000 devices in 60 s ≈ 7,000 pushes/s for one alert, several alerts overlapping in a bad hour', decision: 'Fan-out runs on partitioned workers fed from a durable queue, not inline in the alert ingester.' },
    { quantity: 'Edge cache effect', value: '30,000 reads/s over ~100,000 cells with a 5-minute TTL', decision: 'Even with every active cell missing once per TTL the origin sees ~330 misses/s (per shield location; an origin shield keeps edge locations from multiplying it), so the API tier stays small and storms hit the edge, not the backend.' },
  ],
  approaches: [
    {
      id: 'grid-cache-geo-subscriptions',
      name: 'Grid-keyed cache with refresh-ahead, grid-indexed alert subscriptions',
      stance: 'recommended',
      summary: 'Clients snap coordinates to a geohash-5 cell so requests are cacheable at the edge. A forecast cache keyed by cell is kept warm by a refresher that calls providers within a rate budget and fails over to a second provider. Devices register saved places and coarse location by cell; an alert ingester covers each polygon with cells, finds matching devices, and fans out pushes through a durable queue with per-device dedupe.',
      sketch: {
        caption: 'Forecast reads go through an edge cache and a grid-keyed cache kept warm by a refresher; alert polygons are matched to devices by grid cell and pushed.',
        nodes: [
          { id: 'app', label: 'App', kind: 'client', col: 0, row: 1 },
          { id: 'edge', label: 'Edge cache', kind: 'edge', col: 1, row: 1, note: 'key = cell' },
          { id: 'api', label: 'Weather API', kind: 'service', col: 2, row: 1 },
          { id: 'cache', label: 'Grid cache', kind: 'cache', col: 3, row: 1, accent: true, note: 'issued_at per cell' },
          { id: 'refresher', label: 'Refresher', kind: 'worker', col: 3, row: 0, note: '≤ 500 calls/s' },
          { id: 'providers', label: 'Providers', kind: 'external', col: 4, row: 0 },
          { id: 'subs', label: 'Subscriptions', kind: 'store', col: 1, row: 2, note: 'cell -> device' },
          { id: 'ingester', label: 'Alert fan-out', kind: 'worker', col: 3, row: 3, accent: true },
          { id: 'feed', label: 'Alert feed', kind: 'external', col: 4, row: 3 },
          { id: 'push', label: 'Push service', kind: 'external', col: 1, row: 4 },
        ],
        edges: [
          { from: 'app', to: 'edge', label: 'GET /cell', step: 1 },
          { from: 'edge', to: 'api', label: 'miss', step: 2 },
          { from: 'api', to: 'cache', label: 'read', style: 'read', step: 3 },
          { from: 'refresher', to: 'providers', label: 'fetch', step: 4 },
          { from: 'refresher', to: 'cache', label: 'write', style: 'async', step: 4 },
          { from: 'api', to: 'subs', label: 'register cells', step: 5 },
          { from: 'feed', to: 'ingester', label: 'polygon', style: 'async', step: 6 },
          { from: 'ingester', to: 'subs', label: 'cover + match', style: 'read', step: 7 },
          { from: 'ingester', to: 'push', label: 'send', style: 'async', step: 8 },
          { from: 'push', to: 'app', label: 'alert', style: 'async', step: 8 },
        ],
      },
      flow: [
        { title: 'Client asks for a grid cell', detail: 'The app converts the device location (or saved place) to a geohash-5 cell and requests /forecast/{cell}. Snapping happens on the client so identical URLs are shared by everyone in that cell and can be cached at the edge.' },
        { title: 'Edge serves or forwards', detail: 'The edge caches responses for 5 minutes and supports stale-if-error for up to 3 hours, so a backend problem shows older data instead of errors. Concurrent misses for the same cell collapse into one origin request.' },
        { title: 'API reads the grid cache', detail: 'The API reads the cell entry (current conditions, 48 hourly, 10 daily, issued_at per section, provider name). On a cold miss it performs a single-flight fetch through the refresher\'s rate budget and marks the cell active.' },
        { title: 'Refresher keeps active cells warm', detail: 'A scheduler refreshes each active cell shortly before its data ages out: current conditions every 10 minutes, forecasts after each provider update. A token bucket holds total calls under 500/s, and a circuit breaker switches to the secondary provider when error rate or latency crosses a threshold. Responses are normalized into one schema before writing.' },
        { title: 'Devices register cells for alerts', detail: 'When a user saves a place, or the OS reports a significant location change, the app sends device id, push token, and the cell plus exact coordinates. Current-location rows expire after 24 hours without an update.' },
        { title: 'Alert arrives from the official feed', detail: 'The ingester stores the alert (id, version, polygon, severity, expiry) durably, ignores versions it has already processed, and handles updates and cancellations by id.' },
        { title: 'Cover the polygon and match devices', detail: 'Compute the set of geohash-5 cells covering the polygon, query subscriptions by those cells, and run an exact point-in-polygon test on each subscription\'s coordinates to drop devices in edge cells that are actually outside.' },
        { title: 'Fan out pushes', detail: 'Matches are written in batches to a durable queue partitioned by device id. Push workers record (alert id, version, device id) in a dedupe table with a conditional insert before sending, then call the push service with a collapse id of (alert id, version). A high-severity alert jumps ahead of lower-severity work.' },
      ],
      components: [
        { name: 'Cache key', choice: 'Geohash precision 5 cell, snapped on the client', why: 'Matches forecast resolution, turns millions of coordinates into ~100,000 hot keys, and makes responses edge-cacheable.' },
        { name: 'Grid cache', choice: 'Replicated in-memory key-value store, ~4-6 GB', why: 'All reads are point lookups by cell; replication spreads hot cells across nodes during storms.' },
        { name: 'Refresher', choice: 'Refresh-ahead scheduler with a global token bucket and provider circuit breaker', why: 'Keeps user traffic decoupled from the billed, rate-limited provider and makes failover a single switch.' },
        { name: 'Subscriptions', choice: 'Table keyed by (cell, device id) with coordinates and push token', why: 'Alert matching becomes a set of indexed range reads by cell, followed by a cheap exact check.' },
        { name: 'Client cache', choice: 'Last response per saved place stored on the device with issued_at', why: 'The app opens instantly offline and can label data honestly by its age.' },
      ],
      failures: [
        { scenario: 'Primary provider down for 20 minutes', response: 'The breaker opens and the refresher switches to the secondary provider, prioritizing current conditions and the cells with the most requests to control cost. Cells it cannot refresh keep serving the last data with its issued_at, and the app shows "updated 25 minutes ago".' },
        { scenario: 'Alert fan-out worker crashes after sending half a batch (partial failure)', response: 'The batch is redelivered from the queue. The dedupe table already has rows for devices that were sent, so they are skipped; the rest are sent. A crash between dedupe insert and send can drop one push, so rows are written as "pending" and a sweeper retries pending rows older than 20 seconds. If the first send did go through, the shared collapse id makes the retry replace it on the phone instead of showing twice.' },
        { scenario: 'Storm surge: one city goes 50 times busier', response: 'The edge absorbs repeat reads for the same cells, request collapsing keeps origin misses to one per cell per TTL, and the API sheds the 10-day forecast before current conditions and alerts if it is still overloaded. The hot cells are replicated across cache nodes so one shard is not the bottleneck.' },
        { scenario: 'Alert cancelled while its fan-out is in progress', response: 'Workers re-read the alert status at the start of each batch and stop when it is cancelled; a cancellation can trigger its own "all clear" push to devices already notified.' },
      ],
      winsWhen: 'Upstream data is bought per call, users cluster in populated areas, and a few minutes of forecast staleness is acceptable.',
      costs: 'Users see forecasts for a cell centre, not their exact point. The refresher spends upstream calls on cells nobody may look at in the next hour. The subscription table holds coarse location data, which needs a retention policy and user consent.',
    },
    {
      id: 'bulk-grid-ingest',
      name: 'Bulk ingest of gridded model output',
      stance: 'alternative',
      summary: 'Instead of calling a point API per cell, license the provider\'s full gridded forecast files after each model run, decode them, and write every cell into your own store.',
      flow: [
        { title: 'Download each model run', detail: 'After every run, fetch the full grid for the region (often a few GB in a scientific format).' },
        { title: 'Decode and slice by cell', detail: 'A batch job interpolates to your grid and writes per-cell documents into the forecast store.' },
        { title: 'Serve from your store', detail: 'The read path is the same cell-keyed cache and edge, but every cell is always present.' },
      ],
      components: [
        { name: 'Ingest pipeline', choice: 'Batch workers triggered per model run', why: 'Cost is per run, not per request, and every cell is fresh at the same moment.' },
      ],
      failures: [
        { scenario: 'A model run is late or corrupt', response: 'Keep serving the previous run with its issued_at and alert operators; validate files before swapping them in.' },
      ],
      winsWhen: 'Coverage is global or users are spread thinly across many cells, per-call pricing would be high, and the team can handle meteorological file formats.',
      costs: 'A real data pipeline to build and run, larger storage, and dependency on bulk licensing. Current observations still often need a separate point feed.',
    },
  ],
  followUpNotes: [
    'Snap coordinates to a grid (geohash or a fixed lat/lon grid) sized to forecast resolution, and do the snapping on the client so the URL itself is the cache key at the edge. Then show the math: ~100,000 active cells refreshed every 10 minutes is ~170 calls/s, under the 500/s limit, so user traffic never touches the provider. Mention request collapsing for misses.',
    'Breaker opens, refresher moves to the secondary provider for the most important cells and sections, and everything else serves stale data labelled with issued_at. The edge\'s stale-if-error keeps reads working even if the API tier is struggling. Users see a "last updated" time, not an error.',
    'Store the alert, cover the polygon with cells, read subscriptions for those cells, filter with point-in-polygon, enqueue matches partitioned by device, and have workers dedupe by (alert id, version, device id) before sending. 400,000 in 60 s is ~7,000/s, so it must be parallel. Handle crashes with redelivery plus the dedupe table, and cancellations by re-checking status per batch.',
    'The app renders its last saved response for each place immediately, with "as of 06:40" from issued_at. Hourly data can still be useful offline by starting from the current hour rather than the first entry. After a threshold (say 6 hours) it shows a stronger stale warning. On reconnect it refreshes in the background with conditional requests (ETag) to save data.',
    'Probably the edge and the hottest cache shard, then the API if collapsing is missing. Answer with edge TTLs and request collapsing, replicating hot cells, shedding the 10-day forecast first, and protecting the provider budget with the token bucket. The alert path must be isolated from the read path so a read surge does not delay warnings.',
  ],
  pitfalls: [
    'Caching by raw latitude and longitude, which gives a near-zero hit rate and sends user traffic straight to the provider.',
    'Calling the provider synchronously on each user request and discovering the 500 calls/s limit during the first storm.',
    'Sending alerts by checking every device against every polygon, or sending inline from the ingester without a durable queue and dedupe.',
    'Treating stale data as an error instead of showing it with its age.',
  ],
};

export default approach;
