import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'top-k-rankings',
  title: 'Design top charts for an app store',
  summary: 'Publish hourly top-200 charts per category and country that reflect real demand, resist install fraud and do not flap.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Search & ranking',
  skills: ['Ranking', 'Batch processing', 'Counting & aggregation', 'Data modeling', 'Caching'],
  prompt: {
    context: 'An app store shows "Top Free", "Top Paid" and "Top Grossing" charts for every category in every country. Developers watch their rank closely because a spot in the top 10 brings a lot of new installs, which also makes the charts a target for people who buy fake installs.',
    requirements: [
      'Publish the top 200 apps for each chart type, category and country, plus an all-categories chart.',
      'Rank apps by recent demand (installs for free charts, purchases or revenue for paid and grossing), with recent days weighing more.',
      'Keep installs judged fraudulent out of the rankings, including when the verdict arrives late.',
      'Show an app\'s current rank on its page, and keep a daily history of ranks.',
    ],
    constraints: [
      '3 million apps, 60 categories, 150 countries, 3 chart types: about 27,000 charts.',
      '500 million install and purchase events per day, peaking at 20,000 per second.',
      'Charts are recomputed once an hour; a published set of charts must switch over all at once.',
      'Chart pages are read 50,000 times per second at peak.',
      'Fraud verdicts can arrive up to 48 hours after the install.',
    ],
    outOfScope: ['Personalized recommendations', 'Search ranking', 'The fraud detection models themselves'],
  },
  followUps: [
    { question: 'Why not rank by raw installs in the last 24 hours? What score would you use instead?' },
    { question: 'A developer buys 200,000 installs from a device farm over two hours. How do you keep them off the chart, and what happens if detection only arrives a day later?' },
    { question: 'Two apps swap ranks 5 and 6 every hour because of noise. How do you keep the order stable without hiding real movement?' },
    { question: 'What exactly does the hourly job compute for 27,000 charts, and how long should it take?' },
    { question: 'A shopper is paging through a chart when a new hour\'s charts are published. How do you keep them from seeing duplicates or skipped apps?' },
  ],
  related: ['most-shared-articles', 'search-autocomplete', 'like-counter', 'botnet-defense'],
};

export default question;
