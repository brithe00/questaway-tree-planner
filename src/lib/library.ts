import type { Hero, ParsedSave } from "@/lib/save"

export type ProfileId = string

export type Profile = ParsedSave & { id: ProfileId }

export type Library = {
  profiles: Profile[]
  activeId: ProfileId | null
}

export type LibraryAction =
  | { type: "add"; profile: ParsedSave }
  | { type: "select"; id: ProfileId }
  | { type: "rename"; id: ProfileId; name: string }
  | { type: "duplicate"; id: ProfileId }
  | { type: "remove"; id: ProfileId }
  | { type: "updateHero"; id: ProfileId; index: number; patch: Partial<Hero> }
  | { type: "addHero"; id: ProfileId; hero: Hero }
  | { type: "removeHero"; id: ProfileId; index: number }

export const emptyLibrary: Library = { profiles: [], activeId: null }

const newId = () => crypto.randomUUID()

const mapProfile = (
  lib: Library,
  id: ProfileId,
  f: (p: Profile) => Profile
): Library => ({
  ...lib,
  profiles: lib.profiles.map((p) => (p.id === id ? f(p) : p)),
})

/** "Profil", "Profil 2", "Profil 3"... skipping names already taken. */
export function freeName(lib: Library, base: string): string {
  const taken = new Set(lib.profiles.map((p) => p.name))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`
}

export function libraryReducer(lib: Library, action: LibraryAction): Library {
  switch (action.type) {
    case "add": {
      const profile = {
        ...action.profile,
        id: newId(),
        name: freeName(lib, action.profile.name),
      }
      return { profiles: [...lib.profiles, profile], activeId: profile.id }
    }
    case "select":
      return lib.profiles.some((p) => p.id === action.id)
        ? { ...lib, activeId: action.id }
        : lib
    case "rename":
      return mapProfile(lib, action.id, (p) => ({ ...p, name: action.name }))
    case "duplicate": {
      const source = lib.profiles.find((p) => p.id === action.id)
      if (!source) return lib
      const copy = {
        ...structuredClone(source),
        id: newId(),
        name: freeName(lib, `${source.name} (copie)`),
      }
      const at = lib.profiles.indexOf(source) + 1
      return {
        profiles: [
          ...lib.profiles.slice(0, at),
          copy,
          ...lib.profiles.slice(at),
        ],
        activeId: copy.id,
      }
    }
    case "remove": {
      const at = lib.profiles.findIndex((p) => p.id === action.id)
      if (at < 0) return lib
      const profiles = lib.profiles.filter((p) => p.id !== action.id)
      const activeId =
        lib.activeId === action.id
          ? (profiles[Math.min(at, profiles.length - 1)]?.id ?? null)
          : lib.activeId
      return { profiles, activeId }
    }
    case "updateHero":
      return mapProfile(lib, action.id, (p) => ({
        ...p,
        heroes: p.heroes.map((h, i) =>
          i === action.index ? { ...h, ...action.patch } : h
        ),
      }))
    case "addHero":
      return mapProfile(lib, action.id, (p) => ({
        ...p,
        heroes: [...p.heroes, action.hero],
      }))
    case "removeHero":
      return mapProfile(lib, action.id, (p) =>
        p.heroes.length > 1
          ? { ...p, heroes: p.heroes.filter((_, i) => i !== action.index) }
          : p
      )
  }
}

const STORAGE_KEY = "questaway.library"

export function loadLibrary(): Library {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v ? (JSON.parse(v) as Library) : emptyLibrary
  } catch {
    return emptyLibrary
  }
}

export function storeLibrary(lib: Library) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(lib))
}

/** The file format parseSave reads back, so an export can be imported on another device. */
export function exportProfile(profile: Profile) {
  const body = JSON.stringify(
    {
      name: profile.name,
      heroes: profile.heroes,
      inventory: profile.inventory,
      gems: profile.gems,
      account: profile.account,
    },
    null,
    2
  )
  const url = URL.createObjectURL(
    new Blob([body], { type: "application/json" })
  )
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `${profile.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "profil"}.json`,
  })
  a.click()
  URL.revokeObjectURL(url)
}
