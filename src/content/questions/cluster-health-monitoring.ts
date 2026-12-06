import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'cluster-health-monitoring',
  title: 'Design health monitoring for a large cluster',
  summary: 'Detect failed or degraded machines quickly, tell schedulers, and page humans once per incident instead of once per node.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Observability',
  skills: ['Failure detection', 'Alerting', 'Replication & consensus', 'Data modeling', 'Estimation'],
  prompt: {
    context: 'A platform team runs 10,000 machines in three data centers. When a machine dies or starts misbehaving, the job scheduler and load balancers need to stop sending it work, and the on-call engineer needs to hear about real problems. Last quarter a single switch failure sent 400 pages in five minutes, and nobody wants that again.',
    requirements: [
      'Detect machines that have crashed, hung or become unreachable, and machines that are up but degraded (failing disk, very slow responses).',
      'Publish each machine\'s current health state so schedulers and load balancers can read it.',
      'Evaluate alert rules, group related alerts into one incident, and notify on-call; support silences during planned maintenance.',
      'Keep working when part of the cluster, the network, or part of the monitoring system itself fails.',
    ],
    constraints: [
      '10,000 machines, roughly 40 per rack, 250 racks across 3 data centers.',
      'A dead machine must be marked unhealthy within 30 seconds.',
      'At most one or two false "dead" verdicts per day across the fleet; machines can pause for several seconds during garbage collection or heavy I/O.',
      'Schedulers read health state about 1,000 times per second.',
      'One page per incident: a rack or data-center failure should not produce a page per machine.',
    ],
    outOfScope: ['Long-term metrics storage and dashboards', 'On-call rotations and escalation policies', 'Automatic repair beyond marking a machine unhealthy'],
  },
  followUps: [
    { question: 'How do you choose the heartbeat interval and the timeout, and why does a fixed timeout cause false alarms here?' },
    { question: 'A top-of-rack switch fails and 40 machines vanish at once. How many pages does on-call get, and what makes that happen?' },
    { question: 'The monitoring service in one data center loses its network link to the other two. How do you avoid declaring two-thirds of the fleet dead?' },
    { question: 'A machine keeps sending heartbeats, but its disk is failing and requests to it time out. How does your design notice?' },
    { question: 'Who monitors the monitoring system, and how do you find out if it has silently stopped working?' },
  ],
  related: ['server-metrics-collection', 'oncall-escalation', 'metrics-aggregation', 'database-control-plane'],
};

export default question;
