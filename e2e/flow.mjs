import { chromium, devices } from "playwright"
import assert from "node:assert/strict"

const URL = process.env.APP_URL ?? "http://localhost:5179/"
const OUT = process.env.E2E_OUT ?? (await import("node:os")).tmpdir()
const browser = await chromium.launch({ channel: "chrome" })
const vb = (page) => page.$eval("main svg.touch-none", (s) => s.getAttribute("viewBox").split(" ").map(Number))
const svgCenter = async (page) => {
  const b = await page.locator("main svg.touch-none").boundingBox()
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const clickNode = async (page, id) => {
  const b = await page.locator(`circle[data-id="${id}"]`).boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}
const badges = (page) => page.locator("aside [data-slot=badge]").allInnerTexts()
const profiles = async (page) => {
  await page.getByRole("combobox", { name: "Profil" }).click()
  const names = await page.getByRole("option").allInnerTexts()
  await page.keyboard.press("Escape")
  return names.map((n) => n.replace(/\s+/g, " ").trim())
}

// Map navigation at phone width with a mouse.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(URL)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const c = await svgCenter(page)
  await page.mouse.move(c.x, c.y)
  let before = await vb(page)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(100)
  let after = await vb(page)
  assert.equal(after[2], before[2], "scrolling keeps the zoom")
  assert.ok(after[1] > before[1], "scrolling down moves the view south")
  console.log("wheel pans south", before[1], "->", after[1])

  before = after
  await page.keyboard.down("Control")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("Control")
  await page.waitForTimeout(100)
  after = await vb(page)
  assert.ok(after[2] < before[2], "ctrl + wheel zooms in")
  console.log("ctrl+wheel zooms", before[2], "->", after[2])

  before = after
  await page.mouse.move(c.x, c.y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(c.x, c.y - i * 15)
  await page.mouse.up()
  after = await vb(page)
  assert.ok(after[1] > before[1], "dragging up moves the view south")
  console.log("drag pans south", before[1], "->", after[1])

  await page.getByRole("button", { name: "Recentrer" }).click()
  console.log("recentre", await vb(page))

  await page.getByRole("button", { name: "Plein écran" }).click()
  const box = await page.locator("main").boundingBox()
  assert.deepEqual([box.width, box.height], [390, 844], "fullscreen map covers the viewport")
  await page.screenshot({ path: `${OUT}/fullscreen-phone.png` })
  await page.keyboard.press("Escape")
  assert.ok((await page.locator("main").boundingBox()).height < 844, "Escape leaves fullscreen")
  console.log("fullscreen ok")
  await page.close()
}

// Profile lifecycle on desktop.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  await page.goto(URL)
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await page.getByRole("button", { name: "Nouveau profil vide" }).click()
  await clickNode(page, 417)
  assert.deepEqual(await badges(page), ["34 / 100 points", "66 restants"])

  await page.getByRole("button", { name: "Nouveau profil" }).click()
  assert.deepEqual(await badges(page), ["0 / 100 points", "100 restants"])
  assert.deepEqual(await profiles(page), ["Profil 1 héros", "Profil 2 1 héros"])

  const name = page.getByRole("textbox", { name: "Nom du profil" })
  await name.fill("Mage glace")
  await name.press("Enter")
  await page.getByRole("combobox", { name: "Classe" }).click()
  await page.getByRole("option", { name: "Mage" }).click()
  await clickNode(page, 2012)
  const iceBadges = await badges(page)

  await page.getByRole("combobox", { name: "Profil" }).click()
  await page.getByRole("option", { name: /^Profil/ }).click()
  assert.deepEqual(await badges(page), ["34 / 100 points", "66 restants"], "first profile kept its tree")

  await page.getByRole("button", { name: "Actions du profil" }).click()
  await page.getByRole("menuitem", { name: "Dupliquer" }).click()
  assert.deepEqual(await profiles(page), ["Profil 1 héros", "Profil (copie) 1 héros", "Mage glace 1 héros"])

  await page.getByRole("button", { name: "Ajouter un héros" }).click()
  assert.deepEqual(await badges(page), ["0 / 100 points", "100 restants"])
  await page.getByRole("combobox", { name: "Héros" }).click()
  const heroOptions = await page.getByRole("option").allInnerTexts()
  await page.keyboard.press("Escape")
  console.log("heroes in copy:", heroOptions)

  await page.getByRole("combobox", { name: "Profil" }).click()
  await page.getByRole("option", { name: /Mage glace/ }).click()
  await page.getByRole("button", { name: "Actions du profil" }).click()
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Exporter en JSON" }).click()])
  const file = `${OUT}/${download.suggestedFilename()}`
  await download.saveAs(file)
  console.log("exported", download.suggestedFilename())

  await page.getByRole("button", { name: "Actions du profil" }).click()
  await page.getByRole("menuitem", { name: "Supprimer" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer" }).click()
  assert.deepEqual(await profiles(page), ["Profil 1 héros", "Profil (copie) 2 héros"])

  await page.locator('input[type=file]').setInputFiles(file)
  assert.deepEqual(await profiles(page), ["Profil 1 héros", "Profil (copie) 2 héros", "Mage glace 1 héros"])
  assert.deepEqual(await badges(page), iceBadges, "re-imported profile has the same tree")
  assert.equal(await page.getByRole("combobox", { name: "Classe" }).innerText(), "Mage")

  await page.reload()
  assert.deepEqual(await profiles(page), ["Profil 1 héros", "Profil (copie) 2 héros", "Mage glace 1 héros"], "profiles survive a reload")
  await page.screenshot({ path: `${OUT}/profiles-desktop.png` })
  console.log("profile lifecycle ok")
  await ctx.close()
}

// Touch drag on a phone still pans.
{
  const ctx = await browser.newContext({ ...devices["iPhone 13"] })
  const page = await ctx.newPage()
  await page.goto(URL)
  const cdp = await ctx.newCDPSession(page)
  const c = await svgCenter(page)
  const before = await vb(page)
  const t = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: c.x, y }] })
  await t("touchStart", c.y)
  for (let i = 1; i <= 10; i++) await t("touchMove", c.y - i * 15)
  await t("touchEnd")
  const after = await vb(page)
  assert.ok(after[1] > before[1] && after[2] === before[2], "finger drag pans without zooming")
  console.log("touch drag pans", before[1], "->", after[1])
  await ctx.close()
}
await browser.close()
console.log("ALL OK")
