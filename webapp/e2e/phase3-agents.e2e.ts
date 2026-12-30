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

test("Orphie & Xixifu auto-associate signatures and preserve exact 2.496 energyRegen in custom panel mode", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")

  await selectAgentBySearch(page, "奥菲丝", "orphie_magusa", "奥菲丝")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("嚣枪喧焰")

  await selectAgentBySearch(page, "希希芙", "xixifu", "希希芙")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("鳞齿寻踪")

  // Switch back to Orphie and enter custom panel mode: idle shows panel-rounded 2.5,
  // while focusing reveals exact 2.496 and unchanged blur never writes back the rounded display value.
  await selectAgentBySearch(page, "奥菲丝", "orphie_magusa", "奥菲丝")
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "设置" }).click()
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  const energyInput = page.getByTestId("custom-stat-energyRegen").locator("input")
  await expect(energyInput).toHaveValue("2.5")
  await energyInput.focus()
  await expect(energyInput).toHaveValue("2.496")
  await energyInput.blur()
  await expect(energyInput).toHaveValue("2.5")

  await page.reload()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  const reloadedEnergyInput = page.getByTestId("custom-stat-energyRegen").locator("input")
  await expect(reloadedEnergyInput).toHaveValue("2.5")
  await reloadedEnergyInput.focus()
  await expect(reloadedEnergyInput).toHaveValue("2.496")
  await reloadedEnergyInput.blur()
  await expect(reloadedEnergyInput).toHaveValue("2.5")
})

test("built Browser Worker matches strict Top 10 for Orphie C6 and Xixifu C1 across Slot 6 ER% vs ATK% x set crossing", async ({ page }) => {
  test.setTimeout(90_000)
  const asset = readdirSync(path.join(root, "dist/pages/static/app")).find(name => /^optimizer\.worker-.*\.js$/.test(name))!
  const catalog = await loadCalculatorContext(root)
  const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 20, ice: 0, electric: 20, ether: 0, wind: 0 },
  }

  function makeCrossStore(fourPieceSetId: string, elementDmgStat: string) {
    const driveDiscs: any[] = []
    const mains: Array<[string, number] | null> = [
      null,
      ["hpFlat", 2200],
      ["atkFlat", 316],
      ["defFlat", 184],
      ["critDmg", 48],
      [elementDmgStat, 30],
    ]
    let seq = 1
    for (let slot = 1; slot <= 5; slot += 1) {
      const sets = slot <= 4 ? [fourPieceSetId, "swing_jazz"] : [fourPieceSetId, "swing_jazz", "woodpecker_electro"]
      for (let v = 0; v < sets.length; v += 1) {
        const [stat, value] = mains[slot]!
        driveDiscs.push({
          id: `p3-${fourPieceSetId}-${slot}-${v}`,
          ownerId: "default",
          partition: slot,
          setId: sets[v],
          rarity: "S",
          level: 15,
          maxLevel: 15,
          mainStat: { stat, value },
          subStats: [
            { stat: "critRate", value: 2.4 * (1 + (v % 3)) },
            { stat: "critDmg", value: 4.8 * (1 + ((slot + v) % 3)) },
            { stat: "atkPct", value: 3 * (1 + (v % 2)) },
          ].filter(s => s.stat !== stat),
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    for (const [stat, value] of [["energyRegen", 60], ["atkPct", 30]] as Array<[string, number]>) {
      for (const [setIdx, setId] of [fourPieceSetId, "swing_jazz", "woodpecker_electro"].entries()) {
        driveDiscs.push({
          id: `p3-${fourPieceSetId}-6-${stat}-${setIdx}`,
          ownerId: "default",
          partition: 6,
          setId,
          rarity: "S",
          level: 15,
          maxLevel: 15,
          mainStat: { stat, value },
          subStats: [
            { stat: "critRate", value: 4.8 + setIdx * 2.4 },
            { stat: "critDmg", value: 9.6 + (stat === "atkPct" ? 4.8 : 9.6) },
          ],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    return {
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "Phase3WorkerTest" }],
      imports: [],
      driveDiscLoadouts: [],
      driveDiscs,
    }
  }

  const orphie = catalog.agentsMap.get("orphie_magusa")
  const xixifu = catalog.agentsMap.get("xixifu")
  const cases = [
    {
      label: "orphie-c6",
      store: makeCrossStore("shadow_harmony", "fireDmg"),
      input: {
        agentId: "orphie_magusa",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1586",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:orphie_magusa.corePassive",
            "agent:orphie_magusa.additionalAbility",
            "agent:orphie_magusa.cinema.1",
            "agent:orphie_magusa.cinema.2",
            "agent:orphie_magusa.cinema.4",
            "wEngine:zzz_wiki_1586.self",
          ],
        },
        damage: { agentLevel: 60, ...resolveDefaultCalculationConfig(orphie.defaultCalculationConfig, 6, 0), target },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetId: "shadow_harmony",
          twoPieceSetId: "",
          mainStatLimits: { 4: ["critDmg"], 5: ["fireDmg"], 6: ["energyRegen", "atkPct"] },
          objective: "damage",
          topN: 10,
        },
      },
    },
    {
      label: "xixifu-c1",
      store: makeCrossStore("zzz_wiki_1552", "electricDmg"),
      input: {
        agentId: "xixifu",
        coreSkillLevel: "F",
        cinemaLevel: 1,
        wEngineId: "zzz_wiki_1941",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:xixifu.corePassive",
            "agent:xixifu.additionalAbility",
            "agent:xixifu.cinema.1",
            "agent:xixifu.skill.xixifu_erode_crit_rate",
            "agent:xixifu.skill.xixifu_ult_cold_blood_veil",
            "wEngine:zzz_wiki_1941.self",
          ],
        },
        damage: { agentLevel: 60, ...resolveDefaultCalculationConfig(xixifu.defaultCalculationConfig, 1, 0), target },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetId: "zzz_wiki_1552",
          twoPieceSetId: "",
          mainStatLimits: { 4: ["critDmg"], 5: ["electricDmg"], 6: ["energyRegen", "atkPct"] },
          objective: "damage",
          topN: 10,
        },
      },
    },
  ]

  const truth = cases.map(c => optimizeDriveDiscs(catalog, c.store, c.input))
  const serialized = JSON.stringify(catalog, (_key, value) => value instanceof Map ? { mapEntries: [...value] } : value)
  await page.route("**/__phase3_worker__", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Phase3 Worker</title>" }))
  await page.goto("/__phase3_worker__")

  const results = await page.evaluate(async ({ url, serialized, cases }) => {
    const worker = new Worker(url, { type: "module" })
    try {
      worker.postMessage({ type: "init-catalog", catalog: JSON.parse(serialized, (_key, v) => v?.mapEntries ? new Map(v.mapEntries) : v), catalogKey: "phase3-agents" })
      const out: any[] = []
      for (const c of cases) {
        out.push(await new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Worker timeout on ${c.label}`)), 30_000)
          worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)) }
          worker.onmessage = e => {
            if (e.data.type === "complete") { clearTimeout(timer); resolve(e.data.result) }
            if (e.data.type === "error") { clearTimeout(timer); reject(new Error(e.data.error)) }
          }
          worker.postMessage({ type: "start", runId: c.label, input: c.input, store: c.store })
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
