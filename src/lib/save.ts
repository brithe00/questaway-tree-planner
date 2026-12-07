import { tree, type NodeId } from "@/lib/tree"

export type Hero = {
  classId: string
  level: number
  treeNodes: NodeId[]
}

export type Profile = {
  name: string
  heroes: Hero[]
  /** Ids in the file that this version of the tree does not know. */
  unknownNodes: number[]
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

function toHero(v: unknown, index: number): Hero | null {
  if (!isObject(v)) return null
  const nodes = Array.isArray(v.treeNodes) ? v.treeNodes.filter(Number.isInteger) : []
  return {
    classId: typeof v.classId === "string" ? v.classId : `hero ${index + 1}`,
    level: typeof v.level === "number" ? v.level : nodes.length,
    treeNodes: nodes as NodeId[],
  }
}

/**
 * Accepts the game's save.json ({ game: { heroes, bench } }), a wiki build ({ heroes }),
 * a single hero ({ treeNodes }), or a bare array of node ids.
 */
export function parseSave(text: string, name: string): Profile {
  const json: unknown = JSON.parse(text)

  let rawHeroes: unknown[]
  if (Array.isArray(json) && json.every(Number.isInteger)) {
    rawHeroes = [{ classId: "build", level: json.length, treeNodes: json }]
  } else if (Array.isArray(json)) {
    rawHeroes = json
  } else if (isObject(json) && isObject(json.game) && Array.isArray(json.game.heroes)) {
    const bench = Array.isArray(json.game.bench) ? json.game.bench : []
    rawHeroes = [...json.game.heroes, ...bench]
  } else if (isObject(json) && Array.isArray(json.heroes)) {
    rawHeroes = json.heroes
  } else if (isObject(json) && Array.isArray(json.treeNodes)) {
    rawHeroes = [json]
  } else {
    throw new Error("Aucun héros trouvé. Attendu : save.json du jeu, { heroes: [...] }, { treeNodes: [...] } ou une liste d'ids.")
  }

  const heroes = rawHeroes.map(toHero).filter((h): h is Hero => h !== null)
  if (!heroes.length) throw new Error("Le fichier ne contient aucun héros lisible.")

  const unknownNodes = [
    ...new Set(heroes.flatMap((h) => h.treeNodes).filter((id) => !tree.nodes.has(id))),
  ]
  for (const h of heroes) h.treeNodes = h.treeNodes.filter((id) => tree.nodes.has(id) && id !== tree.start)

  return { name, heroes, unknownNodes }
}

export function newProfile(classId: string, level: number): Profile {
  return { name: "Profil de test", heroes: [{ classId, level, treeNodes: [] }], unknownNodes: [] }
}

const STORAGE_KEY = "questaway.profile"

export function loadStoredProfile(): Profile | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v ? (JSON.parse(v) as Profile) : null
  } catch {
    return null
  }
}

export function storeProfile(profile: Profile | null) {
  if (profile) localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
  else localStorage.removeItem(STORAGE_KEY)
}
