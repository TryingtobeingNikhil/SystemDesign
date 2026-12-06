import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'news-feed',
  title: 'Design a ranked news feed',
  summary: 'Assemble a personalized, ranked feed from friends, pages and groups while respecting who is allowed to see each post.',
  difficulty: 'Advanced',
  minutes: 50,
  topic: 'Feeds & social graphs',
  skills: ['Ranking', 'Fan-out', 'Caching', 'Security', 'Data modeling', 'Estimation'],
  prompt: {
    context: 'When someone opens a social app, they see a feed of posts from friends, pages they follow and groups they belong to, ordered by what they are most likely to care about rather than by time. Every post has an audience set by its author (public, friends, friends except some people, a group), and people block each other.',
    requirements: [
      'Return a ranked feed mixing posts from friends, followed pages and joined groups.',
      'Never show a post to someone outside its audience, and never show posts between users who have blocked each other.',
      'Paginate within a feed session without duplicates or skipped posts, even while new posts arrive.',
      'Let a pull-to-refresh bring in newer posts as a new session.',
    ],
    constraints: [
      '500 million daily active users, each opening the feed about 10 times a day; peak 150,000 first-page requests per second.',
      'A typical user has 400 friends, follows 50 pages and belongs to 20 groups; their sources produce 1,500 to 3,000 eligible posts over the last two days.',
      'The full ranking model costs about 0.2 ms of compute per candidate; first page p99 under 500 ms end to end.',
      'Audience changes, unfriends and blocks must apply from the next feed request onward.',
      'A page holds 10 posts; a session lasts about 5 minutes and rarely goes past 100 posts.',
    ],
    outOfScope: ['Ads in the feed', 'Training the ranking models', 'Comments and reaction counts on posts'],
  },
  followUps: [
    { question: 'A user scrolls to page 3 while new posts keep arriving. How do you avoid showing duplicates or skipping posts?' },
    { question: 'Alice changes a post from Public to Friends after it was already picked as a candidate for Bob, who is not her friend. What stops Bob from seeing it?' },
    { question: 'Ranking takes 400 ms at peak. What do you cut, cache or precompute to get the first page out faster?' },
    { question: 'How do you stop one content type or one very active friend from filling the whole first page?' },
  ],
  related: ['microblog-timeline', 'feed-ads', 'ab-testing-platform', 'top-k-rankings'],
};

export default question;
