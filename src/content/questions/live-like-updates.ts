import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'live-like-updates',
  title: 'Design live like count updates',
  summary: 'Push changing like counts to everyone looking at a post, without flooding phones when a post goes viral.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Real-time delivery',
  skills: ['Push & WebSockets', 'Fan-out', 'Back-pressure', 'Hot keys', 'Client design', 'Caching'],
  prompt: {
    context: 'When you look at a post, its like count ticks up while you watch, without refreshing. As you scroll, different posts come into view and should start updating, and posts you scrolled past should stop. The like counts themselves already exist in a separate counting service.',
    requirements: [
      'While a post is on screen, its displayed like count updates live.',
      'Updates start when a post scrolls into view and stop when it leaves view or the app goes to the background.',
      'A viewer\'s own like shows instantly and is never undone by a slightly stale update.',
      'The count on screen never jumps backwards because updates arrived out of order.',
    ],
    constraints: [
      '50 million clients connected at peak, each with about 5 posts on screen; scrolling changes about one subscription per client every 5 seconds.',
      'The counting service emits about 100,000 count changes per second in total; one viral post can change 50,000 times per second.',
      'A change should be visible on watching screens within 2 seconds.',
      'Clients have limited battery and bandwidth: no more than one update per post per second is useful.',
    ],
    outOfScope: ['How likes are recorded and counted durably', 'Comments and other live features', 'Notifications to the post author'],
  },
  followUps: [
    { question: 'A viral post gets 50,000 likes per second. How many messages does each watching client receive?' },
    { question: 'A user scrolls quickly past 30 posts in 10 seconds. What subscription traffic does that create, and where is it absorbed?' },
    { question: 'An update saying 1,000 arrives after one saying 1,005. What does the client show, and how does it know?' },
    { question: 'A connection server holding 200,000 clients restarts. What do those clients see, and what load hits the rest of the system?' },
    { question: 'Would you push updates at all for a post with three viewers, or just let clients poll? Where is the crossover?' },
  ],
  related: ['like-counter', 'page-viewer-count', 'live-comments', 'stock-price-feed'],
};

export default question;
