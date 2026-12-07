# QuestAway Tree Planner

Shows the QuestAway passive tree, what an imported save has allocated on it, and lets you plan trees in saved profiles.

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests on the tree, planner and profile library
npm run e2e          # browser run against the dev server (APP_URL=... to point elsewhere); needs Chrome
npm run fetch-tree   # refresh src/data/passive-tree.json from questaway.wiki after a game update
npm run fetch-game-data  # refresh src/data/game-data.json (gear, gems, skills, combat rules) the same way
```

The BIS tab recommends gear (jewelry bases, gems and runewords, enchants), skill ranks and the active bar for a
hero's class, level and current tree. `fetch-game-data` reads the wiki's JavaScript bundles with acorn and never runs
them; `src/lib/sheet.ts` and `src/lib/fight.ts` model the hero sheet and combat from the formulas the wiki documents,
`src/lib/bis.ts` searches. With a game save, it first plans upgrades from what the player owns (bag, stash,
loose gems, skill points), then lists the recommended items that would gain the most. It is a model for ranking choices, not a fight replay.

Profiles live in the browser's localStorage. "Exporter en JSON" writes a file that "Importer" reads back.
Import also takes the game's `save.json` (`%APPDATA%\com.artxgames.questaway`), `{ heroes: [...] }`,
`{ treeNodes: [...] }` or a bare array of node ids. `fixtures/` holds a test save and 13 community builds from questaway.wiki.

## Deploying

It builds to a static site in `dist/` (`npm run build`), so any static host works. Set `VITE_SITE_URL` to the public URL
(no trailing slash) at build time: it fills the canonical link and the share preview (Open Graph, Twitter) in `index.html`.
`.env` holds the local default. `npm run assets` regenerates the icons and `public/og-image.png` from the running dev server.

Fan-made and unofficial, not affiliated with ART X GAMES. Tree data comes from [questaway.wiki](https://questaway.wiki/passive-tree).
