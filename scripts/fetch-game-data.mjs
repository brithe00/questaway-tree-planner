// Pulls the game data that questaway.wiki ships inside its JavaScript bundles into src/data/game-data.json.
// The wiki has no JSON for gear, gems or skills, so this downloads the bundles its pages load, parses them
// with acorn and reads the constant tables out of the syntax tree. Nothing downloaded is ever executed.
// Tables are found by their shape, not by their minified names, which change on every deploy of the wiki.
import { writeFile } from "node:fs/promises"
import { parse } from "acorn"

const BASE = "https://questaway.wiki"
const OUT = new URL("../src/data/game-data.json", import.meta.url)
const PAGES = ["party-builder", "skills", "items", "gems"]

async function get(path) {
  const res = await fetch(BASE + path)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}

// Every chunk the pages import, followed through relative imports. Only the wiki's own /_app/immutable files.
const chunks = new Map()
const queue = []
for (const page of PAGES) {
  const html = await get(`/${page}`)
  for (const m of html.matchAll(/\/_app\/immutable\/[\w./-]+\.js/g)) queue.push(m[0])
}
while (queue.length) {
  const path = queue.pop()
  if (chunks.has(path)) continue
  const src = await get(path)
  chunks.set(path, src)
  for (const m of src.matchAll(/["'](\.\.?\/[\w./-]+\.js)["']/g)) {
    const next = new URL(m[1], BASE + path).pathname
    if (next.startsWith("/_app/immutable/")) queue.push(next)
  }
}

// Static evaluation of literal expressions: objects, arrays, numbers, strings, references to earlier
// constants and JSON.parse of a string literal. Anything else (calls, functions) is left out.
const NONE = Symbol("not a literal")
function evaluate(node, env) {
  switch (node?.type) {
    case "Literal":
      return node.value
    case "Identifier":
      return env.has(node.name) ? env.get(node.name) : NONE
    case "TemplateLiteral":
      return node.expressions.length ? NONE : node.quasis[0].value.cooked
    case "UnaryExpression": {
      const v = evaluate(node.argument, env)
      if (v === NONE) return NONE
      if (node.operator === "-") return -v
      if (node.operator === "+") return +v
      if (node.operator === "!") return !v
      if (node.operator === "void") return undefined
      return NONE
    }
    case "BinaryExpression": {
      const a = evaluate(node.left, env)
      const b = evaluate(node.right, env)
      if (a === NONE || b === NONE) return NONE
      if (node.operator === "*") return a * b
      if (node.operator === "/") return a / b
      if (node.operator === "+") return a + b
      if (node.operator === "-") return a - b
      return NONE
    }
    case "ArrayExpression": {
      const out = []
      for (const el of node.elements) {
        const spread = el?.type === "SpreadElement"
        const v = evaluate(spread ? el.argument : el, env)
        if (v === NONE || (spread && !Array.isArray(v))) return NONE
        spread ? out.push(...v) : out.push(v)
      }
      return out
    }
    case "ObjectExpression": {
      const out = {}
      for (const p of node.properties) {
        if (p.type === "SpreadElement") {
          const v = evaluate(p.argument, env)
          if (typeof v !== "object" || v === null) return NONE
          Object.assign(out, v)
          continue
        }
        if (p.computed || p.kind !== "init" || p.method) return NONE
        const v = evaluate(p.value, env)
        if (v === NONE) return NONE
        out[p.key.type === "Identifier" ? p.key.name : String(p.key.value)] = v
      }
      return out
    }
    case "CallExpression": {
      const c = node.callee
      const isJsonParse =
        c.type === "MemberExpression" && c.object.name === "JSON" && c.property.name === "parse" && node.arguments.length === 1
      if (!isJsonParse) return NONE
      const text = evaluate(node.arguments[0], env)
      if (typeof text !== "string") return NONE
      try {
        return JSON.parse(text)
      } catch {
        return NONE
      }
    }
    default:
      return NONE
  }
}

const values = []
for (const [path, src] of chunks) {
  let ast
  try {
    ast = parse(src, { ecmaVersion: "latest", sourceType: "module" })
  } catch {
    console.warn(`skipped, does not parse: ${path}`)
    continue
  }
  const env = new Map()
  for (const statement of ast.body) {
    if (statement.type !== "VariableDeclaration") continue
    for (const d of statement.declarations) {
      if (d.id.type !== "Identifier" || !d.init) continue
      const v = evaluate(d.init, env)
      if (v === NONE) continue
      env.set(d.id.name, v)
      if (typeof v === "object" && v !== null) values.push(v)
    }
  }
}

const hasKeys = (v, keys) => typeof v === "object" && v !== null && !Array.isArray(v) && keys.every((k) => k in v)
const isTable = (v, keys) => Array.isArray(v) && v.length > 0 && v.every((row) => hasKeys(row, keys))
function find(label, test) {
  const hit = values.find(test)
  if (!hit) throw new Error(`questaway.wiki changed shape: no ${label} found in its bundles`)
  return hit
}

const engine = find("engine data", (v) =>
  hasKeys(v, ["statKeys", "classes", "rarities", "items", "abilities", "combat", "classRules", "monster"]),
)
const treeOps = find("tree ops", (v) => hasKeys(v, ["start", "nodes", "edges", "keystones", "conversions", "ops"]))
const skillNames = find("skill names", (v) => isTable(v, ["gameId", "name", "class", "line", "cooldownMs", "scaling"]))
const itemNames = find("item names", (v) => isTable(v, ["gameId", "name", "slot", "affixes"]))
const gemNames = find("gem names", (v) => isTable(v, ["gameId", "name", "best", "bonus"]))
const runewordNames = find("runeword names", (v) => isTable(v, ["slug", "name", "category", "gems", "bonus"]))
const about = find("game version", (v) => hasKeys(v, ["gameVersion", "steamAppId"]))

const missing = [
  "items",
  "abilities",
  "combat",
  "classRules",
  "monster",
  "tree",
  "party",
  "codex",
  "pets",
  "acts",
  "bestiary",
  "circle",
  "potions",
  "pointStats",
  "partySharedStats",
].filter((k) => !(k in engine))
if (engine.party && !("hordeSize" in engine.party)) missing.push("party.hordeSize")
for (const k of ["bases", "gems", "runewords", "affixRanges", "lineScale", "enchant"]) if (!(k in engine.items)) missing.push(`items.${k}`)
for (const k of ["list", "synergies", "rankCap", "prerequisiteTiers"]) if (!(k in engine.abilities)) missing.push(`abilities.${k}`)
if (missing.length) throw new Error(`questaway.wiki changed shape, missing: ${missing.join(", ")}`)

const byGameId = (rows, f) => Object.fromEntries(rows.map((r) => [r.gameId, f(r)]))
const data = {
  gameVersion: about.gameVersion,
  statKeys: engine.statKeys,
  elementStat: engine.elementStat,
  convertibleElements: engine.convertibleElements,
  classes: engine.classes,
  rarities: engine.rarities,
  items: engine.items,
  tree: engine.tree,
  abilities: engine.abilities,
  combat: engine.combat,
  classRules: engine.classRules,
  monster: engine.monster,
  party: engine.party,
  // What the whole account gives every hero: runes, pets, bestiary, the circle's talismans and the active potion.
  account: {
    runes: engine.codex.runes
      .filter((r) => ["stat", "statSet", "statPct"].includes(r.effect.kind))
      .map((r) => ({ id: r.id, effect: r.effect })),
    pets: engine.pets.list.map((p) => ({ id: p.id, bonus: p.bonus ?? {}, bonusPct: p.bonusPct ?? {}, unlock: p.unlock })),
    actEnemies: Object.fromEntries(engine.acts.map((a) => [a.id, a.enemies])),
    bestiary: engine.bestiary,
    circle: engine.circle,
    potions: engine.potions.list.map((p) => ({ id: p.id, flat: p.flat })),
    pointStats: engine.pointStats,
    sharedStats: engine.partySharedStats,
  },
  treeOps: { ops: treeOps.ops, conversions: treeOps.conversions, keystones: treeOps.keystones },
  names: {
    skills: byGameId(skillNames, (s) => ({ name: s.name, line: s.line })),
    items: byGameId(itemNames, (i) => i.name),
    gems: byGameId(gemNames, (g) => g.name),
    // The wiki's slugs are the game ids with hyphens: "thick-hide" for "thickhide".
    runewords: Object.fromEntries(runewordNames.map((r) => [r.slug.replaceAll("-", ""), r.name])),
  },
}

const unnamed = [
  ...data.abilities.list.filter((s) => !data.names.skills[s.id]).map((s) => s.id),
  ...data.items.bases.filter((b) => !b.alias && !data.names.items[b.id]).map((b) => b.id),
  ...data.items.runewords.filter((r) => !data.names.runewords[r.id]).map((r) => r.id),
]
if (unnamed.length) console.warn(`no English name for: ${unnamed.join(", ")}`)

await writeFile(OUT, JSON.stringify(data))
console.log(
  `game-data.json: game ${data.gameVersion}, ${data.abilities.list.length} skills, ${data.items.bases.length} item bases, ` +
    `${data.items.gems.length} gems, ${data.items.runewords.length} runewords, ${Object.keys(data.treeOps.ops).length} tree nodes ` +
    `(from ${chunks.size} bundles)`,
)
