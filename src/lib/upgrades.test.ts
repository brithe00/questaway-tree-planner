import { expect, test } from "vitest"

import {
  bestInSlot,
  canWear,
  planUpgrades,
  type BisSettings,
  type HeroState,
} from "@/lib/bis"
import {
  ailmentCut,
  areaExtra,
  fight,
  prepare,
  teamFight,
  teamScore,
  type FightResult,
} from "@/lib/fight"
import { skillById } from "@/lib/game"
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
    [hero],
    [better, tooHigh],
    { ruby_t2: 1 },
    [bis],
    settings
  )
  const kinds = plan.steps.map((s) => s.change.kind)
  expect(kinds).toContain("equip")
  expect(kinds).toContain("skills")
  expect(kinds.filter((k) => k === "gem")).toHaveLength(1)
  const equip = plan.steps.find((s) => s.change.kind === "equip")!.change
  expect(equip.kind === "equip" && equip.item).toBe(better)
  for (const s of plan.steps) expect(s.gain).toBeGreaterThan(0)
  expect(plan.after[0].dps).toBeGreaterThan(plan.current[0].dps)
  // The recommended items are rare at level 30: the bare armor slots all gain.
  expect(
    plan.targets.some(
      (t) => t.change.kind === "target" && t.change.slot === "armor"
    )
  ).toBe(true)
})

const healer: HeroState = {
  classId: "priest",
  level: 100,
  treeNodes: [],
  equipment: {},
  // Collective Blessing: a Crit Chance aura for the whole party.
  skills: {
    ranks: { pr_44: 10, pr_41: 5, pr_42: 5, pr_43: 5 },
    bar: ["pr_44"],
  },
}
const archer: HeroState = {
  classId: "archer",
  level: 100,
  treeNodes: [],
  equipment: {},
  skills: { ranks: {}, bar: [] },
}

test("a party aura reaches the other heroes, worked out on each one's own sheet", () => {
  const skills = [healer.skills!, archer.skills!]
  const [, together] = teamFight(
    [healer, archer].map((h) => prepare({ ...h, equipment: {} })),
    skills
  )
  const alone = fight({ ...archer, equipment: {} }, archer.skills!)
  expect(together.stats.critChance).toBeGreaterThan(alone.stats.critChance)
  expect(together.dps).toBeGreaterThan(alone.dps)
})

test("a party plan gives a bag item to one hero only", () => {
  const ring = item({ base: "jwl_ring_heavy", rarity: "rare", itemLevel: 100 })
  const party = [
    { ...archer, equipment: {} },
    { ...archer, classId: "engineer", equipment: {} },
  ]
  const bis = party.map((h) => bestInSlot(h, settings))
  const plan = planUpgrades(party, [ring], {}, bis, settings)
  const worn = plan.steps.filter(
    (s) => s.change.kind === "equip" && s.change.item === ring
  )
  expect(worn).toHaveLength(1)
})

test("an area skill reaches more of a 5.5-monster horde, up to its class cap", () => {
  // Frozen Gale lands as a nova: 3.51 targets, under the Mage's horde cap of 4.
  expect(areaExtra(skillById.get("mg_34")!)).toBeCloseTo(2.51)
  // Elemental Salvo is a nova too, but an Archer's area counts 3 targets at most.
  expect(areaExtra(skillById.get("ar_35")!)).toBeCloseTo(2)
  expect(areaExtra(skillById.get("mg_31")!)).toBe(0)
  // The Assassin's as_12 lands on one target: its shape's table has a single point.
  expect(areaExtra(skillById.get("as_12")!)).toBe(0)
})

test("with roles, a party scores its damage and mixed heroes' damage, their life, and never a debuff hero's own", () => {
  const r = (dps: number, survival: number) =>
    ({ dps, survival, healing: 0, front: true, stats: {} }) as FightResult
  const levels = [100, 100, 100]
  // The debuff hero's own damage does not count.
  expect(
    teamScore([r(100, 1), r(50, 1), r(999, 1)], "damage", levels, [
      "damage",
      "damage",
      "debuff",
    ])
  ).toBe(150)
  // A survival hero's life counts with the damage, as √(damage × life).
  expect(
    teamScore([r(100, 1), r(0, 400), r(999, 1)], "damage", levels, [
      "damage",
      "survival",
      "debuff",
    ])
  ).toBe(200)
  // A mixed hero counts both: damage 100 + 125, life 400.
  expect(
    teamScore(
      [r(100, 400), r(125, 1)],
      "damage",
      [100, 100],
      ["mixed", "damage"]
    )
  ).toBe(300)
})

test("a curse on the monster counts its share of the fight and the Cooldown that keeps it on", () => {
  const witch = { classId: "wizard", level: 100, treeNodes: [], equipment: {} }
  // Overwhelming Curse at rank 10: 837 + 239 × 10, on 8 s out of 16 without Cooldown.
  const r = fight(witch, { ranks: { wz_15: 10 }, bar: ["wz_15"] })
  expect(r.debuffs).toEqual([
    { skill: "wz_15", stat: "curse", value: 3227, uptime: 0.5, fullAt: 15694 },
  ])
  expect(r.debuff).toBe(1613.5)
})

test("against a boss, an area skill hits it alone", () => {
  const build = { classId: "mage", level: 100, treeNodes: [], equipment: {} }
  const skills = { ranks: { mg_34: 10 }, bar: ["mg_34"] }
  const horde = fight(build, skills).dps
  const boss = fight({ ...build, singleTarget: true }, skills).dps
  expect(boss).toBeLessThan(horde)
  expect(boss).toBeGreaterThan(0)
})

test("Weaken, Chill and Blind cut a monster's damage as the wiki's examples work them out", () => {
  // Weaken 25% alone is softened to 24.46%: the monster deals 80.35%.
  expect(
    ailmentCut({ weaken: 2500, chill: 0, blind: 0 }, false).hit
  ).toBeCloseTo(0.8035, 4)
  // With Chill 50% too, the 75% total is softened: the monster deals 86.6% and swings every 1.31 s.
  const both = ailmentCut({ weaken: 2500, chill: 5000, blind: 0 }, false)
  expect(both.hit).toBeCloseTo(0.866, 3)
  expect(1 / both.rate).toBeCloseTo(1.31, 2)
  // A boss takes half the Weaken and no Chill.
  const boss = ailmentCut({ weaken: 2500, chill: 5000, blind: 0 }, true)
  expect(boss).toEqual({ hit: 1 / 1.125, rate: 1 })
})

test("an Attack skill keeps all of its damage with an infused weapon", () => {
  const bow = item({ base: "wpn_archer", rarity: "legendary", itemLevel: 100 })
  const archer = (infusion: Item["infusion"]) => ({
    classId: "archer",
    level: 100,
    treeNodes: [],
    equipment: { weapon: { ...bow, infusion } },
  })
  const skills = { ranks: { ar_35: 10 }, bar: ["ar_35"] }
  // Without element bonuses in the tree, the ice part counts exactly as the Attack it came from.
  const plain = fight(archer(null), skills).dps
  const iced = fight(archer({ element: "ice", tier: 5 }), skills).dps
  expect(iced / plain).toBeCloseTo(1, 2)
})
