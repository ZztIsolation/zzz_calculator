import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"

async function openTeammates(page: Page) {
  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
  await expect(page.locator(".calculation-modal")).toHaveCSS("transform", "none")
}

async function selectTeamSlotTab(page: Page, slot: number) {
  const nav = page.getByTestId(`team-nav-slot-${slot}`)
  if (await nav.isVisible()) {
    await nav.click()
  }
}

async function expectSlotContainsName(page: Page, slot: number, expectedName: string) {
  const colSlot = page.getByTestId(`teammate-slot-${slot}`)
  if (await colSlot.isVisible()) {
    await expect(colSlot).toContainText(expectedName)
  } else {
    await expect(page.getByTestId(`team-nav-slot-${slot}`)).toContainText(expectedName)
  }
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
  await expectSlotContainsName(page, slot, expectedName)
}

async function savedSelection(page: Page) {
  return page.evaluate(() => {
    const document = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const owner = document.byOwner?.[document.currentOwnerId]
    return owner?.byAgent?.[owner.currentAgentId]
  })
}

test("inline visual teammate picker supports pinyin search, specialty filter, single-teammate direct editing, picker cancel and permanent shared gear entries", async ({ page }) => {
  await page.goto("/")
  await openTeammates(page)

  // 空队默认直接选第一位，且可切换槽位目标
  const picker = page.getByTestId("teammate-inline-picker")
  await expect(picker).toBeVisible()
  await page.getByTestId("team-nav-slot-1").click()
  await expect(picker).toContainText("选择队友 2")
  await page.getByTestId("team-nav-slot-0").click()
  await expect(picker).toContainText("选择队友 1")

  // 桌面端第三栏常驻展示两类独立标题、添加按钮与可点击空槽，无队友也可直接选装备
  if (page.viewportSize()!.width >= 900) {
    await expect(page.getByTestId("team-right-pane")).toBeVisible()
    await expect(page.getByTestId("team-wengine-header")).toBeVisible()
    await expect(page.getByTestId("team-disc4-header")).toBeVisible()
    await expect(page.getByTestId("team-wengine-empty-slot")).toBeVisible()
    await expect(page.getByTestId("team-disc4-empty-slot")).toBeVisible()
    await expect(page.getByTestId("team-disc4-dropdown-panel")).toHaveCount(0)

    await page.getByTestId("team-wengine-empty-slot").click()
    await expect(page.getByTestId("team-wengine-dropdown-panel")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("team-wengine-dropdown-panel")).toHaveCount(0)
  }

  // 按特性筛选并点选卢西娅：只选一人时直接展示该队友增益列表，且选第二槽或换人均可取消回退
  await picker.locator('[data-picker-spec="support"]').click()
  await expect(picker.locator(".ta-agent-card").filter({ hasText: "卢西娅" })).toBeVisible()
  await picker.locator(".ta-agent-card").filter({ hasText: "卢西娅" }).click()
  await expectSlotContainsName(page, 0, "卢西娅")
  await expect(picker).toHaveCount(0)

  // 点击切换队友一，按 Esc 取消换人并保留卢西娅与弹窗开启
  await page.getByTestId("team-switch-slot-0").click()
  await expect(picker).toBeVisible()
  await expect(page.getByTestId("teammate-picker-back")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)
  await expectSlotContainsName(page, 0, "卢西娅")

  await page.getByRole("button", { name: "取消", exact: true }).click()
  await openTeammates(page)
  await expect(page.getByTestId("team-nav-slot-0")).not.toContainText("卢西娅")

  // 拼音首字母直选（lxy -> 卢西娅）
  await chooseTeammate(page, 0, "lxy", "卢西娅")
  await expectSlotContainsName(page, 0, "卢西娅")
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("Team Plan A / B / Mobile layout stays overflow-free across 3-column desktop, medium 2-column, short laptop, 125% zoom, 390px and 320px with bidirectional resize state preservation", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1920", "Multi-viewport matrix runs once under desktop-1920")
  await page.goto("/")
  await openTeammates(page)
  await chooseTeammate(page, 0, "洛克茜")
  await chooseTeammate(page, 1, "月城柳")

  // 选入一套共享四件套，验证双向缩放窗口不丢任何草稿状态
  await page.getByTestId("team-disc4-dropdown-trigger").click()
  await page.getByTestId("team-disc-tile-swing_jazz").click()
  await page.keyboard.press("Escape")

  const sizes = [
    [1920, 950],
    [1440, 900],
    [1375, 967],
    [1366, 768],
    [1280, 720],
    [1092, 614], // 1366x768 @ 125% 缩放（中等宽度方案 B）
    [960, 768],  // 中等宽度方案 B
    [390, 844],  // 手机竖屏
    [320, 844],  // 极窄屏无横向溢出
    [1366, 768], // 反向拉回桌面三栏
  ] as const

  for (const [width, height] of sizes) {
    await test.step(`${width}x${height}`, async () => {
      await page.setViewportSize({ width, height })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(overflow).toBeLessThanOrEqual(2)

      if (width >= 1280) {
        // 宽屏方案 A：取消跨两栏的队友页签，按队友一 / 队友二 / 全队装备三列同时并排展示
        await expect(page.getByTestId("team-nav-slot-0")).toBeHidden()
        const slot0Box = await page.getByTestId("team-slot-pane-0").boundingBox()
        const slot1Box = await page.getByTestId("team-slot-pane-1").boundingBox()
        const rightBox = await page.getByTestId("team-right-pane").boundingBox()
        expect(slot0Box).not.toBeNull()
        expect(slot1Box).not.toBeNull()
        expect(rightBox).not.toBeNull()
        expect(Math.abs(slot0Box!.y - slot1Box!.y)).toBeLessThan(4)
        expect(Math.abs(slot1Box!.y - rightBox!.y)).toBeLessThan(4)
        expect(slot1Box!.x).toBeGreaterThanOrEqual(slot0Box!.x + slot0Box!.width - 2)
        expect(rightBox!.x).toBeGreaterThanOrEqual(slot1Box!.x + slot1Box!.width - 2)
        await expect(page.getByTestId("teammate-slot-0")).toContainText("洛克茜")
        await expect(page.getByTestId("teammate-slot-1")).toContainText("月城柳")
      } else if (width >= 820) {
        // 中等宽度方案 B：双队友切换严格在左栏内，不跨到右栏全队装备上方
        await expect(page.getByTestId("team-nav-slot-0")).toBeVisible()
        await expect(page.getByTestId("team-nav-slot-1")).toBeVisible()
        const rosterBox = await page.locator(".ta-top-roster").boundingBox()
        const rightBox = await page.getByTestId("team-right-pane").boundingBox()
        expect(rosterBox).not.toBeNull()
        expect(rightBox).not.toBeNull()
        expect(rosterBox!.x + rosterBox!.width).toBeLessThanOrEqual(rightBox!.x + 2)
        expect(Math.abs(rightBox!.y - rosterBox!.y)).toBeLessThan(4)
      } else {
        // 窄屏：队友一、队友二、全队装备三导航常驻，装备页内两类快捷入口常驻可达
        await expect(page.getByTestId("team-nav-gear")).toBeVisible()
        await expect(page.getByTestId("team-nav-gear-counts")).toContainText("音擎 0")
        await expect(page.getByTestId("team-nav-gear-counts")).toContainText("四件套 1")
        await page.getByTestId("team-nav-gear").click()
        await expect(page.getByTestId("team-mobile-gear-shortcuts")).toBeVisible()
        await expect(page.getByTestId("team-mobile-jump-wengine")).toBeVisible()
        await expect(page.getByTestId("team-mobile-jump-disc4")).toBeVisible()
        await page.getByTestId("team-nav-slot-0").click()
      }
    })
  }

  await expect(page.getByTestId("team-disc4-params")).toContainText("摇摆爵士")
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("all teammate cinemas are directly selectable (1-cinema Yanagi + C4, 2-cinema Qianxia - C1 + C4) with percentage coverage roundtrip, on-demand gear lore and outer pills", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByTestId("open-buff-picker")).toBeVisible()
  await openTeammates(page)

  await chooseTeammate(page, 0, "千夏")
  await chooseTeammate(page, 1, "月城柳")
  await selectTeamSlotTab(page, 0)

  // 无更高影画折叠按钮；0 影下千夏全部可见影画直接按等级列出，勾选不挪行
  await expect(page.getByTestId("team-higher-cinema-toggle")).toHaveCount(0)
  const qianxiaC1 = page.locator('[data-buff-id="qianxia.cinema_1.cat_gaze_def_reduction"]')
  const qianxiaC2 = page.locator('[data-buff-id="qianxia.cinema_2.aether_curtain_atk_pct"]')
  const qianxiaC4 = page.locator('[data-buff-id="qianxia.cinema_4.ultimate_team_dmg_bonus"]')
  await expect(qianxiaC1).toBeVisible()
  await expect(qianxiaC2).toBeVisible()
  await expect(qianxiaC4).toBeVisible()

  // 提升千夏至 2 影：自动批量勾选 1/2 影，允许单独取消 1 影并另选 4 影，档位保持 2 影
  await page.getByTestId("teammate-cinema-0").click()
  await page.locator(".n-base-select-option:visible").filter({ hasText: /^2 影$/ }).click()
  await expect(page.locator(".n-base-select-option:visible")).toHaveCount(0)
  await expect(qianxiaC1).toHaveClass(/is-selected/)
  await expect(qianxiaC2).toHaveClass(/is-selected/)
  await expect(qianxiaC4).not.toHaveClass(/is-selected/)

  await qianxiaC1.locator(".buff-row-toggle").focus()
  await qianxiaC1.locator(".buff-row-toggle").press("Space")
  await expect(qianxiaC1).not.toHaveClass(/is-selected/)
  await qianxiaC4.locator(".buff-row-toggle").click()
  await expect(qianxiaC4).toHaveClass(/is-selected/)
  await expect(page.getByTestId("teammate-cinema-0")).toContainText("2 影")
  await expect(qianxiaC2.getByTestId("teammate-buff-lore")).toBeVisible()

  // 第二栏（或切至队友二）独立编辑 1 影月城柳并单独勾选影画四，档位仍为 1 影，且不冲掉千夏手动选择
  await selectTeamSlotTab(page, 1)
  await page.getByTestId("teammate-cinema-1").click()
  await page.locator(".n-base-select-option:visible").filter({ hasText: /^1 影$/ }).click()
  const yanagiC4 = page.locator('[data-buff-id="yanagi.cinema_4.insight_pen_ratio"]')
  await expect(yanagiC4).toBeVisible()
  await expect(yanagiC4).not.toHaveClass(/is-selected/)
  await yanagiC4.locator(".buff-row-toggle").click()
  await expect(yanagiC4).toHaveClass(/is-selected/)
  await expect(page.getByTestId("teammate-cinema-1")).toContainText("1 影")

  // 在全队装备区选入四件套与音擎，验证百分比覆盖率（70% -> 0.7）、按需展开原文及 Esc 分层关闭
  const mobileGearTab = page.getByTestId("team-nav-gear")
  if (await mobileGearTab.isVisible()) await mobileGearTab.click()
  await page.getByTestId("team-disc4-dropdown-trigger").click()
  await expect(page.getByTestId("team-disc4-dropdown-panel")).toBeVisible()
  expect(await page.locator('[data-testid="team-disc4-dropdown-panel"] .ta-disc-tile').count()).toBeGreaterThanOrEqual(7)
  await page.getByTestId("team-disc-tile-swing_jazz").click()
  await expect(page.getByTestId("team-disc4-params")).toContainText("摇摆爵士")
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("team-disc4-dropdown-panel")).toHaveCount(0)
  await expect(page.getByTestId("team-master-rail")).toBeVisible()

  // 摇摆爵士覆盖率默认显示 100%，改为 70%
  const swingCard = page.locator('[data-buff-id="teammateDriveDisc4pc:swing_jazz"]')
  const swingCovInput = swingCard.locator(".ta-pct-coverage input")
  await expect(swingCovInput).toHaveValue("100")
  await swingCovInput.fill("70")
  await swingCovInput.press("Tab")
  await expect(swingCovInput).toHaveValue("70")

  // 音擎搜索键入过滤并选入半糖雪兔；原文默认收起，按需展开与收起
  await page.getByTestId("team-wengine-dropdown-trigger").click()
  const wePanel = page.getByTestId("team-wengine-dropdown-panel")
  await expect(wePanel).toBeVisible()
  const weSearchInput = wePanel.locator('[data-testid="team-wengine-search"] input')
  await weSearchInput.click()
  await expect(weSearchInput).toBeFocused()
  await page.keyboard.type("半糖")
  await expect(weSearchInput).toHaveValue("半糖")
  expect(await wePanel.locator(".ta-we-option").count()).toBeLessThan(5)
  await wePanel.locator(".ta-we-option").filter({ hasText: "半糖雪兔" }).locator(".ta-we-picker-btn").click()
  await page.keyboard.press("Escape")
  await expect(wePanel).toHaveCount(0)
  const rabbitCard = page.locator('[data-buff-id="wEngine:zzz_wiki_1753.team"]')
  await expect(rabbitCard).toContainText("半糖雪兔")
  await expect(rabbitCard.getByTestId("team-gear-lore")).toHaveCount(0)
  await rabbitCard.getByTestId("team-gear-lore-toggle").click()
  await expect(rabbitCard.getByTestId("team-gear-lore")).toBeVisible()
  // 多效果音擎半糖雪兔保留 3 条独立百分比覆盖率输入
  await expect(rabbitCard.locator(".ta-pct-coverage input")).toHaveCount(3)

  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect.poll(async () => (await savedSelection(page))?.buffPickerState).toMatchObject({
    teammateSlots: [
      { teammateId: "qianxia", cinemaLevel: 2 },
      { teammateId: "tsukishiro_yanagi", cinemaLevel: 1 },
    ],
  })
  const saved = await savedSelection(page)
  expect(saved.combat.activeBuffIds).toContain("qianxia.cinema_2.aether_curtain_atk_pct")
  expect(saved.combat.activeBuffIds).toContain("qianxia.cinema_4.ultimate_team_dmg_bonus")
  expect(saved.combat.activeBuffIds).not.toContain("qianxia.cinema_1.cat_gaze_def_reduction")
  expect(saved.combat.activeBuffIds).toContain("yanagi.cinema_4.insight_pen_ratio")
  expect(saved.combat.activeBuffIds).toContain("teammateDriveDisc4pc:swing_jazz")
  expect(saved.combat.activeBuffIds).toContain("wEngine:zzz_wiki_1753.team")
  expect(saved.combat.runtimeInputs["teammateDriveDisc4pc:swing_jazz"].effects.effect_m2v6q9tb.coverage).toBe(0.7)

  // 工作台外侧第 2 步卡片右上角显示可点击装备胶囊（音擎 1 / 四件套 1）
  await expect(page.getByTestId("workbench-team-wengine-pill")).toContainText("音擎 1")
  await expect(page.getByTestId("workbench-team-disc-pill")).toContainText("四件套 1")

  await page.reload()
  await page.getByTestId("workbench-team-wengine-pill").click()
  await expect(page.getByTestId("team-wengine-dropdown-panel")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("team-wengine-dropdown-panel")).toHaveCount(0)

  if (await mobileGearTab.isVisible()) await mobileGearTab.click()
  await expect(page.locator('[data-buff-id="teammateDriveDisc4pc:swing_jazz"] .ta-pct-coverage input')).toHaveValue("70")

  await selectTeamSlotTab(page, 0)
  await expectSlotContainsName(page, 0, "千夏")
  await expect(page.getByTestId("teammate-cinema-0")).toContainText("2 影")
  await expect(qianxiaC1).not.toHaveClass(/is-selected/)
  await expect(qianxiaC2).toHaveClass(/is-selected/)
  await expect(qianxiaC4).toHaveClass(/is-selected/)

  await selectTeamSlotTab(page, 1)
  await expectSlotContainsName(page, 1, "月城柳")
  await expect(page.getByTestId("teammate-cinema-1")).toContainText("1 影")
  await expect(yanagiC4).toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("dual W-Engines (昨夜来电 + 琳琅鎏心) and dual 4pc sets (山大王 + 摇摆爵士) keep all parameter controls operable on first screen without scrolling at 1366x768 and 1375x967", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1920", "Desktop pixel-geometry verification runs under desktop-1920")
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto("/")
  await openTeammates(page)

  // 手动选满两名队友（洛克茜 + 月城柳），验证空装备类别出现一次性短暂主题色提示
  await chooseTeammate(page, 0, "洛克茜")
  await chooseTeammate(page, 1, "月城柳")
  await expect(page.getByTestId("team-wengine-section")).toHaveClass(/is-cue-highlight/)
  await expect(page.getByTestId("team-disc4-section")).toHaveClass(/is-cue-highlight/)

  // 选入昨夜来电 + 琳琅鎏心 + 山大王 + 摇摆爵士
  await page.getByTestId("team-wengine-empty-slot").click()
  const wePanel = page.getByTestId("team-wengine-dropdown-panel")
  await expect(wePanel).toBeVisible()
  for (const name of ["昨夜来电", "琳琅鎏心"]) {
    const search = wePanel.locator('[data-testid="team-wengine-search"] input')
    await search.fill(name)
    await wePanel.locator(".ta-we-option").filter({ hasText: name }).locator(".ta-we-picker-btn").click()
  }
  await page.keyboard.press("Escape")

  await page.getByTestId("team-disc4-empty-slot").click()
  await page.getByTestId("team-disc-tile-king_of_the_summit").click()
  await page.getByTestId("team-disc-tile-swing_jazz").click()
  await page.keyboard.press("Escape")

  for (const viewport of [{ width: 1366, height: 768 }, { width: 1375, height: 967 }, { width: 1280, height: 720 }]) {
    await test.step(`zero-scroll control geometry at ${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport)
      const checkResult = await page.evaluate(() => {
        const weBody = document.querySelector<HTMLElement>('[data-testid="team-wengine-section"] .ta-gear-cat-body')!
        const discBody = document.querySelector<HTMLElement>('[data-testid="team-disc4-section"] .ta-gear-cat-body')!
        const controls: Array<{ label: string, el: HTMLElement | null, container: HTMLElement }> = [
          { label: "昨夜来电精修", el: document.querySelector('[data-testid="team-wengine-refine-wEngine:zzz_wiki_1689.team"]'), container: weBody },
          { label: "昨夜来电覆盖率", el: document.querySelector('[data-buff-id="wEngine:zzz_wiki_1689.team"] .ta-pct-coverage .n-input-number'), container: weBody },
          { label: "琳琅鎏心精修", el: document.querySelector('[data-testid="team-wengine-refine-wEngine:zzz_wiki_2030.team"]'), container: weBody },
          { label: "琳琅鎏心覆盖率", el: document.querySelector('[data-buff-id="wEngine:zzz_wiki_2030.team"] .ta-pct-coverage .n-input-number'), container: weBody },
          { label: "山大王覆盖率", el: document.querySelector('[data-buff-id="teammateDriveDisc4pc:king_of_the_summit"] .ta-pct-coverage .n-input-number'), container: discBody },
          { label: "山大王层数", el: document.querySelector('[data-buff-id="teammateDriveDisc4pc:king_of_the_summit"] .stack-input'), container: discBody },
          { label: "摇摆爵士覆盖率", el: document.querySelector('[data-buff-id="teammateDriveDisc4pc:swing_jazz"] .ta-pct-coverage .n-input-number'), container: discBody },
        ]
        const issues: string[] = []
        if (weBody.scrollTop !== 0) issues.push(`weBody scrolled: ${weBody.scrollTop}`)
        if (discBody.scrollTop !== 0) issues.push(`discBody scrolled: ${discBody.scrollTop}`)
        for (const item of controls) {
          if (!item.el) {
            issues.push(`missing ${item.label}`)
            continue
          }
          const rect = item.el.getBoundingClientRect()
          const cRect = item.container.getBoundingClientRect()
          if (rect.top < cRect.top - 1 || rect.bottom > cRect.bottom + 1) {
            issues.push(`${item.label} clipped by scroll container (${Math.round(rect.top)}..${Math.round(rect.bottom)} vs ${Math.round(cRect.top)}..${Math.round(cRect.bottom)})`)
          }
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            issues.push(`${item.label} outside viewport (${Math.round(rect.top)}..${Math.round(rect.bottom)} vs ${window.innerHeight})`)
          }
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
          if (!hit || !item.el.contains(hit)) {
            issues.push(`${item.label} occluded at center`)
          }
        }
        return issues
      })
      expect(checkResult, checkResult.join("\n")).toEqual([])
    })
  }

  // 在 1366x768 下展开两把音擎长原文，确认驱动盘四件套区域与卡片仍留在首屏可视区内不被挤出
  await page.setViewportSize({ width: 1366, height: 768 })
  const loreToggles = page.getByTestId("team-selected-wengines").getByTestId("team-gear-lore-toggle")
  await loreToggles.nth(0).click()
  await loreToggles.nth(1).click()
  await expect(page.getByTestId("team-selected-wengines").getByTestId("team-gear-lore")).toHaveCount(2)

  const afterLoreExpand = await page.evaluate(() => {
    const rightRect = document.querySelector<HTMLElement>('[data-testid="team-right-pane"]')!.getBoundingClientRect()
    const discHead = document.querySelector<HTMLElement>('[data-testid="team-disc4-header"]')!.getBoundingClientRect()
    const kingCard = document.querySelector<HTMLElement>('[data-buff-id="teammateDriveDisc4pc:king_of_the_summit"]')!.getBoundingClientRect()
    return {
      discHeadVisible: discHead.top >= rightRect.top && discHead.bottom <= rightRect.bottom && discHead.bottom <= window.innerHeight,
      kingCardVisible: kingCard.top >= discHead.bottom - 2 && kingCard.bottom <= rightRect.bottom + 2 && kingCard.bottom <= window.innerHeight,
    }
  })
  expect(afterLoreExpand).toEqual({ discHeadVisible: true, kingCardVisible: true })
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("opening a legacy three-teammate configuration saves its reset immediately and cancellation keeps own Buffs", async ({ page }) => {
  const selfId = "agent:ye_shunguang.corePassive"
  const selfCinemaId = "agent:ye_shunguang.cinema.1"
  const engineSelfId = "wEngine:zzz_wiki_2088.self"
  const engineTeamId = "wEngine:zzz_wiki_2088.team"
  const teammateIds = ["buff_j8kf2r9m4q", "buff_6646686e01", "buff_7a09645b2f"]
  const fieldId = "field.defense_v5.v3_1.p1.wenyin_gongzhen"
  const externalEngineId = "wEngine:zzz_wiki_1753.team"
  const ownRuntime = {
    [selfId]: { effects: { "effect-1": { coverage: 0.4 } } },
    [selfCinemaId]: { effects: { "effect-1": { coverage: 0.5 } } },
    [engineSelfId]: { effects: { effect_wiki_2088_self_fire_res_ignore: { enabled: true } } },
    [engineTeamId]: { effects: { effect_wiki_2088_team_dmg: { stacks: 1, coverage: 0.6 } } },
  }
  const config = {
    wEngineId: "zzz_wiki_2088",
    cinemaLevel: 1,
    combat: {
      activeBuffIds: [selfCinemaId, engineSelfId, engineTeamId, ...teammateIds, fieldId, externalEngineId, "custom.legacy-e2e"],
      manuallyUncheckedDefaultBuffIds: [selfId],
      runtimeInputs: {
        ...ownRuntime,
        ...Object.fromEntries([...teammateIds, fieldId, externalEngineId, "custom.legacy-e2e"].map(id => [id, { coverage: 0.7 }])),
        "teammate:qianxia": { parameters: { count: 2 } },
      },
      addedBuffs: [
        { id: "custom.legacy-e2e", name: { zhCN: "旧版自定义增益" }, sourceKind: "custom", sourceCategory: "custom", stats: [{ stat: "atkFlat", value: 123 }] },
        { id: externalEngineId, sourceKind: "wEngineTeam", wEngineModificationLevel: 3 },
      ],
    },
  }
  await page.addInitScript(({ seededConfig, defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("teammate-reset-e2e-seeded")) return
    sessionStorage.setItem("teammate-reset-e2e-seeded", "1")
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const selection = {
      version: 2, currentOwnerId: "default",
      byOwner: { default: { currentAgentId: "ye_shunguang", byAgent: { ye_shunguang: seededConfig } } },
    }
    for (const key of ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]) {
      localStorage.setItem(key, JSON.stringify(selection))
    }
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { seededConfig: config, defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })
  await page.goto("/")
  await expect(page.getByTestId("open-buff-picker")).toBeVisible()
  expect((await savedSelection(page)).combat.activeBuffIds).toEqual(expect.arrayContaining(teammateIds))

  // Opening non-team scoped modals must not trigger the legacy >2-teammate reset.
  await page.getByTestId("open-character-config").click()
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await page.getByTestId("open-env-buff-picker").click()
  await page.getByRole("button", { name: "取消", exact: true }).click()
  expect((await savedSelection(page)).combat.activeBuffIds).toEqual(expect.arrayContaining(teammateIds))

  // Entering team scope on a legacy >2-teammate save asks for confirmation before mutating anything.
  await page.getByTestId("open-buff-picker").click()
  const legacyConfirm = page.getByTestId("legacy-teammate-reset-modal")
  await expect(legacyConfirm).toBeVisible()
  await page.getByTestId("legacy-teammate-reset-cancel").click()
  await expect(legacyConfirm).toHaveCount(0)
  expect((await savedSelection(page)).combat.activeBuffIds).toEqual(expect.arrayContaining(teammateIds))

  // Confirming cleanup persists the reset and opens the team picker with the notice.
  await page.getByTestId("open-buff-picker").click()
  await expect(legacyConfirm).toBeVisible()
  await page.getByTestId("legacy-teammate-reset-confirm").click()
  const notice = page.getByText("旧配置包含超过两名队友，已保留自身及自身音擎 Buff，其余已重置", { exact: true })
  await expect(notice).toBeVisible()

  await expect.poll(async () => (await savedSelection(page))?.buffPickerState).toMatchObject({
    origin: "legacyUser",
    teammateSlots: [null, null],
  })
  const reset = await savedSelection(page)
  expect(reset.buffPickerState.origin).toBe("legacyUser")
  expect(reset.combat.activeBuffIds).toEqual([selfCinemaId, engineSelfId, engineTeamId])
  expect(reset.combat.manuallyUncheckedDefaultBuffIds).toEqual([selfId])
  expect(reset.combat.runtimeInputs).toEqual(ownRuntime)
  expect(reset.combat.addedBuffs).toEqual([])
  await expect(page.getByTestId("teammate-inline-picker")).toBeVisible()

  // Subsequent edits remain a cancellable draft even though the reset was immediate.
  await chooseTeammate(page, 0, "千夏")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  expect((await savedSelection(page)).combat).toEqual(reset.combat)
  expect((await savedSelection(page)).buffPickerState).toMatchObject({
    origin: "legacyUser",
    teammateSlots: [null, null],
  })

  // Own and own-W-Engine Buffs remain intact in the character scoped modal.
  await page.getByTestId("open-character-config").click()
  await expect(page.locator(`[data-buff-id="${selfId}"]`)).not.toHaveClass(/is-selected/)
  await expect(page.locator(`[data-buff-id="${selfCinemaId}"]`)).toHaveClass(/is-selected/)
  await expect(page.locator(`[data-buff-id="${engineSelfId}"]`)).toHaveClass(/is-selected/)
  await expect(page.locator(`[data-buff-id="${engineTeamId}"]`)).toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await page.reload()
  await openTeammates(page)
  await expect(notice).toHaveCount(0)
  await expect(page.getByTestId("teammate-inline-picker")).toBeVisible()
  const restored = await savedSelection(page)
  expect(restored.combat).toEqual(reset.combat)
  expect(restored.buffPickerState).toMatchObject({
    origin: "legacyUser",
    teammateSlots: [null, null],
  })
  await page.getByRole("button", { name: "取消", exact: true }).click()
})
