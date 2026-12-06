import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'peer-to-peer-transfer',
  title: 'Design a BitTorrent-style peer-to-peer file transfer system',
  summary: 'Distribute one large file to 100,000 machines fast by having downloaders upload pieces to each other.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Distributed infrastructure',
  skills: ['Peer-to-peer', 'Estimation', 'Security', 'Back-pressure', 'Sharding & partitioning', 'Failure detection'],
  prompt: {
    context: 'A publisher releases a 4 GB file (a game update or an OS image) and 100,000 clients want it as soon as it is out. The publisher\'s own upload capacity is small, so clients that already have parts of the file should share them with each other, and nobody should be able to slip in tampered data.',
    requirements: [
      'Every client ends up with a byte-identical copy of the published file.',
      'Clients find other clients that have parts of the file and exchange those parts directly.',
      'Corrupted or malicious data from any peer is detected and discarded.',
      'Clients that only download and never upload get lower priority than those that share.',
    ],
    constraints: [
      '4 GB file, 100,000 clients wanting it within 2 hours of release.',
      'The publisher\'s seed server has 1 Gbps of upload bandwidth.',
      'Typical client: 50 Mbps download, 10 Mbps upload; median session lasts 30 minutes, and clients join and leave constantly.',
      'About 60% of clients are behind home routers (NAT) and cannot accept unsolicited inbound connections.',
      'Peer discovery must keep working if the central tracker is unavailable.',
    ],
    outOfScope: ['Streaming playback while downloading', 'Payment or credit systems for uploading', 'Anonymity and traffic obfuscation'],
  },
  followUps: [
    { question: 'How long would the publisher\'s server alone take to serve everyone? What changes the math?' },
    { question: 'A peer sends corrupted data. How is it detected, and what happens to that peer?' },
    { question: 'Which piece should a peer request next? Does the answer change for its first and last pieces?' },
    { question: 'How do you stop peers from downloading without uploading?' },
    { question: 'Two peers are both behind home routers and the tracker is down. How do they find and reach each other?' },
  ],
  related: ['file-downloader-library', 'video-streaming', 'key-value-store', 'file-sync'],
};

export default question;
