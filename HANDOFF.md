# Handoff: Sketchbook v0.3 (start, find, return)

**Base commit:** `04f3396` on `main`. Branch: `ux-start-find-return`.

## What changed
- **Start fast:** homepage hero has three direct starts (sketch on screen, print a sheet, follow a short guide) plus a one-line no-account promise linking to Your data.
- **Find anything:** one search palette (Ctrl/⌘K, `/`, or the header button) across questions, Visual Guides, articles and study paths, with labeled result types, arrow/Enter/Esc, a focus trap, and a "See all N matching questions" hand-off to the catalog search and filters.
- **Come back:** "Pick up where you left off" on the homepage (only when there is something: real drafts with shapes, unfinished guides, saved questions). Star/Save on question cards and question pages. My sketches is now a practice desk (Continue, Saved, All attempts) and is in the phone nav as "Mine".
- **Local ownership:** new `/your-data` page (also `/privacy`): what is stored, where, live counts and storage use, no sync, no upload, not offline; backup (v2: attempts + saved + guide progress) and merge-restore with specific error messages; scoped erase buttons with confirms. v1 backups still restore.
- **Edges:** 404 page offers search and browsing; single-sketch import explains backup vs sketch; per-attempt delete names what it removes; compact phone header (icon brand, search icon, "Mine"); dark mode and reduced motion covered; print hides new UI; catalog/data pages never load the editor.

## Deleted / renamed
- None. No slugs or storage keys changed. New key: `sd-sketchbook:saved`.

## Run and test
```sh
npm ci
npm run dev
npm run content:check
npm run build              # 229 pre-rendered routes
npx playwright install chromium
npm test                   # 26 tests
```
Not deployed; no public URL verified.
