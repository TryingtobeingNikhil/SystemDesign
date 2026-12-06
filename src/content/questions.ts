export interface Question {
  slug: string;
  title: string;
  difficulty: 'Foundations' | 'Intermediate';
  category: string;
  minutes: number;
  summary: string;
  requirements: string[];
  assumptions: string;
  followUps: string[];
  example: { flow: string[]; explanation: string; tradeoff: string };
  references: { label: string; url: string }[];
}

export const questions: Question[] = [
  {
    slug: 'url-shortener', title: 'Design a URL shortener', difficulty: 'Foundations',
    category: 'Storage & caching', minutes: 25,
    summary: 'Turn long links into short, shareable URLs and redirect visitors quickly.',
    requirements: ['Create a short alias for a valid HTTP or HTTPS URL.', 'Redirect a visitor who opens an existing alias.', 'Return a clear error for an unknown alias. Leave analytics and custom aliases out of the first design.'],
    assumptions: 'Assume 10 million new aliases a month and roughly 100 redirects per new alias. Label the read and write paths separately.',
    followUps: ['One alias suddenly gets 100× more traffic. Which part of your drawing takes the load?', 'A link needs to be disabled immediately. What happens if a cache already has the redirect?', 'How would you generate aliases without accidentally reusing one? What changes if the generator is distributed?'],
    example: { flow: ['Browser', 'Redirect API', 'Cache', 'Alias store'], explanation: 'On creation, generate a random alias and insert it under a unique key; retry only on a collision. On redirect, look up the alias in a bounded cache and fall back to the store on a miss. Use a temporary redirect while links can change. The create path writes to the store before returning the alias.', tradeoff: 'A cache absorbs reads for popular links but can serve stale mappings. Short TTLs bound staleness; immediate takedown needs a stronger invalidation or deny-list strategy, including at the edge.' },
    references: [{ label: 'MDN · HTTP redirections', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Redirections' }],
  },
  {
    slug: 'chat-app', title: 'Design a chat app', difficulty: 'Intermediate',
    category: 'Real-time systems', minutes: 35,
    summary: 'Deliver messages between two people, including across reconnects.',
    requirements: ['Send and receive messages in one-to-one conversations.', 'Keep history and let users catch up after a disconnect.', 'Prevent a retried send from showing up as a second message. Leave groups and media out of scope.'],
    assumptions: 'Assume a mobile client can drop and reconnect at any point, including after sending but before receiving an acknowledgement.',
    followUps: ['The recipient is offline for an hour. How does their client recover missing messages?', 'The sender retries after a timeout. Where does your design detect a duplicate?', 'Two devices send at nearly the same time. What order do clients show, and who decides it?'],
    example: { flow: ['Clients', 'Chat gateway', 'Message service', 'Conversation log'], explanation: 'Authenticate the sender and check membership. Persist each accepted message under a stable client message ID scoped to sender and conversation. Assign a server sequence per conversation, then acknowledge. Push a live notification to connected recipients and let reconnecting clients fetch history from their last confirmed sequence.', tradeoff: 'A consistent per-conversation sequence simplifies catch-up but makes hot threads harder to shard. Treat push as a fast path and persisted history as the source of truth.' },
    references: [{ label: 'MDN · WebSocket API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API' }],
  },
  {
    slug: 'hotel-booking', title: 'Design a hotel booking system', difficulty: 'Intermediate',
    category: 'Transactions', minutes: 40,
    summary: 'Search room availability and confirm stays without selling the same inventory twice.',
    requirements: ['Search by property, room type, and date range.', 'Reserve one room of a type for every night in a stay, or fail the entire booking.', 'Support cancellation and make retries safe. Leave payments and room assignment out of scope.'],
    assumptions: 'Inventory is tracked per room type per night. Checkout day is excluded. Search can be briefly stale; confirmation cannot oversell.',
    followUps: ['Two guests try to book the last available room for overlapping nights. What enforces the limit?', 'The booking committed, but the client timed out. What does a retry receive?', 'Search results are cached. Where should the guest learn that a room just sold out?'],
    example: { flow: ['Guest', 'Booking API', 'Inventory transaction', 'Reservation record'], explanation: 'Read availability through a search path that may cache results. At confirmation, update all nightly inventory rows in one transaction, checking that each has stock. Acquire locks in a consistent order. Record the reservation and request key in that transaction, and roll back if any night is unavailable.', tradeoff: 'Single-shard transactions keep the stock invariant simple but can create contention on popular dates. Partition by property after measuring contention so one stay can still be handled on one shard.' },
    references: [{ label: 'PostgreSQL · Transaction isolation', url: 'https://www.postgresql.org/docs/current/transaction-iso.html' }],
  },
];
