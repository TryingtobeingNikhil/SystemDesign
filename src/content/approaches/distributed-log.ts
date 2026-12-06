import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'distributed-log',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed throughput, retention and partition sizing; checked ISR, high watermark and epoch fencing. Raised broker count for real headroom, fixed the old-leader truncation rule (truncate to where the new leader says its epoch ended), and explained why an isolated leader cannot shrink the ISR to itself.' },
  framing: 'The core idea is that a partition is an append-only file with a single writer, and everything else follows from protecting that property: who the writer is (leader election with epochs), when a write counts (replicated to the in-sync set), and where each reader is (an offset the reader owns). The question tests whether you can explain ordering, durability and failover precisely, and whether you accept per-partition ordering instead of reaching for a global order.',
  assumptions: [
    'Peak write is about 300 MB/s (300,000 records x 1 KB); reads are about 3x that because three groups read everything.',
    'Ordering is needed per key (per account, per order), not across the whole topic.',
    'Consumers can tolerate duplicates (at-least-once delivery) or deduplicate on a record ID; exactly-once is a follow-up, not the baseline.',
    'Brokers have local disks and a fast network in one region; a small consensus group is available for cluster metadata.',
  ],
  invariants: [
    'Each partition has at most one leader that can extend the committed log at a time, identified by a monotonically increasing leader epoch.',
    'A record is acknowledged with acks=all only after every replica in the in-sync set has it, and the in-sync set has at least 2 members.',
    'Consumers never see records above the high watermark, so they never read a record that a failover could erase.',
    'Within a partition, offsets are dense and increasing; records with the same key always go to the same partition while the partition count is unchanged.',
  ],
  estimates: [
    { quantity: 'Disk and network write load', value: '300 MB/s produced x 3 replicas ≈ 900 MB/s of disk writes, ≈ 600 MB/s of replication traffic, ≈ 900 MB/s of consumer egress', decision: 'Sequential appends, page cache reads and zero-copy sends to sockets. Spread leaders evenly so no broker carries more than its share.' },
    { quantity: 'Retained data', value: '300 MB/s x 86,400 s x 7 ≈ 180 TB, x 3 replicas ≈ 545 TB (peak rate used as an upper bound)', decision: 'Around 60 brokers with 12 TB each (about 30% headroom over 545 TB), or move closed segments to object storage and keep only recent segments on local disk.' },
    { quantity: 'Partitions per topic', value: 'If one consumer handles ~10 MB/s, a 300 MB/s topic needs at least 30 partitions', decision: 'Partition count caps consumer parallelism and is hard to change later (keys remap), so size it for expected peak, not today.' },
    { quantity: 'Failover window', value: 'Broker session timeout of ~6-10 s plus election', decision: 'Producers must buffer and retry for that long; the producer retry and idempotence design follows from this number.' },
  ],
  approaches: [
    {
      id: 'leader-isr-partitions',
      name: 'Partition leaders with in-sync replica acknowledgement',
      stance: 'recommended',
      summary: 'Each partition has one leader and two followers. Producers send batches to the leader; followers pull from it. A write commits when every in-sync replica has it (minimum two), which advances the high watermark that consumers read up to. A consensus-backed controller elects leaders from the in-sync set and bumps a leader epoch to fence old leaders. Consumer groups get partitions from a coordinator and commit offsets to an internal compacted topic.',
      sketch: {
        caption: 'A producer writes to the partition leader, followers pull and the leader acknowledges at the high watermark; consumers fetch up to that mark and commit offsets; the controller re-elects leaders with a new epoch.',
        nodes: [
          { id: 'prod', label: 'Producer', kind: 'client', col: 0, row: 1, note: 'key hash -> partition' },
          { id: 'leader', label: 'Partition leader', kind: 'store', col: 2, row: 1, accent: true, note: 'segments + index' },
          { id: 'f1', label: 'Follower', kind: 'store', col: 3, row: 0 },
          { id: 'f2', label: 'Follower', kind: 'store', col: 3, row: 2 },
          { id: 'ctrl', label: 'Controller', kind: 'service', col: 1, row: 3, accent: true, note: 'consensus metadata' },
          { id: 'cons', label: 'Consumer group', kind: 'worker', col: 5, row: 1 },
          { id: 'coord', label: 'Group coordinator', kind: 'service', col: 5, row: 3, note: 'offsets topic' },
        ],
        edges: [
          { from: 'prod', to: 'leader', label: 'produce batch', step: 1, bend: 0.8 },
          { from: 'f1', to: 'leader', label: 'fetch', style: 'async', step: 3 },
          { from: 'f2', to: 'leader', label: 'fetch', style: 'async', step: 3 },
          { from: 'leader', to: 'prod', label: 'ack at HW', step: 4, bend: 1.4 },
          { from: 'cons', to: 'leader', label: 'fetch up to HW', style: 'read', step: 5 },
          { from: 'cons', to: 'coord', label: 'commit offset', step: 6 },
          { from: 'ctrl', to: 'f2', label: 'elect, epoch+1', style: 'async', step: 7 },
        ],
      },
      flow: [
        { title: 'Producer sends a batch to the leader', detail: 'The client library hashes the key to a partition (or round-robins keyless records), batches records for a few milliseconds, compresses the batch, and sends it to that partition\'s leader with its producer ID, a per-partition sequence number and the leader epoch it knows.' },
        { title: 'Leader appends', detail: 'The leader rejects the batch if the epoch is stale or the sequence is a duplicate, otherwise assigns offsets and appends to the active segment file (written through the page cache). Segments roll every 1 GB or hour; each has a sparse offset index and a time index.' },
        { title: 'Followers pull', detail: 'Followers send fetch requests starting at their log end offset. A follower that has not caught up within a lag limit (for example 10 s) is removed from the in-sync set by the leader, recorded through the controller.' },
        { title: 'Commit and acknowledge', detail: 'When every in-sync replica has fetched past an offset, the leader advances the high watermark and acknowledges acks=all producers. If the in-sync set drops below 2, acks=all writes are rejected rather than accepted with weaker durability.' },
        { title: 'Consumers fetch', detail: 'Each group member fetches from its assigned partitions starting at the group\'s committed offset. The leader serves records only up to the high watermark, straight from the page cache to the socket for recent data.' },
        { title: 'Commit offsets', detail: 'After processing, a consumer commits (partition, offset, generation) to its group coordinator, which writes it to an internal compacted offsets topic. Commits from an old group generation are rejected, so a consumer that lost its partitions cannot overwrite the new owner\'s progress.' },
        { title: 'Failover', detail: 'The controller (a small consensus group holding metadata) notices the leader\'s session expired, picks a new leader from the in-sync set only, increments the leader epoch and publishes it. Replicas reject requests carrying older epochs; a returning old leader asks the new leader where its last epoch ended and truncates anything past that offset before rejoining as a follower.' },
      ],
      components: [
        { name: 'Storage layout', choice: 'Append-only segment files per partition with sparse offset and time indexes', why: 'Writes and catch-up reads are sequential; finding an offset or timestamp is a binary search over a small index; retention deletes whole segments.' },
        { name: 'Replication', choice: 'Leader-follower pull with a dynamic in-sync set and min in-sync = 2 of 3', why: 'Commits wait only for healthy replicas, so one slow disk does not stall the partition, while two copies always exist before an acknowledgement.' },
        { name: 'Metadata and election', choice: 'Consensus-backed controller with leader epochs', why: 'Exactly one place decides leadership, and the epoch number is a fencing token every broker checks.' },
        { name: 'Producer idempotence', choice: 'Producer ID plus per-partition sequence numbers checked by the leader', why: 'A retry after a lost acknowledgement does not duplicate the record in the log.' },
        { name: 'Consumer offsets', choice: 'Stored by the system in a compacted topic, keyed by (group, topic, partition)', why: 'Offsets are tiny, frequently updated and need the same durability as the log; compaction keeps only the latest value per key.' },
      ],
      failures: [
        { scenario: 'Leader replicates a batch and crashes before acknowledging (partial failure)', response: 'The producer times out and retries to the new leader. Because the batch reached the in-sync followers, the new leader already has it, and the producer ID and sequence number let it drop the duplicate.' },
        { scenario: 'Consumer processes records, then crashes before committing', response: 'The partition is reassigned and the new owner starts from the last committed offset, so it reprocesses those records. Delivery is at-least-once; downstream writes must be idempotent or keyed by record ID.' },
        { scenario: 'Old leader isolated by a network partition', response: 'The controller elects a new leader with a higher epoch. The old leader cannot shrink the in-sync set to itself, because membership changes must be recorded through the controller it cannot reach, so its high watermark cannot advance and acks=all writes to it fail. (Writes it accepted with acks=1 are lost, which is the stated cost of acks=1.) On reconnect it learns the new epoch, truncates uncommitted records and follows.' },
        { scenario: 'A slow consumer group rereads a week of data (overload)', response: 'Cold reads hit disk and evict hot pages that live consumers rely on. Per-client byte quotas throttle fetches, and moving old segments to object storage keeps catch-up traffic off broker disks.' },
        { scenario: 'Producers burst beyond broker capacity (overload)', response: 'Per-client produce quotas delay responses, which back-pressures client buffers; the client blocks or fails fast when its buffer is full rather than growing without bound.' },
      ],
      winsWhen: 'Ordering per key is enough, many independent consumers need to replay, and you want high throughput from sequential I/O.',
      costs: 'No order across partitions. Partition count is hard to change without remapping keys. Hot keys are bounded by one partition\'s throughput. With acks=1 or unclean elections enabled, acknowledged writes can be lost; with acks=all and min in-sync 2, a partition with only one healthy replica rejects writes.',
    },
    {
      id: 'global-order',
      name: 'Single totally ordered log',
      stance: 'alternative',
      summary: 'Put the whole topic in one partition (or stamp every record through one sequencer) so all consumers see the same global order.',
      flow: [
        { title: 'Every write goes through one leader', detail: 'One partition leader assigns a single increasing offset to every record in the topic.' },
        { title: 'Consumers read one stream', detail: 'All consumers see identical order. Parallelism inside a group is limited to one active reader unless consumers fan work out themselves.' },
      ],
      components: [
        { name: 'Sequencer', choice: 'One partition leader, replicated the same way', why: 'Total order with no merge logic in clients.' },
      ],
      failures: [
        { scenario: 'Throughput exceeds one broker', response: 'There is no horizontal fix without giving up the global order; the topic is capped at one machine\'s disk and network.' },
        { scenario: 'Leader failover', response: 'The whole topic pauses for the election window, not just a slice of keys.' },
      ],
      winsWhen: 'Write rate is small (a few MB/s), and a total order is genuinely needed, such as a metadata change log or a replicated state machine.',
      costs: 'Throughput and consumer parallelism of a single partition, and the whole topic shares one failure domain. At 300 MB/s this does not fit.',
    },
    {
      id: 'majority-quorum',
      name: 'Majority quorum per partition',
      stance: 'alternative',
      summary: 'Run a consensus protocol per partition: a write commits when a majority of replicas (2 of 3) has it, regardless of which ones.',
      flow: [
        { title: 'Append to a majority', detail: 'The leader appends and commits once any majority acknowledges; elections pick the replica with the most up-to-date log.' },
        { title: 'Serve committed records', detail: 'Consumers read up to the commit index, as with the high watermark.' },
      ],
      components: [
        { name: 'Per-partition consensus', choice: 'Raft-like replication', why: 'Commits do not wait on the slowest replica and no separate in-sync bookkeeping is needed.' },
      ],
      failures: [
        { scenario: 'Two of three replicas down', response: 'The partition is unavailable for writes, which is the same durability stance as min in-sync 2.' },
      ],
      winsWhen: 'You want latency insensitive to one slow replica and a well-understood correctness proof per partition.',
      costs: 'Tolerating f failures needs 2f+1 replicas. Thousands of independent consensus groups add heartbeat and election overhead that a single controller with in-sync sets avoids.',
    },
  ],
  followUpNotes: [
    'The new owner resumes from the last committed offset and reprocesses everything after it, so delivery is at-least-once. Downstream must be idempotent (upsert by record ID, or store the processed offset in the same transaction as the side effect). Strong answers mention that committing before processing flips this to at-most-once.',
    'All of that key\'s records land in one partition, so its throughput is capped by one leader and one consumer. Options: check whether order is needed per account or only per sub-entity (order, card) and key by that; process the partition with internal parallelism by sub-key while committing only contiguous completed offsets; give that partition\'s leader a dedicated broker. Increasing partitions alone does not help a single key.',
    'The write is acknowledged only after all in-sync replicas (at least 2) have it, the controller elects the new leader only from that set, and unclean election is disabled. With acks=1 the leader acknowledges after its own write, so this exact crash loses the record; acks=all costs a replication round trip in latency and refuses writes when fewer than 2 replicas are in sync.',
    'The controller bumps the leader epoch on election; brokers and followers reject requests with an older epoch. The old leader cannot commit because its followers moved on, so acks=all writes to it fail and producers refresh metadata. When it rejoins, it truncates to the offset where the new leader says its last epoch ended. The controller itself is a consensus group, so there is one source of truth for epochs.',
    'A single partition or sequencer caps throughput at one machine and makes the whole topic one failure domain. Offer per-key order (usually what is actually needed), or event timestamps plus a consumer-side merge with a watermark if a roughly global order for analytics is enough. Global order wins only at low volume.',
  ],
  pitfalls: [
    'Promising exactly-once delivery without explaining idempotent producers plus transactional or idempotent consumer side effects.',
    'Letting consumers read past the high watermark, then losing records they already acted on during failover.',
    'Tracking per-message acknowledgement state in the broker, which turns a log into a queue and destroys sequential reads.',
    'Choosing partition count from today\'s traffic and later discovering that adding partitions breaks key ordering for existing keys.',
  ],
};

export default approach;
