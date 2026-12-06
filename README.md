# System Design Sketchbook

A free, open-source, paper-first place to learn system design. Pick a problem, open a blank [Excalidraw](https://excalidraw.com/) board or print a sheet, sketch, reveal interview follow-ups one at a time, then compare with worked approaches and reviewed reading. No accounts, no uploads, no paywall. Drafts stay in your browser.

## What's inside

- **Question bank: 55 original exercises.** Each has a stable URL, a prompt with concrete constraints, difficulty and skills, a blank board, a two-page printable worksheet, 3 to 5 progressive follow-ups, and an honest study-material status. Search plus topic, skill, difficulty, company and study-material facets combine and live in the URL, with sorting, page size, pagination, a quick-jump index, related questions and a useful empty state.
- **Worked approaches for every question.** Revealed only on request and never placed on your board: framing, assumptions, invariants, estimates that drive decisions, an original hand-drawn style sketch of the request and data flow, component choices, failure modes, and alternatives with "wins when" and "costs". Each one shows its review status (draft, checked against the review checklist, or expert reviewed).
- **Curated reading.** Every reference link from the audited catalog has a keep or drop decision with a reason. Kept and added resources record publisher, type, depth (full walkthrough, partial, background, paper, mock interview, interview report), access (free, sign-up, paid, unknown), review status and the date the link was checked. Each has an original note. Gaps are labeled as gaps.
- **Company evidence with provenance.** Catalog tags are shown as unverified. Public candidate reports are linked and dated. Unknown is a normal state. We never infer attribution from product names, video titles or "FAANG" labels, and we don't claim how often a question is asked. Issue templates handle bad links and attribution.
- **Learn.** Visual Guides ("follow it, redraw it, apply it") with a step player, timeline, play/pause/replay, keyboard and reduced-motion support, step deep links, local progress, a one-page static version, a printable recap and a redraw board. Plus original written guides, patterns and case studies, study paths, and a Reading Shelf of free primary sources (optional paid books are labeled).
- **Practice log.** Named attempts per question, import and export of `.excalidraw` files, a practice timer, and whole-library backup and restore. All local. Beta drafts migrate automatically.
- **Coverage ledger** at `/coverage`, generated from the content and checked on every build.

## Run it locally

Use Node.js 22.12 or newer:

```sh
npm ci
npm run dev
```

Open the URL Vite prints (normally `http://localhost:5173`).

## Build, check and test

```sh
npm run content:check     # schema, coverage ledger, links between content; fails on real omissions
npm run build             # content manifest, type-check, client + SSR build, pre-render every route
npx playwright install chromium
npm test                  # browser tests against the production build
```

`npm run build` writes `dist/`: one pre-rendered HTML file per route (about 220 routes: 55 questions x workspace/print/review, articles, guide steps, ledger pages), plus `404.html`, `robots.txt`, and `sitemap.xml` when `SITE_URL` is set. Questions and guides are indexable and readable without JavaScript; the app hydrates on top. The editor (about 2 MB) loads only on board pages.

Helpful while writing content:

```sh
npx tsx scripts/content.ts --only url-shortener,chat-app   # validate a few slugs
npm run sketch:preview -- url-shortener                     # render worked-approach sketches to PNG
npm run guide:preview -- where-a-cache-helps                # render every guide step to PNG
```

## Deploy

Any static host works. Serve `dist/`; cache `assets/` long-term (hashed) and revalidate HTML.

- **GitHub Pages (included):** Set the repository's Pages source to GitHub Actions, then run **Deploy to GitHub Pages** from `main` in the Actions tab. The workflow builds with `SITE_BASE=/<repo>/` for `https://<owner>.github.io/<repo>/`.
- **Vercel (included):** Import the repository with `main` as the production branch. `vercel.json` serves the pre-rendered pages from `dist/`. Canonical links and the sitemap use Vercel's production URL by default; set `SITE_URL` to override it.
- **Netlify, Cloudflare Pages or a CDN bucket:** build command `npm run build`, output directory `dist`. Set `SITE_URL` (for canonical links and the sitemap) and `SITE_BASE` if you serve from a subpath.

Old beta links like `/#/questions/chat-app` redirect to the new path routes, and beta drafts (`sd-sketchbook:v1:<slug>`) become "Attempt 1" the first time a question opens. The old keys are left in place.

## Project layout

```
src/content/            reviewed content, separate from rendering
  questions/<slug>.ts   one prompt per question
  approaches/<slug>.ts  worked approaches (lazy-loaded on reveal)
  curation/<batch>.ts   resources, reading lists, reference audit, candidate reports
  articles/<slug>.tsx   original Learn articles
  guides/<slug>.ts      Visual Guides; guides/curriculum.ts is the module map
  ledger.ts             the 55-topic coverage ledger
  companies.ts, paths.ts, shelf.ts, schema.ts
scripts/content.ts      validator + manifest generator (src/generated, not committed)
scripts/prerender.mjs   static HTML for every route
docs/                   content guide and the reference audit inventory
```

See the [roadmap](ROADMAP.md), the [contribution guide](CONTRIBUTING.md) and the [content guide](docs/content-guide.md). Source and original content are released under the [MIT License](LICENSE). See [third-party notices](public/THIRD-PARTY.md) for the embedded editor and fonts. Linked resources belong to their authors.
