import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'news-feed',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent) and traced invariants to the flow. Fixed pagination so the cursor is a snapshot position rather than a page number (backfilling dropped posts by page offset caused duplicates and skips), fed the seen-set from client view events so a lost page 1 does not hide posts, and removed an impossible claim that the top 10 are known before scoring finishes.' },
  framing: 'Unlike a chronological timeline, a ranked feed is assembled per request: gather candidates, filter what the viewer may see, score, diversify, then serve pages from a stable snapshot. The question tests whether you can fit that pipeline into a latency budget, where you enforce privacy so it is never stale, and how pagination stays consistent while the ranking keeps changing.',
  assumptions: [
    'Peak 150,000 first-page requests per second; later pages are served from a session snapshot and are cheap.',
    'Candidate pools are 1,500 to 3,000 posts per viewer, so scoring all of them with the full model is too slow.',
    'Ranking features (viewer-author affinity, post engagement so far, content type preferences) are precomputed and served from a feature store.',
    'Privacy rules are evaluated by one authoritative service that understands audiences, friend lists, group membership and blocks.',
  ],
  invariants: [
    'Every post returned to a viewer passes an audience and block check performed at serve time, not only at candidate time.',
    'Within one feed session, a post appears at most once and the order of already-ranked posts does not change.',
    'Ranking failures degrade quality, never privacy: if ranking times out, a simpler order is served, still filtered.',
  ],
  estimates: [
    { quantity: 'Full scoring cost', value: '3,000 candidates × 0.2 ms = 600 ms of compute per request', decision: 'Use a two-stage ranker: a cheap model trims to about 500 candidates, then the full model scores only those (about 100 ms, spread across parallel workers).' },
    { quantity: 'Ranking compute at peak', value: '150k requests/s × 500 candidates = 75M full scorings/s', decision: 'Ranking is the largest fleet in the design; caching a session snapshot so later pages never re-rank is worth a lot.' },
    { quantity: 'Session snapshot', value: '~200 ranked post IDs × 8 B ≈ 2 KB per session; tens of millions of live sessions ≈ tens of GB', decision: 'Store ranked snapshots in an in-memory cache with a 30-minute TTL; pagination is an offset into the snapshot.' },
    { quantity: 'Candidate fetch', value: '~470 sources per viewer', decision: 'Read from a per-author recent-posts index (sharded by author, replicated for hot authors) in batched parallel calls rather than per-source queries.' },
  ],
  approaches: [
    {
      id: 'pull-rank-snapshot',
      name: 'Pull candidates per request, two-stage ranking, session snapshot',
      stance: 'recommended',
      summary: 'On a new session, gather recent posts from all of the viewer\'s sources, drop anything the viewer may not see, rank in two stages with diversity rules, and store the ranked ID list as a session snapshot. Pages are served from the snapshot with a fresh privacy check on hydration.',
      sketch: {
        caption: 'The feed service pulls candidates from the graph and a per-author post index, filters them through the privacy service, ranks with features, stores a ranked session snapshot, and hydrates each page with a second privacy check.',
        nodes: [
          { id: 'app', label: 'App', kind: 'client', col: 0, row: 2 },
          { id: 'feed', label: 'Feed service', kind: 'service', col: 1, row: 2, accent: true },
          { id: 'graph', label: 'Social graph', kind: 'store', col: 0, row: 0 },
          { id: 'index', label: 'Recent posts index', kind: 'cache', col: 1, row: 0, note: 'by author, 48 h' },
          { id: 'privacy', label: 'Privacy service', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'ranker', label: 'Ranking service', kind: 'service', col: 2, row: 3, note: 'light, then full' },
          { id: 'features', label: 'Feature store', kind: 'store', col: 3, row: 3 },
          { id: 'session', label: 'Session snapshot', kind: 'cache', col: 1, row: 4 },
          { id: 'posts', label: 'Post store', kind: 'store', col: 3, row: 2 },
          { id: 'log', label: 'Impression log', kind: 'queue', col: 0, row: 4 },
        ],
        edges: [
          { from: 'app', to: 'feed', label: 'GET feed', step: 1 },
          { from: 'feed', to: 'graph', label: 'sources', style: 'read', step: 2 },
          { from: 'feed', to: 'index', label: 'candidates', style: 'read', step: 2 },
          { from: 'feed', to: 'privacy', label: 'can see?', step: 3 },
          { from: 'feed', to: 'ranker', label: 'score', step: 4 },
          { from: 'ranker', to: 'features', label: 'features', style: 'read', step: 4 },
          { from: 'feed', to: 'session', label: 'save ranked IDs', step: 5 },
          { from: 'feed', to: 'posts', label: 'hydrate page', style: 'read', step: 6 },
          { from: 'feed', to: 'log', label: 'impressions', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Open a session', detail: 'The app requests the feed with no cursor (new session) or with a session ID and a cursor: the snapshot position just after the last post it showed. Only new sessions run the full pipeline.' },
        { title: 'Gather candidates', detail: 'The feed service reads the viewer\'s friends, followed pages and groups from the social graph, then batch-reads recent post IDs (last 48 hours) for those sources from a recent-posts index sharded by author. It removes posts the viewer has already seen in recent sessions using a seen-set keyed by viewer. Result: about 2,000 candidates.' },
        { title: 'Filter for visibility', detail: 'The privacy service evaluates each candidate\'s audience against the viewer in batch: author blocked or blocking, friends-only versus friendship, custom exclude lists, group membership. Filtering before ranking avoids wasting model time on posts the viewer can never see.' },
        { title: 'Rank in two stages, then diversify', detail: 'A light model (few features, linear or small tree ensemble) trims to about 500 candidates. The full model scores those using features from the feature store. A re-ranking pass applies rules: at most two posts in a row from one author, caps per content type on the first page, and freshness boosts.' },
        { title: 'Save the snapshot', detail: 'The top ~200 ranked post IDs are saved under a new session ID with a 30-minute TTL. Each page reads forward from the cursor position in this list, so later pages never re-rank and cannot reshuffle what the viewer already saw.' },
        { title: 'Hydrate with a fresh check', detail: 'For each page, the feed service batch-reads post bodies and re-checks visibility for just those 10 posts (cheap point checks), dropping any that changed audience or were deleted since the snapshot was made and reading further down the snapshot to fill the page. The returned cursor is the position after the last snapshot entry examined, so a backfilled post is never shown again on the next page and nothing is skipped.' },
        { title: 'Log impressions', detail: 'The app reports which posts were actually displayed, and the feed service logs them asynchronously. A consumer updates the seen-set and the training log; the feed request never waits on it.' },
      ],
      components: [
        { name: 'Recent-posts index', choice: 'Per-author list of the last 48 hours of post IDs with a few ranking hints (type, created at), sharded by author ID', why: 'Candidate generation becomes hundreds of batched key reads rather than a query over all posts. Hot authors (large pages) are replicated.' },
        { name: 'Privacy service', choice: 'Single authoritative batch API over audience rules, friend edges, group membership and blocks', why: 'Privacy logic is subtle and must be identical everywhere. Calling it twice (candidates and hydration) means staleness can only cost recall, never leak a post.' },
        { name: 'Two-stage ranker', choice: 'Light model to trim, full model on about 500 candidates, rule-based diversity pass', why: 'Fits the 600 ms of naive scoring into roughly 100 ms while keeping the expensive model where it matters most.' },
        { name: 'Session snapshot', choice: 'Ranked ID list per session in an in-memory cache, 30-minute TTL', why: 'Gives stable pagination with no duplicates or skips, and makes pages after the first almost free.' },
      ],
      failures: [
        { scenario: 'Snapshot saved, then the app times out before receiving page 1', response: 'The app retries with no session ID and gets a new session; the old snapshot simply expires. Because the seen-set is fed by the app\'s own view events, posts from the lost response were never marked seen and can appear in the new session.' },
        { scenario: 'Ranking service is overloaded at peak', response: 'The feed service sets a deadline (for example 150 ms) on the full ranker. On timeout it serves the light-model order, or a cached ranking from the previous session merged with new posts by recency. Quality drops, privacy and latency hold.' },
        { scenario: 'Privacy service slow or unavailable', response: 'Fail closed: posts that cannot be checked are not shown. Serve public posts from followed pages, which only need the viewer\'s block list, rather than skipping the check.' },
        { scenario: 'A large page posts and millions of viewers pull its index entry at once', response: 'That index key is hot; replicate it across cache nodes and keep a short-lived local copy in feed servers.' },
      ],
      winsWhen: 'Ranking quality matters more than raw freshness, audiences are complex and change often, and the candidate pool per viewer is a few thousand posts.',
      costs: 'Every new session pays candidate fetch, privacy checks and ranking, which is the most expensive request in the product. Fresh posts appear only on refresh, and the ranking fleet is large.',
    },
    {
      id: 'push-candidate-inbox',
      name: 'Precomputed candidate inbox per user',
      stance: 'alternative',
      summary: 'Fan out new post IDs into each eligible viewer\'s candidate inbox at write time (filtered by audience then), and periodically pre-rank inboxes in the background so the first page is a cache read.',
      flow: [
        { title: 'Fan out with audience', detail: 'When a post is created, a worker computes its audience (friends, group members) and appends the ID to each member\'s candidate inbox.' },
        { title: 'Pre-rank in background', detail: 'A batch or streaming job re-ranks inboxes for active users every few minutes; the feed request reads the top of the pre-ranked list and only re-ranks lightly.' },
      ],
      components: [
        { name: 'Candidate inbox', choice: 'Per-user capped list of candidate post IDs', why: 'Moves candidate generation off the request path.' },
      ],
      failures: [
        { scenario: 'Author narrows a post\'s audience after fan-out', response: 'IDs are already in inboxes of people who should no longer see it, so serve-time privacy checks are still mandatory and inboxes need scrubbing.' },
        { scenario: 'A page with 50 million followers posts', response: 'Same fan-out skew problem as a timeline; needs a pull path for large sources anyway.' },
      ],
      winsWhen: 'First-page latency must be very low, candidate pools are small, and the extra write and storage cost is affordable.',
      costs: 'Write amplification, stale pre-rankings that miss very recent engagement, and a privacy model that is computed at write time and must still be rechecked at read time.',
    },
  ],
  followUpNotes: [
    'Snapshot the ranked list per session and paginate by position in it. New posts do not enter the current session; they show up on refresh as a new session, which filters out posts the viewer already saw. Mention why re-ranking per page causes both duplicates and skips.',
    'Privacy is checked twice: on candidates and again at hydration for the exact posts being returned, using the authoritative service. The snapshot is only a list of IDs; it never carries a permission. If the check fails, the post is dropped and the page is backfilled.',
    'Two-stage ranking (light model trims, full model scores a few hundred), parallel scoring with a deadline, caching features per viewer for the session, precomputing author affinity offline, and trimming the candidate pool harder at peak (for example 300 instead of 500 for the full model). Fallback to a cheaper order on timeout.',
    'A re-ranking pass after scoring: author spacing (no two adjacent posts from one author), per-type quotas for the first page, and demotion of near-duplicate content. Mention that these are product rules layered on the model, tuned by experiments.',
  ],
  pitfalls: [
    'Checking privacy only when candidates are generated or pushed, so audience changes and blocks leak through cached lists.',
    'Re-running the ranker for every page, which reorders results and produces duplicates and skipped posts.',
    'Scoring every candidate with the full model and blowing the latency budget.',
    'Reusing the microblog fan-out design wholesale and never discussing ranking, mixing or privacy, which are the point of this question.',
  ],
};

export default approach;
