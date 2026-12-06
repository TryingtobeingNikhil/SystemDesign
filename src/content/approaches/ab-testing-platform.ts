import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'ab-testing-platform',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed decision rate, exposure volume and sample size (~3M per arm). Fixed assignment so the variant comes from a hash independent of traffic percentage (otherwise a ramp moves users between variants, breaking the stated invariant) and made config propagation timings fit the 1-minute target.' },
  framing: 'An experimentation platform is a config distribution system, a logging pipeline and a statistics engine that must agree on one fact: which unit was in which variant from when. The question tests local deterministic assignment by hashing (no per-user storage, no network call), exposure logging that matches what users saw, and an analysis pipeline that avoids the classic traps: diluted exposures, sample ratio mismatch and peeking.',
  assumptions: [
    'The randomization unit is a signed-in user ID when present, otherwise a first-party device ID.',
    'Experiment definitions total a few megabytes and change a few hundred times a day.',
    'Metric events in the warehouse carry the same unit IDs and timestamps, so they can be joined with exposures.',
    'Teams accept daily results for decisions; only guardrails need near-real-time checks.',
  ],
  invariants: [
    'Given the same config version and unit ID, every SDK computes the same variant.',
    'Within a layer, a unit is in at most one experiment, so mutually exclusive experiments never overlap.',
    'Increasing an experiment\'s traffic only adds units; it never moves an existing unit between variants.',
    'A unit is analyzed in the variant of its first exposure, and only events after that exposure count toward its metrics.',
  ],
  estimates: [
    { quantity: 'Variant decisions', value: '10M per second at peak', decision: 'Assignment must be a local hash in the SDK (well under a microsecond each), with no remote call and no per-user lookup.' },
    { quantity: 'Config size', value: '1,000 experiments x ~2 KB ≈ 2 MB server-side; client apps get a filtered ~100 KB', decision: 'Ship the whole snapshot to every SDK through a CDN, polled every 30 s, rather than evaluating on a central service.' },
    { quantity: 'Exposure events', value: '~2B per day raw ≈ 23,000/s; ~300M first exposures per day after dedupe', decision: 'Deduplicate to (unit, experiment) first exposures in the pipeline; the analysis joins a few hundred million rows, not billions.' },
    { quantity: 'Users needed to detect a 1% relative lift on a 5% conversion rate', value: '≈ 16 x 0.05 x 0.95 / 0.0005² ≈ 3M users per arm (80% power, 5% significance)', decision: 'Experiments must overlap in independent layers to share traffic, and teams need a pre-run power estimate so underpowered tests are not launched.' },
  ],
  approaches: [
    {
      id: 'local-hash-sdk-pipeline',
      name: 'Local hash assignment, exposure log and warehouse analysis',
      stance: 'recommended',
      summary: 'A config service stores versioned experiment definitions and publishes snapshots through a CDN. SDKs evaluate targeting and assign variants locally by hashing (layer salt, unit ID) and (experiment salt, unit ID) into buckets. When code actually uses a variant, the SDK logs an exposure. Exposures flow through a log into the warehouse (deduplicated to first exposures) and into a streaming guardrail monitor that can flip a kill switch. A daily job joins first exposures with metric events and computes per-variant estimates, intervals and a sample ratio check.',
      sketch: {
        caption: 'The console writes versioned config that reaches SDKs through a CDN; SDKs assign locally and log exposures to a log feeding a guardrail monitor (which can stop a variant) and the warehouse, where a daily job computes results.',
        nodes: [
          { id: 'console', label: 'Console', kind: 'client', col: 0, row: 0 },
          { id: 'config', label: 'Config service', kind: 'service', col: 1, row: 0, note: 'versioned' },
          { id: 'cdn', label: 'Config CDN', kind: 'edge', col: 1, row: 1, note: 'snapshot' },
          { id: 'sdk', label: 'App + SDK', kind: 'client', col: 2, row: 1, accent: true, note: 'hash -> bucket' },
          { id: 'coll', label: 'Collector', kind: 'edge', col: 3, row: 1 },
          { id: 'log', label: 'Exposure log', kind: 'queue', col: 4, row: 1 },
          { id: 'guard', label: 'Guardrail monitor', kind: 'worker', col: 3, row: 0, note: 'every 5 min' },
          { id: 'wh', label: 'Warehouse', kind: 'store', col: 4, row: 2, note: 'exposures + metrics' },
          { id: 'stats', label: 'Analysis job', kind: 'worker', col: 5, row: 2, accent: true, note: 'daily' },
        ],
        edges: [
          { from: 'console', to: 'config', label: 'define, ramp', step: 1 },
          { from: 'config', to: 'cdn', label: 'publish', style: 'async', step: 2 },
          { from: 'sdk', to: 'cdn', label: 'poll', style: 'read', step: 3 },
          { from: 'sdk', to: 'coll', label: 'exposure', style: 'async', step: 4 },
          { from: 'coll', to: 'log', label: 'append', step: 5 },
          { from: 'log', to: 'guard', label: 'stream', style: 'async', step: 6 },
          { from: 'guard', to: 'config', label: 'auto-stop', step: 6 },
          { from: 'log', to: 'wh', label: 'first exposures', style: 'async', step: 7 },
          { from: 'stats', to: 'wh', label: 'join metrics', style: 'read', step: 8 },
        ],
      },
      flow: [
        { title: 'Define or change an experiment', detail: 'A team defines layer, variants and split, traffic percentage, targeting, primary and guardrail metrics. The console shows a power estimate and refuses to start without a primary metric. Each change creates a new immutable config version.' },
        { title: 'Publish a snapshot', detail: 'The config service compiles active experiments into a snapshot per platform (server, web, mobile) and publishes it to the CDN under a version, plus a small "latest version" pointer.' },
        { title: 'SDKs fetch config', detail: 'Server SDKs poll the pointer (cached at the CDN for at most 15 s) every 30 s and download new snapshots; mobile apps fetch at launch and every minute while in the foreground, so a change reaches active clients within the 1-minute target. If fetching fails, SDKs keep the last good snapshot (and fall back to a baked-in default that means "control" for everything).' },
        { title: 'Assign locally and log exposure', detail: 'For a layer, bucket = hash(layer salt, unit ID) mod 10,000 chooses which experiment (if any) owns the unit; within it, hash(experiment salt, unit ID) mod 10,000 below traffic% decides inclusion, and a separate hash(experiment salt, "variant", unit ID) mod 10,000 against the fixed split decides the variant. Because the variant hash does not depend on the traffic percentage, a ramp only adds units and never moves an included unit to another variant. Targeting is evaluated on request attributes. The SDK logs an exposure (unit, experiment, variant, config version, timestamp) only when the calling code actually reads the variant, deduplicated per process.' },
        { title: 'Collect exposures', detail: 'A collection endpoint appends exposures to a log partitioned by unit ID.' },
        { title: 'Guardrail monitoring', detail: 'A streaming job joins exposures with guardrail events (crashes, errors, latency) per variant in 5-minute windows and runs a sequential test whose error rate stays valid under repeated looks. A clear breach sets the variant to "stopped" in config, which reaches SDKs within a minute, and pages the owner.' },
        { title: 'Load first exposures', detail: 'A loader writes exposures to the warehouse and maintains a first-exposure table keyed by (experiment, unit) with the variant and time of the first exposure.' },
        { title: 'Daily analysis', detail: 'The analysis job joins first exposures with metric events after each unit\'s exposure time, aggregates per unit, then per variant (mean, variance; delta method for ratio metrics; optional pre-period covariate adjustment), computes intervals, and runs a sample ratio mismatch check before showing anything.' },
      ],
      components: [
        { name: 'Assignment', choice: 'Salted hashes of unit ID into 10,000 buckets (one for inclusion, an independent one for the variant), with layers for mutual exclusion', why: 'Deterministic and sticky with zero storage, independent across experiments with different salts, and evaluable in-process in nanoseconds.' },
        { name: 'Config delivery', choice: 'Versioned snapshots on a CDN, polled by SDKs, last-good fallback', why: 'Meets the one-minute propagation target and keeps assignment working when the config service is down.' },
        { name: 'Exposure logging', choice: 'Logged at the point of use, with config version', why: 'Analyzes only units who could have been affected, so effects are not diluted by people who never saw the change.' },
        { name: 'Analysis', choice: 'Per-unit aggregation then per-variant statistics with a sample ratio check', why: 'Units are the independent samples; event-level statistics overstate confidence. A ratio mismatch signals broken assignment or logging, and results are hidden until it is explained.' },
        { name: 'Guardrails', choice: 'Sequential testing on streaming guardrail metrics with an automatic kill switch', why: 'Checking every 5 minutes with a plain fixed-sample test would trigger false stops; a sequential test controls that while still catching real harm fast.' },
      ],
      failures: [
        { scenario: 'SDK reads a variant and the process crashes before the exposure is flushed (partial failure)', response: 'That exposure is lost, so the unit may be missing from the analysis even though it saw the variant. SDKs flush small batches every few seconds and on shutdown. Because loss is roughly random across variants, it costs power, not bias; the sample ratio check catches it if one variant loses more.' },
        { scenario: 'Config service down', response: 'SDKs keep their last snapshot, so assignments stay stable. Only changes are delayed; a stuck kill switch is the real risk, so guardrail stops are also pushed as a tiny override file on the CDN.' },
        { scenario: 'Exposure volume spike from a buggy loop that logs on every render (overload)', response: 'SDKs deduplicate exposures per (unit, experiment) per process, collectors rate-limit per client, and the log absorbs bursts. The warehouse first-exposure table is unaffected by duplicates.' },
        { scenario: 'Sample ratio mismatch (for example 50.8% vs 49.2% on millions of users)', response: 'Results are hidden and the team sees a diagnosis checklist: targeting evaluated after assignment, a variant that crashes before logging, bot filtering that differs by variant.' },
      ],
      winsWhen: 'Decision volume is high, experiments are many and overlapping, and you need assignment that never depends on a network call.',
      costs: 'Hash-based assignment cannot easily force specific users into a variant (needs an override list) and makes changing split ratios mid-test disruptive. Logging at the point of use requires discipline in product code.',
    },
    {
      id: 'central-assignment-service',
      name: 'Central assignment service with stored assignments',
      stance: 'alternative',
      summary: 'Apps call an assignment service that looks up or creates a stored assignment per (unit, experiment) and returns variants.',
      flow: [
        { title: 'Request variants', detail: 'Each request calls the service with unit ID and context; it reads stored assignments or creates them randomly and stores them.' },
        { title: 'Log at the service', detail: 'The service records assignments as they are created.' },
      ],
      components: [
        { name: 'Assignment store', choice: 'Key-value store keyed by (unit, experiment)', why: 'Arbitrary allocation, easy overrides, and exact control over who is in what.' },
      ],
      failures: [
        { scenario: 'Service slow or down', response: 'Every product request is affected unless callers default to control, which silently corrupts experiments.' },
        { scenario: '10M decisions per second', response: 'Requires a large, latency-critical fleet and store for what a hash computes for free.' },
      ],
      winsWhen: 'Volume is low, or assignments must follow rules a hash cannot express (balancing on many covariates, hand-picked cohorts).',
      costs: 'A network call and a storage lookup on the hot path, a new critical dependency, and billions of stored rows.',
    },
  ],
  followUpNotes: [
    'Hash (salt, unit ID) into buckets; same input always gives the same variant, so nothing is stored. Different salts make experiments statistically independent, which is fine for overlapping tests. Experiments that could interact (two checkout changes) go in the same layer, where a layer-level hash gives each a disjoint bucket range.',
    'With inclusion based on bucket < traffic% and the variant chosen by an independent hash, ramping 10% to 50% adds new units and keeps existing ones in their variant. (If the variant were carved out of the same inclusion range, the ranges would shift on a ramp and move people.) Changing the treatment/control split itself would move people, so avoid it. Analyze per stable period or weight by period, because units joining later have less exposure time and possibly different behaviour.',
    'Logging at decision time includes users who never saw the change (the code path was never rendered), which dilutes the effect towards zero. Log at the point of use. A sample ratio mismatch check (observed split vs configured split, chi-square) is the standard alarm for broken assignment or logging.',
    'A streaming job compares crash rate per variant in short windows using a sequential test that stays valid when checked every few minutes, and only acts on a clear breach with a minimum sample. The stop goes through config (and a CDN override) to reach SDKs within a minute. A plain significance test checked repeatedly would stop healthy experiments on noise.',
    'Choose the unit per experiment. For experiments on logged-out surfaces, keep using the device ID after login so the variant does not change. For logged-in experiments, the user ID decides from login on, and the earlier device-level exposure is analyzed separately or the unit is excluded. Strong answers say the identity choice is part of the experiment definition.',
  ],
  pitfalls: [
    'Calling a remote service for every variant decision and defaulting to control on timeout, which biases results whenever the service is slow.',
    'Computing statistics over events instead of users, which treats a heavy user\'s 500 page views as 500 independent samples.',
    'Checking results daily and stopping as soon as p < 0.05, which inflates false positives (peeking).',
    'Using random() at request time and storing nothing, so users flip between variants.',
  ],
};

export default approach;
