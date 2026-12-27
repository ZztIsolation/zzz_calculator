import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"
import { maintenanceSandbox } from "./maintenance-sandbox"

const R_CORE = "robin.core_polyphonic_resonance"
const R_ADD = "robin.additional_accent_resonance"
const R_C1 = "robin.cinema_1.symphonic_blessing"
const R_C2 = "robin.cinema_2.diligent_effort"
const R_C6 = "robin.cinema_6.sky_bird_destination"
const Y_C1 = "yaojiayin.cinema_1.enemy_res_reduction"
const Z_C1 = "zhao.cinema_1.off_field_res_ignore"

async function openTeamBuffModal(page: Page) {
  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
}

async function openCharacterBuffModal(page: Page) {
  await page.getByTestId("open-character-config").click()
  await expect(page.getByTestId("character-master-rail")).toBeVisible()
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
}

function readZhuCfg() {
  const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
  return doc.byOwner?.default?.byAgent?.zhu_yuan ?? {}
}

test("4E teammate modal preserves linked Robin/Yaojiayin/Zhao explicit coverage 0, partial stacks & coverage across cancel/apply/reload", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc, ids }) => {
    if (sessionStorage.getItem("phase4e-team-seeded")) return
    sessionStorage.setItem("phase4e-team-seeded", "1")
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "zhu_yuan",
          byAgent: {
            zhu_yuan: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
              buffPickerState: {
                origin: "legacyUser",
                teammateSlots: [
                  { teammateId: "robin", cinemaLevel: 2 },
                  { teammateId: "zhao", cinemaLevel: 1 },
                ],
              },
              combat: {
                activeBuffIds: [ids.rCore, ids.rAdd, ids.rC1, ids.rC2, ids.zC1],
                runtimeInputs: {
                  [ids.rC1]: { effects: { robin_cinema_1_def_ignore: { coverage: 0, coverageManual: true } } },
                  [ids.zC1]: { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: 0.3, coverageManual: true } } },
                },
                manuallyUncheckedDefaultBuffIds: ["agent:zhu_yuan.corePassive", "agent:zhu_yuan.additionalAbility"],
              },
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, {
    defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY,
    defaultAppliedDoc: appliedDefaultAgentDocument(),
    ids: { rCore: R_CORE, rAdd: R_ADD, rC1: R_C1, rC2: R_C2, zC1: Z_C1 },
  })

  await page.goto("/")
  await openTeamBuffModal(page)

  const rC1Card = page.locator(`[data-buff-id="${R_C1}"]`).first()
  const zC1Card = page.locator(`[data-buff-id="${Z_C1}"]`).first()
  await expect(rC1Card).toHaveClass(/is-selected/)
  await expect(zC1Card).toHaveClass(/is-selected/)
  await expect(rC1Card.locator(".rule-coverage-control input").first()).toHaveValue("0")
  await expect(zC1Card.locator(".rule-coverage-control input").first()).toHaveValue("30")

  // Linked Robin additional displays 800 ATK.
  const rAddCard = page.locator(`[data-buff-id="${R_ADD}"]`).first()
  await expect(rAddCard).toContainText("800")

  for (const width of [1152, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Draft edit to 80 then Cancel: UI reopens at 0 and localStorage stays 0.
  await rC1Card.locator(".rule-coverage-control input").first().fill("80")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await openTeamBuffModal(page)
  await expect(page.locator(`[data-buff-id="${R_C1}"]`).first().locator(".rule-coverage-control input").first()).toHaveValue("0")

  // Set 80 and Apply -> reload persists 0.8 on legacy effect ID.
  await page.locator(`[data-buff-id="${R_C1}"]`).first().locator(".rule-coverage-control input").first().fill("80")
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()
  const saved = await page.evaluate(readZhuCfg)
  const rt = saved.combat?.runtimeInputs ?? saved.runtimeInputs ?? {}
  expect(rt[R_C1].effects.robin_cinema_1_def_ignore.coverage).toBe(0.8)
  expect(rt[Z_C1].effects.zhao_cinema_1_res_ignore_as_res_reduction.coverage).toBeCloseTo(0.3, 8)

  await openTeamBuffModal(page)
  await expect(page.locator(`[data-buff-id="${R_C1}"]`).first().locator(".rule-coverage-control input").first()).toHaveValue("80")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)

  // Second 2-teammate combination: Yaojiayin C1 with stacks 1 and coverage 0.5 stays exact.
  await page.evaluate(({ yId, rC1 }) => {
    const key = "zzz-calculator.webapp.build.v1"
    const doc = JSON.parse(localStorage.getItem(key) || "{}")
    const cfg = doc.byOwner.default.byAgent.zhu_yuan
    cfg.buffPickerState.teammateSlots = [{ teammateId: "yaojiayin", cinemaLevel: 1 }, { teammateId: "zhao", cinemaLevel: 1 }]
    cfg.combat.activeBuffIds = [yId, "zhao.cinema_1.off_field_res_ignore"]
    cfg.combat.runtimeInputs = {
      [yId]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 1, coverage: 0.5, coverageManual: true } } },
      "zhao.cinema_1.off_field_res_ignore": { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: 0.3, coverageManual: true } } },
    }
    localStorage.setItem(key, JSON.stringify(doc))
    void rC1
  }, { yId: Y_C1, rC1: R_C1 })
  await page.reload()
  await openTeamBuffModal(page)
  const yC1Card = page.locator(`[data-buff-id="${Y_C1}"]`).first()
  await expect(yC1Card).toHaveClass(/is-selected/)
  await expect(yC1Card.locator(".rule-coverage-control input").first()).toHaveValue("50")
  await expect(yC1Card.locator(".stack-input input").first()).toHaveValue("1")
  await expect(page.locator(`[data-buff-id="${Z_C1}"]`).first().locator(".rule-coverage-control input").first()).toHaveValue("30")
})

test("4E custom panel Robin linked core coverage roundtrip and inline self C6/additional cards stay non-polluting", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4e-self-seeded")) return
    sessionStorage.setItem("phase4e-self-seeded", "1")
    const rActive = ["agent:robin.corePassive", "agent:robin.cinema.6"]
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "robin",
          byAgent: {
            robin: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 6,
              wEngineId: "zzz_wiki_1107",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              selectedBuffIds: rActive,
              combat: {
                activeBuffIds: rActive,
                manuallyUncheckedDefaultBuffIds: ["agent:robin.additionalAbility"],
              },
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()

  await openCharacterBuffModal(page)
  const selfCore = page.locator('[data-buff-id="agent:robin.corePassive"]')
  await expect(selfCore).toHaveClass(/is-selected/)
  await expect(page.locator('[data-buff-id="agent:robin.cinema.6"]')).toHaveClass(/is-selected/)
  await expect(page.locator('[data-buff-id="agent:robin.additionalAbility"]')).toBeVisible()

  const coreCov = selfCore.locator(".rule-coverage-control input").first()
  await expect(coreCov).toHaveValue("100")
  await coreCov.fill("0")
  await coreCov.blur()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)
  await page.reload()

  await openCharacterBuffModal(page)
  const reopenedCoreCov = page.locator('[data-buff-id="agent:robin.corePassive"]').locator(".rule-coverage-control input").first()
  await expect(reopenedCoreCov).toHaveValue("0")
  const rt = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.robin
    return cfg?.combat?.runtimeInputs ?? cfg?.runtimeInputs ?? {}
  })
  expect(rt["agent:robin.corePassive"].effects["robin-core-resonant-aria-dmg"].coverage).toBe(0)
  const rightText = await page.locator(".workbench-right").textContent()
  expect(rightText).not.toContain("NaN")
  expect(rightText).not.toContain("undefined")
})

test("4E maintenance sandbox edits linked template, verifies roundtrip and blocks reverse-ref delete, 1152/390/320", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(150_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalRobin = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "robin"))

  const teamItemBySource = (sourceText: string) => page.locator(".teammate-buff-item").filter({
    has: page.locator("button.teammate-buff-select strong", { hasText: new RegExp(`^${sourceText}$`) }),
  })

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "知更鸟" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("知更鸟")

    const cards = page.locator(".shared-mechanism-card")
    await expect(cards).toHaveCount(7)
    await expect(cards.nth(6)).toContainText("震律齐鸣生命附伤")
    await expect(cards.nth(0)).toContainText("守护咏叹")
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("20%")
    await expect(page.getByTestId("linked-self-preview-cinema-2")).toBeVisible()
    await expect(page.getByTestId("linked-self-preview-corePassive")).toBeVisible()
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toHaveCount(0)
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toHaveCount(0)

    // Edit symphonic_def_ignore (index 4) 本人数值 20 -> 24, self C1 preview updates, save + reload persists, team link stays pure ref.
    const valInput = cards.nth(4).locator(".maintenance-field").filter({ hasText: /^本人数值/ }).locator("input").first()
    await valInput.fill("24")
    await valInput.blur()
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("24%")
    const saveR = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveR).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "知更鸟" }).first().click()
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("24%")
    const rawAfter = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "robin")
    expect(rawAfter.combatBuffs.sharedMechanisms[6]).toEqual(originalRobin.combatBuffs.sharedMechanisms[6])
    expect(rawAfter.defaultCalculationConfig).toEqual(originalRobin.defaultCalculationConfig)
    expect(rawAfter.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 1).effects).toEqual([])
    const teamGroupAfter = (await readCatalog()).combatBuffs.teammates.find((g: any) => g.id === "robin")
    const teamC1Raw = teamGroupAfter.buffs.find((b: any) => b.id === "robin.cinema_1.symphonic_blessing")
    expect(teamC1Raw.effects).toEqual([])
    expect(teamC1Raw.mechanismRef).toEqual({ agentId: "robin", mechanismId: "symphonic_def_ignore" })

    // Teammate group reverse-ref: delete guardian_aria while beat modifier targets it -> 400 & retained.
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "知更鸟" }).first().click()
    await teamItemBySource("特殊技").locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delGuard = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/robin/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delGuard).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")
    await expect(teamItemBySource("特殊技")).toHaveCount(1)

    // Standalone Robin C6 team buff renders editable inline rules (no linked preview).
    await teamItemBySource("影画六").locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toHaveCount(0)

    // Return to Robin agent editor and verify widths.
    await page.locator(".maintenance-tabs button").filter({ hasText: "角色" }).first().click()
    await page.locator(".record-option").filter({ hasText: "知更鸟" }).first().click()
    for (const width of [1152, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalOverflow(page)
    }
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.robin}"` },
      data: originalRobin,
    })).ok()).toBe(true)
  }
})
