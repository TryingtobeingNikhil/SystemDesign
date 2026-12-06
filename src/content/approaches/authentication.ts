import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'authentication',
  review: { status: 'checked', date: '2026-12-06', notes: 'Rechecked the Argon2id math (2,000/s × 50 ms single-core ≈ 100 cores, ~100 in flight × 64 MB ≈ 6.4 GB; 500 cores and ~32 GB at 10,000/s) and stated the parallelism-1 assumption; other estimates hold. Fixed two gaps: the refresh retry grace required storing plaintext successors (now it rotates again), and a crash between revoking and publishing could lose a revocation (now an outbox).' },
  framing: 'The question tests whether you can balance three forces: per-request checks must be cheap (200,000/s), revocation must be fast (60 s), and the login endpoint is a target that attackers will hammer. The core decision is stateless signed tokens versus server-side session lookups, and the interesting part is how you get the speed of one with the revocability of the other. Password storage, refresh rotation and recovery are where correctness lives.',
  assumptions: [
    'All 30 services are internal and can run a small shared library to verify tokens and hold a revocation list in memory.',
    'Revocations are rare relative to requests: well under 1% of daily users revoke a session on a normal day.',
    'Mobile clients can store a refresh token in the platform keystore; web clients use an HttpOnly, Secure, SameSite cookie.',
    'A login can take 100-300 ms; nobody notices, and it buys room for a deliberately slow password hash.',
  ],
  invariants: [
    'The stored password verifier cannot be reversed: only a salted, memory-hard hash (Argon2id) is stored, never the password or a fast hash.',
    'After a revocation is committed, no service accepts an access token for that session for more than 60 seconds.',
    'A refresh token is valid for exactly one successful exchange; presenting a spent token (outside a short retry grace) revokes its whole token family.',
    'Unknown-email and wrong-password logins are indistinguishable to the caller, in body and in timing.',
    'A password reset token is single use, expires, and every session is revoked when the password changes.',
  ],
  estimates: [
    { quantity: 'Password hashing CPU at peak', value: '2,000 logins/s × ~50 ms of single-core time per Argon2id hash (64 MB, parallelism 1) ≈ 100 busy cores, with ~100 hashes in flight × 64 MB ≈ 6.4 GB RAM', decision: 'Run hashing on a dedicated, autoscaled pool with a concurrency cap. At 10,000 stuffing attempts/s the same math is 500 cores and ~32 GB, so bots must be filtered before the hash, not after.' },
    { quantity: 'Token checks across services', value: '200,000 req/s × ~0.1 ms signature verify ≈ 20 cores fleet-wide', decision: 'Local signature verification fits easily inside the 2 ms budget, so services do not need a network call to an auth service per request.' },
    { quantity: 'Revocation list size', value: '~50,000 revocations/day ≈ 350 per 10-minute token lifetime; even a mass revoke of 1M sessions × 16 B ≈ 16 MB', decision: 'Every service can hold the full list of recently revoked session ids in memory; entries can be dropped once tokens issued before them have expired.' },
    { quantity: 'Refresh traffic', value: '5M DAU × ~6 refreshes/day (10-min tokens, ~1 h active) ≈ 350/s average, ~1,500/s peak', decision: 'Refresh is cheap enough to go through a strongly consistent session store on every call, which is what makes rotation and reuse detection possible.' },
  ],
  approaches: [
    {
      id: 'short-tokens-revocation-push',
      name: 'Short-lived signed tokens, rotating refresh tokens, pushed revocations',
      stance: 'recommended',
      summary: 'Login issues a 10-minute signed access token carrying a session id, plus an opaque refresh token stored hashed in a session store. Services verify the signature locally and check an in-memory denylist of revoked session ids that the auth service pushes within seconds. Refresh tokens rotate on every use and reuse revokes the family.',
      sketch: {
        caption: 'Login passes edge attempt limits, verifies an Argon2id hash and creates a session; services verify tokens locally and receive revoked session ids over a bus.',
        nodes: [
          { id: 'client', label: 'App', kind: 'client', col: 0, row: 1 },
          { id: 'edge', label: 'Gateway', kind: 'edge', col: 1, row: 1, note: 'bot checks' },
          { id: 'limits', label: 'Attempt counters', kind: 'cache', col: 1, row: 0, note: 'IP, ASN, account' },
          { id: 'auth', label: 'Auth service', kind: 'service', col: 2, row: 1, accent: true },
          { id: 'users', label: 'Credentials', kind: 'store', col: 2, row: 0, note: 'Argon2id hashes' },
          { id: 'sessions', label: 'Session store', kind: 'store', col: 4, row: 1, accent: true, note: 'refresh families' },
          { id: 'bus', label: 'Revocations', kind: 'queue', col: 4, row: 3 },
          { id: 'api', label: 'API services', kind: 'service', col: 1, row: 3, note: 'verify + denylist' },
        ],
        edges: [
          { from: 'client', to: 'edge', label: 'requests', step: 1 },
          { from: 'edge', to: 'limits', label: 'check + incr', style: 'read', step: 2 },
          { from: 'edge', to: 'auth', label: 'forward', step: 3 },
          { from: 'auth', to: 'users', label: 'verify hash', style: 'read', step: 4 },
          { from: 'auth', to: 'sessions', label: 'create session', step: 5, bend: 1.2 },
          { from: 'edge', to: 'api', label: 'Bearer token', step: 6 },
          { from: 'auth', to: 'sessions', label: 'rotate refresh', step: 7, bend: -1.2 },
          { from: 'sessions', to: 'bus', label: 'revoked sid', style: 'async', step: 8 },
          { from: 'bus', to: 'api', label: 'denylist', style: 'async', step: 8 },
        ],
      },
      flow: [
        { title: 'Requests arrive at the gateway', detail: 'Logins and ordinary API calls both enter through the gateway. TLS terminates there, and the gateway attaches IP, ASN and a device cookie (set after any previous successful login) to the request.' },
        { title: 'Check attempt counters before any expensive work', detail: 'Sliding-window counters per IP, per ASN, per normalized email and globally decide allow, challenge, or reject. Known devices for that account get a separate, generous budget so a stuffing wave does not lock out the owner.' },
        { title: 'Forward to the auth service', detail: 'Only requests that passed the cheap checks reach the auth service, which owns credentials and sessions.' },
        { title: 'Verify the password', detail: 'Load the record by normalized email and verify against the stored Argon2id hash (unique salt, ~64 MB, ~50 ms) on a capped hashing pool. If the email is unknown, verify against a fixed dummy hash so timing matches. If MFA is enabled, return a short-lived MFA ticket bound to this attempt instead of tokens; the TOTP check rejects codes from an already-used time step.' },
        { title: 'Create the session', detail: 'Write a session row (session id, user, device, created, last used, refresh family id, hash of the current refresh token, expiry 60 days). Return a 10-minute access token signed with the current key (key id in the header) containing user id, session id and issued-at, plus the opaque refresh token.' },
        { title: 'Call APIs with the access token', detail: 'The gateway routes API calls to services without touching the auth service. Each service verifies the signature with cached public keys, checks expiry, and checks the session id against its in-memory denylist. No network call on the request path.' },
        { title: 'Refresh and rotate', detail: 'The client exchanges the refresh token for a new pair. In one conditional update, the session store checks the presented hash equals the current one, replaces it with the new token\'s hash and records the predecessor\'s hash. A predecessor presented again within 30 seconds (a lost-response retry) is rotated once more: a fresh successor is issued and the unused one is invalidated, so the store never needs plaintext tokens. Presented later, it is treated as theft and the whole family is revoked. A thief who replays inside the grace window is still caught at the next rotation, when the other party presents a now-spent token.' },
        { title: 'Revoke and push', detail: 'Sign out, password change or admin lock marks sessions revoked and writes an outbox row in the same transaction; a relay publishes the session ids on a revocation bus and retries until it succeeds, so a crash between the two steps cannot lose a revocation. Services add them to the denylist with an expiry of 10 minutes (one token lifetime), after which the token would be rejected anyway.' },
      ],
      components: [
        { name: 'Password storage', choice: 'Argon2id with per-user salt, parameters versioned per record', why: 'Memory-hard hashing makes offline guessing expensive after a leak. Versioned parameters let you rehash on next successful login when you raise the cost.' },
        { name: 'Access token', choice: 'Asymmetrically signed (for example Ed25519), 10-minute expiry, key id header, rotated signing keys', why: 'Services verify locally in about 0.1 ms and can never mint tokens, because they only hold public keys.' },
        { name: 'Session store', choice: 'Strongly consistent store keyed by session id, with an index by user id', why: 'Refresh rotation and "revoke all for user" need conditional writes and a consistent view; the traffic (~1,500/s) is small.' },
        { name: 'Revocation path', choice: 'Pub/sub fan-out plus a periodic full snapshot pull', why: 'Push meets the 60-second bound in the normal case; the snapshot repairs anything a service missed while disconnected.' },
        { name: 'Attempt counters', choice: 'Sliding windows in a shared in-memory store next to the gateway tier, keyed by IP, ASN, account and device', why: 'Rejecting or challenging before the hash protects the 100-core hashing pool from a 10,000/s stuffing burst.' },
      ],
      failures: [
        { scenario: 'Refresh succeeds in the store but the response is lost (crash between rotate and reply)', response: 'The client retries with the old token. Inside the 30-second grace it gets a fresh successor (the lost one is invalidated) instead of a family revocation, so a flaky network does not log users out. Outside the grace window, reuse is treated as theft.' },
        { scenario: 'Credential stuffing burst of 10,000 attempts/s', response: 'Counters and challenges at the gateway drop most attempts before hashing; the hashing pool has a hard concurrency cap with priority for known devices, so excess unknown traffic queues briefly and then gets 429 rather than starving real users. Check submitted passwords against a breached-password set at signup and reset.' },
        { scenario: 'A service misses revocation messages (bus partition)', response: 'Each service tracks the time of its last message and heartbeat. If it is more than 30 seconds stale it pulls the full denylist snapshot; if it cannot, it falls back to asking the auth service about each session id, cached for 30 seconds, rather than silently trusting tokens.' },
        { scenario: 'Session store unavailable', response: 'Existing access tokens keep working for up to 10 minutes. Logins and refreshes fail closed with a retryable error; clients keep their refresh token and retry with backoff.' },
        { scenario: 'A signing key is exposed', response: 'Publish a new key, stop signing with the old one, and remove it from the trusted set after one token lifetime; for a confirmed compromise, remove it immediately and accept that every user refreshes once.' },
      ],
      winsWhen: 'Many independent services must authenticate every request cheaply, revocation within about a minute is acceptable, and you can ship a shared verification library.',
      costs: 'Two token types and a revocation fan-out to operate. Revocation is bounded (seconds normally, 60 s worst case), not instant. Key rotation and clock skew between services need care.',
    },
    {
      id: 'opaque-sessions',
      name: 'Opaque session ids checked against a session store',
      stance: 'alternative',
      summary: 'Login returns a random session id. Every request carries it, and a gateway looks it up in a replicated session store (with a short local cache) and forwards the user id to services.',
      flow: [
        { title: 'Login creates a session row', detail: 'Same password verification; the response is a random 256-bit session id in a cookie or header.' },
        { title: 'Gateway looks up each request', detail: 'The gateway checks a local cache (TTL a few seconds), then the session store, and adds a trusted user header for downstream services.' },
        { title: 'Revocation deletes the row', detail: 'Revocation takes effect as soon as caches expire, typically within seconds.' },
      ],
      components: [
        { name: 'Session store', choice: 'Replicated in-memory key-value store keyed by session id', why: 'Point lookups at 200,000/s are well within a small cluster, especially with a gateway-side cache.' },
      ],
      failures: [
        { scenario: 'Session store outage', response: 'Every authenticated request fails, not just logins. Needs multi-zone replication and careful cache fallback.' },
        { scenario: 'A service is called without passing through the gateway', response: 'It cannot authenticate on its own, so the network must ensure all traffic arrives via the gateway or services must call the store.' },
      ],
      winsWhen: 'All traffic flows through one gateway, near-instant revocation matters (banking, admin consoles), or you want the simplest model to reason about.',
      costs: 'A hard runtime dependency on every request and an extra hop. Harder to authenticate service-to-service calls that bypass the gateway.',
    },
  ],
  followUpNotes: [
    'Store a per-user random salt and an Argon2id (or scrypt/bcrypt) hash with versioned parameters, never encryption and never a fast hash like SHA-256. Tune cost so one verify takes tens of milliseconds and enough memory to hurt GPUs, then do the capacity math (2,000/s × 50 ms is about 100 cores) and explain why that forces filtering abusive traffic before hashing. Mention rehash on login when parameters change and a constant-time compare.',
    'The session is marked revoked in the store, its id goes on the bus, and every service rejects tokens with that session id within seconds. The phone\'s next API call fails with 401, its refresh also fails because the session is revoked, and it returns to the login screen. State the worst case (a service that missed the push falls back after 30 s and is bounded by 60 s) and why short access-token lifetimes keep the denylist small.',
    'Per-IP limits fail because each IP sends one or two attempts. Use counters per ASN, per device fingerprint, per target account and global failure ratio; challenge rather than block when unsure; give known devices their own budget so the owner can still log in; never hard-lock accounts on failures alone, since that hands attackers a denial of service. Detecting the distributed campaign itself is a bigger topic (see the botnet defense question).',
    'Refresh rotation with token families: each use issues a new token and records the predecessor. If a spent token appears again after the retry grace, either the attacker or the real app is replaying it, so revoke the whole family and force a fresh login. Explain the race: whoever refreshes first wins, the second presenter triggers revocation, and the real user re-authenticates.',
    'Generate a random 256-bit token, store only its hash with user id, expiry (about 30 minutes) and the current password version. Use it once via a conditional update. On success, set the new password, bump the password version (which invalidates any other outstanding reset tokens) and revoke all sessions. Respond identically whether or not the email exists, rate-limit reset requests per account, and require MFA after reset if it was enabled.',
  ],
  pitfalls: [
    'Using long-lived stateless tokens (days) and then having no way to revoke them, or adding a per-request database check that silently turns them back into sessions.',
    'Hashing passwords with a fast general-purpose hash, or encrypting them so they can be "recovered".',
    'Locking accounts after N failures, which lets anyone lock out any user they can name.',
    'Revealing whether an email exists through different error messages, response times or the reset flow.',
  ],
};

export default approach;
