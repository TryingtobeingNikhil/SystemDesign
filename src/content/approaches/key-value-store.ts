import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'key-value-store',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed all estimates (75 nodes, 1.3M replica ops/s, 150 nodes, 35 TB rebalance in ~5 h) and checked quorum and zone claims. Switched to dotted version vectors because per-coordinator vector increments would give two concurrent writes through one coordinator the same version and drop one; made the W ack explicitly wait for group-committed fsync.' },
  framing: 'This tests the core distributed-storage toolkit: how keys map to nodes (consistent hashing), how replicas agree enough (quorums and versioning), how the cluster knows who is alive (membership and failure detection), and how it heals (hinted handoff, read repair, anti-entropy). The availability requirement during a zone loss is the constraint that picks the design.',
  assumptions: [
    'The workloads (sessions, carts, preferences) prefer availability over linearizability: a briefly stale or conflicting value is acceptable if it is detected and resolvable.',
    'Single-key operations only, so no coordination across keys is needed.',
    'Clients can be given a version context with each read and send it back with the next write.',
    'Node failures are mostly transient (restarts, brief network blips); permanent loss is rarer and handled by an operator or automation within hours.',
  ],
  invariants: [
    'Every key has N = 3 replicas on three different zones whenever the cluster is healthy.',
    'An acknowledged write with W = 2 survives the loss of any one node, because at least two nodes durably logged it before the ack.',
    'Concurrent writes to the same key are never silently discarded under version-vector mode (dotted version vectors on each replica): a read returns all concurrent siblings until a client merges them.',
    'With strict (non-sloppy) quorums and R + W > N, a read sees the latest acknowledged write.',
  ],
  estimates: [
    { quantity: 'Raw storage with replication', value: '100 TB × 3 = 300 TB → ~75 nodes at 4 TB each', decision: 'Storage alone needs about 75 nodes; the zone-loss requirement decides the final count.' },
    { quantity: 'Replica operations at peak', value: '500k reads × R=2 + 100k writes × 3 ≈ 1.3M ops/s', decision: 'About 65 nodes at 20k ops/s each, but after losing a zone only two thirds remain. Provision ~150 nodes (50 per zone) so the surviving 100 run near 13k ops/s.' },
    { quantity: 'One hot key at 200k reads/s', value: '~130k reads/s on each of 2-3 replicas', decision: 'Far beyond one node\'s 20k budget, so replication alone cannot absorb hot keys. A coordinator-side cache or client cache is required.' },
    { quantity: 'Data moved when adding 20 nodes to 150', value: '~20/170 ≈ 12% of 300 TB ≈ 35 TB', decision: 'With virtual nodes each new node pulls ~1.75 TB from many peers in parallel; throttled to ~100 MB/s per node it takes about 5 hours, which is fine if streaming is rate-limited.' },
  ],
  approaches: [
    {
      id: 'leaderless-quorum',
      name: 'Leaderless replication with tunable quorums',
      stance: 'recommended',
      summary: 'Place keys on a consistent-hash ring with virtual nodes and a zone-aware preference list of three replicas. Any node can coordinate a request, waits for W of N replica acks (writes) or R of N replies (reads), and heals divergence with hinted handoff, read repair, and Merkle-tree anti-entropy. Version vectors expose concurrent writes as siblings.',
      sketch: {
        caption: 'A coordinator writes to three zone-separated replicas and acks after two; a write meant for a down replica is held as a hint by another node, and anti-entropy reconciles replicas in the background.',
        nodes: [
          { id: 'client', label: 'Client', kind: 'client', col: 0, row: 2, note: 'token-aware' },
          { id: 'coord', label: 'Coordinator node', kind: 'service', col: 2, row: 2, accent: true, note: 'any node' },
          { id: 'a', label: 'Replica A', kind: 'store', col: 4, row: 0, note: 'zone 1' },
          { id: 'b', label: 'Replica B', kind: 'store', col: 4, row: 2, note: 'zone 2' },
          { id: 'c', label: 'Replica C', kind: 'store', col: 4, row: 4, note: 'zone 3, down' },
          { id: 'd', label: 'Hint holder', kind: 'store', col: 2, row: 4, accent: true, note: 'next on ring' },
        ],
        edges: [
          { from: 'client', to: 'coord', label: 'put(k, v, ctx)', step: 1 },
          { from: 'coord', to: 'a', label: 'write', step: 2 },
          { from: 'coord', to: 'b', label: 'write', step: 2, bend: -0.9 },
          { from: 'coord', to: 'd', label: 'hint for C', step: 3 },
          { from: 'd', to: 'c', label: 'hand off later', style: 'async', step: 3 },
          { from: 'coord', to: 'b', label: 'read R=2', style: 'read', step: 4, bend: 1.2 },
          { from: 'b', to: 'c', label: 'Merkle sync', style: 'async', step: 5 },
        ],
      },
      flow: [
        { title: 'Route the request', detail: 'The client (or a token-aware client library) hashes the key and sends it to a node in its preference list. That node coordinates. The preference list is the next three distinct physical nodes clockwise on the ring, skipping nodes in a zone already used, so each zone holds one replica.' },
        { title: 'Write to replicas, ack at W', detail: 'The coordinator tags the write with a new dot (its node id plus its next counter for that key) and the context the client read, sends it to all three replicas, and acks once W = 2 have durably appended it (group-committed fsync of the commit log) and applied it to their memtable. Each replica keeps any stored value the context does not cover as a sibling, so two writes coordinated by the same node from the same context still both survive. The third write continues in the background.' },
        { title: 'Hinted handoff for a down replica', detail: 'If replica C is unreachable, the write goes to the next healthy node on the ring with a hint saying "this belongs to C". When gossip shows C is back, the hint holder streams the write to C and deletes the hint. This keeps writes available (a sloppy quorum) at the cost of the strict overlap guarantee.' },
        { title: 'Read with quorum and repair', detail: 'For a read the coordinator asks R = 2 replicas (or all three, using the first two replies). It compares version vectors: one dominating version is returned; concurrent versions are returned as siblings with a merged context. Stale replicas are sent the newer value (read repair).' },
        { title: 'Background anti-entropy', detail: 'Replicas of each key range periodically exchange Merkle tree roots and descend only into differing subtrees, repairing keys that hints and read repair missed (for example after a hint holder itself died).' },
      ],
      components: [
        { name: 'Partitioning', choice: 'Consistent hashing with ~256 virtual nodes per physical node', why: 'Adding or removing a node moves only its share of keys (about 1/nodes), and virtual nodes spread that movement across many peers so no single node is swamped during rebalancing.' },
        { name: 'Replica placement', choice: 'Zone-aware preference list, N = 3', why: 'One replica per zone means losing a zone leaves two replicas of every key, still enough for W = 2 and R = 2.' },
        { name: 'Consistency knobs', choice: 'Per-request R and W (defaults 2/2), optional strict quorum', why: 'Callers that want speed use R = 1; callers that want read-your-writes use R + W > N with strict quorum and accept failures when fewer than W home replicas are reachable.' },
        { name: 'Versioning', choice: 'Dotted version vectors per key, LWW available per table', why: 'Version vectors detect true concurrency so a cart merge can union both sides; the per-write dot stops two concurrent writes through one coordinator from getting the same version and overwriting each other. LWW is simpler for values where losing a concurrent write is fine, but depends on clocks.' },
        { name: 'Membership', choice: 'Gossip protocol with a phi-accrual failure detector', why: 'No central coordinator to fail. Each node converges on the ring view in seconds, and suspicion levels adapt to network jitter instead of a fixed timeout.' },
        { name: 'Storage engine', choice: 'LSM tree with a commit log, group-commit fsync every few ms', why: 'Write-heavy workloads get sequential I/O; compaction keeps reads bounded. Group commit keeps the durability promise behind W without an fsync per write.' },
      ],
      failures: [
        { scenario: 'Coordinator crashes after one replica applied the write but before W acks', response: 'The client sees a timeout and retries. The partial write lives on one replica; the retry carries the same context, so the two copies show up as siblings with equal values, which collapse into one on the next read repair or anti-entropy pass. The client must treat a timeout as "maybe written", never as "not written".' },
        { scenario: 'A node dies permanently', response: 'Gossip marks it down; an operator or automation removes it from the ring. Its virtual nodes\' ranges get new owners, which stream data from the two surviving replicas of each range. Hints for it are redirected to the new owners.' },
        { scenario: 'Network partition with clients on both sides writing the same key', response: 'With sloppy quorums both sides accept writes. Version vectors show the two values as concurrent, so the next read returns both siblings and the client merges and writes back. Under LWW the later timestamp wins and the other write is lost, which is acceptable only for tables that opted in.' },
        { scenario: 'Hot key overloads its replicas (200k reads/s)', response: 'Coordinators keep a short-TTL (for example 1 s) cache of hot keys detected by per-key counters, and clients can opt into R = 1 for that key. Replication alone cannot fix it; read load needs to be absorbed before it reaches the three replicas.' },
        { scenario: 'Rebalancing after adding nodes saturates disks', response: 'Stream ranges with a per-node bandwidth cap and pause streaming when local p99 latency crosses a threshold. New nodes serve a range only after its handoff completes.' },
      ],
      winsWhen: 'Availability during node and zone failures matters more than linearizability, workloads are single-key, and applications can merge concurrent values or accept last-writer-wins.',
      costs: 'Clients must understand siblings and version contexts, or accept LWW data loss. Sloppy quorums weaken guarantees during failures, and three repair mechanisms are needed because none alone is complete.',
    },
    {
      id: 'raft-ranges',
      name: 'Range-partitioned consensus groups',
      stance: 'alternative',
      summary: 'Split the key space into ranges of ~512 MB, each replicated by its own Raft group across three zones. The range leader serves all writes and linearizable reads; a placement service splits, merges, and moves ranges.',
      flow: [
        { title: 'Find the range leader', detail: 'Clients cache a range map (key range → leader). A stale entry gets a redirect.' },
        { title: 'Replicate through the log', detail: 'The leader appends the write to the Raft log and commits once a majority (2 of 3) has persisted it, then applies it.' },
        { title: 'Read from the leader', detail: 'The leader serves reads under a time-based lease, so reads are linearizable without a log round trip.' },
      ],
      components: [
        { name: 'Placement service', choice: 'Strongly consistent metadata for the range map, with automatic splits on size or load', why: 'Hot or large ranges split and move, which handles skew better than a fixed hash ring.' },
      ],
      failures: [
        { scenario: 'Range leader fails', response: 'Followers time out and elect a new leader in roughly an election timeout (a second or two). Writes to that range stall during the election.' },
        { scenario: 'A zone is cut off', response: 'Ranges whose leader is in the isolated zone re-elect on the majority side. Clients on the isolated side cannot write at all, which is correct for linearizability but violates "keep accepting writes" for them.' },
      ],
      winsWhen: 'Callers need linearizable reads, compare-and-set, or range scans, and can tolerate a brief write stall on leader failure and unavailability on the minority side of a partition.',
      costs: 'Every write goes through one leader per range, which can become a hotspot; failover pauses writes; and the minority side of a partition is unavailable by design.',
    },
  ],
  followUpNotes: [
    'With virtual nodes, the dead node\'s many small ranges each lose one replica and get re-replicated in parallel from the two survivors to new owners. Distinguish transient failure (hints cover it, no data movement) from permanent removal (ownership changes, streaming), and mention zone-aware placement of the new replica.',
    'Under sloppy quorums both writes are accepted. Version vectors mark them as concurrent and a read returns siblings for the client to merge; LWW picks one by timestamp and silently drops the other. Name which workloads tolerate each (carts want merge, a last-seen timestamp is fine with LWW).',
    'Options: strict quorum with R + W > N, or a session token carrying the version the client wrote, with the coordinator ensuring the read returns at least that version (querying more replicas or waiting briefly). The cost is that requests fail when too few home replicas are reachable, instead of being served stale.',
    'R = 2 sends about 130k reads/s to each replica, far above a node\'s budget. Detect hot keys with per-key counters, cache them briefly at coordinators or clients, and allow R = 1. Note that adding replicas for one key is possible but rarely worth the complexity.',
    'About 12% of the data (~35 TB of replica bytes) moves, pulled by new nodes from many peers thanks to virtual nodes. Throttle streaming per node, back off on latency, and only flip ownership for a range once its data has arrived.',
  ],
  pitfalls: [
    'Claiming R + W > N gives strong consistency while also using sloppy quorums and hinted handoff, which break the overlap.',
    'Using plain hash(key) mod N, so adding one node remaps almost every key.',
    'Relying on wall-clock last-writer-wins without saying that clock skew silently loses writes.',
    'Placing three replicas without zone awareness, so one zone failure can take out two copies of the same key.',
  ],
};

export default approach;
