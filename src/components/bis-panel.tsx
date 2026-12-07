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
import { StatSheet } from "@/components/stat-sheet"
import { TreePlanner } from "@/components/tree-planner"
import { accountBonus } from "@/lib/account"
import type { BisRequest, BisResponse } from "@/lib/bis.worker"
import { className } from "@/lib/classes"
import {
  ailmentCut,
  fight,
  prepare,
  teamFight,
  type FightResult,
  type Goal,
  type Role,
} from "@/lib/fight"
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
  type Slot,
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
import type { Account, Hero } from "@/lib/save"
import { compact, formatStat, statLabel, statValue } from "@/lib/units"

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

/** Game modes that take resistance off every hero, as the game's tooltip shows it ("Penalty (Abyss) −60%"). */
const MODES = [
  { penalty: 0, label: "Normal" },
  { penalty: 6000, label: "Abyss / Tour : −60 % de résistances" },
]

const GOALS: { id: Goal; label: string }[] = [
  { id: "damage", label: "Dégâts" },
  { id: "power", label: "Puissance (dégâts × survie)" },
  { id: "survival", label: "Survie" },
  { id: "healing", label: "Soins au groupe" },
  { id: "debuff", label: "Debuff (Curse, Expose sur le monstre)" },
]

const rarityLabel = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)
const ELEMENT_LABEL = {
  fire: "feu",
  ice: "glace",
  lightning: "foudre",
  chaos: "chaos",
}

/** With a save, aim one rarity above the best the hero wears, the next items worth farming; from Mythic up, the
 * same rarity as its best. */
function targetRarity(hero: Hero) {
  const worn = Object.values(hero.equipment ?? {}).flatMap((i) =>
    i && knownItem(i) ? [rarity(i.rarity).tier] : []
  )
  if (!worn.length) return hero.equipment ? RARITIES[0].id : "mythic"
  const best = Math.max(...worn)
  const tier = best < rarity("mythic").tier ? best + 1 : best
  return RARITIES.find((r) => r.tier >= tier)?.id ?? "mythic"
}

const ROLES: { id: Role; label: string }[] = [
  { id: "damage", label: "DPS" },
  { id: "survival", label: "Survie" },
  { id: "mixed", label: "Mixte (DPS + survie)" },
  { id: "debuff", label: "Debuff (Curse, Expose)" },
]

/** The role the player picked, or one from the class: the Witch curses, guardians hold the line, healers do both. */
const roleOf = (hero: Hero): Role => {
  const picked = ROLES.find((r) => r.id === hero.role)
  if (picked) return picked.id
  if (hero.classId === "wizard") return "debuff"
  const role = gameClass(hero.classId).role
  return role === "guardian"
    ? "survival"
    : role === "warden"
      ? "mixed"
      : "damage"
}

/** Damage first: the survival side is not yet checked against the game, and weighing it in costs a lot of damage. A
 * healer alone aims at healing; a party has no healing goal, its healing counts through the life it gives. */
const defaultGoal = (hero: Hero, team: boolean): Goal =>
  !team && gameClass(hero.classId).role === "warden" ? "healing" : "damage"

/** The best scroll tier the team already uses: the recommendations should not fall below it. */
function usedTier(heroes: Hero[], tierOf: (item: Item) => number[]) {
  const tiers = heroes.flatMap((h) =>
    SLOTS.flatMap((slot) => {
      const item = h.equipment?.[slot]
      return item ? tierOf(item) : []
    })
  )
  return tiers.length ? Math.max(3, ...tiers) : 3
}

const defaultSettings = (
  hero: Hero,
  team: boolean,
  heroes: Hero[]
): BisSettings => ({
  goal: defaultGoal(hero, team),
  rarity: targetRarity(hero),
  enhancement: 0,
  // Gems stay at T3: higher ones are hard to come by, and the owned gems are planned apart.
  gemTier: 3,
  enchantTier: usedTier(heroes, (i) => (i.enchant ? [i.enchant.tier] : [])),
  barSlots: 3,
})

let nextId = 0

export function BisPanel({
  hero: profileHero,
  party: profileParty = [],
  inventory,
  gems,
  account,
  onUpdateHero,
  onSetRole,
}: {
  hero: Hero
  /** The heroes of the profile that fight together, the bench left out. */
  party?: Hero[]
  inventory?: Item[]
  gems?: Record<string, number>
  /** Runes, pets and the rest of the account, which strengthen every hero. */
  account?: Account
  /** Changes the hero of the profile: the tree search applies its tree with this. */
  onUpdateHero?: (patch: Partial<Hero>) => void
  /** Sets the role of a hero of the party, given as the profile has it. */
  onSetRole?: (hero: Hero, role: Role) => void
}) {
  // The game mode's resistance penalty, as the game's Abyss takes 60% off every resistance.
  const [penalty, setPenalty] = useState(0)
  // Against a boss, one monster: area skills reach no other.
  const [boss, setBoss] = useState(false)
  // The account's bonus and the mode's penalty go on every hero, as in the game.
  const { hero, party } = useMemo(() => {
    const bonus = account
      ? accountBonus(account, Math.max(1, profileParty.length))
      : undefined
    if (!bonus && !penalty && !boss)
      return { hero: profileHero, party: profileParty }
    const extra = {
      ...(bonus ? { account: bonus } : {}),
      ...(penalty ? { resistPenalty: penalty } : {}),
      ...(boss ? { singleTarget: true } : {}),
    }
    const party = profileParty.map((h) => ({ ...h, ...extra }))
    const index = profileParty.indexOf(profileHero)
    return {
      hero: index >= 0 ? party[index] : { ...profileHero, ...extra },
      party,
    }
  }, [account, penalty, boss, profileHero, profileParty])
  const [settings, setSettings] = useState(() =>
    defaultSettings(
      hero,
      hero.equipment !== undefined && !hero.bench && party.length > 1,
      party.length ? party : [hero]
    )
  )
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
  // With a save, a hero of the fighting party is planned with its teammates.
  const teamIndex = imported ? party.indexOf(hero) : -1
  const team = teamIndex >= 0 && party.length > 1 ? party : null
  const heroKey = JSON.stringify([
    hero.classId,
    hero.level,
    hero.treeNodes,
    hero.equipment,
    hero.skills,
    imported ? [inventory, gems] : null,
    team,
    account,
    penalty,
    boss,
  ])
  // In a party each hero has a role, chosen by the player or from its class; the party is scored on them.
  const roles = team?.map((h, i) => roleOf(profileParty[i] ?? h))
  const effective = roles ? { ...settings, roles } : settings
  const settingsKey = JSON.stringify(effective)
  const [seenClass, setSeenClass] = useState(hero.classId)
  if (hero.classId !== seenClass) {
    setSeenClass(hero.classId)
    setSettings((s) => ({ ...s, goal: defaultGoal(hero, team !== null) }))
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
      settings: effective,
      ...(imported
        ? { owned: { inventory: inventory ?? [], gems: gems ?? {} } }
        : {}),
      ...(team ? { party: { heroes: team, index: teamIndex } } : {}),
    } satisfies BisRequest)
  }

  const set = <K extends keyof BisSettings>(k: K, v: BisSettings[K]) =>
    setSettings((s) => ({ ...s, [k]: v }))
  const cap = rarity(settings.rarity).enhanceCap
  const stale =
    state.status === "done" && state.key !== `${heroKey}|${settingsKey}`

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Mode de jeu">
          <Select
            value={String(penalty)}
            onValueChange={(v) => setPenalty(Number(v))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODES.map((m) => (
                <SelectItem key={m.penalty} value={String(m.penalty)}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Contre">
          <Select
            value={boss ? "boss" : "horde"}
            onValueChange={(v) => setBoss(v === "boss")}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="horde">Horde (5,5 monstres)</SelectItem>
              <SelectItem value="boss">Boss (une seule cible)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Current hero={hero} team={team} inventory={inventory} gems={gems} />
      <section className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {team
            ? `Calcule l'équipe entière (${team.map((h) => className(h.classId)).join(", ")}) : les auras, les sorts de groupe et les affaiblissements du monstre comptent pour chaque héros qu'ils touchent, et le sac et les gemmes sont partagés. D'abord ce qui fait gagner le plus avec ce que le joueur possède déjà, puis les objets à viser ensuite, de la rareté choisie.`
            : imported
              ? "Cherche d'abord ce qui fait gagner le plus avec ce que le joueur possède déjà (inventaire, coffre, gemmes, points de sorts), puis les objets à viser ensuite, de la rareté choisie."
              : "Cherche l'équipement, les gemmes, les enchantements et les sorts qui donnent le meilleur score à ce héros, avec son arbre actuel."}{" "}
          Les objets n'ont rien d'aléatoire : une base, une rareté et un niveau
          fixent leurs affixes.
        </p>
        {team && roles ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Rôles</p>
            <div className="grid grid-cols-2 gap-2">
              {team.map((h, i) => (
                <Field key={i} label={className(h.classId)}>
                  <Select
                    value={roles[i]}
                    onValueChange={(v) =>
                      profileParty[i] && onSetRole?.(profileParty[i], v as Role)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              DPS : ses dégâts comptent. Survie : sa survie compte, à part égale
              avec les dégâts. Mixte : les deux. Debuff : le plus de Curse et
              d'Expose sur le monstre, le plus longtemps possible ; ses propres
              dégâts et sa survie ne comptent pas. Quel que soit le rôle, les
              auras, sorts de groupe et malédictions de chacun aident les
              autres.
            </p>
          </div>
        ) : (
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
        )}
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
            ? team
              ? "Calcul de l'équipe, quelques secondes…"
              : "Calcul…"
            : state.status === "done"
              ? "Recalculer"
              : team
                ? "Chercher les améliorations de l'équipe"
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

      <Separator />
      <TreePlanner
        hero={hero}
        team={team}
        teamIndex={teamIndex}
        settings={effective}
        onUpdateHero={onUpdateHero}
      />

      {state.status === "done" && state.result.plan && (
        <Plan plan={state.result.plan} heroes={team ?? [hero]} />
      )}
      {state.status === "done" && (
        <Result
          result={state.result.bis}
          titled={!!state.result.plan}
          boss={boss}
        />
      )}
    </div>
  )
}

const percentBp = (bp: number) =>
  `${(bp / 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`

/** The hero's curses on the monster: how much more damage it takes from the party, and how long each stays on. */
function Debuffs({ result, boss }: { result: FightResult; boss: boolean }) {
  const a = result.ailments
  const ailing = a.weaken + a.chill + a.blind > 0
  const cut = ailmentCut(a, boss)
  return (
    <div className="flex flex-col gap-1 rounded-md border px-3 py-2 text-sm">
      {ailing && (
        <>
          <p className="font-medium">
            Le monstre n'inflige que {percentBp(cut.hit * cut.rate * 10_000)} de
            ses dégâts
          </p>
          <p className="text-xs text-muted-foreground">
            Weaken {percentBp(a.weaken)}, Chill {percentBp(a.chill)}, Blind{" "}
            {percentBp(a.blind)} sur lui, toute l'équipe comprise.{" "}
            {boss
              ? "Un boss ne prend que la moitié du Weaken, ni Chill ni Blind."
              : "Au-delà de 20 % au total, chacun compte de moins en moins."}
          </p>
        </>
      )}
      {result.debuffs.length > 0 && (
        <p className="font-medium">
          Debuff sur le monstre : +{percentBp(result.debuff)} de dégâts subis
          sur un combat
        </p>
      )}
      {result.debuffs.map((d) => (
        <p key={d.skill} className="text-xs text-muted-foreground">
          {skillName(d.skill)} ({statLabel(d.stat)}) : +{percentBp(d.value)},
          actif {percentBp(d.uptime * 10_000)} du temps
          {d.uptime < 1 &&
            (d.fullAt === null
              ? ", jamais tout le temps"
              : `, toujours actif à ${statValue("cdr", d.fullAt)} de Cooldown`)}
        </p>
      ))}
    </div>
  )
}

/** What the hero wears and casts today, as the imported save has it. */
function Current({
  hero,
  team,
  inventory,
  gems,
}: {
  hero: Hero
  team: Hero[] | null
  inventory?: Item[]
  gems?: Record<string, number>
}) {
  const imported = hero.equipment !== undefined || hero.skills !== undefined
  const result = useMemo((): FightResult | null => {
    if (!imported) return null
    try {
      if (team)
        return teamFight(
          team.map((h) => prepare({ ...h, equipment: h.equipment ?? {} })),
          team.map((h) => knownSkills(h.skills))
        )[team.indexOf(hero)]
      return fight(
        { ...hero, equipment: hero.equipment ?? {} },
        knownSkills(hero.skills)
      )
    } catch {
      return null
    }
  }, [hero, team, imported])
  if (!imported) return null

  const equipment: Equipment = hero.equipment ?? {}
  const worn = SLOTS.filter((s) => equipment[s])
  const unknown = worn.filter((s) => !knownItem(equipment[s]!)).length
  const skills = knownSkills(hero.skills)
  const gemCount = Object.values(gems ?? {}).reduce((t, n) => t + n, 0)
  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">
          Ce héros aujourd'hui
          {hero.bench && (
            <span className="font-normal text-muted-foreground">
              {" "}
              · sur le banc, calculé seul
            </span>
          )}
          {team && (
            <span className="font-normal text-muted-foreground">
              {" "}
              · avec les bonus de son équipe
            </span>
          )}
        </h2>
        {result && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Metric label="Dégâts / s" value={result.dps} />
            <Metric label="Survie" value={result.survival} />
            <Metric label="Soins / s" value={result.healing} />
          </div>
        )}
        {result &&
          (result.debuffs.length > 0 ||
            result.ailments.weaken +
              result.ailments.chill +
              result.ailments.blind >
              0) && (
            <Debuffs
              result={result}
              boss={"singleTarget" in hero && !!hero.singleTarget}
            />
          )}
        {result && (
          <details className="rounded-md border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">
              Fiche de stats
            </summary>
            <p className="mt-2 mb-3 text-xs text-muted-foreground">
              Comme l'écran d'attributs du jeu : équipement, arbre, compte
              {team ? ", auras et sorts de l'équipe" : " et sorts actifs"}{" "}
              compris. Les chances d'esquive et de blocage sont contre un
              monstre de son niveau.
            </p>
            <StatSheet
              build={{ ...hero, equipment: hero.equipment ?? {} }}
              stats={result.stats}
            />
          </details>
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
  gain >= 1
    ? `×${(1 + gain).toLocaleString("fr-FR", { maximumFractionDigits: gain < 9 ? 1 : 0 })}`
    : percentSmall(gain)
const percentSmall = (gain: number) =>
  `+${(gain * 100).toLocaleString("fr-FR", { maximumFractionDigits: gain < 0.1 ? 1 : 0 })} %`

const itemLabel = (item: Item) =>
  `${itemName(item.base)} (${rarityLabel(item.rarity)}, niv. ${item.itemLevel}${item.enhancement ? `, +${item.enhancement}` : ""})`

const gemList = (gems: (string | null)[]) => {
  const counts = new Map<string, number>()
  for (const g of gems) if (g) counts.set(g, (counts.get(g) ?? 0) + 1)
  return [...counts]
    .map(([id, n]) => {
      const gem = gemById.get(id)
      const name = gem ? `${gemName(gem.base)} T${gem.tier}` : id
      return n > 1 ? `${n}× ${name}` : name
    })
    .join(", ")
}

/** What turns a worn piece into the recommended one of the same base, rarity and level: armor has one base per
 * slot, so the gain comes from its enchant, gems and enhancement, not from another piece. */
function reworkText(item: Item, worn: Item) {
  const out: string[] = []
  if (item.enhancement > worn.enhancement)
    out.push(`l'améliorer à +${item.enhancement}`)
  const enchant = (i: Item) =>
    i.enchant ? `${statLabel(i.enchant.stat)} T${i.enchant.tier}` : null
  if (item.enchant && enchant(item) !== enchant(worn))
    out.push(
      `enchantement ${enchant(item)}${enchant(worn) ? ` au lieu de ${enchant(worn)}` : ""}`
    )
  const gems = (i: Item) => [...i.gems].filter(Boolean).sort().join()
  if (gems(item) !== gems(worn) && item.gems.some(Boolean))
    out.push(
      `gemmes ${gemList(item.gems)}${worn.gems.some(Boolean) ? ` au lieu de ${gemList(worn.gems)}` : ""}`
    )
  const infusion = (i: Item) =>
    i.infusion
      ? `${ELEMENT_LABEL[i.infusion.element]} T${i.infusion.tier}`
      : null
  if (item.infusion && infusion(item) !== infusion(worn))
    out.push(`infusion ${infusion(item)}`)
  if (!out.length) out.push("le retravailler comme dans l'équipement idéal")
  return out
}

const sameKind = (a: Item, b: Item) =>
  a.base === b.base && a.rarity === b.rarity && a.itemLevel === b.itemLevel

/** What sets an item apart from another of the same base, rarity and level. */
const itemDetails = (item: Item, slot: Slot) =>
  [
    item.enchant
      ? `enchantement ${statLabel(item.enchant.stat)} T${item.enchant.tier}`
      : "sans enchantement",
    item.gems.some(Boolean) ? `gemmes ${gemList(item.gems)}` : "sans gemme",
    item.infusion
      ? `infusion ${ELEMENT_LABEL[item.infusion.element]} T${item.infusion.tier}`
      : slot === "weapon"
        ? "sans infusion"
        : null,
  ]
    .filter(Boolean)
    .join(", ")

function stepText(step: Step): ReactNode {
  const c = step.change
  if (c.kind === "equip" && c.replaces && sameKind(c.item, c.replaces))
    return (
      <>
        {SLOT_LABEL[c.slot]} : mettre le{" "}
        <span className="font-medium">{itemLabel(c.item)}</span> de l'inventaire
        ({itemDetails(c.item, c.slot)}) à la place de celui porté (
        {itemDetails(c.replaces, c.slot)})
      </>
    )
  if (c.kind === "target" && c.replaces && sameKind(c.item, c.replaces))
    return (
      <>
        {SLOT_LABEL[c.slot]} : garder{" "}
        <span className="font-medium">{itemLabel(c.replaces)}</span> et{" "}
        {reworkText(c.item, c.replaces).join(", ")}
      </>
    )
  switch (c.kind) {
    case "target":
    case "equip":
      return (
        <>
          {SLOT_LABEL[c.slot]} : {c.kind === "equip" ? "mettre" : "trouver"}{" "}
          <span className="font-medium">{itemLabel(c.item)}</span>
          {c.replaces ? ` à la place de ${itemLabel(c.replaces)}` : ""}
          {c.kind === "equip" ? ", depuis l'inventaire" : ""}
        </>
      )
    case "gem":
      return (
        <>
          Sertir <span className="font-medium">{gemList(c.gems)}</span> dans{" "}
          {SLOT_LABEL[c.slot]?.toLowerCase()}
        </>
      )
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

function StepList({ steps, heroes }: { steps: Step[]; heroes: Hero[] }) {
  return (
    <ol className="flex flex-col gap-1.5 text-sm">
      {steps.map((step, i) => (
        <li key={i} className="flex justify-between gap-3">
          <span>
            <span className="text-muted-foreground tabular-nums">{i + 1}.</span>{" "}
            {heroes.length > 1 && (
              <span className="text-muted-foreground">
                {className(heroes[step.hero].classId)} ·{" "}
              </span>
            )}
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

const total = (rs: FightResult[], k: "dps" | "healing") =>
  rs.reduce((t, r) => t + r[k], 0)
const average = (rs: FightResult[]) =>
  rs.reduce((t, r) => t + r.survival, 0) / Math.max(1, rs.length)

/** What to change first, with what the player owns; then what to look for. */
function Plan({ plan, heroes }: { plan: UpgradePlan; heroes: Hero[] }) {
  const { current, after, steps, targets } = plan
  const team = heroes.length > 1
  return (
    <>
      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">
          {team
            ? "Avec ce que l'équipe possède déjà"
            : "Avec ce qu'il possède déjà"}
        </h2>
        {steps.length ? (
          <>
            <StepList steps={steps} heroes={heroes} />
            <div className="grid grid-cols-3 gap-2 text-center">
              <Metric
                label={team ? "Dégâts / s, total" : "Dégâts / s"}
                value={total(after, "dps")}
                from={total(current, "dps")}
              />
              <Metric
                label={team ? "Survie moyenne" : "Survie"}
                value={average(after)}
                from={average(current)}
              />
              <Metric
                label="Soins / s"
                value={total(after, "healing")}
                from={total(current, "healing")}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Dans l'ordre : chaque gain compte les changements d'avant
              {team ? " et vaut pour toute l'équipe" : ""}. Entre parenthèses :
              {team ? " l'équipe" : " le héros"} aujourd'hui. Redistribuer les
              sorts peut coûter quelque chose en jeu, l'outil ne le sait pas.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Rien à gagner avec l'inventaire, les gemmes ou les sorts :{" "}
            {team ? "l'équipe tire" : "le héros tire"} déjà le meilleur de ce
            qu'il y a.
          </p>
        )}
      </section>

      <Separator />
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">À chercher ensuite</h2>
        {targets.length ? (
          <>
            <StepList steps={targets.slice(0, 8)} heroes={heroes} />
            <p className="text-xs text-muted-foreground">
              Les objets de l'équipement idéal de chaque héros, essayés un par
              un après les changements ci-dessus. Change la rareté pour viser
              plus ou moins haut.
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
  boss = false,
}: {
  result: BisResult
  titled?: boolean
  boss?: boolean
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
        {boss
          ? "Contre un boss, une seule cible : les sorts de zone ne touchent que lui. Ses stats sont celles d'un monstre normal de son niveau, le wiki ne donnant pas celles des boss."
          : "Contre une horde de monstres normaux de son niveau (5,5 en moyenne, comme le wiki) : les sorts de zone touchent plusieurs monstres, les autres un seul."}{" "}
        Sorts en moyenne sur le combat. Entre parenthèses : le même héros sans
        équipement ni sorts.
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
          Pas pris en compte : les effets scriptés d'une quarantaine de sorts et
          les effets à +10. Les héros sur le banc sont calculés seuls. L'arbre
          de talents est gardé tel quel.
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
