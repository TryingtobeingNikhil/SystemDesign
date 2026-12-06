# Product and scaling plan

**Goal:** Give anyone a question and a sheet of paper, real or digital. Practice means sketching and explaining. Reading the catalog, opening a board, printing, and exporting must stay free and account-free. Private drafts stay on the learner’s device by default.

## Product milestones

| Milestone | Scope | Ready when |
| --- | --- | --- |
| **Starter workspace** | URL Shortener, Chat App, Hotel Booking. Search, filters, sort, direct links, blank Excalidraw, collapsible prompt, individually revealed follow-ups, worked examples, local drafts, editable export, and two-page print. | Drawing, navigation, restore, download, and print pass on the production build. |
| **Public beta** | Publish the repository and static site; add prompt issue templates and test on real phones/tablets and with keyboard navigation. Observe five learners opening a prompt, starting a sketch without coaching, and resuming or exporting it. | People can start and return to a practice attempt without help. Collect feedback through repository issues or moderated sessions. |
| **Starter library** | Grow to 10–15 reviewed prompts across storage, real time, transactions, queues, and reliability. Split content into one file per question; generate a lightweight manifest, validate schema and unique slugs, and keep filters shareable. Add an explicit import flow so an exported draft can be reopened here as well as in Excalidraw. | A contributor can add a prompt without editing the UI. A reviewer can check its technical trade-offs and print preview in one place. |
| **Catalog parity** | Cover all 55 topic equivalents from the reference audit with original prompts, follow-ups, print sheets, resource status, and cross-navigation. Add skill tags and deeper worked designs by demand; include company metadata only where verifiable. | A coverage ledger accounts for every equivalent topic, including those without a full walkthrough. |
| **Return practice** | Separate attempts, named snapshots, optional timer, and curated study paths. Explore offline access and explicit file-based backups. | People return to a question and need to preserve more than one approach. |

## Scale each part when it needs to grow

- **Traffic:** Static HTML, JS, and fonts can be hosted behind a CDN; no application servers or database to provision for anonymous readers. The board loads only on question workspace routes. Measure the initial page and editor separately on slower networks before adding features that make either heavier. Add a bundle budget and cache immutable hashed assets. Unhashed SDK font assets should be revalidated or versioned when upgrading the editor.
- **Discoverability:** Hash routes work on basic static hosts today. For search-engine indexing of individual questions and social preview metadata, generate normal, pre-rendered routes from the same content manifest and keep existing hash links working.
- **Content:** Keep prompts independent from UI. Move from the typed starter list to one reviewed, schema-validated record per question; index only titles, summaries, difficulty, and skill tags on the catalog. Load full examples and any larger diagram assets by slug. Introduce an index library only if users struggle to find relevant prompts with simple text search and facets.
- **Local drafts:** The storage key is versioned and scoped by question. `localStorage` is adequate for small boards, but quota, origin changes, multiple tabs, and large attached images can matter. Before adding practice history or uploads, put autosave behind an async adapter, migrate existing drafts to IndexedDB, and test old schema recovery and quota errors. Add export/import and multi-tab conflict handling before offering guarantees about durable drafts.
- **Sharing:** Start with deep links to public prompts and explicit file export. If learners request hosted sharing, design it as an optional, explicit upload with expiring links, deletion controls, and rate limits. Keep that service separate from the static app so the core stays self-hostable and requires no login. An open-source install should work without it.

## Early release checks

Check an ordinary desktop viewport, a narrow touch viewport, keyboard use of the prompt controls, all print layouts, draft recoverability after routing/reload, and whether the homepage avoids downloading the editor. Prefer feedback on “Did you sketch and explain a choice?” over sign-up or page-view counts.
