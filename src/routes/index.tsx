import { createFileRoute } from "@tanstack/react-router"
import { Eraser, FileJson, Plus, Trash2, TriangleAlert } from "lucide-react"
import { useMemo, useRef, useState } from "react"

import { NodeCard, type NodeAction } from "@/components/node-card"
import { TreeMap } from "@/components/tree-map"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { CLASSES, className } from "@/lib/classes"
import { loadStoredProfile, newProfile, parseSave, storeProfile, type Hero, type Profile } from "@/lib/save"
import { formatLine, keystoneLines, sumStats } from "@/lib/stats"
import { pathTo, refund, tree, unreachable, type NodeId } from "@/lib/tree"

export const Route = createFileRoute("/")({
  validateSearch: (search): { hero?: number } => {
    const hero = Number(search.hero)
    return Number.isInteger(hero) && hero >= 0 ? { hero } : {}
  },
  component: TreePage,
})

const GROUP_LABEL = {
  attack: "Attack",
  defence: "Defence",
  life: "Health",
  elemental: "Elemental",
  chaos: "Chaos & DoT",
  pace: "Speed",
}

const MAX_LEVEL = 100

/** What clicking a node would do for this hero. */
type Plan =
  | { kind: "origin" }
  | { kind: "take"; path: NodeId[]; affordable: boolean }
  | { kind: "refund"; freed: number }

function planFor(owned: ReadonlySet<NodeId>, points: number, id: NodeId): Plan {
  if (id === tree.start) return { kind: "origin" }
  if (owned.has(id)) return { kind: "refund", freed: owned.size - refund(owned, id).size }
  const path = pathTo(owned, id)
  return { kind: "take", path, affordable: path.length <= points }
}

function describePlan(plan: Plan): { hint: string; action: string } | null {
  switch (plan.kind) {
    case "origin":
      return null
    case "refund":
      return {
        hint: plan.freed > 1 ? `Rendre ce node libère ${plan.freed} points (les nodes qui en dépendent partent aussi).` : "Rendre ce node libère 1 point.",
        action: `Rendre (${plan.freed} pt${plan.freed > 1 ? "s" : ""})`,
      }
    case "take":
      return plan.affordable
        ? { hint: `Coût : ${plan.path.length} point${plan.path.length > 1 ? "s" : ""} par le chemin le plus court.`, action: `Prendre (${plan.path.length} pt${plan.path.length > 1 ? "s" : ""})` }
        : { hint: `Pas assez de points : il en faut ${plan.path.length}.`, action: `${plan.path.length} points requis` }
  }
}

function TreePage() {
  const { hero: heroIndex = 0 } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [profile, setProfile] = useState<Profile | null>(loadStoredProfile)
  const [error, setError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<NodeId | null>(null)
  const [selected, setSelected] = useState<NodeId | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const index = profile?.heroes[heroIndex] ? heroIndex : 0
  const hero = profile?.heroes[index] ?? null
  const level = hero?.level ?? 1
  const owned = useMemo(() => new Set(hero?.treeNodes ?? []), [hero])
  const broken = useMemo(() => new Set(unreachable(owned)), [owned])
  const stats = useMemo(() => sumStats(owned, level), [owned, level])
  const points = level - owned.size
  const keystones = [...owned].map((id) => tree.nodes.get(id)!).filter((n) => n.keystone)

  const save = (next: Profile | null) => {
    setProfile(next)
    storeProfile(next)
  }

  const updateHero = (patch: Partial<Hero>) => {
    if (!profile || !hero) return
    save({ ...profile, heroes: profile.heroes.map((h, i) => (i === index ? { ...h, ...patch } : h)) })
  }

  const apply = (plan: Plan, id: NodeId) => {
    if (plan.kind === "take" && plan.affordable) updateHero({ treeNodes: [...owned, ...plan.path] })
    if (plan.kind === "refund") updateHero({ treeNodes: [...refund(owned, id)] })
  }

  const importFile = async (file: File) => {
    try {
      save(parseSave(await file.text(), file.name))
      setError(null)
      setSelected(null)
      navigate({ search: {} })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const startProfile = () => {
    save(newProfile(CLASSES[0].id, MAX_LEVEL))
    setError(null)
    setSelected(null)
    navigate({ search: {} })
  }

  // A mouse hovers to preview and clicks to act; a finger taps to open the card, which holds the button.
  const onActivate = (id: NodeId | null, pointerType: string) => {
    if (id === null || !hero) return setSelected(id)
    if (pointerType === "mouse") {
      setSelected(id)
      apply(planFor(owned, points, id), id)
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
      ? { label: planText.action, disabled: plan.kind === "take" && !plan.affordable, run: () => apply(plan, focus) }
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
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
        <h1 className="font-heading font-medium">
          QuestAway<span className="hidden sm:inline"> · Passive tree</span>
        </h1>
        <span className="hidden text-xs text-muted-foreground lg:inline">
          {tree.nodes.size.toLocaleString("fr-FR")} nodes · {tree.edges.length.toLocaleString("fr-FR")} liens
        </span>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void importFile(file)
              e.target.value = ""
            }}
          />
          <Button variant="outline" onClick={startProfile}>
            <Plus /> <span className="hidden sm:inline">Nouveau profil</span>
          </Button>
          <Button onClick={() => fileInput.current?.click()}>
            <FileJson /> <span className="hidden sm:inline">Importer un JSON</span>
          </Button>
          {profile && (
            <Button variant="ghost" size="icon" aria-label="Supprimer le profil" onClick={() => save(null)}>
              <Trash2 />
            </Button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="relative h-[58svh] shrink-0 bg-[radial-gradient(ellipse_at_center,#1b1530_0%,#07060c_70%)] lg:h-auto lg:min-w-0 lg:flex-1">
          <TreeMap
            owned={owned}
            broken={broken}
            preview={plan?.kind === "take" ? plan.path : []}
            selected={selected}
            onHover={setHovered}
            onActivate={onActivate}
          />
          {focusNode && (
            <div
              className={`absolute inset-x-2 bottom-2 sm:inset-x-auto sm:top-3 sm:bottom-auto sm:left-3 ${action ? "" : "pointer-events-none"} max-sm:right-14`}
            >
              <NodeCard
                node={focusNode}
                owned={focus === tree.start || owned.has(focusNode.id)}
                level={level}
                hint={planText?.hint ?? null}
                action={action}
              />
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-3 hidden text-xs text-white/50 lg:block">
            Clic : prendre ou rendre · glisser : bouger · molette : zoom · dépose un .json n'importe où
          </p>
        </main>

        <aside className="flex min-h-0 flex-1 flex-col border-t lg:w-96 lg:flex-none lg:border-t-0 lg:border-l">
          {error && (
            <div className="m-3 flex gap-2 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
              <TriangleAlert className="size-4 shrink-0" /> {error}
            </div>
          )}
          {!profile || !hero ? (
            <EmptyState onNew={startProfile} />
          ) : (
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-4 p-4">
                <section className="flex flex-col gap-3">
                  <p className="text-xs text-muted-foreground">{profile.name}</p>
                  {profile.heroes.length > 1 && (
                    <Select value={String(index)} onValueChange={(v) => navigate({ search: { hero: Number(v) } })}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {profile.heroes.map((h, i) => (
                          <SelectItem key={i} value={String(i)}>
                            {className(h.classId)} · niv. {h.level} · {h.treeNodes.length} nodes
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <div className="flex gap-2">
                    <Select value={hero.classId} onValueChange={(classId) => updateHero({ classId })}>
                      <SelectTrigger className="flex-1" aria-label="Classe">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CLASSES.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <LevelInput level={hero.level} onChange={(level) => updateHero({ level })} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={points < 0 ? "destructive" : "secondary"}>
                      {owned.size} / {hero.level} points
                    </Badge>
                    <Badge variant="outline">{points >= 0 ? `${points} restant${points > 1 ? "s" : ""}` : `${-points} en trop`}</Badge>
                    {owned.size > 0 && (
                      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => updateHero({ treeNodes: [] })}>
                        <Eraser /> Vider l'arbre
                      </Button>
                    )}
                  </div>
                  {owned.size === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Clique un node pour le prendre avec le chemin le plus court depuis l'Origin. Clique un node pris pour le rendre. Sur
                      téléphone, touche le node puis le bouton de sa fiche.
                    </p>
                  )}
                  {broken.size > 0 && (
                    <p className="text-sm text-destructive">{broken.size} node(s) non reliés à l'Origin (cerclés en rouge).</p>
                  )}
                  {profile.unknownNodes.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Ignorés, absents de cette version de l'arbre : {profile.unknownNodes.join(", ")}
                    </p>
                  )}
                </section>

                {keystones.length > 0 && (
                  <>
                    <Separator />
                    <section className="flex flex-col gap-2">
                      <h2 className="text-sm font-medium">Keystones ({keystones.length})</h2>
                      {keystones.map((k) => {
                        const { bonuses, penalties } = keystoneLines(k)
                        return (
                          <button
                            key={k.id}
                            className="rounded-md border p-2 text-left text-sm hover:bg-muted"
                            onClick={() => setSelected(k.id)}
                          >
                            <p className="font-medium">{k.name}</p>
                            {bonuses.map((l) => (
                              <p key={l} className="text-muted-foreground">
                                {l}
                              </p>
                            ))}
                            {penalties.map((l) => (
                              <p key={l} className="text-destructive">
                                {l}
                              </p>
                            ))}
                          </button>
                        )
                      })}
                    </section>
                  </>
                )}

                {stats.length > 0 && (
                  <>
                    <Separator />
                    <section className="flex flex-col gap-3">
                      <h2 className="text-sm font-medium">Total des stats</h2>
                      <p className="text-xs text-muted-foreground">
                        Somme brute des nodes. Les valeurs fixes sont calculées au niveau {level}. Ce n'est pas la stat finale du héros.
                      </p>
                      {Object.entries(GROUP_LABEL).map(([group, label]) => {
                        const lines = stats.filter((s) => s.group === group)
                        if (!lines.length) return null
                        return (
                          <div key={group} className="flex flex-col gap-1">
                            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</h3>
                            {lines.map((s) => (
                              <div key={s.key} className="flex justify-between gap-2 text-sm">
                                <span>{formatLine(s.label, s.mode, s.total)}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">{s.nodes} n.</span>
                              </div>
                            ))}
                          </div>
                        )
                      })}
                    </section>
                  </>
                )}
              </div>
            </ScrollArea>
          )}
        </aside>
      </div>
    </div>
  )
}

function LevelInput({ level, onChange }: { level: number; onChange: (level: number) => void }) {
  const [draft, setDraft] = useState(String(level))
  const [seen, setSeen] = useState(level)
  // Another hero or profile came in: show its level unless the draft already says it.
  if (level !== seen) {
    setSeen(level)
    if (Number(draft) !== level) setDraft(String(level))
  }
  const commit = (text: string) => {
    const v = Math.round(Number(text))
    if (text !== "" && v >= 1 && v <= MAX_LEVEL && v !== level) onChange(v)
  }
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      Niv.
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_LEVEL}
        value={draft}
        className="w-20"
        onChange={(e) => {
          setDraft(e.target.value)
          commit(e.target.value)
        }}
        onBlur={() => setDraft(String(level))}
      />
    </label>
  )
}

function EmptyState({ onNew }: { onNew: () => void }) {
  return (
    <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground">
      <p className="text-foreground">Aucun profil.</p>
      <Button variant="outline" className="self-start" onClick={onNew}>
        <Plus /> Nouveau profil vide
      </Button>
      <p>Un profil vide donne un héros niveau 100 et un arbre vierge pour tester des chemins.</p>
      <p>
        Ou importe un <code>save.json</code>. Il est dans <code>%APPDATA%\com.artxgames.questaway</code>. Ferme le jeu avant pour avoir la
        dernière progression.
      </p>
      <p>
        Formats acceptés : le save du jeu, <code>{"{ heroes: [...] }"}</code>, un héros <code>{"{ treeNodes: [...] }"}</code>, ou une liste
        d'ids <code>[12, 13, 14]</code>.
      </p>
      <p>Tout reste dans ton navigateur.</p>
    </div>
  )
}
