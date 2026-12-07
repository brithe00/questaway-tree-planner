import type { Stat } from "@/lib/game"

/** Stat names as the game shows them. */
const LABEL: Record<Stat, string> = {
  attack: "Attack",
  haste: "Haste",
  castSpeed: "Cast Speed",
  cdr: "Cooldown",
  critChance: "Crit Chance",
  critDamage: "Crit Damage",
  accuracy: "Accuracy",
  fireDamage: "Fire Damage",
  iceDamage: "Ice Damage",
  lightningDamage: "Lightning Damage",
  chaosDamage: "Chaos Damage",
  elemDamage: "Elemental Damage",
  health: "Health",
  defense: "Defense",
  dodge: "Dodge",
  block: "Block",
  elemBlock: "Elemental Block",
  absorption: "Absorption",
  fireResist: "Fire Resist",
  iceResist: "Ice Resist",
  lightningResist: "Lightning Resist",
  chaosResist: "Chaos Resist",
  resistMax: "Max Resistance",
  regen: "Regen",
  lifesteal: "Lifesteal",
  bleed: "Bleed",
  decay: "Decay",
  charges: "Fury",
  shock: "Shock",
  curse: "Curse",
  thorns: "Thorns",
  thornsGrowth: "Growing Thorns",
  burn: "Burn",
  poison: "Poison",
  chill: "Chill",
  weaken: "Weaken",
  blind: "Blind",
  expose: "Expose",
  penetration: "Penetration",
  elemPen: "Elemental Penetration",
  moveSpeed: "Move Speed",
  goldFind: "Gold Find",
  healPower: "Healing Done",
  healReceived: "Healing Received",
}

/** Game units per 1% shown: most percentages are stored ×100, Cast Speed and Cooldown ×200, Move Speed ×60. */
const PER_PERCENT: Record<Stat, number> = {
  castSpeed: 200,
  cdr: 200,
  moveSpeed: 60,
  haste: 100,
  critChance: 100,
  critDamage: 100,
  fireResist: 100,
  iceResist: 100,
  lightningResist: 100,
  chaosResist: 100,
  resistMax: 100,
  lifesteal: 100,
  charges: 100,
  shock: 100,
  curse: 100,
  chill: 100,
  weaken: 100,
  blind: 100,
  expose: 100,
  penetration: 100,
  elemPen: 100,
  goldFind: 100,
  healPower: 100,
  healReceived: 100,
  thornsGrowth: 100,
}

/** The hero sheet shows Health ×10, Regen ×1.5 and Absorption ×5 of what items store. */
const SHEET_SCALE: Record<Stat, number> = {
  health: 10,
  regen: 1.5,
  absorption: 5,
}

export const statLabel = (stat: Stat) => LABEL[stat] ?? stat

const number = (v: number, digits = 0) =>
  v.toLocaleString("fr-FR", { maximumFractionDigits: digits })

/** A value as the game shows it. `raw` values are an item's own, before the sheet's ×10, ×1.5 and ×5. */
export function formatStat(stat: Stat, value: number, raw = false) {
  const per = PER_PERCENT[stat]
  if (per) return `+${number(value / per, 2)}% ${statLabel(stat)}`
  const v = raw ? value * (SHEET_SCALE[stat] ?? 1) : value
  return `+${number(v, v < 10 ? 1 : 0)} ${statLabel(stat)}`
}

/** Big numbers in a few characters: 1 234, 12,3 k, 4,5 M. */
export function compact(v: number) {
  return v.toLocaleString("fr-FR", {
    notation: "compact",
    maximumFractionDigits: 1,
  })
}

/** The sections and order of the game's attribute screen; any other stat the tree gives goes last. */
export const STAT_SECTIONS: { title: string; stats: Stat[] }[] = [
  {
    title: "Attack",
    stats: [
      "attack",
      "haste",
      "castSpeed",
      "cdr",
      "critChance",
      "critDamage",
      "accuracy",
      "fireDamage",
      "iceDamage",
      "lightningDamage",
      "chaosDamage",
      "elemDamage",
      "penetration",
      "elemPen",
    ],
  },
  {
    title: "Defence",
    stats: [
      "defense",
      "dodge",
      "block",
      "elemBlock",
      "absorption",
      "fireResist",
      "iceResist",
      "lightningResist",
      "chaosResist",
      "resistMax",
      "thorns",
      "thornsGrowth",
    ],
  },
  {
    title: "Health",
    stats: ["health", "regen", "lifesteal", "healPower", "healReceived"],
  },
  {
    title: "Effects",
    stats: [
      "bleed",
      "poison",
      "burn",
      "decay",
      "curse",
      "shock",
      "chill",
      "weaken",
      "blind",
      "expose",
      "charges",
    ],
  },
  { title: "Other", stats: ["moveSpeed", "goldFind"] },
]

/** A sheet value alone, as the game shows it beside the stat's name: "87,4 %" or "12 480". */
export function statValue(stat: Stat, value: number) {
  const per = PER_PERCENT[stat]
  if (per) return `${number(value / per, 2)} %`
  return number(value, Math.abs(value) < 10 ? 1 : 0)
}

/** Game units per 1% of a percentage stat, or undefined for a plain number. */
export const perPercent = (stat: Stat): number | undefined => PER_PERCENT[stat]
