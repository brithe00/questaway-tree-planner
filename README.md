# QuestAway passive tree viewer

Shows the QuestAway passive tree and what an imported save has allocated on it.

```sh
npm install
npm run dev
npm run fetch-tree   # refresh src/data/passive-tree.json from questaway.wiki after a game update
```

Import the game's `save.json` (`%APPDATA%\com.artxgames.questaway`), or any JSON shaped as
`{ heroes: [...] }`, `{ treeNodes: [...] }` or a bare array of node ids. `fixtures/sample-save.json` is a test save.
