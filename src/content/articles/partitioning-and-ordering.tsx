import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'partitioning-and-ordering',
  title: 'Partitioning and ordering: choosing keys you can live with',
  summary: 'How a partition key decides where data lives, what stays in order and what melts under load: hash vs range, hot partitions, rebalancing with consistent hashing or fixed partitions, and per-entity sequence numbers.',
  kind: 'pattern',
  minutes: 11,
  published: '2026-12-06',
  skills: ['Sharding & partitioning', 'Hot keys', 'Message queues', 'Stream processing', 'Consistency models'],
  practice: ['distributed-log', 'key-value-store', 'chat-app', 'message-queue', 'stock-price-feed', 'wire-transfer-api'],
  furtherReading: [
    { title: 'Consistent Hashing and Random Trees', publisher: 'Karger et al., STOC 1997 (course mirror, Princeton)', url: 'https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf', note: 'The original consistent hashing paper; skim the introduction and the ring construction to see why adding a cache moves only a small share of keys.' },
    { title: 'Apache Kafka documentation: introduction and design', publisher: 'Apache Software Foundation', url: 'https://kafka.apache.org/documentation/', note: 'The clearest primary description of ordering per partition, keyed producers and consumer groups, which is the model most interview logs and queues borrow.' },
    { title: 'Best practices for designing and using partition keys effectively', publisher: 'Amazon DynamoDB documentation', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html', note: 'Practical guidance on key cardinality and uneven access, written by the team that has to absorb hot partitions in production.' },
    { title: 'Using write sharding to distribute workloads evenly', publisher: 'Amazon DynamoDB documentation', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html', note: 'A short, concrete treatment of adding a suffix to a hot key and the read-side cost that follows.' },
  ],
};

export default function Article() {
  return <>
    <p>Once data or traffic outgrows one machine, you split it, and the split is decided by a <strong>partition key</strong>. That one choice settles three things at once: which machine stores a record, which operations can happen on one machine (transactions, ordering, joins), and which operations must fan out to every machine. Choose well and the system scales by adding boxes. Choose badly and one box runs hot while the rest idle, or a simple query becomes a scatter-gather across 200 nodes.</p>

    <h2>What a good key looks like</h2>
    <p>Test a candidate key against the access patterns, not the data model. Ask three questions:</p>
    <ol>
      <li><strong>Do the hot queries hit one partition?</strong> In <Q slug="chat-app">a chat app</Q>, &quot;load the last 50 messages of conversation X&quot; is the dominant read. Keying messages by conversation ID answers it from one partition. Keying by message ID scatters it.</li>
      <li><strong>Is load spread evenly?</strong> You want high cardinality (millions of distinct values, not 50 countries) and no single value carrying a large share of traffic.</li>
      <li><strong>What must happen atomically or in order?</strong> Anything that must be ordered or transactional should share a key. In a <Q slug="wire-transfer-api">wire transfer API</Q>, the balance updates for one account need ordering, so the account ID is a natural key. A transfer between two accounts then crosses partitions, which is a design decision you should name, not discover.</li>
    </ol>
    <p>These pull against each other. A key fine enough to spread load (user ID) may split things you wanted together (a group conversation). Say which pattern you optimized and what the others cost.</p>

    <h2>Hash or range</h2>
    <p><strong>Hash partitioning</strong> runs the key through a hash and assigns ranges of hash values to partitions. Load spreads evenly, and point lookups go straight to one partition, but range scans across keys are gone: users 1000 to 2000 live everywhere.</p>
    <p><strong>Range partitioning</strong> keeps keys sorted and gives each partition a contiguous slice. Scans are cheap, which is why time-series and ordered indexes like it. The classic failure is a monotonically increasing key such as a timestamp or an auto-increment ID: every new write lands in the last range, so one partition takes all the writes. The common fix is a compound key, for example <code>(sensor_id, time)</code>, which spreads writes by sensor and keeps each sensor&apos;s history in order.</p>

    <h2>Hot partitions</h2>
    <p>Even with a good key, real traffic is skewed. Put numbers on it. Suppose 1 million writes per second across 200 partitions, and each partition handles 10,000 per second comfortably. Average load is 5,000, so you have headroom. Now one key (a celebrity, a trending stock ticker in a <Q slug="stock-price-feed">price feed</Q>) takes 3% of traffic: 30,000 writes per second on one partition. No amount of adding nodes helps, because a key cannot be split by the placement scheme alone.</p>
    <p>Your options, roughly in order of cost:</p>
    <ul>
      <li><strong>Absorb reads with caching.</strong> If the heat is reads, replicate or cache the hot key. <ArticleLink slug="caching-and-hot-keys">Caching and hot keys</ArticleLink> covers this side.</li>
      <li><strong>Batch writes before they reach the partition.</strong> Aggregate increments for a second and send one write. See <ArticleLink slug="counting-at-scale">counting at scale</ArticleLink>.</li>
      <li><strong>Salt the key.</strong> Write to <code>key#0</code> through <code>key#9</code> chosen at random, and read all ten and merge. Write load drops tenfold; every read now costs ten lookups, and any ordering across the salted pieces is lost.</li>
      <li><strong>Give the key its own partition</strong> or its own pipeline, if a handful of keys are known in advance.</li>
    </ul>

    <h2>Rebalancing without moving everything</h2>
    <p>Partitions must move when nodes join or leave. The naive scheme, <code>hash(key) mod N</code>, is a trap: changing N from 10 to 11 remaps about 10 of every 11 keys. At 20 TB that is a migration, not a scale-up.</p>
    <h3>Consistent hashing and virtual nodes</h3>
    <p>Place nodes at points on a hash ring and give each key to the next node clockwise. Adding a node takes over only the arc before it, so about 1/N of keys move. With one point per node, arcs vary wildly in size and a new node relieves only one neighbor. <strong>Virtual nodes</strong> fix both: each physical node owns many points (say 100 to 256), so load averages out, a new node takes a little from everyone, and a bigger machine can simply own more points. <ArticleLink slug="case-study-dynamo-paper">The Dynamo case study</ArticleLink> shows a production system that evolved its token scheme for exactly these reasons.</p>
    <h3>Fixed partitions mapped to nodes</h3>
    <p>The alternative many systems prefer operationally: create a fixed number of partitions up front, well above the node count (for example 4,096 partitions for 40 nodes), and keep a small map from partition to node. Keys never change partition; only partitions move, as whole units. Moving a partition is a file copy plus a map update, and the map is small enough to store in a coordination service and cache everywhere. The cost is choosing the count early. Too few and you cannot spread past that many nodes; too many and per-partition overhead adds up. Splitting partitions later is possible but is a real project.</p>
    <Compare rows={[
      ['hash mod N', 'Node count never changes, or data is a rebuildable cache.', 'Almost every key moves on resize.'],
      ['Consistent hashing with virtual nodes', 'Membership changes often and you want no central map.', 'More complex routing and repair; ranges shift on every join, so per-range state (indexes, checksums) must be rebuilt.'],
      ['Fixed partitions plus a partition map', 'You want predictable moves, simple backups per partition and an explicit control plane.', 'Partition count is a long-term commitment; the map needs a reliable owner.'],
      ['Range partitions with splits', 'Range scans matter and key distribution is unknown in advance.', 'Sequential keys create a hot tail; split and merge logic needs care.'],
    ]} />
    <p>The partition map is a classic control-plane job. If you are sketching the <Q slug="key-value-store">key-value store</Q>, decide early who owns it.</p>

    <h2>Ordering: per partition is cheap, global is expensive</h2>
    <p>Inside one partition, ordering is nearly free. One leader appends records and assigns increasing offsets; consumers read in offset order. That is the core of a <Q slug="distributed-log">distributed log</Q>.</p>
    <Diagram figure="FIG. 1" spec={{
      caption: 'Producers route each record by hash of its key, so all records for one key land in one partition and are consumed in order by a single consumer.',
      nodes: [
        { id: 'prod', label: 'Producers', kind: 'client', col: 0, row: 1 },
        { id: 'router', label: 'Key router', kind: 'service', col: 1, row: 1, accent: true, note: 'hash(key) → p' },
        { id: 'p0', label: 'Partition 0', kind: 'queue', col: 2, row: 0 },
        { id: 'p1', label: 'Partition 1', kind: 'queue', col: 2, row: 1, accent: true },
        { id: 'p2', label: 'Partition 2', kind: 'queue', col: 2, row: 2 },
        { id: 'c0', label: 'Consumer A', kind: 'worker', col: 4, row: 0 },
        { id: 'c1', label: 'Consumer B', kind: 'worker', col: 4, row: 2 },
        { id: 'n', label: 'order per key', kind: 'note', col: 3, row: 3 },
      ],
      edges: [
        { from: 'prod', to: 'router', label: 'record + key', step: 1 },
        { from: 'router', to: 'p0', step: 2 },
        { from: 'router', to: 'p1', label: 'key = conv 42', step: 2 },
        { from: 'router', to: 'p2', step: 2 },
        { from: 'p0', to: 'c0', label: 'in offset order', style: 'async', step: 3 },
        { from: 'p1', to: 'c0', style: 'async', step: 3 },
        { from: 'p2', to: 'c1', style: 'async', step: 3 },
      ],
    }} />
    <p>Global ordering, a single total order across everything, means every write passes through one sequencer or one consensus group. Throughput is capped by that single point, and if writers are in several regions, every write pays a cross-region round trip (often 60 to 150 ms). Ask whether the product needs it. Usually the real requirement is narrower:</p>
    <ul>
      <li>Messages in one conversation appear in the same order for everyone.</li>
      <li>Updates to one account are applied in order.</li>
      <li>Price ticks for one symbol never go backwards.</li>
    </ul>
    <p>Each of these is ordering <em>per entity</em>, which per-partition ordering gives you if the entity ID is the key. Messages in two different conversations have no meaningful order relative to each other, and paying for one is waste.</p>

    <h3>How per-partition order quietly breaks</h3>
    <ul>
      <li><strong>Changing the partition count</strong> remaps keys. Records for conversation 42 written before the change sit in partition 1; new ones go to partition 5. A consumer can see new before old. Pick a generous count up front, or drain and cut over deliberately.</li>
      <li><strong>Producer retries.</strong> If record 1 times out and is retried after record 2 succeeded, the log holds 2 then 1. Limit in-flight requests per key, or use idempotent producers with sequence checks.</li>
      <li><strong>Parallelism inside a consumer.</strong> A consumer that hands records from one partition to a thread pool has thrown the order away. Parallelize across keys, not within one.</li>
      <li><strong>Consumer rebalances.</strong> When partition ownership moves between consumers, the old owner may still be processing. Commit offsets after processing, and make handlers idempotent, because some records will be seen twice. See <ArticleLink slug="queues-retries-dead-letters">queues, retries and dead letters</ArticleLink>.</li>
    </ul>
    <p>A <Q slug="message-queue">message queue</Q> with per-message acknowledgement and redelivery makes ordering harder still: a message that fails and is redelivered lands behind later ones. If order matters, you need per-key serial processing on top.</p>

    <h2>Sequence numbers per entity</h2>
    <p>Rather than trusting the transport, stamp order into the data. Give each entity its own counter: conversation 42 has messages 1, 2, 3 and so on. Assign the number where writes for that entity are already serialized, either the partition leader or a conditional write such as <code>insert seq = last_seq + 1 only if last_seq is still 41</code>.</p>
    <p>Per-entity sequence numbers pay for themselves several times:</p>
    <ul>
      <li>Clients sort by sequence, not arrival, so network reordering stops mattering.</li>
      <li>A client that sees 41 then 43 knows it missed 42 and can fetch it.</li>
      <li>A duplicate 42 is recognized and dropped, which makes delivery idempotent.</li>
      <li>Sync becomes &quot;give me everything after 41&quot;, a cheap range read on <code>(conversation_id, seq)</code>.</li>
    </ul>
    <p>Do not use wall-clock timestamps for this. Clocks on different servers drift by milliseconds or more, so two messages a few milliseconds apart can be stamped in the wrong order. Timestamps are fine for display; order comes from the sequence. <ArticleLink slug="consistency-and-idempotency">Consistency and idempotency</ArticleLink> covers the retry side of this.</p>

    <Callout title="Try it on paper" tone="try">
      <p>A chat service has 50 million conversations and 200,000 messages per second at peak. Pick a partition key and a partition count, and estimate per-partition load if one company-wide channel with 100,000 members produces 2% of all messages. Decide what you do about that channel.</p>
      <p>Then a year later you need to go from 256 to 1,024 partitions. Draw the migration so no client ever sees messages in one conversation out of order. Where do sequence numbers save you?</p>
    </Callout>

    <Takeaways items={[
      'Choose the partition key from the dominant queries and from what must be ordered or atomic, then name what crosses partitions.',
      'Estimate the hottest key, not just the average. A key carrying a few percent of traffic can exceed one partition no matter how many nodes you add.',
      'Avoid hash mod N. Use consistent hashing with virtual nodes, or a fixed partition count with an explicit map, and say which.',
      'Ask for ordering per entity, not global ordering; key by that entity so one partition owns its order.',
      'Stamp per-entity sequence numbers so clients can sort, detect gaps and drop duplicates regardless of transport behavior.',
    ]} />
  </>;
}
