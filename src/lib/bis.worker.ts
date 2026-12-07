import {
  bestInSlot,
  knownSkills,
  planTree,
  planUpgrades,
  type BisResult,
  type BisSettings,
  type HeroState,
  type UpgradePlan,
} from "@/lib/bis"
import type { Goal, Role } from "@/lib/fight"
import type { Item } from "@/lib/gear"
import type { TreeSearch } from "@/lib/tree-search"

export type BisRequest = {
  id: number
  /** "bis" by default: the gear and upgrades; "tree": the passive tree for the goal. */
  kind?: "bis" | "tree"
  hero: HeroState
  settings: BisSettings
  /** With a save: the items and gems the player owns, to plan upgrades from what the heroes wear. */
  owned?: { inventory: Item[]; gems: Record<string, number> }
  /** The fighting party the hero belongs to, planned together, and the hero's place in it. */
  party?: { heroes: HeroState[]; index: number }
}

export type BisResponse = {
  id: number
  result?: { bis: BisResult; plan: UpgradePlan | null }
  tree?: TreeSearch
  error?: string
}

const bare = ({
  classId,
  level,
  treeNodes,
  account,
  resistPenalty,
  singleTarget,
}: HeroState) => ({
  classId,
  level,
  treeNodes,
  account,
  resistPenalty,
  singleTarget,
})

/** A hero as it fights for the tree search: what it wears and casts, from the save; without one, the recommended
 * gear and skills for its current tree. */
function geared(hero: HeroState, settings: BisSettings) {
  if (hero.equipment) return { ...hero, skills: knownSkills(hero.skills) }
  const bis = bestInSlot(bare(hero), settings)
  return { ...hero, equipment: bis.equipment, skills: bis.skills }
}

/** A role as a goal for a hero planned alone: a support's own power is the best guess without its party. */
const ROLE_GOAL: Record<Role, Goal> = {
  damage: "damage",
  survival: "survival",
  support: "power",
}
const alone = (settings: BisSettings, i: number): BisSettings => {
  const role = settings.roles?.[i]
  return role ? { ...settings, goal: ROLE_GOAL[role] } : settings
}

// The search takes a few seconds for a party: it runs here so the page keeps responding.
self.onmessage = (e: MessageEvent<BisRequest>) => {
  const { id, kind = "bis", hero, settings, owned, party } = e.data
  try {
    const team = party?.heroes ?? [hero]
    const index = party?.index ?? 0
    if (kind === "tree") {
      const tree = planTree(
        team.map((h, i) => geared(h, alone(settings, i))),
        index,
        settings
      )
      self.postMessage({ id, tree } satisfies BisResponse)
      return
    }
    const bis = team.map((h, i) => bestInSlot(bare(h), alone(settings, i)))
    const plan = owned
      ? planUpgrades(team, owned.inventory, owned.gems, bis, settings)
      : null
    self.postMessage({
      id,
      result: { bis: bis[index], plan },
    } satisfies BisResponse)
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    } satisfies BisResponse)
  }
}
