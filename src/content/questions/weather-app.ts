import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'weather-app',
  title: 'Design a weather app',
  summary: 'Serve forecasts from rate-limited upstream providers to millions of phones and push severe-weather alerts in under a minute.',
  difficulty: 'Intermediate',
  minutes: 35,
  topic: 'Caching & read paths',
  skills: ['Caching', 'API design', 'Geospatial indexing', 'Client design', 'Fan-out', 'Hot keys'],
  prompt: {
    context: 'A mobile and web app shows current conditions, an hourly forecast and a 10-day outlook for where you are and for places you saved, and warns you when severe weather is coming. The forecasts come from paid upstream weather providers; the app does no meteorology of its own.',
    requirements: [
      'Show current conditions, a 48-hour hourly forecast and a 10-day daily forecast for the device location or a saved place.',
      'Users save up to 10 places; the app opens instantly with the last data it had, even with no network.',
      'Push severe-weather alerts (tornado, flash flood) to devices whose saved places or recent location fall inside the alert area.',
      'Keep working, possibly with older data, when the primary provider is down.',
    ],
    constraints: [
      '20M monthly users, 4M daily; peak 30,000 forecast reads/s during morning hours and during big storms.',
      'The primary provider bills per call and allows at most 500 calls/s. Its forecasts update about hourly; current conditions about every 10 minutes. A secondary provider is available at higher cost.',
      'Official alerts arrive as polygons from a government feed: about 5,000 a day, up to 300 in a bad hour. A tornado warning must reach phones within 60 seconds of arrival.',
      'One coverage region of about 10M km² (roughly a large country); phones are often on slow or flaky networks.',
    ],
    outOfScope: ['Radar and map tiles', 'User accounts (a device id is enough)', 'Historical climate data', 'Ads'],
  },
  followUps: [
    { question: 'You have 30,000 reads/s and a provider that allows 500 calls/s. How do you key your cache so nearby users share entries?' },
    { question: 'The primary provider is down for 20 minutes. What do users see, and what does the backend do?' },
    { question: 'A tornado warning polygon covers 400,000 devices. Walk through how each of them gets a push within a minute, exactly once.' },
    { question: 'The app opens in a subway with no signal. What does it show, and how does the user know how old it is?' },
    { question: 'A hurricane makes one coastal city 50 times busier than normal, and everyone refreshes at once. What breaks first?' },
  ],
  related: ['notification-service', 'price-alerts', 'nearby-search'],
};

export default question;
