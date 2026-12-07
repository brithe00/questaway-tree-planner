import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, test } from "vitest"

import { parseSave } from "@/lib/save"
import { pathTo, refund, tree, unreachable } from "@/lib/tree"

const none = new Set<number>()

describe("pathTo", () => {
  test("walks from the Origin to a keystone by the shortest route", () => {
    const path = pathTo(none, 417)
    expect(path.length).toBe(34)
    expect(path.at(-1)).toBe(417)
    expect([354, 355, 356, 357, 358, 359, 360, 361]).toContain(path[0])
    expect(unreachable(new Set(path))).toEqual([])
  })

  test("jumps between black holes once one is owned", () => {
    const toPortal = new Set(pathTo(none, 435))
    expect(toPortal.size).toBe(12)
    expect(pathTo(toPortal, 2015)).toEqual([2015])
  })

  test("costs nothing for an owned node", () => {
    expect(pathTo(new Set([354]), 354)).toEqual([])
    expect(pathTo(none, tree.start)).toEqual([])
  })
})

describe("refund", () => {
  test("drops every node that loses its link to the Origin", () => {
    const path = pathTo(none, 417)
    expect(refund(new Set(path), path[0]).size).toBe(0)
    expect(refund(new Set(path), 417).size).toBe(33)
  })
})

describe("community builds from questaway.wiki", () => {
  const dir = new URL("../../fixtures/", import.meta.url)
  const files = readdirSync(dir).filter((f) => f.startsWith("build-"))

  test.each(files)("%s has every hero connected and within its level", (file) => {
    const { heroes } = parseSave(readFileSync(new URL(file, dir), "utf8"), file)
    for (const h of heroes) {
      expect(unreachable(new Set(h.treeNodes))).toEqual([])
      expect(h.treeNodes.length).toBeLessThanOrEqual(h.level)
    }
  })
})

test("parseSave reads the game's save.json envelope", () => {
  const text = JSON.stringify({ game: { heroes: [{ classId: "mage", level: 3, treeNodes: [0, 354, 99999] }], bench: [] } })
  expect(parseSave(text, "save.json")).toEqual({
    name: "save.json",
    heroes: [{ classId: "mage", level: 3, treeNodes: [354] }],
    unknownNodes: [99999],
  })
})
