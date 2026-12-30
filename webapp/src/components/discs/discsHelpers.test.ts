import { describe, expect, it } from "vitest"
import {
  buildLoadoutDiscRows,
  buildLoadoutSetSummary,
  buildRestrictionSummary,
  canonicalPresetAttribute,
  fixedEditorSubStats,
  formattedSubStatValue,
  storedSubStat,
  suggestWarehouseLoadoutName,
  validateDiscDraftObject,
} from "@/components/discs/discsHelpers"

const SUB_STEPS: Record<string, number> = {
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
}

const ALLOWED_KEYS = Object.keys(SUB_STEPS)

const KNOWN_AGENTS = [
  { id: "agent-a", name: { zhCN: "角色甲" } },
  { id: "agent-b", name: { zhCN: "角色乙" } },
]

describe("discsHelpers", () => {
  it("normalizes sub-attributes into the canonical 7 filter attributes", () => {
    expect(canonicalPresetAttribute("frost")).toBe("ice")
    expect(canonicalPresetAttribute("liaoyuan")).toBe("fire")
    expect(canonicalPresetAttribute("xuanmo")).toBe("ether")
    expect(canonicalPresetAttribute("auric_ink")).toBe("ether")
    expect(canonicalPresetAttribute("honed_edge")).toBe("physical")
    expect(canonicalPresetAttribute("lumiflux")).toBe("lumiflux")
    expect(canonicalPresetAttribute("fire")).toBe("fire")
  })

  it("validates S-rank drive disc drafts, duplicate substats, main-stat overlap, and non-integral roll counts", () => {
    expect(validateDiscDraftObject({ rarity: "A", subStats: [] }, ALLOWED_KEYS))
      .toContain("手动编辑仅支持 S 级驱动盘")

    const blankSubStats = fixedEditorSubStats([], SUB_STEPS)
    expect(validateDiscDraftObject({ rarity: "S", mainStat: { stat: "hpFlat" }, subStats: blankSubStats }, ALLOWED_KEYS))
      .toBe("请为四个副词条分别选择属性。")

    const duplicateDraft = {
      rarity: "S",
      mainStat: { stat: "hpFlat" },
      subStats: [
        { stat: "critRate", rolls: 2 },
        { stat: "critRate", rolls: 1 },
        { stat: "atkPct", rolls: 3 },
        { stat: "penFlat", rolls: 1 },
      ],
    }
    expect(validateDiscDraftObject(duplicateDraft, ALLOWED_KEYS)).toBe("同一种副词条不能重复选择。")

    const mainOverlapDraft = {
      rarity: "S",
      mainStat: { stat: "critRate" },
      subStats: [
        { stat: "critRate", rolls: 2 },
        { stat: "critDmg", rolls: 1 },
        { stat: "atkPct", rolls: 3 },
        { stat: "penFlat", rolls: 1 },
      ],
    }
    expect(validateDiscDraftObject(mainOverlapDraft, ALLOWED_KEYS)).toBe("副词条不能与主词条相同。")

    const nonIntegralSubStats = fixedEditorSubStats([
      { stat: "critRate", value: 3.1 },
      { stat: "critDmg", value: 9.6 },
      { stat: "atkPct", value: 6 },
      { stat: "penFlat", value: 9 },
    ], SUB_STEPS)
    expect(validateDiscDraftObject({ rarity: "S", mainStat: { stat: "hpFlat" }, subStats: nonIntegralSubStats }, ALLOWED_KEYS))
      .toContain("无法精确换算为 1～6 个词条")

    const validDraft = {
      rarity: "S",
      mainStat: { stat: "hpFlat" },
      subStats: [
        { stat: "critRate", rolls: 3 },
        { stat: "critDmg", rolls: 4 },
        { stat: "atkPct", rolls: 2 },
        { stat: "penFlat", rolls: 1 },
      ],
    }
    expect(validateDiscDraftObject(validDraft, ALLOWED_KEYS)).toBe("")
    expect(formattedSubStatValue({ stat: "critRate", rolls: 3 }, SUB_STEPS)).toBe("7.2%")
    expect(formattedSubStatValue({ stat: "penFlat", rolls: 2 }, SUB_STEPS)).toBe("18")
    expect(storedSubStat({ stat: "critRate", rolls: 3, value: 0 }, SUB_STEPS)).toEqual({ stat: "critRate", value: 7.2 })
  })

  it("increments warehouse loadout preset names per agent across existing gaps", () => {
    const existing = [
      { name: "角色甲 · 预设 1" },
      { name: "角色甲 · 预设 3" },
      { name: "自定义火套" },
    ]
    expect(suggestWarehouseLoadoutName("agent-a", existing, KNOWN_AGENTS)).toBe("角色甲 · 预设 4")
    expect(suggestWarehouseLoadoutName("agent-b", existing, KNOWN_AGENTS)).toBe("角色乙 · 预设 1")
    expect(suggestWarehouseLoadoutName("", existing, KNOWN_AGENTS)).toBe("通用 · 预设 1")
  })

  it("summarizes disc restrictions and loadout slot/set compositions with owner isolation", () => {
    expect(buildRestrictionSummary({}, KNOWN_AGENTS)).toEqual([])
    expect(buildRestrictionSummary({
      reservedForAgentId: "agent-a",
      excludedForAgentIds: ["agent-b"],
    }, KNOWN_AGENTS, "agent-b")).toEqual([
      "专属：角色甲",
      "排除：角色乙",
      "由角色甲占用",
    ])

    const driveDiscs = [
      { id: "d1", ownerId: "default", partition: 1, setId: "woodpecker", setName: "啄木鸟电音" },
      { id: "d2", ownerId: "default", partition: 2, setId: "woodpecker", setName: "啄木鸟电音" },
      { id: "d3", ownerId: "other-owner", partition: 3, setId: "woodpecker", setName: "啄木鸟电音" },
    ]
    const sets = [{ id: "woodpecker", name: { zhCN: "啄木鸟电音" } }]
    const loadout = { ownerId: "default", driveDiscIdsBySlot: { 1: "d1", 2: "d2", 3: "d3", 4: "missing-4" } }
    const rows = buildLoadoutDiscRows(loadout, driveDiscs, "default")
    expect(rows[0]?.disc?.id).toBe("d1")
    expect(rows[2]?.missingReference).toBe(true)
    expect(rows[3]?.missingReference).toBe(true)
    expect(rows[5]?.missingReference).toBe(false)
    expect(buildLoadoutSetSummary(loadout, driveDiscs, sets, "default")).toEqual([
      { setId: "woodpecker", name: "啄木鸟电音", count: 2 },
    ])
  })
})
