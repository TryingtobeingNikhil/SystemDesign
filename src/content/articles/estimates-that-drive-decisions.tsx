import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'estimates-that-drive-decisions',
  title: 'Estimates that drive decisions',
  summary: 'Back-of-envelope numbers worth computing (peak QPS, storage growth, fan-out, working set, bandwidth) and how to skip the ones that change nothing.',
  kind: 'guide',
  minutes: 11,
  published: '2026-12-06',
  skills: ['Estimation', 'Fan-out', 'Caching', 'Blob storage & CDN'],
  practice: ['url-shortener', 'microblog-timeline', 'video-streaming', 'chat-app', 'photo-sharing-app', 'key-value-store'],
  furtherReading: [
    { title: 'Non-Abstract Large System Design', publisher: 'Google SRE Workbook', url: 'https://sre.google/workbook/non-abstract-design/', note: 'Shows estimates being redone at each stage of a design and used to size machines, which is the habit this article is about.' },
    { title: 'Designs, Lessons and Advice from Building Large Distributed Systems', publisher: 'Jeff Dean (Google), Stanford talk slides', url: 'https://static.googleusercontent.com/media/research.google.com/en//people/jeff/stanford-295-talk.pdf', note: 'The talk that popularised a short table of latency numbers and the practice of estimating a design before building it.' },
    { title: 'Napkin Math', publisher: 'Simon Eskildsen, GitHub', url: 'https://github.com/sirupsen/napkin-math', note: 'Measured throughput and latency figures for memory, disk, network and common operations, with exercises for practising estimates.' },
    { title: 'Latency Numbers Every Programmer Should Know (interactive)', publisher: 'Colin Scott, UC Berkeley', url: 'https://colin-scott.github.io/personal_website/research/interactive_latency.html', note: 'A year slider that shows how memory, SSD and network latencies have shifted, handy for sanity-checking older rules of thumb.' },
  ],
};

export default function Article() {
  return <>
    <p>A lot of interview estimation is theatre. Someone multiplies daily users by requests per user, divides by 86,400, writes &ldquo;~11,574 QPS&rdquo; on the board, and then draws exactly the design they were going to draw anyway. The number changed nothing, so it was wasted time.</p>
    <p>An estimate is worth computing only if a plausible answer on one side would make you draw something different from a plausible answer on the other. This guide covers the handful of numbers that regularly cross that line, shows how to get each one in under a minute, and gives you permission to skip the rest.</p>

    <h2>The test: what would change?</h2>
    <p>Before you compute anything, say the decision out loud: &ldquo;If peak writes are under a few thousand per second, one primary database handles it. If they are far above that, I need to shard or buffer.&rdquo; Now the estimate has a job. You only need enough precision to land on one side of the threshold, which usually means one significant figure and a power of ten.</p>
    <p>If you cannot name a decision, skip the number and say so: &ldquo;Reads per paste do not change the shape here; any reasonable value is cache-friendly.&rdquo; Interviewers generally respect that more than a page of arithmetic.</p>

    <h3>A small set of anchors</h3>
    <p>You do not need a big table memorised. These rough anchors cover most interview decisions:</p>
    <ul>
      <li>One day is about 10<sup>5</sup> seconds (86,400). One month is about 2.5 &times; 10<sup>6</sup> seconds. One year is about 3 &times; 10<sup>7</sup>.</li>
      <li>A single well-indexed relational primary handles thousands of simple writes per second and tens of thousands of point reads from memory. Treat &ldquo;~5,000 writes/s&rdquo; as the point where you start asking questions.</li>
      <li>An in-memory cache node serves on the order of 100,000 simple operations per second.</li>
      <li>A server has tens to a few hundred GB of RAM. A disk or SSD holds a few TB to tens of TB.</li>
      <li>A server NIC moves roughly 10 to 25 Gbit/s, which is about 1 to 3 GB/s in practice.</li>
      <li>Same-datacentre round trip: about half a millisecond. Cross-continent: tens of milliseconds. Across an ocean: 100 ms or more.</li>
    </ul>
    <p>These are deliberately round. Hardware varies, and the further reading has measured values if you want them. The point is to know which side of a threshold you are on.</p>

    <h2>1. Peak QPS, not average</h2>
    <p>Average QPS is the number people compute. Peak QPS is the one that sizes your system. Traffic follows daily cycles, and many products have spikes on top: a goal in a football match, a sale starting at noon, a push notification sent to everyone at once.</p>
    <p>A quick rule: peak is often 2 to 3&times; the daily average for consumer traffic with a normal daily cycle, and 10&times; or more for anything event-driven. If the prompt gives a peak, use it. If not, state your multiplier.</p>
    <p><strong>Mini example, <Q slug="url-shortener">URL shortener</Q>:</strong> 10 million new aliases a month is 10<sup>7</sup> / 2.5 &times; 10<sup>6</sup> &asymp; 4 writes per second on average, maybe 40 at peak. That number <em>does</em> drive a decision: it says alias creation needs no sharding, no queue, and no clever coordination. Redirects at 100 per alias is about 400 per second on average and a few thousand at peak, which a small cache absorbs. Two numbers, two decisions, done in a minute.</p>

    <h2>2. Storage growth over the retention period</h2>
    <p>Compute total stored bytes over the time the data must live: rows per day &times; bytes per row &times; days retained &times; replication factor. Then compare against the capacity of one machine.</p>
    <ul>
      <li>Under a few hundred GB: one node (with replicas) can hold it. Partitioning is optional.</li>
      <li>Several TB: you will partition, so pick the partition key now. See <ArticleLink slug="partitioning-and-ordering">partitioning and ordering</ArticleLink>.</li>
      <li>Hundreds of TB or more, mostly large immutable objects: put bodies in object storage and keep only metadata in a database.</li>
    </ul>
    <p><strong>Mini example, <Q slug="photo-sharing-app">photo sharing</Q>:</strong> 10 million uploads a day at 2 MB each, stored in three sizes adding roughly 50% more, is about 30 TB a day, or around 10 PB a year before replication. That single estimate decides that photo bytes live in blob storage behind a CDN, that the metadata store only holds ~1 KB rows (about 4 TB a year, fine for a partitioned database), and that the cost conversation is about cold-tier storage, not database choice.</p>
    <p>Do not forget the multiplier you control: three replicas or erasure coding at 1.4&times; is a real design decision, and stating it shows you know bytes on disk are not bytes uploaded.</p>

    <h2>3. Fan-out multiplication</h2>
    <p>This is the estimate people most often skip and the one that most often changes the design. Whenever one action causes work for many recipients (followers, group members, subscribers, watchers), multiply.</p>

    <Diagram figure="FIG. 2" spec={{
      caption: 'Fan-out multiplication on a microblog: 5,000 posts per second become about a million timeline inserts per second, and one celebrity post alone becomes tens of millions.',
      nodes: [
        { id: 'author', label: 'Author', kind: 'client', col: 0, row: 1 },
        { id: 'api', label: 'Post API', kind: 'service', col: 1, row: 1 },
        { id: 'q', label: 'Fan-out queue', kind: 'queue', col: 2, row: 1 },
        { id: 'w', label: 'Fan-out workers', kind: 'worker', col: 3, row: 1, accent: true },
        { id: 'tl', label: 'Timeline cache', kind: 'cache', col: 4, row: 1 },
        { id: 'n1', label: '5k posts/s', kind: 'note', col: 1, row: 0 },
        { id: 'n2', label: 'x200 followers = 1M/s', kind: 'note', col: 3, row: 0 },
        { id: 'n3', label: 'celebrity: 50M', kind: 'note', col: 3, row: 2 },
      ],
      edges: [
        { from: 'author', to: 'api', label: 'post', step: 1 },
        { from: 'api', to: 'q', label: 'enqueue', style: 'async', step: 2 },
        { from: 'q', to: 'w', label: 'consume', style: 'async', step: 3 },
        { from: 'w', to: 'tl', label: 'insert x N', step: 4 },
      ],
    }} />

    <p><strong>Mini example, <Q slug="microblog-timeline">microblog timeline</Q>:</strong> 5,000 posts per second at peak sounds manageable. Multiply by an average of 200 followers and it becomes a million timeline inserts per second. That alone says fan-out must be asynchronous and the timeline store must be partitioned. Now look at the tail: one account with 50 million followers turns a single post into 50 million inserts. At a million inserts per second across the whole fleet, that one post would take most of a minute and starve everyone else. That number is what justifies the hybrid design in <ArticleLink slug="fan-out-and-realtime-delivery">fan-out and real-time delivery</ArticleLink>, where very large accounts are merged in at read time instead.</p>
    <p>The same multiplication shows up in group <Q slug="chat-app">chat</Q> (messages &times; members), live comments (comments &times; viewers), and notifications (events &times; subscribed devices). Always look at both the average and the maximum fan-out; the average sizes the fleet and the maximum shapes the design.</p>

    <h2>4. Working set vs memory</h2>
    <p>Total data size is rarely what decides whether a cache works. The working set is: the data touched in a typical window, say an hour or a day. If the hot working set fits in the memory of a few cache nodes, a cache will have a high hit rate and the database sees mostly misses. If it does not, caching helps less than you hope.</p>
    <p><strong>Mini example, <Q slug="key-value-store">key-value store</Q>:</strong> 2 TB of data, but 90% of reads hit 5% of keys. The hot set is about 100 GB, which fits in RAM across two or three nodes. So an in-memory tier in front of disk is worth it, and you should spend your time on what happens when one of those hot keys gets much hotter (see <ArticleLink slug="caching-and-hot-keys">caching and hot keys</ArticleLink>). If reads were uniform across all 2 TB, you would instead size for disk reads and maybe skip the cache entirely.</p>
    <p>For a skewed workload, a useful default to state is &ldquo;the top 20% of items take most reads&rdquo;, then compute what 20% costs in RAM. If that number is absurd, say so and pick a smaller hot set.</p>

    <h2>5. Bandwidth</h2>
    <p>Bandwidth is the estimate that matters most for media, and almost never for text. Compute bytes per second at peak, convert to bits, and compare with what one server or one region can push.</p>
    <p><strong>Mini example, <Q slug="video-streaming">video streaming</Q>:</strong> 1 million concurrent viewers at an average of 5 Mbit/s is 5 Tbit/s. A single server with a 25 Gbit/s NIC can serve about 5,000 such streams if nothing else limits it. You would need at least 200 servers just for egress, more with headroom, and they need to be close to viewers. That estimate is what makes a CDN with regional caches not optional, and it moves the interesting questions to cache hit rate on popular titles and origin protection for the long tail.</p>
    <p>For contrast, a chat message is about 1 KB. Even 100,000 messages per second with an average fan-out of 10 is about 1 GB/s across the whole fleet, which spread over many gateways is unremarkable. Saying &ldquo;bandwidth is not the constraint here&rdquo; with that one-line justification is a complete answer.</p>

    <Callout title="Try it on paper" tone="try">
      <p>Open <Q slug="chat-app">the chat app</Q> and, before drawing any boxes, write exactly three estimates on the page, each followed by an arrow and the decision it drives. One must involve fan-out, one must involve storage over a retention period, and one must be a number you decide <em>not</em> to compute, with a sentence saying why it would not change the design. Give yourself five minutes.</p>
    </Callout>

    <h2>Numbers to skip</h2>
    <Compare headers={['Number', 'Worth computing when', 'Skip it when']} rows={[
      ['Average QPS', 'You need it as a step toward peak, or the system is batch and averages matter', 'You already have a peak, or both plausible values land under the same threshold'],
      ['Exact row size', 'Rows are large or numerous enough that storage crosses a machine boundary', 'A rough "about 1 KB" puts you comfortably on one side'],
      ['Server count', 'The interviewer asks for cost, or the count changes how you coordinate (1 vs 1,000 nodes)', 'It is just total QPS divided by a guess about per-server capacity'],
      ['Read/write ratio', 'It decides whether to cache, denormalise, or fan out on write', 'Reads clearly dominate and nothing else hinges on the exact ratio'],
      ['Latency budget', 'Several sequential hops, a cross-region call, or a tight p99 target are involved', 'There is one hop to a nearby store'],
    ]} />
    <p>Server count is the classic waste. &ldquo;40,000 QPS / 2,000 per server = 20 servers&rdquo; tells nobody anything they could not already guess, and the per-server figure is invented anyway. Spend the minute on fan-out or working set instead.</p>

    <h2>How to present estimates</h2>
    <ol>
      <li><strong>State the decision first.</strong> &ldquo;I want to know whether one primary can take the writes.&rdquo;</li>
      <li><strong>Show the inputs and round aggressively.</strong> &ldquo;10 million a month, about 4 per second, call it 40 at peak.&rdquo;</li>
      <li><strong>Land on a side of the threshold.</strong> &ldquo;Far below a few thousand, so one primary, no sharding needed for writes.&rdquo;</li>
      <li><strong>Write it next to the component it affects.</strong> On paper, a small note beside the box (&ldquo;40 w/s peak&rdquo;) keeps the number connected to the decision, the way worked approaches on this site pair every estimate with the decision it drives.</li>
    </ol>
    <p>And revisit. When a follow-up changes an assumption (10&times; traffic, a new region, longer retention), redo only the estimates that touch it. If a number crosses a threshold, your sketch should change; if it does not, say so and move on.</p>

    <Callout title="Common mistake" tone="warning">
      <p>Mixing bits and bytes, or per-day and per-second, halfway through. Write units on every line. A factor of 8 or 86,400 is the difference between &ldquo;one server&rdquo; and &ldquo;a fleet&rdquo;.</p>
    </Callout>

    <Takeaways items={[
      'Name the decision before computing a number; if none would change, skip it and say why.',
      'Size for peak, not average, and state your peak multiplier.',
      'Storage is rows times size times retention times replication; compare it to one machine.',
      'Always multiply by fan-out, and check the maximum as well as the average.',
      'Caches are decided by the hot working set, not total data size.',
      'Bandwidth decides media designs and almost never decides text ones.',
      'Round to one significant figure, write units on every line, and put each number next to the box it affects.',
    ]} />
  </>;
}
