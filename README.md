# System Design Sketchbook

A free, paper-first system design question bank. Pick a question, draw on a blank [Excalidraw](https://excalidraw.com/) board or print a worksheet, then reveal follow-ups and review one worked approach. No accounts, subscriptions, or server-side draft storage.

The starter set covers URL shortening, one-to-one chat, and hotel booking. Drafts autosave per question in the current browser and origin. Clearing site data removes them, and they do not sync between devices. Download an editable `.excalidraw` file to keep or share a copy. Printed worksheets contain the prompt on page one and follow-ups on page two.

## Run it locally

Use Node.js 22.12 or newer and npm:

```sh
npm ci
npm run dev
```

Open the URL Vite prints (normally `http://localhost:5173`). For production, run `npm run build` and host `dist/` on any static web host. The relative asset paths and hash-based routes also work on project subpaths without routing rewrites. Hashed assets can be cached long-term; serve the HTML with revalidation. Editor fonts are bundled locally from the SDK at build time.

## Verify before releasing

```sh
npm run build
npx playwright install chromium
npm test
```

See the [roadmap](ROADMAP.md) for the product and scaling plan and [contribution guide](CONTRIBUTING.md) for adding questions. Project source and original starter content are released under the [MIT License](LICENSE). See [third-party notices](public/THIRD-PARTY.md) for the embedded editor and assets.
