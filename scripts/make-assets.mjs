import { readFile } from "node:fs/promises"
import { chromium } from "playwright"

const APP_URL = process.env.APP_URL ?? "http://localhost:5179/"
const pub = (f) => new URL(`../public/${f}`, import.meta.url).pathname
const svg = await readFile(pub("favicon.svg"), "utf8")
const fullBleed = svg.replace('rx="14"', 'rx="0"')

const browser = await chromium.launch({ channel: "chrome" })
const page = await browser.newPage()

async function icon(markup, size, file) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`)
  await page.screenshot({ path: pub(file), omitBackground: true })
  console.log(file)
}
await icon(svg, 192, "icon-192.png")
await icon(fullBleed, 512, "icon-512.png")
await icon(fullBleed, 180, "apple-touch-icon.png")

// The share image shows the real tree with a real community build lit on it.
const build = JSON.parse(await readFile(new URL("../fixtures/build-15.json", import.meta.url), "utf8"))
const mage = build.heroes.find((h) => h.classId === "mage")
await page.setViewportSize({ width: 1400, height: 1000 })
await page.goto(APP_URL)
await page.evaluate((hero) => {
  const profile = { id: "og", name: "OG", heroes: [hero], unknownNodes: [] }
  localStorage.setItem("questaway.library", JSON.stringify({ profiles: [profile], activeId: "og" }))
}, mage)
await page.reload()
await page.waitForSelector("main svg.touch-none circle[data-id]")
const tree = await page.$eval("main svg.touch-none", (s) => {
  const copy = s.cloneNode(true)
  copy.removeAttribute("class")
  return copy.outerHTML
})

await page.setViewportSize({ width: 1200, height: 630 })
await page.setContent(`
<style>
  @font-face { font-family: Geist; src: local("Geist"), local("Helvetica Neue"); }
  * { margin: 0; box-sizing: border-box }
  body { width: 1200px; height: 630px; overflow: hidden; font-family: Geist, "Helvetica Neue", Arial, sans-serif;
         background: radial-gradient(ellipse at 72% 50%, #1b1530 0%, #07060c 65%); color: #f4f2ff; display: flex }
  .text { width: 520px; padding: 72px 0 72px 72px; display: flex; flex-direction: column; justify-content: center; gap: 22px }
  .logo { width: 72px; height: 72px }
  h1 { font-size: 60px; line-height: 1.02; letter-spacing: -1.5px; font-weight: 700 }
  p { font-size: 25px; line-height: 1.35; color: #b9b3d6 }
  small { font-size: 18px; color: #7d7799 }
  .tree { flex: 1; display: flex; align-items: center; justify-content: center }
  .tree svg { width: 640px; height: 640px }
</style>
<div class="text">
  <div class="logo">${svg}</div>
  <h1>QuestAway<br/>Tree Planner</h1>
  <p>Planifie ton arbre passif, importe ton save.json et garde tes builds.</p>
  <small>Outil de fan non officiel</small>
</div>
<div class="tree">${tree}</div>`)
await page.screenshot({ path: pub("og-image.png") })
console.log("og-image.png")
await browser.close()
