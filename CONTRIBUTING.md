# Contributing

Corrections, technical review, better links, new attribution evidence, accessibility fixes and new guides are all welcome. Everything must stay usable without an account, an upload, or a paid resource.

Start with the [content guide](docs/content-guide.md). It covers voice, the distinct-topic rules, the worked-approach review checklist, curation, company evidence and articles.

## Quick ways to help

- **Report a bad link, a wrong attribution or a technical mistake** with the issue templates. Every question page links to them.
- **Review a worked approach.** Pick one marked "Draft" (or "Checked", for a second opinion) on the site's coverage ledger page (`/coverage`), check it against the review checklist, and open a PR. If you are a practitioner willing to be named, you can mark it `expert` with your name.

## Add or change content

| You want to... | Edit |
| --- | --- |
| Improve a prompt or follow-ups | `src/content/questions/<slug>.ts` |
| Improve a worked approach | `src/content/approaches/<slug>.ts` |
| Add or fix reading, or add evidence | `src/content/curation/<batch>.ts` (batch letter is in `ledger.ts`) |
| Write an article | `src/content/articles/<slug>.tsx` (copy `_template.tsx`) |
| Write a Visual Guide | `src/content/guides/<slug>.ts`, then mark it `published` in `guides/curriculum.ts` |
| Add a study path or shelf entry | `src/content/paths.ts`, `src/content/shelf.ts` |

You never need to touch UI code to add content. Slugs are permanent: they are URLs and local draft keys.

Before opening a PR:

```sh
npm run content:check
npm run build
npm test
```

Preview diagrams with `npm run sketch:preview -- <slug>` or `npm run guide:preview -- <slug>`. Check the print view (`/questions/<slug>/print` or `/learn/visual/<slug>/print`) in your browser's print preview.

Keep application and dependency changes separate from content edits where practical. Write in your own words and link to sources instead of copying them.
