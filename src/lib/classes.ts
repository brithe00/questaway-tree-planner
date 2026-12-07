export type HeroClass = { id: string; name: string; combat: "melee" | "range" }

export const CLASSES: HeroClass[] = [
  { id: "knight", name: "Warrior", combat: "melee" },
  { id: "paladin", name: "Paladin", combat: "melee" },
  { id: "barbarian", name: "Barbarian", combat: "melee" },
  { id: "monk", name: "Monk", combat: "melee" },
  { id: "thief", name: "Assassin", combat: "melee" },
  { id: "archer", name: "Archer", combat: "range" },
  { id: "engineer", name: "Engineer", combat: "range" },
  { id: "mage", name: "Mage", combat: "range" },
  { id: "wizard", name: "Witch", combat: "range" },
  { id: "priest", name: "Healer", combat: "range" },
]

const byId = new Map(CLASSES.map((c) => [c.id, c]))

export const className = (id: string) => byId.get(id)?.name ?? id
