import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'peer-to-peer-transfer',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed origin-only time (37 days), swarm capacity (53 min), piece bookkeeping and origin coverage time. Added the conservation check that each client must upload about 4 GB (about 53 minutes at 10 Mbps), so 30-minute median sessions need about an hour of total swarm time or helper seeds, and aligned the seeding assumption with it.' },
  framing: 'The estimate is the whole motivation: one server cannot serve 400 TB in two hours, but 100,000 clients\' combined upload can. The question then tests how peers find each other (tracker, with a DHT fallback), how data stays trustworthy from untrusted peers (per-piece hashes from a signed manifest), how pieces spread evenly (rarest-first), how uploading is encouraged (choking and reciprocation), and how peers behind NAT connect.',
  assumptions: [
    'The publisher can host a small signed manifest over HTTPS that clients trust; peers themselves are untrusted.',
    'Many clients keep running (seeding) for some time after finishing, by default until they have uploaded as much as they downloaded or for 30 minutes, whichever comes later.',
    'The swarm is a flash crowd: most demand arrives in the first hour, when few complete copies exist.',
    'Clients can open a few dozen TCP or UDP connections and use a small amount of memory for piece bookkeeping.',
  ],
  invariants: [
    'A peer never writes, advertises, or uploads a piece until its SHA-256 matches the hash in the signed manifest.',
    'Every completed copy is byte-identical to the published file, because every piece is verified against the manifest.',
    'A peer\'s upload slots favor peers that upload to it, with a small rotating share for newcomers, so pure free-riders get only leftover capacity.',
  ],
  estimates: [
    { quantity: 'Origin serving everyone alone', value: '100,000 × 4 GB = 400 TB at 1 Gbps (125 MB/s) ≈ 3.2 × 10⁶ s ≈ 37 days', decision: 'Client-server from this origin is impossible; peers must carry almost all the traffic.' },
    { quantity: 'Swarm upload capacity', value: '100,000 × 10 Mbps = 1 Tbps; 400 TB × 8 / 1 Tbps ≈ 3,200 s ≈ 53 min at full use', decision: 'The 2-hour target needs peers to keep roughly half of their upload busy, which is why piece diversity (rarest-first) and incentives (choking) matter. It also means each client must upload about 4 GB on average, roughly 53 minutes at 10 Mbps, so with 30-minute median sessions the target holds only if clients spend about an hour in the swarm in total (across sessions or by seeding after finishing); if they do not, add helper seeds.' },
    { quantity: 'Per-peer download floor', value: '4 GB at 50 Mbps ≈ 640 s ≈ 11 min', decision: 'Peers are upload-bound, not download-bound, so the design optimizes keeping uploads busy.' },
    { quantity: 'Piece bookkeeping', value: '1 MB pieces → 4,096 pieces; 4,096 × 32-byte hashes = 128 KB; bitfield 512 bytes', decision: '1 MB pieces keep the manifest small and limit re-download on a bad piece to 1 MB; requests are 16 KB blocks so a piece can come from several peers.' },
  ],
  approaches: [
    {
      id: 'tracker-swarm',
      name: 'Tracker-coordinated swarm with DHT fallback',
      stance: 'recommended',
      summary: 'Clients fetch a signed manifest with per-piece hashes, ask a tracker (or a DHT if the tracker is down) for peers, exchange piece availability bitfields, and request blocks of the rarest pieces from peers that have unchoked them. Every piece is verified before it is shared, and each peer uploads mainly to the peers that upload to it.',
      sketch: {
        caption: 'A new peer fetches the signed manifest, gets peers from the tracker or the DHT, exchanges bitfields, downloads blocks of rare pieces from unchoked peers, verifies them, and uploads them onward; the origin seed injects distinct pieces early.',
        nodes: [
          { id: 'meta', label: 'Signed manifest', kind: 'blob', col: 0, row: 0, note: 'piece hashes' },
          { id: 'tracker', label: 'Tracker', kind: 'service', col: 2, row: 0 },
          { id: 'dht', label: 'DHT', kind: 'store', col: 4, row: 0, note: 'fallback' },
          { id: 'peerA', label: 'New peer', kind: 'client', col: 1, row: 2, accent: true, note: 'unchoke top 4 + 1' },
          { id: 'peerB', label: 'Peer B', kind: 'client', col: 3, row: 2 },
          { id: 'peerC', label: 'Peer C', kind: 'client', col: 3, row: 4 },
          { id: 'seed', label: 'Origin seed', kind: 'service', col: 5, row: 2, accent: true, note: '1 Gbps' },
        ],
        edges: [
          { from: 'peerA', to: 'meta', label: 'fetch + verify', style: 'read', step: 1 },
          { from: 'peerA', to: 'tracker', label: 'announce', step: 2 },
          { from: 'peerA', to: 'dht', label: 'get_peers', style: 'read', step: 2 },
          { from: 'peerA', to: 'peerB', label: 'bitfields', step: 3, bend: 1.4 },
          { from: 'peerB', to: 'peerA', label: 'rare blocks', step: 4, bend: 1.4 },
          { from: 'peerA', to: 'peerC', label: 'have + upload', step: 5 },
          { from: 'seed', to: 'peerB', label: 'distinct pieces', style: 'async', step: 6 },
        ],
      },
      flow: [
        { title: 'Fetch the signed manifest', detail: 'The client downloads the manifest over HTTPS: file length, piece size (1 MB), the SHA-256 of every piece, and tracker URLs, signed by the publisher\'s key. The hash of the manifest\'s info section (the info-hash) names the swarm.' },
        { title: 'Find peers', detail: 'The client announces (info-hash, its peer ID, port, whether it is reachable) to the tracker and gets back about 50 random peers, mixing in publicly reachable peers for clients behind NAT. It re-announces every 30 minutes. If the tracker is down, it looks up the info-hash in a Kademlia-style DHT, where nodes closest to that key store contact lists, and learns more peers through peer exchange with existing neighbors.' },
        { title: 'Exchange availability', detail: 'The client keeps 30 to 50 connections. After a handshake that checks the info-hash, peers swap bitfields (512 bytes) and then send a short "have" message whenever they finish a piece, so each peer knows which neighbor has which pieces.' },
        { title: 'Request rare pieces', detail: 'From peers that have unchoked it, the client requests 16 KB blocks with 5 to 10 requests in flight per peer. Piece choice: a few random pieces first (to have something to trade quickly), then rarest-first among neighbors, always finishing pieces already started; near the end, endgame mode requests the last blocks from every peer that has them and cancels duplicates.' },
        { title: 'Verify, then share', detail: 'When a piece is complete, its SHA-256 is checked against the manifest. On success it is written to disk and announced with "have", and the peer starts serving it. Upload slots: every 10 seconds unchoke the 4 peers that gave the best download rate recently, plus 1 optimistic unchoke rotated every 30 seconds to discover better partners and bootstrap newcomers.' },
        { title: 'Origin seeds diversity', detail: 'Early on, the origin seed avoids sending the same piece twice until every piece has gone out at least once (and prefers peers that will re-share), so its scarce 1 Gbps creates as many distinct copies of pieces in the swarm as possible.' },
      ],
      components: [
        { name: 'Integrity', choice: 'Per-piece SHA-256 in a publisher-signed manifest', why: 'Peers are untrusted, so each 1 MB piece is checkable on its own. Corruption is caught after 1 MB, not after 4 GB, and only that piece is re-fetched.' },
        { name: 'Discovery', choice: 'Central tracker as primary, DHT and peer exchange as fallback', why: 'The tracker is simple, gives accurate swarm stats and can prefer good peers; the DHT removes it as a single point of failure, satisfying the requirement that discovery survives a tracker outage.' },
        { name: 'Piece selection', choice: 'Random first pieces, then rarest-first, strict completion of started pieces, endgame mode', why: 'Rarest-first keeps every piece replicated as peers churn, so no piece disappears with a departing peer. Endgame avoids waiting on one slow peer for the last blocks.' },
        { name: 'Incentives', choice: 'Choking with reciprocation (tit-for-tat) plus an optimistic unchoke', why: 'Peers get the best download from partners they upload to, so uploading is in each client\'s own interest. The optimistic slot lets newcomers with nothing to offer get started.' },
        { name: 'Transport and NAT', choice: 'Port mapping (UPnP / NAT-PMP) when available, UDP hole punching coordinated through a mutually connected peer, and a delay-based congestion-controlled UDP transport', why: 'With 60% behind NAT, NATed peers must reach each other, not only public peers. Delay-based congestion control keeps uploads from swamping the user\'s home connection.' },
      ],
      failures: [
        { scenario: 'A peer sends corrupted or malicious blocks', response: 'The piece fails its hash check and is discarded. The client records which peers contributed blocks to the failed piece, re-downloads it from a single different peer, and bans peers implicated in repeated failures.' },
        { scenario: 'Peer leaves mid-piece (a crash between receiving some blocks and finishing the piece)', response: 'Requests to it time out; the remaining blocks of that piece are requested from other peers that have it. Received blocks are kept, since verification happens per piece, not per sender.' },
        { scenario: 'Flash crowd: 100,000 peers join in the first minutes while only the origin has the file', response: 'The origin sends distinct pieces to different peers so the swarm gets full piece coverage after about one file\'s worth of origin upload (~32 s at 1 Gbps), then peers trade among themselves. The tracker rate-limits announces and returns random subsets so no single peer is flooded.' },
        { scenario: 'Tracker is down or overloaded', response: 'Clients fall back to the DHT and peer exchange. New peers bootstrap DHT routing from built-in bootstrap nodes or nodes cached from earlier sessions.' },
        { scenario: 'Free-riders download without uploading', response: 'They receive data only through optimistic unchokes and from seeds, so their download is slow when the swarm is busy. They cannot fake uploads because peers measure what they actually receive.' },
      ],
      winsWhen: 'Demand for the same large file is concentrated in time, the publisher\'s bandwidth is limited or expensive, and clients can open peer connections.',
      costs: 'Clients use their users\' upload bandwidth, NAT traversal is unreliable in some networks, corporate firewalls often block peer traffic, and the publisher loses some control over delivery speed and observability.',
    },
    {
      id: 'cdn-delivery',
      name: 'Client-server delivery through a CDN',
      stance: 'alternative',
      summary: 'Publish the file to a CDN and let every client download it with ranged HTTP requests from the nearest edge. Integrity comes from HTTPS and a published checksum.',
      flow: [
        { title: 'Publish once', detail: 'Upload the file to origin storage; the CDN pulls and caches it at edges on first request.' },
        { title: 'Clients download over HTTPS', detail: 'Clients fetch with ranged requests and resume support, then check the checksum.' },
      ],
      components: [
        { name: 'CDN', choice: 'Commercial edge network with large egress capacity', why: 'Predictable performance, works through corporate firewalls and NAT, and needs no client-side peer logic.' },
      ],
      failures: [
        { scenario: 'Flash crowd on release day', response: 'Edges absorb it if the CDN has capacity; the cost is egress for all 400 TB, paid by the publisher.' },
      ],
      winsWhen: 'The publisher can pay for egress, clients sit behind firewalls that block peer traffic, or predictable speed and privacy (no exposing client IPs to each other) matter more than bandwidth cost.',
      costs: 'Egress for every byte delivered (400 TB per release here), dependence on a provider\'s capacity during peaks, and no benefit from clients\' idle upload bandwidth.',
    },
  ],
  followUpNotes: [
    'About 37 days for 400 TB at 1 Gbps. The swarm\'s 1 Tbps of combined upload brings the ideal to under an hour; what changes the math is peer upload utilization, how long finished peers keep seeding, and churn.',
    'Per-piece SHA-256 from a signed manifest catches it after at most one piece. Discard the piece, remember which peers contributed blocks, re-fetch from one other peer to pin blame, and ban repeat offenders. Mention that the manifest\'s signature is what makes the hashes trustworthy.',
    'Rarest-first in steady state, to keep scarce pieces replicated as peers leave; random for the first few pieces so a newcomer quickly has something to trade; finish started pieces first; endgame mode for the last blocks so one slow peer does not stall completion.',
    'Choking with reciprocation: upload to the peers that upload to you most, re-evaluated every 10 seconds, plus one optimistic unchoke every 30 seconds. Measurements are local and based on bytes actually received, so they cannot be faked; seeds unchoke by upload speed or round-robin.',
    'The DHT and peer exchange replace the tracker for discovery. For two NATed peers: try port mapping, then UDP hole punching where both send to each other\'s public address at the same time, coordinated through a peer both are connected to. If both NATs are symmetric, hole punching usually fails and they rely on public peers instead.',
  ],
  pitfalls: [
    'Hashing only the whole file, so corruption is discovered after 4 GB and nobody knows which peer caused it.',
    'Downloading pieces in order, which makes the last pieces scarce and lets peers that leave take rare pieces with them.',
    'Ignoring NAT, even though most clients cannot accept inbound connections.',
    'Making the tracker a hard dependency when the requirements say discovery must survive its outage.',
  ],
};

export default approach;
