import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'web-crawler',
  title: 'Design a web crawler',
  summary: 'Fetch a billion pages a month politely: respect robots.txt and per-host limits, skip duplicates, and recrawl wisely.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Distributed infrastructure',
  skills: ['Scheduling', 'Rate limiting', 'Sharding & partitioning', 'Message queues', 'Back-pressure', 'Estimation'],
  prompt: {
    context: 'A search team needs fresh copies of public web pages to build an index. Starting from a seed list, the crawler fetches pages, follows links to find more, and comes back later to pick up changes, without ever hammering a website or ignoring its crawling rules.',
    requirements: [
      'Starting from seed URLs, fetch HTML pages, extract links, and discover new URLs.',
      'Obey robots.txt and never send more than one request per second to a host unless its robots.txt allows more.',
      'Store each fetched page with its URL, fetch time, and HTTP metadata for the indexing team.',
      'Recrawl known pages on a schedule that reflects how often they change.',
    ],
    constraints: [
      'Target 1 billion page fetches a month, with peaks around 1,000 fetches per second.',
      'Average page 100 KB of HTML; about 10 million distinct hosts; 1 million seed URLs.',
      'Roughly 30% of fetched pages are exact or near duplicates of pages already stored.',
      'Some pages (news front pages) change hourly; most change less than once a month.',
      'Each discovered page links to about 50 URLs, most already known.',
    ],
    outOfScope: ['Rendering JavaScript-heavy pages', 'Building the search index and ranking', 'Images, video and other non-HTML content'],
  },
  followUps: [
    { question: 'robots.txt for a host times out or returns a 5xx error. Do you crawl that host? What do you cache, and for how long?' },
    { question: 'How do you keep any host at one request per second while still keeping 1,000 fetches per second flowing overall?' },
    { question: 'The same article shows up under 40 URLs (tracking parameters, mirrors, print views). How do you avoid fetching and storing all of them?' },
    { question: 'You have a fixed fetch budget. How do you decide when each known URL is due for a recrawl?' },
    { question: 'A fetcher machine crashes while holding thousands of leased URLs. What happens to them, and could any host get hit twice as hard?' },
  ],
  related: ['job-scheduler', 'rate-limiter', 'message-queue', 'sort-large-dataset'],
};

export default question;
