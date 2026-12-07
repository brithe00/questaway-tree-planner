import type { AccountBonus } from "@/lib/account"
import {
  fightPrepared,
  prepare,
  score,
  teamFight,
  teamScore,
  type Role,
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
import { searchTree, type TreeSearch } from "@/lib/tree-search"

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
  /** In a party, what each hero is for, in party order: the party is scored on these instead of `goal`. */
  roles?: Role[]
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
  bar: Skill[],
  points: number,
  evaluateSkills: (s: Skills) => number
): { skills: Skills; score: number } | null {
  let best: { skills: Skills; score: number } | null = null
  for (const required of requirements(bar)) {
    if (spent(required) > points) continue
    const ranks = { ...required }
    const ids = bar.map((s) => s.id)
    const evaluate = (r: Record<string, number>) =>
      evaluateSkills({ ranks: r, bar: ids })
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

/** The best bar and ranks for a build: scores every skill alone, then tries bars from the strongest few. Scores the
 * hero alone unless given another measure, such as its party's. */
export function planSkills(
  prep: Prepared,
  settings: BisSettings,
  evaluate: (s: Skills) => number = (s) =>
    score(fightPrepared(prep, s), settings.goal, prep.build.level)
): { skills: Skills; score: number } {
  const points = skillPoints(prep.build.level)
  const empty = {
    skills: { ranks: {}, bar: [] },
    score: evaluate({ ranks: {}, bar: [] }),
  }
  if (points < 1) return empty
  const singles = skillsOf(prep.build.classId)
    .map((s) => ({
      skill: s,
      plan: allocate([s], points, evaluate),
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
    const plan = allocate(bar, points, evaluate)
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
export function bestInSlot(
  hero: Hero & {
    account?: AccountBonus
    resistPenalty?: number
    singleTarget?: boolean
  },
  settings: BisSettings
): BisResult {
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
  /** Put gems from the stock into the empty sockets of a worn item. */
  | { kind: "gem"; slot: Slot; gems: string[] }
  /** Spend the skill points and set the bar this way. */
  | { kind: "skills"; skills: Skills }
  /** An item to look for: the recommended one for this slot. */
  | { kind: "target"; slot: Slot; item: Item; replaces: Item | null }

/** A change to one hero of the plan and the score after it. `gain` is relative to the score before it: 0.1 is +10%. */
export type Step = { hero: number; change: Change; score: number; gain: number }

export type UpgradePlan = {
  /** The heroes as the save has them. */
  current: FightResult[]
  /** Changes made with what the player owns, each counted after the ones before it. */
  steps: Step[]
  /** The heroes once those steps are made. */
  after: FightResult[]
  /** Recommended items, each tried alone after the steps, best first. */
  targets: Step[]
}

export type HeroState = Hero & {
  equipment?: Equipment
  skills?: Skills
  /** What the player's account gives the hero. */
  account?: AccountBonus
  /** Resistance the game mode takes off, in basis points. */
  resistPenalty?: number
  /** A fight against one monster, a boss. */
  singleTarget?: boolean
}

const MAX_STEPS = 15
/** An item or gem step must gain at least this much (0.1%): below it, it would only fill the list. */
const MIN_GAIN = 1e-3

/**
 * Upgrades for one hero or a whole party, from what the player owns: bag and stash items, loose gems, skill points.
 * A party is scored together, so a hero's party buffs and monster debuffs count for every hero they reach, and the
 * bag and gems are shared out instead of offered to each hero. Skills first, then items and gems one at a time,
 * the best change each time; then the recommended items (`bis`, one per hero) worth looking for.
 */
export function planUpgrades(
  heroes: HeroState[],
  inventory: Item[],
  gemStock: Record<string, number>,
  bis: BisResult[],
  settings: BisSettings
): UpgradePlan {
  const levels = heroes.map((h) => h.level)
  const cache = heroes.map(() => new Map<Equipment, Prepared>())
  const prep = (i: number, eq: Equipment) => {
    let p = cache[i].get(eq)
    if (!p) cache[i].set(eq, (p = prepare({ ...heroes[i], equipment: eq })))
    return p
  }
  const results = (eqs: Equipment[], sks: Skills[]) => {
    const preps = eqs.map((eq, i) => prep(i, eq))
    return heroes.length === 1
      ? [fightPrepared(preps[0], sks[0])]
      : teamFight(preps, sks)
  }
  const evaluate = (eqs: Equipment[], sks: Skills[]) =>
    heroes.length === 1
      ? score(results(eqs, sks)[0], settings.goal, levels[0])
      : teamScore(results(eqs, sks), settings.goal, levels, settings.roles)

  const equipment = heroes.map((h) => ({ ...(h.equipment ?? {}) }))
  const skills = heroes.map((h) => knownSkills(h.skills))
  let bag = inventory.filter(knownItem)
  const gems = { ...gemStock }
  const start = results(equipment, skills)
  let current = evaluate(equipment, skills)
  const steps: Step[] = []
  const push = (hero: number, change: Change, s: number) => {
    steps.push({ hero, change, score: s, gain: s / current - 1 })
    current = s
  }
  const sameSkills = (a: Skills, b: Skills) =>
    JSON.stringify([a.bar, Object.entries(a.ranks).sort()]) ===
    JSON.stringify([b.bar, Object.entries(b.ranks).sort()])
  const withOne = <T>(list: T[], i: number, v: T) =>
    list.map((x, j) => (j === i ? v : x))

  // A debuff hero's skills go to its curses on the monster first, even where the party would gain more from
  // another of its skills; the party's score only tells equal curses apart.
  const ownDebuff = (i: number) => (s: Skills) => {
    const r = results(equipment, withOne(skills, i, s))
    return (
      r[i].debuff + 1e-12 * teamScore(r, settings.goal, levels, settings.roles)
    )
  }
  const replanSkills = () => {
    heroes.forEach((_, i) => {
      if (heroes.length > 1 && settings.roles?.[i] === "debuff") {
        const own = ownDebuff(i)
        const plan = planSkills(prep(i, equipment[i]), settings, own)
        if (
          plan.score > own(skills[i]) * (1 + 1e-4) &&
          !sameSkills(plan.skills, skills[i])
        ) {
          skills[i] = plan.skills
          push(
            i,
            { kind: "skills", skills: plan.skills },
            evaluate(equipment, skills)
          )
        }
        return
      }
      const plan = planSkills(prep(i, equipment[i]), settings, (s) =>
        evaluate(equipment, withOne(skills, i, s))
      )
      if (
        plan.score > current * (1 + 1e-4) &&
        !sameSkills(plan.skills, skills[i])
      ) {
        skills[i] = plan.skills
        push(i, { kind: "skills", skills: plan.skills }, plan.score)
      }
    })
  }
  replanSkills()

  // The best tier in stock of each gem; any empty socket of an item takes it the same way.
  const bestGems = () => {
    const best = new Map<string, string>()
    for (const [id, n] of Object.entries(gems)) {
      const g = gemById.get(id)
      if (n < 1 || !g) continue
      const now = gemById.get(best.get(g.base) ?? "")
      if (!now || g.tier > now.tier) best.set(g.base, id)
    }
    return [...best.values()]
  }

  while (steps.length < MAX_STEPS) {
    let best: { hero: number; change: Change; score: number } | null = null
    const consider = (hero: number, change: Change, eq: Equipment) => {
      const s = evaluate(withOne(equipment, hero, eq), skills)
      if (s > current * (1 + MIN_GAIN) && (!best || s > best.score))
        best = { hero, change, score: s }
    }
    heroes.forEach((hero, i) => {
      for (const item of bag)
        for (const slot of SLOTS)
          if (canWear(hero, slot, item))
            consider(
              i,
              {
                kind: "equip",
                slot,
                item,
                replaces: equipment[i][slot] ?? null,
              },
              { ...equipment[i], [slot]: item }
            )
      const stock = bestGems()
      for (const slot of SLOTS) {
        const item = equipment[i][slot]
        if (!item || !knownItem(item)) continue
        const socket = item.gems.indexOf(null)
        if (socket < 0) continue
        for (const gem of stock)
          consider(
            i,
            { kind: "gem", slot, gems: [gem] },
            {
              ...equipment[i],
              [slot]: {
                ...item,
                gems: item.gems.map((x, k) => (k === socket ? gem : x)),
              },
            }
          )
      }
    })
    if (!best) break
    const { hero: i, change } = best as { hero: number; change: Change }
    // A gem step goes on filling its item, which raises the score.
    let s = (best as { score: number }).score
    if (change.kind === "equip") {
      bag = bag.filter((x) => x !== change.item)
      if (change.replaces) bag.push(change.replaces)
      equipment[i] = { ...equipment[i], [change.slot]: change.item }
    } else if (change.kind === "gem") {
      // Fill the rest of that item's sockets now, the best gem each time, so the item reads as one step.
      const socket = (eq: Equipment, gem: string): Equipment => {
        const item = eq[change.slot]!
        const k = item.gems.indexOf(null)
        return {
          ...eq,
          [change.slot]: {
            ...item,
            gems: item.gems.map((x, n) => (n === k ? gem : x)),
          },
        }
      }
      let eq = socket(equipment[i], change.gems[0])
      gems[change.gems[0]] -= 1
      let filled = s
      while (eq[change.slot]!.gems.includes(null)) {
        let next: { gem: string; eq: Equipment; score: number } | null = null
        for (const gem of bestGems()) {
          const tried = socket(eq, gem)
          const t = evaluate(withOne(equipment, i, tried), skills)
          if (t > filled * (1 + 1e-4) && (!next || t > next.score))
            next = { gem, eq: tried, score: t }
        }
        if (!next) break
        eq = next.eq
        filled = next.score
        gems[next.gem] -= 1
        change.gems.push(next.gem)
      }
      equipment[i] = eq
      s = filled
    }
    push(i, change, s)
  }

  const targets: Step[] = []
  heroes.forEach((_, i) => {
    for (const slot of SLOTS) {
      const item = bis[i]?.equipment[slot]
      if (!item) continue
      const s = evaluate(
        withOne(equipment, i, { ...equipment[i], [slot]: item }),
        skills
      )
      if (s > current * (1 + 1e-4))
        targets.push({
          hero: i,
          change: {
            kind: "target",
            slot,
            item,
            replaces: equipment[i][slot] ?? null,
          },
          score: s,
          gain: s / current - 1,
        })
    }
  })
  targets.sort((a, b) => b.gain - a.gain)

  return {
    current: start,
    steps,
    after: results(equipment, skills),
    targets,
  }
}

/**
 * The hero's passive tree for the goal, its gear and skills kept as they are. In a party it is scored with its
 * teammates, so what it gives them through auras and party skills counts too.
 */
export function planTree(
  heroes: (HeroState & { skills: Skills })[],
  index: number,
  settings: BisSettings,
  limitMs?: number
): TreeSearch {
  const build = (h: HeroState) => ({ ...h, equipment: h.equipment ?? {} })
  const preps = heroes.map((h) => prepare(build(h)))
  const skills = heroes.map((h) => h.skills)
  const levels = heroes.map((h) => h.level)
  const hero = heroes[index]
  return searchTree(
    hero.treeNodes,
    hero.level,
    (nodes) => {
      const prep = prepare({ ...build(hero), treeNodes: nodes })
      if (heroes.length === 1)
        return score(fightPrepared(prep, skills[0]), settings.goal, hero.level)
      return teamScore(
        teamFight(
          preps.map((p, i) => (i === index ? prep : p)),
          skills
        ),
        settings.goal,
        levels,
        settings.roles
      )
    },
    limitMs
  )
}
