import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'photo-library',
  title: 'Design a private photo library',
  summary: 'Back up every photo from people\'s phones, store it efficiently, and let them browse, organize and search it on every device.',
  difficulty: 'Advanced',
  minutes: 45,
  topic: 'Storage & data modeling',
  skills: ['Blob storage & CDN', 'Data modeling', 'Idempotency', 'Search indexing', 'Client design', 'Estimation'],
  prompt: {
    context: 'People want every photo they take backed up automatically and available on their phone, tablet and laptop. They scroll years of photos by date, group them into albums, and search for things like "dog on the beach". Nothing is shared publicly; this is their private library.',
    requirements: [
      'Automatically back up new photos from phones, resuming after interruptions and never storing the same photo twice for one user.',
      'Browse the whole library by date with thumbnails that load as fast as the user scrolls, and open the full-resolution original.',
      'Create albums (a photo can be in many) and delete photos; changes appear on all of the user\'s devices.',
      'Search by date, place and detected content.',
    ],
    constraints: [
      '50 million users with an average of 4,000 photos each at 3 MB, so about 600 PB of originals today.',
      'Each user adds about 20 photos a week: roughly 140 million uploads a day, about 1,600 per second on average.',
      'About 15% of upload attempts are photos the service already has for that user (reinstalls, second devices, re-exports).',
      'A screen of 60 thumbnails should render within 200 ms; a library can hold up to 500,000 items.',
      'An edit on one online device should appear on the user\'s other online devices within 30 seconds.',
    ],
    outOfScope: ['Sharing photos with other people or a social feed', 'Photo editing tools', 'Training the image classifier (assume one exists)'],
  },
  followUps: [
    { question: 'A user reinstalls the app and it tries to back up 20,000 photos that are already stored. What does that cost your system?' },
    { question: 'A user signs in on a new laptop with a 200,000-photo library. What does the laptop download first, and how long until it is usable?' },
    { question: 'A photo is deleted on the phone while a laptop that has been offline for a week adds it to an album. What does each device show after both sync?' },
    { question: 'Two different users upload the same image. Should you store it once? What does that do to deletion and privacy?' },
    { question: 'Most photos are never opened again after the first month. How do you cut storage cost without making old photos painful to open?' },
  ],
  related: ['photo-sharing-app', 'file-sync', 'key-value-store', 'search-autocomplete'],
};

export default question;
