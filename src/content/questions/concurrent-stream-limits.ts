import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'concurrent-stream-limits',
  title: 'Limit simultaneous streams per account',
  summary: 'Enforce a per-plan cap on how many devices stream at once, despite races, crashed players and multiple regions.',
  difficulty: 'Expert',
  minutes: 40,
  topic: 'Distributed infrastructure',
  skills: ['Concurrency control', 'Consistency models', 'Failure detection', 'Idempotency', 'Replication & consensus', 'Sharding & partitioning'],
  prompt: {
    context: 'A video subscription service sells plans that allow 1, 2 or 4 screens to play at the same time. When a family member presses play on one screen too many, they should see a clear message listing which devices are watching, with an option to stop one. Paying customers should never be blocked by a phone that died in a tunnel an hour ago.',
    requirements: [
      'Before playback starts, admit or refuse the stream based on the account\'s plan limit and its currently active streams.',
      'When refusing, return the list of active devices, and let the user stop a stream on another device remotely.',
      'Free a slot when playback stops normally, and also when a device crashes or loses its network.',
      'A device that restarts playback (after a crash, or moving to the next episode) must not take a second slot.',
    ],
    constraints: [
      '250 million accounts; up to 40 million streams playing at once at the global evening peak.',
      'Average session about 45 minutes; play starts peak around 15,000 per second, and 100,000 per second during a major premiere.',
      'The admission check may add at most 100 ms to playback start at p99.',
      'A slot held by a vanished device must free itself within about 2 minutes.',
      'Brief over-admission (one extra stream for under a minute) is tolerable; systematic over-admission is not. Streams are served from 3 regions, and accounts are occasionally used from two regions at once.',
    ],
    outOfScope: ['DRM license protocols', 'Detecting password sharing between households', 'Plan purchase and billing'],
  },
  followUps: [
    { question: 'What does an active stream look like in your store, and how is the slot freed when a phone dies in a tunnel?' },
    { question: 'On a 2-screen account with one stream already playing, two TVs press play within the same 50 ms. Show why at most one is admitted.' },
    { question: 'The app crashes and immediately restarts playback. Why does it not now count as two streams?' },
    { question: 'A traveler streams from a region that cannot reach the account\'s home region. Do you admit the stream? What do you risk either way?' },
    { question: 'The account downgrades from 4 screens to 2 while 4 streams are playing. What happens, and when?' },
  ],
  related: ['page-viewer-count', 'video-streaming', 'authentication', 'rate-limiter'],
};

export default question;
