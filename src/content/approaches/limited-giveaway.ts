import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'limited-giveaway',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified token shards, admission math and abuse handling. Fixed the claims write estimate (two writes per claim, ~60,000/s), required table-wide uniqueness on phone and code (per-partition unique indexes would not enforce it), fenced stale pending claims with attempt_id, started admission after the randomized window, and numbered the sketch edges.' },
  framing: 'This is a contention and admission problem, not a storage problem: 6 million rows is tiny, but 500,000 requests per second aimed at one number is not. The question tests whether you turn a single hot counter into many independent pieces of inventory, admit traffic at a rate the backend can serve, make claims idempotent per person, and treat fairness and abuse as first-class requirements.',
  assumptions: [
    'Users must be signed in with a verified phone number, so "one per person" means one per verified account and phone.',
    'Stock is fixed and known in advance, so voucher codes can be generated before noon.',
    'Strict first-come ordering to the millisecond is not a requirement; reasonable fairness is.',
    'The giveaway is a one-off event, so it can use dedicated, pre-scaled infrastructure that is torn down afterwards.',
  ],
  invariants: [
    'At most 6,000,000 vouchers are issued, and no code is issued to two users.',
    'Each user (and each verified phone number) holds at most one voucher.',
    'A user who has been issued a voucher always gets the same voucher back on retry.',
    'Each voucher is redeemed at most once.',
  ],
  estimates: [
    { quantity: 'Edge load', value: '500,000 requests/s in the first minute', decision: 'Far more than the claim backend should see. Put a waiting room at the edge that admits a fixed rate, and serve the sold-out signal from the CDN.' },
    { quantity: 'Admitted claim rate', value: '30,000 claims/s → 6M vouchers in about 200 s', decision: 'Size the claim service and stores for 30,000 per second, not 500,000. The stock lasts a few minutes, so most users learn the outcome while in line.' },
    { quantity: 'Per-shard load', value: '30,000/s across 100 shards ≈ 300 ops/s each', decision: 'Any in-memory store handles this easily; the shard count is chosen for failure isolation and a clean tail, not raw throughput. A single counter would see all 30,000 on one key.' },
    { quantity: 'Claims writes', value: '6M vouchers × ~200 B ≈ 1.2 GB; 30,000 claims/s × 2 writes (reserve, record) ≈ 60,000 writes/s at peak', decision: 'Size is trivial; the write rate is not. Spread rows by user id across about 20 nodes (~3,000 writes/s each), in a store that still enforces uniqueness on phone_hash and code across the whole table.' },
  ],
  approaches: [
    {
      id: 'preminted-token-shards',
      name: 'Waiting room plus pre-minted voucher shards',
      stance: 'recommended',
      summary: 'Before noon, generate all 6 million codes and split them into 100 shards of 60,000 in an in-memory store. A waiting room at the edge admits claims at a fixed rate. The claim service reserves the user with a conditional insert, atomically moves one code from a random non-empty shard, and records it with unique constraints on both user and code. A sold-out flag is published to the edge when every shard is empty.',
      sketch: {
        caption: 'The edge filters bots and queues users in a waiting room; admitted claims reserve the user, pop a pre-minted code from a random shard and record it under unique constraints; a sold-out flag is pushed back to the edge.',
        nodes: [
          { id: 'app', label: 'User app', kind: 'client', col: 0, row: 1 },
          { id: 'edge', label: 'Edge + bot\nchecks', kind: 'edge', col: 1, row: 1 },
          { id: 'room', label: 'Waiting room', kind: 'service', col: 1, row: 0, note: 'admits 30k/s' },
          { id: 'claim', label: 'Claim service', kind: 'service', col: 2, row: 1 },
          { id: 'tokens', label: 'Voucher shards', kind: 'cache', col: 3, row: 1, accent: true, note: '100 × 60k codes' },
          { id: 'flag', label: 'Sold-out flag', kind: 'cache', col: 3, row: 0 },
          { id: 'claims', label: 'Claims DB', kind: 'store', col: 2, row: 3, accent: true, note: 'unique user, code' },
          { id: 'pos', label: 'Restaurant\nPOS', kind: 'client', col: 0, row: 3 },
          { id: 'redeem', label: 'Redeem API', kind: 'service', col: 1, row: 3 },
        ],
        edges: [
          { from: 'app', to: 'edge', label: 'claim', step: 1 },
          { from: 'edge', to: 'room', label: 'queue ticket', step: 2 },
          { from: 'edge', to: 'claim', label: 'admitted', step: 3 },
          { from: 'claim', to: 'claims', label: 'reserve', step: 4, bend: 3 },
          { from: 'claim', to: 'tokens', label: 'move code', step: 5 },
          { from: 'claim', to: 'claims', label: 'record', step: 6, bend: -3 },
          { from: 'tokens', to: 'flag', label: 'all empty', style: 'async', step: 7 },
          { from: 'flag', to: 'edge', label: 'sold out', style: 'async', step: 7 },
          { from: 'pos', to: 'redeem', label: 'redeem', step: 8 },
          { from: 'redeem', to: 'claims', label: 'mark used', step: 8 },
        ],
      },
      flow: [
        { title: 'User taps Claim', detail: 'The request reaches the edge, which checks the session, device attestation and per-account, per-device and per-IP rate limits. Obvious automation is dropped here, before it costs anything downstream.' },
        { title: 'Waiting room issues a ticket', detail: 'Everyone who arrives in the first 30 seconds gets a signed ticket with a random position (so reflexes and scripts gain nothing); later arrivals queue behind them in arrival order. Admission starts when that window closes and the early positions are drawn. The app polls a cheap edge endpoint for its status and sees its position.' },
        { title: 'Admitted claims reach the claim service', detail: 'The waiting room admits 30,000 tickets per second. An admitted ticket is valid for 60 seconds and is checked by signature, so the claim service never sees unadmitted traffic.' },
        { title: 'Reserve the user', detail: 'INSERT INTO claims (user_id, phone_hash, status = pending, attempt_id) with unique constraints on user_id and phone_hash. If a row exists with a code, return that voucher. If it exists as pending and is recent, answer "still processing". If it is pending and older than 30 seconds, take it over with UPDATE ... SET attempt_id = :new WHERE user_id = ? AND status = pending AND attempt_id = :old.' },
        { title: 'Move a code out of a shard', detail: 'Pick a random shard from the locally cached set of non-empty shards and atomically move one code from its available list to its in-flight list (a single atomic list-move operation). If the shard is empty, mark it empty and try up to three others.' },
        { title: 'Record the code', detail: 'UPDATE claims SET code = ?, status = issued WHERE user_id = ? AND status = pending AND attempt_id = ?, with a unique index on code. On success, remove the code from the in-flight list and return the voucher. If zero rows match (another attempt took over), return the code to the available list and answer with whatever the claim row now holds. A durable copy is what the user and restaurants rely on, not the in-memory store.' },
        { title: 'Publish sold out', detail: 'When the last shard reports empty, the claim service sets the sold-out flag, which the edge serves as a static response. The waiting room stops admitting and every queued app shows "all vouchers have been claimed" without touching the backend.' },
        { title: 'Redeem at the restaurant', detail: 'The point-of-sale scans the code; the redeem API runs UPDATE claims SET status = redeemed, store_id = ? WHERE code = ? AND status = issued. Exactly one scan can win; a second scan sees it was already used and where.' },
      ],
      components: [
        { name: 'Inventory as tokens', choice: '6M pre-minted unique codes in 100 shards', why: 'You cannot oversell a code that does not exist. Shards have no shared hot key, and a code can leave a shard only once because the move is atomic.' },
        { name: 'Waiting room', choice: 'Edge-issued signed tickets with randomized order for early arrivals and a fixed admission rate', why: 'Converts an unpredictable spike into a steady, pre-sized load, gives honest positions instead of timeouts, and makes the first-second stampede fair.' },
        { name: 'Claims table', choice: 'Durable store with rows spread by user id and uniqueness on user_id, phone_hash and code enforced across the whole table (for example a distributed SQL database with global unique indexes)', why: 'Enforces one per person and one person per code even if the in-memory store misbehaves, and is the source of truth for the app and for redemption. If your store only enforces uniqueness within a partition, add small tables keyed by phone_hash and by code and write them in the same transaction; otherwise those constraints silently stop holding.' },
        { name: 'In-flight list per shard', choice: 'Codes moved, not deleted, until the claim is recorded', why: 'If the service crashes after taking a code, a sweeper finds codes in flight for over 30 seconds, checks the claims table by code, and returns unrecorded ones to the available list. A slow claim that records a swept code later is still safe: the unique index on code rejects whoever pops it next.' },
        { name: 'Sold-out signal', choice: 'Flag served from the CDN or edge with a short TTL', why: 'Millions of late arrivals get a fast, cheap answer, and the backend stops receiving traffic the moment stock is gone.' },
      ],
      failures: [
        { scenario: 'Crash after moving a code but before recording it', response: 'The code sits in the shard\'s in-flight list and the user\'s claim row is pending. The user\'s retry sees a stale pending row and takes it over with a conditional update to a new attempt id, so a late write from the old attempt matches zero rows; the sweeper returns the orphaned code to the available list. No code is lost and no user gets two.' },
        { scenario: 'The in-memory store fails over and the replica missed the last few moves', response: 'A code might be handed out a second time. The unique index on code in the claims table rejects the second record; the claim service takes another code. The durable table, not the cache, enforces uniqueness.' },
        { scenario: 'One shard runs dry while others still have stock', response: 'The claim service retries other non-empty shards and keeps a cached set of empty shards so it stops trying them. Sold out is declared only when every shard is empty; codes swept back from in-flight make a shard non-empty again.' },
        { scenario: 'Traffic is double the forecast (overload)', response: 'The waiting room absorbs it: queues get longer but the claim service still sees 30,000 per second. Ticket status polling is served from the edge. If claims DB latency rises, lower the admission rate rather than letting timeouts and retries multiply load.' },
        { scenario: 'Retry storms from apps that time out', response: 'Claims are idempotent per user, the app backs off with jitter, and the edge rate-limits per account. A retry returns either the voucher, "still processing" or "sold out", never a second voucher.' },
      ],
      winsWhen: 'Stock is fixed and known in advance, demand is far above supply for a short burst, and users need an immediate, final answer.',
      costs: 'More moving parts than a counter (pre-minting, shards, in-flight sweeper, waiting room), and the waiting room changes the experience from instant to "you are in line".',
    },
    {
      id: 'serialized-queue',
      name: 'Queue-serialized issuance',
      stance: 'alternative',
      summary: 'Every claim is appended to a durable log in arrival order and acknowledged immediately as received. A single consumer (or one per partition with a fixed stock split) issues vouchers in order against a simple counter and notifies users of the outcome.',
      flow: [
        { title: 'Append', detail: 'The edge appends (user, timestamp) to a partitioned log and returns "received, we will notify you".' },
        { title: 'Issue in order', detail: 'A consumer reads in order, skips users who already have a voucher, decrements a local counter, and writes the claim. When the counter hits zero, remaining entries are answered "sold out".' },
        { title: 'Notify', detail: 'Results are pushed to the app; the app can also poll.' },
      ],
      components: [
        { name: 'Log', choice: 'Partitioned durable log with offsets', why: 'Arrival order is recorded once and replayable; the consumer is the only writer, so there is no contention.' },
      ],
      failures: [
        { scenario: 'Consumer falls behind', response: 'Users wait longer for an answer; the log keeps every request so nothing is lost, but the experience degrades to minutes of waiting.' },
      ],
      winsWhen: 'Auditable arrival order matters (for example legal promises of "first 6 million") and users accept learning the outcome asynchronously.',
      costs: 'No immediate answer, the log fills with millions of requests that will be rejected anyway, and partitioning for throughput weakens global order.',
    },
    {
      id: 'registration-lottery',
      name: 'Registration window then lottery',
      stance: 'alternative',
      summary: 'Open registration for an hour, deduplicate and screen entrants, then draw 6 million winners at random and issue vouchers in a batch.',
      flow: [
        { title: 'Register', detail: 'Users register interest; registrations are idempotent per account and phone and can be spread over the whole window.' },
        { title: 'Screen and draw', detail: 'After the window closes, remove suspicious clusters, then sample winners with a seeded random draw that can be audited.' },
      ],
      components: [
        { name: 'Batch draw', choice: 'Offline random selection over deduplicated entries', why: 'Removes the spike entirely and gives bots no timing advantage.' },
      ],
      failures: [
        { scenario: 'Far more entrants than expected', response: 'Nothing breaks; registration is a cheap idempotent write and the draw is a batch job.' },
      ],
      winsWhen: 'Fairness and abuse resistance matter more than the excitement of instant claiming, or the infrastructure for a spike is not worth building.',
      costs: 'Changes the promotion from "first 6 million" to a draw, which marketing may not accept, and delays the reward.',
    },
  ],
  followUpNotes: [
    'A single key serializes everything: lock or compare-and-set contention, timeouts and retries that amplify load. Spread inventory into many shards (pre-minted codes or per-shard counters) so each key sees a few hundred operations per second, and put a waiting room in front so the backend only sees a sized rate.',
    'Idempotency is per user: the conditional insert of the claim row comes first, and retries return the existing voucher or "still processing". Cover the crash between taking a code and recording it (in-flight list plus sweeper) and why the user never gets two (unique user_id).',
    'Random shard choice with retries across shards, a cached set of empty shards, and sold out declared only when all are empty. Codes in flight can return, so watch the tail: as shards empty, retries rise but total load is small. Optionally consolidate the last few thousand codes into one tail shard.',
    'First come, first served rewards fast connections and bots; randomizing order among everyone who arrives in the first N seconds is fairer and still feels immediate. A lottery is fairest and most bot-resistant but changes the promise. Whatever you pick, be transparent: show positions and state the rule.',
    'Before: require phone verification, device attestation, account age, and pre-registration. During: per-device and per-IP limits, challenges for suspicious sessions, unique phone hash. After: cluster analysis on devices, payment methods and redemption patterns, then void vouchers from flagged clusters before they are redeemed.',
  ],
  pitfalls: [
    'Decrementing one database row for every claim and discovering that 500,000 requests per second on one key is a lock queue, not a counter.',
    'Relying on an in-memory counter alone for the 6-million limit without a durable uniqueness check behind it.',
    'Letting rejected users time out instead of serving a cheap, cached sold-out answer, so retries keep the spike going.',
    'Treating fairness and bots as out of scope, when they are what the interviewer is waiting for.',
  ],
};

export default approach;
