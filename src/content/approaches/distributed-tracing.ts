import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'distributed-tracing',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed span volume, buffer and kept-storage figures. Reconciled the keep policies with the 1.5% budget (error plus slow plus baseline previously exceeded it), softened the late-span invariant to the 10-minute decision cache, and made overload head sampling hash-based so kept traces stay whole.' },
  framing: 'Tracing is request-scoped causal data, not aggregated numbers, and there is far too much of it to keep. The question tests context propagation (the trace only exists if every hop forwards it), where the sampling decision is made (head vs tail) and what that costs, how spans from many hosts are brought together by trace ID, and how storage is shaped for both "fetch by ID" and "search by attributes".',
  assumptions: [
    'All services use a shared instrumentation library or sidecar that can read and write context headers.',
    'Error traces are a few tenths of a percent of traffic and slow traces (over their operation\'s p99) are 1% by definition, overlapping with errors. These are the traces people open, and with a 0.5% random baseline they add up to roughly the 1.5% the storage budget allows.',
    'Durations within one host are measured with a monotonic clock; wall clocks across hosts can differ by tens of milliseconds.',
    'Losing a few traces during a collector failure is acceptable; losing all error traces for an incident is not.',
  ],
  invariants: [
    'Every span carries the trace ID and its parent span ID, so a trace can be assembled from spans written by any host.',
    'All spans of a trace are routed to the same sampler, and every span that arrives while that trace\'s decision is cached (10 minutes) follows the decision, so kept traces are complete unless their sampler fails or a span is later than the cache.',
    'A trace with an error span or with a duration above its operation\'s latency threshold is kept unless the system is in declared overload mode.',
    'Dependency and call-rate data are computed from all spans before sampling, so they are not biased by what was kept.',
  ],
  estimates: [
    { quantity: 'Raw span volume', value: '1M req/s x 30 spans x 500 B = 15 GB/s ≈ 1.3 PB/day', decision: 'Keeping everything is about 65x over the 20 TB/day budget, so roughly 1.5% of spans can be kept; sampling is the core design choice. Error plus slow traces nearly fill that on their own, so if kept volume runs over, the random baseline is cut first and the slow threshold raised (for example to p99.5) second.' },
    { quantity: 'Tail-sampling buffer', value: '30 s x 15 GB/s ≈ 450 GB in memory (less with compression) across the sampler tier', decision: 'Feasible on about 100 sampler nodes with ~5 GB each; affordable enough to choose tail sampling over head sampling.' },
    { quantity: 'Kept spans', value: '~1.5% of 30M spans/s ≈ 450k spans/s x 500 B ≈ 225 MB/s ≈ 19 TB/day, ≈ 135 TB for 7 days', decision: 'Store spans in a key-value or wide-column store keyed by trace ID with a 7-day TTL; a single partition read returns a whole trace.' },
    { quantity: 'Instrumentation overhead', value: 'Creating a span is about a microsecond; export is asynchronous in batches', decision: 'Spans are queued in memory and exported off the request path; the in-memory queue drops spans when full rather than blocking requests.' },
  ],
  approaches: [
    {
      id: 'tail-sampling-trace-affinity',
      name: 'Tail-based sampling with trace-ID routing',
      stance: 'recommended',
      summary: 'Instrumentation propagates a trace context header on every call and message and exports all spans asynchronously to a host agent. Agents send batches to a routing tier that hashes trace ID onto sampler nodes. Samplers buffer each trace until it goes quiet, then keep it if it has an error, is slow for its operation, or wins a small random draw, writing spans to a store keyed by trace ID and a summary row to a search index. A side stream builds dependency and rate data from all spans.',
      sketch: {
        caption: 'Instrumented services export spans to host agents, a router sends each trace\'s spans to one sampler, kept traces go to a span store and a summary index, all spans feed a dependency aggregator, and the trace UI queries the index then fetches spans by trace ID.',
        nodes: [
          { id: 'svc', label: 'Services', kind: 'client', col: 0, row: 1, note: 'SDK propagates context' },
          { id: 'agent', label: 'Host agent', kind: 'worker', col: 1, row: 1, note: 'batch, compress' },
          { id: 'router', label: 'Trace router', kind: 'edge', col: 2, row: 1, note: 'hash(trace ID)' },
          { id: 'deps', label: 'Service map', kind: 'worker', col: 2, row: 2, note: 'all spans' },
          { id: 'sampler', label: 'Tail samplers', kind: 'worker', col: 3, row: 1, accent: true, note: 'buffer ~30 s' },
          { id: 'spans', label: 'Span store', kind: 'store', col: 4, row: 1, accent: true, note: 'key = trace ID' },
          { id: 'index', label: 'Trace index', kind: 'store', col: 4, row: 2, note: 'one row per trace' },
          { id: 'query', label: 'Query API', kind: 'service', col: 5, row: 1 },
          { id: 'ui', label: 'Trace UI', kind: 'client', col: 5, row: 0 },
        ],
        edges: [
          { from: 'svc', to: 'agent', label: 'spans', style: 'async', step: 1 },
          { from: 'agent', to: 'router', label: 'batches', step: 2 },
          { from: 'router', to: 'sampler', label: 'by trace', step: 3 },
          { from: 'router', to: 'deps', label: 'copy', style: 'async', step: 5 },
          { from: 'sampler', to: 'spans', label: 'kept spans', step: 4 },
          { from: 'sampler', to: 'index', label: 'summary', step: 4 },
          { from: 'ui', to: 'query', label: 'search', step: 6 },
          { from: 'query', to: 'index', label: 'find IDs', style: 'read', step: 6 },
          { from: 'query', to: 'spans', label: 'fetch trace', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Instrument and propagate', detail: 'The entry service creates a trace ID and root span. Every outgoing call carries a context header (trace ID, parent span ID, flags); message producers put it in message headers, and the library carries it across thread pools and async callbacks via context objects. Each service records a span per operation with tags and status, using a monotonic clock for duration, and queues finished spans in memory.' },
        { title: 'Agent batches spans', detail: 'A host agent receives spans over a local socket, batches and compresses them, and sends them to the routing tier. If its buffer fills, it drops new low-priority spans and counts the drops, so the application is never slowed.' },
        { title: 'Route by trace ID', detail: 'The router hashes trace ID onto sampler nodes with consistent hashing, so all spans of a trace meet on one sampler regardless of which host produced them. It also forwards a lightweight copy of each span to the dependency aggregator (step 5).' },
        { title: 'Buffer, decide, write', detail: 'The sampler groups spans by trace ID and waits until the trace has been quiet for about 30 s after its root span ends. Policies: keep if any span has an error, if root duration exceeds that operation\'s rolling p99, if the operation is rare, or by a random draw (for example 0.5%) for baseline. Kept spans are written to the span store; a summary row (trace ID, root service and operation, start, duration, error flag, services touched, selected tags) goes to the index. The decision is cached by trace ID for 10 minutes, so a span that arrives later (for example from a queue consumer) is appended to a kept trace or discarded for a dropped one; after the cache expires, a late span is kept only if it is itself an error.' },
        { title: 'Build the dependency map from all spans', detail: 'The dependency aggregator receives the lightweight copy of every span before sampling and keeps per-minute counts, error counts and latency histograms per (caller, callee, operation). It publishes the service map and call rates, which stay accurate no matter what the samplers keep.' },
        { title: 'Search', detail: 'The trace UI sends a search (service, operation, time range, min duration, error, tags) to the query API, which scans the index for matching summary rows and returns trace IDs with key facts.' },
        { title: 'Fetch and assemble', detail: 'Opening a trace reads all spans for its trace ID from one partition, builds the tree from parent IDs, corrects obvious clock skew by fitting each child inside its parent\'s client-side span, and renders the waterfall.' },
      ],
      components: [
        { name: 'Context propagation', choice: 'Standard trace context header on RPC and message metadata, with in-process context carried across threads', why: 'A trace exists only if every hop forwards the IDs; a shared library makes that automatic instead of per-team work.' },
        { name: 'Sampling', choice: 'Tail-based at samplers, with error, latency, rarity and random policies', why: 'The decision is made after seeing the outcome, so errors and slow traces are kept while about 98.5% of traces are dropped.' },
        { name: 'Routing', choice: 'Consistent hashing on trace ID', why: 'Brings spans from 30 services together on one node without coordination, and rebalances only a slice of traces when nodes change.' },
        { name: 'Span store', choice: 'Wide-column store partitioned by trace ID, 7-day TTL', why: 'Writes are appends; reading a trace is a single partition read; expiry is automatic.' },
        { name: 'Trace index', choice: 'Columnar table of one summary row per trace, partitioned by hour and sorted by (service, operation, start)', why: 'Search filters on root service, duration, error and tags scan a small, compressed table instead of every span.' },
      ],
      failures: [
        { scenario: 'Sampler crashes with 30 seconds of buffered traces (partial failure)', response: 'Those in-progress traces are lost, about 1% of traces for 30 seconds with 100 samplers. The ring moves the node\'s range to neighbours, so new spans for those traces start fresh there and may form partial traces, which the UI marks as incomplete. Error spans arriving afterwards still trigger a keep for what remains.' },
        { scenario: 'Sampler writes spans but crashes before writing the summary row (partial failure)', response: 'The trace is fetchable by ID but not searchable. Writing the summary last and making both writes idempotent by trace ID lets a replay complete it; a periodic job also rebuilds summaries for span partitions with no index row.' },
        { scenario: 'Incident doubles traffic and errors at once (overload)', response: 'Samplers watch memory; above a threshold they shorten the wait, cap kept error traces per operation per second, and finally switch agents to head-based probabilistic sampling by trace-ID hash (so every agent drops the same traces and kept ones stay whole), still forwarding any span that is itself an error. The dependency aggregator still sees every span, so rate and error graphs stay accurate.' },
        { scenario: 'A service in the middle drops the context', response: 'Everything downstream starts a new trace, so the original trace looks like it ends at that hop. Detect it by alerting on services that receive calls without context but make outgoing calls, and fix the library.' },
      ],
      winsWhen: 'Errors and slow requests are rare but are what people need, and a buffer of tens of seconds across a sampler tier is affordable.',
      costs: 'All spans travel over the network before sampling, and the sampler tier needs hundreds of gigabytes of memory. Late spans and sampler failures produce some incomplete traces. Policies need tuning per operation.',
    },
    {
      id: 'head-sampling',
      name: 'Head-based sampling at the entry point',
      stance: 'alternative',
      summary: 'The entry service decides at the start of the request (for example keep 1%) and sets a sampled flag in the propagated context. Every downstream service records spans only if the flag is set.',
      flow: [
        { title: 'Decide at the root', detail: 'The first service draws a random number (or hashes the trace ID) against the rate and sets the sampled flag.' },
        { title: 'Follow the flag', detail: 'Downstream services export spans only for sampled traces; unsampled requests cost almost nothing.' },
      ],
      components: [
        { name: 'Sampled flag', choice: 'Part of the propagated context', why: 'Every service makes the same decision without coordination, so kept traces are complete.' },
      ],
      failures: [
        { scenario: 'A rare error affects 0.01% of requests', response: 'At 1% sampling, 99% of those error traces are never recorded.' },
        { scenario: 'An upstream service samples at a different rate', response: 'Inconsistent flags produce traces with missing branches.' },
      ],
      winsWhen: 'Traffic is modest, traces are mainly used for latency breakdowns of typical requests, or the budget cannot afford shipping every span to a sampler tier.',
      costs: 'The decision is blind to the outcome, so rare failures are mostly missed. Many systems combine both: head sampling to cut volume first, then tail sampling on what is left.',
    },
  ],
  followUpNotes: [
    'A context header with trace ID, parent span ID and flags on every RPC, copied into message headers for queues, and carried in-process through context objects that thread pools and async callbacks propagate. If one hop drops it, everything downstream starts a new trace and the original appears to stop there. A shared library and a check for "received without context but called others" catch it.',
    'Head sampling decides before the outcome is known, so it keeps 1% of the rare errors. Tail sampling buffers spans and decides after the trace finishes: keep errors, slow traces relative to each operation\'s p99, rare operations, plus a small random baseline. Mention the network and memory cost and a hybrid if the budget is tight.',
    'Route by consistent hash of trace ID so all spans meet on one sampler. If it dies, its buffered traces are lost and its range moves to neighbours, producing some partial traces flagged as incomplete. A decision cache handles late spans; replication of buffers is usually not worth it.',
    'Write one summary row per kept trace (root service and operation, start, duration, error, services touched, selected tags) to a columnar table partitioned by hour and sorted by service and operation. The query scans one hour of one service with filters on duration and error, then fetches full traces by ID. Avoid indexing every span tag.',
    'Wall clocks differ between hosts, so a child\'s start on another machine can look earlier than its parent\'s. Durations are reliable (monotonic clocks on one host). For display, shift the child so it fits within the parent\'s client-side span (the caller\'s send and receive times), and label the adjustment.',
  ],
  pitfalls: [
    'Storing every span and only later discovering the bill is 65x the budget.',
    'Choosing head sampling and still promising to keep every error trace.',
    'Indexing every tag of every span for search, which costs more than storing the spans.',
    'Treating traces as metrics: computing rates and error ratios from sampled traces, which biases them, instead of from unsampled spans or metrics.',
  ],
};

export default approach;
