import { accountConversion } from "@/lib/account"
import {
  boostersOf,
  ELEMENTS,
  game,
  gameClass,
  RESIST,
  skillById,
  soft,
  type Element,
  type Skill,
  type Stat,
  type Stats,
} from "@/lib/game"
import {
  heroSheet,
  physicalConversion,
  treeBonus,
  type Build,
} from "@/lib/sheet"

/**
 * A model of one hero fighting a regular monster of its own level, built on the combat rules the wiki documents
 * (questaway.wiki/mechanics/combat). Slotted skills count as what they add on average to the hero's stats, as the
 * wiki's Party Builder does. It ranks choices; it does not replay a fight hit by hit.
 */

export type Skills = {
  /** Rank of each learned skill. */
  ranks: Record<string, number>
  /** The active bar, in order. */
  bar: string[]
}

const C = game.combat
const A = game.abilities
const bps = C.bps

// ---- Skills ------------------------------------------------------------------------------------------------

/** Real cooldown reduction from the Cooldown stat: creeps toward 80%. */
const realCdr = (cdr: number) => {
  const t = Math.max(0, cdr) / C.rhythmScale
  return t <= 0 ? 0 : C.maxCdr * (1 - Math.exp(-t / C.maxCdr))
}
const cdrRate = (cdr: number) => 1 / (1 - realCdr(cdr))
/** Cast Speed and Cooldown raise damage-over-time and Thorns skills through the spell rate. */
export const spellRate = (castSpeed: number, cdr: number) =>
  1 + Math.max(0, castSpeed) / C.rhythmScale + (cdrRate(cdr) - 1)
const cooldownMs = (ms: number, cdr: number) =>
  ms <= 0
    ? 0
    : Math.max(Math.round(C.minCooldownS * 1000), Math.round(ms / cdrRate(cdr)))

/** 1 + 1% per point in the line's other skills + 2% per rank of each skill that boosts it. */
export function skillPower(id: string, ranks: Record<string, number>) {
  const skill = skillById.get(id)!
  let mastery = 0
  for (const [other, r] of Object.entries(ranks))
    if (
      other !== id &&
      r > 0 &&
      skillById.get(other)?.line === skill.line &&
      skillById.get(other)?.classId === skill.classId
    )
      mastery += r
  let synergy = 0
  for (const b of boostersOf(id)) synergy += ranks[b] ?? 0
  return 1 + A.masteryPerPoint * mastery + A.synergyPerPoint * synergy
}

/** Damage split by kind, Elemental Damage added to the hero's highest element. */
type Damage = Record<"physical" | Element, number> & {
  generic: number
  genericTo: Element | null
  /** All of the Attack, the part an infused weapon turns into its element included. */
  attack: number
}

function highestElement(s: Stats): Element {
  const v = ELEMENTS.map((e) => Math.max(0, s[game.elementStat[e]] ?? 0))
  const best = Math.max(...v)
  return ELEMENTS[v.indexOf(best)]
}

function damageSplit(s: Stats, attack = s.attack): Damage {
  const generic = Math.max(0, s.elemDamage ?? 0)
  const genericTo = generic > 0 ? highestElement(s) : null
  const d = { physical: s.attack, generic, genericTo, attack } as Damage
  for (const e of ELEMENTS)
    d[e] =
      Math.max(0, s[game.elementStat[e]] ?? 0) + (genericTo === e ? generic : 0)
  return d
}

/** The damage a skill grows with: physical plus its own element for hits and damage over time, all of it otherwise. */
function skillBaseDamage(skill: Skill, d: Damage) {
  const physical = Math.max(0, d.physical)
  const stat = skill.effect.stat
  if (
    skill.form.verb !== "golpe" &&
    skill.form.verb !== "dot" &&
    stat !== "thorns"
  )
    return physical + ELEMENTS.reduce((t, e) => t + d[e], 0)
  // A skill on Attack grows with all of it: with an infused weapon its damage, added to the Attack, is split the
  // same way, the converted part taking the element's bonuses.
  if (stat === "attack") return Math.max(0, d.attack)
  const channels = A.skillChannels[stat] ?? []
  if (!channels.length) return physical
  return (
    physical +
    channels.reduce(
      (t, e) => t + Math.max(0, d[e] - (d.genericTo === e ? d.generic : 0)),
      0
    ) +
    d.generic
  )
}

/** A relative skill gives a share of a stat; this is what 100% of it is worth. */
function relativeBase(stat: Stat, s: Stats, d: Damage) {
  const v = (k: Stat) => Math.max(0, s[k] ?? 0)
  if (stat === "haste") return C.hasteScale + v("haste")
  if (stat === "critChance") {
    const m = C.critBaseMult - 1 + v("critDamage") / bps
    return m > 0 ? bps / m + v("critChance") : 0
  }
  // An armor break counts 33.3% plus the hero's own Penetration.
  if (stat === "penetration")
    return (bps * (1 - 0.75)) / 0.75 + v("penetration")
  const channel = A.relativeChannels[stat]
  if (channel) return Math.max(0, d[channel])
  return (
    v(stat) +
    (stat === game.elementStat[d.genericTo ?? "fire"] && d.genericTo
      ? d.generic
      : 0)
  )
}

/** Fury, Shock, Curse and Expose share one "more damage" bonus. */
const amplifier = (s: Stats) =>
  Math.max(0, s.charges ?? 0) +
  C.amplifierScale *
    (Math.max(0, s.shock ?? 0) +
      Math.max(0, s.curse ?? 0) +
      Math.max(0, s.expose ?? 0))
const amplifierSoft = (x: number) => soft(Math.max(0, x), C.amplifierKnee)

/** Share of a fight a timed effect is on: buffs, shields and debuffs never come back before they end. */
function uptime(skill: Skill, cdr: number) {
  const f = skill.form
  if (
    f.permanent ||
    f.instant ||
    f.cooldownS <= 0 ||
    f.durationS <= 0 ||
    f.verb === "dot" ||
    f.verb === "golpe"
  )
    return 1
  return Math.min(
    1,
    f.durationS /
      Math.max(f.durationS, cooldownMs(f.cooldownS * 1000, cdr) / 1000)
  )
}

/** The Cooldown stat at which a timed effect never drops: its cooldown no longer than its duration. Null when
 * even the most reduction leaves a gap. */
function fullUptimeCdr(skill: Skill) {
  const f = skill.form
  if (uptime(skill, 0) >= 1) return 0
  const needed = 1 - f.durationS / f.cooldownS
  if (needed >= C.maxCdr) return null
  return Math.ceil(-C.maxCdr * Math.log(1 - needed / C.maxCdr) * C.rhythmScale)
}

/** A curse on the monster that raises the damage it takes from the whole party. */
export type Debuff = {
  skill: string
  stat: Stat
  /** Its share of the damage amplifier while it is on, in basis points. */
  value: number
  /** Share of the fight it is on. */
  uptime: number
  /** The caster's Cooldown stat that keeps it always on, if any does. */
  fullAt: number | null
}

/** Weaken, Chill and Blind on the monster, in basis points: every hero's own stat and every such skill, added up. */
export type Ailments = { weaken: number; chill: number; blind: number }
const AILMENTS = ["weaken", "chill", "blind"] as const

const ailmentsOf = (sheets: Stats[], casts: Cast[]): Ailments => {
  const out = { weaken: 0, chill: 0, blind: 0 }
  for (const k of AILMENTS) {
    for (const s of sheets) out[k] += Math.max(0, s[k] ?? 0)
    for (const c of casts) if (c.stat === k && !c.relative) out[k] += c.value
  }
  return out
}

/**
 * What the ailments leave of a monster's damage, as the game works it out: the weakened monster's hits ÷ (1 + Weaken),
 * the chilled one's attack interval × (1 + Chill), the blinded one missing 1 − 1 / (1 + Blind) of them. Past the knee
 * their total is softened, each keeping its share. A boss takes half the Weaken, softened alone, and no Chill or Blind.
 */
export function ailmentCut(a: Ailments, boss: boolean) {
  const knee = C.afflictionKnee
  if (boss) {
    const w = soft(a.weaken * C.bossWeakness, knee) / bps
    return { hit: 1 / (1 + w), rate: 1 }
  }
  const total = a.weaken + a.chill + a.blind
  const k = total > knee ? soft(total, knee) / total : 1
  return {
    hit: 1 / (1 + (a.weaken * k) / bps),
    rate: 1 / ((1 + (a.chill * k) / bps) * (1 + (a.blind * k) / bps)),
  }
}

/** Debuffs raising the damage a monster takes, as opposed to Fury, which is the hero's own. */
const MONSTER_AMPLIFIERS: Stat[] = ["shock", "curse", "expose"]

/** Extra monsters an area skill reaches in an average horde, as the wiki's Party Builder counts them: the targets of
 * its shape for the horde size, capped by class, minus the first. */
export function areaExtra(skill: Skill) {
  if (!skill.area) return 0
  const shape = A.deliveryInFight[skill.id] ?? skill.area
  const points = A.areaTargets[shape]
  if (!points) return 0
  const prefix = skill.id.slice(0, 2)
  const cap =
    A.areaCap.byClass[prefix] ??
    (A.areaCap.hordePrefixes.includes(prefix)
      ? A.areaCap.horde
      : A.areaCap.base)
  const targets = interpolate(points, game.party.hordeSize)
  return Math.max(0, Math.min(cap, targets) - 1) * A.heroArea
}

/** What one slotted skill gives, worked out on its caster: a flat amount, or for a relative skill a share (in basis
 * points) of a stat that each receiver applies to its own sheet. */
export type Cast = {
  stat: Stat
  value: number
  relative: boolean
  /** Party skills reach every hero, and so do debuffs on the monster that every hero then hits. */
  party: boolean
}

/** The casts of a bar, and the healing they give the party each second, Healing Done included. Unlike the wiki's
 * Party Builder, which shows buffs as if always on, timed effects count for the share of the fight they last. */
function castsOf(
  build: Build,
  skills: Skills,
  sheet: Stats,
  damage: Damage,
  treeFree: Damage | null
): { casts: Cast[]; healing: number; debuffs: Debuff[] } {
  const casts: Cast[] = []
  const debuffs: Debuff[] = []
  let healing = 0
  const healDone = 1 + Math.max(-bps, sheet.healPower ?? 0) / bps
  const tree = treeBonus(build.treeNodes, build.classId, build.level)
  for (const id of skills.bar) {
    const skill = skillById.get(id)
    const rank = skills.ranks[id] ?? 0
    if (!skill || rank < 1) continue
    const party =
      skill.target === "party" ||
      (skill.sharedDebuff &&
        (skill.target === "single" || skill.target === "aoe"))
    const isDot = skill.form.verb === "dot"
    let power =
      skillPower(id, skills.ranks) *
      (isDot || skill.effect.stat === "thorns"
        ? spellRate(sheet.castSpeed, sheet.cdr)
        : 1) *
      uptime(skill, sheet.cdr)
    const stat = skill.effect.stat
    const value = skill.effect.base + skill.effect.perLevel * Math.max(1, rank)
    if (
      skill.relative &&
      skill.sharedDebuff &&
      MONSTER_AMPLIFIERS.includes(stat)
    )
      debuffs.push({
        skill: id,
        stat,
        value: value * skillPower(id, skills.ranks),
        uptime: uptime(skill, sheet.cdr),
        fullAt: fullUptimeCdr(skill),
      })
    if (skill.relative) {
      casts.push({ stat, value: value * power, relative: true, party })
      if (stat === "regen" && !skill.selfHeal)
        healing +=
          Math.round(
            (relativeBase(stat, sheet, damage) * value * power) / bps
          ) * healDone
      continue
    }
    // Skills on Bleed, Poison, Burn, Decay, Thorns and Absorption take the tree's bonus to their stat, with the
    // tree's share of the hero's damage taken back out so the tree counts once.
    if (A.treeOnActives.stats.includes(stat)) {
      const treeMult =
        (1 + (tree.pct[stat] ?? 0) / bps) * (tree.more[stat] ?? 1)
      const withTree = skillBaseDamage(skill, damage)
      const share =
        treeFree && withTree > 0
          ? Math.min(1, skillBaseDamage(skill, treeFree) / withTree)
          : 1
      power *= (1 + (treeMult - 1) * A.treeOnActives.scale) * share
    }
    const base = skillBaseDamage(skill, damage)
    let add: number
    if (stat === "regen") {
      const rate = skill.selfHeal ? A.rootSelfHealPerBps : A.rootHealPerBps
      add = Math.round(
        value * power * rate * Math.sqrt(Math.max(A.rootHealMinDamage, base))
      )
    } else {
      const scale =
        stat === "health"
          ? C.lifeScale
          : stat === "absorption"
            ? C.absorptionScale
            : 1
      add = value * scale * power
      if (skill.damageScaled) {
        const f = Math.min(
          A.scaleMax ?? Infinity,
          Math.max(A.scaleMin, base / A.refDamage)
        )
        add = Math.round(add * f)
      }
    }
    if (isDot && !skill.form.permanent && !skill.form.instant) {
      const cd = skill.form.cooldownS
      const real = cooldownMs(cd * 1000, sheet.cdr) / 1000
      const wait = A.dotWaitShare[id] ?? 0
      add = Math.round(
        (add * ((1 - wait) * cd)) / Math.max(real, skill.form.durationS) +
          (add * wait * cd) / real
      )
    }
    // An area hit or damage over time deals its damage again to the other monsters of the horde it reaches.
    if (
      !build.singleTarget &&
      (skill.form.verb === "golpe" || isDot) &&
      A.areaStats.includes(stat)
    )
      add = Math.round(add * (1 + areaExtra(skill)))
    if (stat === "regen" && !skill.selfHeal) healing += add * healDone
    casts.push({ stat, value: add, relative: false, party })
  }
  return { casts, healing, debuffs }
}

/** A receiver's sheet with casts on it: flat amounts added, relative shares of its own stats, the strongest armor
 * break only, amplifiers through their soft cap. */
function applyCasts(sheet: Stats, damage: Damage, casts: Cast[]): Stats {
  const out = { ...sheet }
  for (const c of casts)
    if (!c.relative) out[c.stat] = (out[c.stat] ?? 0) + c.value
  let pen = 0
  let ampBps = 0
  for (const r of casts) {
    if (!r.relative) continue
    if (A.amplifierStats.includes(r.stat)) {
      ampBps += r.value
      continue
    }
    const add = Math.round(
      (relativeBase(r.stat, sheet, damage) * r.value) / bps
    )
    if (r.stat === "penetration") pen = Math.max(pen, add)
    else out[r.stat] = (out[r.stat] ?? 0) + add
  }
  out.penetration += pen
  if (ampBps > 0) {
    const now = amplifier(out)
    const gain =
      amplifierSoft((bps + amplifierSoft(now)) * (1 + ampBps / bps) - bps) - now
    for (const r of casts) {
      if (!r.relative || !A.amplifierStats.includes(r.stat)) continue
      const scale = r.stat === "charges" ? 1 : C.amplifierScale
      out[r.stat] =
        (out[r.stat] ?? 0) + Math.round((gain * (r.value / ampBps)) / scale)
    }
  }
  return out
}

// ---- Monsters ----------------------------------------------------------------------------------------------

/** Armor of a hero of this level counts for 100 / (100 + 12 × level) of its Defense. */
const levelArmor = (level: number) =>
  level <= 0 ? 1 : C.armorConstant / (C.armorConstant + C.armorPerLevel * level)
const accuracyAt = (level: number) =>
  C.armorConstant + C.armorPerLevel * Math.max(0, level)
/** Chance from a rating (Dodge, Block): rating ÷ (rating + 5 × (100 + 12 × level)). */
const ratingChance = (rating: number, level: number) =>
  rating > 0 ? rating / (rating + 5 * accuracyAt(level)) : 0

/** Damage left after a reduction, with Penetration (above 100% it adds damage). */
function penetrated(reduction: number, pen: number) {
  return pen > 1
    ? 1 + reduction * Math.max(0, pen - 1 - C.penExcessK * reduction)
    : 1 - reduction * (1 - pen)
}

type Monster = {
  level: number
  hp: number
  hit: Record<"physical" | Element, number>
  physicalReduction: number
  resist: Record<Element, number>
  evasion: number
}

function interpolate(points: [number, number][], x: number) {
  // A one-point table, such as the Assassin's single-target "unico" shape, is flat.
  if (points.length < 2) return points[0][1]
  const at = Math.max(points[0][0], x)
  let i = 1
  while (i < points.length - 1 && at > points[i][0]) i++
  const [x0, y0] = points[i - 1]
  const [x1, y1] = points[i]
  return y0 + ((y1 - y0) * (at - x0)) / (x1 - x0)
}

/** The life the wiki expects of a hero at this level, before mitigation: the yardstick for survival. */
export function referenceLife(level: number) {
  const m = game.monster
  const life =
    Math.max(1, interpolate(m.refLifePoints, level)) *
    C.lifeScale *
    m.refLifeTimes
  const mitigation = Math.max(
    0,
    Math.min(C.maxMitigation, interpolate(m.refMitigationPoints, level))
  )
  return life / Math.max(0.05, 1 - mitigation)
}

/** The wiki's reference pressure: a hit each second worth a few percent of that life. */
function referenceHit(level: number) {
  const m = game.monster
  const share = Math.max(
    0,
    Math.min(
      1,
      (level - m.bossHitRiseFrom) /
        Math.max(1, m.bossHitFullAt - m.bossHitRiseFrom)
    )
  )
  const from = Math.min(m.bossHitLife, m.bossHitFrom)
  return (from + (m.bossHitLife - from) * share) * referenceLife(level)
}

/** A monster of the stage power the wiki uses for this level, optionally of an elemental biome, hitting once a second. */
function referenceMonster(level: number, element: Element | null): Monster {
  const m = game.monster
  const n = Math.max(1, level)
  const demand = Math.round(
    m.ladder.floor +
      m.ladder.scale *
        Math.pow(n - 1, m.ladder.exponent) *
        Math.min(1, (n - 1) / m.ladder.ramp)
  )
  const raw = referenceHit(n)
  const k = demand * m.armorFactor
  const mitigation =
    k > 0 ? Math.min(C.maxMitigation, k / (k + C.armorConstant)) : 0
  const resist = Math.round(bps * mitigation)
  const split = element ? m.elementSplit : 0
  const hit = {
    physical: Math.max(1, raw * (1 - split)),
    fire: 0,
    ice: 0,
    lightning: 0,
    chaos: 0,
  }
  const res = { fire: resist, ice: resist, lightning: resist, chaos: resist }
  if (element) {
    hit[element] = raw * split
    for (const e of ELEMENTS)
      res[e] =
        e === element
          ? Math.min(bps, resist + m.elementResist)
          : Math.max(0, resist - Math.round(m.elementResist / 3))
  }
  return {
    level: n,
    hp: (m.hpBase + m.hpPerLevel * n) * C.lifeScale,
    hit,
    physicalReduction: mitigation,
    resist: {
      fire: res.fire / bps,
      ice: res.ice / bps,
      lightning: res.lightning / bps,
      chaos: res.chaos / bps,
    },
    evasion: C.evasionRuler * accuracyAt(n),
  }
}

// ---- Damage and survival ------------------------------------------------------------------------------------

export type FightResult = {
  /** The sheet with the bar's skills on it. */
  stats: Stats
  /** Damage per second against a monster of the hero's level. */
  dps: number
  /** Health it takes to go down, counting mitigation and sustain (average over the four elements). */
  survival: number
  /** Health the bar's heals and healing auras give the party each second. */
  healing: number
  /** The hero's curses on the monster, for the whole party. */
  debuffs: Debuff[]
  /** What they add to the damage amplifier over a fight, uptime counted, in basis points. */
  debuff: number
  /** Weaken, Chill and Blind on the monster from the whole party. */
  ailments: Ailments
  /** Guardians hold the front line and take the hits. */
  front: boolean
}

function damagePerSecond(
  build: Build,
  s: Stats,
  monster: Monster,
  front: boolean
) {
  const c = gameClass(build.classId)
  const d = damageSplit(s)
  const critP = Math.max(0, s.critChance) / bps
  const critMult = C.critBaseMult + Math.max(0, s.critDamage) / bps
  const crit = 1 + critP * (critMult - 1)
  const pen = Math.max(0, s.penetration) / bps
  const elemPen = Math.max(0, s.elemPen) / bps
  let hit =
    Math.max(0, d.physical) * crit * penetrated(monster.physicalReduction, pen)
  for (const e of ELEMENTS)
    hit += d[e] * crit * penetrated(monster.resist[e], elemPen)
  const attacks = 1 + Math.max(0, s.haste) / C.hasteScale
  const noMiss = game.classRules.basicNoMiss[c.baseClass] ?? 0
  const evade =
    (monster.evasion / (monster.evasion + C.dodgeK * Math.max(1, s.accuracy))) *
    (1 - Math.min(1, noMiss))
  const basic = hit * (1 - evade) * attacks

  // Bleed, Decay, Burn and Poison tick once a second with the average crit and Haste, against the defense of the biggest.
  const dots = ["bleed", "decay", "burn", "poison"] as const
  const dot = dots.reduce((t, k) => t + Math.max(0, s[k]), 0)
  const biggest = dots.reduce((a, b) => (s[b] > s[a] ? b : a))
  const dotDefense =
    biggest === "burn"
      ? 1 - monster.resist.fire
      : biggest === "decay"
        ? 1 - monster.resist.chaos
        : 1 - monster.physicalReduction
  const dotDps = dot * soft(crit * attacks, C.dotKnee) * dotDefense

  // Shock counts only on the lightning share of the hero's damage. Fury charges come from hits taken, which
  // regular monsters only deal to the front line.
  const total = Math.max(0, d.physical) + ELEMENTS.reduce((t, e) => t + d[e], 0)
  const shock = total > 0 ? (Math.max(0, s.shock) * d.lightning) / total : 0
  const more =
    1 +
    amplifierSoft(amplifier({ ...s, shock, charges: front ? s.charges : 0 })) /
      bps

  // Thorns answer the hits a hero takes, so only a front-line hero deals them.
  const thornsBase = Math.max(0, s.thorns)
  const growing = Math.max(0, s.thornsGrowth ?? 0) / bps
  const thorns = front
    ? thornsBase *
      (1 + growing * Math.log(1 + thornsBase / C.thornsGrowthRef)) *
      crit *
      attacks
    : 0

  return (basic + dotDps) * more + thorns
}

/**
 * What a hero's defences do against a monster of its level: the share of physical damage its Defense takes off, the
 * cap its resistances stop at, its chances to block (half the hit) and to dodge (all of it).
 */
export function defences(build: Build, s: Stats) {
  const armor = s.defense * levelArmor(build.level)
  return {
    physicalCut:
      armor > 0
        ? (C.virtualMitigation * armor) / (armor + C.armorK * C.armorConstant)
        : 0,
    resistCap: Math.min(
      C.maxResistWithNodes,
      C.maxResist + Math.max(0, s.resistMax ?? 0) / bps
    ),
    blockChance: ratingChance(s.block, build.level),
    elemBlockChance: ratingChance(s.elemBlock ?? 0, build.level),
    dodge: Math.min(C.dodgeCap, ratingChance(s.dodge, build.level)),
    dodgeCap: C.dodgeCap,
  }
}

function survival(
  build: Build,
  s: Stats,
  monster: Monster,
  dps: number,
  cut: { hit: number; rate: number }
) {
  const c = gameClass(build.classId)
  const weight = c.mitigationWeight
  const d = defences({ ...build, level: monster.level }, s)
  const armor = s.defense * levelArmor(build.level)
  const physicalCut =
    armor > 0
      ? (C.virtualMitigation * armor) / (armor + C.armorK * C.armorConstant)
      : 0
  const resistCap = d.resistCap
  const resistTaken = (e: Element) => {
    const r = Math.min(resistCap, Math.max(-1, (s[RESIST[e]] ?? 0) / bps))
    return r >= 0 ? 1 - r * weight : 1 - r
  }
  const block = d.blockChance * C.blockReduction
  const elemBlock = d.elemBlockChance * C.blockReduction
  const dodge = d.dodge

  const raw =
    monster.hit.physical + ELEMENTS.reduce((t, e) => t + monster.hit[e], 0)
  const physical =
    monster.hit.physical * cut.hit * (1 - physicalCut * weight) * (1 - block)
  const elemental =
    ELEMENTS.reduce(
      (t, e) => t + monster.hit[e] * cut.hit * resistTaken(e),
      0
    ) *
    (1 - elemBlock)
  const landed = physical + elemental
  const absorbed =
    s.absorption > 0
      ? (landed * (C.absorptionK * landed)) /
        (s.absorption + C.absorptionK * landed)
      : landed
  const taken = Math.max(1, absorbed) * (1 - dodge) * cut.rate

  const effectiveHp = (s.health * raw) / taken
  const sustain = Math.max(0, s.regen) + (Math.max(0, s.lifesteal) / bps) * dps
  return effectiveHp * Math.sqrt(1 + sustain / taken)
}

const geomean = (xs: number[]) =>
  Math.exp(xs.reduce((t, x) => t + Math.log(Math.max(1e-9, x)), 0) / xs.length)

/** Everything about a build that does not depend on its skills, worked out once. */
export type Prepared = {
  build: Build
  sheet: Stats
  damage: Damage
  treeFree: Damage | null
  convert: (s: Stats) => Stats
}

export function prepare(build: Build): Prepared {
  const conversion = accountConversion(physicalConversion(build), build.account)
  const convert = (s: Stats) => {
    const out = { ...s }
    if (conversion) {
      const moved = Math.max(0, out.attack) * conversion.fracao
      out.attack -= moved
      out[conversion.alvo] += moved * conversion.ganho
    }
    return out
  }
  const splitOf = (s: Stats) => damageSplit(convert(s), s.attack)
  const sheet = heroSheet(build)
  return {
    build,
    sheet,
    convert,
    damage: splitOf(sheet),
    treeFree: build.treeNodes.length
      ? splitOf(heroSheet(build, { noTree: true }))
      : null,
  }
}

const monsters = new Map<string, Monster>()
function monsterAt(level: number, element: Element | null) {
  const key = `${level}:${element}`
  let m = monsters.get(key)
  if (!m) monsters.set(key, (m = referenceMonster(level, element)))
  return m
}

function resolve(
  prep: Prepared,
  casts: Cast[],
  healing: number,
  debuffs: Debuff[],
  ailments: Ailments
): FightResult {
  const { build } = prep
  const stats = prep.convert(applyCasts(prep.sheet, prep.damage, casts))
  const front = gameClass(build.classId).role === "guardian"
  const dps = damagePerSecond(build, stats, monsterAt(build.level, null), front)
  const cut = ailmentCut(ailments, !!build.singleTarget)
  const ehp = (e: Element | null) =>
    survival(build, stats, monsterAt(build.level, e), dps, cut)
  return {
    stats,
    dps,
    survival: Math.sqrt(ehp(null) * geomean(ELEMENTS.map(ehp))),
    healing,
    debuffs,
    debuff: debuffs.reduce((t, d) => t + d.value * d.uptime, 0),
    ailments,
    front,
  }
}

const castsFor = (prep: Prepared, skills: Skills) =>
  castsOf(prep.build, skills, prep.sheet, prep.damage, prep.treeFree)

/** One hero alone: its party skills reach only itself. */
export function fightPrepared(prep: Prepared, skills: Skills): FightResult {
  const { casts, healing, debuffs } = castsFor(prep, skills)
  return resolve(prep, casts, healing, debuffs, ailmentsOf([prep.sheet], casts))
}

/**
 * A party fighting together: each hero gets its own casts plus the party skills and monster debuffs of the others,
 * worked out on their caster and applied to its own sheet, as the wiki's Party Builder does.
 */
export function teamFight(preps: Prepared[], skills: Skills[]): FightResult[] {
  const all = preps.map((p, i) => castsFor(p, skills[i]))
  const ailments = ailmentsOf(
    preps.map((p) => p.sheet),
    all.flatMap((o) => o.casts)
  )
  return preps.map((p, i) =>
    resolve(
      p,
      [
        ...all[i].casts,
        ...all.flatMap((o, j) =>
          j === i ? [] : o.casts.filter((c) => c.party)
        ),
      ],
      all[i].healing,
      all[i].debuffs,
      ailments
    )
  )
}

export const fight = (build: Build, skills: Skills) =>
  fightPrepared(prepare(build), skills)

export type Goal = "power" | "damage" | "survival" | "healing" | "debuff"

/** The life a hero brings to its power: all of its survival on the front line; behind it, a fixed reference plus
 * half its survival, since monsters go for the guardians first. */
const lifeOf = (r: FightResult, level: number) =>
  r.front ? r.survival : referenceLife(level) + 0.5 * r.survival

/** Power is √(damage × survival), as the wiki's own hero power: a hero behind the front line counts its survival
 * at half, on top of a fixed reference, since monsters go for the guardians first. */
export function score(r: FightResult, goal: Goal, level: number): number {
  if (goal === "damage") return r.dps
  if (goal === "survival") return r.survival
  // Healing first, the hero's own power only to tell equal heals apart.
  if (goal === "healing") return r.healing + 1e-6 * score(r, "power", level)
  // The curses on the monster first, the hero's own power only to tell equal curses apart.
  if (goal === "debuff") return r.debuff + 1e-9 * score(r, "power", level)
  return Math.sqrt(Math.max(0, r.dps) * lifeOf(r, level))
}

/** What a hero is for in its party: dealing the damage, holding the line, both, or cursing the monster. */
export type Role = "damage" | "survival" | "mixed" | "debuff"

/**
 * A party's score: the damage of its damage and mixed heroes (all heroes if none), times the life of its survival
 * and mixed heroes as √(damage × life). A debuff hero counts through the damage its curses add to the others, its own
 * damage and life left out. Without roles every hero counts by the goal: total damage, average life, or both.
 * Healing counts through the life it gives the others, so the healing goal scores like power.
 */
export function teamScore(
  results: FightResult[],
  goal: Goal,
  levels: number[],
  roles?: Role[]
): number {
  if (roles?.length === results.length) {
    const has = (i: number, ...rs: Role[]) => rs.includes(roles[i])
    const carries = results.filter((_, i) => has(i, "damage", "mixed"))
    const dps = (carries.length ? carries : results).reduce(
      (t, r) => t + Math.max(0, r.dps),
      0
    )
    const tanks = results
      .map((r, i) => ({ r, i }))
      .filter(({ i }) => has(i, "survival", "mixed"))
    if (!tanks.length) return dps
    const life =
      tanks.reduce((t, { r, i }) => t + lifeOf(r, levels[i]), 0) / tanks.length
    return Math.sqrt(dps * life)
  }
  const dps = results.reduce((t, r) => t + Math.max(0, r.dps), 0)
  if (goal === "damage") return dps
  const life =
    results.reduce((t, r, i) => t + lifeOf(r, levels[i]), 0) /
    Math.max(1, results.length)
  if (goal === "survival") return life
  return Math.sqrt(dps * life)
}
