# Product and scaling plan

**Goal:** give anyone a problem and a sheet of paper, real or digital. Practice means sketching, crossing things out, and explaining a choice. Reading, drawing, printing, exporting and every guide stay free and account-free. Drafts stay on the learner's device by default.

## Where things stand (v0.2)

| Area | Status |
| --- | --- |
| Question bank | 55 of 55 ledger topics published as original questions with prompts, constraints, follow-ups, boards and print sheets. |
| Worked approaches | 55 written with 60+ alternatives. Review status per approach is shown on each page and on `/coverage` (draft, checked against the checklist, expert). No approach is expert-reviewed yet. |
| Reading | Every reference link audited (keep or drop with reason). Reading lists for all 55 with depth, access, review status and check date; gaps labeled. |
| Company evidence | Catalog tags shown as unverified; dated candidate reports linked where found; unknown allowed. |
| Learn | 12 original articles, 6 study paths, Reading Shelf, and 3 of about 40 planned Visual Guides. |
| Practice log | Named attempts, import/export, timer, backups, beta draft migration, multi-tab notice. |
| Delivery | Pre-rendered static routes, sitemap, GitHub Pages workflow. No public deployment verified yet. |

## Next milestones

| Milestone | Scope | Ready when |
| --- | --- | --- |
| **Public launch** | Enable GitHub Pages (or another static host), set `SITE_URL`, verify every route on the live URL, test on real phones and tablets, and with a screen reader. | Five learners can open a prompt, sketch without coaching, reveal follow-ups, and resume or export a sketch. |
| **Expert review** | Recruit practitioners to review worked approaches against the checklist, starting with payments, inventory, streams and storage. Record named reviewers. | Every approach is at least `checked`; the 15 most-visited are `expert`. |
| **Visual Guides, module by module** | Publish the planned guides in `guides/curriculum.ts`, starting with Foundations (latency vs throughput, capacity estimates), Scaling (load balancing, CDNs), and Data (replication, sharding, transactions). | Each module has at least two published guides that link to practice questions. |
| **Link health** | Scheduled link check that opens an issue for broken or redirected links; refresh `checked` dates quarterly. | No reading entry older than six months without a re-check. |
| **Return practice** | Side-by-side compare of two attempts, optional offline support (service worker), and exporting an attempt with its question as a printable PDF. | Learners keep and compare more than one approach per question. |

## Scaling each part

- **Traffic:** static HTML, JS and fonts behind a CDN; no servers or database. Catalog and article pages ship a small manifest and lazy-load prompts, approaches, reading and guides per slug. The editor loads only on board routes. Keep an eye on the main bundle and the editor chunk separately.
- **Discoverability:** every question, guide step and article is pre-rendered with its own title and description, plus a sitemap when `SITE_URL` is set. Old hash links redirect.
- **Content:** one record per question, approach, guide and article; reusable resource records; schema validation and the coverage ledger run in CI. Contributors never touch UI code to add content.
- **Local drafts:** IndexedDB with a localStorage fallback, versioned keys, and a one-time migration from the beta keys (left in place). Backups are explicit files. Multi-tab edits show a notice rather than silently overwriting.
- **Sharing:** deep links and file export today. If hosted sharing is ever added, make it optional, explicit, expiring and deletable, in a separate service, so the core stays self-hostable with no login.
