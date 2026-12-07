import { createFileRoute } from "@tanstack/react-router"
import { FileJson, Plus, TriangleAlert } from "lucide-react"
import { lazy, Suspense, useEffect, useMemo, useReducer, useState } from "react"

import { HeroPanel, MAX_LEVEL } from "@/components/hero-panel"
import { NodeCard, type NodeAction } from "@/components/node-card"
import { ProfileBar } from "@/components/profile-bar"
import { TreeMap } from "@/components/tree-map"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CLASSES } from "@/lib/classes"
import {
  exportProfile,
  freeName,
  libraryReducer,
  loadLibrary,
  storeLibrary,
} from "@/lib/library"
import { applyPlan, describePlan, planFor } from "@/lib/plan"
import { parseSave, type Hero } from "@/lib/save"
import { tree, unreachable, type NodeId } from "@/lib/tree"

export const Route = createFileRoute("/")({
  validateSearch: (search): { hero?: number } => {
    const hero = Number(search.hero)
    return Number.isInteger(hero) && hero >= 0 ? { hero } : {}
  },
  component: TreePage,
})

// The BIS tab brings the game data (gear, gems, skills) with it, so it loads when first opened.
const BisPanel = lazy(() =>
  import("@/components/bis-panel").then((m) => ({ default: m.BisPanel }))
)

const blankHero = (): Hero => ({
  classId: CLASSES[0].id,
  level: MAX_LEVEL,
  treeNodes: [],
})

function TreePage() {
  const { hero: heroParam = 0 } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [library, dispatch] = useReducer(libraryReducer, undefined, loadLibrary)
  const [error, setError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<NodeId | null>(null)
  const [selected, setSelected] = useState<NodeId | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => storeLibrary(library), [library])

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [expanded])

  const profile =
    library.profiles.find((p) => p.id === library.activeId) ?? null
  const heroIndex = profile?.heroes[heroParam] ? heroParam : 0
  const hero = profile?.heroes[heroIndex] ?? null
  const owned = useMemo(() => new Set(hero?.treeNodes ?? []), [hero])
  const broken = useMemo(() => new Set(unreachable(owned)), [owned])
  const points = (hero?.level ?? 0) - owned.size

  const resetView = () => {
    setSelected(null)
    setError(null)
    navigate({ search: {} })
  }

  const updateHero = (patch: Partial<Hero>) => {
    if (profile)
      dispatch({ type: "updateHero", id: profile.id, index: heroIndex, patch })
  }

  const run = (id: NodeId) => {
    const next = applyPlan(owned, planFor(owned, points, id), id)
    if (next) updateHero({ treeNodes: next })
  }

  const importFile = async (file: File) => {
    try {
      dispatch({
        type: "add",
        profile: parseSave(await file.text(), file.name),
      })
      resetView()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const newProfile = () => {
    dispatch({
      type: "add",
      profile: {
        name: freeName(library, "Profil"),
        heroes: [blankHero()],
        unknownNodes: [],
      },
    })
    resetView()
  }

  // A mouse hovers to preview and clicks to act; a finger taps to open the card, which holds the button.
  const onActivate = (id: NodeId | null, pointerType: string) => {
    if (id === null || !hero) return setSelected(id)
    if (pointerType === "mouse") {
      setSelected(id)
      run(id)
    } else {
      setSelected(id === selected ? null : id)
    }
  }

  const focus = hovered ?? selected
  const focusNode = focus !== null ? tree.nodes.get(focus) : undefined
  const plan = hero && focus !== null ? planFor(owned, points, focus) : null
  const planText = plan ? describePlan(plan) : null
  const action: NodeAction | null =
    plan && planText && hovered === null && focus !== null
      ? {
          label: planText.action,
          disabled: plan.kind === "take" && !plan.affordable,
          run: () => run(focus),
        }
      : null

  return (
    <div
      className="flex h-svh flex-col bg-background text-foreground"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const file = e.dataTransfer.files[0]
        if (file) void importFile(file)
      }}
    >
      <header className="flex items-center gap-2 border-b px-3 py-2 sm:px-4">
        <h1 className="flex shrink-0 items-center gap-2 font-heading font-medium">
          <img src="/favicon.svg" alt="" className="size-7" />
          <span>
            <span className="hidden xl:inline">QuestAway </span>Tree Planner
          </span>
        </h1>
        <ProfileBar
          library={library}
          active={profile}
          onSelect={(id) => {
            dispatch({ type: "select", id })
            resetView()
          }}
          onNew={newProfile}
          onImport={(file) => void importFile(file)}
          onDuplicate={(id) => {
            dispatch({ type: "duplicate", id })
            resetView()
          }}
          onExport={exportProfile}
          onRemove={(id) => {
            dispatch({ type: "remove", id })
            resetView()
          }}
        />
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main
          className={
            expanded
              ? "fixed inset-0 z-40 bg-[radial-gradient(ellipse_at_center,#1b1530_0%,#07060c_70%)]"
              : "relative h-[58svh] shrink-0 bg-[radial-gradient(ellipse_at_center,#1b1530_0%,#07060c_70%)] lg:h-auto lg:min-w-0 lg:flex-1"
          }
        >
          <TreeMap
            owned={owned}
            broken={broken}
            preview={plan?.kind === "take" ? plan.path : []}
            selected={selected}
            onHover={setHovered}
            onActivate={onActivate}
            expanded={expanded}
            onToggleExpanded={() => setExpanded((v) => !v)}
          />
          {focusNode && (
            <div
              className={`absolute inset-x-2 bottom-2 max-sm:right-14 sm:inset-x-auto sm:top-3 sm:bottom-auto sm:left-3 ${action ? "" : "pointer-events-none"}`}
            >
              <NodeCard
                node={focusNode}
                owned={focus === tree.start || owned.has(focusNode.id)}
                level={hero?.level ?? 1}
                hint={planText?.hint ?? null}
                action={action}
              />
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-3 hidden text-xs text-white/50 lg:block">
            Clic : prendre ou rendre · glisser ou défiler : se déplacer · Ctrl/⌘
            + molette ou pincer : zoomer
          </p>
        </main>

        <aside className="flex min-h-0 flex-1 flex-col border-t lg:w-96 lg:flex-none lg:border-t-0 lg:border-l">
          {error && (
            <div className="m-3 flex gap-2 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
              <TriangleAlert className="size-4 shrink-0" /> {error}
            </div>
          )}
          {profile && hero ? (
            <Tabs defaultValue="tree" className="min-h-0 flex-1 gap-0">
              <TabsList className="mx-3 mt-3 w-auto">
                <TabsTrigger value="tree">Arbre et stats</TabsTrigger>
                <TabsTrigger value="bis">BIS</TabsTrigger>
              </TabsList>
              <TabsContent value="tree" className="min-h-0">
                <ScrollArea className="h-full">
                  <HeroPanel
                    profile={profile}
                    heroIndex={heroIndex}
                    owned={owned}
                    broken={broken}
                    onRename={(name) =>
                      dispatch({ type: "rename", id: profile.id, name })
                    }
                    onPickHero={(hero) => {
                      setSelected(null)
                      navigate({ search: { hero } })
                    }}
                    onAddHero={() => {
                      dispatch({
                        type: "addHero",
                        id: profile.id,
                        hero: blankHero(),
                      })
                      navigate({ search: { hero: profile.heroes.length } })
                    }}
                    onRemoveHero={(index) => {
                      dispatch({ type: "removeHero", id: profile.id, index })
                      navigate({ search: {} })
                    }}
                    onUpdateHero={updateHero}
                    onFocusNode={setSelected}
                  />
                </ScrollArea>
              </TabsContent>
              <TabsContent value="bis" className="min-h-0">
                <ScrollArea className="h-full">
                  <Suspense
                    fallback={
                      <p className="p-4 text-sm text-muted-foreground">
                        Chargement des données du jeu…
                      </p>
                    }
                  >
                    <BisPanel
                      key={`${profile?.id}-${heroIndex}`}
                      hero={hero}
                      party={profile?.heroes.filter((h) => !h.bench)}
                      inventory={profile?.inventory}
                      gems={profile?.gems}
                      account={profile?.account}
                      onUpdateHero={updateHero}
                      onSetRole={(h, role) => {
                        const index = profile?.heroes.indexOf(h) ?? -1
                        if (profile && index >= 0)
                          dispatch({
                            type: "updateHero",
                            id: profile.id,
                            index,
                            patch: { role },
                          })
                      }}
                    />
                  </Suspense>
                </ScrollArea>
              </TabsContent>
            </Tabs>
          ) : (
            <ScrollArea className="min-h-0 flex-1">
              <EmptyState onNew={newProfile} />
            </ScrollArea>
          )}
          <footer className="border-t px-4 py-2 text-xs text-muted-foreground">
            Outil de fan non officiel, sans lien avec ART X GAMES. Données de
            l'arbre :{" "}
            <a
              href="https://questaway.wiki/passive-tree"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              questaway.wiki
            </a>
            .
          </footer>
        </aside>
      </div>
    </div>
  )
}

function EmptyState({ onNew }: { onNew: () => void }) {
  return (
    <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground">
      <p className="text-foreground">Aucun profil.</p>
      <Button variant="outline" className="self-start" onClick={onNew}>
        <Plus /> Nouveau profil vide
      </Button>
      <p>
        Un profil vide donne un héros niveau 100 et un arbre vierge pour tester
        des chemins. Tes profils restent dans ce navigateur.
      </p>
      <p className="flex items-center gap-1 text-foreground">
        <FileJson className="size-4" /> Ou importe un JSON
      </p>
      <p>
        Le <code>save.json</code> du jeu est dans{" "}
        <code>%APPDATA%\com.artxgames.questaway</code>. Ferme le jeu avant pour
        avoir la dernière progression. Un profil exporté depuis cet outil se
        réimporte aussi.
      </p>
    </div>
  )
}
