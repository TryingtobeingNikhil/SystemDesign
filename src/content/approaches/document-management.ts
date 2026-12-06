import type { WorkedApproach } from '../schema';

const approach: WorkedApproach = {
  slug: 'document-management',
  review: { status: 'checked', date: '2026-12-06', notes: 'Verified storage and rate estimates, optimistic commit, ACL-source model and sketch. Added client_save_id with a unique key so the lost-response retry case is actually implemented, added soft delete for the delete requirement, and made the permission invariant honest about a 5-second, invalidated ACL cache.' },
  framing: 'This is a data-modeling question. It tests whether you model pages as a pointer to immutable revisions, use optimistic concurrency so a stale save is detected instead of overwriting, represent inherited permissions so a change at the top does not require touching thousands of rows, and keep search results inside the user\'s permissions.',
  assumptions: [
    'Edits are page-at-a-time saves, not keystroke streams; conflicts are rare but must be handled correctly when they happen.',
    'Page content is structured as blocks (paragraphs, headings, lists), so a client can merge non-overlapping block edits.',
    'Explicit permission overrides are uncommon: a workspace with 100,000 pages has at most a few hundred pages with their own ACL.',
    'One workspace never needs to search another, so search can be partitioned by workspace.',
  ],
  invariants: [
    'A save succeeds only if it was based on the page\'s current revision; otherwise it is rejected and nothing changes.',
    'Revisions are append-only and immutable: restoring creates a new revision; history is never rewritten (except an explicit admin purge for legal reasons).',
    'A user sees a page, in reads or search results, only if their effective permission on it allows reading, judged against ACLs no more than a few seconds old (cached ACLs are invalidated on change and expire after 5 seconds).',
  ],
  estimates: [
    { quantity: 'Revision storage', value: '200k saves/day × 20 KB ≈ 4 GB/day ≈ 1.5 TB/year', decision: 'Full snapshots per revision are affordable, so store every revision whole in object storage and compute diffs on demand instead of maintaining delta chains.' },
    { quantity: 'Write rate', value: '~2.3 saves/s average, ~25/s peak', decision: 'One relational primary handles saves with real transactions; no sharding needed for the write path.' },
    { quantity: 'Read rate', value: '20M views/day ≈ 230/s average, ~2,500/s peak, plus hot pages', decision: 'Cache rendered HTML keyed by (page, revision): it is immutable, so the only freshness concern is the small "current revision" pointer and the permission check.' },
    { quantity: 'Pages with explicit ACLs per workspace', value: 'hundreds out of up to 100,000', decision: 'Store each page\'s nearest ACL source instead of a full ACL, so revoking access on a top-level page changes one ACL and zero page rows.' },
  ],
  approaches: [
    {
      id: 'optimistic-revisions',
      name: 'Immutable revisions with optimistic concurrency',
      stance: 'recommended',
      summary: 'A page row points at its current revision. A save writes a new immutable revision and moves the pointer with a conditional update on the base revision number; a mismatch returns 409 and the client merges. Permissions are stored on a few "ACL source" pages that descendants reference, and an outbox in the same transaction feeds a per-workspace search index that filters by ACL source.',
      sketch: {
        caption: 'Reads come from a cache of rendered revisions; saves write an immutable body and then conditionally advance the page pointer, returning 409 on a stale base; an outbox feeds the search indexer.',
        nodes: [
          { id: 'editor', label: 'Editor', kind: 'client', col: 0, row: 1 },
          { id: 'svc', label: 'Page service', kind: 'service', col: 2, row: 1, accent: true, note: 'checks permission' },
          { id: 'cache', label: 'Rendered cache', kind: 'cache', col: 2, row: 0, note: 'key = page, rev' },
          { id: 'blob', label: 'Revision bodies', kind: 'blob', col: 3, row: 0, note: 'immutable' },
          { id: 'db', label: 'Pages DB', kind: 'store', col: 4, row: 1, accent: true, note: 'pages, revisions, outbox' },
          { id: 'indexer', label: 'Indexer', kind: 'worker', col: 4, row: 2 },
          { id: 'search', label: 'Search index', kind: 'store', col: 2, row: 2, note: 'per workspace' },
        ],
        edges: [
          { from: 'editor', to: 'svc', label: 'open / save', step: 1, bend: 0.7 },
          { from: 'svc', to: 'cache', label: 'rendered rev', style: 'read', step: 1 },
          { from: 'svc', to: 'blob', label: 'PUT body', step: 2 },
          { from: 'svc', to: 'db', label: 'if rev = 12', step: 3 },
          { from: 'svc', to: 'editor', label: '409 + latest', step: 4, bend: 1.4 },
          { from: 'db', to: 'indexer', label: 'outbox', style: 'async', step: 5 },
          { from: 'indexer', to: 'search', label: 'upsert doc', style: 'async', step: 5 },
          { from: 'svc', to: 'search', label: 'query + ACL', style: 'read', step: 6 },
        ],
      },
      flow: [
        { title: 'Open a page', detail: 'The service resolves the user\'s effective permission (the page\'s ACL source, cached with a 5-second TTL and invalidated when that ACL changes), reads the page row to get current_rev (a deleted page returns 404), and serves rendered HTML from the cache keyed by (page, rev), rendering from the revision body on a miss. The response includes the revision number the editor is based on.' },
        { title: 'Save: write the body', detail: 'The editor sends the new content with base_rev = 12. The service writes the content to object storage under a new immutable key. Writing the body first means a committed revision never points at missing content.' },
        { title: 'Save: conditional commit', detail: 'In one transaction: insert revision (page_id, rev_no = 13, body_key, author, created_at, client_save_id) with unique keys on (page_id, rev_no) and (page_id, client_save_id); UPDATE pages SET current_rev = 13 WHERE id = ? AND current_rev = 12; insert an outbox row. If the update touches zero rows, roll back.' },
        { title: 'Conflict', detail: 'On rollback the service returns 409 with revision 13\'s content. The editor does a three-way merge (base 12, mine, theirs) block by block: non-overlapping edits merge automatically and the user resubmits with base_rev = 13; overlapping blocks are shown side by side for the user to resolve.' },
        { title: 'Index the change', detail: 'A relay reads the outbox and the indexer upserts the page into its workspace\'s search index with title, text, path and acl_source_id. With a ~1-second index refresh, new saves are searchable well within a minute.' },
        { title: 'Search', detail: 'The service computes the set of ACL sources the user can read in this workspace (cached, usually a few hundred IDs) and queries with a filter acl_source_id IN that set. Before returning, it rechecks the top results against the database, so an index that lags a permission change can never leak a page.' },
      ],
      components: [
        { name: 'Data model', choice: 'pages(id, workspace, parent_id, title, current_rev, acl_source_id, deleted_at) and revisions(page_id, rev_no, body_key, author, created_at, client_save_id)', why: 'The page row is a small mutable pointer; everything else is immutable, which makes history, diffs, restores and caching straightforward. Delete is a soft delete (deleted_at set in the same kind of transaction, with an outbox row that removes the page from search), so a deleted page can be restored with its history.' },
        { name: 'Concurrency control', choice: 'Optimistic: conditional update on current_rev, 409 with latest on mismatch', why: 'Conflicts are rare and saves are short, so detecting them is cheaper than locking. The unique (page_id, rev_no) key is a second guard against two saves producing the same revision number.' },
        { name: 'Permissions', choice: 'Explicit ACLs only on override pages; every page stores acl_source_id, its nearest ancestor (or itself) with an explicit ACL', why: 'Changing who can read a subtree edits one ACL. Only moving a page or adding or removing an override rewrites acl_source_id for the affected subtree.' },
        { name: 'Revision storage', choice: 'Full snapshot per revision in object storage', why: 'At 1.5 TB a year, snapshots are cheap and any revision loads in one read. Diffs are computed on demand between any two snapshots.' },
        { name: 'Search', choice: 'Per-workspace inverted index fed by a transactional outbox, filtered by acl_source_id, with a post-filter recheck', why: 'The outbox guarantees every committed save is indexed even if the indexer was down. The filter keeps queries fast; the recheck makes the "never show a forbidden page" invariant independent of index lag.' },
      ],
      failures: [
        { scenario: 'Service crashes after writing the body but before the transaction commits', response: 'The save never happened from the user\'s point of view (no revision row, pointer unchanged). The orphan body is invisible and a periodic job deletes bodies with no revision row older than a day. The editor retries with the same base and either succeeds or gets a 409.' },
        { scenario: 'Save succeeds but the response is lost, and the editor retries', response: 'The retry carries the same client save ID; the service finds the revision it already created and returns success instead of a 409 against its own edit.' },
        { scenario: 'A page gets 10,000 views per second', response: 'Rendered HTML for (page, rev) is immutable, so an in-process cache plus the shared cache serve it; the current_rev pointer is cached for a few seconds and invalidated on save. Permission checks hit the cached ACL. For public pages, the edge can cache with a short max-age.' },
        { scenario: 'Indexer falls behind after a burst of bulk imports', response: 'The outbox buffers changes, so nothing is lost; search freshness lags. Alert when outbox age exceeds the 1-minute target and scale indexers per workspace partition. Post-filter rechecks keep permissions correct meanwhile.' },
      ],
      winsWhen: 'Saves are discrete and conflicts are uncommon, content can be merged at block level, and you want simple, auditable history.',
      costs: 'Users occasionally see a conflict and must merge. The client needs a three-way merge, and permission-aware search needs both an index filter and a recheck.',
    },
    {
      id: 'checkout-locks',
      name: 'Pessimistic edit locks (check-out)',
      stance: 'alternative',
      summary: 'Opening a page for editing acquires an exclusive lock with a lease (for example 10 minutes, renewed by the editor every minute). Others can read but not edit until the lock is released or the lease expires.',
      flow: [
        { title: 'Acquire the lock', detail: 'A conditional write sets locked_by and lock_expires_at only if the page is unlocked or the previous lease has expired.' },
        { title: 'Edit and save', detail: 'Saves are accepted only from the lock holder, then the lock is released.' },
      ],
      components: [
        { name: 'Lock lease', choice: 'Lease with heartbeat renewal and a fencing token (lock version) checked on save', why: 'An editor whose lease expired cannot overwrite the page after someone else acquired the lock.' },
      ],
      failures: [
        { scenario: 'An editor closes their laptop while holding the lock', response: 'Others are blocked until the lease expires; admins need a "break lock" action.' },
      ],
      winsWhen: 'Content cannot be merged (structured forms, legal documents, large tables), edits are long, and losing an hour of work to a conflict is worse than waiting for a lock.',
      costs: 'Blocking, abandoned locks, and a worse experience on popular pages where many people want to fix small things.',
    },
  ],
  followUpNotes: [
    'The first save moves current_rev from 12 to 13. The second save\'s conditional update matches zero rows, so it gets a 409 with revision 13 and a three-way merge (base 12, mine, theirs). Non-overlapping block edits merge automatically; overlapping ones need the user.',
    'Restore creates a new revision with the old content, so history stays append-only and the vandal\'s revision remains visible and attributable. Only an explicit admin purge (for legal or private data) hides or deletes a revision body, and that is audited.',
    'With acl_source_id, revoking access on the top-level page edits its ACL and all 3,000 descendants inherit the change immediately, with no page rows rewritten. Search filters by readable ACL sources, so results change at once; the post-filter recheck covers any lag. Subpages with their own override are unaffected, which is the expected semantics.',
    'Rendered (page, revision) HTML is immutable and cacheable in process and in a shared cache; the current revision pointer is cached briefly and invalidated on save. Permission checks use cached ACLs. Public pages can also use edge caching with a short max-age.',
  ],
  pitfalls: [
    'Updating pages in place with last-writer-wins, which silently loses the first editor\'s work.',
    'Copying ACLs onto every page, so revoking access on a top-level page means rewriting thousands of rows and reindexing them all.',
    'Filtering search results only after retrieval from an index without any ACL field, which makes queries slow and pagination wrong.',
    'Making real-time co-editing (operational transforms or CRDTs) the core of the design when the requirements are about revisions and safe saves.',
  ],
};

export default approach;
