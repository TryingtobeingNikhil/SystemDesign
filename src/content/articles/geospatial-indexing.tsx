import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'geospatial-indexing',
  title: 'Geospatial indexing: turning "near me" into a lookup',
  summary: 'Geohash, quadtrees and S2 or H3 style cells, how to answer radius queries that cross cell boundaries, and why live locations belong in a different index from static places.',
  kind: 'pattern',
  minutes: 11,
  published: '2026-12-06',
  skills: ['Geospatial indexing', 'Sharding & partitioning', 'Caching', 'Search indexing'],
  practice: ['nearby-search', 'ride-tracking-eta', 'dispatch-matching', 'surge-pricing', 'marketplace-listings'],
  furtherReading: [
    { title: 'S2 Cells (developer guide)', publisher: 'S2 Geometry project', url: 'http://s2geometry.io/devguide/s2cell_hierarchy', note: 'Primary documentation for S2\u2019s cube-face projection, cell levels and Hilbert-curve cell IDs; the diagrams of cell levels are worth a look before you draw your own.' },
    { title: 'H3 documentation', publisher: 'H3 project', url: 'https://h3geo.org/docs/', note: 'Official docs for the hexagonal grid: resolutions, neighbor traversal and the honest caveats about pentagons and imperfect parent-child containment.' },
    { title: 'H3: Uber\u2019s Hexagonal Hierarchical Spatial Index', publisher: 'Uber Engineering', url: 'https://www.uber.com/blog/h3/', note: 'The team that built H3 explains why they chose hexagons for pricing and dispatch analysis; useful context for the surge-pricing question.' },
    { title: 'Geospatial indexing (GEO commands)', publisher: 'Redis documentation', url: 'https://redis.io/docs/latest/develop/data-types/geospatial/', note: 'A compact example of an in-memory index for points with radius search, close to what a live-location tier needs.' },
  ],
};

export default function Article() {
  return <>
    <p>&quot;Find coffee shops within 1 km&quot; and &quot;find the closest available driver&quot; look like the same question. Both ask for points near a point. They are different systems because one dataset sits still and is read millions of times, while the other moves every few seconds. The shared foundation is a trick for making two-dimensional nearness fit into the one-dimensional indexes databases are good at.</p>

    <h2>Why a normal index is not enough</h2>
    <p>Put latitude and longitude in two indexed columns and ask for a box around a point. The database can use one index, say latitude, and that matches a thin strip around the whole planet at that latitude. It then filters by longitude row by row. For a city-sized box in a dataset of 200 million places, that strip can hold millions of rows. You need an index where points that are close in space are usually close in the index.</p>

    <h2>Geohash</h2>
    <p>Geohash interleaves the bits of longitude and latitude: split the world in half by longitude, then by latitude, then longitude again, writing one bit per split. Group the bits into base-32 characters and you get a string like <code>tdr1v</code>. Every prefix is a rectangle containing all longer strings that start with it.</p>
    <ul>
      <li>5 characters: a cell about 4.9 km by 4.9 km.</li>
      <li>6 characters: about 1.2 km by 0.6 km.</li>
      <li>7 characters: about 150 m by 150 m.</li>
    </ul>
    <p>The appeal is that a geohash is just a string. Store it in any sorted store, and &quot;everything in this cell&quot; becomes a prefix range scan. You can shard by prefix too.</p>
    <p>The flaw is at the edges. Two points 10 m apart on either side of a cell boundary can share no prefix at all. The worst case is the line between two top-level halves, where neighbors have entirely different hashes. So a geohash search never queries one cell. It queries the cell plus its eight neighbors. Cells also shrink in width toward the poles, so a &quot;6-character cell&quot; covers less ground in Oslo than in Singapore.</p>

    <h2>Quadtrees</h2>
    <p>A quadtree starts with one square and splits any square holding more than K points (say 100) into four. Dense downtowns become deep, tiny cells; empty deserts stay as one big cell. A &quot;find nearby&quot; query descends to the leaf containing the point and widens to neighboring leaves until it has enough results.</p>
    <p>The density adaptivity is the main reason to use one. A fixed grid tuned for Manhattan wastes millions of empty cells over the ocean, and a grid tuned for rural areas puts 50,000 restaurants in one Manhattan cell. Quadtrees usually live in memory, built from the database and rebuilt periodically. They are a good fit for mostly static data. For points that move constantly, rebalancing splits and merges on every update gets expensive.</p>

    <h2>S2 and H3 style cells</h2>
    <p><strong>S2</strong> projects the sphere onto the six faces of a cube and subdivides each face into a hierarchy of cells, 31 levels deep, ordered along a Hilbert curve. Each cell has a 64-bit ID, and children of a cell occupy a contiguous range of IDs. Two things follow. Cells are far more uniform in area than geohash rectangles, especially away from the equator. And a region (a circle, a polygon) can be covered by a handful of cells at mixed levels, which become a handful of ID ranges to scan in any sorted index.</p>
    <p><strong>H3</strong> tiles the globe with hexagons at 16 resolutions. A hexagon&apos;s six neighbors are all the same distance from its center, unlike a square&apos;s, whose corner neighbors are farther away than its edge neighbors. That makes &quot;rings&quot; of neighbors and smooth aggregations clean, which is why hexagons suit per-area statistics such as supply and demand for <Q slug="surge-pricing">surge pricing</Q>. Uber has publicly described building H3 for pricing and dispatch analysis (see further reading). The cost: children do not exactly fill their parent, and each resolution has 12 pentagons, so hierarchy tricks are approximate.</p>

    <h2>Radius queries across cell boundaries</h2>
    <p>Whatever the cell scheme, a radius query follows the same recipe:</p>
    <ol>
      <li><strong>Pick a level</strong> where a cell is about the size of the radius. For 1 km with geohash, 6 characters is a reasonable fit.</li>
      <li><strong>Cover the circle.</strong> With geohash, take the cell plus eight neighbors. With S2, ask a region coverer for up to, say, 8 cells that cover the circle.</li>
      <li><strong>Fetch candidates</strong> from each cell or ID range.</li>
      <li><strong>Filter exactly.</strong> Compute true distance (the haversine formula is fine at these scales) and drop anything outside the radius. The covering always over-fetches; this step makes it correct.</li>
      <li><strong>Rank and widen.</strong> Sort by distance or by a blend of distance and rating. If you have fewer than the requested 20 results, widen to the next ring of cells or a coarser level and repeat.</li>
    </ol>
    <Callout title="The one-cell mistake" tone="warning">
      <p>Querying only the cell that contains the user returns wrong answers whenever the user stands near an edge, which is a large share of the time. A user 20 m from a boundary misses the shop 30 m away on the other side and sees one 600 m away instead. Always cover the circle, then filter by exact distance.</p>
    </Callout>

    <h2>Static places vs moving objects</h2>
    <h3>Static places: read-heavy, index offline</h3>
    <p><Q slug="nearby-search">Nearby search</Q> over restaurants or shops is overwhelmingly reads. Places change a few times a day at most. Store each place with its cell ID as an indexed column (or use a database with a native spatial index), replicate widely, and cache popular cells. Results for &quot;coffee near this cell&quot; are the same for everyone in the cell, so they cache well. Updates can flow through a nightly or hourly rebuild, which also lets you rebuild a quadtree or re-tune cell levels. <Q slug="marketplace-listings">Marketplace listings</Q> sit in between: listings appear and disappear daily, but still change far less often than they are read. <ArticleLink slug="caching-and-hot-keys">Caching and hot keys</ArticleLink> covers the cache side.</p>

    <h3>Moving objects: in memory, by region</h3>
    <p>Drivers are the opposite. Do the arithmetic: 5 million active drivers reporting every 4 seconds is 1.25 million location updates per second. Writing each one into a disk-based spatial index, with its index maintenance, is wasteful, and almost every write is overwritten seconds later.</p>
    <p>Keep the live index in memory instead:</p>
    <ul>
      <li>A map from cell ID to the set of driver IDs in it, at a level where a cell holds tens of drivers.</li>
      <li>A map from driver ID to its last cell, position, status and timestamp.</li>
      <li>On each update, overwrite the position. Only if the cell changed, move the ID between sets. Most updates do not change cells.</li>
      <li>Drop drivers who have not reported for 30 seconds, so a phone that lost signal stops being matched.</li>
    </ul>
    <p>Partition the index by region (city or metro area). Trips rarely cross region boundaries, so a query almost always hits one partition, and one large city fits comfortably in memory on one machine plus a replica. If the process restarts, it rebuilds from the next few seconds of updates; there is nothing durable to recover. Separately, append the raw location stream to a log for trip history, ETA models and disputes. That durable path does not need to be fast.</p>
    <Diagram figure="FIG. 1" spec={{
      caption: 'Driver locations stream into an in-memory geo index partitioned by city, which serves nearby queries, while a separate log keeps durable history.',
      nodes: [
        { id: 'driver', label: 'Driver app', kind: 'client', col: 0, row: 1 },
        { id: 'ingest', label: 'Location ingest', kind: 'service', col: 1, row: 1 },
        { id: 'geo', label: 'Live geo index', kind: 'cache', col: 2, row: 1, accent: true, note: 'per city, in memory' },
        { id: 'log', label: 'Location log', kind: 'queue', col: 1, row: 3 },
        { id: 'hist', label: 'Trip history', kind: 'store', col: 2, row: 3 },
        { id: 'match', label: 'Nearby / matcher', kind: 'service', col: 3, row: 1 },
        { id: 'rider', label: 'Rider app', kind: 'client', col: 4, row: 1 },
        { id: 'ttl', label: 'silent 30 s = gone', kind: 'note', col: 2, row: 0 },
      ],
      edges: [
        { from: 'driver', to: 'ingest', label: 'ping every 4 s', step: 1 },
        { from: 'ingest', to: 'geo', label: 'update cell', step: 2 },
        { from: 'ingest', to: 'log', label: 'append', style: 'async', step: 3 },
        { from: 'log', to: 'hist', style: 'async', step: 3 },
        { from: 'rider', to: 'match', label: 'find drivers', step: 4 },
        { from: 'match', to: 'geo', label: 'cells near me', style: 'read', step: 5 },
      ],
    }} />
    <p>For <Q slug="dispatch-matching">dispatch matching</Q>, this index produces candidates; claiming one driver without double-booking is a separate step covered in <ArticleLink slug="reservations-and-contention">reservations and contention</ArticleLink>. For <Q slug="ride-tracking-eta">ride tracking and ETA</Q>, the same location stream is also fanned out to the one rider watching that trip, which is a delivery problem (see <ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink>).</p>

    <h3>Hot cells</h3>
    <p>A stadium emptying out puts 40,000 people and hundreds of drivers in a few cells. Because cell schemes are hierarchical, you can index busy areas at a finer level, or split a hot region into its own partition. Plan for it by keeping cell level a configuration choice per region, not a constant baked into the code. <ArticleLink slug="partitioning-and-ordering">Partitioning and ordering</ArticleLink> covers hot partitions more generally.</p>

    <Compare rows={[
      ['Geohash', 'You want a plain string in an ordinary sorted store, with prefix scans and simple sharding.', 'Edge effects need neighbor queries; cell size varies with latitude.'],
      ['Quadtree in memory', 'Density varies wildly and data changes slowly, such as places or listings.', 'Rebuilds or rebalancing on updates; custom code to persist and shard.'],
      ['S2-style cells', 'You need uniform cells and tight region coverings mapped to ID ranges.', 'More concepts to explain; you depend on a library for coverings.'],
      ['H3-style hexagons', 'Aggregating by area (supply, demand, pricing) with even neighbor distances.', 'Approximate parent-child containment; pentagons complicate edge cases.'],
      ['Database spatial index (R-tree)', 'Moderate scale, static data, and you already run a database that supports it.', 'Write-heavy moving data strains it; sharding is on you.'],
    ]} />

    <Callout title="Try it on paper" tone="try">
      <p>Draw a 3 by 3 grid of 6-character geohash cells and put a user 50 m from the top-right corner of the center cell. Shade the cells you would query for a 500 m radius. Then mark which candidates the exact-distance filter removes.</p>
      <p>Next, a city has 40,000 active drivers pinging every 4 seconds. Estimate updates per second, the memory for one record per driver at about 100 bytes, and decide whether one machine can hold the city&apos;s live index. What happens when that machine restarts?</p>
    </Callout>

    <Takeaways items={[
      'Map two-dimensional nearness onto a one-dimensional key (geohash, S2 cell ID, H3 index) so ordinary indexes can answer it.',
      'Never query a single cell: cover the radius with several cells, then filter by exact distance and widen if results are thin.',
      'Static places belong in a durable, replicated, cache-friendly index rebuilt offline; live locations belong in memory.',
      'Partition live-location indexes by region, expire silent objects quickly, and log raw positions separately for history.',
      'Pick hexagons for per-area aggregation, quadtrees for uneven density, and keep the cell level configurable per region.',
    ]} />
  </>;
}
