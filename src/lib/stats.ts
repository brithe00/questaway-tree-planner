import { tree, type Colour, type EffectMode, type NodeId, type TreeNode } from "@/lib/tree"

type StatInfo = { label: string; scale: number; group: Colour }

// Scales mirror the wiki's tooltips: some stats are stored at a different unit than the game applies.
const STATS: Record<string, StatInfo> = {
  attack: { label: "Attack", scale: 0.4, group: "attack" },
  melee: { label: "Attack (melee only)", scale: 0.4, group: "attack" },
  ranged: { label: "Attack (ranged only)", scale: 0.4, group: "attack" },
  area: { label: "Attack (area)", scale: 0.4, group: "attack" },
  auraEffect: { label: "Aura effect", scale: 0.4, group: "attack" },
  critChance: { label: "Crit chance", scale: 1, group: "attack" },
  critDmg: { label: "Crit damage", scale: 1, group: "attack" },
  accuracy: { label: "Accuracy", scale: 5, group: "attack" },
  health: { label: "Health", scale: 1, group: "life" },
  regen: { label: "Regeneration", scale: 1, group: "life" },
  heal: { label: "Healing power", scale: 0.25, group: "life" },
  lifesteal: { label: "Lifesteal", scale: 1, group: "life" },
  spellLifesteal: { label: "Lifesteal (spells)", scale: 1, group: "life" },
  defense: { label: "Defense", scale: 1, group: "defence" },
  shield: { label: "Absorption shield", scale: 1, group: "defence" },
  block: { label: "Block", scale: 1, group: "defence" },
  spellBlock: { label: "Block (spells)", scale: 1, group: "defence" },
  evasion: { label: "Dodge", scale: 0.25, group: "defence" },
  spellEvasion: { label: "Dodge (spells)", scale: 0.25, group: "defence" },
  allResist: { label: "All resistances", scale: 1, group: "defence" },
  fireRes: { label: "Fire resistance", scale: 1, group: "defence" },
  coldRes: { label: "Ice resistance", scale: 1, group: "defence" },
  lightRes: { label: "Lightning resistance", scale: 1, group: "defence" },
  chaosResist: { label: "Chaos resistance", scale: 1, group: "defence" },
  thorns: { label: "Thorns", scale: 1, group: "defence" },
  fireDmg: { label: "Fire damage", scale: 0.4, group: "elemental" },
  cold: { label: "Ice damage", scale: 0.4, group: "elemental" },
  lightning: { label: "Lightning damage", scale: 0.4, group: "elemental" },
  elemental: { label: "Elemental damage (all)", scale: 0.4, group: "elemental" },
  elePen: { label: "Elemental penetration", scale: 1, group: "elemental" },
  chaos: { label: "Chaos damage", scale: 0.4, group: "chaos" },
  bleed: { label: "Bleed", scale: 0.25, group: "chaos" },
  decay: { label: "Decay", scale: 0.25, group: "chaos" },
  poison: { label: "Poison", scale: 0.25, group: "chaos" },
  burn: { label: "Burn", scale: 0.25, group: "chaos" },
  dotSpeed: { label: "Damage over time (all)", scale: 0.25, group: "chaos" },
  curse: { label: "Curse", scale: 0.25, group: "chaos" },
  curseEffect: { label: "Curse effect", scale: 0.25, group: "chaos" },
  haste: { label: "Attack speed", scale: 1, group: "pace" },
  castSpeed: { label: "Cast speed", scale: 1, group: "pace" },
  moveSpeed: { label: "Move speed", scale: 1, group: "pace" },
  cdr: { label: "Cooldown reduction", scale: 1, group: "pace" },
  manaRegen: { label: "Cooldown reduction (mana regen)", scale: 0.4, group: "pace" },
  critMult: { label: "Crit damage", scale: 1, group: "attack" },
  charges: { label: "Charges", scale: 1, group: "attack" },
  allResistCap: { label: "Max resistances", scale: 1, group: "defence" },
  chaosResistCap: { label: "Max chaos resistance", scale: 1, group: "defence" },
  defenseCap: { label: "Defense cap", scale: 1, group: "defence" },
  blockCap: { label: "Block cap", scale: 1, group: "defence" },
  spellBlockCap: { label: "Spell block cap", scale: 1, group: "defence" },
  evasionCap: { label: "Dodge cap", scale: 1, group: "defence" },
  spellEvasionCap: { label: "Spell dodge cap", scale: 1, group: "defence" },
  elemBlock: { label: "Elemental block", scale: 1, group: "defence" },
  thornsGrowth: { label: "Thorns growth", scale: 1, group: "defence" },
  chill: { label: "Chill", scale: 1, group: "elemental" },
  blind: { label: "Blind", scale: 1, group: "chaos" },
}

const statInfo = (stat: string): StatInfo =>
  STATS[stat] ?? { label: stat, scale: 1, group: "attack" }

/** Flat values grow with hero level: ×(1 + 0.04 × level). */
const levelFactor = (level: number) => 1 + 0.04 * level

export type StatLine = {
  key: string
  label: string
  mode: EffectMode
  group: Colour
  total: number
  nodes: number
}

export function sumStats(owned: Iterable<NodeId>, level: number): StatLine[] {
  const lines = new Map<string, StatLine>()
  for (const id of owned) {
    const node = tree.nodes.get(id)
    if (!node) continue
    for (const e of node.effects) {
      const info = statInfo(e.stat)
      const key = `${e.stat}:${e.mode}`
      const value = e.value * info.scale * (e.mode === "flat" ? levelFactor(level) : 1)
      const line = lines.get(key) ?? {
        key,
        label: info.label,
        mode: e.mode,
        group: info.group,
        total: 0,
        nodes: 0,
      }
      line.total += value
      line.nodes += 1
      lines.set(key, line)
    }
  }
  return [...lines.values()].sort((a, b) => a.group.localeCompare(b.group) || b.total - a.total)
}

export function formatEffect(stat: string, mode: EffectMode, value: number, level: number) {
  const info = statInfo(stat)
  const v = value * info.scale * (mode === "flat" ? levelFactor(level) : 1)
  return formatLine(info.label, mode, v)
}

export function formatLine(label: string, mode: EffectMode, total: number) {
  const n = Math.round(total * 10) / 10
  const sign = n < 0 ? "−" : "+"
  const abs = Math.abs(n).toLocaleString("fr-FR")
  return mode === "flat" ? `${sign}${abs} ${label}` : `${sign}${abs}% ${mode === "inc" ? "increased " : ""}${label}`
}

export function keystoneLines(node: TreeNode) {
  const k = node.keystone
  if (!k) return { bonuses: [], penalties: [] }
  const line = ([stat, v]: [string, number]) =>
    `${Math.abs(v)}% ${v < 0 ? "less" : "more"} ${statInfo(stat).label}`
  return {
    bonuses: Object.entries(k.more).map(line),
    penalties: Object.entries(k.penalty).map(line),
  }
}
