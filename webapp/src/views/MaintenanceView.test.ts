import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPinia } from "pinia"
import { createMemoryHistory, createRouter, RouterView } from "vue-router"
import { useCatalogStore } from "@/stores/catalog"
import MaintenanceView from "@/views/MaintenanceView.vue"
import agentsJson from "../../../data/agents.json"
import agentSkillsJson from "../../../data/agent_skills.json"
import combatBuffsJson from "../../../data/combat_buffs.json"
import driveDiscSetsJson from "../../../data/drive_disc_sets.json"
import statRulesJson from "../../../data/stat_rules.json"

enableAutoUnmount(afterEach)

function testAgentRevision(item: any) {
  return `test-${Array.from(JSON.stringify(item)).reduce((hash, ch) => Math.imul(hash, 31) + ch.charCodeAt(0) | 0, 0)}`
}

vi.mock("naive-ui", () => ({
  NButton: {
    props: ["disabled", "type"],
    emits: ["click"],
    template: "<button :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot name=\"icon\" /><slot /></button>",
  },
  NInput: {
    props: ["value", "disabled", "placeholder", "type", "id"],
    emits: ["update:value", "input"],
    template: `
      <textarea v-if="type === 'textarea'" :id="id" :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit('update:value', $event.target.value); $emit('input', $event)" />
      <input v-else :id="id" :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit('update:value', $event.target.value); $emit('input', $event)">
    `,
  },
  NInputNumber: {
    props: ["value", "disabled", "id"],
    emits: ["update:value"],
    template: "<input :id=\"id\" type=\"number\" :value=\"value\" :disabled=\"disabled\" @input=\"$emit('update:value', Number($event.target.value))\">",
  },
  NAlert: { props: ["title"], template: "<div><strong>{{ title }}</strong><slot /></div>" },
  NDropdown: {
    props: ["options", "disabled"],
    emits: ["select"],
    template: "<div><slot /><button v-for=\"option in options\" :key=\"option.key\" type=\"button\" :disabled=\"disabled\" @click=\"$emit('select', option.key)\">{{ option.label }}</button></div>",
  },
  NSelect: {
    props: ["value", "options", "disabled", "multiple", "id", "placeholder", "clearable", "fallbackOption"],
    emits: ["update:value"],
    template: `
      <select :id="id" :value="value" :disabled="disabled" :multiple="multiple" :data-placeholder="placeholder" :data-clearable="clearable !== undefined ? 'true' : undefined" @change="update($event)">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    `,
    methods: {
      optionValue(raw: string) {
        const option = (this as any).options?.find((item: any) => String(item.value) === raw)
        return option?.value ?? raw
      },
      update(event: Event) {
        const select = event.target as HTMLSelectElement
        const hasMultiple = (this as any).multiple !== undefined && (this as any).multiple !== false
        const value = hasMultiple
          ? [...select.selectedOptions].map(option => (this as any).optionValue(option.value))
          : (this as any).optionValue(select.value)
        ;(this as any).$emit("update:value", value)
      },
    },
  },
  NSwitch: {
    props: ["value", "disabled", "id"],
    emits: ["update:value"],
    template: "<input :id=\"id\" type=\"checkbox\" :checked=\"value\" :disabled=\"disabled\" @change=\"$emit('update:value', $event.target.checked)\">",
  },
  NRadioGroup: { props: ["value"], emits: ["update:value"], template: "<div><slot /></div>" },
  NRadioButton: { props: ["value", "label"], emits: ["click"], template: "<button type=\"button\" @click=\"$emit('click', $event)\">{{ label }}</button>" },
  NTabs: { props: ["value"], emits: ["update:value"], template: "<div><slot /></div>" },
  NTab: { props: ["name"], template: "<button type=\"button\"><slot /></button>" },
  NTag: { template: "<span><slot /></span>" },
  NTooltip: { template: "<span><slot name=\"trigger\" /><slot /></span>" },
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: "<div v-if=\"show\" class=\"modal\"><h3>{{ title }}</h3><slot /><div><slot name=\"action\" /><slot name=\"footer\" /></div></div>",
  },
}))

function jsonResponse(body: any, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => structuredClone(body) } as Response
}

function effect(id: string) {
  return { id, type: "fixed", target: { kind: "default" }, stat: "atkPct", mode: "flat", value: 10 }
}

function makeCatalog() {
  return {
    agents: { agents: [{
      id: "agent_a", name: { zhCN: "角色甲" }, rarity: "S", attribute: "physical", damageElement: "physical", specialty: "attack",
      attackTypes: [], faction: "测试阵营", images: { portrait: "", source: "" },
      level60: { hpBase: 1, atkBase: 1, defBase: 1, critRate: 5, critDmg: 50, impact: 0, anomalyProficiency: 0, anomalyMastery: 0, energyRegen: 120, penRatio: 0 },
      combatBuffs: {
        corePassive: { name: { zhCN: "核心被动" }, description: { zhCN: "测试核心被动" }, scope: "inCombat", effects: [effect("core_effect")], coverage: { default: 1, min: 0, max: 1, step: 0.1 }, buffModifiers: [] },
        additionalAbility: null, cinemaBuffs: [],
      },
      skillGroups: [],
      defaultCalculationConfig: {
        cinemaLevel: 0, mode: "custom", name: { zhCN: "2影12变2大" }, selectedEventId: "event_b",
        events: [
          { id: "event_a", kind: "direct", count: 1, critMode: "expected", skillRef: { agentSkillId: "skills_a", categoryId: "basic", moveId: "move", rowId: "hit" } },
          { id: "event_b", kind: "direct", count: 1, critMode: "expected", skillRef: { agentSkillId: "skills_a", categoryId: "basic", moveId: "ultimate_alpha", rowId: "hit_alpha" } },
        ],
      },
      sources: ["https://example.com/agent-primary", "https://example.com/agent-secondary"], verification: {},
      importantSubStats: ["critRate", "defPct"],
    }] },
    agentSkills: { agentSkills: [{
      id: "skills_a", agentId: "agent_a", name: { zhCN: "角色甲技能" },
      categories: [{ id: "basic", name: { zhCN: "普通攻击" }, levelRange: { min: 1, max: 1, default: 1 }, moves: [
        { id: "move", name: { zhCN: "普通攻击" }, skillType: "basic", rows: [{ id: "hit", label: { zhCN: "伤害倍率" }, kind: "damageMultiplier", values: [100] }] },
        { id: "ultimate_alpha", name: { zhCN: "终结技：第一式" }, skillType: "ultimate", rows: [{ id: "hit_alpha", label: { zhCN: "第一式伤害" }, kind: "damageMultiplier", values: [200] }] },
        { id: "ultimate_beta", name: { zhCN: "终结技：第二式" }, skillType: "ultimate", rows: [{ id: "hit_beta", label: { zhCN: "第二式伤害" }, kind: "damageMultiplier", values: [300] }] },
      ] }],
      sources: [], verification: {},
    }] },
    wEngines: { wEngines: [{
      id: "engine_a", name: { zhCN: "音擎甲" }, rarity: "S", specialty: "attack", attribute: "physical", images: { icon: "", source: "" },
      level60: { atkBase: 1, advancedStat: { stat: "critDmg", value: 1, mode: "flat" } }, modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
      effect: {
        name: { zhCN: "音擎效果" }, description: { zhCN: "测试" },
        selfBuff: { scope: "inCombat", condition: "exSpecial", durationSeconds: 10, effectText: { zhCN: "强化特殊技触发。" }, coverage: { default: 1, min: 0, max: 1, step: 0.1 }, effects: [
          effect("engine_effect"),
          { id: "engine_threshold", type: "stacked", target: { kind: "default" }, stat: "iceResIgnore", mode: "flat", valuePerStack: 0, value: 20, maxStacks: 2, defaultStacks: 2, activationStacks: 2, modificationValues: { value: [20, 23, 26, 29, 32] }, stackGroup: "engine_stacks", stackLabel: { zhCN: "测试层数" } },
        ], buffModifiers: [] },
        teamBuff: null,
      }, sources: ["https://example.com/engine-primary", "https://example.com/engine-secondary"], verification: {},
    }] },
    driveDiscSets: { sets: [{ id: "disc_set_a", name: { zhCN: "套装甲" }, images: { icon: "", source: "https://example.com/disc-image" }, sources: ["https://example.com/disc-primary", "https://example.com/disc-secondary"], twoPiece: { effects: [effect("disc_effect")] }, fourPiece: { effectText: { zhCN: "四件套说明" }, selfBuff: { condition: "launchChainAttackOrUltimate", durationSeconds: 12, effects: [effect("disc_four_effect")], buffModifiers: [] }, teamBuff: null } }] },
    anomalyEffects: { effects: [
      { id: "assault", settlementType: "attribute", label: { zhCN: "强击" }, element: "physical", baseMultiplier: 7.13, defaultProcCount: 1 },
      { id: "corruption", settlementType: "attribute", label: { zhCN: "侵蚀" }, element: "ether", baseMultiplier: 0.625, defaultProcCount: 20 },
      { id: "burn_disorder", settlementType: "disorder", label: { zhCN: "灼烧紊乱" }, element: "fire", fixedMultiplier: 4.5, tickMultiplier: 0.5, tickIntervalSeconds: 1, defaultDurationSeconds: 10 },
    ] },
    combatBuffs: {
      buffs: [{ id: "generic_hidden", sourceType: "manual", name: { zhCN: "不应显示的通用 Buff" } }],
      teammates: [{
        id: "teammate_a", name: { zhCN: "队友甲" }, attribute: "ice", specialty: "stun", images: { icon: "/assets/agents/a.png", source: "https://example.com/a" },
        buffs: [
          { id: "buff_a", source: { zhCN: "核心被动" }, description: { zhCN: "测试核心" }, scope: "inCombat", effects: [effect("teammate_effect_a")], coverage: { default: 1, min: 0, max: 1, step: 0.1 }, buffModifiers: [] },
          { id: "buff_b", source: { zhCN: "额外能力" }, description: { zhCN: "测试额外" }, scope: "inCombat", effects: [effect("teammate_effect_b")], coverage: { default: 1, min: 0, max: 1, step: 0.1 }, buffModifiers: [] },
          { id: "buff_c", source: { zhCN: "影画一" }, description: { zhCN: "测试影画" }, scope: "inCombat", effects: [effect("teammate_effect_c")], coverage: { default: 1, min: 0, max: 1, step: 0.1 }, buffModifiers: [] },
        ],
      }],
      fieldBuffs: [{
        id: "field.defense_v5.v3_0.p1.original", sourceType: "field", scope: "inCombat", name: { zhCN: "原场地 Buff" }, source: { zhCN: "防卫战 v5" },
        period: { modeId: "defense_v5", gameVersion: "3.0", phaseNo: 1, phaseName: { zhCN: "第一期" } }, sourcePeriod: { zhCN: "3.0版本第一期" }, description: { zhCN: "测试" },
        coverage: { default: 1, min: 0, max: 1, step: 0.1 }, effects: [effect("field_effect")], buffModifiers: [],
      }],
      bossBuffs: [{ id: "boss_a", sourceType: "boss", bossName: { zhCN: "Boss 甲" }, effects: [] }],
      systemBuffs: [{ id: "system_hidden", name: { zhCN: "系统 Buff" } }],
    },
    bosses: { bosses: [{
      id: "boss_a", name: { zhCN: "Boss 甲" }, aliases: [], images: { icon: "", source: "" },
      target: { defense: 952, weaknessElements: ["ice"], resistanceElements: ["fire"], resistanceOverrides: {} },
      encounters: [{
        id: "boss_encounter_a", appearances: [{ modeId: "critical_assault", gameVersion: "3.0", phaseNo: 1 }],
        enemyIntel: { zhCN: "测试敌情" }, recommendedSpecialties: [], playerBuffs: [], playerDebuffs: [], sources: [], hidden: false,
      }], hidden: false,
    }] },
    meta: { statRules: { statDisplay: { atkPct: { label: "攻击力百分比" }, critDmg: { label: "暴击伤害" } }, driveDisc: { subStatPool: ["hpFlat", "atkFlat", "defFlat", "hpPct", "atkPct", "defPct", "critRate", "critDmg", "anomalyProficiency", "penFlat"], mainStatPools: structuredClone(statRulesJson.driveDisc.mainStatPools) } }, combatBuffs: [] },
  }
}

async function mountView(options: { initialField?: any, uncertain?: boolean, initialRefresh?: boolean, refreshRequired?: boolean, failCatalogAfterSave?: boolean, delayFieldSave?: boolean, dynamicCore?: boolean, dynamicMismatch?: boolean, failAgentSave?: boolean, initialAgent?: any, initialDriveDiscSet?: any, turbulenceEffect?: any, expectedText?: string, initialTeammates?: any[], extraAgents?: any[], extraAgentSkills?: any[], extraDriveDiscSets?: any[], saveWarning?: string, transformCatalog?: (catalog: any) => void } = {}) {
  let currentCatalog = structuredClone(makeCatalog())
  if (options.initialTeammates) currentCatalog.combatBuffs.teammates = structuredClone(options.initialTeammates)
  if (options.extraAgents) currentCatalog.agents.agents.push(...structuredClone(options.extraAgents))
  if (options.extraAgentSkills) currentCatalog.agentSkills.agentSkills.push(...structuredClone(options.extraAgentSkills))
  if (options.extraDriveDiscSets) currentCatalog.driveDiscSets.sets.push(...structuredClone(options.extraDriveDiscSets))
  if (options.initialField) currentCatalog.combatBuffs.fieldBuffs = [structuredClone(options.initialField)]
  if (options.initialAgent) currentCatalog.agents.agents[0] = structuredClone(options.initialAgent)
  if (options.initialDriveDiscSet) currentCatalog.driveDiscSets.sets = [structuredClone(options.initialDriveDiscSet)]
  options.transformCatalog?.(currentCatalog)
  if (options.turbulenceEffect) currentCatalog.anomalyEffects.effects.push(structuredClone(options.turbulenceEffect))
  if (options.dynamicCore) {
    const agent = currentCatalog.agents.agents[0]
    agent.coreSkill = {
      defaultLevel: "F",
      maxLevel: "F",
      levels: ["A", "B", "C", "D", "E", "F"].map(level => ({ level, stats: [], skillLevelBonuses: [{ skill: "corePassive", value: 1 }] })),
      corePassiveScaling: {
        levels: [45, 52, 60, 67, 75, 82, 90].map((value, index) => ({ level: index + 1, anomalyProficiencyFlat: value })),
      },
    }
    agent.combatBuffs.corePassive.effects = [{
      id: "core_dynamic_ap",
      type: "fixed",
      target: { kind: "default" },
      stat: "anomalyProficiency",
      mode: "flat",
      value: 45,
      valueSource: { kind: "corePassiveScaling", field: "anomalyProficiencyFlat" },
    }]
    if (options.dynamicMismatch) agent.combatBuffs.corePassive.effects[0].value = 90
  }
  let successfulSaveCount = 0
  let releaseFieldSave = () => {}
  const fieldSaveGate = options.delayFieldSave ? new Promise<void>(resolve => { releaseFieldSave = resolve }) : null
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/app-config") return jsonResponse({ maintenanceEnabled: true })
    if (url === "/api/maintenance/refresh-catalog" && init?.method === "POST") {
      return options.refreshRequired ? jsonResponse({ ok: false, error: "目录不可用" }, 503) : jsonResponse({ ok: true })
    }
    if (url === "/api/maintenance/catalog") {
      if (options.initialRefresh) return jsonResponse({ ok: true, data: currentCatalog, catalogRefreshRequired: true })
      if (options.failCatalogAfterSave && successfulSaveCount > 0) return jsonResponse({ ok: false, error: "catalog refresh unavailable" }, 503)
      return jsonResponse({ ok: true, data: { ...currentCatalog, agentRevisions: Object.fromEntries(currentCatalog.agents.agents.map((item: any) => [item.id, testAgentRevision(item)])) } })
    }
    if (url === "/api/maintenance/agents" && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}"))
      const current = currentCatalog.agents.agents.find((item: any) => item.id === body.id)
      const headers = init.headers as Record<string, string>
      if (options.failAgentSave) return jsonResponse({ ok: false, error: "disk unavailable" }, 503)
      if (current ? headers["If-Match"] !== `"${testAgentRevision(current)}"` : headers["If-None-Match"] !== "*") {
        return jsonResponse({ ok: false, code: "MAINTENANCE_EDIT_CONFLICT", currentItem: current ?? null, currentRevision: current ? testAgentRevision(current) : null }, 412)
      }
      const savedItem = { ...body, id: body.id || "generated_agent" }
      const existingIndex = currentCatalog.agents.agents.findIndex((item: any) => item.id === savedItem.id)
      if (existingIndex >= 0) currentCatalog.agents.agents[existingIndex] = savedItem
      else currentCatalog.agents.agents.push(savedItem)
      successfulSaveCount += 1
      return jsonResponse({ ok: true, savedItem, agentRevision: testAgentRevision(savedItem) })
    }
    if (url === "/api/maintenance/drive-disc-sets" && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}"))
      const savedItem = { ...body, id: body.id || "generated_drive_disc_set" }
      currentCatalog.driveDiscSets.sets = [savedItem]
      successfulSaveCount += 1
      return jsonResponse({ ok: true, savedItem })
    }
    if (url === "/api/maintenance/field-buffs" && init?.method === "POST") {
      if (options.uncertain) return jsonResponse({ ok: false, code: "MAINTENANCE_WRITE_UNCONFIRMED" }, 503)
      await fieldSaveGate
      const body = JSON.parse(String(init.body ?? "{}"))
      const savedItem = { ...body, id: body._maintenanceOriginalId ?? body.id ?? "generated_field_buff" }
      delete savedItem._maintenanceOriginalId
      currentCatalog.combatBuffs.fieldBuffs = [savedItem]
      successfulSaveCount += 1
      return jsonResponse({
        ok: true,
        savedItem,
        catalogRefreshRequired: options.refreshRequired,
        ...(options.saveWarning ? { maintenanceWarning: options.saveWarning } : {}),
      })
    }
    if (url === "/api/maintenance/teammate-buffs" && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}"))
      const teammateId = body.teammate.id || "generated_teammate"
      const buff = { ...body.buff, id: body.buff.id || "generated_buff" }
      const existing = currentCatalog.combatBuffs.teammates.find((item: any) => item.id === teammateId)
      const buffs = [...(existing?.buffs ?? [])]
      const existingBuffIndex = buffs.findIndex((item: any) => item.id === buff.id)
      if (existingBuffIndex >= 0) buffs[existingBuffIndex] = buff
      else buffs.push(buff)
      const buffById = new Map(buffs.map((item: any) => [item.id, item]))
      const orderedBuffs = Array.isArray(body.buffOrder) ? body.buffOrder.map((id: string) => buffById.get(id)) : buffs
      const nextTeammate = { ...existing, ...body.teammate, id: teammateId, buffs: orderedBuffs }
      const teammateIndex = currentCatalog.combatBuffs.teammates.findIndex((item: any) => item.id === teammateId)
      if (teammateIndex >= 0) currentCatalog.combatBuffs.teammates[teammateIndex] = nextTeammate
      else currentCatalog.combatBuffs.teammates.push(nextTeammate)
      successfulSaveCount += 1
      return jsonResponse({ ok: true, savedItem: { ...buff, teammateId, teammateName: body.teammate.name, maintenanceType: "teammate" } })
    }
    if (url === "/api/maintenance/teammate-buffs/teammate_a/buff_a" && init?.method === "DELETE") {
      currentCatalog.combatBuffs.teammates[0].buffs = []
      return jsonResponse({ ok: true })
    }
    if (["lucy", "youye", "qianxia"].some(id => url.startsWith(`/api/maintenance/teammate-buffs/${id}/`)) && init?.method === "DELETE") {
      const groupId = ["lucy", "youye", "qianxia"].find(id => url.startsWith(`/api/maintenance/teammate-buffs/${id}/`))!
      const buffId = decodeURIComponent(url.slice(`/api/maintenance/teammate-buffs/${groupId}/`.length))
      const { sharedMechanismCatalogReferenceIssues } = await import("@core/sharedMechanism.js")
      const candidateTeammates = currentCatalog.combatBuffs.teammates.map((group: any) =>
        group.id === groupId ? { ...group, buffs: (group.buffs ?? []).filter((b: any) => b.id !== buffId) } : group,
      )
      const issues = sharedMechanismCatalogReferenceIssues(currentCatalog.agents.agents, candidateTeammates)
      if (issues.length) {
        return jsonResponse({ ok: false, error: issues[0] }, 400)
      }
      currentCatalog.combatBuffs.teammates = candidateTeammates
      return jsonResponse({ ok: true })
    }
    if (url === "/api/maintenance/teammate-buffs/teammate_a" && init?.method === "DELETE") {
      currentCatalog.combatBuffs.teammates = []
      return jsonResponse({ ok: true, catalogRefreshRequired: options.refreshRequired })
    }
    return jsonResponse({ ok: false, error: `Unhandled request: ${url}` }, 500)
  })
  vi.stubGlobal("fetch", fetchMock)

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/", component: { template: "<div>首页</div>" } }, { path: "/maintenance", component: MaintenanceView }],
  })
  await router.push("/maintenance")
  await router.isReady()
  const pinia = createPinia()
  const catalogStore = useCatalogStore(pinia)
  const wrapper = mount(RouterView, { global: { plugins: [pinia, router] } })
  await vi.waitFor(() => expect(wrapper.text()).toContain(options.expectedText ?? "角色甲"))
  return { wrapper, fetchMock, router, releaseFieldSave, catalogStore,
    updateAgent: (update: (agent: any) => void) => update(currentCatalog.agents.agents[0]),
    updateCatalog: (update: (catalog: any) => void) => update(currentCatalog),
    getAgent: () => currentCatalog.agents.agents[0],
    removeAgent: () => { currentCatalog.agents.agents = [] },
  }
}

function agentWithTurbulenceEvent(anomalyEffect: string) {
  const agent = structuredClone(makeCatalog().agents.agents[0])
  agent.defaultCalculationConfig = {
    cinemaLevel: 0,
    mode: "anomaly",
    name: { zhCN: "乱流测试方案" },
    selectedEventId: "turbulence-event",
    events: [{
      id: "turbulence-event",
      kind: "anomaly",
      settlementType: "turbulence",
      anomalyEffect,
      elapsedSeconds: 0,
      count: 1,
      stunned: true,
    }],
  }
  return agent
}

function agentWithSelfReleaseTarget() {
  const agent = structuredClone(makeCatalog().agents.agents[0])
  agent.anomalyReleaseProfiles = [{
    id: "release_profile",
    name: { zhCN: "测试异放" },
    default: true,
    supportedElements: ["physical"],
    resultMode: "fixedAnomalyMultiplier",
    expression: { kind: "constant", value: 100, unit: "percent", whiteBoxRole: "conversionSource" },
  }]
  agent.combatBuffs.skillBuffs = [{
    id: "release_crit_dmg",
    scope: "inCombat",
    sourceSkillRef: { agentSkillId: "skills_a", categoryId: "basic", moveId: "move" },
    name: { zhCN: "异放额外暴伤" },
    description: { zhCN: "测试：指定异放命中时额外提升异常暴伤。" },
    effects: [{
      id: "release_crit_dmg_rule",
      type: "fixed",
      target: {
        kind: "anomaly",
        settlementType: "release",
        releaseTargets: [{ agentId: "agent_a", profileId: "release_profile" }],
      },
      stat: "anomalyCritDmg",
      mode: "flat",
      value: 40,
    }],
    buffModifiers: [],
    defaultChecked: true,
  }]
  return agent
}

const resourceLabels: Record<string, string> = {
  agents: "角色", "agent-skills": "角色技能", "w-engines": "音擎", "drive-disc-sets": "驱动盘套装",
  "anomaly-effects": "异常 / 紊乱", "teammate-buffs": "队友 Buff", "field-buffs": "场地 Buff", "boss-buffs": "Boss Buff",
}

async function switchResource(wrapper: any, value: string) {
  const button = wrapper.findAll(".maintenance-tabs button").find((item: any) => item.text().includes(resourceLabels[value]))
  expect(button).toBeTruthy()
  await button!.trigger("click")
}

function button(wrapper: any, text: string, selector = "button") {
  const found = wrapper.findAll(selector).find((item: any) => item.text().trim() === text)
  expect(found, `button ${text}`).toBeTruthy()
  return found!
}

function field(scope: any, label: string) {
  const row = scope.findAll(".maintenance-field").find((item: any) => item.find("span").text().trim() === label)
  expect(row, `field ${label}`).toBeTruthy()
  return row!
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

describe("MaintenanceView role revision protection", () => {
  it("clears the role tab copy when all browser data is cleared", async () => {
    const { clearAllBrowserData } = await import("@runtime/local-store.js")
    const one = await mountView()
    await field(one.wrapper, "中文名称").find("input").setValue("本页草稿")
    one.wrapper.unmount()
    await clearAllBrowserData()
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("角色甲")
  })

  it.each([false, true])("restores the backup's role draft even after a local discard=%s", async discard => {
    const { createPersonalBackup, previewPersonalRestore, restorePersonalBackup } = await import("@runtime/personal-backup")
    const { saveUserDriveDiscStore } = await import("@runtime/local-store.js")
    await saveUserDriveDiscStore({ version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "A" }],
      driveDiscs: [], driveDiscLoadouts: [], imports: [] })
    const { wrapper } = await mountView()
    const input = field(wrapper, "中文名称").find("input")
    await input.setValue("备份草稿")
    const backup = await createPersonalBackup()
    await input.setValue("本页草稿")
    if (discard) {
      await switchResource(wrapper, "w-engines")
      await button(wrapper, "放弃并继续").trigger("click")
    }
    wrapper.unmount()
    await restorePersonalBackup(await previewPersonalRestore(backup))
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("备份草稿")
  })

  it("ignores a broken v4 fallback while restoring a valid role draft", async () => {
    const { wrapper } = await mountView()
    localStorage.setItem("zzz_maintenance_vue_draft_v4", "{bad")
    await field(wrapper, "中文名称").find("input").setValue("可恢复")
    wrapper.unmount()
    sessionStorage.clear()
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("可恢复")
  })

  it.each(["role", "marker"])("does not revive discarded work after partial %s storage failure", async stage => {
    const { wrapper } = await mountView()
    const input = field(wrapper, "中文名称").find("input")
    if (stage === "role") await input.setValue("早期副本")
    const blocked = stage === "role" ? "zzz_maintenance_agent_draft_v5" : "zzz_maintenance_vue_draft_v4"
    const original = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === blocked) throw new DOMException("full", "QuotaExceededError")
      return original.call(this, key, value)
    })
    try { await input.setValue("仅此标签") } finally { spy.mockRestore() }
    wrapper.unmount()
    const reloaded = await mountView()
    expect(field(reloaded.wrapper, "中文名称").find("input").element.value).toBe("仅此标签")
    await switchResource(reloaded.wrapper, "w-engines")
    await button(reloaded.wrapper, "放弃并继续").trigger("click")
    reloaded.wrapper.unmount()
    sessionStorage.clear()
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("角色甲")
  })

  it("does not use tab storage to restore an older field over a newer record", async () => {
    const first = await mountView()
    await switchResource(first.wrapper, "field-buffs")
    await first.wrapper.find(".maintenance-editor input").setValue("场地甲")
    expect(sessionStorage.getItem("zzz_maintenance_tab_draft_v1")).toBeNull()
    first.wrapper.unmount()
    const second = await mountView()
    await second.wrapper.find(".maintenance-editor input").setValue("场地乙")
    await button(second.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(second.wrapper.text()).toContain("完整目录已刷新"))
    const latest = second.fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/field-buffs" && init?.method === "POST")
    second.wrapper.unmount()
    const current = await mountView({ initialField: JSON.parse(String(latest![1]!.body)) })
    await switchResource(current.wrapper, "field-buffs")
    expect(current.wrapper.find(".maintenance-editor input").element.value).toBe("场地乙")
  })

  it.each(["corrupt", "quota"])("falls back to the latest shared draft after %s", async reason => {
    const one = await mountView()
    const key = "zzz_maintenance_tab_draft_v1"
    const input = field(one.wrapper, "中文名称").find("input")
    await input.setValue("初稿")
    const original = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (keyName, value) {
      if (reason === "quota" && keyName === key) throw new DOMException("full", "QuotaExceededError")
      return original.call(this, keyName, value)
    })
    try {
      await input.setValue("最新草稿")
    } finally {
      spy.mockRestore()
    }
    if (reason === "corrupt") sessionStorage.setItem(key, "{bad")
    one.wrapper.unmount()
    const restored = await mountView()
    expect(field(restored.wrapper, "中文名称").find("input").element.value).toBe("最新草稿")
  })

  it("reads a valid role tab even when both shared keys are unreadable", async () => {
    const one = await mountView()
    await field(one.wrapper, "中文名称").find("input").setValue("本页新稿")
    one.wrapper.unmount()
    const read = Storage.prototype.getItem
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (key) {
      if (this === localStorage && key.startsWith("zzz_maintenance_")) throw new DOMException("denied", "SecurityError")
      return read.call(this, key)
    })
    try {
      const next = await mountView()
      expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("本页新稿")
    } finally {
      spy.mockRestore()
    }
  })

  it("keeps the smaller tab draft if the optional shared ownership metadata exceeds quota", async () => {
    const { wrapper } = await mountView()
    const input = field(wrapper, "中文名称").find("input")
    await input.setValue("原稿")
    const put = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === "zzz_maintenance_agent_draft_v5" || value.includes('"priorShared"')) {
        throw new DOMException("full", "QuotaExceededError")
      }
      put.call(this, key, value)
    })
    try { await input.setValue("新稿") } finally { spy.mockRestore() }
    wrapper.unmount()
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("新稿")
  })

  it("discards a migrated role draft after a v4 marker failure and reload", async () => {
    const key = "zzz_maintenance_vue_draft_v4"
    const legacy = structuredClone(makeCatalog().agents.agents[0])
    const baselineText = JSON.stringify(legacy)
    legacy.name.zhCN = "待放弃的旧稿"
    localStorage.setItem(key, JSON.stringify({
      version: 4, resource: "agents", selectedKey: legacy.id, draft: legacy,
      draftIsNew: false, baselineText, originalIdentity: { id: legacy.id },
    }))
    const put = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (name, value) {
      if (name === key) throw new DOMException("full", "QuotaExceededError")
      put.call(this, name, value)
    })
    try {
      const first = await mountView()
      expect(field(first.wrapper, "中文名称").find("input").element.value).toBe("待放弃的旧稿")
      first.wrapper.unmount()
    } finally {
      spy.mockRestore()
    }
    const second = await mountView()
    await switchResource(second.wrapper, "w-engines")
    await button(second.wrapper, "放弃并继续").trigger("click")
    second.wrapper.unmount()
    sessionStorage.clear()
    const next = await mountView()
    expect(field(next.wrapper, "中文名称").find("input").element.value).toBe("角色甲")
  })

  it("does not resolve a different tab's agent draft on save", async () => {
    const { wrapper } = await mountView()
    const key = "zzz_maintenance_agent_draft_v5"
    await field(wrapper, "中文名称").find("input").setValue("甲编辑")
    const other = JSON.parse(localStorage.getItem(key)!)
    other.draft.name.zhCN = "乙草稿"
    const otherRaw = JSON.stringify(other)
    localStorage.setItem(key, otherRaw)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    expect(localStorage.getItem(key)).toBe(otherRaw)
    wrapper.unmount()
    const ownReload = await mountView()
    expect(field(ownReload.wrapper, "中文名称").find("input").element.value).not.toBe("乙草稿")
    ownReload.wrapper.unmount()
    sessionStorage.clear()
    const otherReload = await mountView()
    expect(field(otherReload.wrapper, "中文名称").find("input").element.value).toBe("乙草稿")
  })

  it("does not let an unreadable role draft block another resource's stored draft", async () => {
    localStorage.setItem("zzz_maintenance_agent_draft_v5", "{broken")
    const record = structuredClone(makeCatalog().wEngines.wEngines[0])
    localStorage.setItem("zzz_maintenance_vue_draft_v4", JSON.stringify({ version: 4, resource: "w-engines", selectedKey: record.id, draft: record, baselineText: JSON.stringify(record), draftIsNew: false, originalIdentity: { id: record.id } }))
    const result = await mountView({ expectedText: "音擎效果" })
    expect(localStorage.getItem("zzz_maintenance_agent_draft_v5")).toBe("{broken")
    expect(result.wrapper.text()).toContain("已恢复草稿")
    expect(result.wrapper.text()).toContain("音擎效果")
  })
  it("merges a restored text-only draft with the server-added default calculation", async () => {
    const base: any = structuredClone(makeCatalog().agents.agents[0])
    delete base.defaultCalculationConfig
    const draft = structuredClone(base); draft.name.zhCN = "角色甲本机文本"
    const legacy = JSON.stringify({ version: 4, resource: "agents", selectedKey: base.id, selectedBuffId: "", draft, baselineText: JSON.stringify(base), draftIsNew: false, originalIdentity: { id: base.id, teammateId: "", maintenanceType: "" } })
    localStorage.setItem("zzz_maintenance_vue_draft_v4", legacy)
    const { wrapper, fetchMock, getAgent } = await mountView()
    expect(wrapper.text()).toContain("已合并最新资料")
    expect(wrapper.find(".agent-conflict-item").exists()).toBe(false)
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")).toHaveLength(0)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    expect(getAgent().name.zhCN).toBe("角色甲本机文本")
    expect(getAgent().defaultCalculationConfig.events).toMatchObject(makeCatalog().agents.agents[0].defaultCalculationConfig.events)
    expect(JSON.parse(localStorage.getItem("zzz_maintenance_agent_draft_v5")!)).toEqual({ version: 5, resolved: true })
  })

  it("preserves conflict choices across refresh and checks a second server update", async () => {
    const first = await mountView()
    await field(first.wrapper, "中文名称").find("input").setValue("角色甲本机")
    first.updateAgent(agent => { agent.name.zhCN = "角色甲服务器" })
    await button(first.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(first.wrapper.text()).toContain("资料存在冲突"))
    expect(button(first.wrapper, "保存").attributes("disabled")).toBeDefined()
    const remote = structuredClone(first.getAgent())
    first.wrapper.unmount()
    const second = await mountView({ initialAgent: remote })
    expect(second.wrapper.text()).toContain("原内容")
    expect(second.wrapper.text()).toContain("角色甲本机")
    expect(button(second.wrapper, "保存").attributes("disabled")).toBeDefined()
    await button(second.wrapper, "保留我的修改").trigger("click")
    expect(JSON.parse(localStorage.getItem("zzz_maintenance_agent_draft_v5")!).conflicts[0].choice).toBe("local")
    second.wrapper.unmount()
    const third = await mountView({ initialAgent: remote })
    expect(button(third.wrapper, "保存").attributes("disabled")).toBeUndefined()
    third.updateAgent(agent => { agent.name.zhCN = "角色甲服务器再次修改" })
    await button(third.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(third.wrapper.text()).toContain("资料存在冲突"))
    expect(button(third.wrapper, "保存").attributes("disabled")).toBeDefined()
    await button(third.wrapper, "采用最新资料").trigger("click")
    await button(third.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(third.wrapper.text()).toContain("完整目录已刷新"))
    expect(third.getAgent().name.zhCN).toBe("角色甲服务器再次修改")
  })

  it("blocks baseline-less legacy drafts and provides export without sending a write", async () => {
    const draft = structuredClone(makeCatalog().agents.agents[0])
    localStorage.setItem("zzz_maintenance_vue_draft_v4", JSON.stringify({ version: 4, resource: "agents", selectedKey: draft.id, draft, draftIsNew: false, baselineText: "", originalIdentity: { id: draft.id } }))
    const { wrapper, fetchMock } = await mountView()
    expect(wrapper.text()).toContain("旧草稿缺少原始资料")
    expect(button(wrapper, "保存").attributes("disabled")).toBeDefined()
    expect(button(wrapper, "导出草稿").exists()).toBe(true)
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false)
    expect(JSON.parse(localStorage.getItem("zzz_maintenance_agent_draft_v5")!).draft.id).toBe(draft.id)
  })

  it("retains a failed save and restores controls without changing the baseline", async () => {
    const { wrapper, getAgent } = await mountView({ failAgentSave: true })
    await field(wrapper, "中文名称").find("input").setValue("角色甲重试草稿")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("disk unavailable"))
    expect(button(wrapper, "保存").attributes("disabled")).toBeUndefined()
    const stored = JSON.parse(localStorage.getItem("zzz_maintenance_agent_draft_v5")!)
    expect(stored.draft.name.zhCN).toBe("角色甲重试草稿")
    expect(stored.baseSnapshot.name.zhCN).toBe("角色甲")
    expect(getAgent().name.zhCN).toBe("角色甲")
  })

  it("keeps a deleted role draft without recreating the role", async () => {
    const { wrapper, removeAgent, fetchMock } = await mountView()
    await field(wrapper, "中文名称").find("input").setValue("角色甲未保存")
    removeAgent()
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("角色已被删除"))
    expect(button(wrapper, "保存").attributes("disabled")).toBeDefined()
    expect(button(wrapper, "复制为新角色").exists()).toBe(true)
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1)
  })
})

describe("MaintenanceView structured editor", () => {
  it("saves a role plan that references a registered custom turbulence effect", async () => {
    const customTurbulence = {
      id: "custom_turbulence",
      settlementType: "turbulence",
      sourceAnomalyEffect: "burn",
      label: { zhCN: "自定义灼烧乱流" },
      element: "fire",
      fixedMultiplier: 9,
      tickMultiplier: 0.5,
      tickIntervalSeconds: 0.5,
      defaultDurationSeconds: 10,
    }
    const { wrapper, fetchMock } = await mountView({
      turbulenceEffect: customTurbulence,
      initialAgent: agentWithTurbulenceEvent(customTurbulence.id),
    })
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
    expect(call).toBeTruthy()
    const body = JSON.parse(String(call![1]?.body ?? "{}"))
    expect(body.defaultCalculationConfig.events[0]).toMatchObject({
      settlementType: "turbulence",
      anomalyEffect: customTurbulence.id,
    })
  })

  it("blocks a role plan that references an unknown turbulence effect before sending it", async () => {
    const { wrapper, fetchMock } = await mountView({
      initialAgent: agentWithTurbulenceEvent("missing_turbulence"),
    })
    await button(wrapper, "保存").trigger("click")

    expect(wrapper.text()).toContain("乱流必须选择已登记的非风属性异常基底")
    expect(fetchMock.mock.calls.some(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")).toBe(false)
  })

  it("edits and preserves core-passive scaling value sources", async () => {
    const { wrapper, fetchMock } = await mountView({ dynamicCore: true })
    const rule = wrapper.find(".maintenance-rule-card")
    const sourceField = field(rule, "数值来源")
    expect(sourceField.text()).toContain("核心被动倍率 · 异常精通")
    expect(sourceField.find("select").element.value).toBe("anomalyProficiencyFlat")
    expect(field(rule, "数值").find("input").attributes("disabled")).toBeDefined()

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0].valueSource).toEqual({
      kind: "corePassiveScaling",
      field: "anomalyProficiencyFlat",
    })
  })

  it("repairs a stale dynamic fallback when only text is edited", async () => {
    const { wrapper, fetchMock } = await mountView({ dynamicCore: true, dynamicMismatch: true })
    const corePassive = wrapper.findAll(".maintenance-form-section").find(item => item.text().includes("核心被动 Buff"))!
    await field(corePassive, "Buff 描述").find("textarea").setValue("只修改文本")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("已自动同步 1 个动态兼容值"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0].value).toBe(45)
    expect(body.combatBuffs.corePassive.description).toEqual({ zhCN: "只修改文本" })
  })

  it("maps all eight resources without exposing editable ids, raw JSON, generic buffs, or system buffs", async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll(".maintenance-tabs button")).toHaveLength(8)
    expect(wrapper.text()).not.toContain("agent_a")
    expect(wrapper.find("textarea[aria-label='维护 JSON']").exists()).toBe(false)
    expect(wrapper.text()).not.toContain("不应显示的通用 Buff")
    expect(wrapper.text()).not.toContain("系统 Buff")

    for (const [value, visible] of Object.entries({
      agents: "60 级面板", "agent-skills": "技能分类与倍率", "w-engines": "音擎效果", "drive-disc-sets": "2 件套",
      "anomaly-effects": "基础倍率", "teammate-buffs": "Buff 列表", "field-buffs": "场地 Buff 信息", "boss-buffs": "Boss 甲",
    })) {
      await switchResource(wrapper, value)
      expect(wrapper.text()).toContain(visible)
    }
  })

  it("adds and saves a skill-sourced Buff bound to the current agent move", async () => {
    const { wrapper, fetchMock } = await mountView()

    await button(wrapper, "添加技能 Buff").trigger("click")
    let card = wrapper.find(".skill-buff-card")
    expect(card.exists()).toBe(true)
    expect(field(card, "来源技能目录").find("select").element.value).toBe("basic")
    expect(field(card, "来源招式").find("select").element.value).toBe("move")
    expect(card.text()).not.toContain("倍率行")

    await field(card, "稳定 ID").find("input").setValue("tempering")
    card = wrapper.find(".skill-buff-card")
    await field(card, "Buff 名称").find("input").setValue("砥砺")
    await field(card, "Buff 描述").find("textarea").setValue("连携技触发后提升敛枪式伤害。")
    await button(card, "添加增幅").trigger("click")
    await field(card, "数值").find("input").setValue(20)
    const defaultSwitch = card.findAll(".maintenance-switch-field")
      .find((item: any) => item.find("span").text().trim() === "默认启用")!
    await defaultSwitch.find("input").setValue(true)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.skillBuffs).toEqual([expect.objectContaining({
      id: "tempering",
      name: { zhCN: "砥砺" },
      defaultChecked: true,
      sourceSkillRef: { agentSkillId: "skills_a", categoryId: "basic", moveId: "move" },
    })])
  })

  it("shows skill catalog ids only inside collapsed read-only technical information", async () => {
    const { wrapper } = await mountView()
    await switchResource(wrapper, "agent-skills")

    const technicalInfo = wrapper.find(".skill-technical-info")
    expect(technicalInfo.exists()).toBe(true)
    expect(technicalInfo.attributes("open")).toBeUndefined()
    expect(technicalInfo.text()).toContain("技能目录 ID")
    expect(technicalInfo.text()).toContain("ultimate_alpha")
    expect(technicalInfo.text()).toContain("hit_alpha")
    expect(technicalInfo.find("input").exists()).toBe(false)
    expect(technicalInfo.find("textarea").exists()).toBe(false)
  })

  it("assigns an unused explicit type to the first move in a new skill category", async () => {
    const { wrapper } = await mountView()
    await switchResource(wrapper, "agent-skills")
    await button(wrapper, "添加大类").trigger("click")
    const newCategory = wrapper.findAll(".skill-category-card").at(-1)!
    await button(newCategory, "添加招式").trigger("click")

    expect(field(newCategory, "招式大类").find("select").element.value).toBe("dodge")
  })

  it("creates an agent through the wizard and reserves a stable id before submitting", async () => {
    const { wrapper, fetchMock } = await mountView()
    await button(wrapper, "新增").trigger("click")
    const modal = wrapper.find(".modal")
    await modal.find("input").setValue("新增角色")
    await button(modal, "创建草稿").trigger("click")
    expect(wrapper.text()).toContain("新增角色")
    expect(wrapper.text()).not.toContain("条目 ID")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.id).toMatch(/^agent_[a-z0-9]+$/)
    expect(body.name.zhCN).toBe("新增角色")
  })

  it("edits field metadata with readable selectors while preserving the hidden identity", async () => {
    const { wrapper, fetchMock } = await mountView()
    await switchResource(wrapper, "field-buffs")
    await field(wrapper, "模式").find("select").setValue("critical_assault")
    await field(wrapper, "版本").find("select").setValue("3.3")
    await field(wrapper, "第几期").find("select").setValue("4")
    await field(wrapper, "队伍特性要求").find("select").setValue("defense")
    await field(wrapper, "最少人数（含主控）").find("input").setValue(2)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/field-buffs" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body._maintenanceOriginalId).toBe("field.defense_v5.v3_0.p1.original")
    expect(body.period).toMatchObject({ modeId: "critical_assault", gameVersion: "3.3", phaseNo: 4 })
    expect(body.effects[0].requirement.team).toEqual({ specialty: "defense", minimum: 2 })
    expect(field(wrapper, "最少人数（含主控）").find("input").element.value).toBe("2")
    expect(wrapper.text()).not.toContain("field.defense_v5.v3_0.p1.original")
  })

  it.each(["attribute", "disorder", "turbulence"])("validates a teammate's catalog-only anomaly against its settlement type (%s)", async settlementType => {
    const { wrapper, fetchMock } = await mountView({
      transformCatalog(catalog) {
        catalog.anomalyEffects.effects.push({ id: "wind_corrosion", settlementType: "attribute", label: { zhCN: "风化" } })
        const rule = catalog.combatBuffs.teammates[0].buffs[0].effects[0]
        rule.stat = "enemyDefIgnore"
        rule.target = { kind: "anomaly", settlementType, anomalyEffects: ["wind_corrosion"] }
      },
    })
    await switchResource(wrapper, "teammate-buffs")
    await field(wrapper.find(".teammate-current-buff"), "来源中文名").find("input").setValue("核心被动·测试")
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
    if (settlementType !== "attribute") {
      expect(posts).toHaveLength(0)
      expect(wrapper.text()).toContain("异常效果不存在或不属于所选结算类型")
      return
    }
    expect(wrapper.find(".validation-summary").exists()).toBe(false)
    expect(posts).toHaveLength(1)
    expect(JSON.parse(String(posts[0]![1]?.body)).buff.effects[0].target).toMatchObject({
      kind: "anomaly", settlementType, anomalyEffects: ["wind_corrosion"],
    })
  })

  it.each(["unified", "legacy"])("offers only registered non-wind bases when switching a teammate to turbulence (%s)", async format => {
    const { wrapper, fetchMock } = await mountView({
      transformCatalog(catalog) {
        const attribute = [{ id: "wind_corrosion", label: { zhCN: "风化" }, element: "wind" }]
        const turbulence = [
          { id: "frost_frozen", element: "ice" }, { id: "burn", element: "fire" },
          { id: "other_wind", element: "wind" }, { id: "custom_ice", element: "ice", label: { zhCN: "测试冰乱流" } },
        ]
        catalog.anomalyEffects = format === "legacy"
          ? { anomalyEffects: attribute, turbulenceEffects: turbulence }
          : { effects: [...attribute.map(row => ({ ...row, settlementType: "attribute" })),
              ...turbulence.map(row => ({ ...row, settlementType: "turbulence" }))] }
        Object.assign(catalog.combatBuffs.teammates[0].buffs[0].effects[0], {
          stat: "enemyDefIgnore", target: { kind: "anomaly", settlementType: "attribute", anomalyEffects: ["wind_corrosion"] },
        })
      },
    })
    await switchResource(wrapper, "teammate-buffs")
    const rule = wrapper.get(".teammate-current-buff .maintenance-rule-card")
    await field(rule, "结算类型").find("select").setValue(["turbulence"])
    const picker = field(rule, "异常类型 / 原异常（留空为全部）").find("select")
    expect(picker.findAll("option").map((item: any) => item.element.value)).toEqual(["frost_frozen", "burn", "custom_ice"])
    expect(picker.element.selectedOptions).toHaveLength(0)
    await picker.setValue(["frost_frozen"])
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    const post = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
    expect(JSON.parse(String(post?.[1]?.body)).buff.effects[0].target).toMatchObject({
      settlementType: "turbulence", anomalyEffects: ["frost_frozen"],
    })
  })

  it("keeps teammate roles grouped and saves only the selected buff", async () => {
    const { wrapper, fetchMock } = await mountView()
    await switchResource(wrapper, "teammate-buffs")
    const profileName = field(wrapper.find(".teammate-profile-layout"), "队友中文名").find("input")
    await profileName.setValue("队友甲改")
    await field(wrapper.find(".teammate-profile-layout"), "属性").find("select").setValue("fire")
    await field(wrapper.find(".teammate-profile-layout"), "特性").find("select").setValue("support")
    const buffName = field(wrapper.find(".teammate-current-buff"), "来源中文名").find("input")
    await buffName.setValue("额外能力")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("队友甲改"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body).toMatchObject({
      teammate: { id: "teammate_a", name: { zhCN: "队友甲改" }, attribute: "fire", specialty: "support" },
      buff: { id: "buff_a", source: { zhCN: "额外能力" } },
      buffOrder: ["buff_a", "buff_b", "buff_c"],
    })
    expect(body.teammate.effects).toBeUndefined()
    expect(body.teammate.buffModifiers).toBeUndefined()
    expect(wrapper.text()).not.toContain("teammate_a")
    expect(wrapper.text()).not.toContain("buff_a")
  })

  it("saves a linked modifier teammate buff whose cross-mechanism target is absent from the request teammate", async () => {
    const robinAgent = structuredClone(agentsJson.agents.find((item: any) => item.id === "robin")!)
    const robinGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "robin")!)
    const { wrapper, fetchMock } = await mountView({ initialTeammates: [robinGroup], extraAgents: [robinAgent] })
    await switchResource(wrapper, "teammate-buffs")
    const beatItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("重音节拍"))
    expect(beatItem).toBeTruthy()
    await beatItem!.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    expect(wrapper.text()).toContain("共享机制预览")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.teammate.buffs).toBeUndefined()
    expect(body.buff).toMatchObject({
      id: "robin.core_guardian_aria_beat",
      mechanismRef: { agentId: "robin", mechanismId: "guardian_aria_beat" },
      effects: [],
      buffModifiers: [],
      modifierIds: { guardian_aria_beat_amplify: "robin_core_guardian_aria_beat_amplify" },
    })
    expect(wrapper.text()).not.toContain("需要修正")
    expect(wrapper.text()).not.toContain("保存失败")
    expect(wrapper.text()).not.toContain("写入结果待核对")
  })

  it("round-trips expanded linked Astra agent and teammate entries without leaking derived copies to disk", async () => {
    const { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } = await import("@core/sharedMechanism.js")
    const rawAstra = structuredClone(agentsJson.agents.find((item: any) => item.id === "yaojiayin")!)
    const expandedAstra = projectAgentSelfMechanismBuffs(structuredClone(rawAstra))
    const rawAstraGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "yaojiayin")!)
    const expandedAstraGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawAstraGroup), [rawAstra])
    const astraSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "yaojiayin")!)

    const { wrapper, fetchMock } = await mountView({
      initialAgent: expandedAstra,
      initialTeammates: [expandedAstraGroup],
      extraAgentSkills: [astraSkills],
      extraDriveDiscSets: structuredClone(driveDiscSetsJson.sets),
    })
    // Agent editor shows read-only linked previews on corePassive, skillBuffs, and cinemaBuffs
    expect(wrapper.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("比例=35")
    expect(wrapper.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("20%")
    expect(wrapper.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("19%")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const agentCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const agentBody = JSON.parse(String(agentCall[1]?.body ?? "{}"))
    expect(agentBody.combatBuffs.corePassive.effects).toEqual([])
    expect(agentBody.combatBuffs.corePassive.buffModifiers).toEqual([])
    expect(agentBody.combatBuffs.skillBuffs[0].effects).toEqual([])
    expect(agentBody.combatBuffs.skillBuffs[0].skillScaling).toBeUndefined()
    const c2Self = agentBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 2)
    expect(c2Self.effects).toEqual([])
    expect(c2Self.buffModifiers).toEqual([])

    // Switch to teammate buffs and save expanded Astra C2 -> stripped cleanly to raw payload
    await switchResource(wrapper, "teammate-buffs")
    const c2TeamItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("影画二"))
    expect(c2TeamItem).toBeTruthy()
    await c2TeamItem!.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    expect(wrapper.text()).toContain("共享机制预览")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    const teamCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")!
    const teamBody = JSON.parse(String(teamCall[1]?.body ?? "{}"))
    expect(teamBody.buff.effects).toEqual([])
    expect(teamBody.buff.buffModifiers).toEqual([])
    expect(teamBody.buff.mechanismRef).toEqual({ agentId: "yaojiayin", mechanismId: "core_andante_c2" })
  })

  async function mountPhase4AFixture(initial: "lucy" | "lucia_elowen" = "lucy") {
    const { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } = await import("@core/sharedMechanism.js")
    const rawLucy = structuredClone(agentsJson.agents.find((item: any) => item.id === "lucy")!)
    const expandedLucy = projectAgentSelfMechanismBuffs(structuredClone(rawLucy))
    const rawLucyGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "lucy")!)
    const expandedLucyGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawLucyGroup), [rawLucy])
    const lucySkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "lucy")!)

    const rawLucia = structuredClone(agentsJson.agents.find((item: any) => item.id === "lucia_elowen")!)
    const expandedLucia = projectAgentSelfMechanismBuffs(structuredClone(rawLucia))
    const rawLuciaGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "lucia_elowen")!)
    const expandedLuciaGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawLuciaGroup), [rawLucia])
    const luciaSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "lucia_elowen")!)

    return mountView({
      initialAgent: initial === "lucia_elowen" ? expandedLucia : expandedLucy,
      extraAgents: [initial === "lucia_elowen" ? expandedLucy : expandedLucia],
      initialTeammates: [expandedLucyGroup, expandedLuciaGroup],
      extraAgentSkills: [lucySkills, luciaSkills],
      extraDriveDiscSets: structuredClone(driveDiscSetsJson.sets),
      expectedText: initial === "lucia_elowen" ? "卢西娅" : "露西",
    })
  }

  it("round-trips expanded 4A Lucy agent entry without derived copies", async () => {
    const { wrapper, fetchMock } = await mountPhase4AFixture("lucy")

    // Save expanded Lucy -> linked skillBuff and cinema4 strip derived rules/modifiers cleanly
    expect(wrapper.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("固定加成=88")
    expect(wrapper.get('[data-testid="linked-self-preview-cinema-4"]').text()).toContain("加油！")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const lucyAgentBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(lucyAgentBody.combatBuffs.skillBuffs[0].effects).toEqual([])
    expect(lucyAgentBody.combatBuffs.skillBuffs[0].skillScaling).toBeUndefined()
    expect(lucyAgentBody.combatBuffs.cinemaBuffs[0].effects).toEqual([])
    expect(lucyAgentBody.combatBuffs.cinemaBuffs[0].buffModifiers).toEqual([])
  })

  it("round-trips expanded 4A Lucia agent entry without derived copies", async () => {
    const { wrapper, fetchMock } = await mountPhase4AFixture("lucia_elowen")

    // Save expanded Lucia -> strips linked corePassive/additional/darkbreaker/C1 while keeping standalone C2/C6
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const luciaPost = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")[0]!
    const luciaAgentBody = JSON.parse(String(luciaPost[1]?.body ?? "{}"))
    expect(luciaAgentBody.combatBuffs.corePassive.effects).toEqual([])
    expect(luciaAgentBody.combatBuffs.additionalAbility.effects).toEqual([])
    expect(luciaAgentBody.combatBuffs.skillBuffs[0].effects).toEqual([])
    expect(luciaAgentBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 1).effects).toEqual([])
    expect(luciaAgentBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 2).effects.length).toBe(2)
  })

  it("round-trips expanded 4A Lucy teammate C4 without derived copies and blocks deleting reverse-referenced cheer_on teammate buff", async () => {
    const { wrapper, fetchMock } = await mountPhase4AFixture()

    // Switch to Teammate Buffs -> Lucy: save expanded C4 cleanly, and deleting reverse-referenced cheer_on is rejected
    await switchResource(wrapper, "teammate-buffs")
    const lucyC4Item = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("影画四"))!
    await lucyC4Item.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const lucyTeamBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(lucyTeamBody.buff.effects).toEqual([])
    expect(lucyTeamBody.buff.buffModifiers).toEqual([])

    // Attempt to delete lucy.ex_special_cheer_on -> rejected with reverse-ref error, buff remains in list
    const lucyCheerItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("强化特殊技"))!
    await lucyCheerItem.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "删除当前 Buff").trigger("click")
    await flushPromises()
    const confirmDeleteBtn = wrapper.findAll("button").filter(b => b.text() === "删除").at(-1)!
    await confirmDeleteBtn.trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("删除失败"))
    expect(wrapper.findAll(".teammate-buff-item").some((item: any) => item.text().includes("强化特殊技"))).toBe(true)
  })

  async function mountPhase4BFixture(initial: "caesar_king" | "pan_yinhu" = "caesar_king") {
    const { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } = await import("@core/sharedMechanism.js")
    const rawSoukaku = structuredClone(agentsJson.agents.find((item: any) => item.id === "soukaku")!)
    const expandedSoukaku = projectAgentSelfMechanismBuffs(structuredClone(rawSoukaku))
    const rawSoukakuGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "soukaku")!)
    const expandedSoukakuGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawSoukakuGroup), [rawSoukaku])
    const soukakuSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "soukaku")!)

    const rawPan = structuredClone(agentsJson.agents.find((item: any) => item.id === "pan_yinhu")!)
    const expandedPan = projectAgentSelfMechanismBuffs(structuredClone(rawPan))
    const rawPanGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "pan_yinhu")!)
    const expandedPanGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawPanGroup), [rawPan])
    const panSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "pan_yinhu")!)

    const rawCaesar = structuredClone(agentsJson.agents.find((item: any) => item.id === "caesar_king")!)
    const expandedCaesar = projectAgentSelfMechanismBuffs(structuredClone(rawCaesar))
    const rawCaesarGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "caesar_king")!)
    const expandedCaesarGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawCaesarGroup), [rawCaesar])
    const caesarSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "caesar_king")!)

    return mountView({
      initialAgent: initial === "pan_yinhu" ? expandedPan : expandedCaesar,
      extraAgents: [initial === "pan_yinhu" ? expandedCaesar : expandedPan, expandedSoukaku],
      initialTeammates: [expandedCaesarGroup, expandedPanGroup, expandedSoukakuGroup],
      extraAgentSkills: [caesarSkills, panSkills, soukakuSkills],
      extraDriveDiscSets: structuredClone(driveDiscSetsJson.sets),
      expectedText: initial === "pan_yinhu" ? "潘引壶" : "凯撒",
    })
  }

  it("round-trips expanded 4B Caesar agent entry preserving modifierIds", async () => {
    const { wrapper, fetchMock } = await mountPhase4BFixture("caesar_king")

    // Save expanded Caesar -> linked core/additional/C1/C2 strip derived arrays, keep modifierIds & inline C6 (5 rules)
    expect(wrapper.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("1000")
    expect(wrapper.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("150%")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const caesarBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(caesarBody.combatBuffs.corePassive.effects).toEqual([])
    expect(caesarBody.combatBuffs.additionalAbility.effects).toEqual([])
    const caesarC2 = caesarBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 2)
    expect(caesarC2.effects).toEqual([])
    expect(caesarC2.buffModifiers).toEqual([])
    expect(caesarC2.modifierIds).toEqual({ radiant_aegis_c2_amplify_modifier: "caesar-c2-amplify-core-atk" })
    expect(caesarBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 6).effects.length).toBe(5)
  })

  it("round-trips expanded 4B Pan Yinhu agent entry without derived copies", async () => {
    const { wrapper, fetchMock } = await mountPhase4BFixture("pan_yinhu")

    // Save expanded Pan Yinhu -> corePassive stays inline empty, linked additional & C1 strip derived arrays
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const panPost = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")[0]!
    const panBody = JSON.parse(String(panPost[1]?.body ?? "{}"))
    expect(panBody.combatBuffs.corePassive.mechanismRef).toBeUndefined()
    expect(panBody.combatBuffs.corePassive.effects).toEqual([])
    expect(panBody.combatBuffs.additionalAbility.effects).toEqual([])
    expect(panBody.combatBuffs.cinemaBuffs[0].effects).toEqual([])
    expect(panBody.combatBuffs.cinemaBuffs[0].buffModifiers).toEqual([])
  })

  it("round-trips expanded 4B Pan Yinhu teammate C6 preserving modifierIds and blocks reverse-referenced teammate deletes", async () => {
    const { wrapper, fetchMock } = await mountPhase4BFixture()

    // Switch to Teammate Buffs -> Pan Yinhu: save expanded C6 preserving modifierIds, and block deleting reverse-referenced core & additional
    await switchResource(wrapper, "teammate-buffs")
    await wrapper.findAll(".record-option").find((item: any) => item.text().includes("潘引壶"))!.trigger("click")
    await flushPromises()
    const panC6Item = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("影画六"))!
    await panC6Item.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
      expect(posts.length).toBe(1)
    })
    await flushPromises()
    const panTeamBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(panTeamBody.buff.effects).toEqual([])
    expect(panTeamBody.buff.buffModifiers).toEqual([])
    expect(panTeamBody.buff.modifierIds).toEqual({ open_meridians_c6_amplify_modifier: "pan_yinhu_cinema_6_amplify_core_sheer_force" })

    // Deleting pan_yinhu.additional_stupefaction_dmg while C1 still references it -> blocked with error and retained
    const panAddItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("额外能力"))!
    await panAddItem.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "删除当前 Buff").trigger("click")
    await flushPromises()
    const confirmDel = wrapper.findAll("button").filter(b => b.text() === "删除").at(-1)!
    await confirmDel.trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("删除失败"))
    expect(wrapper.findAll(".teammate-buff-item").some((item: any) => item.text().includes("额外能力"))).toBe(true)
  })

  it("reorders teammate buffs with buttons and drag while preserving selection and saving the complete order", async () => {
    const { wrapper, fetchMock } = await mountView()
    await switchResource(wrapper, "teammate-buffs")

    const listLabels = () => wrapper.findAll(".teammate-buff-item").map((item: any) => item.find("strong").text())
    expect(listLabels()).toEqual(["核心被动", "额外能力", "影画一"])
    expect(wrapper.find('[aria-label="上移 核心被动"]').attributes("disabled")).toBeDefined()
    expect(wrapper.find('[aria-label="下移 影画一"]').attributes("disabled")).toBeDefined()

    await wrapper.find('[aria-label="下移 核心被动"]').trigger("click")
    expect(listLabels()).toEqual(["额外能力", "核心被动", "影画一"])
    await wrapper.find('[aria-label="上移 影画一"]').trigger("click")
    expect(listLabels()).toEqual(["额外能力", "影画一", "核心被动"])
    expect(wrapper.find(".teammate-buff-item.active strong").text()).toBe("核心被动")
    expect(wrapper.text()).toContain("有未保存修改")

    const dataTransfer = {
      value: "",
      effectAllowed: "",
      dropEffect: "",
      setData(_type: string, value: string) { this.value = value },
      getData() { return this.value },
    }
    const cinemaHandle = wrapper.find('[aria-label="拖拽调整 影画一 顺序"]')
    await cinemaHandle.trigger("dragstart", { dataTransfer })
    const additionalItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("额外能力"))!
    Object.defineProperty(additionalItem.element, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 240, width: 240, x: 0, y: 0, toJSON: () => ({}) }),
    })
    await additionalItem.trigger("dragover", { dataTransfer, clientY: 1 })
    await additionalItem.trigger("drop", { dataTransfer, clientY: 1 })
    expect(listLabels()).toEqual(["影画一", "额外能力", "核心被动"])
    expect(wrapper.find(".teammate-buff-item.active strong").text()).toBe("核心被动")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const calls = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")
    const body = JSON.parse(String(calls.at(-1)?.[1]?.body ?? "{}"))
    expect(body.buffOrder).toEqual(["buff_c", "buff_b", "buff_a"])
    expect(listLabels()).toEqual(["影画一", "额外能力", "核心被动"])
  })

  it("supports deleting a selected teammate buff and the whole teammate group", async () => {
    const first = await mountView()
    await switchResource(first.wrapper, "teammate-buffs")
    await button(first.wrapper, "删除当前 Buff").trigger("click")
    await button(first.wrapper.find(".modal"), "删除").trigger("click")
    await vi.waitFor(() => expect(first.fetchMock).toHaveBeenCalledWith("/api/maintenance/teammate-buffs/teammate_a/buff_a", { method: "DELETE" }))
    first.wrapper.unmount()

    const second = await mountView()
    await switchResource(second.wrapper, "teammate-buffs")
    await button(second.wrapper, "删除角色").trigger("click")
    expect(second.wrapper.find(".modal").text()).toContain("全部 3 个 Buff")
    await button(second.wrapper.find(".modal"), "删除").trigger("click")
    await vi.waitFor(() => expect(second.fetchMock).toHaveBeenCalledWith("/api/maintenance/teammate-buffs/teammate_a", { method: "DELETE" }))
  })

  it.each(["truncated", "disconnected"])("blocks resubmission after a %s create receipt", async failure => {
    const { wrapper, fetchMock } = await mountView()
    await button(wrapper, "新增").trigger("click")
    const modal = wrapper.find(".modal")
    await modal.find("input").setValue("新增角色")
    await button(modal, "创建草稿").trigger("click")
    const original = fetchMock.getMockImplementation()!
    let committed = false
    fetchMock.mockImplementationOnce(async (url, init) => {
      const ok = await original(url, init)
      committed = ok.status === 200
      if (failure === "disconnected") throw new Error("connection lost")
      return new Response("{", { status: 200 })
    })
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    expect(committed).toBe(true)
    expect(button(wrapper, "保存").attributes("disabled")).toBeDefined()
    await button(wrapper, "保存").trigger("click")
    await flushPromises()
    const writes = fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")
    expect(writes).toHaveLength(1)
    expect(wrapper.text()).toContain("写入结果待核对")
    const id = JSON.parse(String(writes[0][1]?.body)).id
    expect(id).toMatch(/^agent_/)
    expect(Object.values(localStorage).some(text => text.includes(id))).toBe(true)
  })

  it("keeps an uncertain write blocked and preserves the edited draft", async () => {
    const { wrapper, fetchMock } = await mountView({ uncertain: true })
    await switchResource(wrapper, "field-buffs")
    const input = wrapper.find(".maintenance-editor input")
    await input.setValue("待核对场地")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("写入结果待核对"))
    expect(button(wrapper, "保存").attributes("disabled")).toBeDefined()
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v4")).toContain("待核对场地")
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1)
  })

  it("rebuilds a stale catalog after reopening without repeating the original save", async () => {
    const options = { initialRefresh: true, expectedText: "运行目录暂未更新" }
    const { wrapper, fetchMock } = await mountView(options)
    expect(wrapper.text()).toContain("运行目录暂未更新")
    options.initialRefresh = false
    await button(wrapper, "重试").trigger("click")
    await vi.waitFor(() => expect(wrapper.find(".record-option").exists()).toBe(true))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url]) => url))
      .toEqual(["/api/maintenance/refresh-catalog"])
  })

  it.each(["保存", "删除"])("retries publication without repeating %s", async action => {
    const options = { refreshRequired: true }
    const { wrapper, fetchMock } = await mountView(options)
    if (action === "保存") {
      await switchResource(wrapper, "field-buffs")
      await button(wrapper, "保存").trigger("click")
    } else {
      await switchResource(wrapper, "teammate-buffs")
      await button(wrapper, "删除角色").trigger("click")
      await button(wrapper.find(".modal"), "删除").trigger("click")
    }
    await vi.waitFor(() => expect(wrapper.text()).toContain(`已${action}，刷新失败`))
    for (let i = 0; i < 2; i++) {
      await button(wrapper, "刷新").trigger("click")
      await flushPromises()
      expect(wrapper.text()).toContain(`已${action}，刷新失败`)
      expect(wrapper.text()).not.toContain("完整目录已刷新")
    }
    options.refreshRequired = false
    await button(wrapper, "刷新").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const calls = fetchMock.mock.calls
    expect(calls.filter(([url]) => url === "/api/maintenance/refresh-catalog")).toHaveLength(3)
    expect(calls.filter(([url, init]) => url !== "/api/maintenance/refresh-catalog" && ["POST", "DELETE"].includes(init?.method ?? ""))).toHaveLength(1)
  })

  it("does not repeat a successful POST when the full catalog refresh fails", async () => {
    const { wrapper, fetchMock } = await mountView({ failCatalogAfterSave: true })
    await switchResource(wrapper, "field-buffs")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("已保存，刷新失败"))
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/field-buffs" && init?.method === "POST")).toHaveLength(1)
    await button(wrapper, "刷新").trigger("click")
    await vi.waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === "/api/maintenance/catalog").length).toBeGreaterThan(2))
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/field-buffs" && init?.method === "POST")).toHaveLength(1)
  })

  it("renders maintenanceWarning in the save hint and preserves it across refresh recovery", async () => {
    const warning = "资料已保存，历史待恢复；无需重复提交。容量超限：agents.json 保存后超过 1 MiB，本地资料已保存，但生产发布单文件校验会失败；请先精简目录再发布。"
    const options = { saveWarning: warning, refreshRequired: true }
    const { wrapper } = await mountView(options)
    await switchResource(wrapper, "field-buffs")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("已保存，刷新失败"))
    expect(wrapper.text()).toContain("资料已保存，历史待恢复；无需重复提交。")
    expect(wrapper.text()).toContain("保存后超过 1 MiB")
    expect(wrapper.text()).toContain("请点击刷新，无需重复提交。")

    options.refreshRequired = false
    await button(wrapper, "刷新").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    expect(wrapper.text()).toContain("资料已保存，历史待恢复；无需重复提交。")
    expect(wrapper.text()).toContain("生产发布单文件校验会失败")
  })

  it("shows capacity maintenanceWarning after a normal save refresh completes", async () => {
    const { wrapper } = await mountView({ saveWarning: "容量提醒：agents.json 保存后已达 1 MiB 上限的 85% 以上，建议控制后续新增内容。" })
    await switchResource(wrapper, "field-buffs")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      const text = wrapper.text()
      expect(text).toContain("完整目录已刷新")
      expect(text).toContain("容量提醒")
      expect(text).toContain("85%")
    })
  })

  it("invalidates the loaded workbench catalog after a successful maintenance save", async () => {
    const { wrapper, catalogStore } = await mountView()
    catalogStore.$patch({
      catalog: { agents: [{ id: "stale_agent" }] },
      meta: { agents: [{ id: "stale_agent" }] },
    })

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    expect(catalogStore.catalog).toBeNull()
    expect(catalogStore.meta).toBeNull()
  })

  it("locks navigation and fields while a save is in flight", async () => {
    const { wrapper, releaseFieldSave } = await mountView({ delayFieldSave: true })
    await switchResource(wrapper, "field-buffs")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("保存中"))
    expect(wrapper.findAll(".maintenance-tabs button").every(item => item.attributes("disabled") !== undefined)).toBe(true)
    expect(wrapper.findAll(".maintenance-field input, .maintenance-field select").every(item => item.attributes("disabled") !== undefined)).toBe(true)
    releaseFieldSave()
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
  })

  it("migrates the v1 JSON draft and keeps route-leave protection", async () => {
    const storedV1 = JSON.stringify({
      resource: "agents", selectedKey: "agent_a", draftText: JSON.stringify({ id: "agent_a", name: { zhCN: "本地草稿角色" } }),
      baselineText: JSON.stringify({ id: "agent_a", name: { zhCN: "角色甲" } }), draftIsNew: false,
      originalIdentity: { id: "agent_a", teammateId: "", maintenanceType: "" },
    })
    localStorage.setItem("zzz_maintenance_vue_draft_v1", storedV1)
    const { wrapper, router } = await mountView()
    expect(wrapper.text()).toContain("已合并最新资料")
    expect(wrapper.text()).toContain("本地草稿角色")
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v4")).not.toBeNull()
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v1")).toBe(storedV1)

    await router.push("/")
    await vi.waitFor(() => expect(wrapper.find(".modal").text()).toContain("离开维护页"))
    expect(router.currentRoute.value.path).toBe("/maintenance")
    await button(wrapper.find(".modal"), "离开").trigger("click")
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/"))
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v1")).toBe(storedV1)
    expect(JSON.parse(localStorage.getItem("zzz_maintenance_agent_draft_v5")!)).toMatchObject({
      version: 5,
      resource: "agents",
      draft: { id: "agent_a", name: { zhCN: "本地草稿角色" } },
    })
  })

  it("migrates v2 drafts without deleting their original localStorage value", async () => {
    const storedV2 = JSON.stringify({
      version: 2,
      resource: "agents",
      selectedKey: "agent_a",
      selectedBuffId: "",
      draft: { id: "agent_a", name: { zhCN: "v2 本地草稿角色" } },
      baselineText: JSON.stringify({ id: "agent_a", name: { zhCN: "角色甲" } }),
      draftIsNew: false,
      originalIdentity: { id: "agent_a", teammateId: "", maintenanceType: "" },
    })
    localStorage.setItem("zzz_maintenance_vue_draft_v2", storedV2)

    const { wrapper } = await mountView()

    expect(wrapper.text()).toContain("已合并最新资料")
    expect(wrapper.text()).toContain("v2 本地草稿角色")
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v4")).not.toBeNull()
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v2")).toBe(storedV2)
  })

  it("shows readable validation errors and does not send invalid data", async () => {
    const { wrapper, fetchMock } = await mountView()
    await switchResource(wrapper, "boss-buffs")
    await button(wrapper, "保存").trigger("click")
    expect(wrapper.text()).toContain("请修正以下内容")
    expect(wrapper.text()).toContain("Boss 图片必填")
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/maintenance/boss-buffs")).toBe(false)
    document.body.appendChild(wrapper.element)
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus")
    await wrapper.findAll(".validation-summary button").find(item => item.text().includes("Boss 图片必填"))!.trigger("click")
    await vi.waitFor(() => expect(focusSpy).toHaveBeenCalled())
    expect(focusSpy.mock.contexts).toContain(field(wrapper, "本地图片路径").find("input").element)
    focusSpy.mockRestore()
    wrapper.element.remove()
  })

  it("validates self-referencing Release targets against the agent roster", async () => {
    const { wrapper, fetchMock } = await mountView({ initialAgent: agentWithSelfReleaseTarget() })
    expect(wrapper.text()).not.toContain("异放角色不存在")
    expect(wrapper.text()).not.toContain("异放方案不存在")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    expect(fetchMock.mock.calls.some(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")).toBe(true)
    expect(wrapper.find(".validation-summary").exists()).toBe(false)
  })

  it("uses the old calculation objectives and keeps custom selectable", async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find(".default-calc-card").exists()).toBe(false)
    expect(wrapper.find(".default-loop-summary").text()).toContain("已配置 1 套管理员默认循环")
    await button(wrapper, "管理默认循环").trigger("click")
    const modeField = field(wrapper.find(".modal"), "计算方式")
    expect(modeField.find("select").element.value).toBe("custom")
    expect(modeField.text()).toContain("自定义")
    expect(modeField.text()).toContain("最大化单个技能伤害")
    expect(modeField.text()).toContain("最大化异常伤害")
  })

  it("keeps skill-group counts managed while saving per-rule coverage defaults", async () => {
    const { wrapper, fetchMock } = await mountView()
    await button(wrapper, "定义技能组").trigger("click")
    const group = wrapper.find(".skill-group-card")
    expect(group.exists()).toBe(true)
    expect(group.text()).not.toContain("默认次数")
    expect(group.text()).not.toContain("最小次数")
    expect(group.text()).not.toContain("最大次数")
    expect(group.text()).not.toContain("步长")

    expect(wrapper.find(".coverage-editor").exists()).toBe(true)
    expect(wrapper.text()).toContain("允许用户调整覆盖率")
    expect(wrapper.text()).toContain("默认覆盖率%")
    await field(wrapper, "默认覆盖率%").find("input").setValue(40)
    expect(wrapper.text()).not.toContain("调整步长")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.skillGroups[0]).toMatchObject({ defaultCount: 1, minCount: 0, step: 1 })
    expect(body.skillGroups[0]).not.toHaveProperty("maxCount")
    expect(body.combatBuffs.corePassive.coverage).toBeUndefined()
    expect(body.combatBuffs.corePassive.effects[0].coverage).toEqual({ default: 0.4, min: 0, max: 1, step: 0.1 })
  })

  it("edits and saves excluded specialty requirements", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    const excludedSpecialty = field(rule, "排除特性").find("select")
    await excludedSpecialty.setValue(["armorer"])
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0].requirement.excludedSpecialties).toEqual(["armorer"])
  })

  it("edits and saves a wearer whitelist without losing it on reload", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    const select = field(rule, "限定角色").find("select")
    const value = select.findAll("option").find(option => option.attributes("value"))!.attributes("value")
    await select.setValue([value])
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    expect(JSON.parse(String(call[1]?.body)).combatBuffs.corePassive.effects[0].requirement.agentIds).toEqual([value])
    expect(field(wrapper.find(".maintenance-rule-card"), "限定角色").find("select").element.selectedOptions[0]?.value).toBe(value)
  })

  it("renders complete cascading selectors when an effect targets a skill", async () => {
    const { wrapper } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await button(rule, "指定角色招式").trigger("click")
    expect(field(rule, "角色").find("select").element.value).toBe("skills_a")
    expect(field(rule, "技能大类").text()).toContain("普通攻击")
    expect(field(rule, "招式").text()).toContain("普通攻击")
    expect(field(rule, "招式").text()).toContain("该角色此大类的全部招式")
    expect(field(rule, "增幅类型").text()).toContain("技能目标伤害加成%")
    expect(field(rule, "增幅类型").text()).toContain("技能倍率加算%")
    expect(field(rule, "增幅类型").text()).toContain("暴击率%")
    expect(field(rule, "增幅类型").text()).toContain("暴击伤害%")
    await field(rule, "招式").find("select").setValue("move")
    expect(field(rule, "倍率行").text()).toContain("伤害倍率")
    expect(rule.find(".skill-target-specific-grid").exists()).toBe(true)
    expect(rule.text()).not.toContain("招式系列")
    expect(rule.text()).not.toContain("既有招式系列")
  })

  it("keeps the complete maintenance stat catalog while hiding the legacy range panel", async () => {
    const { wrapper } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    const statField = field(rule, "增幅类型")
    expect(statField.text()).toContain("火属性伤害暴击伤害%")
    expect(statField.text()).toContain("电属性伤害无视防御率%")
    expect(statField.text()).toContain("风属性贯穿增伤%")
    expect(statField.text()).toContain("冰属性抗性无视%")
    expect(statField.text()).toContain("敌方以太抗性降低%")
    expect(statField.text()).toContain("异常掌控超过 140 时每点转异常精通")
    await statField.find("select").setValue("sheerDmgBonus")
    expect(rule.text()).not.toContain("适用范围")
    expect(rule.text()).not.toContain("伤害类型")
    expect(rule.text()).not.toContain("技能限定")
  })

  it("ignores incompatible v3 drafts without mutating their stored bytes", async () => {
    const storedV3 = JSON.stringify({
      version: 3,
      resource: "agents",
      selectedKey: "agent_a",
      selectedBuffId: "",
      draft: { id: "agent_a", name: { zhCN: "旧缓存角色" } },
      baselineText: "",
      draftIsNew: false,
      originalIdentity: { id: "agent_a", teammateId: "", maintenanceType: "" },
      preservedUnknownField: { source: "pre-update", values: [1, 2, 3] },
    })
    const storedV2 = JSON.stringify({
      version: 2,
      resource: "agents",
      selectedKey: "agent_a",
      selectedBuffId: "",
      draft: { id: "agent_a", name: { zhCN: "不应恢复的旧 v2 草稿" } },
      baselineText: "",
      draftIsNew: false,
      originalIdentity: { id: "agent_a", teammateId: "", maintenanceType: "" },
    })
    localStorage.setItem("zzz_maintenance_vue_draft_v3", storedV3)
    localStorage.setItem("zzz_maintenance_vue_draft_v2", storedV2)

    const { wrapper } = await mountView()

    expect(wrapper.text()).not.toContain("旧缓存角色")
    expect(wrapper.text()).not.toContain("不应恢复的旧 v2 草稿")
    expect(wrapper.text()).not.toContain("已恢复草稿")
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v3")).toBe(storedV3)
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v2")).toBe(storedV2)

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    expect(JSON.parse(localStorage.getItem("zzz_maintenance_vue_draft_v4")!)).toEqual({ version: 4, resolved: true })
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v3")).toBe(storedV3)
    expect(localStorage.getItem("zzz_maintenance_vue_draft_v2")).toBe(storedV2)
  })

  it("separates broad anomaly damage from precise anomaly targeting", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")

    await button(rule, "指定角色招式").trigger("click")
    const skillStatValues = [...field(rule, "增幅类型").find("select").element.options].map(item => item.value)
    expect(skillStatValues).not.toContain("anomalyDamageBonus")

    await button(rule, "异常目标").trigger("click")
    const preciseStat = field(rule, "增幅类型").find("select")
    expect(preciseStat.element.value).toBe("anomalyDamageBonus")
    expect(preciseStat.element.selectedOptions[0]?.textContent).toBe("指定异常增伤%")
    await field(rule, "结算类型").find("select").setValue(["release"])
    await field(rule, "异常类型 / 原异常（留空为全部）").find("select").setValue(["corruption"])

    await button(rule, "常规属性 / 全局效果").trigger("click")
    const broadStat = field(rule, "增幅类型").find("select")
    expect(broadStat.element.value).toBe("anomalyDamageBonus")
    expect(broadStat.element.selectedOptions[0]?.textContent).toBe("属性异常增伤%")
    expect(rule.text()).not.toContain("结算类型")
    expect(rule.text()).not.toContain("异常类型（留空为全部）")
    expect(rule.text()).not.toContain("异常形态（留空为全部）")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0]).toMatchObject({
      stat: "anomalyDamageBonus",
      target: { kind: "default" },
    })
    expect(body.combatBuffs.corePassive.effects[0].target).toEqual({ kind: "default" })
  })

  it("edits and saves a structured anomaly target", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await button(rule, "异常目标").trigger("click")
    expect(field(rule, "结算类型").text()).toContain("属性异常")
    expect(field(rule, "异常类型（留空为全部）").text()).toContain("强击")
    expect(field(rule, "增幅类型").text()).toContain("异常持续时间延长（秒）")

    await field(rule, "结算类型").find("select").setValue(["disorder"])
    await field(rule, "异常类型（留空为全部）").find("select").setValue(["burn_disorder"])
    await field(rule, "增幅类型").find("select").setValue("anomalyDurationBonusSeconds")
    await field(rule, "数值").find("input").setValue(5)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0]).toMatchObject({
      stat: "anomalyDurationBonusSeconds",
      value: 5,
      target: { kind: "anomaly", settlementType: "disorder", anomalyEffects: ["burn_disorder"] },
    })
    expect(body.combatBuffs.corePassive.effects[0].appliesTo).toBeUndefined()
  })

  it("selects, saves, and reloads the maintenance-only initial-Mastery Release conversion", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await button(rule, "异常目标").trigger("click")
    expect(field(rule, "增幅类型").text()).not.toContain("初始异常掌控超过 100 时每点转异常暴击率%")

    await field(rule, "结算类型").find("select").setValue(["release"])
    expect(field(rule, "增幅类型").text()).toContain("初始异常掌控超过 100 时每点转异常暴击率%")
    await field(rule, "异常类型 / 原异常（留空为全部）").find("select").setValue(["corruption"])
    await field(rule, "增幅类型").find("select").setValue("anomalyCritRatePerInitialMasteryAbove100")
    await field(rule, "数值").find("input").setValue(0.5)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0]).toMatchObject({
      stat: "anomalyCritRatePerInitialMasteryAbove100",
      value: 0.5,
      target: { kind: "anomaly", settlementType: "release", anomalyEffects: ["corruption"] },
    })
    await vi.waitFor(() => expect(wrapper.text()).toContain("初始异常掌控超过 100 时每点转异常暴击率%"))
  })

  it("saves an empty concrete-Anomaly selection as a settlement wildcard and resets it when switching", async () => {
    const { wrapper, fetchMock } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await button(rule, "异常目标").trigger("click")

    const concreteEffects = field(rule, "异常类型（留空为全部）").find("select")
    expect(concreteEffects.attributes("data-clearable")).toBe("true")
    expect(concreteEffects.attributes("data-placeholder")).toBe("全部属性异常")
    await concreteEffects.setValue(["assault"])
    await field(rule, "异常形态（留空为全部）").find("select").setValue(["normal"])

    await field(rule, "结算类型").find("select").setValue(["release"])
    expect(rule.text()).not.toContain("异常形态（留空为全部）")
    expect(field(rule, "异常类型 / 原异常（留空为全部）").find("select").attributes("data-placeholder")).toBe("全部异常类型 / 原异常")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.combatBuffs.corePassive.effects[0].target).toEqual({
      kind: "anomaly",
      settlementType: "release",
    })
  })

  it("uses a readable multi-select for general skill types", async () => {
    const { wrapper } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await button(rule, "通用技能大类").trigger("click")
    const skillTypes = field(rule, "技能大类").find("select")
    expect(skillTypes.attributes("multiple")).toBeDefined()
    expect(field(rule, "技能大类").text()).toContain("连携技")
    expect(field(rule, "技能大类").text()).toContain("终结技")
    expect(rule.find('[data-field-key="agentSkillId"]').exists()).toBe(false)
    expect(rule.text()).not.toContain("招式系列")
  })

  it("saves a scope-less drive-disc four-piece skill target and keeps new Buff drafts canonical", async () => {
    const { wrapper, fetchMock } = await mountView()
    await switchResource(wrapper, "drive-disc-sets")
    const subcards = wrapper.findAll(".maintenance-subcard")
    const selfBuffCard = subcards.find(item => item.text().includes("佩戴者效果"))!
    const selfBuffRule = selfBuffCard.find(".maintenance-rule-card")
    await button(selfBuffRule, "通用技能大类").trigger("click")
    await field(selfBuffRule, "技能大类").find("select").setValue(["ultimate"])
    await field(selfBuffRule, "增幅类型").find("select").setValue("dmgBonus")

    const teamBuffCard = subcards.find(item => item.text().includes("团队效果"))!
    await teamBuffCard.find("input[type='checkbox']").setValue(true)
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/drive-disc-sets" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.fourPiece.selfBuff.scope).toBeUndefined()
    expect(body.fourPiece.selfBuff.effects[0]).toMatchObject({
      stat: "dmgBonus",
      target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
    })
    expect(body.fourPiece.teamBuff.scope).toBeUndefined()
    expect(body.fourPiece.teamBuff.appliesToOutOfCombatPanel).toBeUndefined()
  })

  it("shows and preserves mixed skill type and tag targets", async () => {
    const initialSet = structuredClone(makeCatalog().driveDiscSets.sets[0])
    initialSet.fourPiece.selfBuff.effects[0] = {
      id: "mixed-disc-effect",
      type: "fixed",
      stat: "dmgBonus",
      value: 20,
      mode: "flat",
      target: {
        kind: "skill",
        skillTargets: [
          { kind: "skillType", skillType: "basic" },
          { kind: "skillTag", skillTag: "dashAttack" },
        ],
      },
    }
    const { wrapper, fetchMock } = await mountView({ initialDriveDiscSet: initialSet })
    await switchResource(wrapper, "drive-disc-sets")
    const selfBuffCard = wrapper.findAll(".maintenance-subcard").find(item => item.text().includes("佩戴者效果"))!
    const rule = selfBuffCard.find(".maintenance-rule-card")
    expect(rule.text()).toContain("混合技能目标")
    const skillTypes = field(rule, "技能大类").find("select")
    const skillTags = field(rule, "招式标签").find("select")
    expect([...skillTypes.element.selectedOptions].map(option => option.value)).toEqual(["basic"])
    expect([...skillTags.element.selectedOptions].map(option => option.value)).toEqual(["dashAttack"])

    await skillTypes.setValue(["basic", "ultimate"])
    expect([...skillTags.element.selectedOptions].map(option => option.value)).toEqual(["dashAttack"])
    await skillTags.setValue([])
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/drive-disc-sets" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.fourPiece.selfBuff.effects[0].target.skillTargets).toEqual([
      { kind: "skillType", skillType: "basic" },
      { kind: "skillType", skillType: "ultimate" },
    ])
    expect(body.fourPiece.selfBuff.scope).toBeUndefined()
    expect(body.fourPiece.selfBuff.effects[0].appliesTo).toBeUndefined()
  })

  it("preserves multiple sources separately from image provenance", async () => {
    const { wrapper, fetchMock } = await mountView()
    const sourceInputs = wrapper.findAll(".source-list-row input")
    expect(sourceInputs).toHaveLength(2)
    await sourceInputs[1].setValue("https://example.com/agent-secondary-updated")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.sources).toEqual(["https://example.com/agent-primary", "https://example.com/agent-secondary-updated"])
    expect(body.images.source).toBe("")
  })

  it("edits the important substats of the current agent from the drive disc substat pool", async () => {
    const { wrapper } = await mountView()
    const select = field(wrapper, "重要副词条").find("select")
    expect(select.attributes("multiple")).toBeDefined()
    expect([...select.findAll("option")].map((item: any) => item.attributes("value")))
      .toEqual(["hpFlat", "atkFlat", "defFlat", "hpPct", "atkPct", "defPct", "critRate", "critDmg", "anomalyProficiency", "penFlat"])
    const labels = [...select.findAll("option")].map((item: any) => item.text())
    expect(labels).toContain("暴击率%")
    expect(labels).toContain("百分比防御力%")
    expect(labels).toContain("穿透值")
  })

  it("offers panel stats with specialty-specific rupture and armorer values", async () => {
    const { wrapper } = await mountView()
    const values = () => [...field(wrapper, "重要面板属性").find("select").findAll("option")]
      .map((item: any) => item.attributes("value"))

    expect(values()).toEqual([
      "hp", "atk", "def", "critRate", "critDmg", "impact", "anomalyProficiency", "anomalyMastery", "energyRegen", "penFlat", "penRatio", "dmgBonus",
    ])

    await field(wrapper, "特性").find("select").setValue("rupture")
    expect(values()).toContain("sheerForce")
    expect(values()).not.toContain("lacerationDmg")

    await field(wrapper, "特性").find("select").setValue("armorer")
    expect(values()).toContain("lacerationDmg")
    expect(values()).not.toContain("sheerForce")
  })

  it("saves the configured important substats with the agent payload", async () => {
    const { wrapper, fetchMock } = await mountView()
    const select = field(wrapper, "重要副词条").find("select")
    for (const option of [...select.findAll("option")]) {
      const element = option.element as HTMLOptionElement
      element.selected = ["defPct", "critRate", "critDmg", "penFlat"].includes(String(option.attributes("value")))
    }
    await select.trigger("change")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.importantSubStats).toEqual(["defPct", "critRate", "critDmg", "penFlat"])
    expect(body.preferredDriveDiscs.mainStatLimits).toBeTruthy()
  })

  it("reloads incomplete main-stat pools without claiming success and preserves draft, revision and hints", async () => {
    const { wrapper, fetchMock, getAgent, updateCatalog } = await mountView({
      transformCatalog: catalog => { delete catalog.meta.statRules.driveDisc.mainStatPools["4"] },
    })
    const slot4Select = () => field(wrapper, "4 号位主属性").find("select")
    expect(slot4Select().attributes("disabled")).toBeDefined()
    expect(wrapper.find('[data-testid="main-stat-pool-notice"]').exists()).toBe(true)
    expect(slot4Select().findAll("option").length).toBe(0)

    await field(wrapper, "中文名称").find("input").setValue("角色甲目录重试")
    const saveStripBefore = wrapper.find(".maintenance-save-strip").text()
    expect(saveStripBefore).toContain("有未保存修改")

    await button(wrapper, "重新加载").trigger("click")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="main-stat-pool-notice"]').text()).toContain("主属性列表重新加载失败，请稍后再试"))
    expect(wrapper.find(".maintenance-save-strip").text()).toBe(saveStripBefore)
    expect(wrapper.find('[data-testid="main-stat-pool-notice"]').text()).not.toMatch(/statRules|Error|stack/)
    expect(slot4Select().attributes("disabled")).toBeDefined()
    expect(slot4Select().attributes("data-placeholder")).toBe("不限")
    expect((field(wrapper, "中文名称").find("input").element as HTMLInputElement).value).toBe("角色甲目录重试")

    updateCatalog(catalog => { catalog.meta.statRules.driveDisc.mainStatPools["4"] = ["critRate", "penFlat"] })
    expect(slot4Select().findAll("option").map((item: any) => item.attributes("value"))).not.toContain("penFlat")

    await button(wrapper, "重新加载").trigger("click")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="main-stat-pool-notice"]').exists()).toBe(false))
    await flushPromises()
    expect(wrapper.find(".maintenance-save-strip").text()).toBe(saveStripBefore)
    expect((field(wrapper, "中文名称").find("input").element as HTMLInputElement).value).toBe("角色甲目录重试")
    expect(slot4Select().attributes("disabled")).toBeUndefined()

    const slot4Options = slot4Select().findAll("option")
    expect(slot4Options.map((item: any) => item.attributes("value"))).toEqual(["critRate", "penFlat"])
    expect(slot4Options.map((item: any) => item.text())).toEqual(["暴击率", "穿透值"])
    for (const option of slot4Options) {
      const element = option.element as HTMLOptionElement
      element.selected = option.attributes("value") === "penFlat"
    }
    await slot4Select().trigger("change")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.name.zhCN).toBe("角色甲目录重试")
    expect(body.preferredDriveDiscs.mainStatLimits["4"]).toEqual(["penFlat"])
    expect(getAgent().preferredDriveDiscs.mainStatLimits["4"]).toEqual(["penFlat"])
  })

  it("blocks misplaced recommended main stats in draft validation before sending POST", async () => {
    const misplaced = structuredClone(makeCatalog().agents.agents[0])
    misplaced.preferredDriveDiscs = {
      defaultSetIds: [],
      defaultTwoPieceSetIds: [],
      defaultFourPieceBuffRuntimeInputs: {},
      mainStatLimits: { "4": ["penRatio"], "5": [], "6": [] },
    }
    const first = await mountView({ initialAgent: misplaced })
    await button(first.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(first.wrapper.find(".validation-summary").exists()).toBe(true))
    expect(first.wrapper.find(".validation-summary").text()).toContain("不是该号位支持的推荐主词条")
    expect(first.fetchMock.mock.calls.some(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")).toBe(false)
    first.wrapper.unmount()

    const legal = structuredClone(makeCatalog().agents.agents[0])
    legal.preferredDriveDiscs = {
      defaultSetIds: [],
      defaultTwoPieceSetIds: [],
      defaultFourPieceBuffRuntimeInputs: {},
      mainStatLimits: { "4": [], "5": ["penRatio"], "6": [] },
    }
    const second = await mountView({ initialAgent: legal })
    await button(second.wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(second.wrapper.text()).toContain("完整目录已刷新"))
    expect(second.fetchMock.mock.calls.some(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")).toBe(true)
  })

  it("saves the configured important panel stats with the agent payload", async () => {
    const { wrapper, fetchMock } = await mountView()
    const select = field(wrapper, "重要面板属性").find("select")
    for (const option of [...select.findAll("option")]) {
      const element = option.element as HTMLOptionElement
      element.selected = ["atk", "critRate", "critDmg", "penFlat"].includes(String(option.attributes("value")))
    }
    await select.trigger("change")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.importantPanelStats).toEqual(["atk", "critRate", "critDmg", "penFlat"])
  })

  it("keeps a readable target event and normalizes objectives after specialty changes", async () => {
    const { wrapper, fetchMock } = await mountView()
    await button(wrapper, "管理默认循环").trigger("click")
    const modal = wrapper.find(".modal")
    const target = modal.find(".calculation-event-list-item.active")
    expect(target.text()).toContain("终结技：第一式")

    const mode = field(modal, "计算方式").find("select")
    await mode.setValue("single")
    await button(modal, "应用").trigger("click")
    await field(wrapper, "特性").find("select").setValue("rupture")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.defaultCalculationConfig.selectedEventId).toBe("event_b")
    expect(body.defaultCalculationConfig.mode).toBe("sheer")
  })

  it("discards modal edits on cancel and applies them only to the maintenance draft", async () => {
    const { wrapper, fetchMock } = await mountView()
    await button(wrapper, "管理默认循环").trigger("click")
    let modal = wrapper.find(".modal")
    await field(modal, "方案名称").find("input").setValue("取消的名称")
    await button(modal, "取消").trigger("click")

    await button(wrapper, "管理默认循环").trigger("click")
    modal = wrapper.find(".modal")
    expect(field(modal, "方案名称").find("input").element.value).toBe("2影12变2大")
    await field(modal, "方案名称").find("input").setValue("已应用名称")
    await button(modal, "应用").trigger("click")
    expect(wrapper.find(".maintenance-save-strip").text()).toContain("有未保存修改")

    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("完整目录已刷新"))
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")!
    const body = JSON.parse(String(call[1]?.body ?? "{}"))
    expect(body.defaultCalculationConfig.name.zhCN).toBe("已应用名称")
    expect(body.defaultCalculationConfig.selectedEventId).toBe("event_b")
  })

  it("shows complete w-engine and drive-disc buff metadata without internal condition values", async () => {
    const { wrapper } = await mountView()
    await switchResource(wrapper, "w-engines")
    expect(wrapper.text()).toContain("触发条件")
    expect(wrapper.text()).toContain("发动强化特殊技")
    expect(wrapper.text()).toContain("分段效果文案")
    expect(wrapper.text()).toContain("可读效果预览")
    const wEngineRules = wrapper.findAll(".maintenance-rule-card")
    expect(wEngineRules).toHaveLength(2)
    const thresholdRule = wEngineRules[1]
    expect(field(thresholdRule, "激活数值").find("input").element.value).toBe("20")
    expect(field(thresholdRule, "激活层数").find("input").element.value).toBe("2")
    expect(field(thresholdRule, "1-5 级实际值").find("input").element.value).toBe("20/23/26/29/32")
    expect(wrapper.find(".modification-preview-table").text()).toContain("32")
    expect(wrapper.text()).not.toContain("exSpecial")

    await switchResource(wrapper, "drive-disc-sets")
    expect(wrapper.text()).toContain("发动连携技或终结技")
    expect(wrapper.text()).toContain("持续秒数")
    expect(wrapper.findAll(".source-list-row")).toHaveLength(2)
  })

  it("exposes formula result units and readable shared stack groups", async () => {
    const { wrapper } = await mountView()
    const rule = wrapper.find(".maintenance-rule-card")
    await field(rule, "计算类型").find("select").setValue("formula")
    expect(field(rule, "公式结果单位").text()).toContain("百分比数值")
    await field(rule, "来源类型").find("select").setValue("inCombatStat")
    expect(field(rule, "局内来源属性").find("select").element.value).toBe("critRate")
    expect(field(rule, "增幅类型").find("select").attributes("disabled")).toBeUndefined()
    const inCombatStatOptions = field(rule, "增幅类型").findAll("option").map(opt => opt.attributes("value"))
    expect(inCombatStatOptions).toEqual(["atkFlat", "dmgBonus"])
    expect(rule.text()).not.toContain("默认来源数值")
    await button(rule, "添加公式参数").trigger("click")
    let parameterName = field(rule, "参数名").find("input")
    await parameterName.setValue("threshold")
    expect(rule.text()).toContain("参数 threshold 默认值")
    expect(rule.findAll(".maintenance-field").some(item => item.find("span").text().trim() === "threshold 的 R1/R2/R3/R4/R5")).toBe(false)
    await field(rule, "计算类型").find("select").setValue("stacked")
    await field(rule, "共享层数显示名").find("input").setValue("测试共享层数")
    expect(field(rule, "共享层数组").text()).toContain("测试共享层数")
    expect(wrapper.text()).not.toContain("stack_")
  })

  it("edits addValue buff modifiers targeting agent core passive and filters out skill targets with safe roundtrip switching", async () => {
    const { wrapper, fetchMock } = await mountView()
    const cinemaSection = wrapper.findAll("section").find(sec => sec.text().includes("影画 Buff"))!
    expect(cinemaSection).toBeTruthy()
    const addModButton = cinemaSection.findAll("button").find(btn => btn.text().includes("添加修饰"))!
    await addModButton.trigger("click")
    const modCard = cinemaSection.find(".modifier-card")

    // Default multiplyResolvedValue lists both agent Buffs and skill multiplier targets
    const targetBuffSelect = () => field(modCard, "目标 Buff").find("select")
    const targetEffectSelect = () => field(modCard, "目标效果").find("select")
    const opSelect = () => field(modCard, "修饰方式").find("select")
    expect(targetBuffSelect().text()).toContain("角色｜")
    expect(targetBuffSelect().text()).toContain("技能｜")

    // Configure an existing skill-multiplier multiplyResolvedValue (like Claret C1: factor 1.45)
    await targetBuffSelect().setValue("skill:skills_a:basic:move")
    await targetEffectSelect().setValue("hit")
    await field(modCard, "倍率").find("input").setValue("1.45")
    expect(field(modCard, "倍率").find("input").element.value).toBe("1.45")

    // Switch to addValue: other skill options are filtered out, existing skill choice is preserved with explicit warning,
    // saving is blocked (never silently saves invalid skill addValue), and switching back restores factor 1.45 & skill target!
    await opSelect().setValue("addValue")
    expect(field(modCard, "追加数值").find("input").exists()).toBe(true)
    expect(modCard.find(".modifier-invalid-hint").text()).toContain("加算基础数值仅支持修饰 Buff 效果")
    expect(targetBuffSelect().element.value).toBe("skill:skills_a:basic:move")
    expect(targetBuffSelect().text()).toContain("不支持加算")
    expect(targetBuffSelect().text()).not.toContain("终结技：第一式")
    expect(targetEffectSelect().attributes("disabled")).toBeDefined()

    const callsBeforeSave = fetchMock.mock.calls.length
    await button(wrapper, "保存").trigger("click")
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSave)
    expect(wrapper.text()).toContain("不支持技能倍率行")

    // Switching back to multiplyResolvedValue restores original factor 1.45 and skill target intact
    await opSelect().setValue("multiplyResolvedValue")
    expect(modCard.find(".modifier-invalid-hint").exists()).toBe(false)
    expect(targetBuffSelect().element.value).toBe("skill:skills_a:basic:move")
    expect(targetEffectSelect().element.value).toBe("hit")
    expect(field(modCard, "倍率").find("input").element.value).toBe("1.45")

    // Switching back to addValue and choosing a valid Buff target clears warning and allows editing value
    await opSelect().setValue("addValue")
    await targetBuffSelect().setValue("agent:agent_a.corePassive")
    expect(modCard.find(".modifier-invalid-hint").exists()).toBe(false)
    await targetEffectSelect().setValue("core_effect")
    await field(modCard, "追加数值").find("input").setValue("15")
    expect(field(modCard, "追加数值").find("input").element.value).toBe("15")
  })

  it("locks conflict panel actions during unconfirmed write while keeping draft export available", async () => {
    const { wrapper, updateAgent, fetchMock } = await mountView()
    await field(wrapper, "中文名称").find("input").setValue("角色甲本机修改")
    updateAgent(agent => { agent.name.zhCN = "角色甲服务端修改" })
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("资料存在冲突"))
    await button(wrapper, "保留我的修改").trigger("click")
    expect(button(wrapper, "保存").attributes("disabled")).toBeUndefined()

    // Trigger an unconfirmed write (network failure on save)
    const prevImpl = fetchMock.getMockImplementation()
    fetchMock.mockImplementationOnce(async () => { throw new Error("network reset") })
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("写入结果待核对"))
    if (prevImpl) fetchMock.mockImplementation(prevImpl)

    // Conflict actions must all be locked while unconfirmedWrite is active; draft export remains enabled
    expect(button(wrapper, "加载最新资料").attributes("disabled")).toBeDefined()
    expect(button(wrapper, "保留我的修改").attributes("disabled")).toBeDefined()
    expect(button(wrapper, "采用最新资料").attributes("disabled")).toBeDefined()
    expect(button(wrapper, "导出草稿").attributes("disabled")).toBeUndefined()
  })

  it("rebuilds runtime catalog automatically when loadLatestAgent hits catalogRefreshRequired", async () => {
    const { wrapper, updateAgent, fetchMock } = await mountView()
    await field(wrapper, "中文名称").find("input").setValue("角色甲本地改")
    updateAgent(agent => { agent.name.zhCN = "角色甲远端最新" })
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("资料存在冲突"))

    const baseImpl = fetchMock.getMockImplementation()!
    let requireRefresh = true
    let refreshCalls = 0
    fetchMock.mockImplementation(async (input: any, init?: any) => {
      const url = String(input)
      if (url === "/api/maintenance/refresh-catalog" && init?.method === "POST") {
        refreshCalls += 1
        requireRefresh = false
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } })
      }
      if (url === "/api/maintenance/catalog" && requireRefresh) {
        return new Response(JSON.stringify({ ok: true, catalogRefreshRequired: true, data: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      }
      return baseImpl(input, init)
    })

    await button(wrapper, "加载最新资料").trigger("click")
    await vi.waitFor(() => expect(refreshCalls).toBe(1))
    // Discard confirmation opens after fetching latest agent cleanly
    await vi.waitFor(() => expect(wrapper.text()).toContain("放弃未保存修改"))
  })
})


describe("MaintenanceView Phase 4C Qianxia & Youye shared mechanism roundtrip", () => {
  async function mountPhase4CFixture(initial: "youye" | "qianxia" = "youye") {
    const { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } = await import("@core/sharedMechanism.js")
    const rawY = structuredClone(agentsJson.agents.find((item: any) => item.id === "youye")!)
    const expandedY = projectAgentSelfMechanismBuffs(structuredClone(rawY))
    const rawYGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "youye")!)
    const expandedYGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawYGroup), [rawY])
    const ySkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "youye")!)

    const rawQ = structuredClone(agentsJson.agents.find((item: any) => item.id === "qianxia")!)
    const expandedQ = projectAgentSelfMechanismBuffs(structuredClone(rawQ))
    const rawQGroup = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "qianxia")!)
    const expandedQGroup = projectTeammateGroupMechanismBuffs(structuredClone(rawQGroup), [rawQ])
    const qSkills = structuredClone(agentSkillsJson.agentSkills.find((item: any) => item.agentId === "qianxia")!)

    return mountView({
      initialAgent: initial === "qianxia" ? expandedQ : expandedY,
      extraAgents: [initial === "qianxia" ? expandedY : expandedQ],
      initialTeammates: [expandedYGroup, expandedQGroup],
      extraAgentSkills: [ySkills, qSkills],
      extraDriveDiscSets: structuredClone(driveDiscSetsJson.sets),
      expectedText: initial === "qianxia" ? "千夏" : "浮波柚叶",
    })
  }

  it("round-trips expanded 4C Youye agent entry keeping legacy IDs and modifierIds", async () => {
    const { wrapper, fetchMock } = await mountPhase4CFixture("youye")

    expect(wrapper.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("上限=1200")
    expect(wrapper.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("130%")
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST").length).toBe(1)
    })
    await flushPromises()
    const yBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(yBody.combatBuffs.corePassive.effects).toEqual([])
    expect(yBody.combatBuffs.additionalAbility.effects).toEqual([])
    const yC1 = yBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 1)
    expect(yC1.effects).toEqual([])
    expect(yC1.buffModifiers).toEqual([])
    expect(yC1.modifierIds).toEqual({
      c1_amp_anomaly: "youye-c1-amplify-additional-anomaly",
      c1_amp_disorder: "youye-c1-amplify-additional-disorder",
    })
    expect(yBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 4).mechanismRef).toBeUndefined()
  })

  it("round-trips expanded 4C Qianxia agent entry keeping refs and inline C6", async () => {
    const { wrapper, fetchMock } = await mountPhase4CFixture("qianxia")

    // Qianxia linked core/skill/veil/cinema save back with refs; inline C6 stays inline with 2 rules.
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST").length).toBe(1)
    })
    await flushPromises()
    const qBody = JSON.parse(String(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/agents" && init?.method === "POST").at(-1)![1]?.body ?? "{}"))
    expect(qBody.combatBuffs.corePassive.mechanismRef).toEqual({ mechanismId: "angelic_harmony_atk" })
    expect(qBody.combatBuffs.corePassive.effects).toEqual([])
    expect(qBody.combatBuffs.skillBuffs[0].mechanismRef).toEqual({ mechanismId: "ether_veil_atk" })
    expect(qBody.combatBuffs.skillBuffs[0].effects).toEqual([])
    const qC6 = qBody.combatBuffs.cinemaBuffs.find((b: any) => Number(b.cinemaLevel) === 6)
    expect(qC6.mechanismRef).toBeUndefined()
    expect(qC6.effects).toHaveLength(2)
  })

  it("round-trips expanded 4C Youye teammate C1 keeping modifierIds and blocks reverse-referenced teammate deletes with 400", async () => {
    const { wrapper, fetchMock } = await mountPhase4CFixture()

    // Teammate Buffs -> Youye: save expanded C1 with modifierIds; attempt deleting YT_ADD blocked by real reference issues -> 400.
    await switchResource(wrapper, "teammate-buffs")
    await wrapper.findAll(".record-option").find((item: any) => item.text().includes("浮波柚叶"))!.trigger("click")
    await flushPromises()
    const yC1Item = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("影画一"))!
    await yC1Item.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "保存").trigger("click")
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST").length).toBe(1)
    })
    await flushPromises()
    const yTeamBody = JSON.parse(String(fetchMock.mock.calls.find(([url, init]) => url === "/api/maintenance/teammate-buffs" && init?.method === "POST")![1]?.body ?? "{}"))
    expect(yTeamBody.buff.effects).toEqual([])
    expect(yTeamBody.buff.buffModifiers).toEqual([])
    expect(yTeamBody.buff.modifierIds).toEqual({
      c1_amp_anomaly: "youye_cinema1_amplify_additional",
      c1_amp_disorder: "youye_cinema_1_amplify_additional_ability.modify_youye_additional_disorder_damage_bonus",
    })

    const yAddItem = wrapper.findAll(".teammate-buff-item").find((item: any) => item.text().includes("额外能力"))!
    await yAddItem.find("button.teammate-buff-select").trigger("click")
    await flushPromises()
    await button(wrapper, "删除当前 Buff").trigger("click")
    await flushPromises()
    const confirmDel = wrapper.findAll("button").filter(b => b.text() === "删除").at(-1)!
    await confirmDel.trigger("click")
    await vi.waitFor(() => expect(wrapper.text()).toContain("删除失败"))
    expect(wrapper.findAll(".teammate-buff-item").some((item: any) => item.text().includes("额外能力"))).toBe(true)
    const deleteCalls = fetchMock.mock.calls.filter(([url, init]) => String(url).startsWith("/api/maintenance/teammate-buffs/youye/") && init?.method === "DELETE")
    expect(deleteCalls.length).toBe(1)
  })
})
