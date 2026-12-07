import raw from "@/data/passive-tree.json"

export type NodeId = number
export type NodeKind = "small" | "large" | "keystone" | "blackhole"
export type Colour = "attack" | "defence" | "life" | "elemental" | "chaos" | "pace"
export type EffectMode = "flat" | "pct" | "inc"
export type Effect = { stat: string; mode: EffectMode; value: number }
export type Keystone = {
  name: string
  more: Record<string, number>
  penalty: Record<string, number>
}

export type TreeNode = {
  id: NodeId
  x: number
  y: number
  kind: NodeKind
  name: string
  colour: Colour | null
  effects: Effect[]
  keystone: Keystone | null
}

export type Tree = {
  start: NodeId
  nodes: Map<NodeId, TreeNode>
  edges: [NodeId, NodeId][]
  neighbours: Map<NodeId, NodeId[]>
  blackholes: NodeId[]
}

const KIND: Record<string, NodeKind> = {
  estrela: "small",
  astro: "large",
  supernova: "keystone",
  buraco: "blackhole",
}

type RawTree = {
  start: number
  nodes: [number, number, number, string][]
  edges: [number, number][]
  names: Record<string, string>
  effects: Record<string, [string, string, number][]>
  keystones: Record<string, Keystone>
  colours: Record<string, string>
}

function parseTree(data: RawTree): Tree {
  const nodes = new Map<NodeId, TreeNode>()
  for (const [id, x, y, kind] of data.nodes) {
    nodes.set(id, {
      id,
      x,
      y,
      kind: KIND[kind],
      name: data.keystones[id]?.name ?? data.names[id] ?? `#${id}`,
      colour: (data.colours[id] as Colour | undefined) ?? null,
      effects: (data.effects[id] ?? []).map(([stat, mode, value]) => ({
        stat,
        mode: mode as EffectMode,
        value,
      })),
      keystone: data.keystones[id] ?? null,
    })
  }

  // The Origin is drawn as a black hole but is not a portal.
  const blackholes = [...nodes.values()]
    .filter((n) => n.kind === "blackhole" && n.id !== data.start)
    .map((n) => n.id)

  // Owning one black hole makes every other one adjacent, so portals form a clique in the graph.
  const neighbours = new Map<NodeId, NodeId[]>()
  const link = (a: NodeId, b: NodeId) => {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b])
  }
  for (const [a, b] of data.edges) {
    link(a, b)
    link(b, a)
  }
  for (const a of blackholes) for (const b of blackholes) if (a !== b) link(a, b)

  return { start: data.start, nodes, edges: data.edges, neighbours, blackholes }
}

export const tree = parseTree(raw as unknown as RawTree)

/** Owned nodes that cannot reach the Origin through owned nodes. */
export function unreachable(owned: ReadonlySet<NodeId>): NodeId[] {
  const seen = new Set<NodeId>([tree.start])
  const queue = [tree.start]
  while (queue.length) {
    for (const n of tree.neighbours.get(queue.pop()!) ?? []) {
      if (owned.has(n) && !seen.has(n)) {
        seen.add(n)
        queue.push(n)
      }
    }
  }
  return [...owned].filter((id) => !seen.has(id))
}

/** Shortest run of unowned nodes that connects `target` to what is owned, target included. Empty if already owned. */
export function pathTo(owned: ReadonlySet<NodeId>, target: NodeId): NodeId[] {
  const isOwned = (id: NodeId) => id === tree.start || owned.has(id)
  if (isOwned(target)) return []
  const prev = new Map<NodeId, NodeId | null>([[target, null]])
  const queue = [target]
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    for (const n of tree.neighbours.get(id) ?? []) {
      if (prev.has(n)) continue
      prev.set(n, id)
      if (isOwned(n)) {
        const path: NodeId[] = []
        for (let p: NodeId | null = id; p !== null; p = prev.get(p) ?? null) path.push(p)
        return path
      }
      queue.push(n)
    }
  }
  return []
}

/** Owned set after refunding `id`, along with every node that loses its link to the Origin. */
export function refund(owned: ReadonlySet<NodeId>, id: NodeId): Set<NodeId> {
  const next = new Set(owned)
  next.delete(id)
  for (const lost of unreachable(next)) next.delete(lost)
  return next
}
