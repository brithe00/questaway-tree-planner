import type { Skills } from "@/lib/fight"
import type { Element, Slot } from "@/lib/game"
import type { Equipment, Item } from "@/lib/gear"
import { tree, type NodeId } from "@/lib/tree"

export type Hero = {
  classId: string
  level: number
  treeNodes: NodeId[]
  /** What the hero wears, by slot. Only a game save or an exported profile has it. */
  equipment?: Equipment
  /** Skill ranks and the active bar. */
  skills?: Skills
  /** A hero on the bench, out of the fighting party. */
  bench?: boolean
  /** The tree the hero had before an optimised one was applied, to go back to it. */
  treeBackup?: NodeId[]
  /** What the hero is for in its party, as the player chose it: damage, survival or support of the others. */
  role?: "damage" | "survival" | "support"
}

export type ParsedSave = {
  name: string
  heroes: Hero[]
  /** Ids in the file that this version of the tree does not know. */
  unknownNodes: number[]
  /** Items in the bag and the stash, not worn. */
  inventory?: Item[]
  /** Loose gems in the bag and the stash, by id ("ruby_t3"), with their count. */
  gems?: Record<string, number>
  /** What the account gives every hero: runes, pets, bestiary, circle, potion. */
  account?: Account
}

/** The parts of a save that strengthen every hero, kept as the save has them: the game data that says what they
 * give loads later, with the BIS tab. */
export type Account = {
  /** Unlocked runes of the Codex. */
  runes: string[]
  /** Pets bought, and pets hatched or pinned; with the kills per monster that earn the others. */
  pets: { bought: string[]; held: string[]; kills: Record<string, number> }
  /** Bestiary kills per creature. */
  bestiary: Record<string, number>
  /** Talismans set in the circle, by position: rarity of the talisman, of its minor stones and major stone. */
  circle: Record<
    string,
    { rarity: string; minors: string[]; major: string | null }
  >
  /** The potion active when the game was saved. */
  potion: string | null
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v)
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
const counts = (v: unknown): Record<string, number> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter(
          (e): e is [string, number] => typeof e[1] === "number" && e[1] > 0
        )
      )
    : {}

function readCircle(v: unknown): Account["circle"] {
  const out: Account["circle"] = {}
  if (!isObject(v)) return out
  for (const [pos, t] of Object.entries(v)) {
    if (!isObject(t)) continue
    // A game save: { raridade, menores, raridadesDasMenores, maior, raridadeDaMaior }; an export: our own shape.
    if (typeof t.rarity === "string") {
      out[pos] = {
        rarity: t.rarity,
        minors: strings(t.minors),
        major: typeof t.major === "string" ? t.major : null,
      }
      continue
    }
    const minorRarities = Array.isArray(t.raridadesDasMenores)
      ? t.raridadesDasMenores
      : []
    out[pos] = {
      rarity: str(t.raridade) ?? "",
      minors: (Array.isArray(t.menores) ? t.menores : []).map(
        (_, i) => str(minorRarities[i]) ?? ""
      ),
      major: t.maior ? (str(t.raridadeDaMaior) ?? "") : null,
    }
  }
  return out
}

/** The account part of a game save's state, or of an exported profile. */
function readAccount(
  state: Json | null,
  exported: unknown
): Account | undefined {
  if (!state) {
    if (!isObject(exported)) return undefined
    const pets = isObject(exported.pets) ? exported.pets : {}
    return {
      runes: strings(exported.runes),
      pets: {
        bought: strings(pets.bought),
        held: strings(pets.held),
        kills: counts(pets.kills),
      },
      bestiary: counts(exported.bestiary),
      circle: readCircle(exported.circle),
      potion: str(exported.potion) ?? null,
    }
  }
  const sim = isObject(state.sim) ? state.sim : {}
  const petState = isObject(state.petState) ? state.petState : {}
  let potion: string | null = null
  for (const b of Array.isArray(state.buffs) ? state.buffs : []) {
    if (!isObject(b) || typeof b.id !== "string") continue
    if (typeof b.msRemaining === "number" && b.msRemaining <= 0) continue
    potion = b.id
    break
  }
  const account: Account = {
    runes: isObject(state.runes) ? strings(state.runes.unlocked) : [],
    pets: {
      bought: strings(petState.entitlements),
      held: [...strings(petState.destravados), ...strings(petState.fixados)],
      kills: counts(sim.killsByEnemy),
    },
    bestiary: counts(sim.abatesDoBestiario),
    circle: readCircle(
      isObject(state.circulo) ? state.circulo.encaixados : undefined
    ),
    potion,
  }
  const empty =
    !account.runes.length &&
    !account.pets.bought.length &&
    !account.pets.held.length &&
    !Object.keys(account.pets.kills).length &&
    !Object.keys(account.bestiary).length &&
    !Object.keys(account.circle).length &&
    !account.potion
  return empty ? undefined : account
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined)
const int = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : undefined

/** The game stores Gold Find as "luck". */
const statId = (s: string) => (s === "luck" ? "goldFind" : s)

/** Older saves have no base on weapons and armor: the game picks one from the class and armor weight. */
function baseOf(v: Json, slot: string) {
  const base = str(v.baseType)
  if (base) return base
  const cls = str(v.requiredClass) ?? "knight"
  if (slot === "weapon") return `wpn_${cls}`
  if (slot === "offhand") return `off_${cls}`
  const weight = str(v.weight) ?? "medium"
  return ["helmet", "armor", "legs", "gloves", "boots", "belt"].includes(slot)
    ? `arm_${weight}_${slot}`
    : undefined
}

/** An item as the game saves it ({ baseType, affixes, sockets, enchant, infusao... }) or as a profile exports it. */
function readItem(v: unknown, slotHint?: string): Item | null {
  if (!isObject(v)) return null
  if (typeof v.base === "string" && Array.isArray(v.gems)) return v as Item

  const slot = str(v.slot) ?? slotHint ?? ""
  const base = baseOf(v, slot)
  const rarity = str(v.rarity)
  const itemLevel = int(v.itemLevel)
  if (!base || !rarity || itemLevel === undefined) return null

  const affixes = Array.isArray(v.affixes)
    ? v.affixes.flatMap((a) =>
        isObject(a) && typeof a.stat === "string" && int(a.value) !== undefined
          ? [{ stat: statId(a.stat), value: int(a.value)! }]
          : []
      )
    : undefined
  const enchant =
    isObject(v.enchant) &&
    typeof v.enchant.stat === "string" &&
    int(v.enchant.value) !== undefined
      ? {
          stat: statId(v.enchant.stat),
          tier: int(v.enchantScrollTier) ?? 0,
          value: int(v.enchant.value)!,
        }
      : null
  const element = str(v.infusao)
  const infusion =
    element === "fire" ||
    element === "ice" ||
    element === "lightning" ||
    element === "chaos"
      ? { element: element as Element, tier: int(v.infusaoTier) ?? 1 }
      : null

  return {
    base,
    rarity,
    itemLevel,
    enhancement: Math.max(0, int(v.enhancement) ?? 0),
    gems: Array.isArray(v.sockets)
      ? v.sockets.map((g) => (typeof g === "string" ? g : null))
      : [],
    enchant,
    infusion,
    ...(affixes ? { affixes } : {}),
    ...(typeof v.scrollStat === "string"
      ? { forged: statId(v.scrollStat) }
      : {}),
    ...(int(v.marcosDespertos) !== undefined
      ? { awakened: int(v.marcosDespertos) }
      : {}),
  }
}

function readEquipment(v: unknown): Equipment | undefined {
  if (!isObject(v)) return undefined
  const out: Equipment = {}
  for (const [slot, raw] of Object.entries(v)) {
    const item = readItem(raw, slot)
    if (item) out[slot as Slot] = item
  }
  return out
}

/** The game saves { abilityRanks, activeSkills }; an exported profile { skills: { ranks, bar } }. */
function readSkills(v: Json): Skills | undefined {
  const saved = isObject(v.skills) ? v.skills : null
  const ranks = saved?.ranks ?? v.abilityRanks
  const bar = saved?.bar ?? v.activeSkills
  if (!isObject(ranks) && !Array.isArray(bar)) return undefined
  return {
    ranks: Object.fromEntries(
      Object.entries(isObject(ranks) ? ranks : {}).flatMap(([id, r]) =>
        int(r) ? [[id, int(r)!]] : []
      )
    ),
    bar: Array.isArray(bar)
      ? bar.filter((id): id is string => typeof id === "string")
      : [],
  }
}

function toHero(v: unknown, index: number, bench = false): Hero | null {
  if (!isObject(v)) return null
  const nodes = Array.isArray(v.treeNodes)
    ? v.treeNodes.filter(Number.isInteger)
    : []
  const equipment = readEquipment(v.equipment)
  const skills = readSkills(v)
  return {
    classId: typeof v.classId === "string" ? v.classId : `hero ${index + 1}`,
    level: typeof v.level === "number" ? v.level : nodes.length,
    treeNodes: nodes as NodeId[],
    ...(equipment ? { equipment } : {}),
    ...(skills ? { skills } : {}),
    ...(bench || v.bench === true ? { bench: true } : {}),
  }
}

function addCounts(out: Record<string, number>, v: unknown) {
  if (!isObject(v)) return
  for (const [id, n] of Object.entries(v))
    if (int(n)! > 0) out[id] = (out[id] ?? 0) + int(n)!
}

/**
 * Accepts the game's save.json, a wiki build or an exported profile ({ name?, heroes }), a single hero
 * ({ treeNodes }), or a bare array of node ids. The game's save.json wraps its state in a JSON string:
 * { v, savedAt, settings, game: "{\"version\":27,\"game\":{ sim, heroes, bench... }}" }.
 */
export function parseSave(text: string, fileName: string): ParsedSave {
  let json: unknown = JSON.parse(text)
  if (isObject(json) && typeof json.game === "string") {
    try {
      json = { game: JSON.parse(json.game) as unknown }
    } catch {
      throw new Error(
        "La sauvegarde est abîmée : ses données de partie sont illisibles."
      )
    }
  }
  // The inner state is { version, game: { sim, heroes... } } in recent saves, the state itself in older ones.
  let state: Json | null = null
  if (isObject(json) && isObject(json.game)) {
    state = isObject(json.game.game) ? json.game.game : json.game
    if (!Array.isArray(state.heroes)) state = null
  }

  let rawHeroes: { v: unknown; bench: boolean }[]
  const plain = (list: unknown[]) => list.map((v) => ({ v, bench: false }))
  if (Array.isArray(json) && json.every(Number.isInteger)) {
    rawHeroes = plain([
      { classId: "build", level: json.length, treeNodes: json },
    ])
  } else if (Array.isArray(json)) {
    rawHeroes = plain(json)
  } else if (state) {
    const bench = Array.isArray(state.bench) ? state.bench : []
    rawHeroes = [
      ...plain(state.heroes as unknown[]),
      ...bench.map((v) => ({ v, bench: true })),
    ]
  } else if (isObject(json) && Array.isArray(json.heroes)) {
    rawHeroes = plain(json.heroes)
  } else if (isObject(json) && Array.isArray(json.treeNodes)) {
    rawHeroes = plain([json])
  } else {
    throw new Error(
      "Aucun héros trouvé. Attendu : save.json du jeu, { heroes: [...] }, { treeNodes: [...] } ou une liste d'ids."
    )
  }

  const heroes = rawHeroes
    .map(({ v, bench }, i) => toHero(v, i, bench))
    .filter((h): h is Hero => h !== null)
  if (!heroes.length)
    throw new Error("Le fichier ne contient aucun héros lisible.")

  const unknownNodes = [
    ...new Set(
      heroes.flatMap((h) => h.treeNodes).filter((id) => !tree.nodes.has(id))
    ),
  ]
  for (const h of heroes)
    h.treeNodes = h.treeNodes.filter(
      (id) => tree.nodes.has(id) && id !== tree.start
    )

  // Bag and stash: the game keeps them in its sim state; an exported profile at the top.
  const sim = state && isObject(state.sim) ? state.sim : null
  const source: Json | null = sim ?? (isObject(json) ? json : null)
  let inventory: Item[] | undefined
  let gems: Record<string, number> | undefined
  if (source) {
    const items = [
      ...(Array.isArray(source.inventory) ? source.inventory : []),
      ...(Array.isArray(source.stash) ? source.stash : []),
    ]
    if (sim || items.length) {
      inventory = items
        .map((v) => readItem(v))
        .filter((i): i is Item => i !== null)
    }
    const counts: Record<string, number> = {}
    if (sim) {
      addCounts(counts, sim.gems)
      addCounts(counts, sim.stashGems)
    } else addCounts(counts, source.gems)
    if (sim || Object.keys(counts).length) gems = counts
  }

  const account = readAccount(state, isObject(json) ? json.account : undefined)

  const name =
    isObject(json) && typeof json.name === "string" && json.name.trim()
      ? json.name
      : fileName.replace(/\.json$/i, "")
  return {
    name,
    heroes,
    unknownNodes,
    ...(inventory ? { inventory } : {}),
    ...(gems ? { gems } : {}),
    ...(account ? { account } : {}),
  }
}
