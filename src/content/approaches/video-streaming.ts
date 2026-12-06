import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'video-streaming',
  review: { status: 'checked', date: '2026-12-06', notes: 'Recomputed bandwidth, segment rate, storage and transcode estimates (all consistent) and checked the outbox, deterministic keys and conditional READY flip. Fixed a conflict between "immutable manifests" and adding rungs after publish by versioning manifest keys, and made keyframe alignment across rungs explicit for the ABR follow-up.' },
  framing: 'Two very different systems share one catalog. The write side is a batch pipeline: get a large file in reliably, then turn it into many renditions quickly and exactly once in effect. The read side is a bandwidth problem: tens of terabits per second that must come from caches near viewers, with the player itself making quality decisions. A strong answer keeps the two apart and joins them only through a small metadata record that flips to "ready".',
  assumptions: [
    'Video-on-demand only: a segment never changes once written, and each manifest version gets its own key, so segments and manifests can be cached as immutable.',
    'Viewers use players that support HTTP adaptive streaming (HLS or DASH); we can package once as CMAF segments and serve both manifest formats.',
    'A ladder of five renditions (240p to 1080p) covers most devices; 4K and newer codecs are added only for popular titles.',
    'Creators tolerate minutes of processing delay, but viewers do not tolerate startup delay or rebuffering.',
  ],
  invariants: [
    'A video is shown as playable only after its manifest and every rendition it references are durably stored.',
    'Once "upload complete" is acknowledged, the source file is stored durably (replicated object storage) before any processing starts.',
    'Segments and manifest versions are immutable: a given URL always returns the same bytes, so no cache can serve a wrong version.',
    'A re-run of any processing task produces the same output keys, so retries never create duplicate or orphaned renditions referenced by a manifest.',
  ],
  estimates: [
    { quantity: 'Peak delivery bandwidth', value: '10M streams × 4 Mbps ≈ 40 Tbps', decision: 'Only a CDN can carry this. Even a 98% hit ratio leaves ~800 Gbps of misses, so put an origin shield tier between edge caches and object storage.' },
    { quantity: 'Segment requests at peak', value: '10M streams ÷ 4 s segments ≈ 2.5M requests/s', decision: 'Segments must be static, immutable objects with long TTLs. No per-segment call to an application server.' },
    { quantity: 'Encoded storage growth', value: '5-rung ladder ≈ 10.7 Mbps ≈ 80 MB per minute; 5M minutes/day ≈ 400 TB/day, plus ~400 TB/day of sources', decision: 'Storage cost dominates over time: move sources and long-tail renditions to colder tiers, and consider generating rare renditions lazily.' },
    { quantity: 'Transcode compute', value: 'Roughly 10 CPU-minutes per video-minute for a full ladder ≈ 50M CPU-minutes/day ≈ 35,000 busy cores (rough; codec presets move this several times)', decision: 'Split videos into chunks so one long upload uses many workers in parallel, and run workers as an autoscaled pool fed by a queue.' },
  ],
  approaches: [
    {
      id: 'chunked-pipeline-cdn',
      name: 'Resumable upload, chunked transcode DAG, CDN-served segments',
      stance: 'recommended',
      summary: 'Upload in resumable parts straight to object storage. A queue-driven pipeline splits the source at keyframes, encodes each chunk into every rendition in parallel, packages 4-second segments and manifests, then flips the video to ready. Players fetch manifests and segments from a CDN with an origin shield and pick quality themselves.',
      sketch: {
        caption: 'Uploads land in object storage and feed a parallel transcode pipeline that writes segments to an origin; viewers get a manifest from the playback API and stream segments through the CDN.',
        nodes: [
          { id: 'creator', label: 'Creator app', kind: 'client', col: 0, row: 0 },
          { id: 'upload', label: 'Upload API', kind: 'service', col: 1, row: 0 },
          { id: 'raw', label: 'Source files', kind: 'blob', col: 1, row: 1, note: 'replicated' },
          { id: 'workers', label: 'Transcode workers', kind: 'worker', col: 2, row: 0, accent: true, note: 'chunk × rendition' },
          { id: 'origin', label: 'Segment origin', kind: 'blob', col: 4, row: 0, note: 'immutable keys' },
          { id: 'meta', label: 'Video metadata', kind: 'store', col: 3, row: 1, note: 'state machine' },
          { id: 'play', label: 'Playback API', kind: 'service', col: 2, row: 2 },
          { id: 'viewer', label: 'Viewer player', kind: 'client', col: 0, row: 3, note: 'picks bitrate' },
          { id: 'cdn', label: 'CDN + shield', kind: 'edge', col: 4, row: 3, accent: true },
        ],
        edges: [
          { from: 'creator', to: 'raw', label: 'resumable parts', step: 1 },
          { from: 'creator', to: 'upload', label: 'session' },
          { from: 'upload', to: 'workers', label: 'enqueue job', style: 'async', step: 2 },
          { from: 'raw', to: 'workers', label: 'read source', style: 'read' },
          { from: 'workers', to: 'origin', label: 'segments', step: 3 },
          { from: 'workers', to: 'meta', label: 'mark ready', step: 4 },
          { from: 'viewer', to: 'play', label: 'play request', step: 5 },
          { from: 'play', to: 'meta', label: 'lookup', style: 'read' },
          { from: 'viewer', to: 'cdn', label: 'manifest, segs', style: 'read', step: 6 },
          { from: 'cdn', to: 'origin', label: 'miss', style: 'read', step: 7 },
        ],
      },
      flow: [
        { title: 'Resumable upload to object storage', detail: 'The creator app asks the Upload API for an upload session (video id, part size, signed part URLs) and sends 8-16 MB parts directly to object storage. Each acknowledged part is recorded, so a reconnect resumes at the first missing part. The API completes the multipart upload and verifies a checksum before saying "upload complete".' },
        { title: 'Enqueue a processing job', detail: 'Completing the upload writes the video row in state PROCESSING and puts a job on a durable queue in the same transaction (outbox), so a crash cannot leave an uploaded file with no job.' },
        { title: 'Split, encode, package', detail: 'A coordinator task probes the source, splits it at keyframes into ~30-second chunks, and fans out one task per chunk per rendition. Workers encode with keyframes forced at the same timestamps in every rendition, so all rungs share segment boundaries. A packaging task concatenates chunk outputs into 4-second CMAF segments plus HLS and DASH manifests. Every output goes to a deterministic key (video/rendition/segment-number), so retries overwrite instead of duplicating.' },
        { title: 'Finalize and publish', detail: 'When all required renditions exist, the finalize step writes a manifest under a new versioned key (listing only renditions that exist) and then flips the metadata row to READY, pointing at that manifest version, with a conditional update (only from PROCESSING). Thumbnails and duration land in the same row. Higher rungs or extra codecs added later get a new manifest version, and the row\'s pointer moves to it; old manifest URLs stay valid.' },
        { title: 'Viewer asks to play', detail: 'The Playback API reads the metadata (cached), checks the video is READY and allowed in the viewer\'s country, and returns the current manifest version URL on the CDN, signed with a short-lived token.' },
        { title: 'Player streams from the CDN', detail: 'The player fetches the manifest, starts at a conservative rung for a fast first frame, then measures download throughput and buffer level to switch rungs at segment boundaries. All bytes come from the nearest CDN edge.' },
        { title: 'Cache misses go through the shield', detail: 'Edge misses go to a regional shield cache that collapses concurrent requests for the same segment into one origin fetch. Only shield misses reach object storage.' },
      ],
      components: [
        { name: 'Upload protocol', choice: 'Multipart upload with signed part URLs and per-part checksums', why: 'Large files over mobile networks fail often; resuming from the last acknowledged part avoids re-sending gigabytes, and bytes never pass through our application servers.' },
        { name: 'Transcode orchestration', choice: 'Queue-fed task DAG (split, encode per chunk and rendition, package, finalize)', why: 'Chunk-level parallelism turns a 2-hour video from hours of serial encoding into minutes, and a failed task retries alone instead of restarting the whole video.' },
        { name: 'Packaging', choice: 'CMAF segments, 4 seconds, with HLS and DASH manifests', why: 'One set of segment files serves both manifest formats, halving storage versus packaging twice. Four seconds balances fast quality switching against request count.' },
        { name: 'Delivery', choice: 'CDN with an origin shield and request collapsing', why: 'Immutable segments cache perfectly; the shield keeps the origin from seeing a separate miss from every edge location when a video gets popular.' },
        { name: 'Adaptive bitrate', choice: 'Client-side ABR using throughput and buffer occupancy', why: 'Only the player sees its real bandwidth moment to moment. The server just offers the ladder in the manifest.' },
        { name: 'Metadata store', choice: 'Relational or document store keyed by video id, with a cache in front', why: 'Small rows, point reads, and a state machine (UPLOADING, PROCESSING, READY, FAILED) that needs conditional updates.' },
      ],
      failures: [
        { scenario: 'A worker dies halfway through encoding a chunk', response: 'Its task lease expires and another worker retries it. Output keys are deterministic, so a partial file is simply overwritten. The packager only runs once every chunk task has reported success.' },
        { scenario: 'Crash after the renditions are written but before the row flips to READY', response: 'The video stays PROCESSING with all files present. A reconciler scans for videos stuck in PROCESSING longer than expected and re-runs the idempotent finalize step, which rewrites the same manifest version key and performs the conditional flip.' },
        { scenario: 'A viral release: 2M plays in ten minutes on one video', response: 'All viewers want the same first few segments. Request collapsing at edges and the shield means origin sees roughly one fetch per segment per shield region. For known big releases, pre-warm the first segments of the lower rungs into the CDN before publishing.' },
        { scenario: 'Transcode backlog after an upload surge', response: 'Queue depth drives worker autoscaling. Priority lanes keep short videos and large creators moving, and the pipeline can publish once a 360p and 720p rung exist, adding higher rungs afterwards.' },
        { scenario: 'A CDN location or provider has an outage', response: 'DNS or anycast steering moves viewers to another location. Manifests can list a second CDN hostname so players retry a failed segment elsewhere instead of stalling.' },
      ],
      winsWhen: 'The catalog is video-on-demand, popularity is skewed, and processing delay of minutes is acceptable in exchange for cheap, cacheable playback.',
      costs: 'Every video pays for a full ladder up front, including the many that are barely watched. The pipeline has many moving parts (DAG state, reconciler, two storage tiers), and per-title tuning or new codecs mean re-encoding large parts of the catalog.',
    },
    {
      id: 'just-in-time-renditions',
      name: 'Lazy renditions for the long tail',
      stance: 'alternative',
      summary: 'At upload, encode only a mezzanine file plus one or two common rungs. Generate other rungs (and segments for them) on the first request, cache the result, and promote a video to a full pre-encoded ladder once it crosses a view threshold.',
      flow: [
        { title: 'Minimal encode on upload', detail: 'Produce a high-quality mezzanine and the 360p and 720p rungs so every video is playable quickly.' },
        { title: 'On-demand rung', detail: 'When a player requests a missing rung, the shield forwards to a just-in-time transcoder that encodes the needed chunk, returns it, and stores it under the same immutable key.' },
        { title: 'Promote popular videos', detail: 'A view counter triggers a full ladder encode (including newer codecs) once a video becomes popular.' },
      ],
      components: [
        { name: 'JIT transcoder', choice: 'GPU or fast-preset workers behind the shield', why: 'Must produce a 4-second segment well under its playback time, or the player rebuffers.' },
      ],
      failures: [
        { scenario: 'A long-tail video suddenly goes viral', response: 'Many first requests for missing rungs arrive at once. Request collapsing ensures each chunk is encoded once; promotion kicks in quickly.' },
        { scenario: 'JIT transcoder overloaded', response: 'The manifest still lists the pre-encoded rungs, so players fall back to them instead of stalling.' },
      ],
      winsWhen: 'Storage dominates cost and most videos are watched rarely, so paying compute only when someone actually watches is cheaper than storing every rung forever.',
      costs: 'First viewers of a rung can see slower starts or quality switches; you run latency-sensitive compute on the read path, and capacity planning gets harder.',
    },
  ],
  followUpNotes: [
    'Multipart upload with an upload session id: the client asks which parts are stored and sends only the missing ones. Checksums per part and a final checksum before "complete". Bytes go straight to object storage, not through app servers, and abandoned sessions are cleaned up after a few days.',
    'The player, not the server. It measures throughput per segment and watches buffer level, then switches to a lower rung at the next segment boundary. Strong answers mention why all rungs share segment boundaries (aligned keyframes) and why a buffer-based rule avoids oscillating.',
    'On the CDN. Immutable segments with long TTLs, request collapsing at edges and at an origin shield so origin sees one miss per segment per region, and pre-warming the first segments for planned releases. The Playback API is hit once per play, so cache its metadata read too.',
    'Tier storage by popularity: move sources to archive storage after encoding, keep long-tail renditions in infrequent-access tiers, encode fewer rungs (or generate them lazily) for videos below a view threshold, and spend extra compute (per-title encoding, newer codecs) only on the popular head where it saves the most bandwidth.',
  ],
  pitfalls: [
    'Streaming whole MP4 files from an application server instead of segmenting and serving static objects from a CDN.',
    'Transcoding a long video as one serial job, so one failure restarts hours of work and big uploads block the queue.',
    'Marking a video ready when the first rendition finishes, then serving manifests that reference segments that do not exist yet.',
    'Putting quality selection on the server, which cannot see the viewer\'s real bandwidth and adds a request to every switch.',
  ],
};

export default approach;
