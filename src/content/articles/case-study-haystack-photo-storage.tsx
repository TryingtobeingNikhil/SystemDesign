import type { ArticleMeta } from '../schema';
import { ArticleLink, Callout, Compare, Diagram, Q, Takeaways } from '../../components/prose';

export const meta: ArticleMeta = {
  slug: 'case-study-haystack-photo-storage',
  title: 'Case study: reading the Haystack photo storage paper',
  summary: 'A learner\u2019s reading of Facebook\u2019s 2010 Haystack paper: why one-file-per-photo hit a metadata wall, how photos became needles in large volume files, and what to sketch for photo questions.',
  kind: 'case-study',
  minutes: 11,
  published: '2026-12-06',
  skills: ['Blob storage & CDN', 'Data modeling', 'Caching', 'Replication & consensus'],
  practice: ['photo-library', 'photo-sharing-app', 'file-sync', 'key-value-store'],
  furtherReading: [
    { title: 'Finding a needle in Haystack: Facebook\u2019s photo storage', publisher: 'Beaver, Kumar, Li, Sobel, Vajgel (OSDI 2010, USENIX)', url: 'https://www.usenix.org/legacy/event/osdi10/tech/full_papers/Beaver.pdf', note: 'The primary source for everything summarized here; sections 2 and 3 carry the design and are readable in under an hour.' },
    { title: 'Needle in a haystack: efficient storage of billions of photos', publisher: 'Engineering at Meta', url: 'https://engineering.fb.com/2009/04/30/core-infra/needle-in-a-haystack-efficient-storage-of-billions-of-photos/', note: 'An earlier, shorter post from the team that introduced the system before the paper, useful as a quick orientation.' },
    { title: 'f4: Facebook\u2019s Warm BLOB Storage System', publisher: 'Muralidhar et al. (OSDI 2014, USENIX)', url: 'https://www.usenix.org/conference/osdi14/technical-sessions/presentation/muralidhar', note: 'The follow-up that moves rarely read blobs out of Haystack to cut replication overhead, a good second read on what happens as a photo ages.' },
  ],
};

export default function Article() {
  return <>
    <p>Most photo-storage answers in interviews stop at &quot;put the bytes in object storage, put a CDN in front&quot;. That is a fine first sketch. The Haystack paper is worth reading because it explains what happens one layer down, when you are the team that has to build the object store and the plain approach falls over. It is short, concrete and full of numbers that drive decisions.</p>
    <p>This is a learner&apos;s summary in my own words. Sections marked <strong>What the paper reports</strong> describe the paper&apos;s claims and figures as published in 2010. Sections marked <strong>Commentary</strong> are my reading of what matters for design practice today. Read the paper itself; it is linked below.</p>

    <h2>What the paper reports: the problem</h2>
    <p>At the time of writing, the authors report storing over 260 billion images (about 20 PB), with roughly one billion new photos (about 60 TB) uploaded each week and over one million images served per second at peak. Each uploaded photo was stored in four sizes.</p>
    <p>The previous design kept each photo as a file on network-attached storage appliances mounted over NFS. Popular photos were served by CDNs. The paper&apos;s key observation is about the rest: social photo traffic has a long tail of older, less popular photos that miss in the CDN, and serving those requests was dominated by filesystem metadata work, not by reading photo bytes. To find a file, the system first had to read directory and inode information from disk. The paper reports that, with large directories, reads often took more than ten disk operations; after shrinking directories it was still about three per photo. Caching file handles in memcache helped only a little, because the long-tail photos that reached storage were exactly the ones unlikely to be cached.</p>
    <p>The paper also notes that most of the per-file metadata (such as permissions) was never used for photos, so the cost bought nothing.</p>

    <h2>What the paper reports: the design</h2>
    <p>The goal was to keep all the metadata needed to locate a photo in main memory, so that reading a long-tail photo costs at most one disk operation. Haystack has three components.</p>
    <h3>Store: needles in volume files</h3>
    <p>Instead of one file per photo, each Store machine holds a few large <em>physical volumes</em>. The paper gives the example of a machine&apos;s 10 TB split into 100 volumes of 100 GB each. A volume is a single file: a superblock followed by a sequence of <em>needles</em>, one per stored photo. Each needle carries a header with a 64-bit key (the photo ID), a 32-bit alternate key (which of the four sizes it is), a cookie, flags, a size, the data and a checksum.</p>
    <p>Each Store machine keeps an in-memory map per volume from (key, alternate key) to the needle&apos;s offset and size. A read is a memory lookup, one seek and one read of the whole needle. The paper reports about 10 bytes of memory per stored photo on average, compared with 536 bytes for a Linux XFS inode structure. They also leaned on XFS with large preallocated extents so that the filesystem&apos;s own block maps for the big volume files fit in memory.</p>
    <p><strong>Writes</strong> are appends. Physical volumes on different machines are grouped into a <em>logical volume</em>, and an upload is written to every physical volume in the group; the paper says photos are replicated in geographically distinct locations. Needles are never overwritten: a modified photo is appended as a new needle with the same keys, and the highest offset wins.</p>
    <p><strong>Deletes</strong> set a flag in memory and in the needle. The space is reclaimed later by <em>compaction</em>, which copies live needles into a new file and swaps it in. The paper reports that about 25% of photos are deleted over a year, with young photos the most likely to go.</p>
    <p>To restart quickly without scanning terabytes, each volume has an <em>index file</em>, a checkpoint of the in-memory map. It is written asynchronously, so on restart the machine indexes any trailing needles that the index missed, and it learns about deletions lazily by checking the flag when it reads a needle.</p>
    <h3>Directory</h3>
    <p>The Directory holds the application-level metadata: which physical volumes make up each logical volume, which logical volumes are still writable, and whether a given photo should be served through the CDN or the internal Cache. Web servers ask it which logical volume to upload to and use it to build photo URLs. When a machine fills up, it is marked read-only. The paper describes the Directory as a replicated database behind a PHP interface with memcache.</p>
    <h3>Cache</h3>
    <p>The Cache is an internal distributed hash table keyed by photo ID that sits between CDNs or browsers and the Store. It caches a photo only if the request came directly from a browser (the paper argues that a request that already missed the CDN is unlikely to hit an internal cache) and if the photo lives on a write-enabled machine. The second rule exists because recently uploaded photos are both the most read and on the machines also busy taking writes, so shielding those machines helps most.</p>
    <h3>The URL as a routing plan</h3>
    <p>A photo URL encodes the route: which CDN, which Cache, which Store machine, and the logical volume plus photo ID. Each layer looks up the photo; on a miss it strips its own part of the URL and forwards to the next. The cookie in the URL, assigned randomly at upload and checked by the Store after reading the needle, stops people from guessing valid photo URLs.</p>
    <Diagram figure="FIG. 1" spec={{
      caption: 'Haystack as described in the paper: the web server asks the Directory to build photo URLs, the browser fetches through a CDN or the internal Cache, and the Store reads one needle by offset.',
      nodes: [
        { id: 'browser', label: 'Browser', kind: 'client', col: 0, row: 1 },
        { id: 'web', label: 'Web server', kind: 'service', col: 1, row: 3 },
        { id: 'dir', label: 'Directory', kind: 'store', col: 2, row: 3, note: 'volume map' },
        { id: 'cdn', label: 'CDN', kind: 'edge', col: 1, row: 0 },
        { id: 'cache', label: 'Haystack Cache', kind: 'cache', col: 2, row: 1 },
        { id: 'store', label: 'Haystack Store', kind: 'store', col: 4, row: 1, accent: true, note: 'in-memory offsets' },
        { id: 'vol', label: 'Volume file', kind: 'blob', col: 4, row: 3, accent: true, note: 'append-only needles' },
      ],
      edges: [
        { from: 'browser', to: 'web', label: 'load page', step: 1 },
        { from: 'web', to: 'dir', label: 'build URLs', step: 2 },
        { from: 'browser', to: 'cdn', label: 'photo URL', step: 3 },
        { from: 'cdn', to: 'cache', label: 'miss', step: 4 },
        { from: 'cache', to: 'store', label: 'miss: vol, key', step: 5 },
        { from: 'store', to: 'vol', label: 'one seek', style: 'read', step: 6 },
      ],
    }} />
    <h3>Reported results and operations</h3>
    <p>The paper reports that each usable terabyte cost about 28% less and served about four times more reads per second than the NAS setup. Uploads are batched, since users tend to upload albums. A background checker marks unhealthy Store machines read-only; recovery from a lost machine is a bulk copy from a replica, which the authors say could take hours because of network bandwidth.</p>

    <h2>Commentary: the ideas worth keeping</h2>
    <p><strong>Count metadata, not just bytes.</strong> The most transferable lesson is the estimate the authors effectively ran: at billions of small objects, the per-object overhead of a general filesystem dominates. Ten bytes versus hundreds of bytes per object is the difference between an index that fits in RAM and one that does not. Try the arithmetic: 1 billion photos at 500 bytes of metadata is 500 GB; at 10 bytes it is 10 GB. That changes the machine you buy and the number of disk seeks per read. <ArticleLink slug="estimates-that-drive-decisions">Estimates that drive decisions</ArticleLink> is about exactly this habit.</p>
    <p><strong>Append-only plus an in-memory index is a reusable shape.</strong> Volume files with offsets in memory, flag-then-compact deletes, and a lazily written checkpoint for fast restart: this is the same skeleton you would draw for a simple log-structured <Q slug="key-value-store">key-value store</Q>. Seeing it in a photo system helps you recognize it elsewhere.</p>
    <p><strong>Separate placement metadata from object storage.</strong> The Directory knows which volume a photo lives in; the Store knows where in the volume. Each piece of metadata lives where it is used, and the hot path never asks a central service where bytes are on disk.</p>
    <p><strong>Cache with a reason.</strong> The Cache admission rules come from measured traffic, not habit. In your own sketch, ask what a cache layer will actually hit. A cache behind a CDN often sees mostly misses. <ArticleLink slug="caching-and-hot-keys">Caching and hot keys</ArticleLink> covers the general version.</p>
    <p><strong>What the paper does not try to solve.</strong> It assumes an existing system for upload processing, social metadata and access control beyond the URL cookie. Replication is full copies, which f4 (in further reading) later revisits for photos that are rarely read. It is a 2010 design; today most teams get these properties from a managed object store, and you should say so in an interview. The paper is valuable because it shows why such stores pack small objects the way they do.</p>

    <h2>Commentary: what to sketch and where it fits</h2>
    <p>For practice, reproduce the read path from memory: URL to CDN to Cache to Store, then in-memory lookup to one disk read. Then add the write path: Directory picks a writable logical volume, web server appends to every replica. Finally add delete, compaction and restart from the index file.</p>
    <Compare rows={[
      ['One file per photo on NAS or a filesystem', 'Object count is modest (millions), or the store is managed for you.', 'Per-file metadata and directory lookups cost extra disk operations on every cold read.'],
      ['Needles in large volume files with an in-memory index', 'Billions of small, write-once objects with a long tail of cold reads.', 'You own compaction, index recovery, replica repair and a placement directory.'],
      ['Managed object store plus CDN', 'You want the benefits without building storage machines.', 'Less control over cost per byte and cold-read latency; vendor limits on request rates.'],
    ]} />
    <ul>
      <li><Q slug="photo-library">Photo library</Q>: this is the closer fit. A private library is about storage efficiency over a huge long tail, multiple renditions per photo and deletes. Use the needle idea when the interviewer asks what happens below the object store, and the deletion rate to justify compaction.</li>
      <li><Q slug="photo-sharing-app">Photo sharing app</Q>: the feed and fan-out are the main event, but the CDN versus long-tail argument and the URL-as-route idea are good material for the &quot;how do photos get to the viewer&quot; follow-up.</li>
      <li><Q slug="file-sync">File sync</Q>: chunks are small, immutable objects too. The same packing and compaction reasoning applies to a chunk store.</li>
    </ul>

    <Callout title="Try it on paper" tone="try">
      <p>Without looking back, draw the read path for a photo uploaded three years ago and count disk operations in the old NFS design versus Haystack. Then size the in-memory index for one Store machine: 10 TB of volumes, average stored rendition 50 KB, about 10 bytes per entry. How much RAM is that, and would 500 bytes per entry still fit?</p>
      <p>Finally, a user deletes a photo. List every place that must change, and which of them change immediately versus later.</p>
    </Callout>

    <Takeaways items={[
      'At billions of small objects, metadata per object, not bytes, decides how many disk operations a cold read costs.',
      'Pack small immutable objects into large append-only files and keep offsets in memory; delete by flag and reclaim by compaction.',
      'Split placement metadata (which volume) from location within a volume (which offset), so the hot path needs no central lookup.',
      'Admit to a cache only what measured traffic says will hit; a cache behind a CDN often sees mostly misses.',
      'In interviews, a managed object store is a fine first answer; Haystack is how you explain what is underneath when asked.',
    ]} />
  </>;
}
