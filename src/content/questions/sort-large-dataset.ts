import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'sort-large-dataset',
  title: 'Design a system to sort a 100 TB dataset',
  summary: 'Sort far more data than any machine can hold, across a cluster, with skewed keys and slow or failing machines.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Data pipelines & analytics',
  skills: ['Batch processing', 'Sharding & partitioning', 'Estimation', 'Hot keys', 'Failure detection'],
  prompt: {
    context: 'A data team has 100 TB of records spread over thousands of files and needs them globally sorted by key, so downstream jobs can merge-join and binary-search them. You have a cluster for a few hours and need a plan that finishes on time even when some machines misbehave.',
    requirements: [
      'Produce output files that are each sorted, where every key in file i is less than or equal to every key in file i+1.',
      'Every input record appears in the output exactly once.',
      'Survive machine failures without restarting the whole job.',
    ],
    constraints: [
      '100 TB of 100-byte records with 10-byte keys, stored as 10,000 input files of 10 GB in object storage.',
      '100 machines, each with 128 GB RAM, 4 NVMe drives (about 2 GB/s each), and a 25 Gbps network link.',
      'Object storage delivers about 1 GB/s of reads or writes per machine.',
      'Keys are skewed: some key prefixes are far more common than others.',
      'The job must finish within 2 hours.',
    ],
    outOfScope: ['Continuous or incremental sorting of new data', 'Sorting records by more than one key', 'Encryption and multi-tenant isolation'],
  },
  followUps: [
    { question: 'How many times does each byte cross the network or touch a disk? Which resource sets the finish time?' },
    { question: 'Half of all keys start with the same 3-byte prefix. How do you keep one machine from receiving most of the data?' },
    { question: 'Ten machines are running at half speed. How do you stop them from setting the end time of the whole job?' },
    { question: 'A machine dies after the shuffle is 80% done. What work is redone, and how do you avoid duplicate records in the output?' },
  ],
  related: ['distributed-log', 'web-analytics', 'cloud-data-migration', 'metrics-aggregation'],
};

export default question;
