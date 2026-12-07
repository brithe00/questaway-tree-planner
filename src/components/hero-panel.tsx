import { Eraser, Plus, Undo2, X } from "lucide-react"
import { lazy, Suspense, useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { CLASSES, className } from "@/lib/classes"
import type { Profile } from "@/lib/library"
import type { Hero } from "@/lib/save"
import { formatLine, keystoneLines, sumStats } from "@/lib/stats"
import { tree, type NodeId } from "@/lib/tree"

export const MAX_LEVEL = 100

// The game's own figures need the game data, which loads apart from the tree.
const TreeTotals = lazy(() => import("@/components/tree-totals").then((m) => ({ default: m.TreeTotals })))

const GROUP_LABEL = {
  attack: "Attack",
  defence: "Defence",
  life: "Health",
  elemental: "Elemental",
  chaos: "Chaos & DoT",
  pace: "Speed",
}

type Props = {
  profile: Profile
  heroIndex: number
  owned: ReadonlySet<NodeId>
  broken: ReadonlySet<NodeId>
  onRename: (name: string) => void
  onPickHero: (index: number) => void
  onAddHero: () => void
  onRemoveHero: (index: number) => void
  onUpdateHero: (patch: Partial<Hero>) => void
  onFocusNode: (id: NodeId) => void
}

export function HeroPanel(props: Props) {
  const { profile, heroIndex, owned, broken, onUpdateHero } = props
  const hero = profile.heroes[heroIndex]
  const points = hero.level - owned.size
  const stats = useMemo(() => sumStats(owned, hero.level), [owned, hero.level])
  const nodes = useMemo(() => [...owned], [owned])
  const keystones = [...owned].map((id) => tree.nodes.get(id)!).filter((n) => n.keystone)

  return (
    <div className="flex flex-col gap-4 p-4">
      <section className="flex flex-col gap-3">
        <ProfileName key={profile.id} name={profile.name} onRename={props.onRename} />

        <div className="flex gap-2">
          <Select value={String(heroIndex)} onValueChange={(v) => props.onPickHero(Number(v))}>
            <SelectTrigger className="min-w-0 flex-1" aria-label="Héros">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {profile.heroes.map((h, i) => (
                <SelectItem key={i} value={String(i)}>
                  Héros {i + 1} · {className(h.classId)} · niv. {h.level}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" aria-label="Ajouter un héros" onClick={props.onAddHero}>
            <Plus />
          </Button>
          {profile.heroes.length > 1 && (
            <Button variant="ghost" size="icon" aria-label="Retirer ce héros" onClick={() => props.onRemoveHero(heroIndex)}>
              <X />
            </Button>
          )}
        </div>

        <div className="flex gap-2">
          <Select value={hero.classId} onValueChange={(classId) => onUpdateHero({ classId })}>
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
          <LevelInput level={hero.level} onChange={(level) => onUpdateHero({ level })} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={points < 0 ? "destructive" : "secondary"}>
            {owned.size} / {hero.level} points
          </Badge>
          <Badge variant="outline">{points >= 0 ? `${points} restant${points > 1 ? "s" : ""}` : `${-points} en trop`}</Badge>
          {hero.treeBackup && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => onUpdateHero({ treeNodes: hero.treeBackup, treeBackup: undefined })}
            >
              <Undo2 /> Arbre d'avant
            </Button>
          )}
          {owned.size > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className={hero.treeBackup ? undefined : "ml-auto"}
              onClick={() => onUpdateHero({ treeNodes: [], treeBackup: hero.treeNodes })}
            >
              <Eraser /> Vider l'arbre
            </Button>
          )}
        </div>
        {owned.size === 0 && (
          <p className="text-sm text-muted-foreground">
            Clique un node pour le prendre avec le chemin le plus court depuis l'Origin. Clique un node pris pour le rendre. Sur téléphone,
            touche le node puis le bouton de sa fiche.
          </p>
        )}
        {broken.size > 0 && <p className="text-sm text-destructive">{broken.size} node(s) non reliés à l'Origin (cerclés en rouge).</p>}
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
                <button key={k.id} className="rounded-md border p-2 text-left text-sm hover:bg-muted" onClick={() => props.onFocusNode(k.id)}>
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
              Ce que l'arbre donne au héros, comme l'écran d'attributs du jeu : les % et les keystones combinés, les malus
              en rouge. Sans l'équipement.
            </p>
            <Suspense fallback={<p className="text-xs text-muted-foreground">Chargement des données du jeu…</p>}>
              <TreeTotals nodes={nodes} classId={hero.classId} level={hero.level} />
            </Suspense>
          </section>
          <details className="group text-sm">
            <summary className="cursor-pointer text-xs text-muted-foreground">Détail par node</summary>
            <div className="mt-3 flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              Somme brute des nodes, keystones à part. Les valeurs fixes sont calculées au niveau {hero.level}.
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
            </div>
          </details>
        </>
      )}
    </div>
  )
}

function ProfileName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState(name)
  const commit = () => {
    const next = draft.trim() || "Sans nom"
    setDraft(next)
    if (next !== name) onRename(next)
  }
  return (
    <Input
      aria-label="Nom du profil"
      value={draft}
      className="font-medium"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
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
