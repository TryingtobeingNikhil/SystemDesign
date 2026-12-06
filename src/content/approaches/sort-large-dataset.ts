import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'sort-large-dataset',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed per-resource times (object store ~34 min, shuffle ~7 min, NVMe ~11 min) and commit semantics. Fixed an invariant that contradicted the tie-breaker skew fix (records, not keys, map to exactly one partition) and noted that object-store traffic shares the NIC without changing the bottleneck.' },
  framing: 'This is an estimation question with a distributed-systems tail. A strong answer counts how many times each byte moves, finds the bottleneck resource, and then handles the three things that break a naive plan: skewed keys (bad partition boundaries), slow machines (stragglers), and failures partway through (what is persisted where).',
  assumptions: [
    'Records with equal keys may appear in any order relative to each other; only key order matters.',
    'Inputs are immutable during the job, so rerunning a task on the same input file produces the same output.',
    'Machines have enough local NVMe (about 8 TB each) to hold several copies of their 1 TB share.',
    'A single job coordinator is acceptable if its progress is checkpointed so it can restart.',
  ],
  invariants: [
    'Partition boundaries, on (key, input file id, offset), are fixed before any record is routed, so every record goes to exactly one partition and every rerun of a map task routes it the same way.',
    'Each output partition is committed exactly once: a rerun or a speculative copy can never add a second copy of a partition to the final output.',
    'Every key in partition i is less than or equal to every key in partition i+1.',
  ],
  estimates: [
    { quantity: 'Share per machine', value: '100 TB / 100 = 1 TB in and 1 TB out', decision: 'With 128 GB RAM, nothing fits in memory: each machine must do an external sort with sorted runs on local disk.' },
    { quantity: 'Object storage time', value: '1 TB read + 1 TB write at ~1 GB/s ≈ 34 min per machine', decision: 'This is the bottleneck. Overlap reading with partitioning and spilling, and merging with writing, so total runtime stays near 40 minutes and leaves the rest of the 2 hours for stragglers and failures.' },
    { quantity: 'Shuffle time', value: '~1 TB each way at ~2.5 GB/s usable ≈ 7 min', decision: 'The all-to-all shuffle fits comfortably. Even counting object-store traffic on the same link (about 2 TB inbound per machine at ~3 GB/s ≈ 11 min), the network is not the bottleneck, so it is worth persisting map output to local disk (an extra pass) to make reducer failures cheap.' },
    { quantity: 'Local disk traffic', value: '~4 TB per machine (map spill write and read, reduce run write and read) at ~6 GB/s ≈ 11 min', decision: 'NVMe absorbs the extra passes; no need for a single-pass design that would make failures expensive.' },
  ],
  approaches: [
    {
      id: 'sample-range-partition',
      name: 'Sample-based range partitioning with persisted map output',
      stance: 'recommended',
      summary: 'Sample keys to pick 1,000 range boundaries, then run a map phase that partitions and sorts each 10 GB input file into local spill files, a shuffle where reducers fetch their ranges, and a reduce phase that merges and writes one output file per range. Ten ranges per machine plus speculative execution handle stragglers, and atomic per-partition commits handle reruns.',
      sketch: {
        caption: 'A sampler picks range boundaries; mappers partition and sort input splits into local spill files; reducers fetch their ranges, merge, and write output that the coordinator commits per partition.',
        nodes: [
          { id: 'input', label: 'Input files', kind: 'blob', col: 0, row: 1, note: '10,000 × 10 GB' },
          { id: 'sampler', label: 'Sampler', kind: 'worker', col: 1, row: 0 },
          { id: 'coord', label: 'Coordinator', kind: 'service', col: 3, row: 0, accent: true, note: '1,000 ranges' },
          { id: 'mappers', label: 'Mappers', kind: 'worker', col: 1, row: 2, note: 'spill to NVMe' },
          { id: 'reducers', label: 'Reducers', kind: 'worker', col: 3, row: 2, accent: true, note: 'k-way merge' },
          { id: 'output', label: 'Sorted output', kind: 'blob', col: 4, row: 1, note: 'part-0000..0999' },
        ],
        edges: [
          { from: 'input', to: 'sampler', label: 'sample keys', style: 'read', step: 1 },
          { from: 'sampler', to: 'coord', label: 'quantiles', step: 2 },
          { from: 'coord', to: 'mappers', label: 'boundaries', step: 3 },
          { from: 'input', to: 'mappers', label: 'read splits', style: 'read', step: 3 },
          { from: 'mappers', to: 'reducers', label: 'shuffle fetch', step: 4 },
          { from: 'reducers', to: 'output', label: 'write temp', step: 5 },
          { from: 'coord', to: 'output', label: 'commit manifest', step: 6 },
        ],
      },
      flow: [
        { title: 'Sample the keys', detail: 'Read about 1,000 random records from each of 1,000 randomly chosen input files (about 1 million keys, a few seconds of I/O). Random sampling across files matters because input files may themselves be partially ordered.' },
        { title: 'Choose range boundaries', detail: 'Sort the sample and take 999 evenly spaced quantiles as boundaries for 1,000 partitions of about 100 GB each, ten per machine. Boundaries use the full 10-byte key (plus a tie-breaker, see failures), so a common prefix is split across many partitions.' },
        { title: 'Map: partition, sort, spill', detail: 'Each map task reads one 10 GB input file, looks up each record\'s partition by binary search over the boundaries, sorts records in memory by (partition, key), and writes one local spill file with 1,000 sorted segments and an index. About 100 map tasks per machine run in waves, overlapping object-store reads with sorting.' },
        { title: 'Shuffle', detail: 'Each reducer fetches its partitions\' segments from every mapper\'s local disk, starting as soon as map tasks finish. Incoming segments are merged in memory into ~8 GB sorted runs and spilled to the reducer\'s NVMe.' },
        { title: 'Reduce: merge and write', detail: 'When all segments for a partition have arrived, the reducer does a k-way merge (a min-heap over ~13 runs) and streams the result to object storage under a temporary name, with a checksum and record count.' },
        { title: 'Commit per partition', detail: 'The coordinator records partition i as committed with a create-if-absent entry in the job manifest pointing at that temp file. The first attempt to commit wins; later attempts are discarded. The job is done when all 1,000 entries exist and record counts add up to the input count.' },
      ],
      components: [
        { name: 'Partitioning', choice: 'Range partitioning from sampled quantiles, 1,000 partitions for 100 machines', why: 'Hash partitioning would balance load but destroy global order. Ten partitions per machine let fast machines take more and keep each retry small.' },
        { name: 'Map output', choice: 'Persisted to local NVMe with a per-partition index', why: 'A reducer failure then costs a refetch from mapper disks, not a reread of 100 TB from object storage.' },
        { name: 'Merge', choice: 'Two-level: in-memory merge into ~8 GB runs, then one k-way merge per partition', why: 'A partition receives about 10,000 small segments; merging them in one pass would need 10,000 open streams and tiny reads. Two levels keep reads large and fan-in small.' },
        { name: 'Coordinator', choice: 'Single job master with a checkpointed task table', why: 'Task assignment, speculation and commits need one decision maker; checkpointing completed tasks means a coordinator restart does not redo finished work.' },
        { name: 'Output commit', choice: 'Write to temp names, then a create-if-absent manifest entry per partition', why: 'Makes retries and speculative duplicates safe: only the committed attempt is visible to readers.' },
      ],
      failures: [
        { scenario: 'A machine dies after the shuffle is 80% done', response: 'Its ~100 completed map tasks lost their spill files, so they rerun on other machines (inputs are immutable, so outputs are identical); reducers refetch only the segments they had not yet pulled. Its 10 partitions are reassigned and those reducers refetch all their segments. Nothing committed is touched.' },
        { scenario: 'Ten machines run at half speed (stragglers)', response: 'With ten partitions per machine, the scheduler hands remaining partitions to faster machines. Near the end, any task running longer than about 1.5× the median gets a speculative backup on an idle machine; whichever commits first wins.' },
        { scenario: 'One key value is 5% of all records (5 TB)', response: 'No key-only boundary can split it, so one partition would be 50× normal size. Make boundaries on (key, input file id, offset) so the run of equal keys spans several partitions; key order still holds because equal keys may sit in adjacent files.' },
        { scenario: 'Object storage throttles at the start when 100 machines read at once', response: 'Ramp map concurrency, read many files in parallel with bounded outstanding requests, and retry with backoff; reads are idempotent. Spreading keys across prefixes avoids per-prefix throttling.' },
        { scenario: 'Coordinator crashes', response: 'Restart it from the checkpointed task table. Running tasks are re-registered when workers report in, or rerun; the manifest\'s create-if-absent commits make duplicate completions harmless.' },
      ],
      winsWhen: 'The data far exceeds cluster memory, output must be globally ordered across files, and the job must tolerate stragglers and failures within a fixed deadline.',
      costs: 'Several passes over local disk, a sampling step before any real work, and an all-to-all shuffle that needs good network bisection bandwidth. Sampling can still misjudge extreme skew, which needs the tie-breaker trick.',
    },
    {
      id: 'local-sort-merge',
      name: 'Sort locally, merge on read',
      stance: 'alternative',
      summary: 'Skip the shuffle: each machine externally sorts its own 1 TB into one sorted run, and consumers merge the 100 runs when they read. No sampling, no all-to-all network traffic.',
      flow: [
        { title: 'Local external sort', detail: 'Each machine reads its share, sorts 100 GB chunks in memory, spills, and merges into one sorted 1 TB file.' },
        { title: 'Merge at read time', detail: 'A consumer opens all 100 runs and merges them with a heap, producing a single sorted stream.' },
      ],
      components: [
        { name: 'Output layout', choice: '100 independently sorted runs plus min/max key metadata per run', why: 'Consumers that can merge many streams, or only need lookups with per-run binary search, get sorted access without a shuffle.' },
      ],
      failures: [
        { scenario: 'A consumer needs a single global order quickly', response: 'One merger producing 100 TB at ~1 GB/s would take about 28 hours. To parallelize, you must split the key space into ranges, which is the recommended design.' },
      ],
      winsWhen: 'Downstream jobs can consume many sorted runs directly (for example a merge-join that reads all runs in parallel), or the data is small enough that a single merge pass meets the deadline.',
      costs: 'No globally ordered file boundaries, every consumer pays the merge cost, and point lookups must search all 100 runs unless you add an index.',
    },
  ],
  followUpNotes: [
    'Count passes: object-store read, local spill write and read, network shuffle, reducer run write and read, object-store write. Then compute time per resource: object storage (~34 min) dominates, network (~7 min) and NVMe (~11 min) do not. Overlapping phases is what keeps the job under an hour.',
    'Sample keys across many files and choose boundaries by quantile on the full key, not by prefix; a dense prefix simply gets more boundaries. Strong answers mention oversampling and that 1,000 partitions on 100 machines smooth residual imbalance.',
    'More partitions than machines, so slow machines naturally take fewer; speculative backups for tasks well beyond the median runtime; and an atomic commit so whichever copy finishes first wins and the other is discarded.',
    'Map outputs on the dead machine rerun from immutable inputs; reducers refetch missing segments; its partitions are reassigned. Duplicates are avoided by writing to temp names and committing each partition once via create-if-absent in the manifest, then checking total record count.',
  ],
  pitfalls: [
    'Hash partitioning for balance and then discovering the output is not globally sorted.',
    'Choosing boundaries by evenly dividing the key space instead of sampling, which collapses under skew.',
    'Skipping the estimate and spending the interview on a design whose bottleneck is the network when it is actually object storage throughput.',
    'Letting retried or speculative tasks write directly to final output names, which produces duplicate or torn files.',
  ],
};

export default approach;
