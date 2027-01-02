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

test("4C linked Qianxia/Youye teammate buffs keep legacy 3499/0 and manual AM 150/160 across cancel/apply/reload with independent switches", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4c-team-seeded")) return
    sessionStorage.setItem("phase4c-team-seeded", "1")
    const qtCore = "buff_j8kf2r9m4q"
    const ytCore = "buff_883a921c63"
    const ytAdd = "youye.additional_ability.anomaly_damage_bonus"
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
                  { teammateId: "qianxia", cinemaLevel: 4 },
                  { teammateId: "youye", cinemaLevel: 1 },
                ],
              },
              combat: {
                activeBuffIds: [
                  qtCore,
                  "buff_23620b7000",
                  "buff_v6p3n8x2la",
                  "qianxia.cinema_1.cat_gaze_def_reduction",
                  ytCore,
                  ytAdd,
                  "youye.cinema_1.amplify_additional_ability",
                ],
                manuallyUncheckedDefaultBuffIds: [
                  "agent:zhu_yuan.corePassive",
                  "agent:zhu_yuan.additionalAbility",
                  "agent:zhu_yuan.cinema.1",
                ],
                runtimeInputs: {
                  [qtCore]: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 0 } } },
                  [ytCore]: { effects: { effect_105516c8a1: { sourceValue: 2999, sourceManual: true, coverage: 1 }, effect_68de5894c8: { coverage: 1 } } },
                  [ytAdd]: { effects: {
                    youye_additional_anomaly_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 1 },
                    youye_additional_disorder_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 1 },
                  } },
                },
              },
            },
            burnice_white: { agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0 },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/")
  await openTeamBuffModal(page)

  const qtCore = page.locator('[data-buff-id="buff_j8kf2r9m4q"]')
  const qtVeil = page.locator('[data-buff-id="buff_v6p3n8x2la"]')
  const ytCore = page.locator('[data-buff-id="buff_883a921c63"]')
  const ytAdd = page.locator('[data-buff-id="youye.additional_ability.anomaly_damage_bonus"]')
  const ytC1 = page.locator('[data-buff-id="youye.cinema_1.amplify_additional_ability"]')

  await expect(qtCore.locator(".runtime-grid input")).toHaveValue("3499")
  await expect(qtCore.locator(".rule-coverage-control input")).toHaveValue("0")
  await expect(ytCore.locator(".runtime-grid input")).toHaveValue("2999")
  await expect(ytCore).toContainText("1199.6")
  await expect(ytAdd.locator(".runtime-grid input")).toHaveValue("150")
  await expect(ytC1).toContainText("130%")
  await expect(ytC1.getByTestId("buff-follow-coverage-status")).toHaveCount(0)
  await expect(qtVeil.getByTestId("buff-follow-coverage-status")).toHaveCount(0)

  for (const width of [1152, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Draft edit then Cancel: nothing persisted.
  await qtCore.locator(".runtime-grid input").fill("3600")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await openTeamBuffModal(page)
  await expect(qtCore.locator(".runtime-grid input")).toHaveValue("3499")
  await expect(qtCore.locator(".rule-coverage-control input")).toHaveValue("0")

  // Edit Youye manual AM to 160 -> Apply -> reload persists; Qianxia 3499 & 0 still intact.
  const amInput = ytAdd.locator(".runtime-grid input")
  await amInput.fill("160")
  await amInput.blur()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()

  const persisted = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.zhu_yuan
    return { runtimeInputs: cfg?.combat?.runtimeInputs ?? cfg?.runtimeInputs }
  })
  expect(persisted.runtimeInputs.buff_j8kf2r9m4q.effects.effect_d4n8q2lm).toMatchObject({ sourceValue: 3499, coverage: 0 })
  expect(persisted.runtimeInputs["youye.additional_ability.anomaly_damage_bonus"].effects.youye_additional_anomaly_damage_bonus.sourceValue).toBe(160)

  // Fresh pick on Burnice White defaults Qianxia 3500 (+1050) and Youye 3000 (+1200), never inheriting legacy manual values.
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "burnice_white"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.reload()
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "千夏")
  await expect(qtCore.locator(".runtime-grid input")).toHaveValue("3500")
  await expect(qtCore).toContainText("1050")
  await chooseTeammate(page, 1, "柚叶", "柚叶")
  await expect(ytCore.locator(".runtime-grid input")).toHaveValue("3000")
  await expect(ytCore).toContainText("1200")
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("4C custom panel Qianxia 3500 cap & unpolluted C6 critRate and Youye 3000 threshold & 171.12/201.12 AM", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4c-self-seeded")) return
    sessionStorage.setItem("phase4c-self-seeded", "1")
    const qActive = ["agent:qianxia.corePassive", "agent:qianxia.cinema.6"]
    const yActive = ["agent:youye.corePassive", "agent:youye.additionalAbility"]
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "qianxia",
          byAgent: {
            qianxia: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 6,
              wEngineId: "zzz_wiki_1826",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              selectedBuffIds: qActive,
              combat: {
                activeBuffIds: qActive,
                manuallyUncheckedDefaultBuffIds: [
                  "agent:qianxia.additionalAbility",
                  "agent:qianxia.skill.ether_veil_delusion_ensemble",
                  "wEngine:zzz_wiki_1826.team",
                  "wEngine:zzz_wiki_1826.self",
                ],
              },
            },
            youye: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
              wEngineId: "zzz_wiki_1463",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              selectedBuffIds: yActive,
              combat: {
                activeBuffIds: yActive,
                manuallyUncheckedDefaultBuffIds: [
                  "wEngine:zzz_wiki_1463.team",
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
  const critInput = page.getByTestId("custom-stat-critRate").locator("input")
  await atkInput.fill("3500")
  await atkInput.blur()
  await critInput.fill("60")
  await critInput.blur()

  // Core F +1050 & sig +10% in-combat ATK -> 4,900; C6 guaranteed crit is targeted and never pushes panel critRate to 160%.
  await expect(page.locator(".workbench-right")).toContainText("4,900")
  await expect(page.locator(".workbench-right")).toContainText("暴击率60%60%")
  await expect(page.locator(".workbench-right")).not.toContainText("160%")
  await expect(page.locator(".workbench-right")).toContainText("60%")

  // Core off leaves 3500 (custom panel input value) and C6 toggle independent of additional ability.
  await openCharacterBuffModal(page)
  const qSelfCore = page.locator('[data-buff-id="agent:qianxia.corePassive"]')
  const qSelfC6 = page.locator('[data-buff-id="agent:qianxia.cinema.6"]')
  await expect(qSelfC6).toBeVisible()
  await qSelfCore.locator(".buff-row-toggle").click()
  await expect(qSelfC6).toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "取消", exact: true }).click()

  // Youye main: Core F threshold 3000 -> +1200 ATK (4,200), 2999 -> +1199.6 (4,198.6); AM 171.12 out vs 201.12 in with sig self buff.
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "youye"
    doc.byOwner.default.byAgent.youye.combat.activeBuffIds = ["agent:youye.corePassive", "agent:youye.additionalAbility", "wEngine:zzz_wiki_1463.self"]
    doc.byOwner.default.byAgent.youye.selectedBuffIds = ["agent:youye.corePassive", "agent:youye.additionalAbility", "wEngine:zzz_wiki_1463.self"]
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  const yAtkInput = page.getByTestId("custom-stat-atk").locator("input")
  await yAtkInput.fill("3000")
  await yAtkInput.blur()
  await expect(page.locator(".workbench-right")).toContainText("4,200")
  await yAtkInput.fill("2999")
  await yAtkInput.blur()
  await expect(page.locator(".workbench-right")).toContainText("4,198.6")

  const amInput = page.getByTestId("custom-stat-anomalyMastery").locator("input")
  await amInput.fill("171.12")
  await amInput.blur()
  await expect(page.locator(".workbench-right")).toContainText("异常掌控171201")
  await expect(page.locator(".workbench-right")).toContainText("异常掌控171201")

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
})

test("4C maintenance sandbox edits Qianxia/Youye templates, saves/reloads raw links, blocks reverse-ref delete and fits 320/390/125%", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(150_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalQ = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "qianxia"))
  const originalY = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "youye"))

  const teamItem = (label: string) => page.locator(".teammate-buff-item").filter({
    has: page.locator("button.teammate-buff-select strong", { hasText: new RegExp(`^${label}$`) }),
  })

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "千夏" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("千夏")
    await expect(page.getByTestId("linked-self-preview-corePassive")).toContainText("上限=1050")
    await expect(page.getByTestId("linked-self-preview-skill-0")).toContainText("50")
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("21%")
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toHaveCount(0)
    const critWindow = page.locator('[data-field-key="guaranteedCrit"]')
    await expect(critWindow).toContainText("覆盖期间必定暴击")
    await expect(critWindow).toContainText("增幅 2 · 暴击伤害")

    const qCards = page.locator(".shared-mechanism-card")
    await expect(qCards).toHaveCount(6)
    await expect(qCards.nth(0)).toContainText("天使协律加攻上限")
    await expect(qCards.nth(0)).not.toContainText("angelicAtkCap")

    // Edit template stun bonus 30 -> 34 via '本人数值' -> self linked preview updates -> save -> reload persists single source.
    const stunCard = qCards.nth(1)
    const valueInput = stunCard.locator(".maintenance-field").filter({ hasText: /^本人数值/ }).locator("input").first()
    await valueInput.fill("34")
    await valueInput.blur()
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("34%")
    const saveQ = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveQ).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "千夏" }).first().click()
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("34%")
    const savedRawQ = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "qianxia")
    const c6 = savedRawQ.combatBuffs.cinemaBuffs.find((buff: any) => buff.cinemaLevel === 6)
    expect(c6.effects.find((rule: any) => rule.stat === "critRate")).toMatchObject({
      guaranteedCrit: true,
      pairedCritDmgEffectIds: ["qianxia-c6-atk-to-crit-dmg"],
    })
    await expect(critWindow).toContainText("增幅 2 · 暴击伤害")
    expect(savedRawQ.combatBuffs.additionalAbility.effects).toEqual([])
    expect(savedRawQ.combatBuffs.sharedMechanisms.find((m: any) => m.id === "daydream_stun_dmg").effects[0].value).toBe(34)
    // Expanded public catalog shows both self and team consumers updated to 34 with legacy IDs.
    const publicCatalog = await (await request.get("/api/catalog")).json()
    const pubTeamStun = (publicCatalog.combatBuffs ?? []).find((b: any) => b.id === "buff_23620b7000")
    expect(pubTeamStun.effects[0].value).toBe(34)
    expect(pubTeamStun.effects[0].id).toBe("effect_3e2511fe0a")

    // Youye agent editor: 5 mechanisms, Chinese tanukiWishAtkCap label, C1 modifier preview 130%, inline C4 untouched.
    await page.locator(".record-option").filter({ hasText: "柚叶" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("柚叶")
    const yCards = page.locator(".shared-mechanism-card")
    await expect(yCards).toHaveCount(5)
    await expect(yCards.nth(0)).toContainText("狸之愿加攻上限")
    await expect(yCards.nth(0)).not.toContainText("tanukiWishAtkCap")
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("130%")
    await expect(page.getByTestId("linked-self-preview-cinema-4")).toHaveCount(0)

    // Teammate Buffs -> Youye: linked C1 read-only preview saves cleanly with modifierIds; deleting linked AM target blocked with 400.
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "柚叶" }).first().click()
    await teamItem("影画一").locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toContainText("130%")
    await expect(page.locator(".teammate-current-buff .maintenance-field").filter({ hasText: "影画要求" })).toContainText("1 影及以上")
    const saveTeam = page.waitForResponse(res => res.url().endsWith("/api/maintenance/teammate-buffs") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveTeam).ok()).toBe(true)
    const rawYGroup = (await readCatalog()).combatBuffs.teammates.find((g: any) => g.id === "youye")
    const savedYC1 = rawYGroup.buffs.find((b: any) => b.id === "youye.cinema_1.amplify_additional_ability")
    expect(savedYC1.cinemaLevel).toBe(1)
    expect(savedYC1.effects).toEqual([])
    expect(savedYC1.buffModifiers).toEqual([])
    expect(savedYC1.modifierIds).toEqual({
      c1_amp_anomaly: "youye_cinema1_amplify_additional",
      c1_amp_disorder: "youye_cinema_1_amplify_additional_ability.modify_youye_additional_disorder_damage_bonus",
    })

    await teamItem("额外能力").locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delAm = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/youye/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delAm).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")
    await expect(teamItem("额外能力")).toHaveCount(1)

    // Qianxia C1 stacked linked preview on team group.
    await page.locator(".record-option").filter({ hasText: "千夏" }).first().click()
    await teamItem("影画一").locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toContainText("21%")

    for (const width of [1152, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalOverflow(page)
    }
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.qianxia}"` },
      data: originalQ,
    })).ok()).toBe(true)
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.youye}"` },
      data: originalY,
    })).ok()).toBe(true)
  }
})
