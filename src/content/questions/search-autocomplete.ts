import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'search-autocomplete',
  title: 'Design search autocomplete',
  summary: 'Suggest the most likely completions as someone types, within tens of milliseconds, from billions of past queries.',
  difficulty: 'Advanced',
  minutes: 40,
  topic: 'Search & ranking',
  skills: ['Search indexing', 'Batch processing', 'Stream processing', 'Caching', 'Sharding & partitioning', 'Ranking'],
  prompt: {
    context: 'As someone types into a search box, a short list of suggested queries appears under it and updates with every keystroke. Good suggestions save typing and steer people toward queries that return useful results; slow or stale ones are ignored, and offensive ones make the news.',
    requirements: [
      'Return up to 10 suggested completions for the text typed so far, ordered by likelihood.',
      'Suggestions come from what other people have searched, weighted toward recent popularity.',
      'A query that suddenly becomes popular (breaking news) starts appearing as a suggestion quickly.',
      'Blocked terms (offensive, illegal, personal data) never appear as suggestions.',
    ],
    constraints: [
      '5 billion searches a day; with typing debounce the client sends about 5 suggestion requests per search.',
      'Server-side p99 under 30 ms per suggestion request; the whole keystroke-to-render budget is about 100 ms.',
      'About 1 billion distinct queries in the last 30 days, but only queries typed by at least 50 distinct users may be suggested.',
      'A newly trending query should be suggestible within 15 minutes; a newly blocked term must disappear within 5 minutes.',
      'One language and market for the first design.',
    ],
    outOfScope: ['Spelling correction and fuzzy matching', 'The search results page itself', 'Multiple languages and scripts'],
  },
  followUps: [
    { question: 'Walk through the 100 ms from keystroke to rendered list. Where does the time go, and how can the client avoid sending some requests at all?' },
    { question: 'Your main suggestion index is rebuilt once a day. How does a query that took off 10 minutes ago get into suggestions?' },
    { question: 'Someone reports an offensive suggestion. How do you make it disappear everywhere within five minutes?' },
    { question: 'Product wants each person\'s own recent searches mixed into their suggestions. Where does that data live and where is it merged?' },
  ],
  related: ['top-k-rankings', 'most-shared-articles', 'key-value-store'],
};

export default question;
