import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'botnet-defense',
  review: { status: 'checked', date: '2026-12-06', notes: 'Strictly defensive: detection, containment and false-positive governance only, nothing about building or operating attack infrastructure. Verified event, campaign-rate and false-positive math; fixed the containment timeline (shadow-first rollout and a 7-day replay in ~30 s could not meet 5 minutes) with a precomputed blast-radius index and a canary ramp for low-risk challenge rules, and applied the 30-day retention rule to the batch alternative.' },
  framing: 'This is a two-speed design problem with an adversary. Inline decisions must take a few milliseconds and can only use what is cheap to look up, while coordinated campaigns are only visible in aggregate, across many entities, over minutes. Strong answers split a fast enforcement path at the edge from a streaming detection path that turns aggregate evidence into narrowly scoped, expiring containment rules, and they treat false positives as a first-class metric with shadow mode, blast-radius checks and rollback.',
  assumptions: [
    'The service controls its edge tier (reverse proxies in front of the application) and can run custom logic and an in-memory rule cache there.',
    'Web and mobile clients can run a lightweight client integrity check or challenge, and the server can attach a signed, rotating device token after a successful one.',
    'Outcome signals are available shortly after each request: login success or failure, challenge solved or abandoned, account later confirmed as fake.',
    'Analysts are available during business hours; automated containment must handle nights and weekends within guardrails.',
  ],
  invariants: [
    'Every containment rule is scoped (matching attributes and endpoints), has an owner and an expiry, and can be rolled back in one step.',
    'No rule moves from shadow to enforcing unless its measured impact on known-good traffic is under the false-positive budget.',
    'Hard blocks require high-confidence evidence; uncertain cases receive friction (a challenge) that real users can pass.',
    'The edge never makes a slow or failing dependency call on the request path: it decides within its time budget using what it has.',
    'Raw IPs and device signals are deleted or keyed-hashed after 30 days; long-lived features use rotating keyed hashes.',
  ],
  estimates: [
    { quantity: 'Event volume for detection', value: 'Login and signup: 20,000/s × ~500 B ≈ 10 MB/s; all traffic: 300,000/s ≈ 150 MB/s', decision: 'Stream every sensitive-endpoint event, and sample or pre-aggregate the rest at the edge; the detection pipeline is sized on ~20,000 events/s.' },
    { quantity: 'Per-request signal in a distributed campaign', value: '100,000 IPs × 2 attempts/hour ≈ 55 attempts/s in total, under 0.001/s per IP', decision: 'Per-IP limits cannot see it; detection must group by shared attributes (network, client fingerprint hash, target-account patterns, failure ratio) over windows of minutes.' },
    { quantity: 'False-positive budget', value: '0.1% of ~15,000 legitimate logins/s ≈ 15 wrong challenges/s at peak', decision: 'Friction must be the default response for uncertain matches, and every rule needs a measured match rate on known-good traffic before enforcing.' },
    { quantity: 'Containment timeline', value: '5-minute target: 1-minute sliding windows with 10-second hops, ~30 s rule review, ≤ 30 s to reach all edges', decision: 'Detection runs as a streaming job, not a batch job, and rule distribution is push-based with a pull fallback.' },
  ],
  approaches: [
    {
      id: 'edge-enforcement-stream-detection',
      name: 'Edge enforcement with streaming campaign detection',
      stance: 'recommended',
      summary: 'The edge enforces from a local cache of containment rules and calls a fast inline scorer for sensitive endpoints with a strict timeout. Every decision and outcome flows into an event stream, where windowed aggregates across networks, client fingerprints and target accounts reveal campaigns. Detected campaigns become scoped, expiring rules that pass a blast-radius check, start in shadow or canary, and are pushed back to every edge.',
      sketch: {
        caption: 'The edge enforces cached rules and asks an inline scorer about sensitive requests; events feed a streaming detector that proposes scoped rules, which are checked, approved and pushed back to the edge.',
        nodes: [
          { id: 'clients', label: 'Clients', kind: 'client', col: 0, row: 1 },
          { id: 'edge', label: 'Edge', kind: 'edge', col: 1, row: 1, accent: true, note: 'rule cache' },
          { id: 'scorer', label: 'Inline scorer', kind: 'service', col: 2, row: 0 },
          { id: 'counters', label: 'Entity features', kind: 'cache', col: 3, row: 0, note: 'rolling counts' },
          { id: 'app', label: 'Login / signup', kind: 'service', col: 2, row: 1 },
          { id: 'log', label: 'Event stream', kind: 'queue', col: 2, row: 2 },
          { id: 'detector', label: 'Campaign detector', kind: 'worker', col: 3, row: 2, accent: true, note: 'sliding windows' },
          { id: 'rules', label: 'Rule service', kind: 'service', col: 2, row: 3, note: 'shadow, canary, TTL' },
          { id: 'analyst', label: 'Analysts', kind: 'client', col: 3, row: 4 },
        ],
        edges: [
          { from: 'clients', to: 'edge', label: 'request', step: 1 },
          { from: 'edge', to: 'scorer', label: 'score, 3 ms', step: 2 },
          { from: 'scorer', to: 'counters', label: 'features', style: 'read' },
          { from: 'edge', to: 'app', label: 'allowed' },
          { from: 'edge', to: 'log', label: 'decisions', style: 'async', step: 3 },
          { from: 'app', to: 'log', label: 'outcomes', style: 'async', step: 3 },
          { from: 'log', to: 'detector', label: 'windows', style: 'async', step: 4 },
          { from: 'detector', to: 'counters', label: 'reputation', style: 'async', step: 4, bend: 0.5 },
          { from: 'detector', to: 'rules', label: 'proposed rule', step: 5 },
          { from: 'analyst', to: 'rules', label: 'approve', step: 5 },
          { from: 'rules', to: 'edge', label: 'rules', style: 'async', step: 6, bend: -1.3 },
        ],
      },
      flow: [
        { title: 'Edge checks cached containment rules', detail: 'The edge extracts cheap signals (network and ASN, a hash of the TLS and HTTP client fingerprint, the device token if present, endpoint, a keyed hash of the account identifier) and matches them against its in-memory rule set. A match applies the rule\'s action immediately. Coarse per-IP and per-device limits also live here, which handles the single noisy IP without any other component.' },
        { title: 'Inline score for sensitive endpoints', detail: 'For login, signup and search, the edge calls the inline scorer with a 3 ms timeout. The scorer combines request features with rolling per-entity features (recent failure ratio for this network, distinct accounts tried from this fingerprint, age of the device token) from an in-memory feature store and returns allow, challenge, throttle or block with an internal reason code.' },
        { title: 'Forward and emit events', detail: 'Allowed requests continue to the application. The edge emits the features and decision, and the application later emits the outcome (login failed, challenge solved, signup confirmed) to a partitioned event stream, joined on a request id.' },
        { title: 'Aggregate across entities and detect campaigns', detail: 'A streaming job keeps sliding windows (1 minute and 15 minutes, 10-second hops) keyed by several groupings: network, client fingerprint, endpoint and target-account pattern. Signals include login failure ratio far above baseline, many distinct accounts per fingerprint, submitted credentials matching known-breached pairs (checked by hash), bursts of signups with templated attributes, and challenge abandonment. Approximate structures (count-min sketches, HyperLogLog for distinct counts) keep memory bounded. Updated per-entity reputations flow back to the feature store.' },
        { title: 'Propose a scoped rule and check its blast radius', detail: 'A detected cluster becomes a candidate rule such as "challenge login where fingerprint = X and network in {...}" with a TTL of a few hours. Before enforcing, the rule service checks it against a precomputed index of the last 7 days of known-good sessions (counts per network, fingerprint and their common combinations), which answers in seconds how many real users it would touch. Below the budget it can auto-enforce as a challenge; above it, or for any block action, it goes to an analyst.' },
        { title: 'Publish, canary and measure', detail: 'Rules are versioned and pushed to all edges, which also pull the latest version every 30 seconds. Low-risk challenge rules that pass the blast-radius check start on a small canary share and ramp to all matching traffic within about two minutes, so containment lands inside the 5-minute target. Block rules and anything close to the budget run in shadow (log only) until an analyst approves. A small random holdout of matched traffic is allowed through to measure precision, and challenge solve rates plus appeals feed back as false-positive evidence that can trigger automatic rollback.' },
      ],
      components: [
        { name: 'Edge rule cache', choice: 'In-memory, versioned rule set on every edge node, pushed with pull fallback', why: 'Enforcement costs microseconds and keeps working if every backend component is down.' },
        { name: 'Inline scorer', choice: 'Stateless model service with an in-memory feature store, strict 3 ms timeout', why: 'Adds per-request judgement for sensitive endpoints without letting a slow dependency hold requests.' },
        { name: 'Campaign detector', choice: 'Streaming job with sliding windows over multiple entity keys, approximate counting', why: 'Coordinated traffic is invisible per request but obvious in aggregate within a minute or two.' },
        { name: 'Graduated actions', choice: 'Challenge by default, throttle for medium confidence, block only for high confidence', why: 'A challenge costs a real user a few seconds while making automation expensive, so mistakes are cheap.' },
        { name: 'Rule governance', choice: 'Blast-radius replay, shadow and canary stages, TTL, audit log, one-click rollback', why: 'Keeps the false-positive rate under 0.1% while still allowing automated containment at 3 a.m.' },
      ],
      failures: [
        { scenario: 'Inline scorer slow or down', response: 'The edge times out at 3 ms and falls back to cached rules plus local limits. Per endpoint: login stays open with tighter local limits; signup adds a challenge to unverified clients (signups can tolerate friction); search and listings stay open with per-device throttles. A circuit breaker stops calling the scorer until it recovers.' },
        { scenario: 'Rule approved but the push to edges is lost (partial failure)', response: 'Rules live in a versioned store, and edges pull every 30 seconds and report their version. The rule service alerts if any edge lags more than one version for over a minute, so containment is delayed by seconds rather than lost.' },
        { scenario: 'A rule hits a carrier gateway shared by 20,000 real users', response: 'The blast-radius replay should flag it before enforcing; if it slips through, the canary shows a high challenge solve rate (humans pass challenges) and a spike in appeals, which triggers automatic rollback. Shared-address networks are tagged so rules never block on network alone there.' },
        { scenario: 'Attack peak floods the event pipeline (overload)', response: 'Sensitive-endpoint events are never sampled; other endpoints are sampled or pre-aggregated at the edge. The stream is partitioned by entity key, and a single huge network is split into sub-keys whose counts are summed, so one hot key does not stall a partition. If detection lags, edge rules and limits keep enforcing what is already known.' },
        { scenario: 'Attackers adapt after each block', response: 'Clients only ever see generic responses: the same "invalid credentials" message, challenges rather than explicit blocks, no reason codes. Rules combine several signals and have randomized expiry, so it is hard to tell which attribute was detected. Detection keys on behaviour (failure ratios, account spread) that is costly to change.' },
      ],
      winsWhen: 'Attacks are fast and distributed, the harm happens in real time (account takeover, scraping), and the service controls an edge tier where enforcement can run locally.',
      costs: 'Two systems to build and operate (edge enforcement and streaming detection), ongoing analyst work, and a constant tuning effort against an adapting opponent. Challenges add some friction for real users matched by uncertain rules.',
    },
    {
      id: 'batch-graph-remediation',
      name: 'Offline graph analysis with account-level remediation',
      stance: 'alternative',
      summary: 'Collect events into a warehouse, run periodic graph analysis linking accounts, devices, networks and behaviour, and act after the fact by disabling clusters of fake accounts, resetting compromised credentials and removing scraped access.',
      flow: [
        { title: 'Build the entity graph', detail: 'Hourly or daily jobs link accounts through shared devices, networks, payment instruments and behavioural similarity.' },
        { title: 'Find suspicious clusters', detail: 'Community detection and labelled examples score clusters; analysts review the large ones.' },
        { title: 'Remediate', detail: 'Disable or verify accounts in bulk, force password resets for accounts logged into by a stuffing campaign, and feed findings into future rules.' },
      ],
      components: [
        { name: 'Warehouse and graph jobs', choice: 'Batch processing over full history, with IPs and device signals keyed-hashed after 30 days', why: 'Sees long-range links (the same device behind 5,000 signups over a month) that a short window misses, while staying inside the retention limit.' },
      ],
      failures: [
        { scenario: 'Attack succeeds before the next batch run', response: 'Takeovers and scraping have already happened; remediation can only limit follow-on harm.' },
      ],
      winsWhen: 'The harm is delayed (fake accounts used for spam or fraud days later), precision matters more than speed, or there is no controllable edge tier.',
      costs: 'Hours of detection latency, so it cannot meet a 5-minute containment target for credential stuffing. In practice it complements the streaming path rather than replacing it.',
    },
  ],
  followUpNotes: [
    'The single IP trips local per-IP limits at the edge within seconds, no backend needed. The distributed version keeps every IP far below any sane per-IP threshold (about 2 per hour), so per-IP counting sees nothing. The fix is grouping by attributes that the campaign shares even when IPs differ.',
    'Login failure ratio by network and by client fingerprint compared to baseline, distinct accounts attempted per fingerprint, the fraction of attempts using known-breached credential pairs, unusual concentration of target accounts, and challenge abandonment. Compute them in a streaming job with 1-minute sliding windows and approximate distinct counts, and push resulting rules to the edge within the 5-minute target.',
    'Before: replay the rule against recent known-good traffic to estimate blast radius, tag shared-address networks, and require more than one signal before blocking. After: shadow and canary stages, a holdout of matched traffic, challenge solve rate and appeal rate as live false-positive signals, automatic rollback, and default rule expiry. Prefer challenges for anything matching a large shared network.',
    'Each endpoint degrades according to its cost of error. Login: keep serving with cached rules and tighter local limits, since blocking logins is a self-inflicted outage. Signup: add a challenge for unverified clients, because delay is cheap and fake accounts are costly. Search: stay open with per-device throttles. Never wait on the scorer beyond its timeout.',
    'Return uniform responses, prefer challenges and silent throttling over explicit blocks, never expose reason codes, combine signals in each rule, randomize rule timing and expiry, and rely on behavioural aggregates that are expensive to change. Rotate detection features and keep the measurement loop so you notice when a campaign has adapted.',
  ],
  pitfalls: [
    'Relying on per-IP rate limits and IP blocklists against traffic spread over residential addresses, and blocking shared networks full of real users.',
    'Putting a remote model call on every request with no timeout or fallback, so the defence becomes the outage.',
    'Shipping hard blocks without a false-positive measurement, shadow mode or expiry.',
    'Telling attackers exactly what tripped them through distinct error messages or reason codes.',
  ],
};

export default approach;
