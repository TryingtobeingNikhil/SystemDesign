# Handoff: System Design Sketchbook v0.2

**Base commit:** `7c50b7a` on `main` (beta was `1aebd8c`). Work branch: `full-catalog`.

## What changed
- 55/55 ledger topics published as original questions (one file each), with constraints, 3–5 follow-ups, blank board, 2-page print sheet.
- 55 worked approaches (63 alternatives), revealed only on request, each with an original sketch. All 55 marked `checked` after an independent technical review pass against the checklist in docs/content-guide.md; none expert-reviewed yet.
- Curation: 170/170 reference links have a keep/drop decision (106 kept, 64 dropped); 269 resources (262 vetted, 167 added); reading lists for all 55 (38 with a vetted walkthrough, 17 partial; gaps labeled).
- Company evidence: catalog tags shown as unverified; 56 dated candidate reports on 33 questions; 2 questions unknown.
- Learn: 12 original articles, 6 study paths, Reading Shelf (20 free, 2 optional paid), 3 Visual Guides (follow-a-web-request, where-a-cache-helps, when-a-job-runs-twice) + a 40-guide curriculum map (37 planned).
- App: path routes pre-rendered (228), facets/sort/pagination/quick jump in the URL, named attempts in IndexedDB, import/export, timer, backups, coverage and company pages, issue templates, GitHub Pages workflow.
- Migration: old `#/questions/...` links redirect; beta drafts `sd-sketchbook:v1:<slug>` become "Attempt 1" (old keys kept).

## Deleted / renamed
- Deleted `src/content/questions.ts` (replaced by `src/content/questions/<slug>.ts`). No renames. Slugs `url-shortener`, `chat-app`, `hotel-booking` unchanged.

## Run and test
```sh
npm ci
npm run dev                 # http://localhost:5173
npm run content:check
npm run build
npx playwright install chromium
npm test                    # 17 tests
```
Not deployed; no public URL verified. See README "Deploy".
