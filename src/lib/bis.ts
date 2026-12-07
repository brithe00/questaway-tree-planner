import {
  fightPrepared,
  prepare,
  score,
  type FightResult,
  type Goal,
  type Prepared,
  type Skills,
} from "@/lib/fight"
import {
  game,
  gameClass,
  gemById,
  skillById,
  skillsOf,
  type Element,
  type Skill,
  type Slot,
} from "@/lib/game"
import {
  basesFor,
  enchantChoices,
  gemCategory,
  itemLevelFor,
  JEWELRY_SLOTS,
  knownItem,
  SLOTS,
  socketCount,
  type Equipment,
  type Item,
} from "@/lib/gear"
import type { Build } from "@/lib/sheet"
import type { NodeId } from "@/lib/tree"

export type BisSettings = {
  goal: Goal
  /** Rarity of every piece. Sockets and values follow it. */
  rarity: string
  /** +0 to the rarity's cap. */
  enhancement: number
  /** Tier of every gem, 1 to 5. */
  gemTier: number
  /** Tier of the enchant scrolls, 1 to 5, or 0 for no enchants. */
  enchantTier: number
  /** Active bar size, 1 to 3: one slot, plus one per Rune of Insight and Rune of Mastery. */
  barSlots: number
}

export type Hero = { classId: string; level: number; treeNodes: NodeId[] }

export type BisResult = {
  equipment: Equipment
  skills: Skills
  result: FightResult
  score: number
  /** The same hero with no gear and no skills, to show what the recommendation adds. */
  bare: FightResult
}

const gemId = (base: string, tier: number) =>
  tier <= 1 ? base : `${base}_t${tier}`
const GEM_BASES = [...new Set(game.items.gems.map((g) => g.base))]

// ---- Skills ------------------------------------------------------------------------------------------------

const RANK_CAP = game.abilities.rankCap
const OPEN_AT = game.abilities.openNext

export const skillPoints = (level: number) =>
  Math.floor(Math.max(0, level) / game.abilities.pointDivisor)

function lineSkills(skill: Skill) {
  return game.abilities.list.filter(
    (s) => s.classId === skill.classId && s.line === skill.line
  )
}

/** A tier opens once a skill of a prerequisite tier in the same line has rank 5. */
export function isOpen(skill: Skill, ranks: Record<string, number>) {
  if (skill.tier <= 1) return true
  const need = game.abilities.prerequisiteTiers[skill.tier] ?? []
  return lineSkills(skill).some(
    (s) => need.includes(s.tier) && (ranks[s.id] ?? 0) >= OPEN_AT
  )
}

/** The ways to open a skill: each a set of minimum ranks along its line. */
function pathsTo(skill: Skill): Record<string, number>[] {
  if (skill.tier <= 1) return [{}]
  const line = lineSkills(skill)
  const out: Record<string, number>[] = []
  for (const tier of game.abilities.prerequisiteTiers[skill.tier] ?? []) {
    const before = line.find((s) => s.tier === tier)
    if (!before) continue
    for (const p of pathsTo(before))
      out.push({ ...p, [before.id]: Math.max(p[before.id] ?? 0, OPEN_AT) })
  }
  return out
}

function mergeMax(a: Record<string, number>, b: Record<string, number>) {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v)
  return out
}

const spent = (ranks: Record<string, number>) =>
  Object.values(ranks).reduce((t, r) => t + r, 0)

/** Every cheapest way to open all the skills of a bar, each slotted skill at rank 1 at least. */
function requirements(bar: Skill[]): Record<string, number>[] {
  let options: Record<string, number>[] = [
    Object.fromEntries(bar.map((s) => [s.id, 1])),
  ]
  for (const s of bar)
    options = options.flatMap((o) => pathsTo(s).map((p) => mergeMax(o, p)))
  const seen = new Set<string>()
  return options.filter((o) => {
    const key = JSON.stringify(Object.entries(o).sort())
    return !seen.has(key) && (seen.add(key), true)
  })
}

/**
 * Spends a hero's skill points for a bar: the ranks that open it first, then one point at a time where it raises the
 * score most, among the slotted skills, the skills that boost them (+2% a rank) and their line-mates (+1% a point).
 */
function allocate(
  prep: Prepared,
  bar: Skill[],
  points: number,
  goal: Goal
): { skills: Skills; score: number } | null {
  const level = prep.build.level
  let best: { skills: Skills; score: number } | null = null
  for (const required of requirements(bar)) {
    if (spent(required) > points) continue
    const ranks = { ...required }
    const ids = bar.map((s) => s.id)
    const evaluate = (r: Record<string, number>) =>
      score(fightPrepared(prep, { ranks: r, bar: ids }), goal, level)
    let current = evaluate(ranks)
    const helpers = new Set<string>()
    for (const s of bar) {
      for (const b of Object.entries(game.abilities.synergies))
        if (b[1].includes(s.id)) helpers.add(b[0])
      for (const mate of lineSkills(s)) helpers.add(mate.id)
    }
    while (spent(ranks) < points) {
      let pick: string | null = null
      let pickScore = current
      for (const id of new Set([...ids, ...helpers])) {
        const skill = skillById.get(id)!
        if ((ranks[id] ?? 0) >= RANK_CAP || !isOpen(skill, ranks)) continue
        const next = evaluate({ ...ranks, [id]: (ranks[id] ?? 0) + 1 })
        if (next > pickScore + 1e-9) {
          pick = id
          pickScore = next
        }
      }
      if (!pick) break
      ranks[pick] = (ranks[pick] ?? 0) + 1
      current = pickScore
    }
    if (!best || current > best.score)
      best = { skills: { ranks, bar: ids }, score: current }
  }
  return best
}

function* combinations<T>(
  items: T[],
  k: number,
  start = 0,
  picked: T[] = []
): Generator<T[]> {
  if (picked.length === k) return yield picked
  for (let i = start; i < items.length; i++)
    yield* combinations(items, k, i + 1, [...picked, items[i]])
}

/** The best bar and ranks for a build: scores every skill alone, then tries bars from the strongest few. */
export function planSkills(
  prep: Prepared,
  settings: BisSettings
): { skills: Skills; score: number } {
  const points = skillPoints(prep.build.level)
  const empty = {
    skills: { ranks: {}, bar: [] },
    score: score(
      fightPrepared(prep, { ranks: {}, bar: [] }),
      settings.goal,
      prep.build.level
    ),
  }
  if (points < 1) return empty
  const singles = skillsOf(prep.build.classId)
    .map((s) => ({
      skill: s,
      plan: allocate(prep, [s], points, settings.goal),
    }))
    .filter((x) => x.plan !== null)
    .sort((a, b) => b.plan!.score - a.plan!.score)
  if (!singles.length) return empty
  const size = Math.max(
    1,
    Math.min(settings.barSlots, game.abilities.maxActive)
  )
  if (size === 1) return singles[0].plan!
  const pool = singles.slice(0, 6).map((x) => x.skill)
  let best = singles[0].plan!
  for (const bar of combinations(pool, Math.min(size, pool.length))) {
    const plan = allocate(prep, bar, points, settings.goal)
    if (plan && plan.score > best.score) best = plan
  }
  return best
}

// ---- Gear --------------------------------------------------------------------------------------------------

function freshItem(
  base: string,
  slot: Slot,
  level: number,
  settings: BisSettings
): Item {
  return {
    base,
    rarity: settings.rarity,
    itemLevel: itemLevelFor(level),
    enhancement: settings.enhancement,
    gems: Array(socketCount(slot, settings.rarity)).fill(null),
    enchant: null,
    infusion: null,
  }
}

/** Weapon, offhand and armor are fixed by the class; jewelry starts on its first base. */
function startingEquipment(hero: Hero, settings: BisSettings): Equipment {
  const eq: Equipment = {}
  for (const slot of SLOTS) {
    const base = basesFor(hero.classId, slot)[0]
    if (base) eq[slot] = freshItem(base.id, slot, hero.level, settings)
  }
  return eq
}

type Evaluate = (eq: Equipment) => number

/** Tries each change on one slot and keeps the best, if it beats what is there. */
function bestOf(
  eq: Equipment,
  slot: Slot,
  candidates: Item[],
  evaluate: Evaluate,
  current: number
) {
  let best = { eq, score: current }
  for (const item of candidates) {
    const next = { ...eq, [slot]: item }
    const s = evaluate(next)
    if (s > best.score + 1e-9) best = { eq: next, score: s }
  }
  return best
}

function gemOptions(slot: Slot, item: Item, tier: number): Item[] {
  const n = item.gems.length
  if (!n) return []
  const out: Item[] = GEM_BASES.map((g) => ({
    ...item,
    gems: Array(n).fill(gemId(g, tier)),
  }))
  for (const rw of game.items.runewords)
    if (rw.category === gemCategory(slot) && rw.gems.length === n)
      out.push({ ...item, gems: rw.gems.map((g) => gemId(g, tier)) })
  return out
}

function improveGear(
  hero: Hero,
  skills: Skills,
  start: Equipment,
  settings: BisSettings
): { eq: Equipment; score: number } {
  const evaluate: Evaluate = (eq) =>
    score(
      fightPrepared(prepare({ ...hero, equipment: eq }), skills),
      settings.goal,
      hero.level
    )
  let eq = start
  let current = evaluate(eq)
  const step = (r: { eq: Equipment; score: number }) => {
    eq = r.eq
    current = r.score
  }

  for (const slot of JEWELRY_SLOTS) {
    const item = eq[slot]!
    const options = basesFor(hero.classId, slot).map((b) => ({
      ...item,
      base: b.id,
    }))
    step(bestOf(eq, slot, options, evaluate, current))
  }

  if (settings.enchantTier > 0) {
    for (const slot of SLOTS) {
      const item = eq[slot]
      if (!item) continue
      const options: Item[] = enchantChoices(hero.classId, slot).map(
        (stat) => ({
          ...item,
          infusion: null,
          enchant: { stat, tier: settings.enchantTier },
        })
      )
      if (slot === "weapon")
        for (const element of game.items.infusion.elements as Element[])
          options.push({
            ...item,
            enchant: null,
            infusion: { element, tier: settings.enchantTier },
          })
      step(bestOf(eq, slot, options, evaluate, current))
    }
  }

  for (const slot of SLOTS) {
    const item = eq[slot]
    if (!item?.gems.length) continue
    // A full set of one gem, or a runeword; then each socket on its own, which may mix gems.
    step(
      bestOf(
        eq,
        slot,
        gemOptions(slot, item, settings.gemTier),
        evaluate,
        current
      )
    )
    const runeword = game.items.runewords.some((rw) =>
      eq[slot]!.gems.every((g, i) => gemById.get(g ?? "")?.base === rw.gems[i])
    )
    if (runeword) continue
    for (let i = 0; i < item.gems.length; i++) {
      const now = eq[slot]!
      const options = GEM_BASES.map((g) => ({
        ...now,
        gems: now.gems.map((x, j) =>
          j === i ? gemId(g, settings.gemTier) : x
        ),
      }))
      step(bestOf(eq, slot, options, evaluate, current))
    }
  }
  return { eq, score: current }
}

/** Gear and skills for a hero: alternates the two until neither improves, a few rounds at most. */
export function bestInSlot(hero: Hero, settings: BisSettings): BisResult {
  gameClass(hero.classId)
  const build = (eq: Equipment): Build => ({ ...hero, equipment: eq })
  let equipment = startingEquipment(hero, settings)
  let skills = planSkills(prepare(build(equipment)), settings).skills
  let current = -Infinity
  for (let round = 0; round < 4; round++) {
    const gear = improveGear(hero, skills, equipment, settings)
    equipment = gear.eq
    const plan = planSkills(prepare(build(equipment)), settings)
    skills = plan.skills
    if (plan.score <= current * (1 + 1e-6)) break
    current = plan.score
  }
  const result = fightPrepared(prepare(build(equipment)), skills)
  return {
    equipment,
    skills,
    result,
    score: score(result, settings.goal, hero.level),
    bare: fightPrepared(prepare(build({})), { ranks: {}, bar: [] }),
  }
}

// ---- Upgrades from what the hero has -----------------------------------------------------------------------

/** Skills this game data knows, so a save from another game version cannot break the fight model. */
export function knownSkills(skills: Skills | undefined): Skills {
  return {
    ranks: Object.fromEntries(
      Object.entries(skills?.ranks ?? {}).filter(([id]) => skillById.has(id))
    ),
    bar: (skills?.bar ?? []).filter((id) => skillById.has(id)),
  }
}

/** Whether the hero can wear the item in this slot: a base for its class and slot, and a level it has reached. */
export function canWear(hero: Hero, slot: Slot, item: Item) {
  return (
    knownItem(item) &&
    item.itemLevel - Math.max(0, game.items.levelMargin) <= hero.level &&
    basesFor(hero.classId, slot).some((b) => b.id === item.base)
  )
}

export type Change =
  /** Wear an item from the bag or the stash. */
  | { kind: "equip"; slot: Slot; item: Item; replaces: Item | null }
  /** Put a gem from the stock into an empty socket. */
  | { kind: "gem"; slot: Slot; socket: number; gem: string }
  /** Spend the skill points and set the bar this way. */
  | { kind: "skills"; skills: Skills }
  /** An item to look for: the recommended one for this slot. */
  | { kind: "target"; slot: Slot; item: Item; replaces: Item | null }

/** A change and the score after it. `gain` is relative to the score before it: 0.1 is +10%. */
export type Step = { change: Change; score: number; gain: number }

export type UpgradePlan = {
  /** The hero as the save has it. */
  current: FightResult
  /** Changes made with what the player owns, best first, each counted after the ones before it. */
  steps: Step[]
  /** The hero once those steps are made. */
  after: FightResult
  /** Recommended items, each tried alone on the hero after the steps, best first. */
  targets: Step[]
}

export type HeroState = Hero & { equipment?: Equipment; skills?: Skills }

const MAX_STEPS = 10

export function planUpgrades(
  hero: HeroState,
  inventory: Item[],
  gemStock: Record<string, number>,
  bis: BisResult,
  settings: BisSettings
): UpgradePlan {
  const build = (eq: Equipment): Build => ({ ...hero, equipment: eq })
  const evaluate = (eq: Equipment, skills: Skills) =>
    score(fightPrepared(prepare(build(eq)), skills), settings.goal, hero.level)

  let equipment: Equipment = { ...(hero.equipment ?? {}) }
  let skills = knownSkills(hero.skills)
  let bag = inventory.filter(knownItem)
  const gems = { ...gemStock }
  let current = evaluate(equipment, skills)
  const start = fightPrepared(prepare(build(equipment)), skills)
  const steps: Step[] = []
  const sameSkills = (a: Skills, b: Skills) =>
    JSON.stringify([a.bar, Object.entries(a.ranks).sort()]) ===
    JSON.stringify([b.bar, Object.entries(b.ranks).sort()])

  while (steps.length < MAX_STEPS) {
    let best: { change: Change; score: number } | null = null
    const consider = (change: Change, s: number) => {
      if (s > current * (1 + 1e-4) && (!best || s > best.score))
        best = { change, score: s }
    }

    for (const item of bag)
      for (const slot of SLOTS)
        if (canWear(hero, slot, item))
          consider(
            { kind: "equip", slot, item, replaces: equipment[slot] ?? null },
            evaluate({ ...equipment, [slot]: item }, skills)
          )

    for (const slot of SLOTS) {
      const item = equipment[slot]
      if (!item || !knownItem(item)) continue
      item.gems.forEach((g, socket) => {
        if (g !== null) return
        for (const [gem, n] of Object.entries(gems)) {
          if (n < 1 || !gemById.has(gem)) continue
          const gemsAfter = item.gems.map((x, i) => (i === socket ? gem : x))
          consider(
            { kind: "gem", slot, socket, gem },
            evaluate(
              { ...equipment, [slot]: { ...item, gems: gemsAfter } },
              skills
            )
          )
        }
      })
    }

    const plan = planSkills(prepare(build(equipment)), settings)
    if (!sameSkills(plan.skills, skills))
      consider({ kind: "skills", skills: plan.skills }, plan.score)

    if (!best) break
    const { change, score: s } = best as { change: Change; score: number }
    if (change.kind === "equip") {
      bag = bag.filter((i) => i !== change.item)
      if (change.replaces) bag.push(change.replaces)
      equipment = { ...equipment, [change.slot]: change.item }
    } else if (change.kind === "gem") {
      const item = equipment[change.slot]!
      gems[change.gem] -= 1
      equipment = {
        ...equipment,
        [change.slot]: {
          ...item,
          gems: item.gems.map((x, i) => (i === change.socket ? change.gem : x)),
        },
      }
    } else if (change.kind === "skills") skills = change.skills
    steps.push({ change, score: s, gain: s / current - 1 })
    current = s
  }

  const targets: Step[] = []
  for (const slot of SLOTS) {
    const item = bis.equipment[slot]
    if (!item) continue
    const s = evaluate({ ...equipment, [slot]: item }, skills)
    if (s > current * (1 + 1e-4))
      targets.push({
        change: {
          kind: "target",
          slot,
          item,
          replaces: equipment[slot] ?? null,
        },
        score: s,
        gain: s / current - 1,
      })
  }
  targets.sort((a, b) => b.gain - a.gain)

  return {
    current: start,
    steps,
    after: fightPrepared(prepare(build(equipment)), skills),
    targets,
  }
}
