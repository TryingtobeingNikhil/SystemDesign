import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'key-value-store',
  title: 'Design a distributed key-value store',
  summary: 'Build a partitioned, replicated key-value store that keeps taking writes when nodes and zones fail.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Distributed infrastructure',
  skills: ['Sharding & partitioning', 'Replication & consensus', 'Consistency models', 'Failure detection', 'Hot keys', 'Estimation'],
  prompt: {
    context: 'Internal teams want a shared store for session data, shopping carts and user preferences: put a value under a key, get it back fast, and never be told "unavailable" because one machine died. You are building the store itself, not an application on top of one.',
    requirements: [
      'get(key), put(key, value) and delete(key) with values up to 1 MB.',
      'Spread data across many nodes and add or remove nodes without downtime.',
      'Keep every value on several nodes in different availability zones.',
      'Let callers choose, per request, between faster and more consistent reads and writes.',
    ],
    constraints: [
      '100 TB of data after 3 years; keys up to 256 bytes, values average 2 KB.',
      'Peak 500,000 reads/s and 100,000 writes/s across the cluster.',
      'p99 under 10 ms for single-key operations within a region.',
      'Three availability zones; the store must keep accepting writes if any single zone is cut off or lost.',
      'Commodity nodes: assume one node can serve roughly 20,000 operations per second and hold about 4 TB comfortably.',
    ],
    outOfScope: ['Multi-key transactions', 'Secondary indexes and range queries', 'Cross-region replication'],
  },
  followUps: [
    { question: 'One node dies permanently. Which keys lose a replica, and how does the system get back to three copies?' },
    { question: 'Two clients write the same key at the same moment on opposite sides of a network partition. What does a later read return?' },
    { question: 'A team needs read-your-writes for a user\'s session. What settings or mechanisms give it, and what does that cost in availability?' },
    { question: 'One key starts getting 200,000 reads per second. What happens to its replicas, and what do you do about it?' },
    { question: 'You add 20 nodes to a 150-node cluster. How much data moves, and how do you keep the move from hurting latency?' },
  ],
  related: ['distributed-log', 'database-control-plane', 'url-shortener', 'rate-limiter'],
};

export default question;
