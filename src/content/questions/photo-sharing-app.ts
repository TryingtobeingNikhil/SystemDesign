import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'photo-sharing-app',
  title: 'Design a photo sharing app',
  summary: 'Let people post photos from their phones, follow each other, and scroll a home feed of the people they follow.',
  difficulty: 'Intermediate',
  minutes: 45,
  topic: 'Feeds & social graphs',
  skills: ['Blob storage & CDN', 'Fan-out', 'API design', 'Data modeling', 'Caching', 'Estimation'],
  prompt: {
    context: 'Someone takes a photo on their phone, adds a caption and posts it. Their followers open the app later and scroll a home feed of recent posts from everyone they follow, with images that load as fast as they scroll.',
    requirements: [
      'Upload a photo with a caption from a mobile app and publish it as a post.',
      'Follow and unfollow other accounts.',
      'Show a home feed of recent posts from followed accounts, newest first, paginated.',
      'Show a profile grid of one account\'s posts.',
    ],
    constraints: [
      '200 million daily active users; 50 million new posts a day, peaking at about 2,000 posts per second.',
      'Originals average 3 MB from the phone; the app displays 4 sizes (150 px thumbnail up to 1080 px).',
      'Each active user opens the feed about 20 times a day; feed metadata p99 under 300 ms, not counting image download.',
      'The median account has 200 followers; a few thousand accounts have over 10 million.',
      'A new post should reach followers\' feeds within 10 seconds for ordinary accounts.',
    ],
    outOfScope: ['Video and stories', 'Ranking the feed (keep it reverse-chronological)', 'Comments, likes and direct messages'],
  },
  followUps: [
    { question: 'A user on a weak mobile connection uploads a 12 MB photo and the connection drops at 80%. What happens next?' },
    { question: 'Where do the smaller image sizes come from, and what does a follower see if they open the post before those sizes exist?' },
    { question: 'An account with 80 million followers posts a photo. How does that post reach their followers\' feeds?' },
    { question: 'A user unfollows someone. Do that account\'s posts disappear from the feed, and how quickly?' },
    { question: 'A photo goes viral in a region far from where it was uploaded. How do the image bytes reach those viewers fast, and what does that cost?' },
  ],
  related: ['photo-library', 'microblog-timeline', 'news-feed', 'video-streaming'],
};

export default question;
