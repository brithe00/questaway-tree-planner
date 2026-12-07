import { LoaderCircle, Sparkles, TriangleAlert } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  knownSkills,
  type BisResult,
  type BisSettings,
  type Step,
  type UpgradePlan,
} from "@/lib/bis"
import type { BisRequest, BisResponse } from "@/lib/bis.worker"
import { fight, type FightResult, type Goal } from "@/lib/fight"
import {
  game,
  gameClass,
  gemById,
  gemName,
  itemName,
  RARITIES,
  runewordName,
  skillById,
  skillLine,
  skillName,
} from "@/lib/game"
import {
  affixLines,
  enchantLine,
  knownItem,
  rarity,
  runewordOf,
  SLOTS,
  type Equipment,
  type Item,
} from "@/lib/gear"
import type { Hero } from "@/lib/save"
import { compact, formatStat, statLabel } from "@/lib/units"

const SLOT_LABEL: Record<string, string> = {
  weapon: "Arme",
  offhand: "Main gauche",
  helmet: "Casque",
  armor: "Torse",
  legs: "Jambes",
  gloves: "Gants",
  boots: "Bottes",
  belt: "Ceinture",
  necklace: "Collier",
  earrings: "Boucle d'oreille",
  earrings2: "Boucle d'oreille",
  bracelet: "Bracelet",
  ring1: "Anneau",
  ring2: "Anneau",
}

const GOALS: { id: Goal; label: string }[] = [
  { id: "power", label: "Puissance (dégâts × survie)" },
  { id: "damage", label: "Dégâts" },
  { id: "survival", label: "Survie" },
  { id: "healing", label: "Soins au groupe" },
]

const rarityLabel = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)
const ELEMENT_LABEL = {
  fire: "feu",
  ice: "glace",
  lightning: "foudre",
  chaos: "chaos",
}

/** With a save, aim one rarity above the best the hero wears, Mythic at most: the next items worth farming. */
function targetRarity(hero: Hero) {
  const worn = Object.values(hero.equipment ?? {}).flatMap((i) =>
    i && knownItem(i) ? [rarity(i.rarity).tier] : []
  )
  const cap = rarity("mythic").tier
  if (!worn.length) return hero.equipment ? RARITIES[0].id : "mythic"
  const tier = Math.min(cap, Math.max(...worn) + 1)
  return RARITIES.find((r) => r.tier >= tier)?.id ?? "mythic"
}

const defaultSettings = (hero: Hero): BisSettings => ({
  goal: gameClass(hero.classId).role === "warden" ? "healing" : "power",
  rarity: targetRarity(hero),
  enhancement: 0,
  gemTier: 3,
  enchantTier: 3,
  barSlots: 3,
})

let nextId = 0

export function BisPanel({
  hero,
  inventory,
  gems,
}: {
  hero: Hero
  inventory?: Item[]
  gems?: Record<string, number>
}) {
  const [settings, setSettings] = useState(() => defaultSettings(hero))
  const [state, setState] = useState<
    | { status: "idle" }
    | { status: "running" }
    | {
        status: "done"
        result: { bis: BisResult; plan: UpgradePlan | null }
        key: string
      }
    | { status: "error"; message: string }
  >({ status: "idle" })
  const worker = useRef<Worker | null>(null)
  const pending = useRef(0)

  const imported = hero.equipment !== undefined
  const heroKey = JSON.stringify([
    hero.classId,
    hero.level,
    hero.treeNodes,
    hero.equipment,
    hero.skills,
    imported ? [inventory, gems] : null,
  ])
  const settingsKey = JSON.stringify(settings)
  const [seenClass, setSeenClass] = useState(hero.classId)
  if (hero.classId !== seenClass) {
    setSeenClass(hero.classId)
    setSettings((s) => ({ ...s, goal: defaultSettings(hero).goal }))
  }

  useEffect(() => () => worker.current?.terminate(), [])

  const run = () => {
    worker.current ??= new Worker(
      new URL("../lib/bis.worker.ts", import.meta.url),
      { type: "module" }
    )
    const id = ++nextId
    pending.current = id
    const key = `${heroKey}|${settingsKey}`
    worker.current.onmessage = (e: MessageEvent<BisResponse>) => {
      if (e.data.id !== pending.current) return
      setState(
        e.data.error
          ? { status: "error", message: e.data.error }
          : { status: "done", result: e.data.result!, key }
      )
    }
    setState({ status: "running" })
    worker.current.postMessage({
      id,
      hero,
      settings,
      ...(imported
        ? { owned: { inventory: inventory ?? [], gems: gems ?? {} } }
        : {}),
    } satisfies BisRequest)
  }

  const set = <K extends keyof BisSettings>(k: K, v: BisSettings[K]) =>
    setSettings((s) => ({ ...s, [k]: v }))
  const cap = rarity(settings.rarity).enhanceCap
  const stale =
    state.status === "done" && state.key !== `${heroKey}|${settingsKey}`

  return (
    <div className="flex flex-col gap-4 p-4">
      <Current hero={hero} inventory={inventory} gems={gems} />
      <section className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {imported
            ? "Cherche d'abord ce qui fait gagner le plus avec ce que le joueur possède déjà (inventaire, coffre, gemmes, points de sorts), puis les objets à viser ensuite, de la rareté choisie."
            : "Cherche l'équipement, les gemmes, les enchantements et les sorts qui donnent le meilleur score à ce héros, avec son arbre actuel."}{" "}
          Les objets n'ont rien d'aléatoire : une base, une rareté et un niveau
          fixent leurs affixes.
        </p>
        <Field label="Objectif">
          <Select
            value={settings.goal}
            onValueChange={(v) => set("goal", v as Goal)}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GOALS.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Rareté">
            <Select
              value={settings.rarity}
              onValueChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  rarity: v,
                  enhancement: Math.min(s.enhancement, rarity(v).enhanceCap),
                }))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RARITIES.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {rarityLabel(r.id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Amélioration">
            <NumberSelect
              value={settings.enhancement}
              options={range(0, cap)}
              format={(n) => `+${n}`}
              onChange={(v) => set("enhancement", v)}
            />
          </Field>
          <Field label="Gemmes">
            <NumberSelect
              value={settings.gemTier}
              options={range(1, 5)}
              format={(n) => `T${n}`}
              onChange={(v) => set("gemTier", v)}
            />
          </Field>
          <Field label="Enchantements">
            <NumberSelect
              value={settings.enchantTier}
              options={range(0, 5)}
              format={(n) => (n ? `Parchemin T${n}` : "Aucun")}
              onChange={(v) => set("enchantTier", v)}
            />
          </Field>
          <Field label="Barre de sorts">
            <NumberSelect
              value={settings.barSlots}
              options={range(1, game.abilities.maxActive)}
              format={(n) => `${n} emplacement${n > 1 ? "s" : ""}`}
              onChange={(v) => set("barSlots", v)}
            />
          </Field>
        </div>
        <Button onClick={run} disabled={state.status === "running"}>
          {state.status === "running" ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Sparkles />
          )}
          {state.status === "running"
            ? "Calcul…"
            : state.status === "done"
              ? "Recalculer"
              : imported
                ? "Chercher les améliorations"
                : "Calculer le BIS"}
        </Button>
        {stale && (
          <p className="text-xs text-muted-foreground">
            Le héros ou les réglages ont changé depuis ce calcul.
          </p>
        )}
        {state.status === "error" && (
          <p className="flex gap-2 text-sm text-destructive">
            <TriangleAlert className="size-4 shrink-0" /> {state.message}
          </p>
        )}
      </section>

      {state.status === "done" && state.result.plan && (
        <Plan plan={state.result.plan} />
      )}
      {state.status === "done" && (
        <Result result={state.result.bis} titled={!!state.result.plan} />
      )}
    </div>
  )
}

/** What the hero wears and casts today, as the imported save has it. */
function Current({
  hero,
  inventory,
  gems,
}: {
  hero: Hero
  inventory?: Item[]
  gems?: Record<string, number>
}) {
  const imported = hero.equipment !== undefined || hero.skills !== undefined
  const result = useMemo((): FightResult | null => {
    if (!imported) return null
    try {
      return fight(
        { ...hero, equipment: hero.equipment ?? {} },
        knownSkills(hero.skills)
      )
    } catch {
      return null
    }
  }, [hero, imported])
  if (!imported) return null

  const equipment: Equipment = hero.equipment ?? {}
  const worn = SLOTS.filter((s) => equipment[s])
  const unknown = worn.filter((s) => !knownItem(equipment[s]!)).length
  const skills = knownSkills(hero.skills)
  const gemCount = Object.values(gems ?? {}).reduce((t, n) => t + n, 0)
  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Ce héros aujourd'hui</h2>
        {result && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Metric label="Dégâts / s" value={result.dps} />
            <Metric label="Survie" value={result.survival} />
            <Metric label="Soins / s" value={result.healing} />
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {worn.length
            ? `${worn.length} objet${worn.length > 1 ? "s" : ""} porté${worn.length > 1 ? "s" : ""}`
            : "Aucun objet porté"}
          {skills.bar.length
            ? ` · barre : ${skills.bar.map((id) => `${skillName(id)} (rang ${skills.ranks[id] ?? 0})`).join(", ")}`
            : " · aucun sort dans la barre"}
          {inventory &&
            ` · inventaire : ${inventory.length} objet${inventory.length > 1 ? "s" : ""}, ${gemCount} gemme${gemCount > 1 ? "s" : ""}`}
        </p>
        {unknown > 0 && (
          <p className="flex gap-2 text-xs text-destructive">
            <TriangleAlert className="size-4 shrink-0" />
            {unknown} objet{unknown > 1 ? "s" : ""} inconnu
            {unknown > 1 ? "s" : ""} des données du jeu {game.gameVersion} : non
            compté{unknown > 1 ? "s" : ""}.
          </p>
        )}
        {worn.map((slot) =>
          knownItem(equipment[slot]!) ? (
            <ItemCard key={slot} slot={slot} item={equipment[slot]!} />
          ) : null
        )}
      </section>
      <Separator />
    </>
  )
}

const percent = (gain: number) =>
  `+${(gain * 100).toLocaleString("fr-FR", { maximumFractionDigits: gain < 0.1 ? 1 : 0 })} %`

const itemLabel = (item: Item) =>
  `${itemName(item.base)} (${rarityLabel(item.rarity)}, niv. ${item.itemLevel}${item.enhancement ? `, +${item.enhancement}` : ""})`

function stepText(step: Step): ReactNode {
  const c = step.change
  switch (c.kind) {
    case "equip":
    case "target":
      return (
        <>
          {SLOT_LABEL[c.slot]} : {c.kind === "equip" ? "mettre" : "trouver"}{" "}
          <span className="font-medium">{itemLabel(c.item)}</span>
          {c.replaces ? ` à la place de ${itemLabel(c.replaces)}` : ""}
          {c.kind === "equip" ? ", depuis l'inventaire" : ""}
        </>
      )
    case "gem": {
      const gem = gemById.get(c.gem)!
      return (
        <>
          Sertir{" "}
          <span className="font-medium">
            {gemName(gem.base)} T{gem.tier}
          </span>{" "}
          dans {SLOT_LABEL[c.slot]?.toLowerCase()}
        </>
      )
    }
    case "skills":
      return (
        <>
          Redistribuer les points de sorts, barre :{" "}
          <span className="font-medium">
            {c.skills.bar
              .map((id) => `${skillName(id)} (rang ${c.skills.ranks[id]})`)
              .join(", ")}
          </span>
        </>
      )
  }
}

function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex flex-col gap-1.5 text-sm">
      {steps.map((step, i) => (
        <li key={i} className="flex justify-between gap-3">
          <span>
            <span className="text-muted-foreground tabular-nums">{i + 1}.</span>{" "}
            {stepText(step)}
          </span>
          <span className="shrink-0 font-medium text-emerald-500 tabular-nums">
            {percent(step.gain)}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** What to change first, with what the player owns; then what to look for. */
function Plan({ plan }: { plan: UpgradePlan }) {
  const { current, after, steps, targets } = plan
  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Avec ce qu'il possède déjà</h2>
        {steps.length ? (
          <>
            <StepList steps={steps} />
            <div className="grid grid-cols-3 gap-2 text-center">
              <Metric label="Dégâts / s" value={after.dps} from={current.dps} />
              <Metric
                label="Survie"
                value={after.survival}
                from={current.survival}
              />
              <Metric
                label="Soins / s"
                value={after.healing}
                from={current.healing}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Dans l'ordre : chaque gain compte les changements d'avant. Entre
              parenthèses : le héros aujourd'hui. Redistribuer les sorts peut
              coûter quelque chose en jeu, l'outil ne le sait pas.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Rien à gagner avec l'inventaire, les gemmes ou les sorts : le héros
            tire déjà le meilleur de ce qu'il a.
          </p>
        )}
      </section>

      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">À chercher ensuite</h2>
        {targets.length ? (
          <>
            <StepList steps={targets.slice(0, 6)} />
            <p className="text-xs text-muted-foreground">
              Les objets de l'équipement idéal plus bas, essayés un par un sur
              le héros après les changements ci-dessus. Change la rareté pour
              viser plus ou moins haut.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Aucun objet de cette rareté ne fait mieux que l'équipement actuel :
            vise une rareté plus haute.
          </p>
        )}
      </section>
    </>
  )
}

function Result({
  result,
  titled = false,
}: {
  result: BisResult
  titled?: boolean
}) {
  const { result: r, bare, skills } = result
  const learned = Object.entries(skills.ranks)
    .filter(([, rank]) => rank > 0)
    .sort(
      ([a], [b]) =>
        skillLine(a).localeCompare(skillLine(b)) ||
        skillById.get(a)!.tier - skillById.get(b)!.tier
    )
  return (
    <>
      <Separator />
      {titled && (
        <h2 className="-mb-2 text-sm font-medium">
          Équipement idéal, en partant de zéro
        </h2>
      )}
      <section className="grid grid-cols-3 gap-2 text-center">
        <Metric label="Dégâts / s" value={r.dps} from={bare.dps} />
        <Metric label="Survie" value={r.survival} from={bare.survival} />
        <Metric label="Soins / s" value={r.healing} from={bare.healing} />
      </section>
      <p className="text-xs text-muted-foreground">
        Contre un monstre normal de son niveau, sorts en moyenne sur le combat.
        Entre parenthèses : le même héros sans équipement ni sorts.
      </p>

      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Sorts</h2>
        <div className="flex flex-wrap gap-1">
          {skills.bar.map((id, i) => (
            <Badge key={id}>
              {i + 1}. {skillName(id)} · rang {skills.ranks[id]}
            </Badge>
          ))}
        </div>
        <div className="flex flex-col gap-0.5 text-sm">
          {learned.map(([id, rank]) => (
            <div key={id} className="flex justify-between gap-2">
              <span>
                {skillName(id)}{" "}
                <span className="text-xs text-muted-foreground">
                  · {skillLine(id)}, tier {skillById.get(id)!.tier}
                </span>
              </span>
              <span className="tabular-nums">{rank}</span>
            </div>
          ))}
        </div>
      </section>

      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Équipement</h2>
        {Object.entries(result.equipment).map(([slot, item]) => (
          <ItemCard key={slot} slot={slot} item={item!} />
        ))}
      </section>

      <Separator />
      <section className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>
          Calcul fait à partir des données du jeu {game.gameVersion} lues sur
          questaway.wiki et des formules de combat qu'il documente. C'est un
          modèle : il compare des choix, il ne rejoue pas un combat coup par
          coup.
        </p>
        <p>
          Pas pris en compte : le reste du groupe (auras et soins reçus d'autres
          héros), les effets scriptés d'une quarantaine de sorts, les dégâts de
          zone sur une horde et les effets à +10. L'arbre de talents est gardé
          tel quel.
        </p>
      </section>
    </>
  )
}

function ItemCard({ slot, item }: { slot: string; item: Item }) {
  const enchant = enchantLine(item)
  const rw = runewordOf(slot as never, item.gems)
  const gems = new Map<string, number>()
  for (const g of item.gems) if (g) gems.set(g, (gems.get(g) ?? 0) + 1)
  return (
    <div className="rounded-md border p-2 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium">{itemName(item.base)}</p>
        <span className="shrink-0 text-xs text-muted-foreground">
          {SLOT_LABEL[slot] ?? slot}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {rarityLabel(item.rarity)} · niv. {item.itemLevel}
        {item.enhancement ? ` · +${item.enhancement}` : ""}
      </p>
      <ul className="mt-1 text-xs">
        {affixLines(item).map(([stat, v]) => (
          <li key={stat}>{formatStat(stat, v, true)}</li>
        ))}
      </ul>
      {enchant && (
        <p className="mt-1 text-xs">
          <span className="text-muted-foreground">Enchantement :</span>{" "}
          {formatStat(enchant[0], enchant[1], true)}
          {item.enchant!.tier > 0 &&
            ` (parchemin ${statLabel(enchant[0])} T${item.enchant!.tier})`}
        </p>
      )}
      {item.infusion && (
        <p className="mt-1 text-xs">
          <span className="text-muted-foreground">Infusion :</span>{" "}
          {ELEMENT_LABEL[item.infusion.element]} T{item.infusion.tier}
        </p>
      )}
      {gems.size > 0 && (
        <p className="mt-1 text-xs">
          <span className="text-muted-foreground">
            {rw ? `Mot runique ${runewordName(rw.runeword.id)} :` : "Gemmes :"}
          </span>{" "}
          {(rw ? item.gems.map((g) => [g!, 1] as const) : [...gems]).map(
            ([g, n], i) => (
              <span key={i}>
                {i > 0 && (rw ? " → " : ", ")}
                {n > 1 ? `${n}× ` : ""}
                {gemName(gemById.get(g)!.base)} T{gemById.get(g)!.tier}
              </span>
            )
          )}
        </p>
      )}
    </div>
  )
}

function Metric({
  label,
  value,
  from,
}: {
  label: string
  value: number
  from?: number
}) {
  return (
    <div className="rounded-md border p-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium tabular-nums">{compact(value)}</p>
      {from !== undefined && (
        <p className="text-xs text-muted-foreground tabular-nums">
          ({compact(from)})
        </p>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  )
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)

function NumberSelect(props: {
  value: number
  options: number[]
  format: (n: number) => string
  onChange: (n: number) => void
}) {
  return (
    <Select
      value={String(props.value)}
      onValueChange={(v) => props.onChange(Number(v))}
    >
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((n) => (
          <SelectItem key={n} value={String(n)}>
            {props.format(n)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
