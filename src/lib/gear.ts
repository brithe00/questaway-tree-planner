import {
  emptyStats,
  game,
  gameClass,
  gemById,
  rarityById,
  type Element,
  type GemCategory,
  type ItemBase,
  type Rarity,
  type Runeword,
  type Slot,
  type Stat,
  type Stats,
} from "@/lib/game"

/** One piece of gear. Nothing on an item is random: its base, rarity and level fix its affixes. */
export type Item = {
  base: string
  rarity: string
  itemLevel: number
  enhancement: number
  /** Gem ids ("ruby", "ruby_t3"...) per socket, null for an empty one. */
  gems: (string | null)[]
  /** A stat added at the Enchant station, worth 10% of the item's full affix per scroll tier. A save stores its
   * value; a recommendation computes it from the tier. */
  enchant: { stat: Stat; tier: number; value?: number } | null
  /** Weapon only, in place of an enchant: part of the physical damage becomes this element. */
  infusion: { element: Element; tier: number } | null
  /** Affixes as a save stores them. Without them, the item has its base's first affixes for its rarity. */
  affixes?: { stat: Stat; value: number }[]
  /** The stat a scroll forged onto the item: its last affix of that stat. */
  forged?: Stat
  /** How many enhancement milestones the player awakened, when the save says. */
  awakened?: number
}

export type Equipment = Partial<Record<Slot, Item>>

export const SLOTS = game.items.slots
export const JEWELRY_SLOTS: Slot[] = [
  "necklace",
  "earrings",
  "earrings2",
  "bracelet",
  "ring1",
  "ring2",
]

/** The bases' slot name for an equip slot: both ring slots take rings, both earring slots earrings. */
export const baseSlot = (slot: Slot) =>
  slot === "ring1" || slot === "ring2"
    ? "ring"
    : slot === "earrings2"
      ? "earrings"
      : slot

const realBases = game.items.bases.filter((b) => !b.alias)
const baseById = new Map(game.items.bases.map((b) => [b.id, b]))

export function itemBase(id: string): ItemBase {
  const b = baseById.get(id)
  if (!b) throw new Error(`base d'objet inconnue : ${id}`)
  return b
}

export function rarity(id: string): Rarity {
  const r = rarityById.get(id)
  if (!r) throw new Error(`rareté inconnue : ${id}`)
  return r
}

/** Every base a class can wear in a slot: its own weapon and offhand, its armor weight, any jewelry. */
export function basesFor(classId: string, slot: Slot): ItemBase[] {
  const c = gameClass(classId)
  const s = baseSlot(slot)
  return realBases.filter(
    (b) =>
      b.slot === s &&
      (slot === "weapon" || slot === "offhand"
        ? b.classId === c.baseClass
        : b.weight === null || b.weight === c.armorWeight)
  )
}

/** The band an item of this hero level drops at: 1, 10, 20... 100, never above the hero's level. */
export const itemLevelFor = (heroLevel: number) =>
  game.items.itemLevels.filter((l) => l <= Math.max(1, heroLevel)).at(-1) ?? 1

/** What the item stores for an affix: floor((base + per level × item level) × the rarity's value multiplier). */
export function affixValue(stat: Stat, itemLevel: number, rarityId: string) {
  const r = game.items.affixRanges[stat]
  return r
    ? Math.floor((r.base + r.perLevel * itemLevel) * rarity(rarityId).statMult)
    : 0
}

/** An item gets the first affixes of its base's list, as many as its rarity allows. */
export function itemAffixes(
  baseId: string,
  rarityId: string,
  itemLevel: number
) {
  const n = Math.min(
    rarity(rarityId).affixCount,
    itemBase(baseId).affixes.length
  )
  return itemBase(baseId)
    .affixes.slice(0, n)
    .map((stat) => ({ stat, value: affixValue(stat, itemLevel, rarityId) }))
}

const lineScale = (stat: Stat) => game.items.lineScale[stat] ?? 1
const enhanceMult = (item: Item) =>
  1 + rarity(item.rarity).enhanceStep * item.enhancement

/** Milestones +3, +6 and +9 each add to one affix, in order, once reached and awakened. */
function milestoneBonus(item: Item, index: number) {
  const { milestones, milestoneBonus, awakenAt } = game.items.enhancement
  const reached = awakenAt.filter((l) => l <= item.enhancement).length
  const awake = Math.max(
    0,
    Math.min(reached, Math.floor(item.awakened ?? reached))
  )
  const step = milestones[index]
  if (step === undefined || item.enhancement < step) return 0
  const at = awakenAt.indexOf(step)
  return at < 0 || at < awake ? milestoneBonus : 0
}

const affixScale = (stat: Stat, rarityId: string, scroll: boolean) => {
  const s = game.items.affixScale
  if (rarityId === "primordial") return s.primordial[stat] ?? 1
  return scroll ? (s.scroll[stat] ?? 1) : 1
}

/** What the hero gets from each affix: × rarity scale × (enhancement + milestone) × the stat's line scale, rounded
 * down. */
export function affixLines(item: Item): [Stat, number][] {
  const scale = rarity(item.rarity).statScale
  const affixes =
    item.affixes ?? itemAffixes(item.base, item.rarity, item.itemLevel)
  const forged = item.forged
    ? affixes.findLastIndex((a) => a.stat === item.forged)
    : -1
  return affixes.map(({ stat, value }, i) => [
    stat,
    Math.floor(
      value *
        scale *
        (enhanceMult(item) + milestoneBonus(item, i)) *
        lineScale(stat) *
        affixScale(stat, item.rarity, i === forged)
    ),
  ])
}

export function enchantLine(item: Item): [Stat, number] | null {
  if (!item.enchant) return null
  const { stat, tier } = item.enchant
  const value =
    item.enchant.value ??
    Math.max(
      1,
      Math.floor(
        affixValue(stat, item.itemLevel, item.rarity) *
          game.items.enchant.perTier *
          tier
      )
    )
  return [stat, Math.floor(value * enhanceMult(item) * lineScale(stat))]
}

/** Stats with a scroll: every affix but Max Resistance and Growing Thorns. */
const SCROLL_STATS = Object.keys(game.items.affixRanges).filter(
  (s) => s !== "resistMax" && s !== "thornsGrowth"
)

/** The stats a stat scroll can put on this piece as its enchant. The Enchant station refuses Accuracy on a
 * caster piece: light armor, or the weapon or offhand of a caster class. */
export function enchantChoices(classId: string, slot: Slot): Stat[] {
  const c = gameClass(classId)
  const casterPiece =
    slot === "weapon" || slot === "offhand"
      ? c.caster
      : !JEWELRY_SLOTS.includes(slot) && c.armorWeight === "light"
  return SCROLL_STATS.filter((s) => !(casterPiece && s === "accuracy"))
}

export const socketCount = (slot: Slot, rarityId: string) =>
  rarity(rarityId).sockets[slot] ?? 0
export const gemCategory = (slot: Slot): GemCategory =>
  game.items.gemCategory[slot]

/** A runeword needs every socket filled, exactly its number of gems, its item type and its gems in order. */
export function runewordOf(
  slot: Slot,
  gems: (string | null)[]
): { runeword: Runeword; tier: number } | null {
  if (!gems.length || gems.some((g) => g === null)) return null
  const set = gems.map((g) => gemById.get(g!)!)
  const category = gemCategory(slot)
  const rw = game.items.runewords.find(
    (r) =>
      r.category === category &&
      r.gems.length === set.length &&
      r.gems.every((g, i) => g === set[i].base)
  )
  return rw ? { runeword: rw, tier: Math.min(...set.map((g) => g.tier)) } : null
}

const half = (x: number) => Math.round(x * 2) / 2

/** Gems and runeword of an item, before the rarity scale. */
export function gemStats(slot: Slot, item: Item): Stats {
  const out: Stats = {}
  const add = (s: Stats) => {
    for (const [k, v] of Object.entries(s)) out[k] = (out[k] ?? 0) + v
  }
  const category = gemCategory(slot)
  for (const id of item.gems) if (id) add(gemById.get(id)!.bonus[category])
  const rw = runewordOf(slot, item.gems)
  if (rw) {
    const mult = game.items.runewordTierMult[rw.tier - 1] ?? 1
    add(
      Object.fromEntries(
        Object.entries(rw.runeword.bonus).map(([k, v]) => [k, half(v * mult)])
      )
    )
  }
  return out
}

/** Whether this version of the game data knows everything on the item. A save from a newer or older game may not. */
export function knownItem(item: Item) {
  return (
    baseById.has(item.base) &&
    rarityById.has(item.rarity) &&
    item.gems.every((g) => g === null || gemById.has(g)) &&
    [...(item.affixes ?? []), ...(item.enchant ? [item.enchant] : [])].every(
      (a) => a.stat in game.items.affixRanges
    )
  )
}

/** Everything the equipment adds to the hero sheet, in the game's units. Items the data does not know are left out. */
export function gearStats(equipment: Equipment): Stats {
  const out = emptyStats()
  for (const slot of SLOTS) {
    const item = equipment[slot]
    if (!item || !knownItem(item)) continue
    for (const [stat, v] of affixLines(item)) out[stat] += v
    const enchant = enchantLine(item)
    if (enchant) out[enchant[0]] += enchant[1]
    const gemScale = game.items.gemScale * rarity(item.rarity).statScale
    for (const [stat, v] of Object.entries(gemStats(slot, item)))
      out[stat] = (out[stat] ?? 0) + v * gemScale
  }
  return out
}

/** Share of physical damage an infused weapon turns into its element. */
export function infusionShare(item: Item | undefined) {
  if (!item?.infusion) return 0
  const tier = Math.max(
    1,
    Math.min(game.items.scrollFactor.length, item.infusion.tier)
  )
  return Math.max(
    0,
    Math.min(1, game.items.infusion.share * game.items.scrollFactor[tier - 1])
  )
}
