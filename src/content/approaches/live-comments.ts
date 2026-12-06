import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'live-comments',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed all estimates (consistent). Tied comment IDs to the partition offset so ID order always matches log order (API-assigned timestamps could disagree with it), gave the client ID a real dedupe point plus a partial-failure case for a lost acknowledgement, and rebuilt the ring buffer from the log rather than the possibly lagging store.' },
  framing: 'Live comments are a fan-out problem with an unusual shape: the audience is defined by "who is watching this video right now", it changes every second, and on big streams the write rate is higher than anyone can read. The question tests two-level fan-out through connection servers, subscription by video, a backfill path for joiners, and the judgment to sample comments rather than deliver all of them.',
  assumptions: [
    'About 200 connection servers (20M viewers at 100,000 each); a 2M-viewer stream has viewers on essentially all of them.',
    'Comments are not private: every viewer of a video may see every comment, so there is no per-viewer authorization on delivery.',
    'Losing a comment from someone\'s live view is acceptable; losing it from the stored record is not.',
    'Order within one video needs to be consistent and roughly chronological, not causally perfect.',
  ],
  invariants: [
    'Every accepted comment is durably stored with a per-video, time-ordered ID before it is broadcast.',
    'A removed comment is never served by backfill, and a removal event follows the same delivery path as comments so screens can drop it.',
    'Each viewer receives comments for a video in increasing ID order, so the client can dedupe and resume from the last ID it saw.',
    'Every viewer always sees their own comment, whatever the sampling.',
  ],
  estimates: [
    { quantity: 'Naive fan-out on the largest stream', value: '2,000 comments/s × 2M viewers = 4 billion messages/s', decision: 'Impossible and pointless; sample down to about 10 comments/s per viewer and batch them, which is 20M deliveries/s for that stream spread across 200 servers.' },
    { quantity: 'Per-server outbound load', value: '100,000 connections × 10 comments/s in 4 batches/s ≈ 400k frames/s per server', decision: 'Batch comments into one frame every 250 ms per connection; per-comment frames would be 1M sends/s per server.' },
    { quantity: 'Dispatch fan-out per comment', value: 'One message to each subscribed connection server, at most ~200', decision: 'The dispatcher sends to servers, not viewers; servers do the last-mile fan-out locally.' },
    { quantity: 'Recent-comment buffer', value: '10,000 videos × 200 comments × ~400 B ≈ 800 MB', decision: 'Backfill comes from an in-memory ring buffer per video, not from the durable store.' },
  ],
  approaches: [
    {
      id: 'two-level-pubsub',
      name: 'Durable write, per-video dispatch to subscribed connection servers',
      stance: 'recommended',
      summary: 'Comments are filtered, stored with a time-ordered ID in a log partitioned by video, and handed to a dispatcher that owns the video. The dispatcher keeps a ring buffer for backfill, samples high-rate streams, and sends batches to each connection server that has viewers of that video. Connection servers fan out to their local viewers.',
      sketch: {
        caption: 'A comment is filtered and written to a per-video log; the video\'s dispatcher looks up which connection servers subscribe, keeps a recent buffer for backfill, and sends sampled batches that connection servers fan out locally.',
        nodes: [
          { id: 'commenter', label: 'Commenter', kind: 'client', col: 0, row: 1 },
          { id: 'api', label: 'Comment API', kind: 'service', col: 1, row: 1, note: 'filter + rate limit' },
          { id: 'mod', label: 'Moderator', kind: 'client', col: 1, row: 3 },
          { id: 'log', label: 'Comment log', kind: 'queue', col: 2, row: 1, note: 'partitioned by video' },
          { id: 'dispatch', label: 'Video dispatcher', kind: 'worker', col: 3, row: 1, accent: true },
          { id: 'subs', label: 'Subscriptions', kind: 'cache', col: 3, row: 0, note: 'video → servers' },
          { id: 'recent', label: 'Recent buffer', kind: 'cache', col: 4, row: 2, note: 'last 200 per video' },
          { id: 'edges', label: 'Connection servers', kind: 'edge', col: 4, row: 1, accent: true },
          { id: 'viewers', label: 'Viewers', kind: 'client', col: 5, row: 1 },
        ],
        edges: [
          { from: 'commenter', to: 'api', label: 'post', step: 1 },
          { from: 'api', to: 'log', label: 'append', step: 2 },
          { from: 'log', to: 'dispatch', style: 'async', step: 3 },
          { from: 'dispatch', to: 'subs', label: 'which servers?', style: 'read', step: 3 },
          { from: 'dispatch', to: 'recent', label: 'buffer', style: 'async', step: 3 },
          { from: 'dispatch', to: 'edges', label: 'batches', style: 'async', step: 4 },
          { from: 'edges', to: 'viewers', label: 'push frame', step: 5 },
          { from: 'edges', to: 'recent', label: 'backfill', style: 'read', step: 6 },
          { from: 'mod', to: 'api', label: 'remove', step: 7 },
        ],
      },
      flow: [
        { title: 'Post a comment', detail: 'The commenter\'s app sends the comment over its existing connection or an HTTP call, with a client ID for dedupe. The API checks a per-user rate limit (for example one comment per 2 seconds per video) and runs fast automatic filters; held comments are stored but not broadcast.' },
        { title: 'Store with an ordered ID', detail: 'Accepted comments are appended to a log partitioned by video ID, and the comment ID is derived from the partition offset (with the append time kept for display), so ID order is exactly log order for that video. A consumer writes them to a durable comment store keyed by (video, ID) for moderation and later use. The commenter gets an acknowledgement and sees their comment immediately.' },
        { title: 'Dispatcher for the video', detail: 'Each video\'s partition is consumed by one dispatcher instance. It drops a repeat of a (user, client ID) it has seen in the last few minutes, appends the comment to the video\'s ring buffer (last 200) and looks up the set of connection servers subscribed to the video.' },
        { title: 'Batch, sample and send', detail: 'Every 250 ms the dispatcher sends one batch per subscribed connection server. If the video\'s comment rate exceeds what viewers can read, it samples: always keep broadcaster and moderator comments, prefer comments with engagement or from verified accounts, then fill the rest at random up to about 10 per second.' },
        { title: 'Last-mile fan-out', detail: 'Each connection server keeps a local map of video → connections and writes the batch frame to each of them. Slow connections that cannot keep up have older frames dropped rather than buffered without limit. The commenter\'s own server always includes their comment for them.' },
        { title: 'Join and reconnect', detail: 'When a viewer opens a video, the connection server subscribes to the video if it is the first local viewer (registering in the subscriptions map), then fetches the ring buffer and sends the recent comments, followed by live batches. A reconnecting client sends its last seen comment ID and gets only newer entries.' },
        { title: 'Removal', detail: 'A moderator removal marks the comment deleted in the store and publishes a tombstone event on the same video partition. The dispatcher removes it from the ring buffer and sends the tombstone to every subscribed server; clients drop the comment by ID if they show it.' },
      ],
      components: [
        { name: 'Comment log', choice: 'Partitioned log keyed by video ID', why: 'Gives one ordered stream per video and a single owner for it, so ordering, buffering and sampling decisions are made in one place.' },
        { name: 'Subscription map', choice: 'Video → set of connection servers, maintained by servers on first join and last leave with a short linger', why: 'The dispatcher\'s fan-out is bounded by the number of servers, not viewers, and small videos only touch the one or two servers that have viewers.' },
        { name: 'Connection servers', choice: 'Long-lived WebSocket servers with a local video → connections index and bounded per-connection send buffers', why: 'Last-mile fan-out happens in memory on the machine that owns the sockets; bounded buffers stop one slow phone from consuming server memory.' },
        { name: 'Ring buffer per video', choice: 'In-memory list of recent comments with IDs, held by the dispatcher and replicated to a cache', why: 'Joins and reconnects are frequent and only need the last few hundred comments; they should never hit the durable store.' },
        { name: 'Sampling', choice: 'Rate-adaptive selection per video with priority classes', why: 'Above about 10 comments per second, more delivery adds cost without adding anything a person can read.' },
      ],
      failures: [
        { scenario: 'A dispatcher crashes mid-stream', response: 'Its partitions are reassigned to another dispatcher, which resumes from the committed offset and rebuilds the ring buffer by re-reading the partition\'s last 200 entries (the comment store may lag the log). Clients dedupe by comment ID, so a few repeated comments are invisible.' },
        { scenario: 'Comment appended to the log, but the API times out before acknowledging the commenter', response: 'The app resends with the same client ID. The second copy also lands in the log, but the dispatcher and the store consumer both dedupe on (video, user, client ID), so viewers and the stored record see one comment.' },
        { scenario: 'A connection server with 100,000 viewers dies', response: 'Clients reconnect with jitter to other servers, which subscribe to their videos and backfill from the ring buffer using each client\'s last seen ID. Its subscriptions expire through the linger timeout or a membership change.' },
        { scenario: 'A huge stream starts and 2 million viewers join within a minute', response: 'Joins hit the ring buffer cache, not the store, and each connection server subscribes once per video. Admission control at connection servers spreads reconnects; backfill responses are cached per server so 10,000 local joiners share one fetch.' },
        { scenario: 'Comment rate on one video spikes to 10,000 per second (a coordinated spam wave)', response: 'Per-user rate limits and filters drop most of it at the API; the dispatcher\'s sampling caps what any viewer receives; the log partition absorbs the rest. Delivery to viewers of other videos is unaffected.' },
      ],
      winsWhen: 'Audiences per video range from a handful to millions, and a 1 to 2 second delivery target rules out polling.',
      costs: 'Stateful connection servers and a subscription map to keep correct as viewers churn, deliberate sampling that means viewers do not all see the same comments, and dispatchers that must be rebalanced as videos start and end.',
    },
    {
      id: 'poll-recent',
      name: 'Clients poll a cached recent-comments endpoint',
      stance: 'alternative',
      summary: 'Every viewer polls "comments for video V after ID X" every 2 seconds. Responses come from the per-video ring buffer, cached at the edge for one second per (video, rounded cursor).',
      flow: [
        { title: 'Write', detail: 'Comments are stored and appended to the video\'s ring buffer as in the recommended design.' },
        { title: 'Poll', detail: 'Clients request newer comments every 2 seconds; the edge caches responses briefly so many viewers share each upstream request.' },
      ],
      components: [
        { name: 'Edge cache', choice: 'CDN or reverse proxy caching keyed by video and cursor bucket', why: 'Collapses millions of identical polls into a few upstream requests per second.' },
      ],
      failures: [
        { scenario: '20 million viewers polling every 2 seconds', response: '10 million requests per second at the edge, most of them returning nothing new on quiet streams.' },
      ],
      winsWhen: 'Streams are few, latency of 3 to 5 seconds is acceptable, or the team has no persistent-connection infrastructure yet.',
      costs: 'Higher latency, a constant request load even when nothing happens, and more battery and data use on phones.',
    },
  ],
  followUpNotes: [
    'The client detects the dead connection by heartbeat, reconnects to any connection server, and sends its last seen comment ID. The server replays newer entries from the ring buffer, then switches to live. If the gap is older than the buffer, it shows the latest 50 and a "some comments skipped" marker. Comments are idempotent by ID on the client.',
    'Two levels: the dispatcher sends one batch per subscribed connection server (at most a few hundred), and each server fans out in memory to its local viewers. Subscriptions are per server, not per viewer. Quantify: about 200 server messages per batch instead of 2 million.',
    'No. Nobody can read 2,000 per second. Sample to about 10 per second per viewer with priority for broadcaster, moderators and the viewer\'s own comments and friends, and batch into frames every 250 ms. The full stream remains in the store for moderation and replay.',
    'Tombstone event on the same per-video path, so it arrives after the comment and in order; clients remove by ID; the ring buffer drops it so backfill never resurrects it. Comments held by the automatic filter are never broadcast in the first place.',
    'Promise one consistent order per video: the order of IDs assigned at the video\'s log partition. Viewers who are sampled differently see different subsets, but in the same relative order. Global causal order across regions is not worth the latency; mention that clients sort by ID within a batch.',
  ],
  pitfalls: [
    'Delivering every comment to every viewer on a huge stream and never questioning whether anyone can read it.',
    'Having the publishing service look up and message each viewer individually instead of fanning out through connection servers.',
    'Loading backfill from the durable database on every join, which melts it when a big stream starts.',
    'Unbounded per-connection send buffers, so slow mobile clients exhaust server memory during spikes.',
  ],
};

export default approach;
