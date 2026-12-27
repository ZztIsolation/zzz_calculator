import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"
import { maintenanceSandbox } from "./maintenance-sandbox"

async function openTeamBuffModal(page: Page) {
  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
}

async function openCharacterBuffModal(page: Page) {
  await page.getByTestId("open-character-config").click()
  await expect(page.getByTestId("character-master-rail")).toBeVisible()
}

async function chooseTeammate(page: Page, slot: number, queryOrName: string, expectedName = queryOrName) {
  const nav = page.getByTestId(`team-nav-slot-${slot}`)
  const picker = page.getByTestId("teammate-inline-picker")
  if (await nav.isVisible()) {
    await nav.click()
  }
  if (!(await picker.isVisible())) {
    const emptyPick = page.getByTestId(`team-empty-pick-${slot}`)
    const switchBtn = page.getByTestId(`team-switch-slot-${slot}`)
    if (await emptyPick.isVisible()) await emptyPick.click()
    else if (await switchBtn.isVisible()) await switchBtn.click()
    await expect(picker).toBeVisible()
  }
  const input = page.locator('[data-testid="teammate-picker-search"] input')
  await input.fill(queryOrName)
  await input.press("Enter")
  const colSlot = page.getByTestId(`teammate-slot-${slot}`)
  if (await colSlot.isVisible()) {
    await expect(colSlot).toContainText(expectedName)
  } else {
    await expect(page.getByTestId(`team-nav-slot-${slot}`)).toContainText(expectedName)
  }
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
}

test("4D Kafka shock extension default-off on new picks, legacy selected preserved, explicit source declaration cancel/apply/reload", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const K_ADD = "kafka.additional.forgiveness_not_mercy"
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc, kafkaAddId }) => {
    if (sessionStorage.getItem("phase4d-team-seeded")) return
    sessionStorage.setItem("phase4d-team-seeded", "1")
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
                  { teammateId: "kafka", cinemaLevel: 1 },
                  { teammateId: "nicole", cinemaLevel: 6 },
                ],
              },
              combat: {
                activeBuffIds: [
                  kafkaAddId,
                  "kafka.core.finale_sonata",
                  "kafka.cinema_1.disorder_damage",
                  "nicole.core_def_reduction",
                  "nicole.additional_ether_damage",
                  "nicole.cinema_6.energy_field_crit_rate",
                ],
                manuallyUncheckedDefaultBuffIds: [
                  "agent:zhu_yuan.corePassive",
                  "agent:zhu_yuan.additionalAbility",
                ],
              },
            },
            burnice_white: { agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0 },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument(), kafkaAddId: K_ADD })

  await page.goto("/")
  await openTeamBuffModal(page)

  const kafkaAdd = page.locator(`[data-buff-id="${K_ADD}"]`)
  await expect(kafkaAdd).toHaveClass(/is-selected/)
  await expect(kafkaAdd).toContainText("感电来源声明")
  await expect(kafkaAdd.locator('.buff-runtime-parameters').filter({ hasText: '感电来源声明' }).first()).toContainText("卡芙卡施加")
  await expect(page.locator('[data-buff-id="nicole.core_def_reduction"]').first()).toHaveClass(/is-selected/)

  for (const width of [1152, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Draft source declaration change then Cancel: nothing persisted.
  await kafkaAdd.locator(".n-radio-button").filter({ hasText: "格莉丝或未知来源" }).first().click()
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  const afterCancel = await page.evaluate(kId => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.zhu_yuan
    const rt = cfg?.combat?.runtimeInputs ?? cfg?.runtimeInputs ?? {}
    const ids = cfg?.combat?.activeBuffIds ?? cfg?.selectedBuffIds ?? []
    return { param: rt[kId]?.parameters?.shockSource, active: ids.includes(kId) }
  }, K_ADD)
  expect(afterCancel.active).toBe(true)
  expect(afterCancel.param).toBeUndefined()

  // Explicit declaration '格莉丝或未知来源' -> Apply -> reload persists; card still selected.
  await openTeamBuffModal(page)
  await page.locator(`[data-buff-id="${K_ADD}"]`).locator(".n-radio-button").filter({ hasText: "格莉丝或未知来源" }).first().click()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()
  const afterApply = await page.evaluate(kId => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.zhu_yuan
    const rt = cfg?.combat?.runtimeInputs ?? cfg?.runtimeInputs ?? {}
    const ids = cfg?.combat?.activeBuffIds ?? cfg?.selectedBuffIds ?? []
    return { param: rt[kId]?.parameters?.shockSource, active: ids.includes(kId) }
  }, K_ADD)
  expect(afterApply).toEqual({ param: "格莉丝或未知来源", active: true })

  // Fresh pick on clean Burnice White: Kafka extension defaults OFF, Kafka core defaults ON; manual opt-in selects extension.
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "burnice_white"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.reload()
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "卡芙卡")
  const freshKAdd = page.locator(`[data-buff-id="${K_ADD}"]`).last()
  await expect(freshKAdd).toBeVisible()
  await expect(freshKAdd).not.toHaveClass(/is-selected/)
  await expect(page.locator('[data-buff-id="kafka.core.finale_sonata"]').last()).toHaveClass(/is-selected/)
  await freshKAdd.locator(".buff-row-toggle").click()
  await expect(freshKAdd).toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  const freshSaved = await page.evaluate(kId => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.burnice_white
    return (cfg?.combat?.activeBuffIds ?? cfg?.selectedBuffIds ?? []).includes(kId)
  }, K_ADD)
  expect(freshSaved).toBe(true)
})

test("4D custom panel Rina potential pen coverage 0/1 syncs effective pen ATK and keeps linked additional independent", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4d-self-seeded")) return
    sessionStorage.setItem("phase4d-self-seeded", "1")
    const rActive = ["agent:rina.corePassive", "agent:rina.additionalAbility"]
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "rina",
          byAgent: {
            rina: {
              agentLevel: 60,
              coreSkillLevel: "F",
              potentialLevel: 6,
              cinemaLevel: 0,
              wEngineId: "zzz_wiki_218",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              selectedBuffIds: rActive,
              combat: {
                activeBuffIds: rActive,
                manuallyUncheckedDefaultBuffIds: [
                  "wEngine:zzz_wiki_218.team",
                  "wEngine:zzz_wiki_218.self",
                ],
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

  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  const penInput = page.getByTestId("custom-stat-penRatio").locator("input")
  await atkInput.fill("1401")
  await atkInput.blur()
  await penInput.fill("38.4")
  await penInput.blur()

  // P6 default full pen coverage 1: +40% in-combat pen and +320 ATK -> 1,721 in-combat ATK.
  await expect(page.locator(".workbench-right")).toContainText("1,721")
  const fullText = await page.locator(".workbench-right").textContent()

  await openCharacterBuffModal(page)
  const selfCore = page.locator('[data-buff-id="agent:rina.corePassive"]')
  const selfAdd = page.locator('[data-buff-id="agent:rina.additionalAbility"]')
  await expect(selfCore).toBeVisible()
  await expect(selfAdd).toBeVisible()
  await expect(selfCore.locator(".rule-coverage-control input")).toHaveCount(3)

  // First rule is the potential +1.6% PEN rule: set its coverage to 0 -> effective pen bonus 0, ATK drops to 1,708.2 while additional electric buff stays on.
  const penCov = selfCore.locator(".rule-coverage-control input").first()
  await penCov.fill("0")
  await penCov.blur()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)
  await expect(page.locator(".workbench-right")).toContainText(/1,708\.2|1,708/)
  expect(await page.locator(".workbench-right").textContent()).not.toEqual(fullText)

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
})

test("4D maintenance sandbox edits linked templates, roundtrips Kafka runtimeParameters and blocks reverse-ref delete, 320/390/1152", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(150_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalRina = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "rina"))
  const originalNicole = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "nicole"))

  const teamItemBySource = (sourceText: string) => page.locator(".teammate-buff-item").filter({
    has: page.locator("button.teammate-buff-select strong", { hasText: new RegExp(`^${sourceText}$`) }),
  })

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "丽娜" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("丽娜")
    await expect(page.getByTestId("linked-self-preview-corePassive")).toHaveCount(0)
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toBeVisible()
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toBeVisible()

    // Rina inline corePassive renders BuffModifiersEditor with our new operation in Chinese, no factor input label '倍率'.
    const syncCards = page.locator(".modifier-card").filter({ hasText: "按规则覆盖率缩放公式参数" })
    await expect(syncCards).toHaveCount(2)
    await expect(syncCards.first()).toContainText("潜能穿透增量")
    await expect(syncCards.first()).toContainText("参数基准值")
    await expect(syncCards.first()).not.toContainText("scaleFormulaParameterByCoverage")

    const rinaCards = page.locator(".shared-mechanism-card")
    await expect(rinaCards).toHaveCount(4)

    // Edit Rina C6 template value 15 -> 18 via '本人数值' -> preview updates -> save -> reload persists, raw links stay pure.
    const c6Card = rinaCards.nth(3)
    const valInput = c6Card.locator(".maintenance-field").filter({ hasText: /^本人数值/ }).locator("input").first()
    await valInput.fill("18")
    await valInput.blur()
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toContainText("18%")
    const saveR = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveR).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "丽娜" }).first().click()
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toContainText("18%")
    const rawRAfter = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "rina")
    expect(rawRAfter.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 6).effects).toEqual([])
    expect(rawRAfter.combatBuffs.sharedMechanisms.find((m: any) => m.id === "cinema_6_electric_dmg").effects[0].value).toBe(18)

    // Nicole agent editor: 3 linked mechanisms, inline C1 has no linked preview.
    await page.locator(".record-option").filter({ hasText: "妮可" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("妮可")
    await expect(page.locator(".shared-mechanism-card")).toHaveCount(3)
    await expect(page.getByTestId("linked-self-preview-corePassive")).toBeVisible()
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toHaveCount(0)

    // Teammate Buffs -> Kafka: inline source-gated additional buff saves cleanly keeping defaultChecked false and runtimeParameters.
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "卡芙卡" }).first().click()
    const kafkaAddItem = page.locator(".teammate-buff-item").filter({
      has: page.locator("button.teammate-buff-select strong", { hasText: /^额外能力/ }),
    })
    await kafkaAddItem.first().locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    await expect(page.locator(".maintenance-save-strip")).toContainText(/保存|完整目录已刷新/)
    const kGroup = (await readCatalog()).combatBuffs.teammates.find((g: any) => g.id === "kafka")
    const kAdd = kGroup.buffs.find((b: any) => b.id === "kafka.additional.forgiveness_not_mercy")
    expect(kAdd.defaultChecked).toBe(false)
    expect(kAdd.runtimeParameters?.[0]?.id).toBe("shockSource")
    expect(kAdd.effects).toHaveLength(2)
    expect(kAdd.effects.every((e: any) => e.requirement?.runtimeParameter?.id === "shockSource")).toBe(true)

    // Rina teammate group: delete core target while C1 references it -> 400 blocked and retained.
    await page.locator(".record-option").filter({ hasText: "丽娜" }).first().click()
    await teamItemBySource("核心被动").locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delCore = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/rina/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delCore).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")
    await expect(teamItemBySource("核心被动")).toHaveCount(1)

    // Back to Rina agent editor and verify 1152 / 390 / 320 zero horizontal overflow.
    await page.locator(".maintenance-tabs button").filter({ hasText: "角色" }).first().click()
    await page.locator(".record-option").filter({ hasText: "丽娜" }).first().click()
    for (const width of [1152, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalOverflow(page)
    }
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.rina}"` },
      data: originalRina,
    })).ok()).toBe(true)
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.nicole}"` },
      data: originalNicole,
    })).ok()).toBe(true)
  }
})
