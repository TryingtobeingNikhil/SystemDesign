import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'database-control-plane',
  title: 'Design the control plane for a managed database service',
  summary: 'Provision, place, fail over and upgrade thousands of database clusters without the control plane becoming a single point of failure.',
  difficulty: 'Expert',
  minutes: 55,
  topic: 'Distributed infrastructure',
  skills: ['Replication & consensus', 'Failure detection', 'Scheduling', 'Idempotency', 'Concurrency control', 'Data modeling'],
  prompt: {
    context: 'Customers of a managed database service click "create cluster", pick a size and a region, and expect a working primary with replicas in minutes. After that they expect the service to replace failed machines, fail over automatically, apply patches, and roll out configuration changes without them noticing. You are designing the system that does all of that, not the database engine itself.',
    requirements: [
      'Create, resize, and delete database clusters (one primary and two replicas each) through an API.',
      'Place replicas on hosts with enough capacity, in three different availability zones.',
      'Detect a failed primary and promote a replica automatically.',
      'Roll out engine versions and configuration changes across the fleet safely, and apply customer schema changes to a cluster.',
    ],
    constraints: [
      '20,000 customer clusters on 15,000 hosts in 3 regions, each region with 3 availability zones.',
      'A new cluster should be serving within 10 minutes; API traffic is about 50 requests per second.',
      'A failed primary must be replaced by a promoted replica within 30 seconds, and there must never be two writable primaries for one cluster.',
      'Writes acknowledged to customers must survive the loss of a single host (replication is semi-synchronous to at least one replica).',
      'If the control plane is down, existing databases must keep serving reads and writes.',
      'Average cluster holds 200 GB of data.',
    ],
    outOfScope: ['The storage engine and query processing', 'Billing and metering', 'Cross-region disaster recovery'],
  },
  followUps: [
    { question: 'Walk through creating a cluster. What happens if the control plane crashes halfway through?' },
    { question: 'The primary\'s host stops answering heartbeats but is still serving some clients. How do you promote a replica without ever having two writable primaries?' },
    { question: 'The control plane is completely down for an hour. What still works, and what does not?' },
    { question: 'You need to roll a new engine minor version to all 20,000 clusters. How do you limit the blast radius and stop automatically if it is bad?' },
    { question: 'A whole availability zone fails. About 6,700 clusters each lose a replica and roughly a third of them lose their primary. What breaks first?' },
  ],
  related: ['key-value-store', 'cluster-health-monitoring', 'job-scheduler', 'cloud-data-migration'],
};

export default question;
