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

async function selectCinema(page: Page, label: string) {
  const field = page.locator("label.compact-field").filter({ has: page.getByText("影画", { exact: true }) }).first()
  await field.locator(".n-base-selection").click()
  await page.locator(".n-base-select-option:visible").filter({ hasText: label }).first().click()
}

test("Seed and Zhu Yuan search, signature W-Engines, cinema variant refresh, and persistence work on workbench", async ({ page, request }) => {
  const meta = await (await request.get("/api/meta")).json()
  const payload = meta.data ?? meta
  expect(payload.displayAgents.some((a: any) => a.id === "seed")).toBe(true)
  expect(payload.displayAgents.some((a: any) => a.id === "zhu_yuan")).toBe(true)
  expect(payload.displayWEngines.some((w: any) => w.id === "zzz_wiki_1553")).toBe(true)
  expect(payload.displayWEngines.some((w: any) => w.id === "zzz_wiki_211")).toBe(true)

  await page.goto("/")

  // 1. Seed: search by pinyin "xide", check signature W-Engine 机巧心种, switch 0 -> 1 -> 6 cinema & reload
  await selectAgentBySearch(page, "xide", "seed", "「席德」")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("机巧心种")
  await expect(page.locator(".card-opt-top")).toContainText("拂晓生花")

  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("0影双强攻轮切单轮个人输出")
  await page.keyboard.press("Escape")

  await selectCinema(page, "1 影")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("1影双强攻轮切单轮个人输出")
  await page.keyboard.press("Escape")

  await selectCinema(page, "6 影")
  await page.reload()
  await expect(page.locator(".agent-select")).toContainText("「席德」")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("6影双强攻轮切单轮个人输出")
  await page.keyboard.press("Escape")

  // 2. Zhu Yuan: search by initials "zy", check signature W-Engine 防暴者Ⅵ型, switch 0 -> 1 -> 6 cinema & reload
  await selectAgentBySearch(page, "zy", "zhu_yuan", "朱鸢")
  await expect(page.locator(".workbench-w-engine-section")).toContainText("防暴者Ⅵ型")
  await expect(page.locator(".card-opt-top")).toContainText("拂晓行纪")

  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("0影单次失衡满弹爆发")
  await page.getByTestId("calc-mode-single").click()
  await expect(page.getByTestId("skill-cat-cinema")).toHaveCount(0)
  await expect(page.getByTestId("skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots")).toHaveCount(0)
  await page.keyboard.press("Escape")

  await selectCinema(page, "1 影")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("1影单次失衡快速装填爆发")
  await page.keyboard.press("Escape")

  await selectCinema(page, "6 影")
  await page.reload()
  await expect(page.locator(".agent-select")).toContainText("朱鸢")
  await page.getByTestId("open-calculation-config").click()
  await expect(page.locator(".calculation-modal")).toContainText("6影单次失衡余温鹿弹爆发")

  // Verify player-selectable single-skill catalog exposes exact generated branch totals (361.9% physical 1+3, 880.7% ether 2+4+5, never 627.8%)
  // and unlocks C6 buckshot with clean Chinese label ("四枚额外以太鹿弹总伤", never "总总伤")
  await page.getByTestId("calc-mode-single").click()
  const physTotalBtn = page.getByTestId("skill-pick-basic-basic_dont_move_physical-__generated_hit_total")
  const etherTotalBtn = page.getByTestId("skill-pick-basic-basic_dont_move_ether-__generated_hit_total")
  await expect(physTotalBtn).toContainText("361.9%")
  await expect(etherTotalBtn).toContainText("880.7%")
  await expect(etherTotalBtn).not.toContainText("627.8%")
  await expect(page.getByTestId("skill-cat-cinema")).toBeVisible()
  const zyC6TotalBtn = page.getByTestId("skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots")
  await expect(zyC6TotalBtn).toContainText("四枚额外以太鹿弹总伤")
  await expect(zyC6TotalBtn).not.toContainText("总总伤")
  await page.keyboard.press("Escape")

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test("imports numeric-ID account snapshot for Seed (1461/14146) and Zhu Yuan (1241/14124)", async ({ page }) => {
  const snapshot = {
    format: "zzz-calculator-account-snapshot",
    version: 1,
    exportedAt: "2026-12-17T10:00:00.000Z",
    source: { name: "e2e-seed-zhu-yuan", version: "1.0.0", kind: "packet-capture" },
    skillLevelMode: "effective",
    driveDiscs: [
      {
        id: "disc-seed-1",
        uid: "u-seed-1",
        setId: 33300,
        slot: 1,
        rarity: "S",
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
      {
        id: "disc-zy-1",
        uid: "u-zy-1",
        setId: 34000,
        slot: 1,
        rarity: "S",
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 21103, value: 14.4 }],
      },
    ],
    wEngines: [
      { id: "we-seed", uid: "we-u-seed", wEngineId: 14146, level: 60, modification: 5, phase: 3 },
      { id: "we-zy", uid: "we-u-zy", wEngineId: 14124, level: 60, modification: 5, phase: 2 },
    ],
    agents: [
      {
        agentId: 1461,
        level: 60,
        mindscape: 2,
        coreSkill: "F",
        skills: { basic: 12, dodge: 11, assist: 11, special: 12, chain: 12 },
        equipped: { wEngineRef: "we-seed", driveDiscRefs: { "1": "disc-seed-1" } },
      },
      {
        agentId: 1241,
        level: 60,
        mindscape: 1,
        coreSkill: "F",
        skills: { basic: 12, dodge: 12, assist: 11, special: 12, chain: 12 },
        equipped: { wEngineRef: "we-zy", driveDiscRefs: { "1": "disc-zy-1" } },
      },
    ],
  }

  await page.goto("/import", { waitUntil: "networkidle" })
  const panel = page.locator('[data-layout-surface="account-snapshot-import"]')
  await panel.getByRole("button", { name: "直接粘贴 JSON 文本", exact: true }).click()
  await panel.getByLabel("账号快照 JSON 内容").locator("textarea").fill(JSON.stringify(snapshot))
  await panel.getByRole("button", { name: "解析预览", exact: true }).click()
  await expect(panel).toContainText("「席德」")
  await expect(panel).toContainText("朱鸢")
  await panel.getByRole("button", { name: "确认导入", exact: true }).click()
  await expect(panel).toContainText("导入完成")

  const savedBuild = await page.evaluate(() => JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}"))
  expect(savedBuild?.byOwner?.default?.byAgent?.seed).toMatchObject({
    cinemaLevel: 2,
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1553",
    wEngineModificationLevel: 3,
  })
  expect(savedBuild?.byOwner?.default?.byAgent?.zhu_yuan).toMatchObject({
    cinemaLevel: 1,
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_211",
    wEngineModificationLevel: 2,
  })
})

test("Seed and Zhu Yuan survive maintenance edit, save, and reload in disposable catalog", async ({ page, request }) => {
  const dataDir = process.env.ZZZ_CALCULATOR_DATA_DIR || ""
  const isDisposable = path.basename(dataDir).startsWith("zzz-agent-browser-")
    || path.basename(path.dirname(dataDir)).startsWith("zzz-agent-browser-")
  test.skip(!isDisposable, "Requires disposable maintenance catalog")

  const read = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const before = await read()
  const originalSeed = before.agents.agents.find((a: any) => a.id === "seed")
  const originalZhuYuan = before.agents.agents.find((a: any) => a.id === "zhu_yuan")

  try {
    await page.goto("/maintenance")
    for (const [id, displayName, newFaction] of [
      ["seed", "「席德」", "奥波勒斯小队（测试回读）"],
      ["zhu_yuan", "朱鸢", "刑侦特勤组（测试回读）"],
    ] as const) {
      await page.locator(".record-option").filter({ hasText: displayName }).click()
      const factionField = page.locator(".maintenance-field").filter({ has: page.getByText("阵营", { exact: true }) }).locator("input").first()
      await factionField.fill(newFaction)
      await factionField.blur()
      const saved = page.waitForResponse(r => r.url().endsWith("/api/maintenance/agents") && r.request().method() === "POST")
      await page.getByRole("button", { name: "保存", exact: true }).first().click()
      expect((await saved).ok()).toBe(true)
      await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
      await page.reload()
      const current = (await read()).agents.agents.find((a: any) => a.id === id)
      expect(current.faction).toBe(newFaction)
      expect(current.skillGroups).toHaveLength(4)
      expect(current.defaultCalculationConfig.variants).toHaveLength(2)
    }
  } finally {
    const cur1 = await read()
    expect((await request.post("/api/maintenance/agents", { headers: { "If-Match": `"${cur1.agentRevisions.seed}"` }, data: originalSeed })).ok()).toBe(true)
    const cur2 = await read()
    expect((await request.post("/api/maintenance/agents", { headers: { "If-Match": `"${cur2.agentRevisions.zhu_yuan}"` }, data: originalZhuYuan })).ok()).toBe(true)
  }
})

test("built Browser Worker matches strict Top 10 for Seed and Zhu Yuan at C0 and C6", async ({ page }) => {
  test.setTimeout(90_000)
  const asset = readdirSync(path.join(root, "dist/pages/static/app")).find(name => /^optimizer\.worker-.*\.js$/.test(name))!
  const catalog = await loadCalculatorContext(root)

  function buildSmallStore(set4: string, set2: string, elemStat: string) {
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const slotMains: Record<number, string[]> = {
      1: ["hpFlat"],
      2: ["atkFlat"],
      3: ["defFlat"],
      4: ["critRate", "critDmg"],
      5: [elemStat, "penRatio"],
      6: ["atkPct"],
    }
    const driveDiscs: any[] = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
      const setId = slot <= 4 ? set4 : set2
      for (let v = 0; v < 2; v++) {
        const main = slotMains[slot][v % slotMains[slot].length]
        driveDiscs.push({
          id: `bw_${set4}_${slot}_${v + 1}`,
          ownerId: "default",
          setId,
          partition: slot,
          rarity: "S",
          level: 15,
          maxLevel: 15,
          mainStat: { stat: main, value: maxMain[main] },
          subStats: [
            { stat: main === "critRate" ? "atkFlat" : "critRate", value: main === "critRate" ? 19 * (v + 1) : 2.4 * (v + 1) },
            { stat: main === "critDmg" ? "penFlat" : "critDmg", value: main === "critDmg" ? 9 * (v + 1) : 4.8 * (2 - v) },
          ],
          source: { type: "test", sequence: seq++ },
        })
      }
    }
    return {
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "WorkerTest" }],
      imports: [],
      driveDiscLoadouts: [],
      driveDiscs,
    }
  }

  const seedAgent = catalog.agentsMap.get("seed")
  const zyAgent = catalog.agentsMap.get("zhu_yuan")
  const seedStore = buildSmallStore("zzz_wiki_1552", "scanner-set-48ee0a14625f", "electricDmg")
  const zyStore = buildSmallStore("zzz_wiki_2029", "woodpecker_electro", "etherDmg")

  const cases = [
    {
      label: "seed-c0",
      store: seedStore,
      input: {
        agentId: "seed",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1553",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:seed.corePassive", "agent:seed.additionalAbility", "wEngine:zzz_wiki_1553.self", "driveDisc4pc:zzz_wiki_1552.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }, events: resolveDefaultCalculationConfig(seedAgent.defaultCalculationConfig, 0).events },
        settings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceSetIds: ["zzz_wiki_1552"], twoPieceSetIds: ["scanner-set-48ee0a14625f"], mainStatLimits: seedAgent.preferredDriveDiscs.mainStatLimits, topN: 10 },
      },
    },
    {
      label: "seed-c6",
      store: seedStore,
      input: {
        agentId: "seed",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1553",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:seed.corePassive", "agent:seed.additionalAbility", "agent:seed.cinema.1", "agent:seed.cinema.2", "agent:seed.cinema.4", "agent:seed.cinema.6", "wEngine:zzz_wiki_1553.self", "driveDisc4pc:zzz_wiki_1552.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }, events: resolveDefaultCalculationConfig(seedAgent.defaultCalculationConfig, 6).events },
        settings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceSetIds: ["zzz_wiki_1552"], twoPieceSetIds: ["scanner-set-48ee0a14625f"], mainStatLimits: seedAgent.preferredDriveDiscs.mainStatLimits, topN: 10 },
      },
    },
    {
      label: "zhu_yuan-c0",
      store: zyStore,
      input: {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:zhu_yuan.corePassive", "agent:zhu_yuan.additionalAbility", "wEngine:zzz_wiki_211.self", "driveDisc4pc:zzz_wiki_2029.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }, events: resolveDefaultCalculationConfig(zyAgent.defaultCalculationConfig, 0).events },
        settings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceSetIds: ["zzz_wiki_2029"], twoPieceSetIds: ["woodpecker_electro"], mainStatLimits: zyAgent.preferredDriveDiscs.mainStatLimits, topN: 10 },
      },
    },
    {
      label: "zhu_yuan-c6",
      store: zyStore,
      input: {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_211",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:zhu_yuan.corePassive", "agent:zhu_yuan.additionalAbility", "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4", "wEngine:zzz_wiki_211.self", "driveDisc4pc:zzz_wiki_2029.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }, events: resolveDefaultCalculationConfig(zyAgent.defaultCalculationConfig, 6).events },
        settings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceSetIds: ["zzz_wiki_2029"], twoPieceSetIds: ["woodpecker_electro"], mainStatLimits: zyAgent.preferredDriveDiscs.mainStatLimits, topN: 10 },
      },
    },
  ]

  const truth = cases.map(c => optimizeDriveDiscs(catalog, c.store, c.input))
  const serialized = JSON.stringify(catalog, (_key, value) => value instanceof Map ? { mapEntries: [...value] } : value)
  await page.route("**/__seed_zy_worker__", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Worker Check</title>" }))
  await page.goto("/__seed_zy_worker__")

  const results = await page.evaluate(async ({ url, serialized, cases }) => {
    const worker = new Worker(url, { type: "module" })
    try {
      worker.postMessage({ type: "init-catalog", catalog: JSON.parse(serialized, (_key, v) => v?.mapEntries ? new Map(v.mapEntries) : v), catalogKey: "seed-zhu-yuan" })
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
    expect(r.results.map((x: any) => x.driveDiscIdsBySlot)).toEqual(truth[idx].results.map((x: any) => x.driveDiscIdsBySlot))
    r.results.forEach((x: any, n: number) => expect(x.score).toBeCloseTo(truth[idx].results[n].score, 6))
  })
})
