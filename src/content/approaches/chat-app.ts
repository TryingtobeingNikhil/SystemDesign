import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'chat-app',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed estimates (consistent) and traced each invariant to the flow. Closed two catch-up gaps: inbox_seq is now allocated and committed in one single-partition transaction so a higher entry never becomes visible first, and the reconnect cursor is the highest contiguous acknowledged inbox_seq, so out-of-order pushes cannot skip a message. Also made the dedupe key explicitly unique for concurrent retries.' },
  framing: 'Chat looks like a real-time problem, but the grade comes from correctness under flaky networks: exactly-once appearance from at-least-once sends, one agreed order per conversation, and a catch-up path that never misses a message. Treat the live push as a fast path and the persisted log as the source of truth, and most follow-ups answer themselves.',
  assumptions: [
    'About 46,000 messages per second on average and 150,000 at peak; one-to-one conversations rarely exceed a few messages per second each.',
    'A conversation has exactly two members, so one writer location per conversation is fine.',
    'Clients keep a small local database of messages and can store cursors durably.',
    'Long-lived connections (WebSocket or a similar persistent TCP protocol) are available on every client.',
  ],
  invariants: [
    'A given (conversation, sender, client message ID) is stored at most once and always maps to the same server sequence number.',
    'Within a conversation, sequence numbers are assigned by the server, strictly increase and have no gaps, so every client shows the same order.',
    'A message the server has acknowledged to the sender is durable and will reach the recipient, by push or by catch-up.',
    'Catch-up from a cursor returns every message after that cursor.',
  ],
  estimates: [
    { quantity: 'Peak message writes', value: '~150,000/s, spread over hundreds of millions of conversations', decision: 'Partition the message log by conversation ID. Any single conversation is tiny, so a per-conversation sequence counter is never a hot key in one-to-one chat.' },
    { quantity: 'Concurrent connections', value: '30M at ~500k per gateway host ≈ 60 hosts, plus headroom for failover', decision: 'Gateways are stateful and must be drained carefully; a session registry (user → gateway) of about 30M × 100 B ≈ 3 GB fits in a replicated in-memory store.' },
    { quantity: 'History growth', value: '4B messages/day × ~200 B with metadata ≈ 800 GB/day before replication', decision: 'A horizontally partitioned store clustered by (conversation, sequence) so history pages are sequential reads; older data can move to cheaper storage.' },
  ],
  approaches: [
    {
      id: 'per-conversation-sequence',
      name: 'Per-conversation sequence with a durable log and push as a fast path',
      stance: 'recommended',
      summary: 'Every message is written once to a conversation log that assigns the next sequence number and deduplicates on the client message ID. A change stream then appends it to the recipient\'s inbox and pushes it to their gateway if they are online. Reconnecting clients pull everything after their cursor.',
      sketch: {
        caption: 'The sender\'s gateway forwards to a message service that writes once to the conversation log; a delivery worker appends to the recipient inbox and pushes through the recipient\'s gateway, and reconnecting clients catch up from the inbox.',
        nodes: [
          { id: 'sender', label: 'Sender', kind: 'client', col: 0, row: 1 },
          { id: 'gwa', label: 'Gateway', kind: 'edge', col: 1, row: 1, note: 'WebSocket' },
          { id: 'msg', label: 'Message service', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'log', label: 'Conversation\nlog', kind: 'store', col: 3, row: 1, accent: true, note: 'key = conv, seq' },
          { id: 'deliver', label: 'Delivery worker', kind: 'worker', col: 4, row: 1 },
          { id: 'registry', label: 'Session registry', kind: 'cache', col: 4, row: 0, note: 'user → gateway' },
          { id: 'inbox', label: 'User inbox', kind: 'store', col: 4, row: 3, note: 'per-user cursor' },
          { id: 'gwb', label: 'Gateway', kind: 'edge', col: 5, row: 1 },
          { id: 'recipient', label: 'Recipient', kind: 'client', col: 5, row: 2 },
        ],
        edges: [
          { from: 'sender', to: 'gwa', label: 'send(client ID)', step: 1 },
          { from: 'gwa', to: 'msg', label: 'forward', step: 2 },
          { from: 'msg', to: 'log', label: 'insert if new', step: 3 },
          { from: 'log', to: 'deliver', label: 'change stream', style: 'async', step: 4 },
          { from: 'deliver', to: 'inbox', label: 'append', style: 'async', step: 4 },
          { from: 'deliver', to: 'registry', label: 'online?', style: 'read', step: 5 },
          { from: 'deliver', to: 'gwb', label: 'push', step: 5 },
          { from: 'gwb', to: 'recipient', label: 'deliver', step: 5 },
          { from: 'recipient', to: 'inbox', label: 'catch up', style: 'read', step: 6 },
        ],
      },
      flow: [
        { title: 'Client sends with its own ID', detail: 'The sender\'s app writes the message to its local outbox with a random client message ID (a UUID), shows it as pending, and sends it over its persistent connection. On timeout or reconnect it resends the same ID until it gets an acknowledgement.' },
        { title: 'Gateway forwards', detail: 'The gateway authenticates the connection once, then forwards each send to a stateless message service. Gateways hold connections only; they keep no message state.' },
        { title: 'Store once, assign the sequence', detail: 'In one transaction on the conversation\'s partition, the message service checks the dedupe key (conversation, sender, client message ID), which has a unique constraint so two concurrent retries cannot both insert. If it exists, it returns the stored sequence. Otherwise it reads and increments the conversation\'s next_seq, inserts the message, and records the dedupe key. Then it acknowledges the sender with the sequence (one tick). The sender\'s app replaces the pending copy and places it by sequence.' },
        { title: 'Append to the recipient inbox', detail: 'A delivery worker consumes the log\'s change stream (so only committed messages are delivered) and appends an entry to the recipient\'s inbox: (user, inbox_seq) → (conversation, seq). The inbox_seq comes from a per-user counter row that is incremented in the same single-partition transaction as the insert. The counter row lock serializes appends for one user, so an entry with a higher inbox_seq never becomes visible before a lower one. The append is idempotent on (user, conversation, seq).' },
        { title: 'Push if online', detail: 'The worker looks up the recipient\'s gateway in the session registry and pushes the message. The recipient\'s app stores it locally and acknowledges the inbox_seq; that acknowledgement advances the recipient\'s delivered cursor and produces the second tick for the sender.' },
        { title: 'Catch up after reconnect', detail: 'On reconnect, the client sends the highest inbox_seq up to which it holds every entry with no gaps (pushes from different workers can arrive out of order, so the highest number seen is not safe as a cursor). The sync API returns inbox entries after it in pages, with message bodies batched from the conversation log. Live pushes that arrive during catch-up are merged by sequence and duplicates are dropped locally.' },
      ],
      components: [
        { name: 'Conversation log', choice: 'Partitioned store keyed by (conversation ID, seq), with a per-conversation counter row and a dedupe table in the same partition', why: 'Sequence assignment and dedupe need one atomic step; keeping all three in one partition makes that a single-partition transaction rather than a distributed one.' },
        { name: 'Client message ID', choice: 'UUID generated once per message by the sending app and reused on every retry', why: 'The only thing that survives a lost acknowledgement is what the client remembers, so the client must own the identity of the send.' },
        { name: 'User inbox', choice: 'Per-user append-only index of (conversation, seq) with its own sequence', why: 'A reconnecting client asks one question ("what is new for me?") instead of polling every conversation it has ever been in.' },
        { name: 'Session registry', choice: 'Replicated in-memory map of user → gateway with a TTL refreshed by heartbeats', why: 'Routing a push needs one lookup. A stale entry only causes a failed push, which catch-up covers.' },
        { name: 'Gateways', choice: 'Stateful connection holders, consistent routing not required', why: 'A user can land on any gateway; correctness does not depend on which one, so draining or losing a gateway is a reconnect, not data loss.' },
      ],
      failures: [
        { scenario: 'Message stored, but the sender\'s connection drops before the acknowledgement', response: 'The client resends with the same client message ID. The dedupe check finds it and returns the original sequence, so the recipient still sees one message.' },
        { scenario: 'Delivery worker crashes after the inbox append but before the push', response: 'The change stream offset was not committed, so another worker reprocesses it. The inbox append is idempotent and the client drops a duplicate push by (conversation, seq). If the recipient was online and missed the push entirely, its next sync or a periodic resync picks it up.' },
        { scenario: 'Evening peak plus a reconnect storm after a network outage', response: 'Millions of clients reconnect and request catch-up at once. Gateways accept connections with jittered backoff hints, and the sync API pages results and rate limits per client so live sends keep priority over history reads.' },
        { scenario: 'Session registry says the recipient is on a gateway that just died', response: 'The push fails or times out. The message is already in the inbox, so nothing is lost; the client reconnects elsewhere and catches up from its cursor.' },
      ],
      winsWhen: 'Conversations are small (one-to-one or small groups), so a per-conversation sequence is cheap and gives a simple, gap-free catch-up story.',
      costs: 'Two writes per message (log and inbox) plus a change stream to operate. Every send pays a small transaction for sequence allocation, and very large group conversations would make that counter a hot spot.',
    },
    {
      id: 'time-ordered-ids',
      name: 'Time-ordered message IDs instead of a sequence counter',
      stance: 'alternative',
      summary: 'Assign each message a globally unique, roughly time-ordered ID (timestamp plus node ID plus counter) when it is accepted, and order conversations by that ID. No per-conversation counter is read or written.',
      flow: [
        { title: 'Accept and stamp', detail: 'The message service generates the ID locally and writes the message with a conditional insert on the dedupe key. No read-modify-write of a counter is needed.' },
        { title: 'Catch up by ID range', detail: 'Clients ask for messages with an ID greater than the last one they saw, per conversation or through the inbox.' },
      ],
      components: [
        { name: 'ID generator', choice: 'Per-node generator with millisecond timestamp, node ID and sequence bits', why: 'Unique without coordination and sortable by time.' },
      ],
      failures: [
        { scenario: 'Clock skew between two service nodes', response: 'Two messages a few milliseconds apart can be ordered differently from the order they were accepted. Clients still agree because they sort by the same ID, but "reply before question" is possible.' },
        { scenario: 'A slow write commits after a later ID is already visible', response: 'A client that caught up past it can miss it. Catch-up must re-read a short overlap window (for example the last few seconds) and dedupe.' },
      ],
      winsWhen: 'Conversations are huge (large groups or channels) where a single counter row would be contended, or when writes must be accepted in several regions without coordination.',
      costs: 'Order is only approximately causal, IDs have gaps so "did I miss something?" cannot be answered by looking for holes, and catch-up needs an overlap window.',
    },
  ],
  followUpNotes: [
    'The client stores its last acknowledged inbox cursor. On reconnect it asks for everything after it and pages through; the server never needs to know who was offline. Mention that push is best effort and the inbox is the source of truth, and that per-conversation history pages come from the log by sequence.',
    'At the conversation partition, inside the same transaction that assigns the sequence, using the client-generated message ID scoped to (conversation, sender). A strong answer explains why gateway-level or in-memory dedupe is not enough (gateways change on reconnect) and how long dedupe keys must be kept (forever if cheap, or at least longer than any client retry window).',
    'The server decides: whichever send commits first on the conversation partition gets the lower sequence. Both clients render by server sequence, so they agree, even if each sender briefly saw their own message first as pending. Wall-clock time on phones is never trusted for order.',
    'Delivery becomes per device: the registry maps user → set of (device, gateway), each device has its own cursor into the user inbox, and the delivered tick means "at least one device". Messages the user sends from one device must also appear on their other devices, so the sender\'s own inbox gets an entry too.',
    'Clients detect the dropped connection by heartbeat timeout and reconnect with jitter to another gateway, then catch up from their cursor. Messages already stored are safe; unacknowledged sends are retried with the same client ID. Registry entries for the dead gateway expire by TTL. The risk to plan for is the reconnect storm, not data loss.',
  ],
  pitfalls: [
    'Deduplicating on message content or timestamp instead of a client-generated ID that is reused on every retry.',
    'Ordering by the phone\'s clock, which drifts and can be set by the user.',
    'Treating the push as the delivery mechanism and having no cursor-based catch-up, so any dropped push is a lost message.',
    'Sharding the message store by message ID, which scatters a conversation and makes ordered history reads expensive.',
  ],
};

export default approach;
