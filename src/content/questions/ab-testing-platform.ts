import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'ab-testing-platform',
  title: 'Design an A/B testing platform',
  summary: 'Assign users to experiment variants consistently, log who saw what, and report trustworthy results with automatic guardrails.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Data pipelines & analytics',
  skills: ['Experimentation', 'Data modeling', 'Batch processing', 'Stream processing', 'Caching', 'Estimation'],
  prompt: {
    context: 'Product teams want to try a new checkout button, a different ranking model or a cheaper image format on a slice of users and know whether it helped. They set up an experiment in a console, the apps and services pick it up, and a few days later the team reads results they can trust enough to ship or roll back.',
    requirements: [
      'Define an experiment with variants, a traffic percentage, targeting rules (country, platform, app version) and the metrics it is judged on.',
      'Assign each user to a variant deterministically, so they see the same variant on every request and every device they are signed in on.',
      'Record an exposure when a user actually encounters the experiment.',
      'Report each variant\'s effect on its metrics with confidence intervals, and stop a variant automatically if it badly hurts a guardrail metric such as crash rate.',
    ],
    constraints: [
      '100 million daily active users; backend services make about 10 million variant decisions per second at peak.',
      'About 1,000 experiments run at once; a request may touch 20 of them.',
      'A variant decision must add under 1 ms and must keep working if the experiment service is down.',
      'Config changes (start, ramp, stop) take effect everywhere within 1 minute.',
      'Business metrics (purchases, sessions, crashes) already land in an event warehouse; daily results are fine, guardrails need a check every 15 minutes.',
    ],
    outOfScope: ['Multi-armed bandits and automatic traffic optimization', 'The visual editor for building variants', 'Feature flag permissions and audit workflows'],
  },
  followUps: [
    { question: 'How do you assign users without storing an assignment per user, and how do you stop two experiments on the same page from interfering with each other?' },
    { question: 'A team ramps treatment from 10% to 50% of users. Which users change groups, and what happens to the analysis?' },
    { question: 'Why does it matter whether you log an exposure when the variant is decided or when the user actually sees it? How would you notice that logging is broken?' },
    { question: 'A variant raises the crash rate. How do you detect it within 15 minutes and stop it, without stopping healthy experiments on noise?' },
    { question: 'A visitor starts an experiment logged out and then signs in. Which variant do they get, and how is that counted?' },
  ],
  related: ['web-analytics', 'metrics-aggregation', 'notification-service', 'rate-limiter'],
};

export default question;
