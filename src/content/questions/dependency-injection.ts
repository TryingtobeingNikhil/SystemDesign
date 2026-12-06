import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'dependency-injection',
  title: 'Design a dependency injection framework',
  summary: 'Build a container that wires object graphs with lifetimes, catches cycles early and resolves fast on every request.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Client & library design',
  skills: ['API design', 'Data modeling', 'Concurrency control', 'Client design', 'Estimation'],
  prompt: {
    context: 'Your platform team ships a library that backend services use to wire their objects together. Service authors declare what each class needs, and the container builds the graph at startup and for every incoming request. Today each team hand-writes factories, and mistakes only show up in production.',
    requirements: [
      'Register bindings from a token (an interface or a named key) to a class, a factory function, or an existing instance, each with a lifetime: singleton, scoped (one per request), or transient (new every time).',
      'Resolve a requested token by constructing it and all of its transitive dependencies in a valid order.',
      'Open a scope per request; scoped instances are shared inside it and disposed in reverse creation order when it closes.',
      'Report missing bindings, cycles and lifetime mistakes with the full dependency path, before the service starts taking traffic.',
    ],
    constraints: [
      'The largest application has 2,000 bindings, an average of 4 constructor dependencies each, and graph depth up to 15.',
      'Container build (validation plus eager singletons) must finish in under 300 ms, because some services cold-start on every deploy and in serverless runtimes.',
      'A busy process handles 5,000 requests/s; each request opens one scope and resolves about 40 objects. Container overhead must stay under 50 µs per request.',
      'Resolution is called from many threads at once; a singleton must be constructed exactly once.',
      'Some targets are compiled ahead of time, where runtime reflection over constructors is unavailable or very slow.',
    ],
    outOfScope: ['Method interception and proxies (AOP)', 'XML or YAML configuration formats', 'Hot reloading bindings in a running process', 'Loading plugins from untrusted code'],
  },
  followUps: [
    { question: 'A request-scoped object ends up injected into a singleton. What goes wrong at runtime, and how could the container refuse it?' },
    { question: 'Two services depend on each other. How do you detect the cycle and report it, and are there any cycles you would allow?' },
    { question: 'Two threads resolve the same lazy singleton at the same moment, and its constructor takes 2 seconds. What happens in your design?' },
    { question: 'Startup now takes 4 seconds because the container reflects over 2,000 classes. How do you move that work to build time, and what do you give up?' },
    { question: 'Tests and individual tenants need to override a few bindings. How do you layer containers without creating two copies of a singleton that should be shared?' },
  ],
  related: ['file-downloader-library', 'job-scheduler'],
};

export default question;
