import { pathTo, refund, tree, type NodeId } from "@/lib/tree"

/** What clicking a node would do for a hero. */
export type Plan =
  | { kind: "origin" }
  | { kind: "take"; path: NodeId[]; affordable: boolean }
  | { kind: "refund"; freed: number }

export function planFor(owned: ReadonlySet<NodeId>, points: number, id: NodeId): Plan {
  if (id === tree.start) return { kind: "origin" }
  if (owned.has(id)) return { kind: "refund", freed: owned.size - refund(owned, id).size }
  const path = pathTo(owned, id)
  return { kind: "take", path, affordable: path.length <= points }
}

/** The owned set after the plan runs, or null if it cannot run. */
export function applyPlan(owned: ReadonlySet<NodeId>, plan: Plan, id: NodeId): NodeId[] | null {
  if (plan.kind === "take" && plan.affordable) return [...owned, ...plan.path]
  if (plan.kind === "refund") return [...refund(owned, id)]
  return null
}

const pts = (n: number) => `${n} pt${n > 1 ? "s" : ""}`

export function describePlan(plan: Plan): { hint: string; action: string } | null {
  switch (plan.kind) {
    case "origin":
      return null
    case "refund":
      return {
        hint:
          plan.freed > 1
            ? `Rendre ce node libère ${plan.freed} points (les nodes qui en dépendent partent aussi).`
            : "Rendre ce node libère 1 point.",
        action: `Rendre (${pts(plan.freed)})`,
      }
    case "take":
      return plan.affordable
        ? { hint: `Coût : ${pts(plan.path.length)} par le chemin le plus court.`, action: `Prendre (${pts(plan.path.length)})` }
        : { hint: `Pas assez de points : il en faut ${plan.path.length}.`, action: `${plan.path.length} points requis` }
  }
}
