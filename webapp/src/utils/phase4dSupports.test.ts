import { describe, expect, it, beforeEach } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { buildMeta, calculateInCombatPanel, normalizeCatalog, normalizeCatalogPayload, toWireCatalog } from "@core/calculator-core.js"
import { createCustomPanelCalculator, calculateCustomPanelInCombat } from "@core/customPanel-core.js"
import { sharedMechanismCatalogReferenceIssues, usesSharedMechanism } from "@core/sharedMechanism.js"
import { teammateBuffCandidates } from "@/utils/combatBuffs"
import { shouldAutoSelectTeammateBuff } from "@/utils/teammateBuffPicker"
import { syncEnkaTeammates, type TeammateSources } from "@/utils/enkaTeammates"
import { formatSharedMechanismPreview } from "@/utils/sharedMechanismUi"
import { useBuildStore } from "@/stores/build"
import { readBuildSelectionDocument } from "@runtime/build-storage"
import agentsJson from "../../../data/agents.json"
import combatBuffsJson from "../../../data/combat_buffs.json"
import agentSkillsJson from "../../../data/agent_skills.json"
import wEnginesJson from "../../../data/w_engines.json"
import driveDiscSetsJson from "../../../data/drive_disc_sets.json"
import anomalyEffectsJson from "../../../data/anomaly_effects.json"

const catalog = normalizeCatalogPayload({
  agentsRaw: agentsJson,
  combatBuffsRaw: combatBuffsJson,
  agentSkillsRaw: agentSkillsJson,
  wEnginesRaw: wEnginesJson,
  driveDiscSetsRaw: driveDiscSetsJson,
  anomalyEffectsRaw: anomalyEffectsJson,
})
const browserCatalog = normalizeCatalog(toWireCatalog(catalog))
const meta = buildMeta(browserCatalog)

const K_ADD = "kafka.additional.forgiveness_not_mercy"

function burniceShockInput(activeBuffIds: string[], runtimeInputs: any = {}) {
  return {
    agentId: "burnice_white",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_214",
    driveDiscs: [],
    combatBuffs: { activeBuffIds, runtimeInputs },
    damage: {
      agentLevel: 60,
      events: [
        { id: "sd", kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", elapsedSeconds: 0, count: 1, stunned: false },
        { id: "st", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "shock", elapsedSeconds: 0, count: 1, stunned: false },
        { id: "bd", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", elapsedSeconds: 0, count: 1, stunned: false },
      ],
    },
  }
}

describe("Phase 4D frontend integration on real catalog (picker defaults, store, Enka, browser calc)", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("respects defaultChecked:false on new teammate picks and preserves legacy active selection & manual source declaration across reload", async () => {
    const candidates = teammateBuffCandidates(meta)
    const kafkaCandidates = candidates.filter((b: any) => b.teammateId === "kafka" || b.ownerId === "kafka" || b.id.startsWith("kafka."))
    expect(kafkaCandidates.length).toBe(3)
    for (const buff of kafkaCandidates) {
      if (buff.id === K_ADD) expect(shouldAutoSelectTeammateBuff(buff, ["electric", "support", "anomaly"])).toBe(false)
    }
    expect(shouldAutoSelectTeammateBuff({ id: "fixture_off", defaultChecked: false }, [])).toBe(false)
    expect(shouldAutoSelectTeammateBuff({ id: "fixture_on" }, [])).toBe(true)

    const rawAdd = combatBuffsJson.teammates.find(g => g.id === "kafka")!.buffs.find(b => b.id === K_ADD)!
    expect(shouldAutoSelectTeammateBuff(rawAdd, [])).toBe(false)

    // Simulated new teammate default set excludes K_ADD -> shock from other sources stays 10s.
    const newDefaultIds = candidates
      .filter((b: any) => b.id !== K_ADD && b.id.startsWith("kafka.core"))
      .filter((b: any) => shouldAutoSelectTeammateBuff(b, []))
      .map((b: any) => b.id)
    expect(newDefaultIds).not.toContain(K_ADD)
    expect(calculateInCombatPanel(browserCatalog, burniceShockInput(newDefaultIds)).damage.events.map((e: any) => e.multipliers.remainingSeconds)).toEqual([10, 10, 10])

    // Legacy save with K_ADD already manually selected and no parameters: stays selected and keeps +3s after persist + reopen.
    const buildStore = useBuildStore()
    const legacyIds = [K_ADD, "kafka.core.finale_sonata"]
    buildStore.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds: legacyIds,
      runtimeInputs: {},
      buffPickerState: { origin: "legacyUser", teammateSlots: [{ teammateId: "kafka", cinemaLevel: 1 }, null] },
      combat: { manuallyUncheckedDefaultBuffIds: buildStore.defaultBuffIds(meta) },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
    await buildStore.persist()

    const savedEntry = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any
    setActivePinia(createPinia())
    const reopened = useBuildStore()
    reopened.applyAgentConfig("zhu_yuan", meta, structuredClone(savedEntry))
    expect(reopened.activeBuffIds(meta)).toContain(K_ADD)
    const zyLegacyCalc = calculateInCombatPanel(browserCatalog, {
      ...burniceShockInput([], {}),
      ...reopened.buildInput(browserCatalog, meta, []),
      damage: {
        agentLevel: 60,
        events: burniceShockInput([], {}).damage.events,
      },
    })
    // Directly compute with selected active IDs from reopened store:
    const activeIds = reopened.activeBuffIds(meta)
    const zyLegacyRun = calculateInCombatPanel(browserCatalog, burniceShockInput(activeIds, reopened.runtimeInputs))
    expect(zyLegacyRun.damage.events.map((e: any) => e.multipliers.remainingSeconds)).toEqual([13, 13, 10])
    void zyLegacyCalc

    // Explicit user declaration '格莉丝或未知来源' + explicit rule coverage 0 on a second rule persist through save/reopen.
    reopened.runtimeInputs = {
      ...reopened.runtimeInputs,
      [K_ADD]: {
        parameters: { shockSource: "格莉丝或未知来源" },
        effects: { kafka_additional_shock_duration_disorder: { coverage: 0.5, coverageManual: true } },
      },
    }
    await reopened.persist()
    const savedAfterDecl = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any
    const savedRt = savedAfterDecl.combat?.runtimeInputs ?? savedAfterDecl.runtimeInputs
    expect(savedRt[K_ADD].parameters.shockSource).toBe("格莉丝或未知来源")

    setActivePinia(createPinia())
    const reopened2 = useBuildStore()
    reopened2.applyAgentConfig("zhu_yuan", meta, structuredClone(savedAfterDecl))
    expect(reopened2.activeBuffIds(meta)).toContain(K_ADD)
    expect(reopened2.buildInput(browserCatalog, meta, []).combatBuffs.runtimeInputs[K_ADD].parameters.shockSource).toBe("格莉丝或未知来源")
    expect(calculateInCombatPanel(browserCatalog, burniceShockInput(reopened2.activeBuffIds(meta), reopened2.runtimeInputs)).damage.events.map((e: any) => e.multipliers.remainingSeconds)).toEqual([10, 10, 10])
  })

  it("syncs linked 4D teammate IDs via Enka without auto-selecting additional ability and projects valid browser catalog links", () => {
    const importedSources: TeammateSources = {
      ownerId: "p4d-owner",
      uid: "11223344",
      history: {
        kafka: {
          agentId: "kafka", agentName: "卡芙卡", uid: "11223344", completeness: "full",
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 1, wEngine: null, selectedLoadoutId: "" },
        },
        nicole: {
          agentId: "nicole", agentName: "妮可", uid: "11223344", completeness: "full",
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 6, wEngine: null, selectedLoadoutId: "" },
        },
      },
      configs: {},
      loadouts: [],
      discs: [],
    }
    const { payload } = syncEnkaTeammates({ selectedBuffIds: [], addedBuffs: [], runtimeInputs: {}, buffPickerState: { origin: "adminDefault", teammateSlots: [{ teammateId: "kafka", cinemaLevel: 1 }, { teammateId: "nicole", cinemaLevel: 6 }] } }, importedSources, meta, "zhu_yuan", { kind: "resync" })
    expect(payload.selectedBuffIds).toContain("kafka.core.finale_sonata")
    expect(payload.selectedBuffIds).not.toContain(K_ADD)
    expect(payload.selectedBuffIds).toContain("nicole.core_def_reduction")

    const allCandidateIds = teammateBuffCandidates(meta).map((b: any) => b.id)
    for (const id of [
      "rina.core_pen_ratio", "rina.additional_electric_damage", "rina.cinema_1.core_pen_ratio_amplify", "rina.cinema_6.electric_damage_bonus", "rina.potential.perfect_service",
      "kafka.core.finale_sonata", K_ADD, "kafka.cinema_1.disorder_damage",
      "nicole.core_def_reduction", "nicole.additional_ether_damage", "nicole.cinema_6.energy_field_crit_rate",
    ]) {
      expect(allCandidateIds).toContain(id)
    }

    // Browser-normalized catalog executes linked buffs, no double dip, and Rina pen coverage sync works identically.
    for (const [cov, expectedAtkDelta, expectedDefDelta] of [[0, 307.2, 249.6], [0.5, 313.6, 254.8], [1, 320, 260]] as const) {
      const r = calculateInCombatPanel(browserCatalog, {
        agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 6, wEngineId: "zzz_wiki_218", driveDiscs: [],
        combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: cov } } } } },
        damage: { agentLevel: 60, events: [] },
      })
      expect(r.inCombat.panel.atk - r.outOfCombat.panel.atk).toBeCloseTo(expectedAtkDelta, 6)
      expect(r.inCombat.panel.def - r.outOfCombat.panel.def).toBeCloseTo(expectedDefDelta, 6)

      // Custom panel path with same pen ratio (storedPercent 38.4) reads identical effective pen bonus.
      const cc = createCustomPanelCalculator(browserCatalog, {
        agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 6, wEngineId: "zzz_wiki_218",
        customPanel: {
          hp: 8609, atk: 1401, def: 600, critRate: 5, critDmg: 50, impact: 83, anomalyProficiency: 92, anomalyMastery: 93, penRatio: 38.4, energyRegen: 1.2, penFlat: 0,
        },
        combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: cov } } } } },
        damage: { agentLevel: 60, events: [{ id: "u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "rina", categoryId: "chain", moveId: "ultimate_queens_attendants", rowId: "damage" } }] },
      })
      const full = cc.calculate({ round: false })
      const off = createCustomPanelCalculator(browserCatalog, {
        agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 6, wEngineId: "zzz_wiki_218",
        customPanel: { hp: 8609, atk: 1401, def: 600, critRate: 5, critDmg: 50, impact: 83, anomalyProficiency: 92, anomalyMastery: 93, penRatio: 38.4, energyRegen: 1.2, penFlat: 0 },
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: { agentLevel: 60, events: [] },
      }).calculate({ round: false })
      expect(full.inCombat.panel.atk - off.inCombat.panel.atk).toBeCloseTo(expectedAtkDelta, 4)
      expect(cc.scoreWithDelta(null).finalDamage).toBeCloseTo(full.damage.totalFinalDamage, 4)
      expect(calculateCustomPanelInCombat(browserCatalog, {
        agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 6, wEngineId: "zzz_wiki_218",
        customPanel: { hp: 8609, atk: 1401, def: 600, critRate: 5, critDmg: 50, impact: 83, anomalyProficiency: 92, anomalyMastery: 93, penRatio: 38.4, energyRegen: 1.2, penFlat: 0 },
        combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: cov } } } } },
        damage: { agentLevel: 60, events: [{ id: "u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "rina", categoryId: "chain", moveId: "ultimate_queens_attendants", rowId: "damage" } }] },
      }, { round: false }).damage.totalFinalDamage).toBeCloseTo(full.damage.totalFinalDamage, 4)
    }

    // Raw catalog links + maintenance previews (Chinese, non-empty, no duplicated formulas on raw linked consumers).
    expect(sharedMechanismCatalogReferenceIssues(agentsJson.agents, combatBuffsJson.teammates)).toEqual([])
    const rawRina = agentsJson.agents.find(a => a.id === "rina")!
    const rawNicole = agentsJson.agents.find(a => a.id === "nicole")!
    const rawKafka = agentsJson.agents.find(a => a.id === "kafka")!
    for (const b of [rawRina.combatBuffs.additionalAbility, rawNicole.combatBuffs.corePassive, rawKafka.combatBuffs.cinemaBuffs[0]]) {
      expect(usesSharedMechanism(b)).toBe(true)
      expect(b.effects).toEqual([])
    }
    const projNicole = browserCatalog.agents.find((a: any) => a.id === "nicole") ?? (browserCatalog.agentsMap?.get("nicole"))
    if (projNicole) {
      const preview = formatSharedMechanismPreview(projNicole.combatBuffs.additionalAbility, { side: "self", meta })
      expect(preview.lines.length).toBeGreaterThan(0)
    }
  })
})
