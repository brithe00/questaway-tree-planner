import { createFileRoute } from "@tanstack/react-router"
import { FileJson, Trash2, TriangleAlert } from "lucide-react"
import { useMemo, useRef, useState } from "react"

import { NodeCard } from "@/components/node-card"
import { TreeMap } from "@/components/tree-map"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { loadStoredSave, parseSave, storeSave, type ImportedSave } from "@/lib/save"
import { formatLine, keystoneLines, sumStats } from "@/lib/stats"
import { tree, unreachable, type NodeId } from "@/lib/tree"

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

function TreePage() {
  const { hero: heroIndex = 0 } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [save, setSave] = useState<ImportedSave | null>(loadStoredSave)
  const [error, setError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<NodeId | null>(null)
  const [selected, setSelected] = useState<NodeId | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const hero = save?.heroes[heroIndex] ?? save?.heroes[0] ?? null
  const level = hero?.level ?? 1
  const owned = useMemo(() => new Set(hero?.treeNodes ?? []), [hero])
  const broken = useMemo(() => new Set(unreachable(owned)), [owned])
  const stats = useMemo(() => sumStats(owned, level), [owned, level])
  const keystones = [...owned].map((id) => tree.nodes.get(id)!).filter((n) => n.keystone)

  const importFile = async (file: File) => {
    try {
      const next = parseSave(await file.text(), file.name)
      setSave(next)
      storeSave(next)
      setError(null)
      navigate({ search: {} })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const focus = hovered ?? selected
  const focusNode = focus !== null ? tree.nodes.get(focus) : undefined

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
      <header className="flex items-center gap-3 border-b px-4 py-2">
        <h1 className="font-heading font-medium">QuestAway · Passive tree</h1>
        <span className="text-xs text-muted-foreground">
          {tree.nodes.size.toLocaleString("fr-FR")} nodes · {tree.edges.length.toLocaleString("fr-FR")} liens
        </span>
        <div className="ml-auto flex items-center gap-2">
          {save && (
            <Select value={String(save.heroes.indexOf(hero!))} onValueChange={(v) => navigate({ search: { hero: Number(v) } })}>
              <SelectTrigger className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {save.heroes.map((h, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {h.classId} · niv. {h.level} · {h.treeNodes.length} nodes
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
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
          <Button onClick={() => fileInput.current?.click()}>
            <FileJson /> Importer un JSON
          </Button>
          {save && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Oublier le save"
              onClick={() => {
                setSave(null)
                storeSave(null)
              }}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1 bg-[radial-gradient(ellipse_at_center,#1b1530_0%,#07060c_70%)]">
          <TreeMap owned={owned} broken={broken} selected={selected} onHover={setHovered} onSelect={setSelected} />
          {focusNode && (
            <div className="pointer-events-none absolute top-3 left-3">
              <NodeCard node={focusNode} owned={focus === tree.start || owned.has(focusNode.id)} level={level} />
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-white/50">
            Glisser pour bouger · molette pour zoomer · double-clic pour recadrer · dépose un fichier .json n'importe où
          </p>
        </main>

        <aside className="flex w-96 shrink-0 flex-col border-l">
          {error && (
            <div className="m-3 flex gap-2 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
              <TriangleAlert className="size-4 shrink-0" /> {error}
            </div>
          )}
          {!hero ? (
            <EmptyState />
          ) : (
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-4 p-4">
                <section className="flex flex-col gap-2">
                  <p className="text-xs text-muted-foreground">{save!.fileName}</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary">{hero.classId}</Badge>
                    <Badge variant="secondary">Niveau {hero.level}</Badge>
                    <Badge variant={owned.size > hero.level ? "destructive" : "secondary"}>
                      {owned.size} / {hero.level} points
                    </Badge>
                  </div>
                  {broken.size > 0 && (
                    <p className="text-sm text-destructive">
                      {broken.size} node(s) non reliés à l'Origin (cerclés en rouge).
                    </p>
                  )}
                  {save!.unknownNodes.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Ignorés, absents de cette version de l'arbre : {save!.unknownNodes.join(", ")}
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
                              <p key={l} className="text-muted-foreground">{l}</p>
                            ))}
                            {penalties.map((l) => (
                              <p key={l} className="text-destructive">{l}</p>
                            ))}
                          </button>
                        )
                      })}
                    </section>
                  </>
                )}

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
              </div>
            </ScrollArea>
          )}
        </aside>
      </div>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground">
      <p className="text-foreground">Aucun save importé.</p>
      <p>
        Importe ton <code>save.json</code>. Il est dans <code>%APPDATA%\com.artxgames.questaway</code>. Ferme le jeu avant pour avoir la dernière progression.
      </p>
      <p>
        Formats acceptés : le save du jeu, <code>{"{ heroes: [...] }"}</code>, un héros <code>{"{ treeNodes: [...] }"}</code>, ou une liste d'ids
        <code> [12, 13, 14]</code>.
      </p>
      <p>Le fichier reste dans ton navigateur.</p>
    </div>
  )
}
