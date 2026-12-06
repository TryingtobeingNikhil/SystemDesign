import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'case-study-dynamo-paper',
  title: 'Case study: reading the Dynamo paper',
  summary: 'A learner\u2019s reading of Amazon\u2019s 2007 Dynamo paper: consistent hashing with virtual nodes, sloppy quorums and hinted handoff, vector clocks, Merkle-tree repair and gossip, and what to sketch from it.',
  kind: 'case-study',
  minutes: 12,
  published: '2026-12-06',
  skills: ['Replication & consensus', 'Sharding & partitioning', 'Consistency models', 'Failure detection'],
  practice: ['key-value-store', 'database-control-plane', 'cluster-health-monitoring'],
  furtherReading: [
    { title: 'Dynamo: Amazon\u2019s Highly Available Key-value Store', publisher: 'DeCandia et al. (SOSP 2007), hosted on All Things Distributed', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', note: 'The primary source; Table 1 maps each problem to its technique and is the best single page to study before sketching.' },
    { title: 'Amazon\u2019s Dynamo', publisher: 'Werner Vogels, All Things Distributed', url: 'https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html', note: 'Amazon\u2019s CTO introduces the paper and the reasons it was published, a short framing before the full read.' },
    { title: 'Amazon DynamoDB: A Scalable, Predictably Performant, and Fully Managed NoSQL Database Service', publisher: 'Elhemali et al. (USENIX ATC 2022)', url: 'https://www.usenix.org/conference/atc22/presentation/elhemali', note: 'Describes the later managed service, which keeps some Dynamo ideas but replicates each partition with Multi-Paxos; read it to avoid treating the two systems as one.' },
  ],
};

export default function Article() {
  return <>
    <p>If you sketch a <Q slug="key-value-store">key-value store</Q> in an interview, you will probably end up drawing pieces of Dynamo whether you know it or not: a hash ring, replicas on the next few nodes, read and write quorums. The paper is worth reading in full because it shows those pieces as answers to specific problems, and because it is candid about the costs.</p>
    <p>This is a learner&apos;s summary in my own words. Sections marked <strong>What the paper reports</strong> describe the 2007 paper&apos;s claims. Sections marked <strong>Commentary</strong> are my reading of what matters for design practice. One clarification up front: Dynamo, the internal system in this paper, is not the same as DynamoDB, the later public service. The 2022 DynamoDB paper (in further reading) describes a different replication design.</p>

    <h2>What the paper reports: the requirements</h2>
    <p>Dynamo was built for internal services that need a simple primary-key interface and must keep accepting writes during failures. The running example is the shopping cart: a customer should be able to add an item even if disks are failing, network links are flapping or a data center is offline. The paper describes performance targets in terms of the 99.9th percentile, with an example service requirement of responding within 300 ms for 99.9% of requests at peak load.</p>
    <p>From that, the authors choose availability over strong consistency. Dynamo is &quot;always writeable&quot;: conflicting versions of an item may exist, and conflicts are resolved when the item is read, often by the application, rather than by rejecting writes.</p>

    <h2>What the paper reports: the techniques</h2>
    <h3>Partitioning: consistent hashing with virtual nodes</h3>
    <p>Keys are hashed (MD5) onto a ring. Each physical node owns multiple positions on the ring, called virtual nodes or tokens. A key is stored on the first node clockwise from its hash and replicated to the next N-1 distinct physical nodes; that list is the key&apos;s <em>preference list</em>. Virtual nodes spread load more evenly, let a recovering or new node take a little load from many others, and let more capable machines take more tokens.</p>
    <p>A later section is especially useful: the team compares three token strategies and reports moving from random tokens to a scheme with a fixed number of equal-sized partitions, each node holding an equal share. The reported benefits are better load balance, far smaller membership metadata to gossip, and simpler bootstrapping and archival, because a partition can be moved as a file. The cost is that membership changes need coordination.</p>
    <h3>Replication and sloppy quorums</h3>
    <p>Each operation involves N replicas. A write succeeds once W replicas acknowledge; a read returns once R replicas answer. The paper notes that R plus W greater than N gives quorum-like behavior, and reports (3, 2, 2) as a common configuration. Any node can coordinate a request; a client can also route directly to a coordinator using a membership-aware library.</p>
    <p>Crucially, the quorum is <em>sloppy</em>: operations use the first N <em>healthy</em> nodes from the preference list. If one intended replica is down, the next node on the ring takes the write instead.</p>
    <h3>Hinted handoff</h3>
    <p>A node that accepts a write on behalf of an unreachable replica stores it with a hint naming the intended owner, in a separate local store. When the owner comes back, the substitute delivers the data and can delete its copy. The paper notes this works best when membership churn is low and outages are short.</p>
    <h3>Versioning with vector clocks</h3>
    <p>Each version of an object carries a vector clock: a list of (node, counter) pairs. If one version&apos;s clock descends from another&apos;s, the older one can be discarded. If neither descends from the other, they are concurrent, and a read returns both to the client. For the shopping cart, the application merges carts, which the paper admits means deleted items can reappear. Clocks are truncated once they exceed a size threshold (the paper gives 10 pairs as an example), accepting a small risk of misjudging ancestry.</p>
    <p>The paper reports how often this matters: over 24 hours of shopping cart traffic, 99.94% of requests saw exactly one version. It attributes most divergence to many concurrent writers (often automated clients) rather than to failures.</p>
    <h3>Anti-entropy with Merkle trees</h3>
    <p>To repair replicas that drift, for example after a hinted replica is lost, nodes compare Merkle trees: hash trees whose leaves are hashes of keys. Each node keeps one tree per key range it hosts. Two nodes compare roots; if they match, the range is in sync. If not, they descend only into differing branches, so the data exchanged is proportional to the differences, not the data set. The paper notes the weakness: when ranges change on joins and leaves, trees must be recomputed, which the fixed-partition scheme mitigates.</p>
    <h3>Membership and failure detection by gossip</h3>
    <p>Nodes are added and removed by an administrator, explicitly, because the authors observed that most outages are transient and should not trigger rebalancing. Membership changes propagate by gossip: each node contacts a random peer about once per second and they reconcile histories. Some nodes act as seeds to prevent the ring from splitting into disjoint views. Failure detection is local: a node treats a peer as unavailable if it stops responding, and routes around it.</p>
    <h3>Other reported details</h3>
    <p>The storage engine on each node is pluggable (the paper mentions Berkeley DB and MySQL). During reads, a coordinator that sees stale replicas writes back the latest version (read repair). Some services used an in-memory write buffer to cut tail latency, with one replica doing a durable write to limit the durability risk.</p>

    <Diagram figure="FIG. 1" spec={{
      caption: 'A Dynamo-style write: the coordinator sends to the first N healthy nodes on the preference list, a substitute holds a hinted replica while one owner is down, and gossip plus Merkle repair keep replicas converging.',
      nodes: [
        { id: 'client', label: 'Client', kind: 'client', col: 0, row: 1 },
        { id: 'coord', label: 'Coordinator', kind: 'service', col: 1, row: 1, accent: true, note: 'N=3, W=2' },
        { id: 'a', label: 'Node A', kind: 'store', col: 3, row: 0 },
        { id: 'b', label: 'Node B (down)', kind: 'store', col: 3, row: 2 },
        { id: 'c', label: 'Node C', kind: 'store', col: 4, row: 1 },
        { id: 'd', label: 'Node D', kind: 'store', col: 3, row: 4, accent: true, note: 'hint: for B' },
        { id: 'n', label: 'next healthy node', kind: 'note', col: 1, row: 3 },
      ],
      edges: [
        { from: 'client', to: 'coord', label: 'put(key, ctx)', step: 1 },
        { from: 'coord', to: 'a', label: 'replica 1', step: 2 },
        { from: 'coord', to: 'c', label: 'replica 2', step: 2 },
        { from: 'coord', to: 'd', label: 'replica 3', step: 2, bend: 0.2 },
        { from: 'd', to: 'b', label: 'handoff later', style: 'async', step: 3 },
        { from: 'a', to: 'c', label: 'Merkle sync', style: 'async', step: 4 },
      ],
    }} />

    <h2>Commentary: what to take into your own sketches</h2>
    <p><strong>Each technique answers a named failure.</strong> The paper&apos;s summary table pairs problems with techniques: partitioning with consistent hashing, write availability with vector clocks, temporary failures with sloppy quorum and hinted handoff, permanent failures with Merkle trees, membership with gossip. That pairing is the best way to study it. In an interview, introduce a mechanism only after naming the failure it handles.</p>
    <p><strong>The real decision is the conflict policy.</strong> Accepting writes during a partition means two versions can exist. Someone has to merge them. Vector clocks only tell you that a conflict happened; they do not resolve it. A cart can union items. A bank balance cannot. If you propose a Dynamo-style store, say which data tolerates merges and which needs a single leader. <ArticleLink slug="consistency-and-idempotency">Consistency and idempotency</ArticleLink> is the companion read.</p>
    <p><strong>Sloppy quorums weaken the quorum guarantee.</strong> With strict quorums, R plus W greater than N means a read overlaps the latest write. With sloppy quorums, the W writes may land on substitutes outside the usual preference list, so a read of the usual owners can miss them until handoff completes. This is a deliberate trade for availability, and it is a good follow-up answer to have ready.</p>
    <p><strong>The partitioning lesson is operational.</strong> The move to fixed, equal-sized partitions is the part most worth remembering. It mirrors the fixed-partition approach in <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>: moving whole partitions is easier to reason about, back up and repair than moving arbitrary key ranges.</p>
    <p><strong>Explicit membership is a control-plane choice.</strong> Dynamo separates &quot;this node is unreachable right now&quot; (local, fast, routed around) from &quot;this node has left&quot; (an operator decision). That distinction is the heart of the <Q slug="database-control-plane">database control plane</Q> question, and it maps to <Q slug="cluster-health-monitoring">cluster health monitoring</Q>, where a flapping node should page someone without triggering a data migration.</p>

    <Compare headers={['Choice', 'Dynamo-style (leaderless, sloppy quorum)', 'Leader per partition (consensus replicated)']} rows={[
      ['Writes during a partition', 'Accepted on any reachable nodes; conflicts possible.', 'Only the side with the leader and a majority accepts writes.'],
      ['Conflict handling', 'Vector clocks detect; client or application merges.', 'No conflicts for single-key writes; one order is decided.'],
      ['Read your writes', 'Not guaranteed with sloppy quorums until repair.', 'Reads from the leader see the latest committed write.'],
      ['Good fit', 'Carts, session state, preferences: mergeable data where availability wins.', 'Balances, inventory, metadata where one answer must win.'],
    ]} />

    <h2>Commentary: what to sketch</h2>
    <p>For the key-value store question, draw the ring with virtual nodes and a preference list of three, then walk a put and a get with N, R and W. Then take one node down and show hinted handoff. Finally show a concurrent write producing two versions and say who merges them. That four-step sketch covers most follow-ups an interviewer will try.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Draw a ring with five physical nodes and three tokens each. Place one key and write out its preference list for N = 3. With R = 2 and W = 2, walk through a write while the second node in the list is unreachable. Where does the third copy go, and what does a read of the original three owners return one second later?</p>
      <p>Then two phones add different items to the same cart during a partition. Write down the two vector clocks, show why neither descends from the other, and write the merge rule. What happens to an item one phone removed?</p>
    </Callout>

    <Takeaways items={[
      'Dynamo chooses write availability over consistency; every mechanism follows from that choice.',
      'Learn it as pairs: consistent hashing for placement, sloppy quorum and hinted handoff for temporary failures, Merkle trees for permanent drift, gossip for membership.',
      'Vector clocks detect conflicts; your application still has to define the merge, so only use this model for mergeable data.',
      'Sloppy quorums can miss recent writes until handoff completes; be ready to explain that trade.',
      'The paper\u2019s move to fixed, equal-sized partitions and explicit membership is the operational lesson most worth carrying over.',
    ]} />
  </>;
}
