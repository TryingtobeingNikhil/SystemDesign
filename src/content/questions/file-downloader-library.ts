import type { QuestionRecord } from '../schema';

const question: QuestionRecord = {
  slug: 'file-downloader-library',
  title: 'Design a file downloader library',
  summary: 'A client library that queues, resumes, verifies and reports progress on downloads across flaky networks and app restarts.',
  difficulty: 'Advanced',
  minutes: 40,
  topic: 'Client & library design',
  skills: ['Client design', 'API design', 'Concurrency control', 'Back-pressure', 'Idempotency', 'Data modeling'],
  prompt: {
    context: 'App developers on your platform keep writing their own download code for game assets, offline videos, and document bundles, and keep getting it wrong. You are designing a shared library they can call to download files reliably on phones and desktops, including on bad connections and when the app is killed mid-download.',
    requirements: [
      'Enqueue a download (URL, destination, optional expected checksum and headers) and get a handle to pause, resume, cancel and observe it.',
      'Resume interrupted downloads without starting over, including after the app process is killed and relaunched.',
      'Limit how many downloads run at once, overall and per host, and respect a "Wi-Fi only" option.',
      'Retry transient failures automatically and report permanent ones clearly.',
      'Verify file integrity before reporting success.',
    ],
    constraints: [
      'Files range from 10 KB to 20 GB; an app may queue up to 500 downloads.',
      'Default concurrency: 4 downloads at once, at most 2 per host.',
      'Mobile networks drop or switch often; assume a 20 GB file over a 20 Mbps link takes more than 2 hours.',
      'A resume should re-download at most about 1 MB of data that was already received.',
      'Progress callbacks go to the app\'s UI thread at most 10 times per second per download.',
    ],
    outOfScope: ['Uploads', 'Peer-to-peer or CDN selection', 'DRM and decryption of downloaded content'],
  },
  followUps: [
    { question: 'Sketch the public API. What does enqueue return, and how does a caller learn about progress, completion and failure?' },
    { question: 'The app is killed at 60% of a 4 GB download. What happens on the next launch, and what if the file changed on the server in the meantime?' },
    { question: 'How do you decide when to retry, how long to wait, and when to give up?' },
    { question: 'Should one large file be downloaded as several parallel ranges? What does that cost you, including for the integrity check?' },
    { question: 'The phone moves from Wi-Fi to cellular mid-download and the request says Wi-Fi only. What happens, step by step?' },
  ],
  related: ['file-sync', 'peer-to-peer-transfer', 'video-streaming', 'dependency-injection'],
};

export default question;
