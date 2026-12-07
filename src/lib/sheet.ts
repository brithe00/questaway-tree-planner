import { withAccount, type AccountBonus } from "@/lib/account"
import { gearStats, infusionShare, type Equipment } from "@/lib/gear"
import { game, gameClass, soft, type Stat, type Stats } from "@/lib/game"
import type { NodeId } from "@/lib/tree"

/** What the stat sheet is built from. */
export type Build = {
  classId: string
  level: number
  treeNodes: NodeId[]
  equipment: Equipment
  /** What the player's account gives every hero (runes, pets...), when a save says. */
  account?: AccountBonus
  /** Resistance lost to every element in some game modes, in basis points: the Abyss takes 6000 (60%). */
  resistPenalty?: number
  /** A fight against one monster, a boss: area skills reach no other. */
  singleTarget?: boolean
}

type Conversion = { alvo: Stat; fracao: number; doFisico?: boolean }

export type TreeBonus = {
  flat: Stats
  /** % increased, in basis points. */
  pct: Stats
  /** "more" multipliers. */
  more: Stats
  conversions: Conversion[]
}

const bps = game.combat.bps

const treeCache = new WeakMap<readonly NodeId[], Map<string, TreeBonus>>()

/** The passive tree's bonuses for a class at a level: flat values (some grow with level), % pools, multipliers. */
export function treeBonus(
  nodes: readonly NodeId[],
  classId: string,
  level: number
): TreeBonus {
  const key = `${classId}:${level}`
  let byKey = treeCache.get(nodes)
  if (!byKey) treeCache.set(nodes, (byKey = new Map()))
  let bonus = byKey.get(key)
  if (!bonus) byKey.set(key, (bonus = computeTreeBonus(nodes, classId, level)))
  return bonus
}

function computeTreeBonus(
  nodes: readonly NodeId[],
  classId: string,
  level: number
): TreeBonus {
  const style = gameClass(classId).style
  const grow = 1 + game.tree.plano * Math.max(0, level)
  const flat: Stats = {}
  const pct: Stats = {}
  const more: Stats = {}
  const conversions: Conversion[] = []
  const keystones = new Set(game.treeOps.keystones)
  for (const id of nodes) {
    for (const [stat, mode, value, grows, only] of game.treeOps.ops[id] ?? []) {
      if (only && only !== style) continue
      if (mode === "flat")
        flat[stat] = (flat[stat] ?? 0) + value * (grows ? grow : 1)
      else if (mode === "pct") pct[stat] = (pct[stat] ?? 0) + value
      else more[stat] = (more[stat] ?? 1) * value
    }
    if (keystones.has(id))
      for (const c of game.treeOps.conversions[id] ?? [])
        if (!conversions.some((x) => x.alvo === c.alvo))
          conversions.push({ alvo: c.alvo, fracao: c.fracao })
  }
  for (const stat in pct) {
    const cap = game.tree.poolCap[stat] ?? null
    pct[stat] = Math.max(
      game.tree.pctFloor,
      cap === null ? pct[stat] : Math.min(cap, pct[stat])
    )
  }
  const moreFloor = 1 + game.tree.moreFloor / bps
  for (const stat in more) more[stat] = Math.max(moreFloor, more[stat])
  return { flat, pct, more, conversions }
}

/** Moves a share of some damage stats into others (keystones such as Conflagration, infusions). */
export function convert(stats: Stats, conversions: Conversion[]) {
  if (!conversions.length) return
  const fromPhysical = conversions.some((c) => c.doFisico)
  const sources = fromPhysical
    ? [...game.convertibleElements, "attack"]
    : game.convertibleElements
  const applies = (c: Conversion, source: Stat) =>
    c.alvo !== source &&
    (c.doFisico
      ? source === "attack"
      : game.convertibleElements.includes(source))
  const before = sources.map((s) => stats[s] ?? 0)
  sources.forEach((source, i) => {
    const amount = before[i]
    if (!(amount > 0)) return
    const total = conversions.reduce(
      (sum, c) => sum + (applies(c, source) ? c.fracao : 0),
      0
    )
    if (!(total > 0)) return
    const norm = total > 1 ? 1 / total : 1
    for (const c of conversions) {
      if (!applies(c, source)) continue
      const moved = amount * c.fracao * norm
      stats[source] = (stats[source] ?? 0) - moved
      stats[c.alvo] = (stats[c.alvo] ?? 0) + moved
    }
  })
}

const baseAccuracy = (classId: string, level: number) =>
  Math.round(
    (game.combat.armorConstant +
      game.combat.armorPerLevel * Math.max(0, level)) *
      gameClass(classId).accuracyMult
  )

/** The affix of a stat at a level, × its line scale: the Barbarian's block and absorption convert at this ratio. */
function affixRatio(stat: Stat, level: number) {
  const line = (s: Stat) => {
    const r = game.items.affixRanges[s]
    return r && r.perLevel > 0
      ? (r.base + r.perLevel * level) * (game.items.lineScale[s] ?? 1)
      : 0
  }
  const own = line(stat)
  return own > 0 ? line(game.classRules.barbarianShieldTarget) / own : 0
}

const withTree = (v: number, pct = 0, more = 1) => v * (1 + pct / bps) * more

/**
 * The hero sheet, in the order the game builds it: gear, class growth × level, class base, base Accuracy, the
 * passive tree (flat, conversions, % increased, more), the class rules, rounding down, and the final ×10 Health,
 * ×1.5 Regen and ×5 Absorption.
 */
export function heroSheet(
  build: Build,
  options: { noTree?: boolean } = {}
): Stats {
  const c = gameClass(build.classId)
  const rules = game.classRules
  const s = gearStats(build.equipment)
  const keys = game.statKeys
  for (const k of keys) s[k] += build.level * (c.growth[k] ?? 0)
  for (const k of keys) s[k] += c.baseStats[k] ?? 0
  s.accuracy += baseAccuracy(build.classId, build.level)

  const tree = options.noTree
    ? null
    : treeBonus(build.treeNodes, build.classId, build.level)
  if (tree) {
    for (const k of keys) s[k] += tree.flat[k] ?? 0
    convert(s, tree.conversions)
  }
  const pct = tree?.pct ?? {}
  const more = tree?.more ?? {}

  // The Barbarian holds no shield: block and absorption become Defense.
  if (c.baseClass === "barbarian") {
    const share = rules.barbarianShieldless
    for (const k of rules.barbarianShieldStats) {
      s[rules.barbarianShieldTarget] +=
        share * withTree(s[k], pct[k], more[k]) * affixRatio(k, build.level)
      s[k] *= 1 - share
    }
  }
  for (const k of keys) s[k] = withTree(s[k], pct[k], more[k])
  if (build.equipment.weapon?.infusion) s.elemPen += s.penetration

  if (rules.crystalClasses.includes(c.baseClass))
    for (const k of rules.crystalStats) s[k] *= rules.crystalStrength
  const paid =
    rules.healthPaid[c.baseClass] ??
    (c.baseClass === "wizard" ? rules.witchPact : 0)
  s.health *= 1 - Math.min(rules.healthPaidCap, Math.max(0, paid))
  for (const k of keys) s[k] = Math.floor(s[k])

  const hasteKnee =
    rules.hasteKnee[c.baseClass] ??
    (c.baseClass === "engineer" ? rules.engineerHasteKnee : 0)
  const hasteScale = game.combat.hasteScale
  if (hasteKnee > 0)
    s.haste = Math.floor(hasteScale * soft(s.haste / hasteScale, hasteKnee))
  const rhythm = game.combat.rhythmScale
  if (c.baseClass === "engineer")
    s.cdr = Math.floor(rhythm * soft(s.cdr / rhythm, rules.engineerCdrKnee))

  const classDamage = rules.classDamage[c.baseClass] ?? 0
  if (classDamage > 0)
    for (const k of rules.damageStats)
      s[k] += Math.floor(Math.max(0, s[k]) * classDamage)
  if (c.baseClass === "priest") {
    s.regen += Math.floor(s.attack * rules.healerRegen)
    s.attack -= Math.floor(s.attack * rules.healerGrace)
  }
  if (c.baseClass === "barbarian")
    s.penetration += Math.floor(s.attack * rules.barbarianBrutality)

  s.health = Math.floor(s.health * game.combat.lifeScale)
  s.regen = Math.floor(s.regen * game.combat.regenScale)
  s.absorption = Math.floor(s.absorption * game.combat.absorptionScale)

  s.haste += Math.floor(
    Math.max(0, s.castSpeed) * (rules.basicCastSpeed[c.baseClass] ?? 0)
  )
  s.haste += Math.floor(
    Math.max(0, s.cdr) * (rules.basicCooldown[c.baseClass] ?? 0)
  )
  const out =
    build.account && !options.noTree
      ? withAccount(s, build.account, physicalConversion(build))
      : s
  // The mode's penalty comes off the total, as the game's resistance tooltip shows it.
  if (build.resistPenalty)
    for (const k of RESISTS) out[k] = (out[k] ?? 0) - build.resistPenalty
  return out
}

const RESISTS: Stat[] = [
  "fireResist",
  "iceResist",
  "lightningResist",
  "chaosResist",
]

/** Physical damage an infused weapon, or the Engineer's innate lightning, turns into an element in combat. */
export function physicalConversion(
  build: Build
): { alvo: Stat; fracao: number; ganho: number } | null {
  const infusion = build.equipment.weapon?.infusion
  const share = infusion
    ? infusionShare(build.equipment.weapon)
    : gameClass(build.classId).nativeLightning
  if (!(share > 0)) return null
  const tree = treeBonus(build.treeNodes, build.classId, build.level)
  const alvo = game.elementStat[infusion?.element ?? "lightning"]
  const attackPct = (tree.pct.attack ?? 0) / bps
  const elementPct = (tree.pct[alvo] ?? 0) / bps
  // The converted part keeps the Attack bonuses and gains the element's own.
  const ganho =
    ((1 + attackPct + elementPct) * (tree.more[alvo] ?? 1)) /
    Math.max(1e-9, 1 + attackPct)
  return { alvo, fracao: share, ganho }
}
