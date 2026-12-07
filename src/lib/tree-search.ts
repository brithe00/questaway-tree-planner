import { pathTo, refund, tree, unreachable, type NodeId } from "@/lib/tree"

export type TreeSearch = {
  /** The best tree found. */
  nodes: NodeId[]
  score: number
  /** The score of the tree the search started from. */
  start: number
  evaluations: number
}

/** How far from the tree a notable or a keystone may be to be aimed at, in points. */
const REACH = 8
/** Points freed before growing again: few for a small swap, more to reach a distant keystone. */
const TRIMS = [1, 2, 3, 4, 6, 8, 10, 12]
const BETTER = 1e-4

/** Nodes worth a path: every node next to the tree, and the notables and keystones within reach. */
function targets(owned: ReadonlySet<NodeId>): NodeId[] {
  const seen = new Set<NodeId>([tree.start, ...owned])
  let frontier = [...seen]
  const out: NodeId[] = []
  for (let depth = 1; depth <= REACH && frontier.length; depth++) {
    const next: NodeId[] = []
    for (const id of frontier)
      for (const n of tree.neighbours.get(id) ?? []) {
        if (seen.has(n)) continue
        seen.add(n)
        next.push(n)
        const kind = tree.nodes.get(n)?.kind
        if (depth === 1 || kind === "large" || kind === "keystone") out.push(n)
      }
    frontier = next
  }
  return out
}

/** Owned nodes that can be refunded alone, nothing else depending on them. */
const leaves = (owned: ReadonlySet<NodeId>) =>
  [...owned].filter((n) => refund(owned, n).size === owned.size - 1)

/**
 * The best tree of `points` nodes near `start`, by local search: spend the free points on the paths that gain the
 * most per point, then again and again refund the nodes that cost the least and spend those points elsewhere,
 * keeping any change that scores higher. It stays close to the tree it starts from, and stops after `limitMs`.
 */
export function searchTree(
  start: readonly NodeId[],
  points: number,
  evaluate: (nodes: NodeId[]) => number,
  limitMs = 10_000
): TreeSearch {
  const began = performance.now()
  const late = () => performance.now() - began > limitMs
  let evaluations = 0
  const value = (s: ReadonlySet<NodeId>) => {
    evaluations++
    return evaluate([...s])
  }

  const startScore = value(new Set(start))
  let owned = new Set(start)
  for (const lost of unreachable(owned)) owned.delete(lost)
  let best = value(owned)

  const grow = (s: Set<NodeId>, score: number) => {
    while (s.size < points && !late()) {
      const free = points - s.size
      let pick: { path: NodeId[]; score: number; rate: number } | null = null
      for (const t of targets(s)) {
        const path = pathTo(s, t)
        if (!path.length || path.length > free) continue
        const v = value(new Set([...s, ...path]))
        const rate = (v - score) / path.length
        if (v > score && (!pick || rate > pick.rate))
          pick = { path, score: v, rate }
      }
      if (!pick) break
      for (const n of pick.path) s.add(n)
      score = pick.score
    }
    return score
  }

  const trim = (s: Set<NodeId>, score: number, count: number) => {
    for (let k = 0; k < count; k++) {
      let pick: { node: NodeId; score: number } | null = null
      for (const n of leaves(s)) {
        const next = new Set(s)
        next.delete(n)
        const v = value(next)
        if (!pick || v > pick.score) pick = { node: n, score: v }
      }
      if (!pick) break
      s.delete(pick.node)
      score = pick.score
    }
    return score
  }

  best = grow(owned, best)
  for (let improved = true; improved && !late();) {
    improved = false
    for (const count of TRIMS) {
      if (late()) break
      const trial = new Set(owned)
      const v = grow(trial, trim(trial, best, count))
      if (v > best * (1 + BETTER)) {
        owned = trial
        best = v
        improved = true
        break
      }
    }
  }
  return { nodes: [...owned], score: best, start: startScore, evaluations }
}
