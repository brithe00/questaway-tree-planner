import { expect, test } from "vitest"

import { bestInSlot, canWear, planUpgrades, type BisSettings } from "@/lib/bis"
import type { Item } from "@/lib/gear"

const settings: BisSettings = {
  goal: "power",
  rarity: "rare",
  enhancement: 0,
  gemTier: 2,
  enchantTier: 0,
  barSlots: 1,
}

const item = (over: Partial<Item>): Item => ({
  base: "wpn_knight",
  rarity: "common",
  itemLevel: 10,
  enhancement: 0,
  gems: [],
  enchant: null,
  infusion: null,
  ...over,
})

const hero = {
  classId: "knight",
  level: 30,
  treeNodes: [],
  equipment: { weapon: item({ gems: [null] }) },
  skills: { ranks: {}, bar: [] },
}

test("a hero cannot wear an item above its level, nor another class's weapon", () => {
  expect(canWear(hero, "weapon", item({ itemLevel: 30 }))).toBe(true)
  expect(canWear(hero, "weapon", item({ itemLevel: 40 }))).toBe(false)
  expect(canWear(hero, "weapon", item({ base: "wpn_mage" }))).toBe(false)
})

test("the plan wears a better weapon from the bag, sockets owned gems and spends skill points", () => {
  const better = item({ rarity: "rare", itemLevel: 30, gems: [null, null] })
  const tooHigh = item({ rarity: "mythic", itemLevel: 50 })
  const bis = bestInSlot(hero, settings)
  const plan = planUpgrades(
    hero,
    [better, tooHigh],
    { ruby_t2: 1 },
    bis,
    settings
  )
  const kinds = plan.steps.map((s) => s.change.kind)
  expect(kinds).toContain("equip")
  expect(kinds).toContain("skills")
  expect(kinds.filter((k) => k === "gem")).toHaveLength(1)
  const equip = plan.steps.find((s) => s.change.kind === "equip")!.change
  expect(equip.kind === "equip" && equip.item).toBe(better)
  for (const s of plan.steps) expect(s.gain).toBeGreaterThan(0)
  expect(plan.after.dps).toBeGreaterThan(plan.current.dps)
  // The recommended items are rare at level 30: the bare armor slots all gain.
  expect(
    plan.targets.some(
      (t) => t.change.kind === "target" && t.change.slot === "armor"
    )
  ).toBe(true)
})
