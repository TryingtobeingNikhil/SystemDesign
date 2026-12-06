import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'file-sync',
  title: 'Design a Dropbox-style file sync service',
  summary: 'Keep a folder in sync across laptops and phones: upload only what changed, and never silently lose an edit.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Storage & data modeling',
  skills: ['Data modeling', 'Blob storage & CDN', 'Concurrency control', 'Consistency models', 'Client design', 'Push & WebSockets', 'Estimation'],
  prompt: {
    context: 'A user installs a desktop client, picks a folder, and expects every file in it to appear on their other laptop and phone. They edit files offline on a plane, reconnect, and expect everything to reconcile without losing work.',
    requirements: [
      'Sync a folder tree (create, edit, rename, move, delete) across all of a user\'s devices.',
      'Upload and download only the parts of a file that changed.',
      'Keep 30 days of previous versions and deleted files for restore.',
      'When two devices change the same file concurrently, keep both versions rather than dropping one.',
    ],
    constraints: [
      '50 million users, 10 million daily active, about 2.5 devices each.',
      'Average account holds 10 GB in about 5,000 files; single files can be up to 50 GB.',
      '100 million file changes a day across the service.',
      'A change should appear on the user\'s other online devices within 10 seconds.',
      'Devices may be offline for weeks and must catch up correctly when they return.',
    ],
    outOfScope: ['Sharing folders between users', 'Real-time co-editing inside a document', 'Previews and full-text search'],
  },
  followUps: [
    { question: 'A user edits one paragraph in a 2 GB file. What gets uploaded, and how does the server know what it already has?' },
    { question: 'How does an online laptop learn about a change within seconds, and how does a phone that was offline for a week catch up?' },
    { question: 'Two laptops edit the same file while offline and then reconnect. What does each user see afterwards?' },
    { question: 'A user deletes a 10 GB folder. When is the space actually reclaimed if some of its chunks are shared with other files?' },
    { question: 'Should identical chunks be deduplicated across different users? What does that cost you?' },
  ],
  related: ['photo-library', 'pastebin', 'document-management', 'file-downloader-library'],
};

export default question;
