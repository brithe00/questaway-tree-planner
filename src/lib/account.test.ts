import { expect, test } from "vitest"

import { accountBonus } from "@/lib/account"
import { parseSave } from "@/lib/save"
import { heroSheet } from "@/lib/sheet"

const save = (state: object) =>
  JSON.stringify({
    v: 1,
    game: JSON.stringify({
      version: 27,
      game: { sim: {}, heroes: [{ classId: "mage", level: 100 }], ...state },
    }),
  })

test("a save's runes, pets and circle give every hero their bonus", () => {
  const { account } = parseSave(
    save({
      runes: { unlocked: ["ferocity_rune", "onslaught_rune", "war"] },
      petState: { fixados: ["dragao_da_escadaria"] },
      circulo: { encaixados: { "2": { raridade: "heroic", menores: [] } } },
    }),
    "save.json"
  )
  const bonus = accountBonus(account!, 4)
  // Rune of Ferocity: +12% Crit Damage. Gold Find runes do nothing in a fight.
  expect(bonus.flat).toEqual({ critDamage: 1200 })
  // Rune of Onslaught +4% and the Stairway Dragon +15% Attack.
  expect(bonus.pct.attack).toBe(1900)
  // A heroic Health talisman: 20 parts × 5 eighths of 1 500 / 800.
  expect(bonus.circle).toEqual({ health: 188 })

  const build = { classId: "mage", level: 100, treeNodes: [], equipment: {} }
  const plain = heroSheet(build)
  const strong = heroSheet({ ...build, account: bonus })
  expect(strong.critDamage).toBe(plain.critDamage + 1200)
  expect(strong.attack).toBe(Math.round(plain.attack * 1.19))
  // The Dragon's +15% Health first, then the talisman's +1.88%.
  expect(strong.health).toBe(
    Math.round(Math.round(plain.health * 1.15) * 1.0188)
  )
})

test("pets come from purchases, eggs and act kills", () => {
  const { account } = parseSave(
    save({
      sim: { killsByEnemy: {} },
      petState: { entitlements: ["pumpkin_bat"], destravados: [] },
    }),
    "save.json"
  )
  expect(accountBonus(account!, 1).pct).toEqual({ health: 500 })
})

test("an exported profile keeps its account", () => {
  const first = parseSave(
    save({ runes: { unlocked: ["ferocity_rune"] } }),
    "save.json"
  )
  const again = parseSave(
    JSON.stringify({ heroes: first.heroes, account: first.account }),
    "x.json"
  )
  expect(again.account).toEqual(first.account)
})

test("a game mode's penalty comes off every resistance, below zero too", () => {
  const build = { classId: "mage", level: 100, treeNodes: [], equipment: {} }
  const plain = heroSheet(build)
  const abyss = heroSheet({ ...build, resistPenalty: 6000 })
  for (const k of ["fireResist", "iceResist", "lightningResist", "chaosResist"])
    expect(abyss[k]).toBe(plain[k] - 6000)
  expect(abyss.health).toBe(plain.health)
})
