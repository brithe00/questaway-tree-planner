import { describe, expect, test } from "vitest"

import { fight, skillPower, spellRate } from "@/lib/fight"
import {
  affixLines,
  affixValue,
  basesFor,
  enchantChoices,
  enchantLine,
  gemStats,
  itemAffixes,
  itemLevelFor,
  runewordOf,
  socketCount,
  type Item,
} from "@/lib/gear"
import { heroSheet, type Build } from "@/lib/sheet"

// Expected numbers come from the worked examples on questaway.wiki (items, workbench, classes, combat pages).

const item = (patch: Partial<Item>): Item => ({
  base: "wpn_knight",
  rarity: "rare",
  itemLevel: 50,
  enhancement: 0,
  gems: [],
  enchant: null,
  infusion: null,
  ...patch,
})

const bare = (classId: string, level: number): Build => ({
  classId,
  level,
  treeNodes: [],
  equipment: {},
})

describe("gear", () => {
  test("a Rare Blood Sword at item level 50 stores 208 Attack, 208 Bleed and 350 Crit Chance", () => {
    expect(itemAffixes("wpn_knight", "rare", 50)).toEqual([
      { stat: "attack", value: 208 },
      { stat: "bleed", value: 208 },
      { stat: "critChance", value: 350 },
    ])
  })

  test("the hero gets each affix × the rarity scale × the line scale, rounded down", () => {
    expect(affixLines(item({}))).toEqual([
      ["attack", 212],
      ["bleed", 212],
      ["critChance", 357],
    ])
    // Common Haste at level 100: (20 + 200) × 0.9 × 2 = 396, shown as 3.96%.
    expect(
      affixLines(
        item({ base: "jwl_necklace_med", rarity: "common", itemLevel: 100 })
      ).find(([s]) => s === "haste")
    ).toEqual(["haste", 396])
  })

  test("a T5 Attack scroll on a level-100 Rare adds floor(408 × 0.1 × 5) = 204", () => {
    expect(affixValue("attack", 100, "rare")).toBe(408)
    expect(
      enchantLine(
        item({ itemLevel: 100, enchant: { stat: "attack", tier: 5 } })
      )
    ).toEqual(["attack", 204])
  })

  test("sockets follow the rarity: a Mythic weapon has 4, a Heroic ring 1", () => {
    expect(socketCount("weapon", "mythic")).toBe(4)
    expect(socketCount("ring1", "heroic")).toBe(1)
    expect(socketCount("ring1", "rare")).toBe(0)
  })

  test("gems use their bonus for the item type, and a runeword needs its gems in order", () => {
    expect(gemStats("weapon", item({ gems: ["ruby", null] }))).toEqual({
      attack: 33,
    })
    expect(gemStats("helmet", item({ gems: ["ruby"] }))).toEqual({ attack: 20 })
    expect(
      runewordOf("weapon", ["ruby", "ruby", "amethyst"])?.runeword.id
    ).toBe("fury")
    expect(runewordOf("weapon", ["amethyst", "ruby", "ruby"])).toBeNull()
    // Fury all T2: the runeword's bonus × 2, on top of the gems.
    expect(
      gemStats("weapon", item({ gems: ["ruby_t2", "ruby_t2", "amethyst_t2"] }))
    ).toEqual({
      attack: 66 + 66 + 18,
      haste: 144 + 120,
      castSpeed: 144,
    })
  })

  test("each class wears its own weapon and its armor weight, and any jewelry", () => {
    expect(basesFor("mage", "weapon").map((b) => b.id)).toEqual(["wpn_mage"])
    expect(basesFor("knight", "helmet").map((b) => b.id)).toEqual([
      "arm_heavy_helmet",
    ])
    expect(basesFor("archer", "ring2")).toHaveLength(6)
  })

  test("caster pieces refuse an Accuracy enchant", () => {
    expect(enchantChoices("mage", "weapon")).not.toContain("accuracy")
    expect(enchantChoices("mage", "ring1")).toContain("accuracy")
    expect(enchantChoices("knight", "weapon")).toContain("accuracy")
  })

  test("item level snaps down to its band", () => {
    expect(itemLevelFor(1)).toBe(1)
    expect(itemLevelFor(37)).toBe(30)
    expect(itemLevelFor(100)).toBe(100)
  })
})

describe("hero sheet", () => {
  test("a level-100 Warrior has 110 Defense, 11,100 Health and 408 Attack before gear", () => {
    const s = heroSheet(bare("knight", 100))
    expect(s.defense).toBe(110)
    expect(s.health).toBe(11100)
    expect(s.attack).toBe(408)
    expect(s.bleed).toBe(10)
  })

  test("base Accuracy is (100 + 12 × level) × 1.5, or × 1 for casters", () => {
    expect(heroSheet(bare("knight", 30)).accuracy).toBe(690)
    expect(heroSheet(bare("mage", 30)).accuracy).toBe(460)
  })

  test("the Healer turns half its Attack into Regen and keeps 35% of it", () => {
    const s = heroSheet(bare("priest", 100))
    // 6 + 4 × 100 = 406 Attack: 203 Regen (×1.5 = 304), then 406 − floor(406 × 0.65) = 143.
    expect(s.attack).toBe(143)
    expect(s.regen).toBe(304)
  })

  test("the Witch pays half its Health", () => {
    const w = heroSheet(bare("wizard", 100))
    const plain = (70 + 10 * 100) * 1.05
    expect(w.health).toBe(Math.floor(Math.floor(plain * 0.5) * 10))
  })

  test("gear lands on the sheet", () => {
    const sword = item({ itemLevel: 100, rarity: "common" })
    const s = heroSheet({
      ...bare("knight", 100),
      equipment: { weapon: sword },
    })
    expect(s.attack).toBe(408 + Math.floor(204 * 0.9))
  })

  test("tree % bonuses multiply gear and class together", () => {
    const withNode = heroSheet({ ...bare("knight", 100), treeNodes: [19] })
    expect(withNode.attack).toBe(Math.floor(408 * 1.04))
  })
})

describe("skills", () => {
  test("Cooldown 50% gives a spell rate of ×1.59 and Cast Speed 50% one of ×1.5", () => {
    expect(spellRate(0, 10000)).toBeCloseTo(1.59, 2)
    expect(spellRate(10000, 0)).toBeCloseTo(1.5, 2)
  })

  test("skill power counts 1% per point in the line's other skills and 2% per rank of a booster", () => {
    expect(
      skillPower("kn_15", { kn_11: 5, kn_12: 5, kn_14: 5, kn_15: 5 })
    ).toBeCloseTo(1.15)
    expect(skillPower("kn_15", { kn_15: 5, kn_24: 10 })).toBeCloseTo(1.2)
  })

  test("a slotted damage-over-time skill raises the fight's damage", () => {
    const build = bare("knight", 40)
    const without = fight(build, { ranks: {}, bar: [] })
    const withSkill = fight(build, { ranks: { kn_11: 10 }, bar: ["kn_11"] })
    expect(withSkill.stats.bleed).toBeGreaterThan(without.stats.bleed)
    expect(withSkill.dps).toBeGreaterThan(without.dps)
  })

  test("more Defense means more survival, more Attack more damage", () => {
    const base = fight(bare("knight", 50), { ranks: {}, bar: [] })
    const armored = fight(
      {
        ...bare("knight", 50),
        equipment: {
          helmet: item({
            base: "arm_heavy_helmet",
            itemLevel: 50,
            rarity: "rare",
          }),
        },
      },
      { ranks: {}, bar: [] }
    )
    expect(armored.survival).toBeGreaterThan(base.survival)
    const sword = fight(
      { ...bare("knight", 50), equipment: { weapon: item({}) } },
      { ranks: {}, bar: [] }
    )
    expect(sword.dps).toBeGreaterThan(base.dps)
  })
})
