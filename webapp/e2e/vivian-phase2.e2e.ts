import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"
import { readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../../backend/calculator.js"
import { optimizeDriveDiscs } from "../../backend/driveDiscOptimizer.js"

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

async function selectCompactField(page: Page, fieldLabel: string, optionLabel: string) {
  const field = page.locator("label.compact-field").filter({ has: page.getByText(fieldLabel, { exact: true }) }).first()
  await field.locator(".n-base-selection").click()
  await page.locator(".n-base-select-option:visible").filter({ hasText: optionLabel }).first().click()
}

test("Vivian Plan B workbench defaults (P6, no preselected teammates, single release), P0/C6 switching, reload, and C6->C2 fallback", async ({ page }) => {
  await page.goto("/")
  await selectAgentBySearch(page, "薇薇安", "vivian", "薇薇安·班希")

  // Signature W-Engine auto-associated; NO preselected teammates; P6 default
  await expect(page.locator(".workbench-w-engine-section")).toContainText("飞鸟星梦")
  await expect(page.getByTestId("workbench-teammate-slot-0")).toContainText("选择队友 1")
  await expect(page.getByTestId("workbench-teammate-slot-1")).toContainText("选择队友 2")
  const potentialField = page.locator("label.compact-field").filter({ has: page.getByText("潜能影像", { exact: true }) }).first()
  await expect(potentialField).toContainText("P6")

  // Default calculation config MUST remain single self-sourced Ether Corruption Release (core_passive), not expanded skillGroups
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("216.48%")
  await expect(page.locator(".calculation-modal")).toContainText("异放倍率提升修正")
  await expect(page.locator(".calculation-modal")).toContainText("× 1.65")

  // Verify 3 practical skill groups are exposed in custom rotation preset menu
  await page.getByTestId("calc-mode-custom").click()
  await page.getByTestId("custom-add-preset-btn").click()
  const presetMenu = page.getByTestId("custom-preset-menu")
  await expect(presetMenu).toBeVisible()
  await expect(presetMenu.getByTestId("custom-preset-item-ex_three_stage_chain")).toBeVisible()
  await expect(presetMenu.getByTestId("custom-preset-item-off_field_featherbloom_release")).toBeVisible()
  await expect(presetMenu.getByTestId("custom-preset-item-ultimate_suspension_combo")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")

  // Switch Potential to P0: releaseMultiplierBonus removed (216.48% -> 131.2%), yet P1 move remains manually selectable
  await selectCompactField(page, "潜能影像", "P0 · 关闭 / 未激发")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("131.2%")
  await expect(page.locator(".calculation-modal")).not.toContainText("异放倍率提升修正")
  await page.getByTestId("calc-mode-single").click()
  await expect(page.getByTestId("skill-pick-special-ex_special_fluttering_frock_plunge-damage")).toBeVisible()
  await page.keyboard.press("Escape")

  // Switch back to P6 and C6: unlock 5 C6 Guard Feather profiles, select 5-feather (1,407.12%), save & reload
  await selectCompactField(page, "潜能影像", "P6")
  await selectCompactField(page, "影画", "6 影")
  await page.getByTestId("open-calculation-config").click()
  await page.getByTestId("calc-mode-custom").click()
  await page.getByTestId("custom-event-edit-0").click()
  const profileSelector = page.locator('[aria-label="异放倍率方案"]')
  await profileSelector.locator(".n-base-selection").click()
  await expect(page.locator(".n-base-select-option:visible")).toHaveCount(6)
  await page.locator(".n-base-select-option:visible").filter({ hasText: /5点护羽/ }).first().click()
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("1,407.12%")
  await page.getByRole("button", { name: "保存配置", exact: true }).click()

  await page.reload()
  await expect(page.locator(".agent-select")).toContainText("薇薇安·班希")
  await expect(potentialField).toContainText("P6")
  await page.getByTestId("open-calculation-config").click()
  await page.getByTestId("custom-event-edit-0").click()
  await expect(profileSelector).toContainText("5点护羽")
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("1,407.12%")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(page.locator(".calculation-modal")).toHaveCount(0)

  // Lower Cinema from 6 to 2: C6-only profile must automatically fall back to unlocked core_passive (281.424%)
  // and hide the profile dropdown because only 1 unlocked profile remains below C6
  await selectCompactField(page, "影画", "2 影")
  await page.getByTestId("open-calculation-config").click()
  await page.getByTestId("custom-event-edit-0").click()
  await expect(profileSelector).toHaveCount(0)
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("281.424%")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(page.locator(".calculation-modal")).toHaveCount(0)

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test("Legacy Vivian explicit P0 saved build is preserved over P6 default", async ({ page }) => {
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("vivian-legacy-p0-seeded")) return
    sessionStorage.setItem("vivian-legacy-p0-seeded", "1")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "vivian",
          byAgent: {
            vivian: {
              cinemaLevel: 0,
              potentialLevel: 0,
            },
          },
        },
      },
    }))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/")
  await expect(page.locator(".agent-select")).toContainText("薇薇安·班希")
  const potentialField = page.locator("label.compact-field").filter({ has: page.getByText("潜能影像", { exact: true }) }).first()
  await expect(potentialField).toContainText("P0 · 关闭 / 未激发")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator('[data-layout-field="event-multiplier"]')).toContainText("131.2%")
})

test("built Browser Worker matches strict Top 10 for Vivian C2 P6 and C6 P6 5-feather", async ({ page }) => {
  test.setTimeout(90_000)
  const asset = readdirSync(path.join(root, "dist/pages/static/app")).find(name => /^optimizer\.worker-.*\.js$/.test(name))!
  const catalog = await loadCalculatorContext(root)
  const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat

  const slotMains: Record<number, string[]> = {
    1: ["hpFlat"],
    2: ["atkFlat"],
    3: ["defFlat"],
    4: ["anomalyProficiency", "atkPct"],
    5: ["etherDmg", "penRatio"],
    6: ["atkPct", "anomalyMastery"],
  }
  const driveDiscs: any[] = []
  let seq = 1
  for (let slot = 1; slot <= 6; slot++) {
    const setId = slot <= 4 ? "phaethons_melody" : "chaotic_metal"
    for (let v = 0; v < 2; v++) {
      const main = slotMains[slot][v % slotMains[slot].length]
      driveDiscs.push({
        id: `vivian_bw_${slot}_${v + 1}`,
        ownerId: "default",
        setId,
        partition: slot,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: main, value: maxMain[main] },
        subStats: [
          { stat: main === "anomalyProficiency" ? "atkFlat" : "anomalyProficiency", value: main === "anomalyProficiency" ? 19 * (v + 1) : 9 * (v + 2) },
          { stat: main === "atkPct" ? "penFlat" : "atkPct", value: main === "atkPct" ? 9 * (v + 1) : 3 * (2 - v) },
        ],
        source: { type: "test", sequence: seq++ },
      })
    }
  }
  const store = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "VivianWorkerTest" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs,
  }

  const cases = [
    {
      label: "vivian-c2-p6",
      input: {
        agentId: "vivian",
        coreSkillLevel: "F",
        cinemaLevel: 2,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1277",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:vivian.corePassive",
            "agent:vivian.additionalAbility",
            "agent:vivian.cinema.1",
            "agent:vivian.cinema.2",
            "wEngine:zzz_wiki_1277.self",
            "driveDisc4pc:phaethons_melody.self",
          ],
        },
        damage: {
          mode: "custom",
          selectedEventId: "rel",
          events: [{
            id: "rel",
            kind: "anomaly",
            settlementType: "release",
            anomalyEffect: "corruption",
            count: 1,
            stunned: true,
            triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
            anomalySource: { actorRef: { agentId: "vivian" } },
          }],
        },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetIds: ["phaethons_melody"],
          twoPieceSetIds: ["chaotic_metal"],
          mainStatLimits: { 4: ["anomalyProficiency", "atkPct"], 5: ["etherDmg", "penRatio"], 6: ["atkPct", "anomalyMastery"] },
          topN: 10,
        },
      },
    },
    {
      label: "vivian-c6-p6-f5",
      input: {
        agentId: "vivian",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1277",
        wEngineModificationLevel: 1,
        combatBuffs: {
          activeBuffIds: [
            "agent:vivian.corePassive",
            "agent:vivian.additionalAbility",
            "agent:vivian.cinema.1",
            "agent:vivian.cinema.2",
            "agent:vivian.cinema.4",
            "agent:vivian.cinema.6",
            "wEngine:zzz_wiki_1277.self",
            "driveDisc4pc:phaethons_melody.self",
          ],
        },
        damage: {
          mode: "custom",
          selectedEventId: "rel",
          events: [{
            id: "rel",
            kind: "anomaly",
            settlementType: "release",
            anomalyEffect: "corruption",
            count: 1,
            stunned: true,
            triggerActorRef: { agentId: "vivian", profileId: "cinema6_special_release_5" },
            anomalySource: { actorRef: { agentId: "vivian" } },
          }],
        },
        settings: {
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
          fourPieceSetIds: ["phaethons_melody"],
          twoPieceSetIds: ["chaotic_metal"],
          mainStatLimits: { 4: ["anomalyProficiency", "atkPct"], 5: ["etherDmg", "penRatio"], 6: ["atkPct", "anomalyMastery"] },
          topN: 10,
        },
      },
    },
  ]

  const truth = cases.map(c => optimizeDriveDiscs(catalog, store, c.input))
  const serialized = JSON.stringify(catalog, (_key, value) => value instanceof Map ? { mapEntries: [...value] } : value)
  await page.route("**/__vivian_worker__", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Vivian Worker</title>" }))
  await page.goto("/__vivian_worker__")

  const results = await page.evaluate(async ({ url, serialized, cases, store }) => {
    const worker = new Worker(url, { type: "module" })
    try {
      worker.postMessage({ type: "init-catalog", catalog: JSON.parse(serialized, (_key, v) => v?.mapEntries ? new Map(v.mapEntries) : v), catalogKey: "vivian-phase2" })
      const out: any[] = []
      for (const c of cases) {
        out.push(await new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Worker timeout on ${c.label}`)), 30_000)
          worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)) }
          worker.onmessage = e => {
            if (e.data.type === "complete") { clearTimeout(timer); resolve(e.data.result) }
            if (e.data.type === "error") { clearTimeout(timer); reject(new Error(e.data.error)) }
          }
          worker.postMessage({ type: "start", runId: c.label, input: c.input, store, settings: { yieldIntervalMs: 0, progressIntervalMs: 0 } })
        }))
      }
      return out
    } finally {
      worker.terminate()
    }
  }, { url: `/static/app/${asset}`, serialized, cases, store })

  results.forEach((r: any, idx: number) => {
    expect(r.results.map((x: any) => x.driveDiscIdsBySlot)).toEqual(truth[idx].results.map((x: any) => x.driveDiscIdsBySlot))
    r.results.forEach((x: any, n: number) => expect(x.score).toBeCloseTo(truth[idx].results[n].score, 6))
  })
  expect(results[1].results[0].score).toBeGreaterThan(results[0].results[0].score * 5)
})

test("Vivian survives maintenance save and reload in disposable catalog", async ({ page, request }) => {
  const dataDir = process.env.ZZZ_CALCULATOR_DATA_DIR || ""
  const isDisposable = path.basename(dataDir).startsWith("zzz-agent-browser-")
    || path.basename(path.dirname(dataDir)).startsWith("zzz-agent-browser-")
  test.skip(!isDisposable, "Requires disposable maintenance catalog")

  const read = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const original = (await read()).agents.agents.find((a: any) => a.id === "vivian")

  try {
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "薇薇安" }).click()
    const factionField = page.locator(".maintenance-field").filter({ has: page.getByText("阵营", { exact: true }) }).locator("input").first()
    await factionField.fill("反舌鸟（二期回读测试）")
    await factionField.blur()
    const saved = page.waitForResponse(r => r.url().endsWith("/api/maintenance/agents") && r.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saved).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    const current = (await read()).agents.agents.find((a: any) => a.id === "vivian")
    expect(current.faction).toBe("反舌鸟（二期回读测试）")
    expect(current.potentialVision?.defaultLevel).toBe(6)
    expect(current.skillGroups).toHaveLength(3)
    expect(current.anomalyReleaseProfiles).toHaveLength(6)
    expect(current.anomalyReleaseProfiles.every((p: any) => p.resultMode === "fixedAnomalyMultiplier")).toBe(true)
    expect(current.defaultCalculationConfig).toBeUndefined()
  } finally {
    const cur = await read()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${cur.agentRevisions.vivian}"` },
      data: original,
    })).ok()).toBe(true)
  }
})
