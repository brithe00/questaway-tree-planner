import { expect, test } from "vitest"

import { pathTo, tree, unreachable, type NodeId } from "@/lib/tree"
import { searchTree } from "@/lib/tree-search"

// The two keystones closest to the Origin.
const [near, next] = [...tree.nodes.values()]
  .filter((n) => n.kind === "keystone")
  .map((n) => ({ id: n.id, path: pathTo(new Set(), n.id) }))
  .filter((k) => k.path.length > 0)
  .sort((a, b) => a.path.length - b.path.length)

test("the search moves its points to what scores more, and keeps the tree whole and within its points", () => {
  const points = Math.max(near.path.length, next.path.length)
  // The start owns the way to one keystone; the score wants the other one most.
  const score = (nodes: NodeId[]) =>
    (nodes.includes(next.id) ? 10 : 0) + (nodes.includes(near.id) ? 1 : 0)
  const found = searchTree(near.path, points, score, 5000)
  expect(found.start).toBe(1)
  expect(found.nodes).toContain(next.id)
  expect(found.score).toBeGreaterThanOrEqual(10)
  expect(found.nodes.length).toBeLessThanOrEqual(points)
  expect(unreachable(new Set(found.nodes))).toEqual([])
})

test("nothing changes when no node gains", () => {
  const found = searchTree([], 5, () => 1, 1000)
  expect(found.nodes).toEqual([])
  expect(found.score).toBe(1)
})
