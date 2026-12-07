import { LoaderCircle, Network, Undo2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import type { BisSettings, HeroState } from "@/lib/bis"
import type { BisRequest, BisResponse } from "@/lib/bis.worker"
import type { Goal } from "@/lib/fight"
import type { Hero } from "@/lib/save"
import { tree, type NodeId } from "@/lib/tree"
import type { TreeSearch } from "@/lib/tree-search"

const GOAL_TEXT: Record<Goal, string> = {
  damage: "les dégâts",
  power: "la puissance (dégâts × survie)",
  survival: "la survie",
  healing: "les soins",
  debuff: "le debuff (Curse, Expose) sur le monstre",
}

/** What a search aimed at: its goal, or a party's roles. */
const aimOf = (settings: BisSettings) =>
  JSON.stringify([settings.goal, settings.roles])

const sameNodes = (a: readonly NodeId[], b: readonly NodeId[]) =>
  a.length === b.length && new Set([...a, ...b]).size === a.length

const percent = (x: number) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`

/** Notable and keystone names among `ids`, keystones first; the plain nodes as a count. */
function describe(ids: NodeId[]) {
  const nodes = ids.map((id) => tree.nodes.get(id)!).filter(Boolean)
  const keystones = nodes.filter((n) => n.kind === "keystone")
  const notables = nodes.filter((n) => n.kind === "large")
  return {
    keystones: keystones.map((n) => n.name),
    notables: notables.map((n) => n.name),
    small: nodes.length - keystones.length - notables.length,
  }
}

function Changes({
  title,
  ids,
  tone,
}: {
  title: string
  ids: NodeId[]
  tone: string
}) {
  if (!ids.length) return null
  const { keystones, notables, small } = describe(ids)
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">
        {title} ({ids.length})
      </p>
      {keystones.map((name) => (
        <p key={name} className={tone}>
          Keystone {name}
        </p>
      ))}
      {notables.length > 0 && (
        <p className="text-muted-foreground">{notables.join(", ")}</p>
      )}
      {small > 0 && (
        <p className="text-xs text-muted-foreground">
          {small} petit{small > 1 ? "s" : ""} node{small > 1 ? "s" : ""}
        </p>
      )}
    </div>
  )
}

/**
 * Looks for a better passive tree for the BIS goal, the gear and skills kept, and lets the player try it on the
 * hero with a way back to the tree they had.
 */
export function TreePlanner({
  hero,
  team,
  teamIndex,
  settings,
  onUpdateHero,
}: {
  hero: HeroState & Hero
  team: HeroState[] | null
  teamIndex: number
  settings: BisSettings
  onUpdateHero?: (patch: Partial<Hero>) => void
}) {
  const [state, setState] = useState<
    | { status: "idle" }
    | { status: "running" }
    | {
        status: "done"
        search: TreeSearch
        from: NodeId[]
        goal: Goal
        aim: string
      }
    | { status: "error"; message: string }
  >({ status: "idle" })
  const worker = useRef<Worker | null>(null)
  useEffect(() => () => worker.current?.terminate(), [])

  const run = () => {
    worker.current?.terminate()
    worker.current = new Worker(
      new URL("../lib/bis.worker.ts", import.meta.url),
      { type: "module" }
    )
    const from = hero.treeNodes
    const goal = settings.goal
    const aim = aimOf(settings)
    worker.current.onmessage = (e: MessageEvent<BisResponse>) =>
      setState(
        e.data.tree
          ? { status: "done", search: e.data.tree, from, goal, aim }
          : { status: "error", message: e.data.error ?? "Échec du calcul." }
      )
    setState({ status: "running" })
    worker.current.postMessage({
      id: 0,
      kind: "tree",
      hero,
      settings,
      ...(team ? { party: { heroes: team, index: teamIndex } } : {}),
    } satisfies BisRequest)
  }

  const done = state.status === "done" ? state : null
  const applied = done && sameNodes(done.search.nodes, hero.treeNodes)
  const stale =
    done &&
    !applied &&
    (!sameNodes(done.from, hero.treeNodes) || done.aim !== aimOf(settings))
  const gain = done ? done.search.score / done.search.start - 1 : 0
  const removed = done
    ? done.from.filter((id) => !done.search.nodes.includes(id))
    : []
  const added = done
    ? done.search.nodes.filter((id) => !done.from.includes(id))
    : []

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">Arbre de talents</h2>
      <p className="text-sm text-muted-foreground">
        Cherche les points de l'arbre qui font gagner le plus pour{" "}
        {team && settings.roles
          ? "l'équipe, selon les rôles choisis"
          : GOAL_TEXT[settings.goal]}
        , avec l'équipement et la barre de sorts{" "}
        {hero.equipment ? "actuels" : "recommandés"}. Il part de l'arbre du
        héros et le modifie petit à petit : rends des points là où ils
        rapportent le moins, reprends-les là où ils rapportent le plus.
      </p>
      <Button
        variant="outline"
        onClick={run}
        disabled={state.status === "running"}
      >
        {state.status === "running" ? (
          <>
            <LoaderCircle className="animate-spin" /> Recherche…
          </>
        ) : (
          <>
            <Network /> Optimiser l'arbre
          </>
        )}
      </Button>
      {state.status === "error" && (
        <p className="text-sm text-destructive">{state.message}</p>
      )}

      {done && !stale && (
        <div className="flex flex-col gap-3 rounded-md border p-3">
          {added.length === 0 ? (
            <p className="text-sm">
              Rien de mieux trouvé près de cet arbre pour cet objectif.
            </p>
          ) : (
            <>
              <p className="text-sm">
                <span className="font-medium text-emerald-500 tabular-nums">
                  {percent(gain)}
                </span>{" "}
                {team && settings.roles
                  ? "de score d'équipe selon les rôles"
                  : done.goal === "damage"
                    ? "de dégâts"
                    : done.goal === "survival"
                      ? "de survie"
                      : done.goal === "healing" && !team
                        ? "de soins"
                        : done.goal === "debuff" && !team
                          ? "de debuff"
                          : "de puissance"}
                {team && !settings.roles ? " pour l'équipe" : ""}, en changeant{" "}
                {added.length} point{added.length > 1 ? "s" : ""}.
              </p>
              <Changes title="À rendre" ids={removed} tone="text-destructive" />
              <Changes title="À prendre" ids={added} tone="text-emerald-500" />
              <p className="text-xs text-muted-foreground">
                L'outil ne voit que ce qu'il sait calculer : un keystone dont
                l'effet n'est pas modélisé peut partir à tort. Applique pour
                voir l'arbre sur la carte, tu peux revenir en arrière.
              </p>
              {onUpdateHero && !applied && (
                <Button
                  onClick={() =>
                    onUpdateHero({
                      treeNodes: done.search.nodes,
                      treeBackup: hero.treeNodes,
                    })
                  }
                >
                  Appliquer à l'arbre
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {stale && (
        <p className="text-xs text-muted-foreground">
          L'arbre ou l'objectif a changé depuis ce calcul : relance-le.
        </p>
      )}
      {onUpdateHero && hero.treeBackup && (
        <Button
          variant="ghost"
          onClick={() =>
            onUpdateHero({ treeNodes: hero.treeBackup, treeBackup: undefined })
          }
        >
          <Undo2 /> Revenir à l'arbre d'avant
        </Button>
      )}
    </section>
  )
}
