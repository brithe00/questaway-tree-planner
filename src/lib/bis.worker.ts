import {
  bestInSlot,
  planUpgrades,
  type BisResult,
  type BisSettings,
  type HeroState,
  type UpgradePlan,
} from "@/lib/bis"
import type { Item } from "@/lib/gear"

export type BisRequest = {
  id: number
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
  error?: string
}

const bare = ({ classId, level, treeNodes, account }: HeroState) => ({
  classId,
  level,
  treeNodes,
  account,
})

// The search takes a few seconds for a party: it runs here so the page keeps responding.
self.onmessage = (e: MessageEvent<BisRequest>) => {
  const { id, hero, settings, owned, party } = e.data
  try {
    const team = party?.heroes ?? [hero]
    const index = party?.index ?? 0
    const bis = team.map((h) => bestInSlot(bare(h), settings))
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
