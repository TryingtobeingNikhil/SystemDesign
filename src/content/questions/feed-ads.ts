import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'feed-ads',
  title: 'Design ad delivery for a social feed',
  summary: 'Let advertisers run budgeted, targeted campaigns, pick the right ad for each feed slot in milliseconds, and bill impressions exactly once.',
  difficulty: 'Expert',
  minutes: 60,
  topic: 'Search & ranking',
  skills: ['Ranking', 'Data modeling', 'Stream processing', 'Counting & aggregation', 'Idempotency', 'Caching'],
  prompt: {
    context: 'Businesses create ad campaigns with a daily budget, a bid, a target audience and a creative. As people scroll their feed, every few posts there is an ad slot, and the system has to choose which ad (if any) to show, charge the right advertiser for what was actually seen, and keep each campaign spending smoothly through the day.',
    requirements: [
      'Advertisers create and edit campaigns: daily budget, schedule, bid per thousand impressions or per click, targeting (location, age range, interests) and creatives that pass review.',
      'When the feed requests ads for a viewer, return eligible ads ranked by an auction that combines bid and predicted engagement, within the latency budget.',
      'Enforce frequency caps (for example at most 3 impressions per user per campaign per day) and pace spend so a daily budget lasts the whole day.',
      'Record impressions and clicks once each for billing, and show advertisers their spend within minutes.',
    ],
    constraints: [
      '1 million active campaigns with 5 million ads; targeting and budgets change many times a day.',
      'Peak 200,000 ad requests per second, each filling 2 to 3 slots; ad selection p99 under 50 ms.',
      'Peak 300,000 impressions and 3,000 clicks per second.',
      'A campaign may overspend its daily budget by at most 2%, and anything beyond the budget is never billed.',
      'Advertiser reports may lag by up to 5 minutes; billing must be exact.',
    ],
    outOfScope: ['Training the click prediction model', 'Invoicing and payment collection', 'Conversion tracking beyond clicks'],
  },
  followUps: [
    { question: 'A campaign with a $100 daily budget is eligible for millions of users. How do you stop it from spending everything in the first ten minutes?' },
    { question: 'The ad server picks an ad, but the viewer scrolls past before it ever appears on screen. When exactly do you charge?' },
    { question: 'How do you enforce "at most 3 impressions per user per campaign per day" across hundreds of ad servers without a network call per candidate?' },
    { question: 'The impression stream is replayed after a consumer crash. How do you avoid billing an impression twice?' },
    { question: 'An advertiser pauses a campaign. How quickly does it stop serving, and what can it still be charged for?' },
  ],
  related: ['news-feed', 'ab-testing-platform', 'rate-limiter', 'distributed-log'],
};

export default question;
