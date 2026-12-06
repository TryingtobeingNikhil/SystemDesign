import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'nearby-search',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed traffic, index and friends estimates and checked boundary handling. Replaced per-cell caps with exact early termination so the candidate invariant holds, clarified replica counts, stopped shedding the open-now filter under overload, noted the per-replica id map for moves, and numbered the sketch edges.' },
  framing: 'This is a read-heavy search over data that barely changes. The core skill is turning "near this point" into a small number of cheap index lookups (cells on a space-filling curve, a quadtree, or an R-tree), then filtering and ranking a bounded candidate set. Because places are mostly static and the index is small, you can replicate it rather than shard it.',
  assumptions: [
    'Places change slowly (about 1 edit per second worldwide), so the index can be updated incrementally with seconds to minutes of lag.',
    'The search index needs only id, coordinates, category bits, rating and an open-hours summary per place; full details live elsewhere.',
    'Queries are local: almost every search covers a small area, so a handful of cells answer it.',
    'Users tolerate a slightly imperfect ranking but not missing an obvious nearby place.',
  ],
  invariants: [
    'Every place within the radius that passes the filters is either scored or skipped only because it provably cannot reach the top 50; cell boundaries never hide one.',
    'Results are filtered by exact distance, not by cell membership alone.',
    'An edited place appears in at most one location in the index (no ghost entry at its old position) once its update is applied.',
  ],
  estimates: [
    { quantity: 'Peak search rate', value: '500M searches/day ≈ 5,800/s average, ~17,000/s peak', decision: 'Read capacity matters; at a few thousand queries per second per node that is roughly 6 to 10 nodes of capacity worldwide at peak, plus at least two or three per region for redundancy and failover.' },
    { quantity: 'Index size', value: '200M entries × ~40 B ≈ 8 GB', decision: 'Fits in memory on one machine, so replicate the whole index to every search node instead of sharding by geography. No scatter-gather, no hot shard for a dense city.' },
    { quantity: 'Edit rate', value: '100,000/day ≈ 1.2/s', decision: 'A change stream applying upserts to every replica is cheap; a full rebuild can run nightly as a safety net.' },
    { quantity: 'Full place records', value: '200M × ~1 KB ≈ 200 GB', decision: 'Too big to replicate everywhere, so details stay in a sharded store behind a cache and are fetched only for the top 50.' },
  ],
  approaches: [
    {
      id: 'cell-index-replicated',
      name: 'Hierarchical cell index, replicated in memory',
      stance: 'recommended',
      summary: 'Assign each place a 64-bit cell id on a hierarchical space-filling curve (S2-style or geohash). Keep entries sorted by cell id in memory on every search node. A query covers its circle or rectangle with a few cells, scans each cell as a contiguous id range, filters by exact distance and attributes, ranks, and hydrates the top 50 from a details cache.',
      sketch: {
        caption: 'Searches go through stateless search nodes that scan an in-memory cell index and hydrate details from a cache; owner edits flow from the places database through a change stream into every index replica.',
        nodes: [
          { id: 'user', label: 'User app', kind: 'client', col: 0, row: 1 },
          { id: 'gw', label: 'API gateway', kind: 'edge', col: 1, row: 1 },
          { id: 'search', label: 'Search service', kind: 'service', col: 2, row: 1 },
          { id: 'index', label: 'Cell index', kind: 'cache', col: 3, row: 1, accent: true, note: 'in memory, replicated' },
          { id: 'details', label: 'Place cache', kind: 'cache', col: 2, row: 0 },
          { id: 'owner', label: 'Business owner', kind: 'client', col: 0, row: 3 },
          { id: 'places', label: 'Places API', kind: 'service', col: 1, row: 3 },
          { id: 'db', label: 'Places DB', kind: 'store', col: 2, row: 3, note: 'source of truth' },
          { id: 'indexer', label: 'Indexer', kind: 'worker', col: 3, row: 3 },
        ],
        edges: [
          { from: 'user', to: 'gw', label: 'near lat,lng', step: 1 },
          { from: 'gw', to: 'search', step: 2 },
          { from: 'search', to: 'index', label: 'scan cells', style: 'read', step: 3 },
          { from: 'search', to: 'details', label: 'hydrate top 50', style: 'read', step: 4 },
          { from: 'owner', to: 'places', label: 'edit place', step: 5 },
          { from: 'places', to: 'db', label: 'write', step: 5 },
          { from: 'db', to: 'indexer', label: 'changes', style: 'async', step: 6 },
          { from: 'indexer', to: 'index', label: 'upsert', style: 'async', step: 6 },
        ],
      },
      flow: [
        { title: 'User searches', detail: 'The app sends a point and radius (or the map rectangle), category and filters. Map pans are debounced so the app sends one query after the map settles.' },
        { title: 'Gateway routes to a nearby region', detail: 'Requests go to the closest region; any search node can answer because each holds the full index.' },
        { title: 'Cover the area with cells and scan', detail: 'Pick a cell level whose cell size is close to the radius and compute a covering: the set of cells (often 4 to 12, at mixed levels) that intersect the circle or rectangle. Because ids follow a space-filling curve, each covering cell is a contiguous range in the sorted entry array, so it is a binary search plus a sequential scan. Drop entries whose exact great-circle distance exceeds the radius, apply category and open-now bits, and keep a top-K heap by score. If fewer than K results pass, widen the radius and repeat.' },
        { title: 'Hydrate the top results', detail: 'Fetch name, address, hours and rating summary for the 50 winners from a details cache backed by the sharded places store. Cache hit rates are high because popular places repeat.' },
        { title: 'Owner edits a place', detail: 'The places API validates the edit (address geocoding, category) and writes it to the places database, which is the source of truth.' },
        { title: 'Indexer applies the change to every replica', detail: 'The indexer reads the change stream and sends an upsert keyed by place id with a version number. Each replica keeps a place id to current cell map, so it removes the entry at the old cell and inserts it at the new one. Replicas also load a nightly snapshot from object storage on start and replay the stream from the snapshot offset.' },
      ],
      components: [
        { name: 'Spatial key', choice: 'Hierarchical 64-bit cell ids on a space-filling curve', why: 'Nearby points mostly share id prefixes, a parent cell is a contiguous id range, and cell sizes halve per level, so one sorted array serves every radius. Sphere-based cells avoid the distortion and edge cases of splitting raw latitude and longitude near the poles.' },
        { name: 'Index placement', choice: 'Full replica per search node, in memory', why: 'At about 8 GB the whole index fits in RAM. Replication scales reads linearly and avoids hot shards for dense cities; sharding would only be needed if per-place index data grew by an order of magnitude.' },
        { name: 'Density handling', choice: 'Choose the covering level from the radius, sort entries within each leaf cell by rating, stop scanning a cell once no remaining entry can beat the current 50th score', why: 'In a dense cell you stop after the high-rated candidates instead of scoring 40,000, without dropping anything that could have ranked; in sparse areas the radius expands until K results are found.' },
        { name: 'Details store', choice: 'Sharded key-value store keyed by place id, behind a cache', why: 'Only 50 point lookups per query, all by id. Keeps the big records out of the index.' },
        { name: 'Result cache', choice: 'Short-TTL cache keyed by (rounded cell, radius bucket, filters)', why: 'Popular areas get the same queries repeatedly; caching them for 60 seconds cuts index work during spikes without hurting freshness much.' },
      ],
      failures: [
        { scenario: 'A place sits just across a cell boundary from the user', response: 'The covering includes every cell that intersects the search circle, not only the user\'s cell, and the exact distance check decides membership. Neighbor coverage must also wrap across the antimeridian, which sphere-based cells handle naturally and raw geohash prefixes do not.' },
        { scenario: 'Dense downtown query produces tens of thousands of candidates', response: 'Use finer cells for small radii, scan each cell in rating order, and stop when the heap is full and no remaining entry (best possible distance for that cell, its rating) can beat the lowest score. This keeps p99 bounded without silently dropping a better match.' },
        { scenario: 'Indexer crashes halfway through a batch of updates', response: 'It resumes from the last committed stream offset and re-sends the batch. Upserts are keyed by place id and carry a version, so replaying one is a no-op and an old version never overwrites a newer one.' },
        { scenario: 'A replica restarts cold during peak', response: 'It loads the latest snapshot (about 8 GB) from object storage, replays changes since the snapshot offset, and only then reports healthy to the load balancer.' },
        { scenario: 'A big event triples traffic in one city (overload)', response: 'Search nodes are stateless apart from the read-only index, so autoscale them; the result cache absorbs repeated identical queries. If still saturated, shed optional work first (widening the radius for sparse results, longer result-cache TTLs) before rejecting requests. Do not drop requested filters such as open now, which would return wrong answers.' },
      ],
      winsWhen: 'Places are mostly static, the index fits in memory, and you need predictable low latency at high read rates with simple operations.',
      costs: 'Every node carries the whole index, so memory per node is fixed and grows with the dataset. Edits take seconds to minutes to appear, and rich spatial queries (arbitrary polygons, joins) need extra code.',
    },
    {
      id: 'db-spatial-index',
      name: 'Spatial index in the database with read replicas',
      stance: 'alternative',
      summary: 'Store places in a relational database with a spatial extension and an R-tree style index (for example a GiST index on a geography column). Run radius and bounding-box queries directly and scale reads with replicas.',
      flow: [
        { title: 'Query the spatial index', detail: 'A query like ST_DWithin(location, point, radius) uses the R-tree to find candidate bounding boxes, then checks exact distance, joins category and hours, and orders by a score.' },
        { title: 'Scale with replicas', detail: 'Writes go to the primary; searches go to replicas. Add replicas as read load grows.' },
      ],
      components: [
        { name: 'Spatial index', choice: 'R-tree over bounding boxes in the database', why: 'Supports points, polygons and complex predicates with no custom index code, and edits are visible immediately on the primary.' },
      ],
      failures: [
        { scenario: 'Read load outgrows replicas', response: 'Each query costs far more than an in-memory scan, so you need many replicas holding the full 200 GB dataset. At that point move hot reads to a dedicated index.' },
        { scenario: 'Replica lag after a bulk import', response: 'Search shows stale results for a while; acceptable here, but monitor lag and pull lagging replicas out of rotation.' },
      ],
      winsWhen: 'The dataset is regional or under tens of millions of places, read rates are in the hundreds per second, or you need polygon queries (delivery zones, neighbourhoods) more than raw speed.',
      costs: 'Higher cost per query, and every replica stores the full records rather than a compact index. Reaching 17,000 queries per second at 200 ms p99 is expensive.',
    },
  ],
  followUpNotes: [
    'Explain how cell level follows the radius, that a quadtree splits only where places are dense (leaf capacity of, say, 100), and how you bound work in dense areas: rating-sorted entries per cell and early termination once nothing left can beat the 50th score (a blunt per-cell cap is faster but can hide a good place). For sparse areas, expand the radius in rings until K results are found.',
    'The covering must include all cells intersecting the circle, followed by an exact distance filter. Mention that geohash neighbors must be computed explicitly and that latitude and longitude splits behave badly near the poles and the antimeridian; sphere-based cells avoid most of it.',
    'Trace the edit: places DB, change stream, indexer, versioned upsert on every replica that removes the old cell entry and adds the new one. State the lag (seconds, inside the 10-minute budget), the nightly snapshot as a backstop, and that details come from the cache with its own short TTL.',
    'Friends are a different shape of problem: locations change every 30 seconds, and the candidate set is a friend list of a few hundred, not the whole world. Keep latest locations in an in-memory store with a TTL, look up the friends\' entries by user id, and compute distances directly; no geo index is needed. Estimate the write load (10M sharing users every 30 s is about 330,000 writes per second) and cover privacy: opt-in, coarse locations, expiry.',
  ],
  pitfalls: [
    'Searching only the user\'s own cell and missing places just across the boundary.',
    'Sharding the index by region before checking that it fits in memory, then dealing with hot shards for big cities.',
    'Using a plain B-tree on latitude and a separate one on longitude, which turns a radius query into scanning a long strip of the planet.',
    'Treating nearby friends as the same problem as nearby places and building a write-heavy geo index for data that changes every 30 seconds.',
  ],
};

export default approach;
