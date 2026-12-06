import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'hotel-booking',
  title: 'Design a hotel booking system',
  summary: 'Search room availability and confirm stays without selling the same inventory twice.',
  difficulty: 'Intermediate',
  minutes: 40,
  topic: 'Transactions & inventory',
  skills: ['Data modeling', 'Transactions', 'Concurrency control', 'Idempotency', 'Caching', 'API design'],
  prompt: {
    context: 'Guests search a property for a date range, compare room types and confirm a stay. Each hotel decides how many rooms of each type it sells per night, and selling one more than that means walking a guest to another hotel at your expense.',
    requirements: [
      'Search availability by property, room type and date range.',
      'Reserve one room of a type for every night in a stay, or fail the entire booking.',
      'Cancel a reservation and return its nights to inventory.',
      'Make booking and cancellation retries safe: a retried request never creates a second reservation or releases nights twice.',
    ],
    constraints: [
      '50,000 properties with about 6 room types each. Inventory is tracked per room type per night and sellable 365 days ahead.',
      'Peak load is about 1,000 searches per second and 20 booking attempts per second.',
      'Stays are 1 to 14 nights. The checkout day is not a night of the stay.',
      'Search results may be up to a minute stale; a confirmation must never oversell.',
      'A booking confirmation should complete in under one second at p99.',
    ],
    outOfScope: ['Payments and card holds', 'Assigning specific room numbers', 'Dynamic pricing and rate plans', 'Reviews and photos'],
  },
  followUps: [
    { question: 'Two guests try to book the last available room for overlapping nights at the same moment. What enforces the limit?' },
    { question: 'The booking committed, but the guest app timed out and sends the request again. What does the retry receive?' },
    { question: 'Search results are cached. Where does a guest learn that a room just sold out, and how stale is acceptable?' },
    { question: 'Product wants to hold the room for 10 minutes while the guest fills in details. What changes, and what happens to holds that are abandoned?' },
    { question: 'A popular property opens rooms for a festival weekend and hundreds of guests try in the same minute. Where does contention show up, and what do you do about it?' },
  ],
  related: ['limited-giveaway', 'calendar-scheduling', 'wire-transfer-api'],
};

export default question;
