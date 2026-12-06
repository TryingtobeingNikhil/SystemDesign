import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'web-analytics',
  title: 'Design a website analytics pipeline and dashboard',
  summary: 'Collect page views from a JS snippet on 200,000 sites, build sessions, and serve fast traffic dashboards to site owners.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Data pipelines & analytics',
  skills: ['Stream processing', 'Batch processing', 'Counting & aggregation', 'Data modeling', 'Hot keys', 'API design'],
  prompt: {
    context: 'Site owners paste a small script into their pages and then open a dashboard to see how many people visited, which pages they read, where they came from and how long they stayed. A "right now" panel shows how many visitors are on the site at this moment.',
    requirements: [
      'Collect page views and custom events from a JavaScript snippet without slowing the page.',
      'Group a visitor\'s events into sessions that end after 30 minutes of inactivity.',
      'Show page views, unique visitors, sessions, bounce rate and average session length over any date range, broken down by page, referrer, country and device, with filters.',
      'Show visitors active in the last 5 minutes, updated every few seconds.',
    ],
    constraints: [
      '200,000 sites; 50,000 events per second on average, 300,000 at peak. The largest site sends 30% of all events.',
      'A visitor is identified by a random first-party ID stored in the browser; some browsers clear it daily.',
      'Dashboard reports for the last 30 days should load in under 2 seconds at p95.',
      'Realtime panel within 1 minute of the event; daily reports may be corrected for up to 24 hours.',
      'Unique visitor counts within 2% are acceptable. Raw events are kept for 13 months, aggregates for 5 years.',
    ],
    outOfScope: ['Ad attribution and conversion modeling', 'Per-user journey and funnel analysis', 'Billing and account management'],
  },
  followUps: [
    { question: 'How does the snippet send events so the page stays fast and events are not lost when the visitor closes the tab?' },
    { question: 'A site owner picks a 30-day range. Why can you not add up 30 daily unique-visitor counts, and what do you store instead?' },
    { question: 'Where do you build sessions, and what happens when a session crosses midnight or its events arrive out of order?' },
    { question: 'The largest site sends 90,000 events per second at peak. Where does that hurt in ingestion and in queries?' },
    { question: 'An owner filters by country = Germany, device = mobile and page = /pricing together. Can pre-built rollups answer that, and if not, what does?' },
  ],
  related: ['ab-testing-platform', 'metrics-aggregation', 'most-shared-articles', 'page-viewer-count'],
};

export default question;
