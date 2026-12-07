import { defences } from "@/lib/fight"
import { game, type Stat, type Stats } from "@/lib/game"
import type { Build } from "@/lib/sheet"
import { perPercent, STAT_SECTIONS, statLabel, statValue } from "@/lib/units"

const bps = game.combat.bps
const RESISTS: Stat[] = [
  "fireResist",
  "iceResist",
  "lightningResist",
  "chaosResist",
]
// The game counts Haste and Cast Speed from a base of 100%.
const BASE: Partial<Record<Stat, number>> = { haste: 100, castSpeed: 100 }

const pct = (x: number) =>
  `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`

/** What a value does in a fight, when the number alone does not say: a cap, a chance against a monster. */
function note(stat: Stat, v: number, d: ReturnType<typeof defences>) {
  if (RESISTS.includes(stat) && v < 0)
    return `négative : dégâts de cet élément ×${(1 - Math.max(-1, v / bps)).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`
  if (RESISTS.includes(stat))
    return v / bps > d.resistCap
      ? `plafond ${pct(d.resistCap)}, le reste ne sert pas`
      : `plafond ${pct(d.resistCap)}`
  if (stat === "dodge")
    return d.dodge >= d.dodgeCap
      ? `${pct(d.dodge)} d'esquive, au plafond`
      : `${pct(d.dodge)} d'esquive`
  if (stat === "block") return `${pct(d.blockChance)} de bloquer la moitié`
  if (stat === "elemBlock")
    return `${pct(d.elemBlockChance)} de bloquer la moitié`
  if (stat === "defense") return `−${pct(d.physicalCut)} de dégâts physiques`
  return null
}

/** Fury, Shock, Curse and Expose add up to one "more damage" bonus, Shock, Curse and Expose counting at 75%; past
 * the knee it grows ever slower. There is no hard cap. */
function amplifierNote(s: Stats) {
  const C = game.combat
  const total =
    Math.max(0, s.charges ?? 0) +
    C.amplifierScale *
      (Math.max(0, s.shock ?? 0) +
        Math.max(0, s.curse ?? 0) +
        Math.max(0, s.expose ?? 0))
  if (!total) return null
  const knee = C.amplifierKnee
  return `Fury, Shock, Curse et Expose font ensemble ${pct(total / bps)} de dégâts en plus (Shock, Curse et Expose comptent à ${Math.round(C.amplifierScale * 100)} %). Pas de plafond : au-delà de ${pct(knee / bps)}, chaque point rapporte de moins en moins${total > knee ? " (c'est le cas ici)" : ` (il reste ${pct((knee - total) / bps)} avant)`}.`
}

/**
 * A hero's whole sheet in the order of the game's attribute screen, with its auras and active skills as the fight
 * counts them, and what the defences come to against a monster of its level.
 */
export function StatSheet({ build, stats }: { build: Build; stats: Stats }) {
  const d = defences(build, stats)
  const placed = new Set(STAT_SECTIONS.flatMap((s) => s.stats))
  const rest = Object.keys(stats).filter(
    (k) => !placed.has(k) && perPercent(k) !== undefined && stats[k]
  )
  return (
    <div className="flex flex-col gap-3">
      {[...STAT_SECTIONS, { title: "Autres", stats: rest }].map((section) => {
        const lines = section.stats.filter((k) => (stats[k] ?? 0) !== 0)
        if (!lines.length) return null
        const amp = lines.some((k) =>
          ["charges", "shock", "curse", "expose"].includes(k)
        )
          ? amplifierNote(stats)
          : null
        return (
          <div key={section.title} className="flex flex-col gap-1">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {section.title}
            </h3>
            {lines.map((k) => {
              const per = perPercent(k)
              const v = stats[k] + (BASE[k] ?? 0) * (per ?? 0)
              const hint = note(k, stats[k], d)
              return (
                <div key={k} className="flex flex-col">
                  <div className="flex justify-between gap-2 text-sm">
                    <span>{statLabel(k)}</span>
                    <span className="tabular-nums">{statValue(k, v)}</span>
                  </div>
                  {hint && (
                    <p className="text-right text-xs text-muted-foreground">
                      {hint}
                    </p>
                  )}
                </div>
              )
            })}
            {amp && <p className="text-xs text-muted-foreground">{amp}</p>}
          </div>
        )
      })}
    </div>
  )
}
