# Build the full System Design Sketchbook

Take over the next phase of **System Design Sketchbook**: https://github.com/TryingtobeingNikhil/SystemDesign. Start from the current `main` branch. The original beta was pushed in `1aebd8c`. Read the code, README, ROADMAP, CONTRIBUTING guide, and browser tests, and run the app before altering the experience. I love how the beta looks and feels. Keep what works, use your judgment where there is a better design, and build the next version rather than only proposing it.

## Product vision

Build a free, open-source place to learn system design on a blank sheet of paper, real or digital. People learn by drawing, crossing things out, and explaining why they chose an approach. The loop is **pick a problem → open a blank Excalidraw board or print a sheet → sketch → reveal interview follow-ups → compare worked approaches and explore related reading**. Treat that loop as the product. We deliberately chose a freehand sketchbook over simulation labs. Keep the core free, open source, account-free, and paper-first, with drafts local by default. Everything else, including architecture, layout, terminology, release sequencing, and genuinely useful new ideas, is yours to decide.

## Current build

- MIT-licensed React, TypeScript, and Vite static app: no backend, accounts, or required cloud service.
- Three original questions in `src/content/questions.ts`: URL Shortener, Chat App, Hotel Booking. These count toward the 55.
- Search, topic and difficulty filters, sorting, shareable hash routes, and a lazy-loaded Excalidraw workspace with collapsible prompt, progressive follow-ups, and a hidden worked example.
- Browser autosave by question, editable `.excalidraw` export, and two-page print sheets with the prompt and drawing space first and follow-ups second.
- Playwright coverage of discovery, follow-ups, canvas drawing/restore/export, print, and a narrow viewport. GitHub Actions builds and tests. Code is on GitHub; no deployed site was verified at handoff.

## Reference crawl: what we actually found

Use the [reference inventory](systemdesign-reference-inventory.json) (`docs/systemdesign-reference-inventory.json`) as a research ledger. It maps all 55 catalog entries to their exact reference URLs, displayed difficulty, topic labels, complete company tags (including overflow tags), and outgoing resource links. The exact public site audited is https://systemdesign.io. If an updated crawl is needed, read its public catalog and detail pages and record what's actually reachable; distinguish first-party pages, off-site links, and inaccessible content.

- **55 of 55** accessible question pages had follow-ups and a **Recommended Solutions from the Web** section. The audit extracted **170 question-to-resource links across 166 distinct URLs**. This is an inventory of recommendations, not a claim that each destination is live or useful.
- **21 topic labels** and **64 distinct company labels** were assigned in the source data. They are source-reported tags, not verified interview history; one is the nonspecific label “Some FAANG.” Visible difficulty counts were 15 Easy, 14 Medium, 15 Hard, and 11 Very Hard. Very Easy was available as a filter option without a matching entry.
- The reference catalog offers company and category multi-select, a single difficulty filter, sorting, page-size controls, clearable filters, shareable question routes, and a quick-jump index. Capture the useful browsing behavior in our own design.
- Recommended material spans articles and engineering blogs, YouTube, academic papers, course chapters, mock interviews, and interview reports. Hotel Booking is a good example of different formats and depths in one list; Kafka mixes a paper, overview, video walkthrough, and visualization. Interview reports can be leads for attribution without being valid solutions.
- The Netflix screen-limit and parts-compatibility pages show recommendation sections but had zero external links. The ride ETA page explicitly links background reading rather than a complete answer. Keep these distinctions visible in our UI.
- No published first-party solution was visible across the 55 pages; the site advertises in-progress solutions by email. The homepage did not link to a first-party blog; `/blog`, `/articles`, `/solutions`, `/resources`, `/guides`, `/learn`, `/sitemap.xml`, and common feed paths returned 404. Don’t assume the linked blogs or course content belong to SystemDesign.io. Build an **original** blog/guide area for our site, which the user wants as part of the expanded product.

## Second reference: free Visual Guides inspired by Designed to Scale

[Designed to Scale](https://designedtoscale.app/) publicly lists **40 animated lessons across nine modules**. Its [pricing page](https://designedtoscale.app/pricing/) offers free Foundations and advertises the rest for a **US$7.99 one-time launch price** (US$9.99 after the offer). The public outline and screenshots show a chapter tree, lesson search, short narrated steps beside a changing diagram, a step timeline, replay/pause, learning objectives, and browser-local progress. Its [Books page](https://designedtoscale.app/books/) pairs further reading with specific lessons. Use those public ideas for inspiration; create our own curriculum, examples, diagrams, text, and visual style.

Make **Visual Guides** part of our free Learn area. All of our guides, steps, print views, and practice prompts must be usable with no login or payment. Keep guides and the 55-question bank distinct but connected: **follow a diagram → redraw the idea yourself → apply it to a real question**. Visual Guides explain a concept through an authored sequence. They should never be a prerequisite for opening a blank board.

- **First release:** Build a small reusable experience and three complete original guides: **Follow a web request**, **Where a cache helps**, and **When a job runs twice**. Each starts with a concrete question, highlights one change at a time, explains why it matters, then ends with a redraw exercise and a relevant question. For example, the cache guide can link to URL Shortener; the job guide can link to Distributed Queue when that question is published.
- **Interaction:** Add explicit back/next and a labeled step timeline. Use replay/pause where there is motion worth replaying, and offer a complete static explanation and printable recap. Support keyboard navigation, small screens, and reduced motion. Deep-link to individual lessons and steps, and keep optional completion/resume in the browser. Any request timing or traffic figures are illustrative; make the assumptions visible.
- **Curriculum growth:** Cover foundations and estimation; traffic and caching; storage and consistency; APIs, queues, and realtime; reliability and observability; architecture patterns; defensive security; testing and delivery; and applied designs. Use the public outline as a breadth check, not a script to reproduce. Add a short Reading Shelf with our own annotations, free primary sources first, and clearly labeled optional books. Keep the 55-question deliverable separate from the lesson count.
- **Scalability:** Start with reusable, data-driven lesson steps, original hand-drawn SVG or similarly lightweight diagrams, and shared metadata connecting concepts, articles, and practice questions. Add more elaborate visuals only when they teach something a simpler diagram can't. Keep the editor lazy-loaded, and keep the same warm Sketchbook style across guides and worksheets. Make your own implementation and sequencing decisions.

## Deliverables: full topic coverage AND learning depth

1. **Question Bank.** Publish all 55 independently written exercises below. Every entry gets a stable route, an original prompt and concrete constraints, difficulty and skill/topic metadata, an empty board, printable sheet, progressive follow-ups, and an accurate study-material status. Make combined search/facets intuitive and shareable, include company filters backed by provenance, and provide quick jumps, related questions, a useful empty state, sorting, and suitable pagination or page-size controls. Don’t conflate two topics that test different design skills.
2. **Worked approaches.** Produce a meaningful first-party worked approach for every question, with alternate approaches where the trade-off merits it. Show the request/data flow with an original sketch, assumptions and invariants, relevant component choices, bottlenecks or failures, and when a different design would win. For example: fan-out on write vs. read for a feed; database-enforced inventory vs. a hold-based reservation flow; partition ordering vs. global ordering in streams. Label “recommended under these assumptions,” rather than claiming a universal best design. Keep answers behind an explicit reveal, never prefill the learner’s blank board, and preserve the paper-first path. A placeholder isn’t a shipped answer.
3. **Curated resources.** Review the extracted references topic by topic, keep the useful ones, and replace weak, broken, inaccessible, or misleading links. Prefer public primary sources, but a strong article, video, or mock interview can be valuable. Add an original note explaining what the learner gets out of each selected resource. Track title, publisher, link, type, depth (full walkthrough, partial, background, paper, mock interview, or interview report), known access (free, signup, paid, unknown), and last checked date. Don’t label an unreviewed link as vetted or a background read as a complete answer. Link and credit rather than mirroring other people’s articles, diagrams, course text, or video transcripts. A resource gap should be marked accurately while our own worked design still teaches the topic.
4. **Company discovery.** Keep source-reported tags as research evidence. Use a normalized company name, evidence link, date where available, and confidence/status. Publish strong attribution where supportable; if offering anecdotal reports, label them clearly and keep them distinguishable from better-supported claims. Allow an unknown state. Never infer an interview attribution from a product name, video title, vague “FAANG” tag, or analyst guess. Don’t market interview frequency without evidence. Include a way to report bad links or attribution, such as a GitHub issue template.
5. **Original Learn/Blog.** Ship a browseable, public area for original articles, design patterns, and engineering case studies. Link articles to the practice problems they actually help with, and link question pages back to those guides. Start with a useful set, such as how to run a paper-first interview, consistency and idempotency, caching and hot keys, fan-out and realtime delivery, queue retries, reservations and contention, and estimates that actually drive decisions. Reuse article metadata and tags to build study paths if it improves navigation. Choose the editorial format, information architecture, and depth yourself. Put first-party guides and off-site reading in clearly labeled sections.

## The 55-topic coverage ledger

These numbers match the source inventory. You may rename or reframe the prompts. Keep the coverage distinction and map each number to an actual published page.

1. URL shortener
2. Pastebin-style text sharing
3. Instagram-style photo sharing
4. Dropbox/Drive-style file sync
5. Messenger/WhatsApp-style chat
6. Twitter-style platform at scale
7. YouTube/Netflix-style video delivery
8. Search autocomplete
9. Rate limiting
10. Distributed metrics aggregation
11. Kafka-style stream processing
12. Key-value store
13. Most-shared articles by time window
14. Web crawler
15. Facebook-style news feed
16. Yelp-style or nearby-friends discovery
17. Server performance data collection
18. Calendar and scheduling
19. RabbitMQ-style message queue
20. Analytics pipeline and dashboard
21. Large dataset sorting
22. Top-K rankings
23. Distributed job scheduling
24. Notifications
25. Surge pricing
26. Concurrent streaming screen limits per account
27. Ride ETA and driver/rider location sharing
28. Hotel reservations
29. A/B testing platform
30. Price alerts
31. Dependency injection framework
32. Card payment processing
33. Counting likes for very popular accounts
34. Distributed database control plane
35. Authentication system
36. Weather app
37. Document management and editing
38. Marketplace listings and discovery
39. Cluster health monitoring
40. Rider or order matching
41. Distributed tracing
42. Large-scale giveaway with limited inventory
43. File downloader library
44. Global stock price distribution
45. Photo storage and organization
46. On-call escalation
47. Wire transfer API
48. Live comments
49. Current page viewer count
50. Live like updates
51. Cloud data migration
52. Defensive botnet detection and containment
53. BitTorrent-style peer-to-peer file transfer
54. E-commerce parts compatibility
55. Feed ad management and delivery

## Build for growth, validate the result

Separate reviewed question, resource, article, and attribution data from rendering. Consider one content record per question, reusable resource records, schema validation, an automatically checked coverage ledger, and a small search manifest. Keep initial navigation fast and load the editor and larger deep-dive materials on demand. Static/CDN hosting is a good default; use pre-rendered, indexable routes if they improve discovery, and preserve old routes and draft keys when migrating. Consider file import/export, named attempts, and a browser-storage migration if useful; don’t add an account or upload requirement. Protect the calm visual identity and check keyboard, phone/tablet, print, and a slower connection. Publish or document a practical launch route without claiming deployment unless you’ve verified a public URL.

Use sensible implementation batches, but keep going past sample pages. Run production build and Playwright checks, and add catalog/schema checks that detect real omissions. Report separately: published question count out of 55, reviewed worked-approach count, topics with vetted resources and company evidence, original articles shipped, and any gaps. If time runs out, report the exact unfinished items instead of calling the parity checklist complete. Have fun making it better; the goal is a site people actually reach for when they want to sketch a system.
