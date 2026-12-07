import { useMemo } from "react"

import { game, type Stat } from "@/lib/game"
import { treeBonus } from "@/lib/sheet"
import type { NodeId } from "@/lib/tree"
import { formatStat, statLabel } from "@/lib/units"

const bps = game.combat.bps

/** The sections and order of the game's attribute screen; any other stat the tree gives goes last. */
const SECTIONS: { title: string; stats: Stat[] }[] = [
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

const percent = (x: number) =>
  `${x < 0 ? "−" : "+"}${Math.abs(Math.round(x * 1000) / 10).toLocaleString("fr-FR")}%`

type Line = { stat: Stat; value: string; penalty: string | null }

/**
 * What the tree gives a hero, as the game's attribute screen shows it: flat values first, after every % and
 * multiplier of their stat; then the % with the keystones' "more" folded in, except a "less", which shows apart.
 */
function lines(nodes: NodeId[], classId: string, level: number): Line[] {
  const { flat, pct, more } = treeBonus(nodes, classId, level)
  const stats = new Set([
    ...Object.keys(flat),
    ...Object.keys(pct),
    ...Object.keys(more),
  ])
  const out: Line[] = []
  for (const stat of stats) {
    const m = more[stat] ?? 1
    const increased = 1 + (pct[stat] ?? 0) / bps
    const penalty = m < 1 ? percent(m - 1) : null
    const shown = m < 1 ? increased : increased * m
    if (flat[stat])
      out.push({
        stat,
        value: formatStat(stat, flat[stat] * increased * m, true),
        penalty: shown === 1 ? penalty : null,
      })
    if (shown !== 1)
      out.push({
        stat,
        value: `${percent(shown - 1)} ${statLabel(stat)}`,
        penalty,
      })
    else if (penalty && !flat[stat])
      out.push({ stat, value: statLabel(stat), penalty })
  }
  return out
}

export function TreeTotals({
  nodes,
  classId,
  level,
}: {
  nodes: NodeId[]
  classId: string
  level: number
}) {
  const result = useMemo(() => {
    try {
      return {
        lines: lines(nodes, classId, level),
        conversions: treeBonus(nodes, classId, level).conversions,
      }
    } catch {
      return null
    }
  }, [nodes, classId, level])
  if (!result) return null

  const placed = new Set(SECTIONS.flatMap((s) => s.stats))
  const sections = [
    ...SECTIONS,
    {
      title: "Autres",
      stats: [...new Set(result.lines.map((l) => l.stat))].filter(
        (s) => !placed.has(s)
      ),
    },
  ]
  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => {
        const shown = section.stats.flatMap((stat) =>
          result.lines.filter((l) => l.stat === stat)
        )
        const conversions = section.title === "Attack" ? result.conversions : []
        if (!shown.length && !conversions.length) return null
        return (
          <div key={section.title} className="flex flex-col gap-1">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {section.title}
            </h3>
            {shown.map((l, i) => (
              <div
                key={`${l.stat}${i}`}
                className="flex justify-between gap-2 text-sm"
              >
                <span>{l.value}</span>
                {l.penalty && (
                  <span className="text-destructive tabular-nums">
                    {l.penalty}
                  </span>
                )}
              </div>
            ))}
            {conversions.map((c) => (
              <p key={c.alvo} className="text-sm">
                {Math.round(c.fracao * 100)}%{" "}
                {c.doFisico
                  ? "of your physical damage"
                  : "of your other elemental damage (not chaos)"}{" "}
                becomes {statLabel(c.alvo)}, and uses its bonuses.
              </p>
            ))}
          </div>
        )
      })}
    </div>
  )
}
