import { describe, expect, it } from "vitest"
import { resolveSharedMechanismRuntimeInputs as resolveRuntime } from "@/calculation/sharedMechanismRuntime"
import {
  formatSharedMechanismPreview,
  formatSharedModifierText,
  inspectFollowBuffCoverageStatus,
  isCoreSharedMechanismRuntimeMigrationAvailable,
  resolveSharedMechanismRuntimeInputs,
  sharedParameterLabel,
} from "@/utils/sharedMechanismUi"

function makeAstraTeammateBuffs() {
  return [
    {
      id: "yaojiayin.core_andante_atk",
      sourceType: "teammate",
      ownerId: "yaojiayin",
      ownerName: { zhCN: "耀嘉音" },
      source: { zhCN: "核心被动" },
      effects: [
        {
          id: "yaojiayin_core_andante_atk_flat",
          type: "formula",
          stat: "atkFlat",
          mode: "flat",
          target: { kind: "default" },
          source: {
            variable: "x",
            label: { zhCN: "耀嘉音初始攻击力" },
            defaultValue: 3429,
            min: 0,
            max: 5000,
            step: 100,
          },
          formula: {
            expression: "clamp(x * rate / 100, 0, cap)",
            valueUnit: "storedValue",
            parameters: { rate: 35, cap: 1200 },
          },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "yaojiayin.cinema_2.core_andante_atk_bonus",
      sourceType: "teammate",
      ownerId: "yaojiayin",
      ownerName: { zhCN: "耀嘉音" },
      source: { zhCN: "影画二" },
      effects: [],
      buffModifiers: [
        {
          id: "yaojiayin_c2_andante_params",
          operation: "addFormulaParameters",
          parameterDeltas: { rate: 19, cap: 400 },
          targetBuffIds: ["yaojiayin.core_andante_atk"],
          targetEffectIds: ["yaojiayin_core_andante_atk_flat"],
          legacyEffectId: "yaojiayin-cinema-2-core-atk-delta",
          legacyTeamEffectId: "yaojiayin_cinema_2_core_atk_delta",
          label: { zhCN: "核心被动加攻比例 +19%，上限 +400" },
        },
      ],
    },
  ]
}

describe("sharedMechanismUi runtime migration and conflict reporting", () => {
  it("delegates to core normalizeSharedMechanismRuntimeInputs without mutating original archive", () => {
    expect(isCoreSharedMechanismRuntimeMigrationAvailable()).toBe(true)
    const buffs = makeAstraTeammateBuffs()
    const rawArchive = {
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        effects: {
          yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2963, coverage: 0.5 },
        },
      },
    }
    const snapshot = JSON.stringify(rawArchive)

    const resolved = resolveSharedMechanismRuntimeInputs(rawArchive, buffs, {
      activeBuffIds: ["yaojiayin.core_andante_atk", "yaojiayin.cinema_2.core_andante_atk_bonus"],
    })

    expect(resolved.usedCoreNormalizer).toBe(true)
    expect(resolved.conflicts).toEqual([])
    expect(resolved.runtimeInputs["yaojiayin.core_andante_atk"]?.effects?.yaojiayin_core_andante_atk_flat?.sourceValue).toBe(2963)
    // Legacy C2 coverage must never bleed onto core coverage
    expect(resolved.runtimeInputs["yaojiayin.core_andante_atk"]?.effects?.yaojiayin_core_andante_atk_flat?.coverage).toBeUndefined()
    expect(JSON.stringify(rawArchive)).toBe(snapshot)
  })

  it("preserves explicit 0 on core and reports conflict without modifying archive", () => {
    const buffs = makeAstraTeammateBuffs()
    const rawArchive = {
      "yaojiayin.core_andante_atk": {
        effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 0, coverage: 1 } },
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2963, coverage: 0.5 } },
      },
    }
    const snapshot = JSON.stringify(rawArchive)

    const resolved = resolveSharedMechanismRuntimeInputs(rawArchive, buffs, {
      activeBuffIds: ["yaojiayin.core_andante_atk", "yaojiayin.cinema_2.core_andante_atk_bonus"],
    })

    expect(resolved.runtimeInputs["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(0)
    expect(resolved.conflicts).toHaveLength(1)
    expect(resolved.conflicts[0]).toMatchObject({
      adoptedSource: "target",
      adoptedValue: 0,
      preservedValue: 2963,
    })
    expect(resolved.conflicts[0].message).toContain("0")
    expect(resolved.conflicts[0].message).toContain("2963")
    expect(resolved.conflicts[0].message).not.toContain("yaojiayin_core_andante_atk_flat")
    const calculation = resolveRuntime(rawArchive, buffs)
    const { targetBuffName, modifierBuffName, message, ...decision } = resolved.conflicts[0]
    expect(calculation.conflicts).toEqual([decision])
    expect(calculation.runtimeInputs).toEqual(resolved.runtimeInputs)
    expect(message).toContain(targetBuffName)
    expect(message).toContain(modifierBuffName)
    expect(JSON.stringify(rawArchive)).toBe(snapshot)
  })

  it("handles dual inputs 3429/2963 in both orders and respects manual source markers", () => {
    const buffs = makeAstraTeammateBuffs()

    // Order 1: core=2963 (explicit non-default), legacy C2=3429 -> core wins with conflict notice
    const orderCore2963 = {
      "yaojiayin.core_andante_atk": {
        effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2963, coverage: 1 } },
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 3429, coverage: 1 } },
      },
    }
    const res1 = resolveSharedMechanismRuntimeInputs(orderCore2963, buffs)
    expect(res1.runtimeInputs["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2963)
    expect(res1.conflicts).toHaveLength(1)
    expect(res1.conflicts[0]).toMatchObject({ adoptedSource: "target", adoptedValue: 2963, preservedValue: 3429 })

    // Order 2a: core=3429 WITH manual marker, legacy C2=2963 -> core wins with conflict notice
    const orderCore3429Manual = {
      "yaojiayin.core_andante_atk": {
        effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 3429, coverage: 1 } },
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2963, coverage: 1 } },
      },
    }
    const res2a = resolveSharedMechanismRuntimeInputs(orderCore3429Manual, buffs, {
      buffPickerState: {
        teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null],
        manualKeys: ["runtime:yaojiayin.core_andante_atk"],
      },
    })
    expect(res2a.runtimeInputs["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(3429)
    expect(res2a.conflicts).toHaveLength(1)
    expect(res2a.conflicts[0]).toMatchObject({ adoptedSource: "target", adoptedValue: 3429, preservedValue: 2963, reason: "manualMarker" })

    // Order 2b: core=3429 WITHOUT manual marker (matches defaultValue), legacy C2=2963 -> legacy backfills with conflict notice
    const res2b = resolveSharedMechanismRuntimeInputs(orderCore3429Manual, buffs)
    expect(res2b.runtimeInputs["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2963)
    expect(res2b.conflicts).toHaveLength(1)
    expect(res2b.conflicts[0]).toMatchObject({ adoptedSource: "legacy", adoptedValue: 2963, preservedValue: 3429 })

    // Order 3: core=2800 (non-manual), legacy C2=2963 (manual marker) -> respects legacy manual marker
    const orderLegacyManual = {
      "yaojiayin.core_andante_atk": {
        effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2800, coverage: 1 } },
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2963, coverage: 1 } },
      },
    }
    const res3 = resolveSharedMechanismRuntimeInputs(orderLegacyManual, buffs, {
      buffPickerState: {
        teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null],
        manualKeys: ["runtime:yaojiayin.cinema_2.core_andante_atk_bonus"],
      },
    })
    expect(res3.runtimeInputs["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2963)
    expect(res3.conflicts).toHaveLength(1)
    expect(res3.conflicts[0]).toMatchObject({ adoptedSource: "legacy", adoptedValue: 2963, preservedValue: 2800, reason: "manualMarker" })
  })

  it("formats addFormulaParameters and followBuffCoverage modifiers and parameter labels in Chinese", () => {
    expect(sharedParameterLabel("bonus")).toBe("固定加成")
    expect(sharedParameterLabel("penBonus")).toBe("潜能穿透增量")
    expect(formatSharedModifierText({
      operation: "addFormulaParameters",
      parameterDeltas: { rate: 19, cap: 400 },
    })).toBe("叠加公式参数：比例 +19，上限 +400")

    expect(formatSharedModifierText({
      operation: "followBuffCoverage",
      targetBuffIds: ["lucy.ex_special_cheer_on"],
      targetEffectIds: ["lucy_ex_special_cheer_on_atk"],
    })).toBe("覆盖率随目标状态折算")

    expect(formatSharedModifierText({
      operation: "followBuffCoverage",
      label: { zhCN: "处于[加油！]状态下才生效，覆盖率随[加油！]折算一次" },
    })).toBe("处于[加油！]状态下才生效，覆盖率随[加油！]折算一次")

    const preview = formatSharedMechanismPreview(makeAstraTeammateBuffs()[1], { side: "team" })
    expect(preview.lines).toEqual([])
    expect(preview.modifiers).toEqual(["核心被动加攻比例 +19%，上限 +400"])
  })

  it("inspects followBuffCoverage status via core without mutating runtimeInputs", () => {
    const cheerOn = {
      id: "lucy.ex_special_cheer_on",
      ownerName: { zhCN: "露西" },
      source: { zhCN: "强化特殊技" },
      effects: [{
        id: "lucy_ex_special_cheer_on_atk",
        type: "fixed",
        stat: "atkFlat",
        value: 600,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      }],
      buffModifiers: [],
    }
    const c4 = {
      id: "lucy.cinema_4.cheer_on_crit_dmg",
      ownerName: { zhCN: "露西" },
      source: { zhCN: "影画四" },
      effects: [{
        id: "lucy_cinema_4_crit_dmg",
        type: "fixed",
        stat: "critDmg",
        value: 10,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      }],
      buffModifiers: [{
        id: "cheer_on_crit_dmg_follow",
        operation: "followBuffCoverage",
        targetBuffIds: ["lucy.ex_special_cheer_on"],
        targetEffectIds: ["lucy_ex_special_cheer_on_atk"],
        label: { zhCN: "处于[加油！]状态下才生效，覆盖率随[加油！]折算一次" },
      }],
    }
    const candidates = [cheerOn, c4]

    // Both active at 100% -> null (no extra status noise)
    expect(inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {},
    })).toBeNull()

    // Target unchecked -> inactive notice with targetBuffId
    const rawInputs = {
      [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 1 } } },
    }
    const snapshot = JSON.stringify(rawInputs)
    const missing = inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [c4.id],
      candidateBuffs: candidates,
      runtimeInputs: rawInputs,
    })
    expect(missing).toMatchObject({
      targetBuffId: cheerOn.id,
      targetName: "强化特殊技",
      targetActive: false,
      effectiveCoverage: 0,
      effectivePercent: 0,
      inactive: true,
    })
    expect(missing?.message).toContain("未启用")
    expect(JSON.stringify(rawInputs)).toBe(snapshot)

    // Target 50% + C4 100% -> effective 50%
    const half = inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [cheerOn.id]: { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0.5 } } },
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 1 } } },
      },
    })
    expect(half).toMatchObject({ targetActive: true, effectiveCoverage: 0.5, effectivePercent: 50, inactive: false })
    expect(half?.message).toContain("50%")

    // Target 50% + C4 50% -> effective 25%
    const quarter = inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [cheerOn.id]: { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0.5 } } },
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 0.5 } } },
      },
    })
    expect(quarter).toMatchObject({ targetActive: true, effectiveCoverage: 0.25, effectivePercent: 25, inactive: false })
    expect(quarter?.message).toContain("25%")

    // Target 0% -> inactive 0%
    const zeroTarget = inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [cheerOn.id]: { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0 } } },
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 1 } } },
      },
    })
    expect(zeroTarget).toMatchObject({ targetActive: true, effectiveCoverage: 0, inactive: true })
    expect(zeroTarget?.message).toContain("0%")

    // Own C4 coverage explicitly 0% while target is inactive -> null (respects user explicit 0)
    expect(inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 0 } } },
      },
    })).toBeNull()

    // Own coverage explicitly 0% while target is active (>0%): non-intrusive reminder preserving manual 0
    const manualZeroWithActiveTarget = inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [cheerOn.id]: { effects: { lucy_ex_special_cheer_on_atk: { coverage: 1 } } },
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 0 } } },
      },
    })
    expect(manualZeroWithActiveTarget).toMatchObject({
      targetBuffId: cheerOn.id,
      targetActive: true,
      ownCoverage: 0,
      effectiveCoverage: 0,
      effectivePercent: 0,
      inactive: true,
      reduced: false,
    })
    expect(manualZeroWithActiveTarget?.message).toContain("0%")
    expect(manualZeroWithActiveTarget?.message).toContain("保留手动设置")

    // Own coverage 0% while target coverage is also 0% -> null
    expect(inspectFollowBuffCoverageStatus(c4, {
      activeBuffIds: [cheerOn.id, c4.id],
      candidateBuffs: candidates,
      runtimeInputs: {
        [cheerOn.id]: { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0 } } },
        [c4.id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 0 } } },
      },
    })).toBeNull()
  })
})
