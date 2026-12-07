import { writeFile } from "node:fs/promises"

const BASE = "https://questaway.wiki"
const OUT = new URL("../src/data/passive-tree.json", import.meta.url)

const res = await fetch(`${BASE}/data/passive-tree.json`)
if (!res.ok) throw new Error(`passive-tree.json: HTTP ${res.status}`)
const tree = await res.json()

const required = ["start", "nodes", "edges", "names", "effects", "keystones", "colours"]
const missing = required.filter((k) => !(k in tree))
if (missing.length) throw new Error(`passive-tree.json changed shape, missing: ${missing.join(", ")}`)

await writeFile(OUT, JSON.stringify(tree))
console.log(`passive-tree.json: ${tree.nodes.length} nodes, ${tree.edges.length} edges, ${Object.keys(tree.keystones).length} keystones`)
