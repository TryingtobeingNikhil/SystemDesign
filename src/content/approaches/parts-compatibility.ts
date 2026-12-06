import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'parts-compatibility',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed row, bitmap, badge and expansion estimates and checked versioning and rollback. Stopped unresolved mappings from turning into a wrong "does not fit", made the fitment service swap its whole read model at once, scoped the atomicity invariant (search may lag, badges win), and numbered the sketch edges.' },
  framing: 'This is a data modeling and data quality problem more than a scaling one. The heart of it is a canonical vehicle catalog, a way to turn each supplier\'s loose ranges and names into precise fitment against that catalog, and a read model that answers "does part P fit vehicle V" and "which parts fit V" cheaply. A good answer treats bad supplier data as the main failure mode.',
  assumptions: [
    'Vehicles are modelled as configurations: year, make, model, submodel or trim, engine, plus attributes such as drive type and brake type that some fitments depend on.',
    'Suppliers describe fitment as rules (ranges and partially specified vehicles), often in an industry exchange format or their own spreadsheets; expansion is your job.',
    'Fitment changes slowly (daily at most) while reads are constant, so precomputing derived structures is worthwhile.',
    'When data is ambiguous, the site should say "unknown" rather than guess "fits".',
  ],
  invariants: [
    'The site shows "fits" only when a published, validated fitment record links that part to that exact vehicle configuration.',
    '"Does not fit" is shown only for parts that have fitment data and no unresolved rules for that make and model; otherwise the answer is "unknown".',
    'Each published fitment version is immutable and switched atomically per supplier, and the fitment service swaps its whole read model at once, so badges never reflect half of a supplier\'s update. Search may lag a publish by minutes; the badge is authoritative.',
  ],
  estimates: [
    { quantity: 'Expanded pairs as rows', value: '2B pairs × ~30 B with indexes ≈ 100+ GB', decision: 'Workable in a database for the batch side, but too slow and big for 1M lookups per second on the read path.' },
    { quantity: 'Expanded pairs as bitmaps', value: '150,000 vehicles, each a compressed bitmap over part ordinals ≈ a few GB total', decision: 'Fits in memory on every fitment server, so "does P fit V" is a bit test with no I/O.' },
    { quantity: 'Badge lookups', value: '20,000 pages/s × 48 parts ≈ 1M checks/s', decision: 'Must be in memory and batched per page (one call with the vehicle and 48 parts); no database on the hot path.' },
    { quantity: 'Range expansion', value: 'One rule like "2010-2018 Corolla, all trims" expands to about 60 configurations', decision: 'Keep supplier rules as the source of truth for auditing, and expand them in batch into the derived read structures.' },
  ],
  approaches: [
    {
      id: 'expanded-versioned-fitment',
      name: 'Canonical catalog, batch expansion, in-memory fitment and indexed search',
      stance: 'recommended',
      summary: 'Ingest supplier files into storage, parse them, map supplier vehicle names to canonical configuration ids, and expand rules into explicit (part, vehicle, condition) records. Validate each supplier\'s new version against the previous one before publishing. Publish to a fitment service that holds per-vehicle bitmaps in memory for badges, and to the search index as a multi-valued vehicle id field for filtered search.',
      sketch: {
        caption: 'Supplier files are parsed, mapped to canonical vehicles and validated into fitment versions, which load into an in-memory fitment service for badges and into the search index for filtered browsing.',
        nodes: [
          { id: 'supplier', label: 'Supplier feeds', kind: 'external', col: 0, row: 0 },
          { id: 'raw', label: 'Raw files', kind: 'blob', col: 1, row: 0 },
          { id: 'pipeline', label: 'Normalize\n+ map', kind: 'worker', col: 2, row: 0, accent: true },
          { id: 'catalog', label: 'Vehicle catalog', kind: 'store', col: 2, row: 1 },
          { id: 'review', label: 'Review\nqueue', kind: 'queue', col: 1, row: 1 },
          { id: 'versions', label: 'Fitment\nversions', kind: 'store', col: 3, row: 0, note: 'per supplier' },
          { id: 'search', label: 'Search index', kind: 'store', col: 5, row: 1 },
          { id: 'fit', label: 'Fitment\nservice', kind: 'service', col: 3, row: 3, accent: true, note: 'bitmaps in memory' },
          { id: 'web', label: 'Storefront API', kind: 'service', col: 4, row: 3 },
          { id: 'shopper', label: 'Shopper', kind: 'client', col: 5, row: 3 },
        ],
        edges: [
          { from: 'supplier', to: 'raw', label: 'full / delta', step: 1 },
          { from: 'raw', to: 'pipeline', label: 'parse', step: 2 },
          { from: 'pipeline', to: 'catalog', label: 'map names', style: 'read', step: 3 },
          { from: 'pipeline', to: 'review', label: 'unsure', style: 'async', step: 3 },
          { from: 'pipeline', to: 'versions', label: 'validated', step: 4 },
          { from: 'versions', to: 'fit', label: 'load bitmaps', style: 'async', step: 5 },
          { from: 'versions', to: 'search', label: 'reindex', style: 'async', step: 5 },
          { from: 'shopper', to: 'web', label: 'vehicle id', step: 6 },
          { from: 'web', to: 'search', label: 'fits = V', style: 'read', step: 7 },
          { from: 'web', to: 'fit', label: '48 badges', style: 'read', step: 8 },
        ],
      },
      flow: [
        { title: 'Suppliers deliver files', detail: 'Weekly full files and daily deltas land in object storage per supplier and date, untouched. Keeping raw input makes every published answer traceable and lets you reprocess after fixing a parser.' },
        { title: 'Parse into supplier rules', detail: 'A per-supplier adapter turns each file into rows of (supplier, part sku, year range, make, model, submodel, engine, attribute qualifiers, position, notes). Parts are matched to your product ids by supplier sku.' },
        { title: 'Map to canonical vehicles', detail: 'Names are normalized (case, punctuation, known aliases such as Chevy to Chevrolet, engine notation) and matched against the vehicle catalog through an alias table. Anything unresolved or matched with low confidence goes to a review queue and is excluded from publication. The version records which (part, make, model) combinations have rules pending review, so those answer unknown rather than does not fit. Each confirmed mapping is saved as a new alias so it is automatic next time.' },
        { title: 'Expand, validate and publish a version', detail: 'Each rule expands to the configuration ids it matches (unspecified attributes mean "any"), producing (part, vehicle, condition) records. The new supplier version is diffed against the current one: counts added and removed, share of parts changed, suspicious breadth (a part suddenly fitting thousands of vehicles across makes). Within thresholds it publishes automatically; beyond them it waits for approval. Publishing switches a per-supplier pointer to the new version.' },
        { title: 'Load the read models', detail: 'Fitment servers build, per vehicle, a compressed bitmap of part ordinals plus a small map of condition notes and the pending-review set, build the full new structure alongside the old one (a few GB, so double-buffering fits), and swap it in at once. Changed parts are reindexed in search with their vehicle id lists.' },
        { title: 'Shopper opens a page', detail: 'The app sends the selected vehicle id with the page or search request.' },
        { title: 'Filtered search', detail: 'The search index stores each part\'s compatible vehicle ids as a multi-valued keyword field, so "brake pads where vehicle = V, sorted by price, with brand facets" is one query with a term filter.' },
        { title: 'Badges for the page', detail: 'The storefront sends one batched call with the vehicle and up to 48 part ids. The fitment service answers fits (bit set), does not fit (part has data, bit not set, and no pending-review rule for this make and model), or unknown (otherwise), plus any condition notes, in well under a millisecond.' },
      ],
      components: [
        { name: 'Vehicle catalog', choice: 'Canonical configuration ids with attributes and a supplier alias table', why: 'Every supplier maps into one vocabulary; aliases accumulate so manual review shrinks over time.' },
        { name: 'Supplier rules', choice: 'Stored as received (ranges and partial specs), per supplier version', why: 'The source of truth for audits and returns disputes, and the input that can be re-expanded when the vehicle catalog grows (a new model year).' },
        { name: 'Fitment read model', choice: 'Per-vehicle compressed bitmaps in memory on every fitment server', why: 'Turns a 2-billion-pair table into a few GB and a bit test; batched calls keep the page cost to one round trip.' },
        { name: 'Search integration', choice: 'Vehicle ids as a multi-valued field on each part document', why: 'Filtering, sorting and faceting happen together inside the engine, instead of fetching thousands of ids from one system and passing them to another.' },
        { name: 'Release safety', choice: 'Per-supplier immutable versions, diff thresholds, atomic pointer switch, one-step rollback', why: 'Bad supplier data is the most likely incident. Versions let you stop it before publish and undo it in minutes after.' },
      ],
      failures: [
        { scenario: 'A supplier file marks 300,000 parts as fitting every truck', response: 'The diff check flags the jump in breadth and the share of changed parts, and the version waits for approval. If something slips through, roll back by pointing the supplier back to the previous version; fitment servers and search reload from it.' },
        { scenario: 'Pipeline crashes halfway through expanding a supplier version', response: 'Nothing is published until the version is complete and validated; the pointer still references the old version. The job restarts the supplier from its raw file because expansion is deterministic.' },
        { scenario: 'Search index and fitment service briefly disagree after a publish', response: 'Search may list a part whose badge is not yet updated, or the reverse, for a few minutes. Badges are authoritative on the product page; reindexing changed parts first and loading bitmaps right after keeps the window short.' },
        { scenario: 'Holiday traffic spike on the storefront (overload)', response: 'Fitment servers are read-only and in memory, so add replicas; each holds the full data. Cache badge results per (vehicle, page of results) briefly. If a fitment call times out, show unknown rather than block the page.' },
        { scenario: 'A new model year is added to the catalog', response: 'Rules with open-ended ranges or unspecified attributes may now match more configurations; re-expand affected suppliers so new vehicles get fitment without new supplier files.' },
      ],
      winsWhen: 'Reads vastly outnumber fitment changes, answers must be fast and filterable in search, and data quality needs review and rollback per supplier.',
      costs: 'Batch expansion multiplies storage (rules to pairs) and adds latency between a supplier fix and the site (hours, not seconds). Two read models, search and fitment service, must be kept in step.',
    },
    {
      id: 'query-time-rules',
      name: 'Evaluate fitment rules at query time',
      stance: 'alternative',
      summary: 'Store only the normalized rules (ranges and attribute predicates) and evaluate them against the selected vehicle at request time, with caching per vehicle.',
      flow: [
        { title: 'Load rules', detail: 'Rules are indexed by make and model so a vehicle selects a small candidate set.' },
        { title: 'Evaluate', detail: 'For each part on the page, check its rules against the vehicle\'s attributes (year in range, engine matches, qualifier satisfied).' },
      ],
      components: [
        { name: 'Rule index', choice: 'Rules grouped by make and model, with year ranges', why: 'No expansion step, so storage stays small and a supplier fix is live as soon as its rules are loaded.' },
      ],
      failures: [
        { scenario: 'Filtered search over a whole category', response: 'The search engine cannot filter by vehicle without per-part vehicle lists, so you evaluate rules over thousands of candidates per query or precompute anyway.' },
      ],
      winsWhen: 'A small catalog, compatibility defined by simple attributes (connector type, socket, size) that the search engine can filter on directly, or a need for near-instant supplier updates.',
      costs: 'Slow and complex for "show everything that fits" queries, rule evaluation logic in the request path, and harder auditing of what the site claimed for a specific vehicle.',
    },
  ],
  followUpNotes: [
    'Normalization (case, punctuation, known abbreviations, engine notation), then exact match through an alias table into canonical configuration ids, then fuzzy matching with a confidence score. Below a threshold, send it to review and leave the part as unknown for that vehicle. Confirmed matches become aliases, so the second supplier with the same naming is automatic.',
    'Inside the search engine, as a term filter on a multi-valued vehicle id field, so sort and facets run on the filtered set. Explain why fetching all fitting part ids from the fitment service and passing them to search breaks down when thousands of parts fit.',
    'Keep supplier ranges as the audited source of truth and expand them into pairs (as bitmaps) for reads. Ranges are compact and easy to update but make filtering and lookups expensive; pairs are fast to read but need re-expansion when the catalog changes. Give the numbers: about 60 configurations per range, 2B pairs, a few GB as bitmaps.',
    'Diff the new supplier version against the current one before publishing: number and share of changes, breadth anomalies, parts jumping across makes. Hold anything outside thresholds for approval. Publish by switching a per-supplier pointer; rollback is switching it back and reloading read models.',
    'Car-specific: the vehicle catalog\'s attributes (year, make, model, engine) and the supplier formats. General: a "device" catalog with canonical ids and attributes, supplier rules mapped onto it, expanded compatibility records, versions and validation. Phones and laptops often use attribute-based compatibility (model number, connector), which suits rule evaluation.',
  ],
  pitfalls: [
    'Modelling vehicles as free-text strings, so each supplier\'s spelling becomes a different car.',
    'Collapsing "no data" into "does not fit", which hides parts that probably fit and erodes trust.',
    'Publishing supplier data straight to production with no diff or rollback, then discovering a bad file through customer returns.',
    'Answering filtered search by fetching all fitting part ids from one service and passing a list of thousands into the search query.',
  ],
};

export default approach;
