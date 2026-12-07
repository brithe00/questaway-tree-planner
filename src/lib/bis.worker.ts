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
  /** With a save: the items and gems the player owns, to plan upgrades from what the hero wears. */
  owned?: { inventory: Item[]; gems: Record<string, number> }
}

export type BisResponse = {
  id: number
  result?: { bis: BisResult; plan: UpgradePlan | null }
  error?: string
}

// The search takes up to a few seconds: it runs here so the page keeps responding.
self.onmessage = (e: MessageEvent<BisRequest>) => {
  const { id, hero, settings, owned } = e.data
  try {
    const { classId, level, treeNodes } = hero
    const bis = bestInSlot({ classId, level, treeNodes }, settings)
    const plan = owned
      ? planUpgrades(hero, owned.inventory, owned.gems, bis, settings)
      : null
    self.postMessage({ id, result: { bis, plan } } satisfies BisResponse)
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    } satisfies BisResponse)
  }
}
