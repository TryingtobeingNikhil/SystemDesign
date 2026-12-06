/**
 * Study paths: short, ordered routes through guides and practice questions.
 * Each step is either a Learn article or a question. Validated by `npm run content:check`.
 */
export interface StudyPath {
  slug: string;
  title: string;
  summary: string;
  steps: { kind: 'article' | 'question'; slug: string }[];
}

const a = (slug: string) => ({ kind: 'article' as const, slug });
const q = (slug: string) => ({ kind: 'question' as const, slug });

export const paths: StudyPath[] = [
  {
    slug: 'first-sketches',
    title: 'First sketches',
    summary: 'Learn the practice loop on problems with one clear read path and one clear write path.',
    steps: [a('paper-first-interview'), q('url-shortener'), a('estimates-that-drive-decisions'), q('pastebin'), a('caching-and-hot-keys'), q('weather-app'), q('rate-limiter')],
  },
  {
    slug: 'realtime-and-feeds',
    title: 'Real-time and feeds',
    summary: 'Move from one-to-one delivery to timelines, ranked feeds and live counters.',
    steps: [a('fan-out-and-realtime-delivery'), q('chat-app'), q('microblog-timeline'), q('news-feed'), q('live-comments'), a('counting-at-scale'), q('live-like-updates'), q('page-viewer-count')],
  },
  {
    slug: 'money-and-inventory',
    title: 'Money and inventory',
    summary: 'Never sell the same thing twice and never move money twice, even when clients retry.',
    steps: [a('consistency-and-idempotency'), a('reservations-and-contention'), q('hotel-booking'), q('limited-giveaway'), q('concurrent-stream-limits'), q('wire-transfer-api'), q('card-payments')],
  },
  {
    slug: 'pipelines-and-streams',
    title: 'Pipelines and streams',
    summary: 'Queues, logs and windows: the plumbing behind analytics, monitoring and rankings.',
    steps: [a('queues-retries-dead-letters'), q('message-queue'), a('partitioning-and-ordering'), q('distributed-log'), q('most-shared-articles'), q('metrics-aggregation'), q('web-analytics')],
  },
  {
    slug: 'location-and-marketplaces',
    title: 'Location and marketplaces',
    summary: 'Index the map, follow moving things, and match supply with demand.',
    steps: [a('geospatial-indexing'), q('nearby-search'), q('ride-tracking-eta'), q('dispatch-matching'), q('surge-pricing'), q('marketplace-listings')],
  },
  {
    slug: 'storage-deep-end',
    title: 'Storage deep end',
    summary: 'Read two classic papers with a pencil, then design the systems they inspired.',
    steps: [a('case-study-dynamo-paper'), q('key-value-store'), q('database-control-plane'), a('case-study-haystack-photo-storage'), q('photo-library'), q('file-sync')],
  },
];
