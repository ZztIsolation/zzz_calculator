import { defineComponent, h, KeepAlive, reactive, ref } from "vue"
import { routeLocationKey, routerKey } from "vue-router"
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import DiscsView from "@/views/DiscsView.vue"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import { sharedExternalSyncConflict } from "@runtime/cross-tab-sync"
import { CURRENT_ACCOUNT_STORAGE_KEY } from "@runtime/selection-storage.js"
import { normalizeInventoryStore } from "@core/inventory-model.js"

const catalogFixture = vi.hoisted(() => ({
  catalog: {
    driveDiscSets: [{
      id: "woodpecker_electro",
      name: { zhCN: "啄木鸟电音" },
      images: { icon: "/assets/drive-discs/woodpecker_electro-1d2002e8.webp" },
    }, {
      id: "swing_jazz",
      name: { zhCN: "摇摆爵士" },
      images: { icon: "/assets/drive-discs/swing_jazz-d60e7e81.webp" },
    }, {
      id: "scanner-set-48ee0a14625f",
      name: { zhCN: "折枝剑歌" },
      images: { icon: "/assets/drive-discs/branch_blade_song-75637805.webp" },
    }],
  },
  meta: {
    agents: [
      { id: "agent-a", name: { zhCN: "角色甲" } },
      { id: "agent-b", name: { zhCN: "角色乙" } },
    ],
    wEngines: [],
    combatBuffs: [],
    statRules: {
      statDisplay: {
        hpFlat: { label: { zhCN: "生命值" } },
        atkFlat: { label: { zhCN: "攻击力" } },
        defFlat: { label: { zhCN: "防御力" } },
        hpPct: { label: { zhCN: "生命值%" } },
        atkPct: { label: { zhCN: "攻击力%" } },
        defPct: { label: { zhCN: "防御力%" } },
        critRate: { label: { zhCN: "暴击率" } },
        critDmg: { label: { zhCN: "暴击伤害" } },
        anomalyProficiency: { label: { zhCN: "异常精通" } },
        penFlat: { label: { zhCN: "穿透值" } },
        fireDmg: { label: { zhCN: "火属性伤害加成" } },
        iceResIgnore: { label: { zhCN: "冰抗性无视" } },
      },
      driveDisc: {
        mainStatPools: {
          1: ["hpFlat"],
          2: ["atkFlat"],
          3: ["defFlat"],
          4: ["hpPct", "atkPct", "defPct", "critRate", "critDmg", "anomalyProficiency"],
          5: ["fireDmg"],
          6: ["hpPct"],
        },
        subStatPool: [
          "hpFlat",
          "atkFlat",
          "defFlat",
          "hpPct",
          "atkPct",
          "defPct",
          "critRate",
          "critDmg",
          "anomalyProficiency",
          "penFlat",
        ],
        sRankSubStatBaseStep: {
          hpFlat: 112,
          atkFlat: 19,
          defFlat: 15,
          hpPct: 3,
          atkPct: 3,
          defPct: 4.8,
          critRate: 2.4,
          critDmg: 4.8,
          anomalyProficiency: 9,
          penFlat: 9,
        },
      },
    },
  },
}))

const messageFixture = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

vi.mock("@runtime/catalog-loader.js", () => ({
  loadCatalog: vi.fn(async () => catalogFixture.catalog),
  loadMeta: vi.fn(async () => catalogFixture.meta),
}))

vi.mock("naive-ui", () => ({
  NAlert: {
    props: ["title"],
    template: "<aside role=\"alert\"><strong>{{ title }}</strong><slot /></aside>",
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: "<button :disabled=\"disabled\" :data-button-type=\"type || undefined\" :data-loading=\"loading || undefined\" @click=\"$emit('click', $event)\"><slot name=\"icon\" /><slot /></button>",
  },
  NCard: {
    template: "<div class=\"n-card\"><slot /></div>",
  },
  NCheckbox: {
    props: ["checked", "disabled"],
    emits: ["update:checked"],
    template: "<label><input type=\"checkbox\" :checked=\"checked\" :disabled=\"disabled\" @change=\"$emit('update:checked', $event.target.checked)\"><slot /></label>",
  },
  NDrawer: {
    props: ["show"],
    template: "<div v-if=\"show\"><slot /></div>",
  },
  NDrawerContent: {
    template: "<section><slot /></section>",
  },
  NInput: {
    props: ["value"],
    emits: ["update:value"],
    template: "<input :value=\"value\" @input=\"$emit('update:value', $event.target.value)\">",
  },
  NInputNumber: {
    props: ["value", "size"],
    emits: ["update:value"],
    template: "<input :value=\"value\" @input=\"$emit('update:value', Number($event.target.value))\">",
  },
  NModal: {
    props: ["show", "title"],
    template: "<div v-if=\"show\" class=\"test-modal\"><h2>{{ title }}</h2><slot /><slot name=\"footer\" /></div>",
  },
  NProgress: {
    template: "<div class=\"progress\"></div>",
  },
  NSelect: {
    props: ["value", "options", "multiple"],
    emits: ["update:value"],
    template: `
      <select
        :value="value"
        :multiple="multiple !== undefined && multiple !== false"
        @change="$emit('update:value', multiple !== undefined && multiple !== false ? Array.from($event.target.selectedOptions).map(option => option.value) : $event.target.value)"
      >
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    `,
  },
  NSpin: {
    template: "<div class=\"spin\"></div>",
  },
  NTab: {
    props: ["name"],
    template: "<button type=\"button\"><slot /></button>",
  },
  NTabs: {
    template: "<div><slot /></div>",
  },
  NTag: {
    template: "<span><slot /></span>",
  },
  useMessage: () => messageFixture,
}))

function seedInventory(driveDiscs: any[], driveDiscLoadouts: any[] = []) {
  localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscs,
    driveDiscLoadouts,
  }))
}

async function mountView(
  reservationUiEnabled = false,
  exclusionUiEnabled = false,
  packetCaptureUiEnabled = false,
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const appConfigStore = useAppConfigStore(pinia)
  appConfigStore.$patch({
    loaded: true,
    config: {
      maintenanceEnabled: false,
      scanTelemetryEnabled: false,
      scanTelemetryRetentionDays: 30,
      enkaImportEnabled: false,
      driveDiscReservationsUiEnabled: reservationUiEnabled,
      driveDiscExclusionsUiEnabled: exclusionUiEnabled,
      packetCaptureUiEnabled,
    },
  })
  const wrapper = mount(DiscsView, {
    global: {
      plugins: [pinia],
      stubs: {
        ConfirmDialog: {
          props: ["show", "title", "message", "confirmText", "danger", "busy", "error", "warning"],
          emits: ["update:show", "confirm"],
          template: `<div v-if="show" class="test-confirm-dialog"><h2>{{ title }}</h2><p>{{ message }}</p><aside v-if="error" role="alert">{{ error }}</aside><button type="button" :disabled="busy" @click="$emit('update:show', false)">取消</button><button type="button" :disabled="busy" @click="!busy && $emit('confirm')">{{ confirmText || '确认' }}</button></div>`,
        },
        RouterLink: {
          props: ["to"],
          template: `<a :href="to"><slot /></a>`,
        },
      },
    },
  })
  await flushPromises()
  return wrapper
}

function button(wrapper: any, label: string) {
  const match = wrapper.findAll("button").find((item: any) => item.text().trim() === label)
  if (!match) {
    throw new Error(`Button not found: ${label}`)
  }
  return match
}

async function openPresetsSection(wrapper: any) {
  const tab = wrapper.findAll('[data-testid="discs-section-tabs"] button')
    .find((item: any) => item.text().includes("套装预设"))
  if (!tab) throw new Error("Presets section tab not found")
  await tab.trigger("click")
  await flushPromises()
}

async function setSubStat(wrapper: any, index: number, stat: string, rolls: number) {
  const row = wrapper.findAll(".substat-editor-row")[index]
  const selects = row.findAll("select")
  await selects[0].setValue(stat)
  await selects[1].setValue(String(rolls))
  return row
}

function driveDisc(slot: number, overrides: any = {}) {
  return {
    id: `preset-disc-${slot}`,
    ownerId: "default",
    setId: "woodpecker_electro",
    setName: "啄木鸟电音",
    partition: slot,
    rarity: "S",
    level: 15,
    maxLevel: 15,
    mainStat: { stat: slot === 1 ? "hpFlat" : "atkPct", value: slot === 1 ? 2200 : 30 },
    subStats: [
      { stat: "critRate", value: 4.8 },
      { stat: "critDmg", value: 9.6 },
    ],
      source: { type: "zzz-scanner", sequence: slot + 20 },
    ...overrides,
  }
}

describe("DiscsView", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("shows a rejected cross-tab deletion in the confirmation and leaves the disc untouched", async () => {
    seedInventory([driveDisc(1)])
    const wrapper = await mountView()
    try {
      await wrapper.get(".inventory-table tbody tr").trigger("click")
      await button(wrapper, "删除").trigger("click")
      localStorage.setItem("zzz-calculator.currentAccount.v1", "other")
      const dialog = wrapper.get(".test-confirm-dialog")
      await button(dialog, "删除").trigger("click")
      await flushPromises()
      expect(dialog.get('[role="alert"]').text()).toContain("账号")
      expect(useInventoryStore().driveDiscs).toHaveLength(1)
      expect(JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1")!).driveDiscs).toHaveLength(1)
      await button(dialog, "取消").trigger("click")
      expect(wrapper.find(".test-confirm-dialog").exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("paginates warehouse rows by a remembered page size while searching the full inventory", async () => {
    seedInventory(Array.from({ length: 45 }, (_, i) => driveDisc(1, {
      id: `page-disc-${i}`, setName: i === 44 ? "末页测试盘" : "啄木鸟电音",
    })))
    const wrapper = await mountView()
    const pagination = () => wrapper.get('[aria-label="驱动盘分页"]').text()
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(5)
    expect(pagination()).toContain("共 45 张")
    await button(wrapper, "下一页").trigger("click")
    expect(pagination()).toContain("第 2 / 9 页")

    // Direct page jump to page 5 works cleanly
    const jumpInput = wrapper.get('input[aria-label="跳转页码"]')
    await jumpInput.setValue("5")
    await jumpInput.trigger("keydown", { key: "Enter" })
    expect(pagination()).toContain("第 5 / 9 页")

    await wrapper.get('select[aria-label="每页显示数量"]').setValue("50")
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(45)
    expect(pagination()).toContain("第 1 / 1 页")
    expect(localStorage.getItem("zzz-calculator.webapp.discs.pageSize.v2")).toBe("50")

    useInventoryStore().search = "末页测试盘"
    await flushPromises()
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(1)
    expect(pagination()).toContain("第 1 / 1 页")
    expect(useInventoryStore().driveDiscs).toHaveLength(45)
    wrapper.unmount()

    // 重新打开页面时沿用上次选择的每页数量
    const reopened = await mountView()
    expect((reopened.get('select[aria-label="每页显示数量"]').element as HTMLSelectElement).value).toBe("50")
    reopened.unmount()
  })

  it.each([true, false])("filters presets by agent, including unknown and public presets (visual=%s)", async visual => {
    seedInventory([driveDisc(1)], ["agent-a", "agent-a", "agent-b", "retired-agent", ""].map((agentId, i) => ({
      id: `filter-${i}`, ownerId: "default", name: `预设${i}`, agentId,
      driveDiscIdsBySlot: { 1: "preset-disc-1" },
    })))
    const wrapper = await mountView(visual)
    await openPresetsSection(wrapper)
    const titles = () => wrapper.findAll("h3").map(title => title.text())
    expect(titles()).toEqual(["预设0", "预设1", "预设2", "预设3", "预设4"])
    const picker = wrapper.get('[aria-label="预设代理人"]')
    expect(picker.text()).toContain("全部角色（5 套）")
    expect(picker.text()).toContain("角色甲（2 套）")
    await picker.setValue("agent-a")
    expect(titles()).toEqual(["预设0", "预设1"])
    await picker.setValue("retired-agent")
    expect(titles()).toEqual(["预设3"])
    await picker.setValue("")
    expect(titles()).toEqual(["预设4"])
    await picker.setValue("agent-b")
    await useInventoryStore().removeLoadout("filter-2")
    await flushPromises()
    expect(titles()).toEqual(["预设0", "预设1", "预设3", "预设4"])
    expect(useInventoryStore().driveDiscs[0].reservedForAgentId).toBeFalsy()
    wrapper.unmount()
  })

  it("shows the saved agent after creating or reassigning a preset", async () => {
    seedInventory([driveDisc(1)], [{ id: "existing", name: "原预设", agentId: "agent-a", driveDiscIdsBySlot: {} }])
    const wrapper = await mountView(true)
    await openPresetsSection(wrapper)
    await button(wrapper, "新增预设").trigger("click")
    expect((wrapper.get('[aria-label="套装预设名称"]').element as HTMLInputElement).value).toBe("角色甲 · 预设 1")
    expect(wrapper.findAll('[data-layout-surface="loadout-editor"] select[aria-label$="号位驱动盘"]')).toHaveLength(0)
    await wrapper.get('[aria-label="套装预设名称"]').setValue("乙的新预设")
    await wrapper.get('[aria-label="套装预设角色"]').setValue("agent-b")
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    expect(wrapper.findAll("h3").map(title => title.text())).toEqual(["乙的新预设"])
    await button(wrapper, "编辑").trigger("click")
    await wrapper.get('[aria-label="套装预设角色"]').setValue("agent-a")
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    expect(wrapper.findAll("h3")).toHaveLength(2)
    wrapper.unmount()
  })

  it("renders drive disc set icons from the catalog in the inventory table", async () => {
    seedInventory([{
      id: "disc-a",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 1,
      rarity: "S",
      level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 4.8 }],
        source: { type: "zzz-scanner", sequence: 7 },
    }])

    const wrapper = await mountView()
    const identity = wrapper.find(".disc-row-identity")

    expect(identity.exists()).toBe(true)
    expect(identity.find("img").attributes("src")).toMatch(/^\/assets\/thumbs\/drive-discs\/woodpecker_electro-1d2002e8\.[a-f0-9]{16}\.webp$/)
    expect(identity.text()).toContain("啄木鸟电音")
    expect(identity.text()).toContain("#7")
    expect(identity.text()).toContain("扫描器")
  })

  it("falls back to the shared empty drive disc icon for unknown sets", async () => {
    seedInventory([{
      id: "disc-unknown",
      ownerId: "default",
      setId: "unknown_set",
      setName: "未知套装",
      partition: 2,
      rarity: "A",
      level: 9,
      mainStat: { stat: "hpFlat", value: 1200 },
      subStats: [],
    }])

    const wrapper = await mountView()
    const identity = wrapper.find(".disc-row-identity")

    expect(identity.find("img").attributes("src")).toBe("/assets/drive-discs/empty-e2b6d25d.svg")
    expect(identity.text()).toContain("未知套装")
    expect(identity.text()).not.toContain("disc-unknown")
  })

  it("does not expose calculation-specific substat analysis from the inventory page", async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).not.toContain("词条分析")
  })

  it("keeps scan as the only primary command when inventory has discs and hides export when empty", async () => {
    const emptyWrapper = await mountView()
    const emptyToolbar = emptyWrapper.find('[data-layout-surface="drive-discs-page"] > .panel > .panel-header .toolbar')
    expect(emptyToolbar.findAll("button").map(item => item.text().trim())).toEqual([
      "手动添加",
      "撤销上次导入",
      "导入文件",
      "扫描",
    ])
    expect(emptyToolbar.findAll("button").filter(item => item.attributes("data-button-type") === "primary")).toHaveLength(0)
    emptyWrapper.unmount()

    seedInventory([driveDisc(1)])
    const wrapper = await mountView()
    const toolbar = wrapper.find('[data-layout-surface="drive-discs-page"] > .panel > .panel-header .toolbar')

    expect(toolbar.findAll("button").map(item => item.text().trim())).toEqual([
      "手动添加",
      "撤销上次导入",
      "导入文件",
      "导出全部",
      "扫描",
    ])
    expect(toolbar.text()).not.toContain("刷新")
    expect(toolbar.text()).not.toContain("更多")
    expect(toolbar
      .findAll("button")
      .filter(item => item.attributes("data-button-type") === "primary")
      .map(item => item.text().trim())).toEqual(["扫描"])
  })

  it("reloads inventory when the browser tab becomes visible again", async () => {
    const wrapper = await mountView()
    const inventory = useInventoryStore()
    const load = vi.spyOn(inventory, "load")
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
    try {
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).toHaveBeenCalledTimes(1)

      // 页面仍处于后台时不重复读取。
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).toHaveBeenCalledTimes(1)
    } finally {
      delete (document as any).visibilityState
      wrapper.unmount()
    }
  })

  it("shows active filters as removable chips with a clear-all action", async () => {
    seedInventory([driveDisc(1, { setName: "啄木鸟电音" }), driveDisc(2, { setName: "混沌爵士" })])
    const wrapper = await mountView()
    expect(wrapper.find('[aria-label="当前筛选条件"]').exists()).toBe(false)

    const inventory = useInventoryStore()
    inventory.search = "啄木鸟"
    inventory.setFilterIds = ["woodpecker_electro"]
    inventory.slotFilter = 1
    await flushPromises()
    const chips = () => wrapper.findAll(".active-filter-chip").map(chip => chip.text())
    expect(chips()).toEqual(["搜索：啄木鸟", "套装：啄木鸟电音", "1号位"])

    await wrapper.findAll(".active-filter-chip")[2]!.trigger("click")
    expect(inventory.slotFilter).toBe(0)
    expect(chips()).toEqual(["搜索：啄木鸟", "套装：啄木鸟电音"])

    await wrapper.get('[data-testid="clear-drive-disc-filters"]').trigger("click")
    expect(inventory.search).toBe("")
    expect(inventory.setFilterIds).toEqual([])
    expect(wrapper.find('[aria-label="当前筛选条件"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("keeps the production inventory UI unchanged while the reservation flag is off", async () => {
    seedInventory([driveDisc(1, { reservedForAgentId: "agent-a" })])
    const wrapper = await mountView(false)

    expect(wrapper.find('[aria-label="专属角色筛选"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="调整专属角色"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reset-disc-restrictions-btn"]').exists()).toBe(false)
    expect(wrapper.find(".loadout-visual-grid").exists()).toBe(false)
  })

  it("filters unknown owners and requires confirmation before transferring one disc", async () => {
    seedInventory([
      driveDisc(1, { id: "public-filter-disc", setName: "公共筛选盘" }),
      driveDisc(2, { id: "known-filter-disc", setName: "已知角色筛选盘", reservedForAgentId: "agent-a" }),
      driveDisc(3, { id: "unknown-filter-disc", setName: "未知角色筛选盘", reservedForAgentId: "retired-agent" }),
    ])
    const wrapper = await mountView(true)
    const filter = wrapper.get('[aria-label="专属角色筛选"]')

    expect(filter.findAll("option").map(option => option.text())).toContain("未知角色（retired-agent）")
    await filter.setValue("reserved")
    expect(wrapper.findAll("tbody tr")).toHaveLength(2)
    await filter.setValue("agent-a")
    expect(wrapper.findAll("tbody tr")).toHaveLength(1)

    await wrapper.get('[aria-label="调整专属角色"]').trigger("click")
    await wrapper.get('select[aria-label="专属角色"]').setValue("agent-b")
    await button(wrapper, "应用专属").trigger("click")
    await flushPromises()
    let persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs.find((disc: any) => disc.id === "known-filter-disc").reservedForAgentId).toBe("agent-a")
    expect(wrapper.text()).toContain("角色甲 → 角色乙")

    await button(wrapper, "转移并锁定").trigger("click")
    await flushPromises()
    persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs.find((disc: any) => disc.id === "known-filter-disc").reservedForAgentId).toBe("agent-b")
  })

  it("filters effective exclusions by role and manages explicit unknown-role exclusions", async () => {
    seedInventory([
      driveDisc(1, { id: "available-disc", setName: "可用盘" }),
      driveDisc(2, { id: "explicit-disc", setName: "主动排除盘", excludedForAgentIds: ["agent-a"] }),
      driveDisc(3, { id: "locked-other-disc", setName: "其他角色锁定盘", reservedForAgentId: "agent-b" }),
      driveDisc(4, { id: "unknown-exclusion-disc", setName: "未知角色排除盘", excludedForAgentIds: ["retired-agent"] }),
    ])
    const wrapper = await mountView(true, true)

    expect(wrapper.text()).toContain("使用限制")
    expect(wrapper.find('[aria-label="专属角色筛选"]').exists()).toBe(false)
    expect(wrapper.get('[aria-label="限制角色筛选"]').findAll("option").map(option => option.text())).toContain("未知角色（retired-agent）")

    await wrapper.get('[aria-label="限制状态筛选"]').setValue("excluded")
    await wrapper.get('[aria-label="限制角色筛选"]').setValue("agent-a")
    const filteredText = wrapper.find("tbody").text()
    expect(filteredText).toContain("主动排除盘")
    expect(filteredText).toContain("其他角色锁定盘")
    expect(filteredText).not.toContain("可用盘")

    await wrapper.get('[aria-label="限制状态筛选"]').setValue("")
    await wrapper.get('[aria-label="限制角色筛选"]').setValue("")
    const availableRow = wrapper.findAll("tbody tr").find(row => row.text().includes("可用盘"))
    await availableRow?.get('[aria-label="管理排除角色"]').trigger("click")
    await wrapper.get('[aria-label="主动排除角色"]').setValue(["agent-a", "retired-agent"])
    await button(wrapper, "保存排除设置").trigger("click")
    await flushPromises()

    const persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs.find((disc: any) => disc.id === "available-disc").excludedForAgentIds)
      .toEqual(["agent-a", "retired-agent"])
  })

  it("renders six visual preset slots and keeps picker edits as drafts until save", async () => {
    const original = driveDisc(1, { reservedForAgentId: "agent-a" })
    const candidate = driveDisc(1, {
      id: "candidate-disc-1",
      setId: "swing_jazz",
      setName: "摇摆爵士",
        source: { type: "zzz-scanner", sequence: 88 },
      reservedForAgentId: "agent-b",
    })
    const discs = [original, candidate, driveDisc(2), driveDisc(3), driveDisc(4)]
    seedInventory(discs, [{
      id: "visual-loadout",
      ownerId: "default",
      name: "角色甲可视套装",
      agentId: "agent-a",
      driveDiscIdsBySlot: {
        1: original.id,
        2: "preset-disc-2",
        3: "preset-disc-3",
        4: "preset-disc-4",
        5: "deleted-disc-5",
      },
      score: 197608702,
    }])
    const wrapper = await mountView(true)
    await openPresetsSection(wrapper)
    const card = wrapper.get(".loadout-visual-card")

    expect(card.findAll(".disc-slot-card")).toHaveLength(6)
    expect(card.text()).toContain("专属 1 / 6")
    expect(card.text()).toContain("评分 197,608,702")
    expect(card.text()).toContain("驱动盘已缺失")
    expect(card.text()).toContain("未选择")
    expect(card.text()).not.toContain("整套锁定")

    await button(wrapper, "编辑").trigger("click")
    await wrapper.get('.loadout-editor-slot-grid .disc-slot-card[data-slot="1"]').trigger("click")
    await wrapper.get('[aria-label*="摇摆爵士"]').trigger("click")
    await button(wrapper, "取消").trigger("click")

    const persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscLoadouts[0].driveDiscIdsBySlot["1"]).toBe(original.id)
    expect(persisted.driveDiscs.find((disc: any) => disc.id === candidate.id).reservedForAgentId).toBe("agent-b")
  })

  it("keeps a timed-out loadout save visible and allows an explicit retry", async () => {
    const wrapper = await mountView()
    await openPresetsSection(wrapper)
    const inventoryStore = useInventoryStore()
    let rejectFirstSave!: (reason: unknown) => void
    const firstSave = new Promise((_, reject) => {
      rejectFirstSave = reject
    })
    const save = vi.spyOn(inventoryStore, "saveLoadout")
      .mockReturnValueOnce(firstSave as any)
      .mockResolvedValueOnce({ id: "retry-loadout" } as any)

    await button(wrapper, "新增预设").trigger("click")
    const modal = wrapper.find(".test-modal")
    const nameInput = modal.get('[aria-label="套装预设名称"]')
    await nameInput.setValue("保留的套装草稿")
    await button(wrapper, "保存").trigger("click")

    expect(button(wrapper, "保存").attributes()).toHaveProperty("disabled")
    expect(button(wrapper, "取消").attributes()).toHaveProperty("disabled")
    rejectFirstSave(Object.assign(new Error("lock timeout"), { code: "DRIVE_DISC_STORE_BUSY" }))
    await flushPromises()

    expect(wrapper.find(".test-modal").exists()).toBe(true)
    expect(wrapper.get('[data-testid="loadout-save-error"]').text()).toContain("其他页面或旧版本页面正在写入驱动盘库存")
    expect(wrapper.get('[aria-label="套装预设名称"]').element).toHaveProperty("value", "保留的套装草稿")
    expect(button(wrapper, "保存").attributes()).not.toHaveProperty("disabled")
    expect(messageFixture.error).toHaveBeenCalled()

    await button(wrapper, "保存").trigger("click")
    await flushPromises()

    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[0][1]).toMatchObject({
      waitTimeoutMs: 5_000,
      storageTimeoutMs: 15_000,
      purpose: "保存套装预设",
    })
    expect(wrapper.find(".test-modal").exists()).toBe(false)
    expect(messageFixture.success).toHaveBeenCalledWith("套装预设已保存")
  })

  it("makes visual loadout slots read-only while a save is pending", async () => {
    seedInventory([driveDisc(1)])
    const wrapper = await mountView(true)
    await openPresetsSection(wrapper)
    const inventoryStore = useInventoryStore()
    let resolveSave!: (value: unknown) => void
    vi.spyOn(inventoryStore, "saveLoadout").mockReturnValue(new Promise(resolve => {
      resolveSave = resolve
    }) as any)

    await button(wrapper, "新增预设").trigger("click")
    expect(wrapper.findAll(".loadout-editor-slot-grid .disc-slot-card-manual")).toHaveLength(6)
    await button(wrapper, "保存").trigger("click")

    expect(wrapper.findAll(".loadout-editor-slot-grid .disc-slot-card-manual")).toHaveLength(0)
    await wrapper.get('.loadout-editor-slot-grid .disc-slot-card[data-slot="1"]').trigger("click")
    expect(wrapper.find('[data-layout-surface="loadout-drive-disc-picker"]').exists()).toBe(false)

    resolveSave({ id: "visual-save" })
    await flushPromises()
  })

  it("shows the required game display modes and inventory page before scanning while hiding off-state telemetry", async () => {
    const wrapper = await mountView()
    const inventoryStore = useInventoryStore()
    inventoryStore.scanConnected = true
    inventoryStore.scanStatus = "ready"
    inventoryStore.scanHelperVersion = "1.3.1"
    inventoryStore.scanScannerVersion = "1.0.43"

    await button(wrapper, "扫描").trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="ocr-runtime-pill"]').attributes("title")).toBe("扫描助手 v1.3.1 · 扫描器 v1.0.43")
    expect(wrapper.find('[data-testid="scan-telemetry-note"]').exists()).toBe(false)
    const reminder = wrapper.get('[data-testid="scan-prerequisite-box"]')
    expect(reminder.text()).toContain("请先打开游戏背包中的「驱动盘」界面")
    expect(reminder.text()).toContain("建议关闭 HDR")
    expect(reminder.text()).toContain("无限制")
    expect(reminder.text()).toContain("1920 × 1080 全屏")
    expect(reminder.text()).toContain("1600 × 900 窗口")
    expect(reminder.text()).toContain("1280 × 720 窗口")
    expect(reminder.text()).toContain("影响识别速度和准确率")
  })

  it.each(["uac_cancelled", "child_start_failed"])("keeps one footer action for %s and retains disabled config during preparation", async code => {
    const wrapper = await mountView()
    const inventoryStore = useInventoryStore()
    inventoryStore.$patch({ scanConnected: true, scanStatus: "ready", scanHelperVersion: "1.3.1", scanScannerVersion: "1.0.49" })
    await button(wrapper, "扫描").trigger("click")
    await flushPromises()
    inventoryStore.updateScanPreferences({ runAsAdmin: true })
    inventoryStore.applyScannerFailure({ code, phase: "launch", message: "拒绝访问。", diagnosticId: "view-launch" })
    await flushPromises()

    const recovery = wrapper.get(".scanner-startup-recovery")
    expect(recovery.attributes("role")).toBe(code === "uac_cancelled" ? "status" : "alert")
    expect(wrapper.get('[data-testid="ocr-runtime-pill"]').attributes("title")).toBe("扫描助手 v1.3.1 · 扫描器 v1.0.49")
    expect(recovery.findAll('[data-button-type="primary"]')).toHaveLength(0)
    expect(wrapper.get('[data-layout-surface="scanner-config"]').findAll('[data-button-type="primary"]')).toHaveLength(1)
    expect(button(wrapper, "开始扫描").attributes("disabled")).toBeUndefined()
    expect(recovery.find("details").attributes("open")).toBeUndefined()

    inventoryStore.updateScanPreferences({ runAsAdmin: false })
    await flushPromises()
    const start = vi.spyOn(inventoryStore, "startScan").mockResolvedValue(undefined)
    await button(wrapper, "开始扫描").trigger("click")
    expect(start).toHaveBeenCalledTimes(1)
    inventoryStore.$patch({ scanFailure: null, scanStatus: "preparing", scanStartPending: true })
    await flushPromises()
    expect(wrapper.find('[data-layout-surface="scanner-config"]').exists()).toBe(true)
    expect(button(wrapper, "开始扫描").attributes()).toHaveProperty("disabled")
    expect(wrapper.get('[data-layout-surface="scanner-config"]').findAll('input').every(input => input.attributes("disabled") !== undefined)).toBe(true)
    inventoryStore.$patch({ scanStatus: "ready", scanStartPending: false })
    await flushPromises()
    expect(button(wrapper, "开始扫描").attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("downloads the current account export and hides export & dead filters for an empty inventory", async () => {
    const emptyWrapper = await mountView()
    expect(emptyWrapper.findAll("button").some(item => item.text().trim() === "导出全部")).toBe(false)
    // Empty warehouse hides dead filters, slot tabs, and pagination
    expect(emptyWrapper.find(".inventory-filter-toolbar").exists()).toBe(false)
    expect(emptyWrapper.find('[aria-label="驱动盘槽位筛选"]').exists()).toBe(false)
    expect(emptyWrapper.find('[aria-label="驱动盘分页"]').exists()).toBe(false)
    emptyWrapper.unmount()

    seedInventory([{
      id: "disc-export",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [],
    }])
    const createObjectURL = vi.fn(() => "blob:drive-disc-export")
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    const wrapper = await mountView()

    await button(wrapper, "导出全部").trigger("click")
    await flushPromises()

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0][0] as Blob
    expect(blob.type).toBe("application/json;charset=utf-8")
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:drive-disc-export")
  })

  it("hides manual identity, equipped agent, and rarity controls", async () => {
    const wrapper = await mountView()

    await button(wrapper, "手动添加").trigger("click")
    const modal = wrapper.find(".test-modal")
    expect(modal.find("h2").text()).toBe("新增驱动盘")
    expect(modal.find('[aria-label="驱动盘 ID"]').exists()).toBe(false)
    expect(modal.find('[aria-label="驱动盘装备角色"]').exists()).toBe(false)
    expect(modal.find('[aria-label="驱动盘品质"]').exists()).toBe(false)
    expect(modal.text()).toContain("S 级")
    expect(modal.findAll(".substat-editor-row")).toHaveLength(4)
    expect(modal.text()).not.toContain("新增副词条")
    expect(modal.find('[aria-label^="移除副词条"]').exists()).toBe(false)
  })

  it("offers only legal S-rank substats with clear large and small stat labels", async () => {
    const wrapper = await mountView()
    await button(wrapper, "手动添加").trigger("click")

    await wrapper.find('[aria-label="驱动盘位置"]').setValue("5")
    await flushPromises()

    const typeSelect = wrapper.find('[aria-label="副词条 1 类型"]')
    const optionLabels = typeSelect.findAll("option").map(option => option.text())
    expect(optionLabels).toEqual([
      "小生命（固定生命值）",
      "小攻击（固定攻击力）",
      "小防御（固定防御力）",
      "大生命（生命值%）",
      "大攻击（攻击力%）",
      "大防御（防御力%）",
      "暴击率",
      "暴击伤害",
      "异常精通",
      "穿透值",
    ])
    expect(optionLabels).not.toContain("冰抗性无视")

    await typeSelect.setValue("critRate")
    const secondOptions = wrapper.find('[aria-label="副词条 2 类型"]').findAll("option").map(option => option.attributes("value"))
    expect(secondOptions).not.toContain("critRate")
    expect(secondOptions).toContain("hpFlat")

    const rollOptions = wrapper.find('[aria-label="副词条 1 词条数"]').findAll("option").map(option => option.attributes("value"))
    expect(rollOptions).toEqual(["1", "2", "3", "4", "5", "6"])
  })

  it("clears a conflicting substat without removing its fixed row", async () => {
    const wrapper = await mountView()
    await button(wrapper, "手动添加").trigger("click")
    await wrapper.find('[aria-label="驱动盘位置"]').setValue("4")
    await flushPromises()
    await setSubStat(wrapper, 0, "critRate", 2)
    expect(wrapper.findAll(".substat-editor-row")).toHaveLength(4)

    await wrapper.find('[aria-label="驱动盘主词条"]').setValue("critRate")
    await flushPromises()
    expect(wrapper.findAll(".substat-editor-row")).toHaveLength(4)
    expect(wrapper.get<HTMLSelectElement>('[aria-label="副词条 1 类型"]').element.value).toBe("")
    expect(wrapper.find(".disc-editor-warning").text()).toContain("四个副词条")
  })

  it("converts roll counts into stored values and generates the id on save", async () => {
    const wrapper = await mountView()
    await button(wrapper, "手动添加").trigger("click")

    await setSubStat(wrapper, 0, "critRate", 3)
    await setSubStat(wrapper, 1, "critDmg", 6)
    await setSubStat(wrapper, 2, "anomalyProficiency", 1)
    await setSubStat(wrapper, 3, "atkFlat", 1)

    expect(wrapper.find('[aria-label="副词条 1 换算结果"]').text()).toBe("7.2%")
    expect(wrapper.find('[aria-label="副词条 2 换算结果"]').text()).toBe("28.8%")
    expect(wrapper.find('[aria-label="副词条 3 换算结果"]').text()).toBe("9")
    expect(wrapper.find('[aria-label="副词条 4 换算结果"]').text()).toBe("19")

    await button(wrapper, "保存").trigger("click")
    await flushPromises()

    const store = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    const saved = store.driveDiscs[0]
    expect(saved.id).toMatch(/^disc-\d+-[a-f0-9]+$/)
    expect(saved.rarity).toBe("S")
    expect(saved.maxLevel).toBe(15)
    expect(saved.subStats).toEqual([
      { stat: "critRate", value: 7.2 },
      { stat: "critDmg", value: 28.8 },
      { stat: "anomalyProficiency", value: 9 },
      { stat: "atkFlat", value: 19 },
    ])
    expect(saved.subStats.every((item: any) => !("rolls" in item))).toBe(true)
  })

  it("restores roll counts and preserves hidden equipped-agent data while editing", async () => {
    seedInventory([{
      id: "disc-equipped",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 5,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "fireDmg", value: 30 },
      subStats: [
        { stat: "critRate", value: 7.2 },
        { stat: "critDmg", value: 28.8 },
        { stat: "anomalyProficiency", value: 9 },
        { stat: "atkFlat", value: 19 },
      ],
      equippedBy: "agent-a",
      locked: false,
    }])
    const wrapper = await mountView()

    await wrapper.find("tbody tr").trigger("click")
    expect(wrapper.find(".test-modal h2").text()).toBe("编辑驱动盘")
    expect(wrapper.find('[aria-label="副词条 1 词条数"]').attributes("value")).toBe("3")
    expect(wrapper.find('[aria-label="副词条 1 换算结果"]').text()).toBe("7.2%")
    expect(wrapper.find('[aria-label="驱动盘装备角色"]').exists()).toBe(false)

    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    const store = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(store.driveDiscs[0].equippedBy).toBe("agent-a")
    expect(store.driveDiscs[0].subStats).toEqual([
      { stat: "critRate", value: 7.2 },
      { stat: "critDmg", value: 28.8 },
      { stat: "anomalyProficiency", value: 9 },
      { stat: "atkFlat", value: 19 },
    ])
  })

  it("saves cloneable scanner-disc edits and leaves unrelated browser data unchanged", async () => {
    const rawScan = {
      序号: 1,
      名称: "折枝剑歌",
      槽位: 2,
      品质: "S",
      等级: 15,
    }
    const initialStore = normalizeInventoryStore({
      version: 1,
      updatedAt: "2026-08-01T00:00:00.000Z",
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "默认用户" },
        { id: "alt", label: "二号账号" },
      ],
      imports: [{ id: "scanner-import-1", ownerId: "default", itemCount: 2 }],
      driveDiscs: [{
        id: "scanner-fold-disc",
        ownerId: "default",
        setId: "scanner-set-48ee0a14625f",
        setName: "折枝剑歌",
        canonicalSetName: { zhCN: "折枝剑歌" },
        partition: 2,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "atkFlat", value: 316 },
        subStats: [
          { stat: "hpFlat", value: 224 },
          { stat: "anomalyProficiency", value: 9 },
          { stat: "critRate", value: 4.8 },
          { stat: "atkPct", value: 15 },
        ],
        equippedBy: "agent-a",
        locked: false,
        reservedForAgentId: "agent-a",
        excludedForAgentIds: ["agent-b"],
        source: { type: "zzz-scanner", importId: "scanner-import-1", sequence: 1 },
        raw: rawScan,
        futureDiscField: { preserve: true },
      }, {
        id: "untouched-default-disc",
        ownerId: "default",
        setId: "swing_jazz",
        setName: "摇摆爵士",
        canonicalSetName: { zhCN: "摇摆爵士" },
        partition: 1,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "hpFlat", value: 2200 },
        subStats: [],
        locked: true,
      }, {
        id: "untouched-alt-disc",
        ownerId: "alt",
        setId: "woodpecker_electro",
        setName: "啄木鸟电音",
        canonicalSetName: { zhCN: "啄木鸟电音" },
        partition: 3,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "defFlat", value: 184 },
        subStats: [],
        locked: false,
      }],
      driveDiscLoadouts: [{
        id: "saved-loadout",
        ownerId: "default",
        name: "原有预设",
        driveDiscIdsBySlot: { 1: "untouched-default-disc", 2: "scanner-fold-disc" },
      }],
      futureStoreField: { preserve: true },
    })
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(initialStore))
    localStorage.setItem("zzz-calculator.save-regression-sentinel", "preserve-me")

    const wrapper = await mountView()
    const inventoryStore = useInventoryStore()
    const originalSaveDisc = inventoryStore.saveDisc
    let submitted: any = null
    const saveSpy = vi.spyOn(inventoryStore, "saveDisc").mockImplementation(async input => {
      submitted = input
      expect(() => structuredClone(input)).not.toThrow()
      await originalSaveDisc(input)
    })
    const before = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    const untouchedDefaultBefore = structuredClone(before.driveDiscs.find((disc: any) => disc.id === "untouched-default-disc"))
    const untouchedAltBefore = structuredClone(before.driveDiscs.find((disc: any) => disc.id === "untouched-alt-disc"))
    const targetRow = wrapper.findAll("tbody tr").find(row => row.text().includes("折枝剑歌"))
    expect(targetRow).toBeTruthy()

    await targetRow!.trigger("click")
    const modal = wrapper.find(".test-modal")
    await modal.find('[aria-label="驱动盘套装"]').setValue("swing_jazz")
    await modal.find('[aria-label="驱动盘位置"]').setValue("4")
    await flushPromises()
    await modal.find('[aria-label="驱动盘等级"]').setValue("14")
    await modal.find('[aria-label="驱动盘主词条"]').setValue("critDmg")
    await modal.find('[aria-label="驱动盘主词条数值"]').setValue("48")
    await modal.find('input[type="checkbox"]').setValue(true)
    await setSubStat(wrapper, 0, "defFlat", 3)
    await setSubStat(wrapper, 1, "anomalyProficiency", 3)

    expect(wrapper.find('[aria-label="副词条 1 换算结果"]').text()).toBe("45")
    expect(wrapper.find('[aria-label="副词条 2 换算结果"]').text()).toBe("27")
    await button(wrapper, "保存").trigger("click")
    await flushPromises()

    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.find(".test-modal").exists()).toBe(false)
    expect(submitted).toMatchObject({
      id: "scanner-fold-disc",
      ownerId: "default",
      setId: "swing_jazz",
      setName: "摇摆爵士",
      canonicalSetName: { zhCN: "摇摆爵士" },
      level: 14,
      mainStat: { stat: "critDmg", value: 48 },
      locked: true,
      source: { type: "zzz-scanner", importId: "scanner-import-1", sequence: 1 },
      raw: rawScan,
      futureDiscField: { preserve: true },
      subStats: [
        { stat: "defFlat", value: 45 },
        { stat: "anomalyProficiency", value: 27 },
        { stat: "critRate", value: 4.8 },
        { stat: "atkPct", value: 15 },
      ],
    })

    const after = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    const saved = after.driveDiscs.find((disc: any) => disc.id === "scanner-fold-disc")
    expect(saved).toMatchObject({
      id: "scanner-fold-disc",
      ownerId: "default",
      setId: "swing_jazz",
      setName: "摇摆爵士",
      canonicalSetName: { zhCN: "摇摆爵士" },
      partition: 4,
      level: 14,
      mainStat: { stat: "critDmg", value: 48 },
      locked: true,
      equippedBy: "agent-a",
      reservedForAgentId: "agent-a",
      excludedForAgentIds: ["agent-b"],
      source: { type: "zzz-scanner", importId: "scanner-import-1", sequence: 1 },
      raw: rawScan,
      futureDiscField: { preserve: true },
    })
    expect(saved.subStats).toEqual([
      { stat: "defFlat", value: 45 },
      { stat: "anomalyProficiency", value: 27 },
      { stat: "critRate", value: 4.8 },
      { stat: "atkPct", value: 15 },
    ])
    expect(after.driveDiscs.find((disc: any) => disc.id === "untouched-default-disc")).toEqual(untouchedDefaultBefore)
    expect(after.driveDiscs.find((disc: any) => disc.id === "untouched-alt-disc")).toEqual(untouchedAltBefore)
    expect(after.owners).toEqual(before.owners)
    expect(after.imports).toEqual(before.imports)
    expect(after.driveDiscLoadouts).toEqual(before.driveDiscLoadouts)
    expect(after.futureStoreField).toEqual(before.futureStoreField)
    expect(localStorage.getItem("zzz-calculator.save-regression-sentinel")).toBe("preserve-me")

    const savedRow = wrapper.findAll("tbody tr").find(row => row.text().includes("摇摆爵士") && row.text().includes("#1"))
    expect(savedRow).toBeTruthy()
    await savedRow!.trigger("click")
    expect(wrapper.find('[aria-label="驱动盘等级"]').attributes("value")).toBe("14")
    expect(wrapper.find('[aria-label="副词条 1 词条数"]').attributes("value")).toBe("3")
    expect(wrapper.find('[aria-label="副词条 2 词条数"]').attributes("value")).toBe("3")
    expect(wrapper.find('.test-modal input[type="checkbox"]').attributes()).toHaveProperty("checked")
  })

  it("keeps the editor draft and reports the reason when saving fails", async () => {
    seedInventory([{
      id: "disc-save-failure",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      canonicalSetName: { zhCN: "啄木鸟电音" },
      partition: 5,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "fireDmg", value: 30 },
      subStats: [
        { stat: "critRate", value: 7.2 },
        { stat: "critDmg", value: 28.8 },
        { stat: "anomalyProficiency", value: 9 },
        { stat: "atkFlat", value: 19 },
      ],
    }])
    const wrapper = await mountView()
    const inventoryStore = useInventoryStore()
    let rejectSave!: (reason: Error) => void
    const pendingSave = new Promise<void>((_resolve, reject) => {
      rejectSave = reject
    })
    const saveSpy = vi.spyOn(inventoryStore, "saveDisc").mockReturnValue(pendingSave)

    await wrapper.find("tbody tr").trigger("click")
    await wrapper.find('[aria-label="驱动盘等级"]').setValue("14")
    await button(wrapper, "保存").trigger("click")

    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(button(wrapper, "保存").attributes()).toMatchObject({ disabled: "", "data-loading": "true" })
    await button(wrapper, "保存").trigger("click")
    expect(saveSpy).toHaveBeenCalledTimes(1)

    rejectSave(new Error("浏览器数据库事务失败。"))
    await flushPromises()

    expect(messageFixture.error).toHaveBeenCalledWith("保存驱动盘失败：浏览器数据库事务失败。")
    expect(wrapper.find(".test-modal").exists()).toBe(true)
    expect(wrapper.find('[aria-label="驱动盘等级"]').attributes("value")).toBe("14")
    expect(button(wrapper, "保存").attributes()).not.toHaveProperty("disabled")
    expect(button(wrapper, "保存").attributes()).not.toHaveProperty("data-loading")

    saveSpy.mockResolvedValueOnce(undefined)
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    expect(saveSpy).toHaveBeenCalledTimes(2)
    expect(wrapper.find(".test-modal").exists()).toBe(false)
  })

  it("blocks non-S records without changing stored data", async () => {
    seedInventory([{
      id: "disc-a-rank",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 5,
      rarity: "A",
      level: 9,
      maxLevel: 12,
      mainStat: { stat: "fireDmg", value: 20 },
      subStats: [{ stat: "critRate", value: 3.1 }],
      equippedBy: "agent-a",
    }])
    const wrapper = await mountView()

    await wrapper.find("tbody tr").trigger("click")
    const modal = wrapper.find(".test-modal")
    expect(modal.text()).toContain("手动编辑仅支持 S 级驱动盘")
    expect(modal.text()).not.toContain("原始 JSON 预览")
    expect(modal.find(".raw").exists()).toBe(false)
    expect(button(wrapper, "保存").attributes()).toHaveProperty("disabled")
    const stored = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(stored.driveDiscs[0].subStats).toEqual([{ stat: "critRate", value: 3.1 }])
  })

  it("does not round a non-integral legacy S-rank value", async () => {
    seedInventory([{
      id: "disc-invalid-rolls",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 5,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "fireDmg", value: 30 },
      subStats: [{ stat: "critRate", value: 3.1 }],
    }])
    const wrapper = await mountView()

    await wrapper.find("tbody tr").trigger("click")
    const modal = wrapper.find(".test-modal")
    expect(modal.text()).toContain("无法精确换算为 1～6 个词条")
    expect(modal.find(".raw").exists()).toBe(false)
    expect(button(wrapper, "保存").attributes()).toHaveProperty("disabled")
    const stored = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(stored.driveDiscs[0].subStats).toEqual([{ stat: "critRate", value: 3.1 }])
  })

  it("keeps legacy scan toolbar and empty state intact when packetCaptureUiEnabled is false", async () => {
    const wrapper = await mountView(false, false, false)
    expect(wrapper.find('[data-testid="open-game-import-btn"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="packet-capture-empty-state"]').exists()).toBe(false)
    expect(wrapper.find(".scan-empty-state").exists()).toBe(true)
    expect(button(wrapper, "扫描").exists()).toBe(true)
    expect(button(wrapper, "立即扫描").exists()).toBe(true)
  })

  it("upgrades toolbar primary button and empty dual-cards when packetCaptureUiEnabled is true", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ schemaVersion: 1, status: "ready", packages: [] }),
    })))
    try {
      const wrapper = await mountView(false, false, true)
      const captureStore = usePacketCaptureStore()
      captureStore.setPlatformOverrideForTest(true)
      captureStore.manifestStatus = "ready"
      await flushPromises()

      const toolbar = wrapper.find('[data-layout-surface="drive-discs-page"] > .panel > .panel-header .toolbar')
      // On 0-disc empty warehouse, toolbar yields primary focus to empty state card and hides export
      expect(toolbar.findAll("button").filter(item => item.attributes("data-button-type") === "primary")).toHaveLength(0)
      expect(toolbar.text()).toContain("从游戏导入")
      expect(toolbar.text()).toContain("导入文件")
      expect(toolbar.text()).not.toContain("导出全部")

      // Empty state dual cards: packet capture is default first (left), OCR is second (right) without "推荐" or "极速" badge
      expect(wrapper.find('[data-testid="packet-capture-empty-state"]').exists()).toBe(true)
      const emptyCards = wrapper.findAll(".empty-mode-card")
      expect(emptyCards.map(el => el.attributes("data-testid"))).toEqual([
        "empty-card-packet-capture",
        "empty-card-ocr-scan",
      ])
      const capCard = wrapper.get('[data-testid="empty-card-packet-capture"]')
      const ocrCard = wrapper.get('[data-testid="empty-card-ocr-scan"]')
      expect(capCard.text()).toContain("抓包读取")
      expect(capCard.text()).not.toContain("极速")
      expect(capCard.classes()).toContain("empty-mode-card--recommended")
      expect(ocrCard.text()).toContain("屏幕扫描 (OCR)")
      expect(ocrCard.text()).not.toContain("推荐")
      expect(ocrCard.classes()).not.toContain("empty-mode-card--recommended")

      // Manifest updating shows soft reason on capture card and elevates OCR card as fallback
      captureStore.manifestStatus = "updating"
      captureStore.manifestStatusMessage = "版本适配中"
      await flushPromises()
      expect(capCard.classes()).not.toContain("empty-mode-card--recommended")
      expect(ocrCard.classes()).toContain("empty-mode-card--recommended")
      expect(wrapper.get('[data-testid="empty-capture-soft-reason"]').text()).toContain("版本适配中")

      // Background active badge appears on single primary toolbar button
      captureStore.setStatus("waiting_login")
      await flushPromises()
      expect(wrapper.get('[data-testid="game-import-status-badge"]').text()).toBe("抓包等待中")
      captureStore.resetForTest()
      wrapper.unmount()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("renders concise game instance ID and packet-capture tag instead of internal snapshot-disc IDs", async () => {
    const wrapper = await mountView(false, false, true)
    const inventoryStore = useInventoryStore()
    inventoryStore.store = normalizeInventoryStore({
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "主账号" }],
      driveDiscs: [
        driveDisc(1, {
          id: "snapshot-disc:account-1796831645193:561",
          source: { type: "account-snapshot", sourceName: "zzz-packet-capture", sourceKind: "packet-capture", instanceUid: "561" },
          provenance: {
            version: 1,
            accountSnapshot: {
              sourceName: "zzz-packet-capture",
              sourceKind: "packet-capture",
              instanceUid: "561",
              importedAt: "2026-12-09T00:00:00.000Z",
            },
          },
        }),
      ],
      driveDiscLoadouts: [],
      imports: [],
    })
    await flushPromises()

    const row = wrapper.get("tbody tr")
    expect(row.text()).toContain("#561")
    expect(row.text()).toContain("抓包")
    expect(row.text()).not.toContain("快照")
    expect(row.text()).not.toContain("snapshot-disc:")
    wrapper.unmount()
  })

  it("resolves teammate-only preset characters, collapses multi-preset rows by default, and filters by specialty, attribute, and search", async () => {
    const prevAgents = catalogFixture.meta.agents
    const prevTeammates = (catalogFixture.meta as any).teammateCombatBuffGroups
    try {
      catalogFixture.meta.agents = [
        { id: "agent-a", name: { zhCN: "角色甲" }, specialty: "attack", attribute: "fire" },
        { id: "agent-b", name: { zhCN: "角色乙" }, specialty: "anomaly", attribute: "ice" },
      ] as any
      ;(catalogFixture.meta as any).teammateCombatBuffGroups = [
        { id: "nicole", name: { zhCN: "妮可" }, specialty: "support", attribute: "ether", images: { icon: "/assets/agents/nicole.png" } },
      ]

      const discs = [
        driveDisc(1, { id: "d-wp-1", setId: "woodpecker_electro", setName: "啄木鸟电音" }),
        driveDisc(2, { id: "d-wp-2", setId: "woodpecker_electro", setName: "啄木鸟电音" }),
        driveDisc(3, { id: "d-wp-3", setId: "woodpecker_electro", setName: "啄木鸟电音" }),
        driveDisc(4, { id: "d-wp-4", setId: "woodpecker_electro", setName: "啄木鸟电音" }),
        driveDisc(1, { id: "d-sj-1", setId: "swing_jazz", setName: "摇摆爵士" }),
        driveDisc(2, { id: "d-sj-2", setId: "swing_jazz", setName: "摇摆爵士" }),
      ]
      seedInventory(discs, [
        {
          id: "loadout-a",
          ownerId: "default",
          name: "主C输出套",
          agentId: "agent-a",
          driveDiscIdsBySlot: { 1: "d-wp-1", 2: "d-wp-2", 3: "d-wp-3", 4: "d-wp-4" },
        },
        {
          id: "loadout-nicole",
          ownerId: "default",
          name: "导入配装 · 妮可",
          agentId: "nicole",
          driveDiscIdsBySlot: { 1: "d-sj-1", 2: "d-sj-2" },
        },
        {
          id: "loadout-unknown",
          ownerId: "default",
          name: "历史角色套",
          agentId: "retired-agent",
          driveDiscIdsBySlot: {},
        },
      ])

      const wrapper = await mountView(true)
      expect(wrapper.get(".inventory-table-panel").attributes("style")).toBeUndefined()
      await openPresetsSection(wrapper)

      // No duplicate inline AccountSnapshotImportPanel at bottom of /discs
      expect(wrapper.find('[data-layout-surface="account-snapshot-import"]').exists()).toBe(false)

      // Teammate-only agent displays Chinese name + 队友 badge instead of 未知角色（nicole）
      const presetText = wrapper.get('[data-layout-surface="loadout-presets"]').text()
      expect(presetText).toContain("妮可")
      expect(presetText).toContain("队友")
      expect(presetText).not.toContain("未知角色（nicole）")
      expect(presetText).toContain("未知角色（retired-agent）")

      // Multi-preset All-Agents view starts collapsed into compact summary rows with set pills
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(3)
      expect(wrapper.findAll(".loadout-visual-card .disc-slot-card")).toHaveLength(0)
      expect(presetText).toContain("啄木鸟电音 ×4")
      expect(presetText).toContain("摇摆爵士 ×2")

      // Clicking a preset summary expands its 6 slots
      await wrapper.get('.loadout-visual-card[data-loadout-id="loadout-nicole"] .loadout-summary-trigger').trigger("click")
      expect(wrapper.findAll('.loadout-visual-card[data-loadout-id="loadout-nicole"] .disc-slot-card')).toHaveLength(6)
      expect(wrapper.findAll('.loadout-visual-card[data-loadout-id="loadout-a"] .disc-slot-card')).toHaveLength(0)

      // Expand all / collapse all works cleanly
      await wrapper.get('[data-testid="toggle-all-loadouts-btn"]').trigger("click")
      expect(wrapper.findAll(".loadout-visual-card .disc-slot-card")).toHaveLength(18)
      await wrapper.get('[data-testid="toggle-all-loadouts-btn"]').trigger("click")
      expect(wrapper.findAll(".loadout-visual-card .disc-slot-card")).toHaveLength(0)

      // Filter by specialty (支援 -> only nicole, auto-expands because single match)
      await wrapper.get('[aria-label="预设角色职业"]').setValue("support")
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(1)
      expect(wrapper.get(".loadout-visual-card").text()).toContain("妮可")
      expect(wrapper.findAll(".loadout-visual-card .disc-slot-card")).toHaveLength(6)

      // Reset & filter by attribute (火属性 -> only agent-a)
      await button(wrapper, "重置筛选").trigger("click")
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(3)
      await wrapper.get('[aria-label="预设角色属性"]').setValue("fire")
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(1)
      expect(wrapper.get(".loadout-visual-card").text()).toContain("角色甲")

      // Reset & search by drive disc set name (摇摆爵士 -> matches nicole preset)
      await button(wrapper, "重置筛选").trigger("click")
      await wrapper.get('[aria-label="搜索套装预设"]').setValue("摇摆爵士")
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(1)
      expect(wrapper.get(".loadout-visual-card").text()).toContain("妮可")

      // Selecting a single agent in dropdown auto-expands its 6 slots
      await button(wrapper, "重置筛选").trigger("click")
      await wrapper.get('[aria-label="预设代理人"]').setValue("nicole")
      expect(wrapper.findAll(".loadout-visual-card")).toHaveLength(1)
      expect(wrapper.findAll(".loadout-visual-card .disc-slot-card")).toHaveLength(6)

      // Opening loadout editor picker passes knownAgents (including teammate-only agents like nicole)
      const editBtn = wrapper.get('.loadout-visual-card[data-loadout-id="loadout-nicole"]')
        .findAll("button")
        .find(btn => btn.text().trim() === "编辑")!
      expect(editBtn).toBeTruthy()
      await editBtn.trigger("click")
      await flushPromises()
      const picker = wrapper.findComponent({ name: "DriveDiscPickerModal" })
      expect(picker.exists()).toBe(true)
      expect((picker.props("agents") as any[]).some((item: any) => item.id === "nicole")).toBe(true)

      wrapper.unmount()
    } finally {
      catalogFixture.meta.agents = prevAgents
      ;(catalogFixture.meta as any).teammateCombatBuffGroups = prevTeammates
    }
  })

  it("opens directly on presets via ?tab=presets route query and switches sections cleanly", async () => {
    seedInventory([driveDisc(1)], [{
      id: "route-loadout-1",
      ownerId: "default",
      name: "路由直达预设",
      agentId: "agent-a",
      driveDiscIdsBySlot: { 1: "preset-disc-1" },
    }])
    const pinia = createPinia()
    setActivePinia(pinia)
    useAppConfigStore(pinia).$patch({
      loaded: true,
      config: {
        maintenanceEnabled: false,
        scanTelemetryEnabled: false,
        scanTelemetryRetentionDays: 30,
        enkaImportEnabled: false,
        driveDiscReservationsUiEnabled: true,
        driveDiscExclusionsUiEnabled: false,
        packetCaptureUiEnabled: false,
      },
    })
    const mockRoute = reactive({ name: "discs", query: { tab: "presets" } as Record<string, string> })
    const wrapper = mount(DiscsView, {
      global: {
        plugins: [pinia],
        provide: { [routeLocationKey as symbol]: mockRoute },
        stubs: {
          ConfirmDialog: { template: "<div></div>" },
          RouterLink: { props: ["to"], template: `<a :href="to"><slot /></a>` },
        },
      },
    })
    await flushPromises()

    expect(wrapper.find('[data-layout-surface="loadout-preset-filters"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="new-loadout-preset-btn"]').exists()).toBe(true)
    expect(wrapper.text()).toContain("路由直达预设")

    mockRoute.query = { tab: "inventory" }
    await flushPromises()
    expect(wrapper.find('[data-layout-surface="loadout-preset-filters"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="open-drive-disc-editor"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it("combines multi-select set, main-stat, and reservation filter chips with individual removal and clear-all", async () => {
    seedInventory([
      driveDisc(4, { id: "wp-atk-a", setId: "woodpecker_electro", setName: "啄木鸟电音", mainStat: { stat: "atkPct", value: 30 }, reservedForAgentId: "agent-a" }),
      driveDisc(4, { id: "sj-atk-a", setId: "swing_jazz", setName: "摇摆爵士", mainStat: { stat: "atkPct", value: 30 }, reservedForAgentId: "agent-a" }),
      driveDisc(4, { id: "sj-crit-a", setId: "swing_jazz", setName: "摇摆爵士", mainStat: { stat: "critRate", value: 24 }, reservedForAgentId: "agent-a" }),
    ])
    const wrapper = await mountView(true, false)
    const inventory = useInventoryStore()

    inventory.setFilterIds = ["woodpecker_electro", "swing_jazz"]
    inventory.mainStatFilter = "atkPct"
    inventory.reservationFilter = "agent-a"
    await flushPromises()

    const chips = () => wrapper.findAll(".active-filter-chip").map(chip => chip.text())
    expect(chips()).toEqual(["套装：啄木鸟电音", "套装：摇摆爵士", "主词条：攻击力", "角色甲"])
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(2)

    // Remove only woodpecker_electro set chip; swing_jazz + mainStat + reservation remain active
    await wrapper.get('button[aria-label="清除筛选：套装：啄木鸟电音"]').trigger("click")
    await flushPromises()
    expect(inventory.setFilterIds).toEqual(["swing_jazz"])
    expect(chips()).toEqual(["套装：摇摆爵士", "主词条：攻击力", "角色甲"])
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(1)

    // Clear all resets everything
    await wrapper.get('[data-testid="clear-drive-disc-filters"]').trigger("click")
    await flushPromises()
    expect(inventory.setFilterIds).toEqual([])
    expect(inventory.mainStatFilter).toBe("")
    expect(inventory.reservationFilter).toBe("")
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(3)
    wrapper.unmount()
  })

  it("transfers preset disc reservation conflicts atomically on confirm and leaves storage untouched on cancel", async () => {
    const contested = driveDisc(1, { id: "contested-1", reservedForAgentId: "agent-b" })
    seedInventory([contested], [{
      id: "preset-a",
      ownerId: "default",
      name: "角色甲 · 预设 1",
      agentId: "agent-a",
      driveDiscIdsBySlot: { 1: contested.id },
    }])
    const wrapper = await mountView(true, true)
    await openPresetsSection(wrapper)

    // Single preset auto-expands; trigger lock on slot 1 disc currently reserved by agent-b
    await wrapper.get('.loadout-slot-grid .disc-slot-card[data-slot="1"] .disc-reservation-button').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-layout-surface="reservation-conflict"]').exists()).toBe(true)
    expect(wrapper.get('[data-layout-surface="reservation-conflict"]').text()).toContain("角色乙 → 角色甲")

    // Cancel leaves persisted reservation untouched
    await button(wrapper, "取消").trigger("click")
    await flushPromises()
    let persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs[0].reservedForAgentId).toBe("agent-b")

    // Re-trigger and confirm transfers atomically
    await wrapper.get('.loadout-slot-grid .disc-slot-card[data-slot="1"] .disc-reservation-button').trigger("click")
    await flushPromises()
    await button(wrapper, "转移并锁定").trigger("click")
    await flushPromises()
    persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs[0].reservedForAgentId).toBe("agent-a")
    wrapper.unmount()
  })

  it("auto-increments new preset names per agent and persists disc replacements picked from LoadoutPresetEditorModal", async () => {
    const disc1 = driveDisc(1, { id: "slot1-wp", setId: "woodpecker_electro", setName: "啄木鸟电音" })
    const disc1Alt = driveDisc(1, { id: "slot1-sj", setId: "swing_jazz", setName: "摇摆爵士" })
    seedInventory([disc1, disc1Alt], [{
      id: "existing-a1",
      ownerId: "default",
      name: "角色甲 · 预设 1",
      agentId: "agent-a",
      driveDiscIdsBySlot: { 1: disc1.id },
    }])
    const wrapper = await mountView(true)
    await openPresetsSection(wrapper)

    await wrapper.get('[data-testid="new-loadout-preset-btn"]').trigger("click")
    await flushPromises()
    const nameInput = () => wrapper.get('[aria-label="套装预设名称"]').element as HTMLInputElement
    expect(nameInput().value).toBe("角色甲 · 预设 2")

    // Switching agent updates auto-suggested default name
    await wrapper.get('[aria-label="套装预设角色"]').setValue("agent-b")
    await flushPromises()
    expect(nameInput().value).toBe("角色乙 · 预设 1")

    // Pick swing_jazz disc for slot 1 and save
    await wrapper.get('.loadout-editor-slot-grid .disc-slot-card[data-slot="1"]').trigger("click")
    await flushPromises()
    await wrapper.get('[aria-label*="摇摆爵士"]').trigger("click")
    await flushPromises()
    await button(wrapper, "保存").trigger("click")
    await flushPromises()

    const persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    const saved = persisted.driveDiscLoadouts.find((item: any) => item.name === "角色乙 · 预设 1")
    expect(saved).toBeTruthy()
    expect(saved.driveDiscIdsBySlot["1"]).toBe("slot1-sj")
    wrapper.unmount()
  })

  it("redirects mis-selected account snapshot JSON from drive-disc batch import to the account snapshot modal", async () => {
    const wrapper = await mountView()
    await button(wrapper, "导入文件").trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-layout-surface="drive-disc-json-import"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="disc-json-dropzone"]').exists()).toBe(true)
    await wrapper.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    const snapshotJson = JSON.stringify({
      format: "zzz-calculator-account-snapshot",
      version: 1,
      source: { name: "test-exporter" },
      agents: [],
      wEngines: [],
      driveDiscs: [],
    })
    await wrapper.get('[aria-label="驱动盘 JSON 内容"]').setValue(snapshotJson)
    await button(wrapper, "预览").trigger("click")
    await flushPromises()

    // Drive-disc JSON modal closes and AccountSnapshotImportPanel fallback modal opens
    expect(wrapper.find('[data-layout-surface="drive-disc-json-import"]').exists()).toBe(false)
    expect(wrapper.find(".test-modal h2").text()).toBe("导入账号数据文件")
    wrapper.unmount()
  })

  it("shows clear personal-backup guidance when a full backup JSON is pasted into drive-disc batch import", async () => {
    const wrapper = await mountView()
    await button(wrapper, "导入文件").trigger("click")
    await flushPromises()

    const backupJson = JSON.stringify({
      format: "zzz-calculator-personal-backup",
      version: 1,
      storage: {},
    })
    await wrapper.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await wrapper.get('[aria-label="驱动盘 JSON 内容"]').setValue(backupJson)
    await button(wrapper, "预览").trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-layout-surface="drive-disc-json-import"]').exists()).toBe(true)
    const alertText = wrapper.get('[data-layout-surface="drive-disc-json-import"] [role="alert"]').text()
    expect(alertText).toContain("完整个人备份")
    expect(alertText).toContain("设置页")
    wrapper.unmount()
  })

  it("consumes ?open=import once to pop open the dual-mode GameImportModal without auto-starting scan or capture", async () => {
    seedInventory([driveDisc(1)])
    const pinia = createPinia()
    setActivePinia(pinia)
    useAppConfigStore(pinia).$patch({
      loaded: true,
      config: {
        maintenanceEnabled: false,
        scanTelemetryEnabled: false,
        scanTelemetryRetentionDays: 30,
        enkaImportEnabled: true,
        driveDiscReservationsUiEnabled: true,
        driveDiscExclusionsUiEnabled: true,
        packetCaptureUiEnabled: true,
      },
    })
    const captureStore = usePacketCaptureStore(pinia)
    const openModalSpy = vi.spyOn(captureStore, "openImportModal")
    const replaceSpy = vi.fn(async (next: any) => {
      mockRoute.query = next.query ?? {}
    })
    const mockRoute = reactive({
      path: "/discs",
      name: "discs",
      hash: "",
      query: { tab: "presets", open: "import" } as Record<string, string>,
    })

    const wrapper = mount(DiscsView, {
      global: {
        plugins: [pinia],
        provide: {
          [routeLocationKey as symbol]: mockRoute,
          [routerKey as symbol]: { replace: replaceSpy },
        },
        stubs: {
          ConfirmDialog: { template: "<div></div>" },
          RouterLink: { props: ["to"], template: `<a :href="to"><slot /></a>` },
        },
      },
    })
    await flushPromises()

    expect(openModalSpy).toHaveBeenCalledOnce()
    expect(replaceSpy).toHaveBeenCalledWith({
      path: "/discs",
      query: { tab: "presets" },
      hash: "",
    })
    expect(captureStore.status).toBe("idle")
    wrapper.unmount()
  })

  it("guards visibilitychange reload against open overlays, external sync conflicts, and cross-tab account switches", async () => {
    seedInventory([driveDisc(1)])
    localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "default")
    const wrapper = await mountView()
    const inventory = useInventoryStore()
    const accountStore = useAccountStore()
    accountStore.$patch({
      loadState: "ready",
      summary: {
        currentOwnerId: "default",
        owners: [{ id: "default", label: "默认账号" }, { id: "alt", label: "小号" }],
      },
    })
    const load = vi.spyOn(inventory, "load")
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
    try {
      // 1. Open modal blocks visibilitychange reload
      await button(wrapper, "导入文件").trigger("click")
      await flushPromises()
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).not.toHaveBeenCalled()

      // Close modal
      await button(wrapper, "取消").trigger("click")
      await flushPromises()

      // 2. Active external sync conflict blocks visibilitychange reload
      sharedExternalSyncConflict.value = "其他页面已切换当前账号"
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).not.toHaveBeenCalled()
      sharedExternalSyncConflict.value = ""

      // 3. Cross-tab account switch mismatch blocks visibilitychange reload
      localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "alt")
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).not.toHaveBeenCalled()

      // 4. When aligned and idle, visibilitychange reloads cleanly
      localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "default")
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(load).toHaveBeenCalledTimes(1)
    } finally {
      sharedExternalSyncConflict.value = ""
      delete (document as any).visibilityState
      wrapper.unmount()
    }
  })

  it("closes embedded AccountSnapshot modal on KeepAlive deactivation and consumes ?open=import only once on initial KeepAlive mount", async () => {
    seedInventory([driveDisc(1)])
    const pinia = createPinia()
    setActivePinia(pinia)
    useAppConfigStore(pinia).$patch({
      loaded: true,
      config: {
        maintenanceEnabled: false,
        scanTelemetryEnabled: false,
        scanTelemetryRetentionDays: 30,
        enkaImportEnabled: true,
        driveDiscReservationsUiEnabled: true,
        driveDiscExclusionsUiEnabled: true,
        packetCaptureUiEnabled: true,
      },
    })
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ schemaVersion: 1, status: "ready", packages: [] }),
    })))
    const captureStore = usePacketCaptureStore(pinia)
    const openModalSpy = vi.spyOn(captureStore, "openImportModal")
    const replaceSpy = vi.fn(async (next: any) => {
      await Promise.resolve()
      mockRoute.query = next.query ?? {}
    })
    const mockRoute = reactive({
      path: "/discs",
      name: "discs",
      hash: "",
      query: { open: "import" } as Record<string, string>,
    })
    const showDiscs = ref(true)
    const Host = defineComponent({
      setup() {
        return () => h(KeepAlive, { include: "DiscsView", max: 1 }, () => (
          showDiscs.value ? h(DiscsView, { key: "discs:default" }) : h("div", { "data-testid": "other-view" })
        ))
      },
    })

    const wrapper = mount(Host, {
      global: {
        plugins: [pinia],
        provide: {
          [routeLocationKey as symbol]: mockRoute,
          [routerKey as symbol]: { replace: replaceSpy, push: vi.fn() },
        },
        stubs: {
          ConfirmDialog: { template: "<div></div>" },
          RouterLink: { props: ["to"], template: `<a :href="to"><slot /></a>` },
        },
      },
    })
    await flushPromises()
    // Must only consume ?open=import ONCE across onMounted + initial onActivated
    expect(openModalSpy).toHaveBeenCalledTimes(1)

    // Open embedded account snapshot modal via wrong-file paste in batch import
    await button(wrapper, "导入文件").trigger("click")
    await flushPromises()
    await wrapper.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await wrapper.get('[aria-label="驱动盘 JSON 内容"]').setValue(JSON.stringify({
      format: "zzz-calculator-account-snapshot",
      version: 1,
      agents: [],
      driveDiscs: [],
    }))
    await button(wrapper, "预览").trigger("click")
    await flushPromises()
    expect(wrapper.find(".test-modal h2").text()).toBe("导入账号数据文件")

    // Deactivate DiscsView inside KeepAlive, then reactivate -> account snapshot modal must NOT ghost-reopen!
    showDiscs.value = false
    await flushPromises()
    const inventory = useInventoryStore(pinia)
    const loadSpy = vi.spyOn(inventory, "load")
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
    try {
      // Visibility change while deactivated must NOT reload inventory
      document.dispatchEvent(new Event("visibilitychange"))
      await flushPromises()
      expect(loadSpy).not.toHaveBeenCalled()

      showDiscs.value = true
      await flushPromises()
      expect(wrapper.findAll(".test-modal h2").map(node => node.text())).not.toContain("导入账号数据文件")
    } finally {
      delete (document as any).visibilityState
      vi.unstubAllGlobals()
      wrapper.unmount()
    }
  })

  it("reloads only the inventory after a committed JSON import with a failed read", async () => {
    const wrapper = await mountView()
    const store = useInventoryStore()
    await button(wrapper, "导入文件").trigger("click")
    const modal = wrapper.get('[data-layout-surface="drive-disc-json-import"]')
    await modal.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await modal.get('[aria-label="驱动盘 JSON 内容"]').setValue(JSON.stringify([{
      序号: 1, 名称: "啄木鸟电音", 槽位: 1, 品质: "S", 等级: 15, 最大等级: 15,
      主属性: { 生命值: 2200 }, 副属性: [{ 攻击力: "6%" }],
    }]))
    await button(wrapper, "预览").trigger("click")
    await flushPromises()
    const commit = vi.spyOn(store, "commitFrozenImport")
    vi.spyOn(store, "load").mockImplementationOnce(async () => { store.error = "read failed"; return "failed" as const })
    messageFixture.success.mockClear()
    await button(wrapper, "确认导入").trigger("click")
    await flushPromises()
    expect(commit).toHaveBeenCalledOnce()
    expect(messageFixture.success).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain("刷新失败")
    await button(wrapper, "重新加载").trigger("click")
    await flushPromises()
    expect(commit).toHaveBeenCalledOnce()
    expect(store.driveDiscs).toHaveLength(1)
    expect(wrapper.text()).not.toContain("刷新失败")
    wrapper.unmount()
  })

  it("never previews stale text when deletion changes during a file read", async () => {
    const wrapper = await mountView()
    const store = useInventoryStore()
    const one = {
      序号: 1, 名称: "啄木鸟电音", 槽位: 1, 品质: "S", 等级: 15, 最大等级: 15,
      主属性: { 生命值: 2200 }, 副属性: [{ 攻击力: "6%" }, { 暴击率: "4.8%" }, { 暴击伤害: "14.4%" }],
    }
    const both = JSON.stringify([one, { ...one, 序号: 2, 名称: "摇摆爵士" }])
    await store.importScannerJson(both)
    expect(store.store.driveDiscs).toHaveLength(2)
    const commit = vi.spyOn(store, "commitFrozenImport").mockResolvedValue({})
    await button(wrapper, "导入文件").trigger("click")
    const modal = wrapper.get('[data-layout-surface="drive-disc-json-import"]')
    await modal.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await modal.get('[aria-label="驱动盘 JSON 内容"]').setValue(JSON.stringify([one]))
    let finish!: () => void
    const wait = new Promise<void>(resolve => { finish = resolve })
    const file = Object.assign(new File([], "new.json"), { text: () => wait.then(() => both) })
    await modal.trigger("drop", { dataTransfer: { files: [file] } })
    await modal.get('input[type="checkbox"]').setValue(true)
    expect(button(wrapper, "预览").attributes("disabled")).toBeDefined()
    expect(store.importPlan).toBeNull()
    finish()
    await flushPromises()
    expect(modal.text()).toContain("new.json")
    expect(store.importDraft.options.removeMissing).toBe(true)
    expect(store.importPlan.summary.removed).toBe(0)
    expect(store.importPlan.nextStore.driveDiscs).toHaveLength(2)
    await button(wrapper, "确认导入").trigger("click")
    await flushPromises()
    expect(commit).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each(["uncheck", "reopen", "switch", "delete"])("invalidates a delayed removal on %s", async change => {
    const wrapper = await mountView()
    const store = useInventoryStore()
    await button(wrapper, "导入文件").trigger("click")
    const modal = wrapper.get('[data-layout-surface="drive-disc-json-import"]')
    await modal.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await modal.get('[aria-label="驱动盘 JSON 内容"]').setValue('[{"序号":1}]')
    await modal.get('input[type="checkbox"]').setValue(true)
    let finish!: (plan: any) => void
    const pending = new Promise<any>(resolve => { finish = resolve })
    const create = vi.spyOn(store, "createFrozenImportPlan").mockReturnValueOnce(pending)
    const commit = vi.spyOn(store, "commitFrozenImport").mockResolvedValue({})
    await button(wrapper, "预览").trigger("click")
    expect(create).toHaveBeenCalledOnce()
    if (change === "uncheck") await modal.get('input[type="checkbox"]').setValue(false)
    if (change === "reopen") {
      await button(wrapper, "取消").trigger("click")
      await button(wrapper, "导入文件").trigger("click")
    }
    if (change === "switch") store.store.currentOwnerId = "other"
    if (change === "delete") store.store.owners = []
    finish({ ownerId: "default", preview: { summary: { removed: 1 } } })
    await flushPromises()
    expect(store.importPlan).toBeNull()
    await expect(store.confirmImportPreview()).rejects.toThrow()
    expect(commit).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([false, true])("ignores late file reads including errors, failure=%s", async fail => {
    const wrapper = await mountView()
    await button(wrapper, "导入文件").trigger("click")
    const modal = wrapper.get('[data-layout-surface="drive-disc-json-import"]')
    const drop = (text: () => Promise<string>) => modal.trigger("drop", {
      dataTransfer: { files: [Object.assign(new File([], "file.json"), { text })] },
    })
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    await drop(async () => {
      await wait
      if (fail) throw new Error("stale file")
      return "invalid JSON"
    })
    await drop(async () => JSON.stringify([{ 序号: 1, 名称: "啄木鸟电音", 槽位: 1, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 生命值: 2200 }, 副属性: [] }]))
    await flushPromises()
    release()
    await flushPromises()
    expect(modal.text()).toContain("新增 1")
    expect(modal.text()).not.toContain("stale file")
    wrapper.unmount()
  })

  it("switches directly from embedded AccountSnapshot modal to drive-disc batch import modal when guided to /discs", async () => {
    const wrapper = await mountView()
    await button(wrapper, "导入文件").trigger("click")
    await flushPromises()

    // Trigger embedded AccountSnapshot modal
    await wrapper.get('[data-testid="disc-import-toggle-paste"]').trigger("click")
    await wrapper.get('[aria-label="驱动盘 JSON 内容"]').setValue(JSON.stringify({
      format: "zzz-calculator-account-snapshot",
      version: 1,
      agents: [],
      driveDiscs: [],
    }))
    await button(wrapper, "预览").trigger("click")
    await flushPromises()
    expect(wrapper.find(".test-modal h2").text()).toBe("导入账号数据文件")

    // Paste a pure drive-disc JSON inside the embedded AccountSnapshot panel
    await wrapper.get('[aria-label="账号快照 JSON 内容"]').setValue(JSON.stringify({ drive_discs: [] }))
    const parseBtn = wrapper.findAll("button").find(btn => btn.text().includes("解析预览"))!
    await parseBtn.trigger("click")
    await flushPromises()

    // Clicking guidance action switches directly back to the drive-disc batch import modal
    await wrapper.get('[data-testid="snapshot-wrong-entry-action"]').trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-layout-surface="drive-disc-json-import"]').exists()).toBe(true)
    expect(wrapper.findAll(".test-modal h2").map(node => node.text())).not.toContain("导入账号数据文件")

    // Dropping a valid drive-disc JSON file onto the dropzone previews directly without opening paste textarea
    const droppedJson = JSON.stringify([{
      序号: 1,
      名称: "啄木鸟电音",
      槽位: 1,
      品质: "S",
      等级: 15,
      最大等级: 15,
      主属性: { 生命值: 2200 },
      副属性: [],
    }])
    const file = new File([droppedJson], "discs.json", { type: "application/json" })
    if (typeof file.text !== "function") {
      Object.defineProperty(file, "text", { value: async () => droppedJson })
    }
    await wrapper.get('[data-layout-surface="drive-disc-json-import"]').trigger("drop", {
      dataTransfer: { files: [file] },
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="disc-json-dropzone"]').text()).toContain("discs.json")
    expect(wrapper.get('[data-layout-surface="drive-disc-json-import"]').text()).toContain("新增 1")
    wrapper.unmount()
  })

  it("supports substat combo filtering, sorting, dynamic slot counts, 2x2 substat grid, and preserves current page on edit", async () => {
    seedInventory([
      driveDisc(1, {
        id: "d-crit-high",
        setId: "woodpecker_electro",
        setName: "啄木鸟电音",
        level: 15,
        subStats: [
          { stat: "critRate", value: 7.2 }, // +2
          { stat: "critDmg", value: 14.4 }, // +2
          { stat: "atkPct", value: 3 },
          { stat: "hpFlat", value: 112 },
        ],
      }),
      driveDisc(2, {
        id: "d-crit-low",
        setId: "woodpecker_electro",
        setName: "啄木鸟电音",
        level: 12,
        subStats: [
          { stat: "critRate", value: 2.4 }, // +0
          { stat: "atkPct", value: 6 }, // +1
          { stat: "defFlat", value: 15 },
          { stat: "hpFlat", value: 112 },
        ],
      }),
      driveDisc(4, {
        id: "d-swing-ap",
        setId: "swing_jazz",
        setName: "摇摆爵士",
        level: 15,
        subStats: [
          { stat: "anomalyProficiency", value: 27 }, // +2
          { stat: "atkPct", value: 9 }, // +2
          { stat: "critRate", value: 2.4 },
          { stat: "defFlat", value: 15 },
        ],
      }),
      ...Array.from({ length: 6 }, (_, i) => driveDisc(3, {
        id: `d-pad-${i}`,
        setId: "swing_jazz",
        setName: "摇摆爵士",
        level: 9,
        subStats: [
          { stat: "hpFlat", value: 112 },
          { stat: "defFlat", value: 15 },
          { stat: "atkFlat", value: 19 },
          { stat: "hpPct", value: 3 },
        ],
      })),
    ])
    const wrapper = await mountView()
    const inventory = useInventoryStore()

    // Grid substat layout and explicit X号位 slot display
    expect(wrapper.find(".disc-substat-grid").exists()).toBe(true)
    expect(wrapper.get(".disc-slot-cell").text()).toBe("1号位")

    // Slot counts dynamically track non-slot filters (setFilterIds = woodpecker_electro -> total 2, slot1=1, slot2=1, slot3=0)
    inventory.setFilterIds = ["woodpecker_electro"]
    await flushPromises()
    const slotTexts = wrapper.findAll('[aria-label="驱动盘槽位筛选"] button').map(el => el.text().trim())
    expect(slotTexts.slice(0, 4)).toEqual(["全部 2", "1号位 1", "2号位 1", "3号位 0"])

    // Substat combo filter: critRate + critDmg ("all" mode) + minRolls 3 -> only d-crit-high
    inventory.setFilterIds = []
    inventory.subStatFilterKeys = ["critRate", "critDmg"]
    inventory.subStatFilterMode = "all"
    inventory.subStatMinRolls = 3
    await flushPromises()
    expect(wrapper.find('[data-testid="substat-filter-bar"]').exists()).toBe(true)
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(1)
    expect(wrapper.get(".inventory-table tbody").text()).toContain("啄木鸟电音")

    // Clicking toggle button collapses substat-filter-bar cleanly even while substat filters remain active
    await wrapper.get('[data-testid="toggle-substat-filter-btn"]').trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="substat-filter-bar"]').exists()).toBe(false)
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(1)

    // Switch to "any" mode with minRolls 0 -> matches all 3 crit/ap discs
    inventory.subStatFilterMode = "any"
    inventory.subStatMinRolls = 0
    await flushPromises()
    expect(wrapper.findAll(".inventory-table tbody tr")).toHaveLength(3)

    // Clear all filters resets substat filters & sort; navigate to page 2 and edit a disc -> stays on page 2
    await wrapper.get('[data-testid="clear-drive-disc-filters"]').trigger("click")
    await flushPromises()
    await button(wrapper, "下一页").trigger("click")
    expect(wrapper.get('[aria-label="驱动盘分页"]').text()).toContain("第 2 / 2 页")

    await wrapper.find(".inventory-table tbody tr").trigger("click")
    await wrapper.get('[aria-label="驱动盘等级"]').setValue("10")
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    expect(wrapper.get('[aria-label="驱动盘分页"]').text()).toContain("第 2 / 2 页")
    wrapper.unmount()
  })

  it("hides catalog-hidden agents from /discs pickers while preserving labels for existing hidden bindings", async () => {
    const prevAgents = catalogFixture.meta.agents
    const prevDisplayAgents = (catalogFixture.meta as any).displayAgents
    const prevTeammates = (catalogFixture.meta as any).teammateCombatBuffGroups
    const prevDisplayTeammates = (catalogFixture.meta as any).displayTeammateCombatBuffGroups
    catalogFixture.meta.agents = [
      { id: "hidden-agent", name: { zhCN: "隐藏角色" }, hidden: true },
      { id: "agent-a", name: { zhCN: "角色甲" }, hidden: false },
    ]
    ;(catalogFixture.meta as any).displayAgents = [
      { id: "agent-a", name: { zhCN: "角色甲" }, hidden: false },
    ]
    ;(catalogFixture.meta as any).teammateCombatBuffGroups = [
      { id: "nicole", name: { zhCN: "妮可" }, hidden: false, buffs: [] },
      { id: "hidden-teammate", name: { zhCN: "隐藏队友" }, hidden: true, buffs: [] },
    ]
    ;(catalogFixture.meta as any).displayTeammateCombatBuffGroups = [
      { id: "nicole", name: { zhCN: "妮可" }, hidden: false, buffs: [] },
    ]
    try {
      seedInventory([driveDisc(1)])
      const wrapper = await mountView(true, true)
      const vm = wrapper.vm as any
      const optionValues = (vm.inv.agentOptions.value as Array<{ value: string }>).map(item => item.value)
      expect(optionValues).toEqual(["agent-a", "nicole"])
      expect(optionValues).not.toContain("hidden-agent")
      expect(optionValues).not.toContain("hidden-teammate")

      // Opening a new loadout defaults to the first visible agent instead of the hidden first catalog entry
      vm.presets.openNewLoadout()
      await flushPromises()
      expect(vm.presets.loadoutDraft.value.agentId).toBe("agent-a")

      // Editing an existing loadout bound to a hidden agent still preserves its readable label
      vm.presets.openEditLoadout({
        id: "legacy-hidden-loadout",
        ownerId: "default",
        name: "旧隐藏角色预设",
        agentId: "hidden-agent",
        driveDiscIdsBySlot: {},
      })
      await flushPromises()
      const editorOptions = vm.loadoutEditorAgentOptions as Array<{ value: string; label: string }>
      expect(editorOptions.find(item => item.value === "hidden-agent")?.label).toBe("隐藏角色")
      wrapper.unmount()
    } finally {
      catalogFixture.meta.agents = prevAgents
      ;(catalogFixture.meta as any).displayAgents = prevDisplayAgents
      ;(catalogFixture.meta as any).teammateCombatBuffGroups = prevTeammates
      ;(catalogFixture.meta as any).displayTeammateCombatBuffGroups = prevDisplayTeammates
    }
  })

  it("shows discs refresh alert even when inventoryStore.store is null and uses read-only retry", async () => {
    seedInventory([driveDisc(1)])
    const wrapper = await mountView(false, false)
    const inventoryStore = useInventoryStore()
    inventoryStore.$patch({
      importRefreshOwner: "default",
      store: null,
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="discs-import-refresh-alert"]').exists()).toBe(true)
    const retrySpy = vi.spyOn(inventoryStore, "retryCommittedImportRefresh")
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("loaded")
    await wrapper.get('[data-testid="discs-retry-import-refresh"]').trigger("click")
    await flushPromises()
    expect(messageFixture.warning).toHaveBeenCalledWith(expect.stringContaining("页面刷新仍失败"))
    await wrapper.get('[data-testid="discs-retry-import-refresh"]').trigger("click")
    await flushPromises()
    expect(retrySpy).toHaveBeenCalledTimes(2)
    expect(messageFixture.success).toHaveBeenCalledWith("页面已重新加载。")
    wrapper.unmount()
  })

  it("resets all reservations and active/dormant exclusions atomically after confirmation", async () => {
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1,
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "默认用户" },
        { id: "alt", label: "第二账号" },
      ],
      imports: [],
      driveDiscs: [
        driveDisc(1, {
          id: "disc-locked-dormant",
          locked: true,
          equippedBy: "agent-a",
          reservedForAgentId: "agent-a",
          excludedForAgentIds: ["agent-b"],
        }),
        driveDisc(2, {
          id: "disc-excluded",
          excludedForAgentIds: ["agent-a"],
        }),
        driveDisc(3, { id: "disc-public" }),
        driveDisc(4, {
          id: "disc-other-owner",
          ownerId: "alt",
          reservedForAgentId: "agent-a",
          excludedForAgentIds: ["agent-b"],
        }),
      ],
      driveDiscLoadouts: [{
        id: "preset-keep",
        ownerId: "default",
        name: "保留预设",
        agentId: "agent-a",
        driveDiscIdsBySlot: { "1": "disc-locked-dormant", "2": "disc-excluded" },
      }],
    }))

    const wrapper = await mountView(true, true)
    const resetBtn = wrapper.get('[data-testid="reset-disc-restrictions-btn"]')
    expect(resetBtn.text().trim()).toBe("重置使用限制（2）")
    expect(resetBtn.attributes("data-button-type")).toBeUndefined()

    await resetBtn.trigger("click")
    await flushPromises()
    const dialog = wrapper.get(".test-confirm-dialog")
    expect(dialog.text()).toContain("重置全部使用限制")
    expect(dialog.text()).toContain("全部 2 张已标记驱动盘（含 1 张专属锁定、2 张主动排除）")

    // Cancel keeps persisted storage untouched.
    await dialog.findAll("button").find(item => item.text().trim() === "取消")!.trigger("click")
    await flushPromises()
    expect(wrapper.find(".test-confirm-dialog").exists()).toBe(false)
    let persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-locked-dormant").reservedForAgentId).toBe("agent-a")

    // Confirm clears reservations and exclusions atomically for current account only.
    await wrapper.get('[data-testid="reset-disc-restrictions-btn"]').trigger("click")
    await flushPromises()
    await wrapper.get(".test-confirm-dialog").findAll("button").find(item => item.text().trim() === "确认重置")!.trigger("click")
    await flushPromises()

    expect(wrapper.find(".test-confirm-dialog").exists()).toBe(false)
    expect(wrapper.find('[data-testid="reset-disc-restrictions-btn"]').exists()).toBe(false)
    expect(messageFixture.success).toHaveBeenCalledWith("已重置 2 张驱动盘的使用限制")

    persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    const clearedLocked = persisted.driveDiscs.find((item: any) => item.id === "disc-locked-dormant")
    expect(clearedLocked.reservedForAgentId).toBeNull()
    expect(clearedLocked.excludedForAgentIds).toEqual([])
    expect(clearedLocked.locked).toBe(true)
    expect(clearedLocked.equippedBy).toBe("agent-a")
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-excluded").excludedForAgentIds).toEqual([])
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-other-owner").reservedForAgentId).toBe("agent-a")
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-other-owner").excludedForAgentIds).toEqual(["agent-b"])
    expect(persisted.driveDiscLoadouts).toHaveLength(1)
    wrapper.unmount()
  })

  it("only counts and resets reservations when exclusion UI is disabled and keeps dialog open on error", async () => {
    seedInventory([
      driveDisc(1, { id: "disc-locked", reservedForAgentId: "agent-a", excludedForAgentIds: ["agent-b"] }),
      driveDisc(2, { id: "disc-excluded-hidden", excludedForAgentIds: ["agent-a"] }),
    ])
    const wrapper = await mountView(true, false)
    const resetBtn = wrapper.get('[data-testid="reset-disc-restrictions-btn"]')
    expect(resetBtn.text().trim()).toBe("重置专属锁定（1）")

    const inventory = useInventoryStore()
    const failSpy = vi.spyOn(inventory, "resetDiscRestrictions").mockRejectedValueOnce(new Error("写入锁超时"))
    await resetBtn.trigger("click")
    await flushPromises()
    expect(wrapper.get(".test-confirm-dialog").text()).toContain("重置全部专属锁定")
    expect(wrapper.get(".test-confirm-dialog").text()).toContain("全部 1 张驱动盘的专属锁定")

    await wrapper.get(".test-confirm-dialog").findAll("button").find(item => item.text().trim() === "确认重置")!.trigger("click")
    await flushPromises()
    expect(wrapper.find(".test-confirm-dialog").exists()).toBe(true)
    expect(wrapper.get(".test-confirm-dialog").text()).toContain("写入锁超时")
    failSpy.mockRestore()

    await wrapper.get(".test-confirm-dialog").findAll("button").find(item => item.text().trim() === "确认重置")!.trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="reset-disc-restrictions-btn"]').exists()).toBe(false)
    const persisted = JSON.parse(localStorage.getItem("zzz-calculator.userStore.v1") || "{}")
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-locked").reservedForAgentId).toBeNull()
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-locked").excludedForAgentIds).toEqual(["agent-b"])
    expect(persisted.driveDiscs.find((item: any) => item.id === "disc-excluded-hidden").excludedForAgentIds).toEqual(["agent-a"])
    wrapper.unmount()
  })
})
