import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'video-streaming',
  title: 'Design a video upload and streaming service',
  summary: 'Accept creator uploads, turn them into adaptive streams, and start playback fast for millions of viewers.',
  difficulty: 'Intermediate',
  minutes: 40,
  topic: 'Caching & read paths',
  skills: ['Blob storage & CDN', 'Batch processing', 'Message queues', 'Estimation', 'Data modeling', 'Hot keys'],
  prompt: {
    context: 'Creators upload videos from phones and laptops, often on shaky connections. Viewers press play on a phone on a train, a laptop on office wifi, or a living-room TV, and expect the picture to start almost immediately and keep going without a spinner even when their bandwidth changes.',
    requirements: [
      'A creator can upload a video file up to 4 hours long and see its processing status.',
      'Each upload is converted into formats and quality levels that phones, browsers and TVs can play.',
      'A viewer can start playback and the quality adapts to their current bandwidth without stopping.',
      'Each video has a watch page with title, description, thumbnail, duration and creator.',
    ],
    constraints: [
      '500,000 uploads a day, averaging 10 minutes and about 800 MB per source file.',
      '200 million plays a day; at the evening peak about 10 million streams run at once, averaging 4 Mbps.',
      'Popularity is very skewed: about 5% of videos account for 80% of watch time.',
      'Playback should start within 2 seconds at p90; a 10-minute upload should be watchable within 15 minutes.',
      'Uploaded videos are never lost once the creator sees "upload complete".',
    ],
    outOfScope: ['Recommendations and search', 'Comments, likes and subscriptions', 'Live streaming', 'DRM license servers and ads'],
  },
  followUps: [
    { question: 'A creator\'s 3 GB upload drops at 90% on a mobile connection. What does your upload path do when they reconnect?' },
    { question: 'A viewer\'s bandwidth falls from 8 Mbps to 1.5 Mbps halfway through a video. Which component notices, and what changes?' },
    { question: 'A huge creator publishes a new video and 2 million people press play in the first ten minutes. Where does that load land?' },
    { question: 'Most of the catalog is almost never watched, but you store every quality level for every video. How would you cut that cost without hurting popular videos?' },
  ],
  related: ['photo-sharing-app', 'file-sync', 'concurrent-stream-limits'],
};

export default question;
