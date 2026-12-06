import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'fan-out-and-realtime-delivery',
  title: 'Fan-out and real-time delivery',
  summary: 'Fan-out on write vs read vs hybrid, celebrity skew, choosing WebSocket, SSE or mobile push, connection gateways and subscription registries, coalescing updates, and backfill on reconnect.',
  kind: 'pattern',
  minutes: 13,
  published: '2026-12-06',
  skills: ['Fan-out', 'Push & WebSockets', 'Hot keys', 'Message queues', 'Back-pressure'],
  practice: ['microblog-timeline', 'news-feed', 'chat-app', 'live-comments', 'live-like-updates', 'stock-price-feed', 'notification-service'],
  furtherReading: [
    { title: 'Timelines at Scale', publisher: 'Raffi Krikorian (Twitter), QCon talk on InfoQ', url: 'https://www.infoq.com/presentations/Twitter-Timeline-Scalability/', note: 'A Twitter engineer describes pushing tweets into cached follower timelines on write and the special handling large accounts needed.' },
    { title: 'Real-time Messaging', publisher: 'Slack Engineering', url: 'https://slack.engineering/real-time-messaging/', note: 'How Slack routes messages to online users through gateway servers that hold WebSocket connections and channel servers that own subscriptions.' },
    { title: 'Using server-sent events', publisher: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events', note: 'The browser API for one-way streams, including automatic reconnection and the last event id that makes resuming a stream simple.' },
    { title: 'The WebSocket API', publisher: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API', note: 'Reference for full-duplex browser connections, useful when deciding whether you need client-to-server messages on the same channel.' },
  ],
};

export default function Article() {
  return <>
    <p>Fan-out is what happens when one event has many audiences. A post reaches followers, a message reaches group members, a price tick reaches watchers, a like count reaches everyone looking at the post. The design questions are always the same two: <strong>when</strong> do you do the per-recipient work (at write time or at read time), and <strong>how</strong> does the result reach a recipient who is online right now?</p>
    <p>The first question is about storage and compute. The second is about connections. They are often tangled in interviews, so this article treats them separately and then joins them up.</p>

    <h2>When to fan out</h2>
    <h3>Fan-out on write (push)</h3>
    <p>When someone posts, a background job copies a reference to the post into every follower&apos;s pre-built timeline. Reading a timeline becomes one cheap lookup. This is the right default when reads vastly outnumber writes, which is true of most feeds: people scroll far more than they post.</p>
    <p>The cost is write amplification. As <ArticleLink slug="estimates-that-drive-decisions">estimates that drive decisions</ArticleLink> shows, 5,000 posts per second with 200 followers each is a million timeline inserts per second, and much of that work is for people who will not open the app today.</p>
    <h3>Fan-out on read (pull)</h3>
    <p>Store each post once under its author. When a user opens their timeline, fetch recent posts from everyone they follow and merge them. Writes are trivial and nothing is wasted on inactive users. Reads are expensive: following 500 accounts means up to 500 lookups and a merge on every refresh, which is hard to keep under a couple of hundred milliseconds.</p>
    <h3>Hybrid, because of celebrity skew</h3>
    <p>Follower counts are extremely skewed. Most accounts have a few hundred followers; a handful have tens of millions. Pushing a post from a 50-million-follower account means 50 million inserts for one event, which delays every other post in the queue. Pulling for everyone makes every read slow.</p>
    <p>The usual answer: push for ordinary accounts, pull for very large ones. Pick a threshold (say 100,000 followers). Posts from accounts below it are fanned out on write. Posts from accounts above it are stored once, and at read time the timeline service merges the user&apos;s pre-built timeline with recent posts from the few large accounts they follow. A user follows at most a handful of such accounts, so the read-time merge stays small. Twitter described a design along these lines in the talk in further reading.</p>
    <p>Two refinements worth mentioning: skip fan-out to users who have not been active in weeks (build their timeline on demand when they return), and cap each stored timeline at a few hundred entries, since almost nobody scrolls further.</p>

    <Compare rows={[
      ['Fan-out on write', 'Reads far outnumber writes and follower counts are bounded', 'Write amplification, wasted work for inactive users, slow delivery for huge audiences'],
      ['Fan-out on read', 'Audiences are huge or writes are frequent relative to reads', 'Expensive, slower reads; merge cost grows with follow count'],
      ['Hybrid', 'Audience sizes are heavily skewed, as in most social graphs', 'Two code paths, a threshold to tune, and a merge step on read'],
    ]} />
    <p>Note that <Q slug="microblog-timeline">a microblog timeline</Q> and a <Q slug="news-feed">ranked news feed</Q> differ here. A timeline is mostly about this delivery problem. A ranked feed adds candidate generation and scoring, so the &ldquo;fan-out&rdquo; there often produces candidates rather than a final ordered list.</p>

    <h2>How to reach someone who is online</h2>
    <p>Everything above produces data in a store. For live features (<Q slug="chat-app">chat</Q>, <Q slug="live-comments">live comments</Q>, <Q slug="live-like-updates">live like counts</Q>, <Q slug="stock-price-feed">price tickers</Q>) the update also has to be pushed to a device in a second or two. Three channel types cover nearly every case.</p>
    <Compare headers={['Channel', 'Use it when', 'Watch out for']} rows={[
      ['WebSocket', 'Both directions matter on the same connection: chat, typing indicators, collaborative editing', 'Stateful connections to manage; proxies and load balancers must support upgrades and long idle times'],
      ['Server-sent events (SSE)', 'Updates flow one way to a browser: live comments, scores, counts, dashboards', 'One direction only (send actions over normal HTTP); browsers limit connections per domain over HTTP/1.1'],
      ['Mobile push (APNs, FCM)', 'The app is in the background or closed and the user should be told something', 'Best effort, rate limited, delayed by the OS; a nudge to open the app, not a data pipe'],
    ]} />
    <p>Long polling is still a reasonable fallback where persistent connections are blocked. For an interview, say which you chose and why in one sentence, and note that the app usually uses a socket when open and mobile push when closed, as in a <Q slug="notification-service">notification service</Q>.</p>

    <h2>Gateways and subscription registries</h2>
    <p>Persistent connections change the shape of the system. A single server can hold tens of thousands to a few hundred thousand idle connections, so 10 million online users means a fleet of a hundred or more connection servers. Put them in their own tier:</p>
    <ul>
      <li><strong>Connection gateways</strong> terminate WebSockets or SSE, authenticate, and keep a map of local connection to user and to topics. They hold no business logic, so they can be deployed and scaled independently and restarted without losing data.</li>
      <li><strong>A subscription registry</strong> records which gateway holds which subscriber: <code>topic or user &rarr; set of gateway ids</code>. Gateways register on connect and unregister on disconnect, with a TTL heartbeat so crashed gateways age out.</li>
      <li><strong>A publish path</strong>: when an event happens, a fan-out worker looks up the registry and sends one message per <em>gateway</em>, not per user. Each gateway then delivers locally to all its connections for that topic.</li>
    </ul>

    <Diagram figure="FIG. 5" spec={{
      caption: 'Real-time delivery: an event is stored, a fan-out worker asks the subscription registry which gateways hold watchers for the topic, and sends one message per gateway, which pushes to its local connections.',
      nodes: [
        { id: 'author', label: 'Sender', kind: 'client', col: 0, row: 1 },
        { id: 'api', label: 'Write API', kind: 'service', col: 1, row: 1 },
        { id: 'store', label: 'Message store', kind: 'store', col: 1, row: 2, note: 'seq per topic' },
        { id: 'bus', label: 'Event bus', kind: 'queue', col: 2, row: 1 },
        { id: 'fan', label: 'Fan-out worker', kind: 'worker', col: 3, row: 1, accent: true },
        { id: 'reg', label: 'Subscription registry', kind: 'cache', col: 3, row: 0, note: 'topic -> gateways' },
        { id: 'gw1', label: 'Gateway A', kind: 'edge', col: 4, row: 1 },
        { id: 'gw2', label: 'Gateway B', kind: 'edge', col: 4, row: 2 },
        { id: 'v1', label: 'Watchers', kind: 'client', col: 5, row: 1 },
        { id: 'v2', label: 'Watchers', kind: 'client', col: 5, row: 2 },
      ],
      edges: [
        { from: 'author', to: 'api', label: 'send', step: 1 },
        { from: 'api', to: 'store', label: 'append', step: 2 },
        { from: 'api', to: 'bus', label: 'publish', style: 'async', step: 3 },
        { from: 'fan', to: 'reg', label: 'who watches?', style: 'read', step: 4 },
        { from: 'bus', to: 'fan', label: 'consume', style: 'async' },
        { from: 'fan', to: 'gw1', label: '1 msg/gateway', style: 'async', step: 5 },
        { from: 'fan', to: 'gw2', style: 'async' },
        { from: 'gw1', to: 'v1', label: 'push', step: 6 },
        { from: 'gw2', to: 'v2', label: 'push' },
      ],
    }} />
    <p>The per-gateway trick is the key multiplier for live events. A stream with 2 million viewers spread across 200 gateways becomes 200 internal messages per update, not 2 million. Each gateway then does a cheap local loop. The registry entry for that topic is itself a hot key; it changes slowly, so gateways and fan-out workers can cache it for a few seconds (see <ArticleLink slug="caching-and-hot-keys">caching and hot keys</ArticleLink>).</p>
    <p>For one-to-one or small-group delivery like chat, the registry maps users to gateways instead of topics to gateways, and the shape is otherwise identical. Slack&apos;s post in further reading describes gateway servers and channel servers in this role.</p>

    <h2>Coalescing and throttling</h2>
    <p>Not every event deserves its own push. A popular post receiving 5,000 likes per second does not need 5,000 count updates per second sent to every viewer; nobody can read that fast, and it multiplies load by the audience size. Instead:</p>
    <ul>
      <li><strong>Coalesce</strong>: per topic, keep only the latest value and flush every 1 to 2 seconds. For counts, send the new total, not each increment. Clients just render the latest.</li>
      <li><strong>Throttle per connection</strong>: cap how many messages a single client receives per second. Slow clients get the latest state rather than a backlog.</li>
      <li><strong>Sample for huge audiences</strong>: for <Q slug="live-comments">live comments</Q> on a stream with millions of viewers, show each viewer a sampled subset at a readable rate (say 10 comments per second) rather than every comment.</li>
      <li><strong>Drop, do not queue, for slow consumers</strong>: if a gateway&apos;s send buffer for one connection fills, drop intermediate updates or disconnect. Unbounded buffers on a gateway are how one slow phone network turns into an out-of-memory crash for 50,000 users.</li>
    </ul>
    <p>Coalescing is a product decision as much as a technical one. Chat messages must not be coalesced or dropped. Like counts and viewer counts should be. Say which category each live update falls into.</p>

    <h2>Backfill on reconnect</h2>
    <p>Connections drop constantly: phones switch networks, laptops sleep, gateways get deployed. The push channel is therefore a <em>fast path</em>, not the source of truth. Design for gaps:</p>
    <ol>
      <li>Give every event a sequence number per topic or conversation (or a timestamp plus id) when it is stored.</li>
      <li>The client remembers the last sequence it rendered.</li>
      <li>On reconnect, the client sends that number, and the server returns everything after it from the store, then resumes live pushes. SSE has this built in through the last event id header.</li>
      <li>If the gap is huge (the client was away for a day), skip the replay and just reload the current state.</li>
    </ol>
    <p>Sequence numbers also let clients drop duplicates and reorder, since a fan-out pipeline that retries will occasionally deliver an event twice (see <ArticleLink slug="consistency-and-idempotency">consistency and idempotency</ArticleLink>). One subtle race: subscribe first, then fetch the backfill, then discard any live event with a sequence already seen. Doing it the other way round leaves a window where events are missed.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Sketch <Q slug="live-like-updates">live like updates</Q> for one post with 1 million people watching it and 5,000 likes per second arriving. Write the number of messages per second on every arrow, from the like button to the screens. Then add one coalescing step and rewrite the numbers. Finally, draw what happens when Gateway B restarts: how do its 5,000 viewers get the right count again?</p>
    </Callout>

    <Callout title="Common mistake" tone="warning">
      <p>Treating the WebSocket as the delivery guarantee. If the only copy of a chat message is the push in flight, a dropped connection loses it. Store first, push second, and backfill from the store on reconnect.</p>
    </Callout>

    <h2>Putting it together on the board</h2>
    <p>For any live or feed question, draw two lanes. The top lane is durable: write API, store with sequence numbers, event bus, fan-out workers, and (for feeds) per-user timelines with the hybrid threshold written beside them. The bottom lane is ephemeral: gateways, registry, client connections, with &ldquo;coalesce 1 s&rdquo; or &ldquo;never drop&rdquo; written on the push arrow. Then mark the reconnect path from client back to the store. With that picture, most follow-ups (a celebrity posts, a gateway dies, a client is slow, a user was offline for an hour) have an obvious place to point. Queue mechanics for the fan-out workers are in <ArticleLink slug="queues-retries-dead-letters">queues, retries and dead letters</ArticleLink>, and per-topic ordering in <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>.</p>

    <Takeaways items={[
      'Decide when per-recipient work happens: on write for read-heavy feeds, on read for huge audiences, hybrid for skewed graphs.',
      'Set a follower threshold for the hybrid and merge large accounts at read time; skip fan-out for inactive users.',
      'Pick WebSocket for two-way, SSE for one-way browser streams, and mobile push only to nudge a backgrounded app.',
      'Put connections in a gateway tier and send one internal message per gateway using a subscription registry.',
      'Coalesce and throttle counts and other replaceable state; never coalesce or drop messages users must see.',
      'Store before you push, number events per topic, and backfill from the last seen sequence on reconnect.',
    ]} />
  </>;
}
