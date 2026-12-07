# QuestAway Tree Planner

Shows the QuestAway passive tree, what an imported save has allocated on it, and lets you plan trees in saved profiles.

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests on the tree, planner and profile library
npm run e2e          # browser run against the dev server (APP_URL=... to point elsewhere); needs Chrome
npm run fetch-tree   # refresh src/data/passive-tree.json from questaway.wiki after a game update
```

Profiles live in the browser's localStorage. "Exporter en JSON" writes a file that "Importer" reads back.
Import also takes the game's `save.json` (`%APPDATA%\com.artxgames.questaway`), `{ heroes: [...] }`,
`{ treeNodes: [...] }` or a bare array of node ids. `fixtures/` holds a test save and 13 community builds from questaway.wiki.

## Deploying

It builds to a static site in `dist/` (`npm run build`), so any static host works. Set `VITE_SITE_URL` to the public URL
(no trailing slash) at build time: it fills the canonical link and the share preview (Open Graph, Twitter) in `index.html`.
`.env` holds the local default. `npm run assets` regenerates the icons and `public/og-image.png` from the running dev server.

Fan-made and unofficial, not affiliated with ART X GAMES. Tree data comes from [questaway.wiki](https://questaway.wiki/passive-tree).
