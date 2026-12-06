import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'server-metrics-collection',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed request rate, buffer and backlog. Buffer and backlog now use compressed sizes consistent with the flow (~360 KB per host, ~14 GB fleet), the drain time matches a 2x backfill cap (~7-8 minutes), and the liveness invariant and cross-region last-seen check are stated precisely.' },
  framing: 'This question is about the path, not the database. It tests whether you can move a steady, fleet-wide trickle of data with a tiny on-host footprint, survive outages without losing data, and recover without a thundering herd. The decisions that matter are push versus pull, where buffering lives, how back-pressure reaches the agent, and how silence is detected.',
  assumptions: [
    '40,000 hosts x 500 series every 10 s is 20 million series and about 2 million samples per second fleet-wide.',
    'Hosts can open outbound connections to a regional collection endpoint; inbound connections to hosts are restricted in some data centers.',
    'The central metrics store accepts large batches and treats a sample as identified by (series, timestamp), so a resent sample overwrites itself.',
    'An inventory or orchestration system knows which hosts are expected to exist at any moment.',
  ],
  invariants: [
    'An agent deletes data from its local buffer only after a collector acknowledges that the batch is durable in the regional log.',
    'A resent batch never creates extra samples: batches carry (host, sequence) and samples carry timestamps.',
    'Live data is never starved by backfill: after an outage, current samples are sent before buffered ones.',
    'Every expected host has a last-seen time, and a host that misses 3 intervals in a row (30 seconds of silence) is flagged by the next 10-second check.',
  ],
  estimates: [
    { quantity: 'Request rate with one batch per host per interval', value: '40,000 hosts / 10 s = 4,000 requests/s, each ~15 KB raw, ~4 KB compressed ≈ 16 MB/s', decision: 'Batching per host keeps the collection tier small: roughly two to three stateless collectors per region with headroom, behind an L4 load balancer.' },
    { quantity: 'On-host buffer for a 15-minute outage', value: '90 intervals x ~4 KB compressed ≈ 360 KB per host (about 1.4 MB raw)', decision: 'A disk-backed ring buffer capped at 100 MB holds many hours and survives an agent restart; memory alone would lose data on restart.' },
    { quantity: 'Backlog after a fleet-wide outage', value: '40,000 x 360 KB ≈ 14 GB compressed, which is 15 minutes of the normal 16 MB/s', decision: 'Backfill must be rate-limited per agent (for example 2x the live rate) with jittered reconnects, so the backlog drains in about 7-8 minutes at 3x normal load instead of arriving as one huge spike.' },
  ],
  approaches: [
    {
      id: 'push-agents-buffered',
      name: 'Push from agents with on-host buffering and a regional log',
      stance: 'recommended',
      summary: 'A lightweight agent samples locally, pre-aggregates, and pushes one compressed batch per interval to a regional collection endpoint. Stateless collectors append batches to a durable regional log before acknowledging, and forwarders write to the metrics store in large batches. Agents keep a disk-backed buffer, obey back-pressure signals, and send live data before backfill. Collectors record last-seen per host for silence detection.',
      sketch: {
        caption: 'Agents push batches through a load balancer to stateless collectors, which append to a regional log and record last-seen; forwarders deliver to the metrics store; agents poll a config service.',
        nodes: [
          { id: 'agent', label: 'Host agent', kind: 'client', col: 0, row: 1, accent: true, note: 'disk ring buffer' },
          { id: 'lb', label: 'Regional LB', kind: 'edge', col: 1, row: 1 },
          { id: 'coll', label: 'Collectors', kind: 'service', col: 2, row: 1, note: 'stateless, quotas' },
          { id: 'seen', label: 'Last-seen table', kind: 'cache', col: 2, row: 2 },
          { id: 'log', label: 'Regional log', kind: 'queue', col: 3, row: 1, accent: true },
          { id: 'fwd', label: 'Forwarders', kind: 'worker', col: 4, row: 1 },
          { id: 'tsdb', label: 'Metrics store', kind: 'store', col: 5, row: 1, note: 'batch ingest API' },
          { id: 'cfg', label: 'Config service', kind: 'service', col: 0, row: 3, note: 'versioned' },
        ],
        edges: [
          { from: 'agent', to: 'lb', label: 'batch / 10 s', step: 1 },
          { from: 'lb', to: 'coll', label: 'route', step: 2 },
          { from: 'coll', to: 'log', label: 'append', step: 3 },
          { from: 'coll', to: 'seen', label: 'host seen', step: 4 },
          { from: 'log', to: 'fwd', label: 'consume', style: 'async', step: 5 },
          { from: 'fwd', to: 'tsdb', label: 'bulk write', style: 'async', step: 5 },
          { from: 'agent', to: 'cfg', label: 'poll + jitter', style: 'read', step: 6 },
        ],
      },
      flow: [
        { title: 'Agent samples and sends one batch', detail: 'Every 10 s (with a per-host random offset) the agent reads system counters, scrapes local app endpoints, pre-aggregates per-core and per-process values it does not need raw, and appends a compressed batch with (host, sequence) to its disk ring buffer. It sends the newest batch first, then up to a capped rate of older buffered batches.' },
        { title: 'Load balancer routes to a collector', detail: 'A regional L4 load balancer spreads long-lived connections over collectors. Agents resolve a regional name and fail over to a secondary region only after repeated failures.' },
        { title: 'Collector appends, then acknowledges', detail: 'The collector checks the host\'s quota (series and bytes per interval), appends the batch to a durable regional log partitioned by host, and acknowledges with the sequence once the log confirms. Over quota or overloaded, it replies "retry after N seconds" instead of accepting.' },
        { title: 'Record last-seen', detail: 'The collector updates last-seen[host] in a small in-memory table replicated per region. A checker compares it every 10 s (across all regions, since an agent may have failed over) against the inventory of expected hosts.' },
        { title: 'Forward to the metrics store', detail: 'Forwarders consume the log, merge batches from many hosts into large writes, and call the store\'s ingest API, committing log offsets only after the store acknowledges. If the store is slow, the log absorbs the backlog.' },
        { title: 'Agents pick up config changes', detail: 'Agents poll a versioned config (which metrics, intervals, limits) every few minutes with jitter, verify its signature, and apply it. Rollouts go to a small percentage of hosts first.' },
      ],
      components: [
        { name: 'Agent', choice: 'Single static binary with a disk-backed ring buffer and hard CPU and memory limits', why: 'Keeps the footprint under 1% CPU and 100 MB, keeps data through outages and restarts, and drops the oldest data first if the cap is ever hit.' },
        { name: 'Transport', choice: 'One compressed batch per host per interval over a long-lived TLS connection', why: 'Thousands of small requests per second instead of millions of samples; connection reuse avoids TLS handshake storms.' },
        { name: 'Collectors', choice: 'Stateless, horizontally scaled, append-then-ack', why: 'Any collector can take any host; a crash loses nothing that was acknowledged, and capacity is added by adding nodes.' },
        { name: 'Regional log', choice: 'Partitioned, replicated log with hours of retention', why: 'Decouples fleet-facing ingestion from the metrics store\'s speed and gives a replay point if the store has an outage.' },
        { name: 'Back-pressure', choice: 'Retry-after replies plus per-agent backfill rate limits', why: 'Load stays bounded during recovery, and the agent, which has the buffer, is the one that waits.' },
      ],
      failures: [
        { scenario: 'Collector crashes after receiving a batch but before the log append completes (partial failure)', response: 'The agent never got an acknowledgement, so the batch is still in its buffer and is resent to another collector. If the crash happened after the append but before the acknowledgement, the resend creates a duplicate batch, which the store absorbs because samples are keyed by (series, timestamp).' },
        { scenario: 'Collection tier unreachable for 15 minutes', response: 'Agents keep sampling into the disk buffer and retry with exponential backoff and jitter. On recovery they send live batches immediately and backfill at a capped rate, so dashboards are current within seconds and history fills in over the next several minutes.' },
        { scenario: 'Config error doubles series per host (overload)', response: 'Per-host series quotas at the collector reject the excess with a clear error metric, the staged rollout catches it on the first 1% of hosts, and the config service can roll back to the previous version.' },
        { scenario: 'Metrics store slow or down', response: 'Forwarders stop committing offsets and the regional log grows. Hours of retention cover a long outage; collectors keep acknowledging agents, so on-host buffers are not consumed.' },
        { scenario: 'A rack goes silent', response: 'If many hosts behind one collector or one network path go quiet at once, the checker suspects the pipeline and cross-checks with an independent signal (orchestrator or hypervisor state, a ping from another region) before declaring hosts dead.' },
      ],
      winsWhen: 'Hosts can only make outbound connections, data must survive outages, and many hosts are short-lived or behind network boundaries.',
      costs: 'Every host runs an agent you must build, upgrade and keep small. Liveness needs explicit last-seen tracking because silence is not an error. Central control over load depends on agents obeying back-pressure.',
    },
    {
      id: 'central-pull',
      name: 'Central scrapers pull from hosts',
      stance: 'alternative',
      summary: 'Each host exposes a metrics HTTP endpoint. Scraper shards discover targets from the inventory, split them by consistent hashing of host ID, and fetch every endpoint every 10 seconds.',
      flow: [
        { title: 'Discover targets', detail: 'Scrapers watch the inventory or service discovery and own a hash range of hosts.' },
        { title: 'Scrape on a schedule', detail: 'Each scraper fetches its targets\' endpoints with spread-out offsets and a timeout, records "up" = 0 or 1 per target, and writes samples to the store.' },
      ],
      components: [
        { name: 'Scraper shards', choice: 'Consistent hashing over host IDs, two scrapers per target for redundancy', why: 'Load is controlled centrally, and a failed scrape is itself the liveness signal.' },
      ],
      failures: [
        { scenario: 'Scraper cannot reach hosts for 15 minutes', response: 'Those samples are never collected; hosts keep only current values, so there is a gap.' },
        { scenario: 'Short-lived batch jobs', response: 'They may finish before the first scrape. They need a push gateway, which reintroduces push for that case.' },
      ],
      winsWhen: 'Hosts are long-lived and reachable, you want liveness for free and central control of scrape load, and a gap during rare outages is acceptable.',
      costs: 'Requires inbound access to every host, loses data during outages, and handles ephemeral workloads poorly. Scraper shards must rebalance as 10% of hosts churn daily.',
    },
  ],
  followUpNotes: [
    'For this fleet, push wins: outbound-only networks, a requirement to survive outages (buffer lives on the host), and heavy churn. Pull wins on liveness for free and central load control. For 30-second batch jobs, pull cannot catch them, so they push to an endpoint (or a push gateway) before exiting.',
    'Agents keep sampling into the disk buffer and back off with jitter. On recovery, send current data first and backfill at a capped rate, and spread reconnects with jitter so 40,000 hosts do not reconnect and backfill in the same second. State the backlog math (about 14 GB compressed, or 15 minutes of normal traffic) and the drain time (about 7-8 minutes if backfill is capped at 2x the live rate).',
    'Neither, if the collector acknowledges only after the regional log append. No acknowledgement means the agent still has the batch and resends. A crash after the append but before the acknowledgement creates a duplicate, which (host, sequence) and (series, timestamp) idempotency absorb.',
    'Correlate: silence that matches a shared dependency (same rack switch, same collector, same region link) points to the pipeline. Cross-check with an independent signal such as orchestrator state or a probe from another location. When agents reconnect, their self-metrics (buffer depth, send failures) show what happened.',
    'Per-host series and byte quotas at the collector, staged config rollouts with automatic rollback when ingest volume jumps, and the agent\'s own hard cap on series. The regional log buys time but should not be the only protection.',
  ],
  pitfalls: [
    'Sending every sample as its own request, which turns 2 million samples per second into 2 million requests per second.',
    'Assuming the collection tier can absorb the recovery burst without per-agent backfill limits and jitter.',
    'Treating "no data" as "healthy" because nothing raised an error.',
    'Spending the interview on the time-series storage engine, which belongs to the metrics aggregation question.',
  ],
};

export default approach;
