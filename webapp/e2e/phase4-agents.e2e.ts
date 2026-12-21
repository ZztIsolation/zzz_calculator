import { expect, test, type Page } from "@playwright/test"
import { readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../../backend/calculator.js"
import { optimizeDriveDiscs } from "../../backend/driveDiscOptimizer.js"
import { resolveDefaultCalculationConfig } from "../../core/defaultCalculationConfig.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

async function selectAgentBySearch(page: Page, query: string, agentId: string, expectedLabel: string) {
  const control = page.locator(".agent-select")
  await control.getByTestId("agent-select-trigger").click()
  const modal = page.getByTestId("agent-picker-modal")
  await expect(modal).toBeVisible()
  const searchInput = modal.locator('[data-testid="agent-picker-search"] input')
  await searchInput.fill(query)
  const card = modal.locator(`[data-testid="agent-picker-grid"] [data-agent-id="${agentId}"]`)
  await expect(card).toBeVisible()
  await card.click()
  await expect(control).toContainText(expectedLabel)
  await expect(modal).toHaveCount(0)
}

test("Soldier 0 - Anby and Grace auto-associate signatures, default to P6, and preserve selection across reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")

  await selectAgentBySearch(page, "零号安比", "soldier_0_anby", "零号·安比")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("牺牲洁纯")
  const potentialField = page.locator("label.compact-field").filter({ has: page.getByText("潜能影像", { exact: true }) }).first()
  await expect(potentialField).toContainText("P6")

  await selectAgentBySearch(page, "格莉丝", "grace_howard", "格莉丝")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("嵌合编译器")
  await expect(potentialField).toContainText("P6")

  await page.reload()
  await expect(page.locator(".agent-select")).toContainText("格莉丝")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("嵌合编译器")
})

test("Hugo keeps the same rotation and Totalize settings across Mindscapes and reload", async ({ page }) => {
  await page.goto("/")
  await selectAgentBySearch(page, "雨果", "hugo_vlad", "雨果")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("千面日陨")
  const core = page.locator('[data-buff-id="agent:hugo_vlad.corePassive"]')
  const seconds = core.locator(".runtime-metric").filter({ hasText: "剩余失衡时间" }).locator("input")
  const teammates = core.locator(".runtime-metric").filter({ hasText: "击破队友人数" }).locator("input")
  async function openCore() {
    await page.getByTestId("open-character-config").click()
    await expect(core).toBeVisible()
    if (!await seconds.isVisible()) await core.locator(".buff-expand-toggle").click()
  }
  await openCore()
  const extra = page.locator('[data-buff-id="agent:hugo_vlad.additionalAbility"]')
  await expect(extra).toBeVisible()
  await expect(extra.locator(".buff-effect-summary")).not.toContainText("非失衡时")
  await expect(seconds).toHaveValue("10")
  await expect(teammates).toHaveValue("2")
  await seconds.fill("4.5")
  await seconds.blur()
  await teammates.fill("1")
  await teammates.blur()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(core).toBeHidden()
  const cinema = page.locator(".build-profile-grid .compact-field").filter({ hasText: "影画" })
  const damage = page.locator(".summary-bar .summary-value")
  const readDamage = async () => Number((await damage.innerText()).replaceAll(",", ""))
  await expect(cinema).toContainText("0 影")
  await expect(damage).toHaveText(/^[\d,]+$/)
  for (const level of [1, 2]) {
    const previous = await readDamage()
    await cinema.locator(".n-base-selection").click()
    await page.locator(".n-base-select-option:visible").filter({ hasText: `${level} 影` }).click()
    await expect(cinema).toContainText(`${level} 影`)
    await expect.poll(readDamage).toBeGreaterThan(previous)
  }
  await page.reload()
  await expect(cinema).toContainText("2 影")
  await expect(page.getByText(/命运戏法.*×4/).first()).toBeVisible()
  await openCore()
  await expect(seconds).toHaveValue("4.5")
  await expect(teammates).toHaveValue("1")
  await expect(core).toContainText("2260")
})

test("built Browser Worker matches strict Top 10 for Soldier 0 - Anby, Grace and Hugo", async ({ page }) => {
  test.setTimeout(90_000)
  const asset = readdirSync(path.join(root, "dist/pages/static/app")).find(name => /^optimizer\.worker-.*\.js$/.test(name))!
  const catalog = await loadCalculatorContext(root)
  const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 20, ether: 0, wind: 0 },
  }

  function makeAnbyStore() {
    const driveDiscs: any[] = []
    const BRANCH = "scanner-set-48ee0a14625f"
    let seq = 1
    for (let slot = 1; slot <= 3; slot += 1) {
      const main = slot === 1 ? ["hpFlat", 2200] : (slot === 2 ? ["atkFlat", 316] : ["defFlat", 184])
      for (const [v, setId] of ["shadow_harmony", BRANCH].entries()) {
        driveDiscs.push({
          id: `p4a-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
          mainStat: { stat: main[0], value: main[1] },
          subStats: [{ stat: "critRate", value: 2.4 * (1 + (slot + v) % 3) }, { stat: "critDmg", value: 4.8 * (1 + v) }, { stat: "atkPct", value: 3 + v * 3 }],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    for (const [stat, value] of [["critDmg", 48], ["critRate", 24]] as Array<[string, number]>) {
      for (const [si, setId] of ["shadow_harmony", BRANCH, "woodpecker_electro"].entries()) {
        driveDiscs.push({
          id: `p4a-4-${stat}-${si}`, ownerId: "default", partition: 4, setId, rarity: "S", level: 15, maxLevel: 15,
          mainStat: { stat, value },
          subStats: [{ stat: stat === "critRate" ? "critDmg" : "critRate", value: stat === "critRate" ? 9.6 + si * 4.8 : 4.8 + si * 2.4 }],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    for (const [si, setId] of ["shadow_harmony", BRANCH, "woodpecker_electro"].entries()) {
      driveDiscs.push({
        id: `p4a-5-${si}`, ownerId: "default", partition: 5, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: si === 2 ? "penRatio" : "electricDmg", value: si === 2 ? 24 : 30 },
        subStats: [{ stat: "critRate", value: 4.8 + si * 2.4 }, { stat: "critDmg", value: 9.6 }],
        source: { type: "test", sequence: seq++ },
      })
      driveDiscs.push({
        id: `p4a-6-${si}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30 },
        subStats: [{ stat: "critRate", value: 2.4 + si * 2.4 }, { stat: "critDmg", value: 14.4 - si * 4.8 }],
        source: { type: "test", sequence: seq++ },
      })
    }
    return { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "AnbyWorker" }], imports: [], driveDiscLoadouts: [], driveDiscs }
  }

  function makeGraceStore() {
    const driveDiscs: any[] = []
    let seq = 1
    for (let slot = 1; slot <= 3; slot += 1) {
      const main = slot === 1 ? ["hpFlat", 2200] : (slot === 2 ? ["atkFlat", 316] : ["defFlat", 184])
      for (const [v, setId] of ["freedom_blues", "chaos_jazz"].entries()) {
        driveDiscs.push({
          id: `p4g-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
          mainStat: { stat: main[0], value: main[1] },
          subStats: [{ stat: "anomalyProficiency", value: 9 * (2 + ((slot + v) % 3)) }, { stat: "atkPct", value: 3 * (1 + v) }],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
      driveDiscs.push({
        id: `p4g-4-${si}`, ownerId: "default", partition: 4, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: "anomalyProficiency", value: 92 },
        subStats: [{ stat: "atkPct", value: 3 + si * 3 }, { stat: "penFlat", value: 9 * (3 - si) }],
        source: { type: "test", sequence: seq++ },
      })
    }
    for (const [stat, value] of [["electricDmg", 30], ["penRatio", 24]] as Array<[string, number]>) {
      for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
        driveDiscs.push({
          id: `p4g-5-${stat}-${si}`, ownerId: "default", partition: 5, setId, rarity: "S", level: 15, maxLevel: 15,
          mainStat: { stat, value },
          subStats: [{ stat: "anomalyProficiency", value: 18 + si * 9 }, { stat: "atkPct", value: 3 + (2 - si) * 3 }],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
      driveDiscs.push({
        id: `p4g-6-${si}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: si === 0 ? "anomalyMastery" : "atkPct", value: 30 },
        subStats: [{ stat: "anomalyProficiency", value: 27 - si * 9 }, { stat: "penFlat", value: 9 + si * 9 }],
        source: { type: "test", sequence: seq++ },
      })
    }
    return { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "GraceWorker" }], imports: [], driveDiscLoadouts: [], driveDiscs }
  }

  const anby = catalog.agentsMap.get("soldier_0_anby")
  const grace = catalog.agentsMap.get("grace_howard")
  const hugoStore = makeAnbyStore()
  for (const disc of hugoStore.driveDiscs) {
    if (disc.setId === "shadow_harmony") disc.setId = "hormone_punk"
    if (disc.mainStat.stat === "electricDmg") disc.mainStat.stat = "iceDmg"
  }
  const cases = [
    {
      label: "hugo-c1",
      store: hugoStore,
      input: {
        agentId: "hugo_vlad", coreSkillLevel: "F", cinemaLevel: 1,
        wEngineId: "zzz_wiki_1305", wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: ["agent:hugo_vlad.corePassive", "agent:hugo_vlad.additionalAbility",
            "agent:hugo_vlad.skill.echo", "agent:hugo_vlad.cinema.1", "wEngine:zzz_wiki_1305.self"],
        },
        damage: { agentLevel: 60, ...resolveDefaultCalculationConfig(catalog.agentsMap.get("hugo_vlad").defaultCalculationConfig, 1), target },
        settings: {
          algorithm: "exact-super-bound", enableUpperBoundPruning: true,
          fourPieceSetId: "hormone_punk", twoPieceSetId: "",
          mainStatLimits: { 4: ["critDmg", "critRate"], 5: ["iceDmg", "penRatio"], 6: ["atkPct"] },
          objective: "damage", topN: 10,
        },
      },
    },
    {
      label: "s0anby-c6",
      store: makeAnbyStore(),
      input: {
        agentId: "soldier_0_anby",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1197",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:soldier_0_anby.corePassive",
            "agent:soldier_0_anby.additionalAbility",
            "agent:soldier_0_anby.cinema.2",
            "agent:soldier_0_anby.cinema.4",
            "wEngine:zzz_wiki_1197.self",
          ],
        },
        damage: { agentLevel: 60, ...resolveDefaultCalculationConfig(anby.defaultCalculationConfig, 6, 6), target },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetId: "shadow_harmony",
          twoPieceSetId: "",
          mainStatLimits: { 4: ["critDmg", "critRate"], 5: ["electricDmg", "penRatio"], 6: ["atkPct"] },
          objective: "damage",
          topN: 10,
        },
      },
    },
    {
      label: "grace-c6",
      store: makeGraceStore(),
      input: {
        agentId: "grace_howard",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_214",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:grace_howard.corePassive",
            "agent:grace_howard.additionalAbility",
            "agent:grace_howard.cinema.2",
            "agent:grace_howard.cinema.6",
            "wEngine:zzz_wiki_214.self",
          ],
        },
        damage: { agentLevel: 60, ...resolveDefaultCalculationConfig(grace.defaultCalculationConfig, 6, 6), target },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetId: "freedom_blues",
          twoPieceSetId: "",
          mainStatLimits: { 4: ["anomalyProficiency"], 5: ["electricDmg", "penRatio"], 6: ["anomalyMastery", "atkPct"] },
          objective: "damage",
          topN: 10,
        },
      },
    },
  ]

  const truth = cases.map(c => optimizeDriveDiscs(catalog, c.store, c.input))
  const serialized = JSON.stringify(catalog, (_key, value) => value instanceof Map ? { mapEntries: [...value] } : value)
  await page.route("**/__phase4_worker__", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Phase4 Worker</title>" }))
  await page.goto("/__phase4_worker__")

  const results = await page.evaluate(async ({ url, serialized, cases }) => {
    const worker = new Worker(url, { type: "module" })
    try {
      worker.postMessage({ type: "init-catalog", catalog: JSON.parse(serialized, (_key, v) => v?.mapEntries ? new Map(v.mapEntries) : v), catalogKey: "phase4-agents" })
      const out: any[] = []
      for (const c of cases) {
        out.push(await new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Worker timeout on ${c.label}`)), 30_000)
          worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)) }
          worker.onmessage = e => {
            if (e.data.type === "complete") { clearTimeout(timer); resolve(e.data.result) }
            if (e.data.type === "error") { clearTimeout(timer); reject(new Error(e.data.error)) }
          }
          worker.postMessage({ type: "start", runId: c.label, input: c.input, store: c.store, settings: { yieldIntervalMs: 0, progressIntervalMs: 0 } })
        }))
      }
      return out
    } finally {
      worker.terminate()
    }
  }, { url: `/static/app/${asset}`, serialized, cases })

  results.forEach((r: any, idx: number) => {
    expect(r.metrics.strictExact).toBe(true)
    expect(r.metrics.prunedBySuperBound).toBeGreaterThan(0)
    expect(r.results.map((x: any) => x.driveDiscIdsBySlot)).toEqual(truth[idx].results.map((x: any) => x.driveDiscIdsBySlot))
    r.results.forEach((x: any, n: number) => expect(x.score).toBeCloseTo(truth[idx].results[n].score, 6))
  })
})
