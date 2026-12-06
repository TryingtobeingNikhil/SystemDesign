import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'url-shortener',
  title: 'Design a URL shortener',
  summary: 'Turn long links into short, shareable URLs and redirect visitors quickly.',
  difficulty: 'Foundations',
  minutes: 25,
  topic: 'Caching & read paths',
  skills: ['API design', 'Data modeling', 'Caching', 'Hot keys', 'Estimation'],
  prompt: {
    context: 'People paste a long link and get back a short one they can put in a message, a slide, or a printed flyer. Most of the work happens later, when strangers click the short link and expect to land on the right page instantly.',
    requirements: [
      'Create a short alias for a valid HTTP or HTTPS URL.',
      'Redirect a visitor who opens an existing alias.',
      'Return a clear error for an unknown or disabled alias.',
    ],
    constraints: [
      '10 million new aliases a month; roughly 100 redirects per alias over its lifetime.',
      'Aliases should be at most 8 characters and must never be reused for a different URL.',
      'A redirect should feel instant: aim for p99 under 50 ms at the server.',
      'Links can be disabled for abuse and must stop working within a minute.',
    ],
    outOfScope: ['Click analytics', 'Custom vanity aliases', 'User accounts and link editing'],
  },
  followUps: [
    { question: 'One alias suddenly gets 100× more traffic. Which part of your drawing takes the load?' },
    { question: 'A link needs to be disabled immediately. What happens if a cache already has the redirect?' },
    { question: 'How would you generate aliases without accidentally reusing one? What changes if the generator is distributed?' },
    { question: 'Product now wants click counts per link. Where do you record a click without slowing the redirect?' },
  ],
  related: ['pastebin', 'rate-limiter', 'key-value-store'],
};

export default question;
