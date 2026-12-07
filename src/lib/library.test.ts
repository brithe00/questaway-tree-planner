import { expect, test } from "vitest"

import { emptyLibrary, libraryReducer, type Library, type LibraryAction } from "@/lib/library"
import { parseSave } from "@/lib/save"

const run = (...actions: LibraryAction[]) => actions.reduce(libraryReducer, emptyLibrary)
const blank = (name: string) => ({ name, heroes: [{ classId: "knight", level: 100, treeNodes: [] }], unknownNodes: [] })
const names = (lib: Library) => lib.profiles.map((p) => p.name)
const active = (lib: Library) => lib.profiles.find((p) => p.id === lib.activeId)?.name

test("adding keeps earlier profiles, numbers duplicate names and activates the new one", () => {
  const lib = run({ type: "add", profile: blank("Profil") }, { type: "add", profile: blank("Profil") })
  expect(names(lib)).toEqual(["Profil", "Profil 2"])
  expect(active(lib)).toBe("Profil 2")
})

test("duplicating copies heroes without sharing them", () => {
  let lib = run({ type: "add", profile: blank("Build") })
  const source = lib.profiles[0].id
  lib = libraryReducer(lib, { type: "duplicate", id: source })
  lib = libraryReducer(lib, { type: "updateHero", id: lib.activeId!, index: 0, patch: { treeNodes: [354] } })
  expect(names(lib)).toEqual(["Build", "Build (copie)"])
  expect(lib.profiles.map((p) => p.heroes[0].treeNodes)).toEqual([[], [354]])
})

test("removing the active profile activates its neighbour, then nothing", () => {
  let lib = run({ type: "add", profile: blank("A") }, { type: "add", profile: blank("B") })
  lib = libraryReducer(lib, { type: "remove", id: lib.activeId! })
  expect(active(lib)).toBe("A")
  lib = libraryReducer(lib, { type: "remove", id: lib.activeId! })
  expect(lib).toEqual({ profiles: [], activeId: null })
})

test("a profile always keeps at least one hero", () => {
  let lib = run({ type: "add", profile: blank("A") })
  const id = lib.activeId!
  lib = libraryReducer(lib, { type: "addHero", id, hero: { classId: "mage", level: 1, treeNodes: [] } })
  lib = libraryReducer(lib, { type: "removeHero", id, index: 0 })
  lib = libraryReducer(lib, { type: "removeHero", id, index: 0 })
  expect(lib.profiles[0].heroes.map((h) => h.classId)).toEqual(["mage"])
})

test("an exported profile imports back under its own name", () => {
  const text = JSON.stringify({ name: "Mon build", heroes: [{ classId: "mage", level: 4, treeNodes: [354, 355] }] })
  expect(parseSave(text, "whatever.json")).toEqual({
    name: "Mon build",
    heroes: [{ classId: "mage", level: 4, treeNodes: [354, 355] }],
    unknownNodes: [],
  })
})
