import raw from "@/data/game-data.json"

/** Game data read out of questaway.wiki's bundles by scripts/fetch-game-data.mjs. Units are the game's own:
 * percentages in basis points (10,000 = 100%, Cast Speed and Cooldown at 20,000), Health, Regen and Absorption
 * before the hero sheet's ×10, ×1.5 and ×5. */

export type Stat = string
export type Stats = Record<Stat, number>
export type Element = "fire" | "ice" | "lightning" | "chaos"
export type Slot =
  | "weapon"
  | "offhand"
  | "helmet"
  | "armor"
  | "legs"
  | "gloves"
  | "boots"
  | "belt"
  | "necklace"
  | "earrings"
  | "earrings2"
  | "bracelet"
  | "ring1"
  | "ring2"
export type GemCategory = "weapon" | "armor" | "accessory"

export type GameClass = {
  id: string
  role: string
  baseClass: string
  baseStats: Stats
  growth: Stats
  armorWeight: "heavy" | "medium" | "light"
  style: "melee" | "range"
  accuracyMult: number
  caster: boolean
  nativeLightning: number
  mitigationWeight: number
}

export type Rarity = {
  id: string
  tier: number
  affixCount: number
  statMult: number
  enhanceStep: number
  enhanceCap: number
  sockets: Record<Slot, number>
  statScale: number
}

export type ItemBase = {
  id: string
  /** The bases' own slot names: "ring" and "earrings" fill both of their equip slots. */
  slot: string
  classId: string | null
  weight: string | null
  affixes: Stat[]
  alias?: boolean
}

export type Gem = {
  id: string
  base: string
  tier: number
  bonus: Record<GemCategory, Stats>
}
export type Runeword = {
  id: string
  category: GemCategory
  gems: string[]
  bonus: Stats
}

export type SkillForm = {
  verb: string
  cooldownS: number
  durationS: number
  permanent: boolean
  instant: boolean
}

export type Skill = {
  id: string
  classId: string
  line: string
  tier: number
  kind: string
  cooldownMs: number
  effect: { stat: Stat; base: number; perLevel: number }
  target: "single" | "party" | "self" | "aoe"
  form: SkillForm
  relative: boolean
  selfHeal: boolean
  /** A debuff on the monster, which every hero hitting it gains from. */
  sharedDebuff: boolean
  damageScaled: boolean
}

/** [stat, mode, value, grows with level (0 or 1), only for melee or range] */
export type TreeOp = [
  Stat,
  "flat" | "pct" | "more",
  number,
  number,
  ("melee" | "range")?,
]

type GameData = {
  gameVersion: string
  statKeys: Stat[]
  elementStat: Record<Element, Stat>
  convertibleElements: Stat[]
  classes: GameClass[]
  rarities: Rarity[]
  items: {
    slots: Slot[]
    gemCategory: Record<Slot, GemCategory>
    itemLevels: number[]
    bases: ItemBase[]
    affixRanges: Record<Stat, { base: number; perLevel: number }>
    lineScale: Record<Stat, number>
    /** A hero wears items up to its level plus this. */
    levelMargin: number
    /** Extra multipliers on some affixes: every affix of a Primordial item, or the one a scroll forged. */
    affixScale: {
      primordial: Partial<Record<Stat, number>>
      scroll: Partial<Record<Stat, number>>
    }
    enhancement: {
      max: number
      milestones: number[]
      milestoneBonus: number
      awakenAt: number[]
    }
    enchant: { perTier: number; pools: Record<string, Record<string, Stat[]>> }
    infusion: { share: number; elements: Element[] }
    scrollFactor: number[]
    gems: Gem[]
    runewords: Runeword[]
    runewordTierMult: number[]
    gemScale: number
  }
  tree: {
    plano: number
    pctFloor: number
    moreFloor: number
    poolCap: Record<Stat, number | null>
  }
  abilities: {
    list: Skill[]
    synergies: Record<string, string[]>
    rankCap: number
    openNext: number
    prerequisiteTiers: Record<string, number[]>
    pointDivisor: number
    masteryPerPoint: number
    synergyPerPoint: number
    refDamage: number
    scaleMin: number
    scaleMax: number | null
    maxActive: number
    rootHealPerBps: number
    rootSelfHealPerBps: number
    rootHealMinDamage: number
    healPerBps: number
    selfHealPerBps: number
    treeOnActives: { stats: Stat[]; scale: number }
    amplifierStats: Stat[]
    relativeChannels: Record<Stat, Element>
    skillChannels: Record<Stat, Element[]>
    dotWaitShare: Record<string, number>
  }
  combat: {
    bps: number
    lifeScale: number
    regenScale: number
    absorptionScale: number
    critBaseMult: number
    blockReduction: number
    armorConstant: number
    armorPerLevel: number
    maxMitigation: number
    maxResist: number
    maxResistWithNodes: number
    dodgeK: number
    evasionRuler: number
    blockK: number
    virtualMitigation: number
    armorK: number
    maxCdr: number
    amplifierKnee: number
    amplifierScale: number
    thornsGrowthRef: number
    absorptionK: number
    hasteScale: number
    rhythmScale: number
    minCooldownS: number
    dodgeCap: number
    dotKnee: number
    penExcessK: number
  }
  classRules: {
    crystalClasses: string[]
    crystalStrength: number
    crystalStats: Stat[]
    healthPaid: Record<string, number>
    witchPact: number
    healthPaidCap: number
    hasteKnee: Record<string, number>
    engineerHasteKnee: number
    engineerCdrKnee: number
    healerRegen: number
    healerGrace: number
    barbarianBrutality: number
    barbarianShieldless: number
    barbarianShieldTarget: Stat
    barbarianShieldStats: Stat[]
    classDamage: Record<string, number>
    damageStats: Stat[]
    basicCastSpeed: Record<string, number>
    basicCooldown: Record<string, number>
    basicNoMiss: Record<string, number>
  }
  monster: {
    hpBase: number
    hpPerLevel: number
    dmgBase: number
    dmgPerLevel: number
    armorFactor: number
    elementSplit: number
    elementResist: number
    ladder: { floor: number; scale: number; exponent: number; ramp: number }
    refLifePoints: [number, number][]
    refLifeTimes: number
    refMitigationPoints: [number, number][]
    bossHitLife: number
    bossHitFrom: number
    bossHitFullAt: number
    bossHitRiseFrom: number
  }
  treeOps: {
    ops: Record<string, TreeOp[]>
    conversions: Record<string, { alvo: Stat; fracao: number }[]>
    keystones: number[]
  }
  names: {
    skills: Record<string, { name: string; line: string }>
    items: Record<string, string>
    gems: Record<string, string>
    runewords: Record<string, string>
  }
}

export const game = raw as unknown as GameData

export const ELEMENTS: Element[] = ["fire", "ice", "lightning", "chaos"]
export const RESIST: Record<Element, Stat> = {
  fire: "fireResist",
  ice: "iceResist",
  lightning: "lightningResist",
  chaos: "chaosResist",
}

export const emptyStats = (): Stats =>
  Object.fromEntries(game.statKeys.map((k) => [k, 0]))

const classById = new Map(game.classes.map((c) => [c.id, c]))
export function gameClass(id: string): GameClass {
  const c = classById.get(id)
  if (!c) throw new Error(`classe inconnue : ${id}`)
  return c
}

export const rarityById = new Map(game.rarities.map((r) => [r.id, r]))
export const RARITIES = [...game.rarities].sort((a, b) => a.tier - b.tier)
export const gemById = new Map(game.items.gems.map((g) => [g.id, g]))
export const skillById = new Map(game.abilities.list.map((s) => [s.id, s]))
export const skillsOf = (classId: string) =>
  game.abilities.list.filter((s) => s.classId === gameClass(classId).baseClass)

/** Skills that raise this one's numbers, from the synergy table (booster → boosted). */
export const boostersOf = (() => {
  const m = new Map<string, string[]>()
  for (const [booster, targets] of Object.entries(game.abilities.synergies))
    for (const t of new Set(targets)) m.set(t, [...(m.get(t) ?? []), booster])
  return (id: string) => m.get(id) ?? []
})()

export const skillName = (id: string) => game.names.skills[id]?.name ?? id
export const skillLine = (id: string) =>
  game.names.skills[id]?.line ?? skillById.get(id)?.line ?? ""
export const itemName = (id: string) => game.names.items[id] ?? id
export const gemName = (base: string) => game.names.gems[base] ?? base
export const runewordName = (id: string) => game.names.runewords[id] ?? id

/** ln(1 + x), and the game's soft cap: past the knee a stat grows as knee × ln(1 + excess / knee). */
export const soft = (x: number, knee: number) =>
  knee > 0 && x > knee ? knee + knee * Math.log(1 + (x - knee) / knee) : x
