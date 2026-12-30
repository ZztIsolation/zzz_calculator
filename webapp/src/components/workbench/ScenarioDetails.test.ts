import path from "node:path"
import { fileURLToPath } from "node:url"
import { markRaw } from "vue"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import { customPanelValuesFromOutOfCombatPanel } from "@core/customPanel-core.js"
import { useCatalogStore } from "@/stores/catalog"
import { useBuildStore } from "@/stores/build"
import { captureDiscScenario, copyScenarioDraft, evaluateScenario } from "@/stores/scenario"
import { compareScenarios } from "@/utils/scenarioComparison"
import ScenarioDetails from "./ScenarioDetails.vue"

const catalog = markRaw(await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")))
const meta = markRaw(buildMeta(catalog))
const example = catalog.examples.yeShunguang.input

beforeEach(() => {
  setActivePinia(createPinia())
  const store = useCatalogStore()
  store.catalog = catalog
  store.meta = meta
})

describe("ScenarioDetails 主属性变动展示", () => {
  it("展示实际原→目标主属性变动，区分同目标不同原主属性，且不展示同值空替换", async () => {
    const build = useBuildStore()
    build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
    const store = useCatalogStore()
    const baseDisc = await evaluateScenario(captureDiscScenario(build, "default", example.driveDiscs), store)
    if (baseDisc.status !== "ready") throw new Error()
    const basePanel = customPanelValuesFromOutOfCombatPanel(baseDisc.result.outOfCombat.panel)
    basePanel.critRate = 60
    basePanel.atk = 2800

    const makeCustom = (orig4: string, target4?: string) => {
      const draft = copyScenarioDraft(baseDisc)
      draft.source = {
        kind: "customPanel",
        record: {
          panel: { ...basePanel },
          mainStats: { "4": orig4, "5": "physicalDmg", "6": "atkPct" },
          fourPieceSetId: "",
          twoPieceSetId: "",
          fourPieceRuntimeInputs: {},
          lastAnomalySourceSnapshot: null,
        },
      }
      if (target4) draft.mainStatChanges = { "4": target4 }
      return evaluateScenario(draft, store)
    }

    const current = { ownerId: "default", agentId: example.agentId, catalogFingerprint: store.optimizerFingerprint }
    const plain = await makeCustom("critRate")
    const noop = await makeCustom("critRate", "critRate")
    const critToCd = await makeCustom("critRate", "critDmg")
    const atkToCd = await makeCustom("atkPct", "critDmg")

    const mountChanges = (a: typeof plain, b: typeof plain) => {
      const wrapper = mount(ScenarioDetails, {
        props: { comparison: compareScenarios(a, b, current), a, b, events: false, changedOnly: false },
      })
      const node = wrapper.find('[data-testid="scenario-changes"]')
      const text = node.exists() ? node.text() : ""
      wrapper.unmount()
      return text
    }

    expect(mountChanges(plain, noop)).toBe("")
    expect(mountChanges(plain, critToCd)).toContain("4 号位 暴击率 → 暴击伤害")
    expect(mountChanges(critToCd, atkToCd)).toContain("4 号位 （暴击率 → 暴击伤害） → （攻击力% → 暴击伤害）")
    expect(mountChanges(critToCd, plain)).toContain("4 号位 （暴击率 → 暴击伤害） → 原属性")
  })
})
