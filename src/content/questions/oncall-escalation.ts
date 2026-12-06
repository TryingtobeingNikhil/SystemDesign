import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'oncall-escalation',
  title: 'Design an on-call paging and escalation system',
  summary: 'Turn monitoring alerts into pages for whoever is on call, escalate on timers, and never lose a page.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Scheduling & coordination',
  skills: ['Scheduling', 'Alerting', 'Idempotency', 'Concurrency control', 'Message queues', 'Data modeling'],
  prompt: {
    context: 'Engineering teams point their monitoring tools at your service. When something breaks, it works out who is on call right now, wakes them up by push notification, SMS and phone call, and moves up a chain of people if nobody responds. For the people being paged, this is the one system that must not fail quietly.',
    requirements: [
      'Teams define rotations (weekly, daily, follow-the-sun handoffs) with temporary overrides, and escalation policies such as: level 1 for 5 minutes, then level 2, then the manager, repeat twice.',
      'Accept alerts over an API, group duplicates into incidents, and page the current on-call person through each of their contact methods.',
      'An acknowledgement from any channel stops escalation; resolving closes the incident.',
      'Keep an audit trail of every page attempt, delivery receipt and state change.',
    ],
    constraints: [
      '20,000 teams and 200,000 users; normally about 50 new incidents a minute, but a regional cloud outage can produce 50,000 alerts in 2 minutes.',
      'The first page must leave within 30 seconds of the alert; escalation timers must fire within 15 seconds of their deadline.',
      'A page must never be lost, even if a datacenter or a messaging provider fails. A duplicate page is annoying but acceptable.',
      'SMS and voice go through two third-party providers, each with rate limits and their own outages.',
    ],
    outOfScope: ['Evaluating alert rules (the monitoring side)', 'Postmortems and incident timelines', 'Chat integrations', 'Billing'],
  },
  followUps: [
    { question: 'Given a weekly rotation and two overrides, how do you compute who is on call at 03:00 on the night a daylight saving change happens in the team\'s time zone?' },
    { question: 'Where does the "escalate after 5 minutes" timer live, and what happens if the machine holding it dies at minute 4?' },
    { question: 'The engineer acknowledges by SMS at the same moment the escalation timer fires. Who gets paged?' },
    { question: 'A cloud outage sends 50,000 alerts in 2 minutes. How do you avoid paging one engineer 3,000 times while still paging every affected team?' },
    { question: 'The primary SMS provider accepts messages but has quietly stopped delivering them. How do you notice, and what do you do?' },
  ],
  related: ['notification-service', 'job-scheduler', 'cluster-health-monitoring', 'calendar-scheduling'],
};

export default question;
