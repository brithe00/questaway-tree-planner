import { expect, test } from "vitest"

import { affixLines, enchantLine, gearStats } from "@/lib/gear"
import { parseSave } from "@/lib/save"

/** A save.json as the game writes it: the game state is a JSON string inside the file. */
function gameSave(state: object) {
  return JSON.stringify({
    v: 1,
    savedAt: 1796652262360,
    temporada: 1,
    game: JSON.stringify({ version: 27, game: state }),
    settings: { language: "Français" },
  })
}

const sword = {
  id: "it_1",
  slot: "weapon",
  baseType: "wpn_knight",
  rarity: "rare",
  itemLevel: 50,
  enhancement: 0,
  affixes: [
    { stat: "attack", value: 208 },
    { stat: "bleed", value: 208 },
    { stat: "critChance", value: 350 },
  ],
  sockets: ["ruby_t3", null],
  enchant: { stat: "luck", value: 40 },
  enchantScrollTier: 2,
}

test("parseSave reads a real save.json, whose game state is a JSON string", () => {
  const save = parseSave(
    gameSave({
      sim: {
        inventory: [{ ...sword, id: "it_2", slot: "weapon" }],
        stash: [],
        gems: { ruby_t3: 2 },
        stashGems: { ruby_t3: 1, onyx: 4 },
      },
      heroes: [
        {
          id: "h1",
          classId: "knight",
          level: 12,
          xp: 3,
          equipment: { weapon: sword, helmet: null },
          abilityRanks: { kn_11: 3, kn_12: 0 },
          activeSkills: ["kn_11"],
          treeNodes: [354],
        },
      ],
      bench: [{ id: "h2", classId: "mage", level: 1, equipment: {} }],
    }),
    "save.json"
  )

  expect(save.heroes.map((h) => [h.classId, h.level, h.bench])).toEqual([
    ["knight", 12, undefined],
    ["mage", 1, true],
  ])
  const knight = save.heroes[0]
  expect(knight.skills).toEqual({
    ranks: { kn_11: 3 },
    bar: ["kn_11"],
  })
  expect(Object.keys(knight.equipment!)).toEqual(["weapon"])
  expect(knight.equipment!.weapon).toMatchObject({
    base: "wpn_knight",
    gems: ["ruby_t3", null],
    enchant: { stat: "goldFind", tier: 2, value: 40 },
  })
  expect(save.inventory).toHaveLength(1)
  expect(save.gems).toEqual({ ruby_t3: 3, onyx: 4 })
})

test("a saved item gives the hero what the wiki shows: 212 Attack, 212 Bleed, 357 Crit Chance", () => {
  const { heroes } = parseSave(
    gameSave({
      sim: {},
      heroes: [{ classId: "knight", level: 50, equipment: { weapon: sword } }],
    }),
    "save.json"
  )
  const item = heroes[0].equipment!.weapon!
  expect(affixLines(item)).toEqual([
    ["attack", 212],
    ["bleed", 212],
    ["critChance", 357],
  ])
  // Gold Find counts half on the hero, like every stat with a line scale.
  expect(enchantLine(item)).toEqual(["goldFind", 20])
})

test("enhancement milestones add to the first affixes once reached", () => {
  const plus3 = { ...sword, enhancement: 3 }
  const { heroes } = parseSave(
    gameSave({
      sim: {},
      heroes: [{ classId: "knight", level: 50, equipment: { weapon: plus3 } }],
    }),
    "save.json"
  )
  const [attack, bleed] = affixLines(heroes[0].equipment!.weapon!)
  expect(attack[1]).toBeGreaterThan(bleed[1])
})

test("an item the game data does not know is kept but adds nothing", () => {
  const { heroes } = parseSave(
    gameSave({
      sim: {},
      heroes: [
        {
          classId: "knight",
          level: 50,
          equipment: { weapon: { ...sword, baseType: "wpn_from_the_future" } },
        },
      ],
    }),
    "save.json"
  )
  expect(heroes[0].equipment!.weapon!.base).toBe("wpn_from_the_future")
  expect(gearStats(heroes[0].equipment!).attack).toBe(0)
})

test("an exported profile with gear and inventory imports back unchanged", () => {
  const first = parseSave(
    gameSave({
      sim: { inventory: [sword], gems: { onyx: 1 } },
      heroes: [
        {
          classId: "knight",
          level: 50,
          equipment: { weapon: sword },
          abilityRanks: { kn_12: 2 },
          activeSkills: [],
        },
      ],
    }),
    "save.json"
  )
  const exported = JSON.stringify({
    name: "Export",
    heroes: first.heroes,
    inventory: first.inventory,
    gems: first.gems,
  })
  expect(parseSave(exported, "x.json")).toEqual({ ...first, name: "Export" })
})
