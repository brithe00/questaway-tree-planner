import { game, type Stat, type Stats } from "@/lib/game"
import type { Account } from "@/lib/save"

const A = game.account
const bps = game.combat.bps

/** What the account adds to each hero's sheet: worked out once for a party. */
export type AccountBonus = {
  /** % increased of runes, pets and bestiary, in basis points. */
  pct: Stats
  /** % of the circle's talismans, in basis points. */
  circle: Stats
  /** Element % above the elemental % of each source: it raises Elemental Damage for the hero's main element. */
  elemPct: Stats
  /** Element % above the Attack % of each source: it raises what an infused weapon converts. */
  attackPct: Stats
  /** Flat values, added last. */
  flat: Stats
}

const runeById = new Map(A.runes.map((r) => [r.id, r.effect]))

/** Pets the account owns: bought, or hatched and pinned, or earned by enough kills in an act, as the wiki counts. */
function ownedPets(pets: Account["pets"]) {
  const bought = new Set(pets.bought)
  const held = new Set(pets.held)
  const actKills = (act: number) =>
    (A.actEnemies[act] ?? []).reduce((t, id) => t + (pets.kills[id] ?? 0), 0)
  return A.pets.filter((p) =>
    p.unlock.kind === "purchase"
      ? bought.has(p.id)
      : held.has(p.id) ||
        (p.unlock.kind === "kills" &&
          !!p.unlock.requirements?.length &&
          p.unlock.requirements.every((r) => actKills(r.act) >= r.count))
  )
}

/** Bestiary creatures studied to their last threshold. */
function studied(kills: Account["bestiary"]) {
  const t = A.bestiary.thresholds
  return new Set(
    A.bestiary.creatures
      .filter((c) => {
        const need = c.boss ? t.boss : t.common
        return (kills[c.id] ?? 0) >= need[need.length - 1]
      })
      .map((c) => c.id)
  )
}

const add = (to: Stats, from: Stats) => {
  for (const k in from) to[k] = (to[k] ?? 0) + (from[k] ?? 0)
}

function bestiaryPct(studied: ReadonlySet<string>): Stats {
  const b = A.bestiary
  const scaled = (s: Stats) =>
    Object.fromEntries(
      Object.entries(s).map(([k, v]) => [k, Math.round(v * b.scale)])
    )
  const out: Stats = {}
  const biomes = new Map<number, { total: number; done: number }>()
  let bosses = 0
  let bossesDone = 0
  for (const c of b.creatures) {
    const done = studied.has(c.id)
    if (c.boss) {
      bosses++
      if (done) {
        bossesDone++
        add(out, scaled(b.perBoss))
      }
      continue
    }
    const biome = biomes.get(c.biome) ?? { total: 0, done: 0 }
    biome.total++
    if (done) {
      biome.done++
      add(out, scaled(b.perCreature))
    }
    biomes.set(c.biome, biome)
  }
  let full = 0
  for (const [id, biome] of biomes)
    if (biome.total > 0 && biome.done === biome.total) {
      full++
      add(out, scaled(b.biome[id] ?? {}))
    }
  if (full > 0 && full === biomes.size) add(out, scaled(b.fullBook))
  if (bosses > 0 && bossesDone === bosses) add(out, scaled(b.allBosses))
  return out
}

// An unknown rarity counts as eternal, as on the wiki.
const parts = (part: "talisma" | "menor" | "maior", rarity: string) =>
  A.circle.parts[part] *
  (A.circle.eighths[A.circle.rarities.includes(rarity) ? rarity : "eternal"] ??
    0)

function circlePct(circle: Account["circle"]): Stats {
  const c = A.circle
  const strength = (t: Account["circle"][string]) =>
    parts("talisma", t.rarity) +
    t.minors.reduce((sum, r) => sum + parts("menor", r), 0) +
    (t.major ? parts("maior", t.major) : 0)
  const center = circle[String(c.center)]
  const centerStrength = center ? strength(center) : 0
  const out: Stats = {}
  for (const [pos, stat] of Object.entries(c.talismanStat)) {
    const t = circle[pos]
    const full = c.fullEternal[stat]
    if (!t || !full) continue
    const v = Math.round(
      (full.borda * strength(t) + full.centro * centerStrength) / c.divisor
    )
    if (v) out[stat] = v
  }
  return out
}

/** Element % of each source above its own reference % (Attack or Elemental Damage). */
function elementsAbove(sources: Stats[], reference: Stat): Stats {
  const out: Stats = {}
  for (const s of sources)
    for (const el of game.convertibleElements) {
      const v = (s[el] ?? 0) - Math.max(0, s[reference] ?? 0)
      if (v > 0) out[el] = (out[el] ?? 0) + v
    }
  return out
}

const sheetScale = (stat: Stat, v: number) =>
  stat === "health"
    ? Math.floor(v * game.combat.lifeScale)
    : stat === "regen"
      ? Math.floor(v * game.combat.regenScale)
      : stat === "absorption"
        ? Math.floor(v * game.combat.absorptionScale)
        : v

/** The account's bonus for each hero of a party of this size. */
export function accountBonus(
  account: Account,
  partySize: number
): AccountBonus {
  const runeFlat: Stats = {}
  const runePct: Stats = {}
  for (const id of account.runes) {
    const e = runeById.get(id)
    if (!e) continue
    if (e.kind === "stat") runeFlat[e.stat] = (runeFlat[e.stat] ?? 0) + e.amount
    else if (e.kind === "statSet") add(runeFlat, e.stats)
    else add(runePct, e.stats)
  }
  const pets = ownedPets(account.pets)
  const bestiary = bestiaryPct(studied(account.bestiary))

  const pct: Stats = {}
  for (const p of pets) add(pct, p.bonusPct)
  add(pct, runePct)
  add(pct, bestiary)
  const sources = [runePct, ...pets.map((p) => p.bonusPct), bestiary]

  const shared = new Set(A.sharedStats)
  const raw: Stats = {}
  add(raw, runeFlat)
  for (const p of pets) add(raw, p.bonus)
  const potion = A.potions.find((p) => p.id === account.potion)
  if (potion) add(raw, potion.flat)
  const flat: Stats = {}
  for (const [stat, v] of Object.entries(raw)) {
    if (!v) continue
    const scaled = sheetScale(stat, v)
    flat[stat] = shared.has(stat) ? scaled / Math.max(1, partySize) : scaled
  }

  return {
    pct,
    circle: circlePct(account.circle),
    elemPct: elementsAbove(sources, "elemDamage"),
    attackPct: elementsAbove(sources, "attack"),
    flat,
  }
}

type Conversion = { alvo: Stat; fracao: number; ganho: number }

/** Strongest of the four elements on a sheet. */
function mainElement(s: Stats): Stat {
  const v = (k: Stat) => Math.max(0, s[k] ?? 0)
  const [fire, ice, lightning, chaos] = game.convertibleElements
  if (v(fire) >= v(ice) && v(fire) >= v(lightning) && v(fire) >= v(chaos))
    return fire
  if (v(ice) >= v(lightning) && v(ice) >= v(chaos)) return ice
  return v(lightning) >= v(chaos) ? lightning : chaos
}

/**
 * A hero's sheet with the account on it, in the wiki's order: the % of runes, pets and bestiary; Elemental Damage
 * raised by the main element's extra %; the circle's talismans; then the flat values.
 */
export function withAccount(
  sheet: Stats,
  bonus: AccountBonus,
  conversion: Conversion | null
): Stats {
  const out = { ...sheet }
  for (const [stat, v] of Object.entries(bonus.pct))
    if (v) out[stat] = Math.round((out[stat] ?? 0) * (1 + v / bps))
  if ((sheet.elemDamage ?? 0) > 0) {
    const converted = { ...out }
    if (conversion) {
      const moved = Math.max(0, converted.attack ?? 0) * conversion.fracao
      converted.attack -= moved
      converted[conversion.alvo] =
        (converted[conversion.alvo] ?? 0) + moved * conversion.ganho
    }
    const extra = (bonus.elemPct[mainElement(converted)] ?? 0) / bps
    if (extra > 0)
      out.elemDamage = Math.round(
        sheet.elemDamage * (1 + (bonus.pct.elemDamage ?? 0) / bps + extra)
      )
  }
  const points = new Set(A.pointStats)
  for (const [stat, v] of Object.entries(bonus.circle)) {
    if (!v || stat === "goldFind") continue
    const raised = Math.round((out[stat] ?? 0) * (1 + v / bps))
    out[stat] = points.has(stat)
      ? raised
      : Math.max((out[stat] ?? 0) + v, raised)
  }
  for (const [stat, v] of Object.entries(bonus.flat))
    out[stat] = (out[stat] ?? 0) + v
  return out
}

/** An infused weapon converts more when the account raises its element above Attack. */
export function accountConversion<T extends Conversion>(
  conversion: T | null,
  bonus: AccountBonus | undefined
): T | null {
  if (!conversion || !bonus) return conversion
  const extra = (bonus.attackPct[conversion.alvo] ?? 0) / bps
  if (!(extra > 0)) return conversion
  const attack = Math.max(0, bonus.pct.attack ?? 0) / bps
  return {
    ...conversion,
    ganho: (conversion.ganho * (1 + attack + extra)) / (1 + attack),
  }
}
