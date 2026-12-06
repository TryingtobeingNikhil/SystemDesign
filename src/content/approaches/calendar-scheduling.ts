import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'calendar-scheduling',
  review: { status: 'checked', date: '2026-12-06', notes: 'Checked the recurrence model, outbox fan-out, DST example and estimates. Fixed the reminder spike rate (5M due at once within a 30-second target is ~170k/s, not 80k/s), made reminders check the occurrence instead of the event version so an unrelated late edit cannot drop a valid reminder, and corrected the claim that a reschedule skips per-attendee writes.' },
  framing: 'A calendar looks like CRUD until you hit recurrence and time zones. The question tests whether you store intent (a rule in a time zone, plus exceptions) rather than an infinite list of rows, whether you can still answer "what is on my week" quickly from that, and whether each attendee\'s view derives from one canonical event. Reminders add a second, time-driven workload with a sharp spike at the top of every hour.',
  assumptions: [
    'Recurrence follows the iCalendar model: a start in local wall time, a time zone id, a duration, a rule (RRULE), cancelled dates, and overridden occurrences keyed by their original start.',
    'Week views cover a bounded window, so expanding rules for that window is cheap (a weekly series contributes at most 7 occurrences).',
    'Event details live in one canonical record; attendees store only their response and personal settings (reminder, color).',
    'Users typically have tens of active recurring series, not thousands.',
  ],
  invariants: [
    'An event has exactly one canonical record (time, rule, title, attendee list); every attendee\'s view is derived from it, so attendees cannot see different times for the same occurrence once caches refresh.',
    'A recurring occurrence keeps its local wall time in the event\'s time zone across daylight saving changes (09:00 stays 09:00 for the organizer).',
    'An attendee\'s response changes only that attendee\'s row; it never alters the event for anyone else.',
    'A reminder fires only if its occurrence still exists at that start time in the current canonical event; a moved or cancelled occurrence never triggers a reminder at its old time.',
  ],
  estimates: [
    { quantity: 'Materializing recurrences', value: 'Tens of series per user × ~250 occurrences a year × 100M users ≈ hundreds of billions of rows per year, rewritten on every series edit', decision: 'Store the rule and exceptions, not occurrences, and expand at read time for the requested window.' },
    { quantity: 'View read load', value: '10,000 views/s × ~50 events ≈ 500,000 event reads/s at peak', decision: 'Cache canonical events by id and version, and cache each user\'s expanded week, invalidated by the fan-out step when anything in it changes.' },
    { quantity: 'Invitation fan-out', value: '~50M writes/day ≈ 600/s × ~5 attendees on average ≈ 3,000 index writes/s; worst case 1,000 per event', decision: 'Fan out small index entries per attendee asynchronously; event details are never copied, so a 1,000-person reschedule writes one event row plus up to 1,000 small versioned index upserts and, for attendees with reminders, a new next-reminder row each.' },
    { quantity: 'Reminder spike', value: '~10% of 100M reminders in the busiest hour, about half of those due on the same minute mark (for example 10 minutes before 09:00) ≈ 5M due at once; delivering them within 30 seconds needs ~170,000 sends/s', decision: 'Pre-bucket reminders by minute, partition each bucket across many workers, and load the next bucket ahead of time so firing is just sending. Size the send path (and warn the notification service) for the 30-second burst, not the hourly average.' },
  ],
  approaches: [
    {
      id: 'rules-plus-attendee-index',
      name: 'Rules with exceptions, per-attendee index, expansion at read',
      stance: 'recommended',
      summary: 'Store each event once with its recurrence rule, time zone and exceptions. Fan out a tiny index entry (event id and time bounds) to each attendee. To render a week, find the attendee\'s events overlapping the window, expand rules in each event\'s time zone, apply exceptions, and convert to the viewer\'s zone. Reminders keep only the next occurrence per attendee in minute buckets.',
      sketch: {
        caption: 'Edits write one canonical event; a fan-out worker updates each attendee\'s index and reminders; week views read the index and expand rules into occurrences.',
        nodes: [
          { id: 'org', label: 'Organizer', kind: 'client', col: 0, row: 0 },
          { id: 'att', label: 'Attendee', kind: 'client', col: 0, row: 2 },
          { id: 'api', label: 'Calendar API', kind: 'service', col: 1, row: 1, note: 'expands rules' },
          { id: 'events', label: 'Event store', kind: 'store', col: 2, row: 0, accent: true, note: 'rule + tz' },
          { id: 'fanout', label: 'Fan-out worker', kind: 'worker', col: 3, row: 0, note: 'reads outbox' },
          { id: 'index', label: 'Attendee index', kind: 'store', col: 3, row: 1, accent: true, note: 'user → events' },
          { id: 'week', label: 'Week cache', kind: 'cache', col: 2, row: 2 },
          { id: 'rem', label: 'Reminders', kind: 'worker', col: 5, row: 1, note: 'minute buckets' },
          { id: 'notify', label: 'Notifications', kind: 'external', col: 5, row: 3 },
        ],
        edges: [
          { from: 'org', to: 'api', label: 'create / edit', step: 1 },
          { from: 'api', to: 'events', label: 'write + outbox', step: 1 },
          { from: 'events', to: 'fanout', label: 'outbox', style: 'async', step: 2 },
          { from: 'fanout', to: 'index', label: 'upsert entries', style: 'async', step: 2 },
          { from: 'att', to: 'api', label: 'week view', step: 3 },
          { from: 'api', to: 'index', label: 'overlapping', style: 'read', step: 3 },
          { from: 'api', to: 'week', label: 'expanded week', style: 'read', step: 4 },
          { from: 'fanout', to: 'rem', label: 'next reminder', style: 'async', step: 5 },
          { from: 'rem', to: 'notify', label: 'send', step: 5 },
        ],
      },
      flow: [
        { title: 'Write the canonical event', detail: 'The API writes the event row (title, local start, IANA time zone, duration, RRULE, version), its attendee rows and any exception rows in one transaction, plus an outbox row describing the change. Edits use optimistic concurrency (if-version-matches). Moving one occurrence adds an override keyed by its original start; "this and following" ends the old series with an UNTIL date and creates a new series. RSVPs take the same path but only update the responder\'s attendee row. The organizer\'s own index entry and week cache are updated before the response, so they see the change immediately.' },
        { title: 'Fan out to attendees', detail: 'A worker reads the outbox and upserts one index entry per attendee: (user id, event id, first start in UTC, last end in UTC or null for no end, event version). It also sends invitation or update notices and invalidates affected cached weeks. Upserts are keyed and versioned, so replaying the outbox is harmless.' },
        { title: 'Find events for a window', detail: 'For a week view, the API queries the viewer\'s index (sharded by user id) for entries whose bounds overlap the window: first start before the window ends, and last end after the window starts or no end at all.' },
        { title: 'Expand, apply exceptions, convert', detail: 'For each event, the API loads the canonical record from cache, expands the rule in the event\'s own time zone for that window, removes cancelled dates, replaces overridden occurrences, then converts each occurrence to the viewer\'s zone. The result is cached as the viewer\'s expanded week. Free/busy uses the same expansion but returns only busy intervals for accepted or tentative events.' },
        { title: 'Schedule and fire reminders', detail: 'For each attendee with a reminder, the worker writes only the next occurrence\'s reminder into a bucket keyed by fire minute (partitioned by hash), carrying the event version. Scheduler workers load each bucket a minute early, fire at the exact time through the notification service with an idempotency key (user, event, occurrence start), skip reminders whose occurrence no longer exists at that start in the current canonical event (moved or cancelled) or whose attendee declined, then compute and insert the next occurrence\'s reminder.' },
      ],
      components: [
        { name: 'Event model', choice: 'Local start + IANA time zone + duration + RRULE, with cancellation and override rows keyed by original start', why: 'Stores intent compactly, survives daylight saving changes and time zone rule updates, and makes "move one occurrence" a single small row.' },
        { name: 'Attendee index', choice: 'Per-user table of (event id, UTC bounds, version), sharded by user id', why: 'Answers "what might be on my week" with one range query on one shard, without copying event details into 1,000 places.' },
        { name: 'Change propagation', choice: 'Transactional outbox and an idempotent fan-out worker', why: 'An event edit and its fan-out cannot drift apart: the change and the intent to propagate it commit together, and replays are safe.' },
        { name: 'Read caching', choice: 'Event cache by (id, version) plus per-user expanded week cache with a one-minute TTL', why: 'Most views repeat within minutes; the fan-out step knows exactly which users\' weeks to invalidate.' },
        { name: 'Reminders', choice: 'Next-occurrence-only rows in minute buckets, checked against the current event at fire time', why: 'An unbounded series never creates unbounded rows, and edits never need to hunt down old reminders because stale ones are discarded when they come due. Checking the occurrence rather than the version means an unrelated edit (a title change) just before the hour cannot cancel a still-valid reminder, and the idempotency key dedupes the old and re-inserted rows.' },
      ],
      failures: [
        { scenario: 'The fan-out worker crashes after updating 200 of 400 attendees', response: 'The outbox entry is not marked done, so another worker replays it. Versioned upserts make the first 200 a no-op. Meanwhile the other 200 still have an index entry pointing at the same canonical event, so they see the new time as soon as their cached week is invalidated on replay or expires (week caches carry a one-minute TTL as a backstop).' },
        { scenario: 'Organizer and a delegate edit the same event at once', response: 'Both send the version they read; the second write fails the version check and the client reloads and reapplies, so one edit is never silently lost.' },
        { scenario: 'Reminder spike at the top of the hour', response: 'Buckets are partitioned and pre-loaded, so workers only send. If sending falls behind, reminders still fire late up to the event start, and are dropped after it with a metric. The notification service sees a predictable burst it can pre-scale for.' },
        { scenario: 'A government changes its daylight saving rules', response: 'Because events store wall time and a zone id, updating the time zone database fixes future expansions automatically. A job recomputes cached UTC bounds, week caches and pending reminders for events in affected zones.' },
        { scenario: 'Week cache unavailable', response: 'The API expands on the fly from the index and event cache. Expansion for one week is CPU-cheap, so this costs latency but not correctness.' },
      ],
      winsWhen: 'Recurring events are common and often open-ended, edits to whole series are frequent, and reads are bounded windows (day, week, month).',
      costs: 'Every read pays for rule expansion and exception merging, so the expansion code must match iCalendar semantics exactly. Queries like "all meetings anywhere at 10:00 next Tuesday" or reporting across many users need a separate materialized pipeline.',
    },
    {
      id: 'materialized-occurrences',
      name: 'Materialize occurrences in a rolling window',
      stance: 'alternative',
      summary: 'Keep the rule as the source of truth but also write one row per occurrence per attendee for the next 12 months. Views and free/busy become plain range queries; a nightly job extends the window for open-ended series.',
      flow: [
        { title: 'Write rule and generate rows', detail: 'On create or edit, a worker expands the series for 12 months and writes (user, start UTC, end UTC, event id, occurrence id) rows for each attendee.' },
        { title: 'Read by range', detail: 'A week view is a single index range scan by user and start time, with no expansion logic on the read path.' },
        { title: 'Extend nightly', detail: 'A job adds the next day\'s occurrences for open-ended series so the window always covers a year ahead.' },
      ],
      components: [
        { name: 'Occurrence table', choice: 'Partitioned by user, indexed by start time', why: 'Range queries and SQL-style free/busy joins become trivial.' },
      ],
      failures: [
        { scenario: 'A daily series with 500 attendees is moved', response: 'Roughly 250 occurrences × 500 attendees = 125,000 rows are rewritten; run it as a background job and serve from the rule until it finishes.' },
        { scenario: 'The extension job falls behind', response: 'Views far in the future show gaps; fall back to rule expansion beyond the materialized horizon.' },
      ],
      winsWhen: 'Most series are short, reads vastly outnumber series edits, and you need ad hoc queries over occurrences (reporting, room utilization, search).',
      costs: 'Large write amplification on series edits, a rolling-extension job to run forever, two representations that can disagree, and storage that grows with attendees times occurrences.',
    },
  ],
  followUpNotes: [
    'One row with a local start, zone id, duration and a rule like FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR with no UNTIL. The index stores a null end bound. Moving one occurrence adds an override row keyed by its original start (the recurrence id) with the new time; cancelling adds an exception date. Strong answers mention splitting the series for "this and all following".',
    'Store 10:00 in America/New_York and expand in that zone. Between the US change (second Sunday of March) and the UK change (last Sunday of March), the London attendee sees the meeting at 14:00 instead of 15:00, and it returns to 15:00 after the UK change. That is correct behavior for an organizer-anchored event. Storing a fixed UTC time instead would move it for the organizer.',
    'One canonical event row changes (plus an outbox row). The asynchronous, idempotent fan-out upserts each attendee\'s small index entry (new version and bounds) and re-inserts the next reminder at the new time; event details are never copied. Each attendee\'s next view reads the canonical event, so details are fresh once the event and week caches are invalidated. Notices go out through the notification path, not inline.',
    'For each person, expand their events over the two-week window (accepted and tentative only, honoring events marked free), merge into sorted busy intervals, and cache per user per week. A scheduling service intersects the complements within each person\'s working hours in their own zone and returns candidate slots. Only busy intervals cross the permission boundary, never titles.',
    'Reminders are already bucketed by minute and partitioned, and workers load the next bucket early, so 08:50 is just a burst of sends spread over many workers, sized for about 5M sends in 30 seconds (~170,000/s). Stale ones are skipped by checking the occurrence against the current event. Strong answers note that only the next occurrence is stored per attendee, the notification service is warned about the predictable spike, and late reminders after the event start are dropped rather than sent.',
  ],
  pitfalls: [
    'Writing a row for every future occurrence of an open-ended series, then discovering edits rewrite thousands of rows per attendee.',
    'Storing everything as UTC instants, so a recurring 09:00 meeting drifts to 08:00 or 10:00 after a daylight saving change.',
    'Copying the full event into each attendee\'s calendar, so updates must find and rewrite every copy and attendees can see different versions.',
    'Scheduling reminders far in advance for every occurrence instead of only the next one, then failing to cancel them when the series changes.',
  ],
};

export default approach;
