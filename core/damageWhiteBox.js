// Shared presentation helpers and source breakdown metadata for damage white-box rows.
import { GUARANTEED_CRIT_MODIFIER_KIND } from "./guaranteedCrit.js"
import { FALLBACK_LABELS, PERCENT_KEYS } from "./shared-combat.js"

export function imbuementWhiteBoxRow(multiplier = 1) {
    return {
        label: "浸染乘区",
        formula: `1 + 浸染增伤 ${formatDamagePercent(multiplier - 1)}（已折算覆盖率，同类取最高）`,
        value: multiplier,
        displayValue: formatDamageNumber(multiplier, 4),
    }
}

export function finalDamageWhiteBoxRow(multiplier = 1) {
    return {
        label: "最终伤害乘区",
        formula: `1 + 最终伤害提升 ${formatDamagePercent(multiplier - 1)}`,
        value: multiplier,
        displayValue: formatDamageNumber(multiplier, 4),
    }
}

export function formatDamageNumber(value, digits = 3) {
    const number = Number(value)
    if (!Number.isFinite(number)) {
        return "-"
    }

    if (Number.isInteger(number)) {
        return String(number)
    }

    return String(Number(number.toFixed(digits)))
}

export function formatDamagePercent(value, digits = 1) {
    return `${formatDamageNumber(Number(value ?? 0) * 100, digits)}%`
}

export function defenseWhiteBoxRow(targetBreakdown = {}) {
    const formulaLines = [
        `减防后防御（减防/无视防御）= ${formatDamageNumber(targetBreakdown.targetDefense)} × (1 - ${formatDamagePercent(targetBreakdown.enemyDefReduction)}) - ${formatDamageNumber(targetBreakdown.enemyDefFlatReduction)}`,
        `有效防御（穿透率）= ${formatDamageNumber(targetBreakdown.targetDefenseAfterReduction)} × (1 - ${formatDamagePercent(targetBreakdown.penRatio)}) - ${formatDamageNumber(targetBreakdown.penFlat)}（穿透率合计 ${formatDamagePercent(targetBreakdown.penRatio)} = 面板穿透率 ${formatDamagePercent(targetBreakdown.panelPenRatio)} + 技能目标穿透率 ${formatDamagePercent(targetBreakdown.targetedPenRatio)}）`,
        `防御乘区 = ${formatDamageNumber(targetBreakdown.levelCoefficient)} / (${formatDamageNumber(targetBreakdown.levelCoefficient)} + ${formatDamageNumber(targetBreakdown.effectiveDefense)})`,
    ]
    return {
        label: "防御乘区",
        formula: formulaLines.join("\n"),
        formulaLines,
        value: targetBreakdown.defenseMultiplier,
        displayValue: formatDamageNumber(targetBreakdown.defenseMultiplier, 4),
    }
}

export function resistanceWhiteBoxRow({ targetBreakdown = {}, damageElementText = "" } = {}) {
    return {
        label: "抗性乘区",
        formula: targetBreakdown.resistanceFixedOne
            ? "流明直伤不使用抗性，抗性乘区固定为 1"
            : `clamp(1 - (${damageElementText}抗性 ${formatDamagePercent(targetBreakdown.targetResistance)} - 减抗 ${formatDamagePercent(targetBreakdown.enemyResReduction)} - 抗性无视 ${formatDamagePercent(targetBreakdown.resIgnore)}), 0.01, 2)`,
        value: targetBreakdown.resistanceMultiplier,
        displayValue: targetBreakdown.resistanceFixedOne
            ? "1"
            : formatDamageNumber(targetBreakdown.resistanceMultiplier, 4),
    }
}

export function stunWhiteBoxRow(targetBreakdown = {}) {
    const bonus = Number(targetBreakdown.stunDmgMultiplierBonus ?? 0)
    const alwaysBonus = Number(targetBreakdown.stunDmgMultiplierBonusAlways ?? 0)
    const alwaysBonusCap = Number(targetBreakdown.stunDmgMultiplierBonusCapAlways ?? 0)
    const alwaysBonusFloor = Number(targetBreakdown.stunDmgMultiplierBonusFloorAlways ?? 0)
    const bonusText = [
        bonus ? `失衡易伤倍率加算 ${formatDamagePercent(bonus)}` : "",
        alwaysBonus ? `失衡易伤倍率加算（未失衡生效） ${formatDamagePercent(alwaysBonus)}` : "",
    ].filter(Boolean).join(" + ")
    return {
        label: "失衡乘区",
        formula: alwaysBonusCap > 0
            ? alwaysBonusFloor > 0
                ? `捕获失衡倍率 ${formatDamagePercent(targetBreakdown.capturedStunMultiplier)}，先按紊乱特殊失衡易伤保底 ${formatDamagePercent(1 + alwaysBonusFloor)}（取较大值），再受帷幕易伤加成上限 ${formatDamagePercent(alwaysBonusCap)} 封顶，最终倍率不超过 ${formatDamagePercent(1 + alwaysBonusCap)}`
                : `捕获失衡倍率 ${formatDamagePercent(targetBreakdown.capturedStunMultiplier)}，帷幕易伤加成上限 ${formatDamagePercent(alwaysBonusCap)}，最终倍率不超过 ${formatDamagePercent(1 + alwaysBonusCap)}`
            : targetBreakdown.stunned
                ? `Boss 已失衡，使用失衡倍率 ${formatDamagePercent(targetBreakdown.stunMultiplier)}${bonusText ? ` + ${bonusText}` : ""}${alwaysBonusFloor > 0 ? `，紊乱特殊失衡易伤保底 ${formatDamagePercent(1 + alwaysBonusFloor)}（取较大值）` : ""}`
                : `Boss 未失衡，配置倍率 ${formatDamagePercent(targetBreakdown.stunMultiplier)} 不生效${alwaysBonus ? ` + 失衡易伤倍率加算（未失衡生效） ${formatDamagePercent(alwaysBonus)}` : ""}${alwaysBonusFloor > 0 ? ` + 紊乱特殊失衡易伤加成 ${formatDamagePercent(alwaysBonusFloor)}` : ""}`,
        value: targetBreakdown.activeStunMultiplier,
        displayValue: formatDamageNumber(targetBreakdown.activeStunMultiplier, 4),
    }
}

export const WHITE_BOX_ROW_GROUPS = Object.freeze({
    basis: "基础",
    skill: "技能",
    crit: "暴击/专属",
    bonus: "增伤",
    target: "目标",
    extra: "附加",
    result: "结果",
})

export const WHITE_BOX_ROW_META = Object.freeze({
    "局内攻击力": { key: "basis.atk", group: "basis", summary: true, panelStats: ["atk"] },
    "局内防御力": { key: "basis.def", group: "basis", summary: true, panelStats: ["def"] },
    "局内异常精通": { key: "basis.anomalyProficiency", group: "basis", summary: true, panelStats: ["anomalyProficiency"] },
    // 局内贯穿力是派生的汇总值，不挂面板来源；分项来源由“贯穿力换算”承载，避免把派生值标成残差。
    "局内贯穿力": { key: "basis.sheerForce", group: "basis", summary: true },
    "贯穿力换算": { key: "basis.sheerForceBreakdown", group: "basis", panelStats: ["hp", "atk", "sheerForceFlat"] },
    "技能倍率": { key: "skill.multiplier", group: "skill", summary: true, modifierKinds: ["skillMultiplierBonus", "skillMultiplierScaleBonus"] },
    "直伤基础伤害": { key: "basis.directBaseDamage", group: "basis", summary: true },
    "生命附加伤害": { key: "skill.additionalHpDamage", group: "skill", summary: true, panelStats: ["hp"], modifierKinds: ["hpDamageMultiplier"] },
    "贯穿倍率": { key: "skill.sheerMultiplier", group: "skill", summary: true, modifierKinds: ["skillMultiplierBonus"] },
    "原异常单次倍率": { key: "skill.originalAnomaly", group: "skill", summary: true },
    "异放最终倍率": { key: "skill.releaseMultiplier", group: "skill", summary: true, modifierKinds: ["baseMultiplierBonus", "releaseProficiencyYieldBonus", "releaseMultiplierBonus"] },
    "异常倍率": { key: "skill.anomalyMultiplier", group: "skill", summary: true, modifierKinds: ["baseMultiplierBonus"] },
    "紊乱倍率": { key: "skill.disorderMultiplier", group: "skill", summary: true, modifierKinds: ["disorderBaseMultiplierBonus"] },
    "极性紊乱附加伤害": { key: "skill.polarizedAdditionalDamage", group: "skill", summary: true, panelStats: ["anomalyProficiency"] },
    "极性紊乱基础伤害": { key: "basis.polarizedBaseDamage", group: "basis", summary: true },
    "乱流倍率": { key: "skill.turbulenceMultiplier", group: "skill", summary: true, modifierKinds: ["turbulenceBaseMultiplierBonus"] },
    "暴击乘区": { key: "crit.ordinary", group: "crit", summary: true, panelStats: ["critRate", "critDmg"], modifierKinds: ["critRate", GUARANTEED_CRIT_MODIFIER_KIND, "critDmg"] },
    "锐暴乘区": { key: "crit.sharp", group: "crit", summary: true, panelStats: ["critRate", "lacerationDmg"], modifierKinds: ["critRate", "lacerationDmg"] },
    "异常暴击区": { key: "crit.anomaly", group: "crit", summary: true, modifierKinds: ["anomalyCritRate", "anomalyCritDmg", "anomalyCritRatePerInitialMasteryAbove100"] },
    "增伤乘区": { key: "bonus.damage", group: "bonus", summary: true, panelStats: ["dmgBonus"], modifierKinds: ["directDamageBonus", "dmgBonus"] },
    "普通增伤区": { key: "bonus.ordinary", group: "bonus", summary: true, panelStats: ["dmgBonus"], modifierKinds: ["directDamageBonus", "dmgBonus"] },
    "贯穿增伤区": { key: "bonus.sheer", group: "bonus", summary: true, modifierKinds: ["sheerDmgBonus"] },
    "锐化增伤乘区": { key: "bonus.sharp", group: "bonus", summary: true, modifierKinds: ["sharpDmgBonus"] },
    "属性异常增伤区": { key: "bonus.attributeAnomaly", group: "bonus", summary: true, modifierKinds: ["anomalyDamageBonus"] },
    "紊乱增伤区": { key: "bonus.disorder", group: "bonus", summary: true, modifierKinds: ["disorderDamageBonus"] },
    "异常增伤区": { key: "bonus.turbulenceAttribute", group: "bonus", summary: true, modifierKinds: ["anomalyDamageBonus"] },
    "乱流增伤区": { key: "bonus.turbulence", group: "bonus", summary: true, modifierKinds: ["turbulenceDamageBonus"] },
    "异常增伤合计": { key: "bonus.anomalyTotal", group: "bonus", summary: false, modifierKinds: ["anomalyDamageBonus", "turbulenceDamageBonus"] },
    "异化乘区": { key: "bonus.alienation", group: "bonus", summary: true, modifierKinds: ["alienationCoefficientBonus"] },
    "防御乘区": { key: "target.defense", group: "target", summary: true, panelStats: ["penRatio", "penFlat"], modifierKinds: ["enemyDefReduction", "enemyDefIgnore", "enemyDefFlatReduction", "penRatio"] },
    "抗性乘区": { key: "target.resistance", group: "target", summary: true, panelStats: ["allResIgnore"], modifierKinds: ["enemyResReduction", "allResIgnore"] },
    "失衡乘区": { key: "target.stun", group: "target", summary: true, modifierKinds: ["stunDmgMultiplierBonus", "stunDmgMultiplierBonusAlways", "stunDmgMultiplierBonusCapAlways", "stunDmgMultiplierBonusFloorAlways"] },
    "异常精通区": { key: "target.anomalyProficiency", group: "target", summary: true, panelStats: ["anomalyProficiency"] },
    "等级区": { key: "target.level", group: "target", summary: true },
    "浸染乘区": { key: "extra.imbuement", group: "extra", summary: true, modifierKinds: ["imbuementDmgBonus"] },
    "最终伤害乘区": { key: "extra.finalDmg", group: "extra", summary: true, modifierKinds: ["finalDmgBonus"] },
    "伤害比例": { key: "extra.damageScale", group: "extra" },
    "事件次数": { key: "extra.count", group: "extra" },
    "分段明细": { key: "extra.segments", group: "extra" },
    "转换数据来源": { key: "extra.releaseConversionSource", group: "extra" },
    "异放失衡倍率修正": { key: "extra.releaseStunAdjust", group: "extra" },
    "本次积攒烬痕": { key: "extra.emberDeposit", group: "extra" },
    "最终伤害": { key: "result.finalDamage", group: "result", summary: true },
    "烬灭": { key: "result.emberSettlement", group: "result", summary: true },
    "六影追加烬灭": { key: "result.emberEchoSettlement", group: "result", summary: true },
    "队友初始攻击力": { key: "basis.teammateAtk", group: "basis", summary: true },
    "丹局外攻击力": { key: "basis.danOutOfCombatAtk", group: "basis", summary: true },
    "丹局内异常精通": { key: "basis.danAnomalyProficiency", group: "basis", summary: true },
    "耀变在队伍总伤害中的占比": { key: "basis.luminescenceShare", group: "basis", summary: true },
    "队伍异常评分": { key: "result.luminescenceScore", group: "result", summary: true },
    "异化倍率": { key: "bonus.luminescenceAlienation", group: "bonus", summary: true },
})

export function whiteBoxRowIdentity(row = {}) {
    if (row?.key) return String(row.key)
    const label = String(row?.label ?? "")
    if (WHITE_BOX_ROW_META[label]?.key) return WHITE_BOX_ROW_META[label].key
    if (label.startsWith("异放公式：")) return `extra.releaseFormula.${label.slice("异放公式：".length)}`
    return label
}

const WHITE_BOX_INPUT_STAT_LABELS = Object.freeze({
    targetDefense: "敌方防御力",
    levelCoefficient: "等级系数",
    targetResistance: "敌方抗性",
    stunMultiplier: "失衡倍率",
    skillMultiplier: "技能基础倍率",
    additionalProficiencyMultiplier: "极性紊乱附加倍率",
    level: "角色等级",
    count: "事件次数",
    damageScale: "伤害比例",
})

const WHITE_BOX_PANEL_STAT_LABELS = Object.freeze({
    atk: "局内攻击力",
    def: "局内防御力",
    hp: "局内生命值",
    critRate: "暴击率",
    critDmg: "暴击伤害",
    lacerationDmg: "锐暴伤害",
    anomalyProficiency: "异常精通",
    sheerForce: "贯穿力",
    sheerForceFlat: "固定贯穿力",
    dmgBonus: "通用增伤",
    penRatio: "穿透率",
    penFlat: "穿透值",
})

const WHITE_BOX_PANEL_STAT_BY_STORED_STAT = Object.freeze({
    atkPct: "atk", atkFlat: "atk",
    defPct: "def", defFlat: "def",
    hpPct: "hp", hpFlat: "hp",
    impactPct: "impact", impactFlat: "impact", impact: "impact",
    anomalyMastery: "anomalyMastery", anomalyMasteryFlat: "anomalyMastery",
    anomalyProficiency: "anomalyProficiency", anomalyProficiencyFlat: "anomalyProficiency",
    energyRegen: "energyRegen", energyRegenPct: "energyRegenPct",
    critRate: "critRate", critDmg: "critDmg", lacerationDmg: "lacerationDmg",
    penFlat: "penFlat", penRatio: "penRatio", allResIgnore: "allResIgnore",
    physicalResIgnore: "physicalResIgnore", fireResIgnore: "fireResIgnore",
    iceResIgnore: "iceResIgnore", electricResIgnore: "electricResIgnore",
    etherResIgnore: "etherResIgnore", windResIgnore: "windResIgnore",
    dmgBonus: "dmgBonus", physicalDmg: "physicalDmg", fireDmg: "fireDmg",
    iceDmg: "iceDmg", electricDmg: "electricDmg", etherDmg: "etherDmg", windDmg: "windDmg",
    sheerForceFlat: "sheerForceFlat",
})

const WHITE_BOX_SUBSTAT_ROLL_EPSILON = 1e-6

function whiteBoxSourceDisplayValue(value, key = "") {
    const number = Number(value)
    if (!Number.isFinite(number)) return "-"
    if (key === "anomalyDurationBonusSeconds") return `${formatDamageNumber(number)} 秒`
    if (PERCENT_KEYS.has(key) || key === "directDamageBonus" || key === GUARANTEED_CRIT_MODIFIER_KIND) {
        return formatDamagePercent(number)
    }
    return formatDamageNumber(number, 4)
}

function whiteBoxLookupWEngine(engineId, context = {}) {
    if (!engineId) return null
    if (context.wEngine?.id === engineId) return context.wEngine
    return context.wEngines?.get?.(engineId)
        ?? (Array.isArray(context.wEngines) ? context.wEngines.find(item => item?.id === engineId) : null)
        ?? null
}

function whiteBoxLookupDriveDiscSet(setId, context = {}) {
    if (!setId) return null
    return context.driveDiscSets?.get?.(setId)
        ?? (Array.isArray(context.driveDiscSets) ? context.driveDiscSets.find(item => item?.id === setId) : null)
        ?? null
}

function whiteBoxLookupAgent(agentId, context = {}) {
    if (!agentId) return null
    if (context.agent?.id === agentId) return context.agent
    return context.agents?.get?.(agentId)
        ?? (Array.isArray(context.agents) ? context.agents.find(item => item?.id === agentId) : null)
        ?? null
}

function parseTeammateDriveDisc4pcSetId(key = "") {
    if (!key.startsWith("teammateDriveDisc4pc:")) return ""
    const rest = key.slice("teammateDriveDisc4pc:".length)
    const colonIndex = rest.indexOf(":")
    return colonIndex >= 0 ? rest.slice(colonIndex + 1) : rest
}

function defaultLocalizedName(value, fallback = "") {
    if (typeof value === "string") return value.trim() || fallback
    if (value && typeof value === "object") {
        return String(value.zhCN ?? value.en ?? "").trim() || fallback
    }
    return fallback
}

function normalizedWhiteBoxHelpers(helpers = {}) {
    return {
        canonicalBuffStat: helpers?.canonicalBuffStat ?? (stat => stat),
        toCalcValue: helpers?.toCalcValue ?? ((_stat, value) => Number(value ?? 0)),
        toBaseCalcValue: helpers?.toBaseCalcValue ?? ((_stat, value) => Number(value ?? 0)),
        baseLacerationDmgForAgent: helpers?.baseLacerationDmgForAgent ?? (() => 0),
        localizedName: helpers?.localizedName ?? defaultLocalizedName,
        normalizeEventStunned: helpers?.normalizeEventStunned ?? (v => v !== false),
        matchingDamageModifiers: helpers?.matchingDamageModifiers ?? (() => []),
        calculateInitialMasteryConvertedAnomalyCritRate: helpers?.calculateInitialMasteryConvertedAnomalyCritRate ?? (() => 0),
        calculateMasteryConvertedProficiency: helpers?.calculateMasteryConvertedProficiency ?? null,
        releaseSourceBonusTotals: helpers?.releaseSourceBonusTotals ?? (b => b),
        releaseOnlyBonusTotals: helpers?.releaseOnlyBonusTotals ?? (() => ({ damageModifiers: [] })),
        resReductionKeyByElement: helpers?.resReductionKeyByElement ?? {},
    }
}

function whiteBoxSourceCategory(source = {}, sourceKey = "", kind = "buff") {
    const key = String(sourceKey || source?.key || "")
    const type = String(source?.sourceType ?? kind ?? "")
    if (kind === "input" || type === "input" || key.startsWith("input:")) {
        return { category: "input", categoryLabel: "配置", order: 10 }
    }
    if (kind === "panel" || type === "panel" || key.startsWith("panel:")) {
        return { category: "panel", categoryLabel: "面板", order: 99 }
    }
    if (type === "character" || key.startsWith("character:") || key.startsWith("base:agent:")) {
        return { category: "base", categoryLabel: "基础", order: 20 }
    }
    if (key.startsWith("base:wEngine:")) {
        return { category: "wEngine", categoryLabel: "音擎", order: 21 }
    }
    if (key.startsWith("base:coreSkill:") || type === "coreSkill") {
        return { category: "agent", categoryLabel: "角色", order: 22 }
    }
    if (type === "wEngineTeam" || (key.startsWith("wEngine:") && key.endsWith(".team"))) {
        return { category: "wEngineTeam", categoryLabel: "队友音擎", order: 75 }
    }
    if (type === "wEngine" || key.startsWith("wEngine:")) {
        return { category: "wEngine", categoryLabel: "音擎", order: key.endsWith(".advancedStat") ? 42 : 45 }
    }
    if (type === "driveDisc" || key.startsWith("driveDisc:")) {
        return { category: "driveDisc", categoryLabel: "驱动盘", order: key.includes(":sub:") ? 55 : 50 }
    }
    if (type === "driveDisc4pcTeam"
        || (key.startsWith("driveDisc4pc:") && key.endsWith(".team"))
        || key.startsWith("teammateDriveDisc4pc:")) {
        return { category: "driveDiscSetTeam", categoryLabel: "队友套装", order: 78 }
    }
    if (type === "driveDisc2pc" || type === "driveDisc4pc"
        || key.endsWith(".twoPiece") || key.startsWith("driveDisc2pc:") || key.startsWith("driveDisc4pc:")) {
        return { category: "driveDiscSet", categoryLabel: "套装", order: key.includes("4pc") ? 64 : 60 }
    }
    if (type === "self" || key.startsWith("agent:") || key.includes(".coreSkill.") || key.includes(".corePassive.")) {
        return { category: "agent", categoryLabel: "角色", order: key.includes(".coreSkill.") ? 31 : 35 }
    }
    if (type === "teammate") {
        return { category: "teammate", categoryLabel: "队友", order: 70 }
    }
    if (type === "field") {
        return { category: "field", categoryLabel: "场地", order: 80 }
    }
    if (type === "boss") {
        return { category: "boss", categoryLabel: "Boss", order: 85 }
    }
    if (type === "manual") {
        return { category: "manual", categoryLabel: "手动", order: 90 }
    }
    return { category: "buff", categoryLabel: "增益", order: 88 }
}

function whiteBoxSourceLabel(sourceKey, item, sourceByKey, localizedName) {
    const source = sourceByKey.get(String(sourceKey ?? ""))
    const sourceName = localizedName(source?.name ?? item?.sourceName, sourceKey || "来源")
    const itemLabel = localizedName(item?.label, "")
    return itemLabel && itemLabel !== sourceName ? `${sourceName}｜${itemLabel}` : sourceName
}

function whiteBoxSourceName(source = {}, context = {}, localizedName) {
    const key = String(source.key ?? "")
    const rawName = localizedName(source.name, "")
    const agentName = localizedName(context.agent?.name, "角色")
    const agentId = String(context.agent?.id ?? "")
    const coreSkillPrefix = agentId ? `${agentId}.coreSkill.` : ""

    if (coreSkillPrefix && key.startsWith(coreSkillPrefix)) {
        return `${agentName}｜核心技 ${key.slice(coreSkillPrefix.length)}`
    }
    if (agentId && key === `${agentId}.corePassive.outOfCombat`) {
        return `${agentName}｜核心被动（局外）`
    }
    if (key.endsWith(".twoPiece")) {
        const setId = key.slice(0, -".twoPiece".length)
        const set = whiteBoxLookupDriveDiscSet(setId, context)
        const setName = localizedName(set?.name, rawName || setId)
        return setName.includes("2件套") ? setName : `${setName}｜2件套`
    }
    if (key.startsWith("driveDisc2pc:") || source.sourceType === "driveDisc2pc") {
        const setId = key.startsWith("driveDisc2pc:") ? key.slice("driveDisc2pc:".length) : ""
        const set = whiteBoxLookupDriveDiscSet(setId, context)
        const setName = localizedName(set?.name, rawName || setId || "驱动盘")
        return setName.includes("2件套") ? setName : `${setName}｜2件套`
    }
    if (key.startsWith("driveDisc4pc:")
        || key.startsWith("teammateDriveDisc4pc:")
        || source.sourceType === "driveDisc4pc"
        || source.sourceType === "driveDisc4pcTeam") {
        let setId = ""
        let isTeam = source.sourceType === "driveDisc4pcTeam"
        if (key.startsWith("driveDisc4pc:")) {
            const [parsedId = "", part = "self"] = key.slice("driveDisc4pc:".length).split(".")
            setId = parsedId
            isTeam = isTeam || part === "team"
        } else if (key.startsWith("teammateDriveDisc4pc:")) {
            setId = parseTeammateDriveDisc4pcSetId(key)
            isTeam = true
        }
        const set = whiteBoxLookupDriveDiscSet(setId, context)
        const setName = localizedName(set?.name, rawName || setId || "驱动盘")
        const suffix = isTeam ? "队友4件套" : "4件套"
        return setName.includes("4件套") ? setName : `${setName}｜${suffix}`
    }
    if (key.startsWith("wEngine:") || source.sourceType === "wEngine" || source.sourceType === "wEngineTeam") {
        const engineId = key.startsWith("wEngine:")
            ? key.slice("wEngine:".length).split(".")[0]
            : ""
        const engine = whiteBoxLookupWEngine(engineId, context)
        const engineName = localizedName(engine?.name, "")
        if (engineName) {
            if (rawName && rawName !== engineName && !rawName.includes(engineName)) {
                return `${engineName}（${rawName}）`
            }
            return engineName
        }
        if (rawName) return rawName
    }
    if (source.sourceType === "self" && rawName) {
        return rawName.startsWith(agentName) ? rawName : `${agentName}｜${rawName}`
    }
    if (rawName) return rawName
    return key || "来源"
}

function whiteBoxSourceContext(activeEffects = [], context = {}, localizedName) {
    const sourceByKey = new Map()
    const outEffects = context.outOfCombat?.isCustomPanel ? [] : (context.outOfCombat?.appliedEffects ?? [])
    for (const source of [...outEffects, ...(activeEffects ?? [])]) {
        if (source?.key) {
            sourceByKey.set(String(source.key), {
                ...source,
                name: whiteBoxSourceName(source, context, localizedName),
            })
        }
    }
    return sourceByKey
}

function whiteBoxPanelContribution(stat = {}, { panel = {}, outOfCombat = {} } = {}, resolved = false, helpers) {
    const key = helpers.canonicalBuffStat(stat.stat)
    const value = resolved ? Number(stat.value ?? 0) : helpers.toCalcValue(key, stat.value, stat.mode)
    const base = outOfCombat.base ?? {}
    const outPanel = outOfCombat.panel ?? panel
    const projected = (panelStat, contribution) => ({
        stat: panelStat,
        rawStat: key,
        rawValue: value,
        projected: true,
        value: Number(stat.resolvedValue ?? contribution),
        displayValue: `${whiteBoxSourceDisplayValue(value, key)}（面板 +${formatDamageNumber(stat.resolvedValue ?? contribution, 4)}）`,
    })
    if (key === "atkPct" || key === "atkPctBase") return projected("atk", Number(base.atk ?? 0) * value)
    if (key === "atkPctOutOfCombat") return projected("atk", Number(outPanel.atk ?? 0) * value)
    if (key === "defPct" || key === "defPctBase") return projected("def", Number(base.def ?? 0) * value)
    if (key === "defPctOutOfCombat") return projected("def", Number(outPanel.def ?? 0) * value)
    if (key === "hpPct" || key === "hpPctBase") return projected("hp", Number(base.hp ?? 0) * value)
    if (key === "hpPctOutOfCombat") return projected("hp", Number(outPanel.hp ?? 0) * value)
    if (key === "impactPct") return projected("impact", Number(outPanel.impact ?? 0) * value)
    if (key === "anomalyMastery") return projected("anomalyMastery", Number(outPanel.anomalyMastery ?? 0) * value)
    if (key === "energyRegenPct") return projected("energyRegen", Number(outPanel.energyRegen ?? 0) * value)
    if (key === "anomalyProficiencyPerMasteryAbove140" && typeof helpers.calculateMasteryConvertedProficiency === "function") {
        const converted = helpers.calculateMasteryConvertedProficiency(Number(panel.anomalyMastery ?? 0), value)
        return {
            stat: "anomalyProficiency",
            rawStat: key,
            rawValue: value,
            projected: true,
            value: converted,
            displayValue: `${formatDamageNumber(converted)}（掌控转换）`,
        }
    }
    const panelStat = WHITE_BOX_PANEL_STAT_BY_STORED_STAT[key]
    if (!panelStat || !Object.prototype.hasOwnProperty.call(panel, panelStat)) return null
    return { stat: panelStat, value }
}

function whiteBoxBasePanelSources(context = {}, panelStats = [], helpers) {
    const result = []
    const breakdown = context.outOfCombat?.baseBreakdown
    const agentName = helpers.localizedName(context.agent?.name, "")
    const wEngineName = helpers.localizedName(context.wEngine?.name, "")
    for (const stat of ["hp", "atk", "def"]) {
        if (!panelStats.includes(stat)) continue
        const parts = [
            ["agent", agentName ? `${agentName}｜基础面板` : "角色基础面板"],
            ["wEngine", wEngineName ? `${wEngineName}｜基础面板` : "音擎基础面板"],
            ["coreSkill", agentName ? `${agentName}｜核心技基础加成` : "核心技基础加成"],
        ]
        for (const [part, label] of parts) {
            const value = Number(breakdown?.[part]?.[stat] ?? 0)
            if (!value) continue
            result.push({
                source: { key: `base:${part}:${stat}`, sourceType: part, name: { zhCN: label } },
                item: { id: stat },
                value,
                stat,
            })
        }
    }
    const agent = context.agent ?? {}
    const level = agent.level60 ?? {}
    const characterPanelValues = {
        critRate: helpers.toBaseCalcValue("critRate", level.critRate ?? 0),
        critDmg: helpers.toBaseCalcValue("critDmg", level.critDmg ?? 0),
        lacerationDmg: helpers.baseLacerationDmgForAgent(agent),
        anomalyProficiency: Number(level.anomalyProficiency ?? 0),
        penFlat: Number(level.penFlat ?? 0),
        penRatio: helpers.toBaseCalcValue("penRatio", level.penRatio ?? 0),
        dmgBonus: helpers.toBaseCalcValue("dmgBonus", level.dmgBonus ?? 0),
        physicalDmg: Number(level.physicalDmg ?? 0),
        fireDmg: Number(level.fireDmg ?? 0),
        iceDmg: Number(level.iceDmg ?? 0),
        electricDmg: Number(level.electricDmg ?? 0),
        etherDmg: Number(level.etherDmg ?? 0),
        windDmg: Number(level.windDmg ?? 0),
    }
    for (const stat of panelStats) {
        const value = Number(characterPanelValues[stat] ?? 0)
        if (value) {
            result.push({
                source: {
                    key: `character:${stat}`,
                    sourceType: "character",
                    name: { zhCN: agentName ? `${agentName}｜初始面板` : "角色初始面板" },
                },
                item: { id: stat },
                value,
                stat,
            })
        }
    }
    return result
}

function whiteBoxDiscStatLabel(stat = {}, canonicalBuffStat) {
    const labels = {
        atkPct: "攻击力%", atkFlat: "固定攻击力", defPct: "防御力%", defFlat: "固定防御力",
        hpPct: "生命值%", hpFlat: "固定生命值", critRate: "暴击率", critDmg: "暴击伤害",
        lacerationDmg: "锐暴伤害", dmgBonus: "通用增伤", physicalDmg: "物理增伤",
        fireDmg: "火属性增伤", iceDmg: "冰属性增伤", electricDmg: "电属性增伤",
        etherDmg: "以太增伤", windDmg: "风属性增伤", anomalyMastery: "异常掌控",
        anomalyProficiency: "异常精通", penFlat: "穿透值", penRatio: "穿透率",
        sheerForceFlat: "固定贯穿力",
    }
    return labels[canonicalBuffStat(stat.stat)] ?? String(stat.stat ?? "词条")
}

function whiteBoxDriveDiscSlot(disc = {}) {
    const partition = Number(disc?.partition ?? 0)
    if (Number.isInteger(partition) && partition >= 1 && partition <= 6) return partition
    const slot = Number(disc?.slot ?? 0)
    return Number.isInteger(slot) && slot >= 1 && slot <= 6 ? slot : 0
}

export function whiteBoxDriveDiscSubstatRollCount(stat, value, rarity, statSteps, canonicalBuffStat = s => s) {
    const numeric = Number(value)
    if (!Number.isFinite(numeric) || numeric <= 0) return 0
    if (String(rarity ?? "S").trim().toUpperCase() !== "S") return 1
    const step = Number(statSteps?.[canonicalBuffStat(stat)])
    if (!Number.isFinite(step) || step <= 0) return 1
    const rolls = numeric / step
    const rounded = Math.round(rolls)
    if (Math.abs(rolls - rounded) > WHITE_BOX_SUBSTAT_ROLL_EPSILON || rounded < 1 || rounded > 6) return 1
    return rounded
}

function whiteBoxMergedSubstatDisplayValue(group = {}) {
    const rolls = Number(group.rollCount ?? 0)
    const key = String(group.key ?? "")
    const countSuffix = rolls > 1 ? `，${rolls} 条` : ""
    if (group.projected) {
        return `${whiteBoxSourceDisplayValue(group.rawValue, key)}（面板 +${formatDamageNumber(group.contributionValue, 4)}${countSuffix}）`
    }
    const rawText = whiteBoxSourceDisplayValue(group.contributionValue, key)
    return rolls > 1 ? `${rawText}（${rolls} 条）` : rawText
}

function whiteBoxDriveDiscSources(context = {}, panelStats = [], helpers) {
    const result = []
    const engineStat = context.wEngine?.level60?.advancedStat
    if (engineStat) {
        const contribution = whiteBoxPanelContribution(engineStat, context, false, helpers)
        if (contribution && panelStats.includes(contribution.stat) && contribution.value) {
            result.push({
                source: { key: `wEngine:${context.wEngine.id}.advancedStat`, sourceType: "wEngine", name: context.wEngine.name },
                item: { id: "advancedStat", label: { zhCN: "高级属性" }, displayValue: contribution.displayValue },
                value: contribution.value,
                stat: contribution.stat,
            })
        }
    }

    const discs = (context.driveDiscs ?? []).map((disc, index) => ({
        disc,
        index,
        slot: whiteBoxDriveDiscSlot(disc),
    })).sort((left, right) =>
        (left.slot || 99) - (right.slot || 99) || left.index - right.index)

    for (const { disc, index, slot } of discs) {
        if (!disc.mainStat) continue
        const contribution = whiteBoxPanelContribution(disc.mainStat, context, false, helpers)
        if (!contribution || !panelStats.includes(contribution.stat) || !Number.isFinite(contribution.value) || contribution.value === 0) continue
        result.push({
            source: {
                key: `driveDisc:${disc.id ?? `${disc.setId ?? "disc"}:${slot}:${index}`}:main`,
                sourceType: "driveDisc",
                name: { zhCN: slot ? `驱动盘${slot}号位` : "驱动盘" },
            },
            item: {
                id: `main:${slot}:${helpers.canonicalBuffStat(disc.mainStat.stat)}`,
                label: { zhCN: `主词条 ${whiteBoxDiscStatLabel(disc.mainStat, helpers.canonicalBuffStat)}` },
                ...(contribution.displayValue ? { displayValue: contribution.displayValue } : {}),
            },
            value: contribution.value,
            stat: contribution.stat,
            sortSubOrder: slot || 9,
        })
    }

    const substatSteps = context.statRules?.driveDisc?.sRankSubStatBaseStep ?? {}
    const substatGroups = new Map()
    for (const { disc } of discs) {
        for (const subStat of disc.subStats ?? []) {
            const contribution = whiteBoxPanelContribution(subStat, context, false, helpers)
            if (!contribution || !panelStats.includes(contribution.stat) || !Number.isFinite(contribution.value) || contribution.value === 0) continue
            const key = helpers.canonicalBuffStat(subStat.stat)
            const group = substatGroups.get(key) ?? {
                key,
                label: whiteBoxDiscStatLabel(subStat, helpers.canonicalBuffStat),
                stat: contribution.stat,
                rawValue: 0,
                contributionValue: 0,
                rollCount: 0,
                projected: false,
            }
            group.rawValue += helpers.toCalcValue(key, subStat.value, subStat.mode)
            group.contributionValue += contribution.value
            group.rollCount += whiteBoxDriveDiscSubstatRollCount(subStat.stat, subStat.value, disc.rarity, substatSteps, helpers.canonicalBuffStat)
            group.projected = group.projected || Boolean(contribution.displayValue)
            substatGroups.set(key, group)
        }
    }
    for (const group of substatGroups.values()) {
        result.push({
            source: {
                key: `driveDisc:sub:${group.key}`,
                sourceType: "driveDisc",
                name: { zhCN: "驱动盘" },
            },
            item: {
                id: `sub:${group.key}`,
                label: { zhCN: `副词条 ${group.label}` },
                displayValue: whiteBoxMergedSubstatDisplayValue(group),
            },
            value: group.contributionValue,
            stat: group.stat,
            sortSubOrder: 20,
        })
    }
    return result
}

const CORE_SKILL_TIER_ORDER = ["A", "B", "C", "D", "E", "F"]

function mergeWhiteBoxSources(rawSources = [], context = {}, localizedName) {
    const agentId = String(context.agent?.id ?? "")
    const agentName = localizedName(context.agent?.name, "角色")
    const coreSkillPrefix = agentId ? `${agentId}.coreSkill.` : ""

    // Step 1: 合并核心技 A-F 同属性条目（避免 6 行相同的 4.8% 刷屏）
    const coreSkillBuckets = new Map()
    const afterCoreMerge = []
    for (const source of rawSources) {
        const isCoreSkill = coreSkillPrefix && String(source.sourceKey ?? "").startsWith(coreSkillPrefix)
        if (!isCoreSkill) {
            afterCoreMerge.push(source)
            continue
        }
        const tier = String(source.sourceKey).slice(coreSkillPrefix.length)
        const bucketKey = `${source.stat}|${source._rawStat ?? ""}|${source._projected ? "p" : "d"}`
        let bucket = coreSkillBuckets.get(bucketKey)
        if (!bucket) {
            bucket = { firstIndex: afterCoreMerge.length, items: [], tiers: [] }
            coreSkillBuckets.set(bucketKey, bucket)
            afterCoreMerge.push(bucket)
        }
        bucket.items.push(source)
        bucket.tiers.push(tier)
    }

    const coreMergedList = []
    for (const entry of afterCoreMerge) {
        if (!entry?.items) {
            coreMergedList.push(entry)
            continue
        }
        if (entry.items.length === 1) {
            coreMergedList.push(entry.items[0])
            continue
        }
        const first = entry.items[0]
        const sortedTiers = [...entry.tiers].sort((a, b) => {
            const ia = CORE_SKILL_TIER_ORDER.indexOf(a)
            const ib = CORE_SKILL_TIER_ORDER.indexOf(b)
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b)
        })
        const tierIndexes = sortedTiers.map(tier => CORE_SKILL_TIER_ORDER.indexOf(tier))
        const isContiguous = tierIndexes.every((tierIndex, idx) =>
            tierIndex >= 0 && (idx === 0 || tierIndex === tierIndexes[idx - 1] + 1))
        const tierRange = isContiguous
            ? `${sortedTiers[0]}–${sortedTiers[sortedTiers.length - 1]}`
            : sortedTiers.join("/")
        const totalValue = entry.items.reduce((sum, item) => sum + Number(item.value ?? 0), 0)
        let displayValue = whiteBoxSourceDisplayValue(totalValue, first.stat)
        if (first._projected && first._rawStat) {
            const totalRaw = entry.items.reduce((sum, item) => sum + Number(item._rawValue ?? 0), 0)
            displayValue = `${whiteBoxSourceDisplayValue(totalRaw, first._rawStat)}（面板 +${formatDamageNumber(totalValue)}）`
        }
        coreMergedList.push({
            ...first,
            id: `${agentId}.coreSkill.${tierRange}:${first.stat}`,
            sourceKey: `${agentId}.coreSkill.${tierRange}`,
            label: `${agentName}｜核心技（${tierRange}）`,
            value: totalValue,
            displayValue,
        })
    }

    // Step 2: 合并同源同属性且运行参数与条件完全一致的多档规则（如荆棘玫瑰 4 件套两档 8% + 8%）
    const sameSourceBuckets = new Map()
    const merged = []
    for (const source of coreMergedList) {
        const key = String(source.sourceKey ?? "")
        const skipMerge = source.category === "driveDisc"
            || source.category === "input"
            || source.category === "base"
            || source.category === "panel"
            || source._projected
            || key.endsWith(":main")
        if (skipMerge) {
            merged.push(source)
            continue
        }
        const mergeKey = [
            key,
            source.stat,
            source.label,
            source.condition ?? "",
            String(source.coverage ?? 1),
            String(source.stacks ?? ""),
            String(source.buffModifierFactor ?? ""),
        String(source.buffModifierAddition ?? ""),
        ].join("|")
        let bucket = sameSourceBuckets.get(mergeKey)
        if (!bucket) {
            bucket = { items: [] }
            sameSourceBuckets.set(mergeKey, bucket)
            merged.push(bucket)
        }
        bucket.items.push(source)
    }

    let mergedBucketIndex = 0
    return merged.map(entry => {
        if (!entry?.items) return entry
        if (entry.items.length === 1) return entry.items[0]
        const first = entry.items[0]
        const totalValue = entry.items.reduce((sum, item) => sum + Number(item.value ?? 0), 0)
        const totalText = whiteBoxSourceDisplayValue(totalValue, first.stat)
        const parts = entry.items.map(item => String(item.displayValue ?? ""))
        const breakdown = parts.length <= 3
            ? parts.reduce((acc, part, idx) => {
                if (idx === 0) return part
                return part.startsWith("-") ? `${acc} - ${part.slice(1)}` : `${acc} + ${part}`
            }, "")
            : `${parts.length} 档`
        mergedBucketIndex += 1
        return {
            ...first,
            id: `${first.sourceKey}:merged:${first.stat}:${mergedBucketIndex}`,
            value: totalValue,
            displayValue: `${totalText}（${breakdown}）`,
        }
    })
}

function whiteBoxStatGroupInfo(stat, rowMeta, context = {}) {
    const key = String(stat ?? "")
    const rowKey = String(rowMeta?.key ?? "")
    const panel = context.panel ?? {}
    const outPanel = context.outOfCombatPanel ?? context.outOfCombat?.panel ?? null
    const rawOutPanel = context.outOfCombat?.rawPanel ?? null
    if (key === "atk") {
        let note = ""
        if (outPanel && Number.isFinite(Number(outPanel.atk))) {
            const outAtk = Number(outPanel.atk)
            const rawOutAtk = Number(rawOutPanel?.atk ?? outAtk)
            const inAtk = Number(panel.atk ?? outAtk)
            const inAtkDelta = inAtk - outAtk
            const hasRounding = Math.abs(rawOutAtk - outAtk) > 1e-9
            const hasDelta = Math.abs(inAtkDelta) > 1e-9
            if (rowKey === "basis.sheerForceBreakdown") {
                if (hasDelta) {
                    const outText = hasRounding ? `${formatDamageNumber(rawOutAtk, 4)}→${formatDamageNumber(outAtk, 0)}` : formatDamageNumber(outAtk, 0)
                    note = `局外 ${outText}，局内 ${inAtkDelta >= 0 ? "+" : ""}${formatDamageNumber(inAtkDelta, 4)}（贯穿 ${inAtkDelta >= 0 ? "+" : ""}${formatDamageNumber(inAtkDelta * 0.3, 4)}）`
                } else if (hasRounding) {
                    note = `局外 ${formatDamageNumber(rawOutAtk, 4)} → ${formatDamageNumber(outAtk, 0)}`
                }
            } else if (rowKey === "basis.atk" && (hasRounding || hasDelta)) {
                const outText = hasRounding ? `${formatDamageNumber(rawOutAtk, 4)}→${formatDamageNumber(outAtk, 0)}` : formatDamageNumber(outAtk, 0)
                note = hasDelta
                    ? `局外 ${outText}，局内 ${inAtkDelta >= 0 ? "+" : ""}${formatDamageNumber(inAtkDelta, 4)}`
                    : `局外 ${formatDamageNumber(rawOutAtk, 4)} → ${formatDamageNumber(outAtk, 0)}`
            }
        }
        return { key: "atk", label: "局内攻击力", order: 2, isPercent: false, showTotal: true, ...(note ? { note } : {}) }
    }
    if (key === "def") return { key: "def", label: "局内防御力", order: 2, isPercent: false, showTotal: true }
    if (key === "hp") {
        let note = ""
        if (outPanel && Number.isFinite(Number(outPanel.hp)) && rowKey === "basis.sheerForceBreakdown") {
            const outHp = Number(outPanel.hp)
            const rawOutHp = Number(rawOutPanel?.hp ?? outHp)
            const inHp = Number(panel.hp ?? outHp)
            const inHpDelta = inHp - outHp
            const hasRounding = Math.abs(rawOutHp - outHp) > 1e-9
            const hasDelta = Math.abs(inHpDelta) > 1e-9
            if (hasDelta) {
                const outText = hasRounding ? `${formatDamageNumber(rawOutHp, 4)}→${formatDamageNumber(outHp, 0)}` : formatDamageNumber(outHp, 0)
                note = `局外 ${outText}，局内 ${inHpDelta >= 0 ? "+" : ""}${formatDamageNumber(inHpDelta, 4)}（贯穿 ${inHpDelta >= 0 ? "+" : ""}${formatDamageNumber(inHpDelta * 0.1, 4)}）`
            } else if (hasRounding) {
                note = `局外 ${formatDamageNumber(rawOutHp, 4)} → ${formatDamageNumber(outHp, 0)}`
            }
        }
        return { key: "hp", label: "局内生命值", order: 1, isPercent: false, showTotal: true, ...(note ? { note } : {}) }
    }
    if (key === "sheerForceFlat") return { key: "sheerForceFlat", label: "固定贯穿力", order: 3, isPercent: false, showTotal: true }
    if (key === "critRate") {
        const cap = rowKey === "crit.sharp" ? 2 : 1
        const capLabel = rowKey === "crit.sharp" ? "200%" : "100%"
        return {
            key: "critRate",
            label: "暴击率",
            order: 1,
            isPercent: true,
            showTotal: true,
            cap,
            capLabel,
        }
    }
    if (key === GUARANTEED_CRIT_MODIFIER_KIND) {
        return {
            key: GUARANTEED_CRIT_MODIFIER_KIND,
            label: "定向必暴覆盖",
            order: 1.5,
            isPercent: true,
            showTotal: false,
        }
    }
    if (key === "anomalyCritRate" || key === "anomalyCritRatePerInitialMasteryAbove100") {
        return { key: "anomalyCritRate", label: "异常暴击率", order: 1, isPercent: true, showTotal: true }
    }
    if (key === "anomalyCritDmg") {
        return { key: "anomalyCritDmg", label: "异常暴击伤害", order: 2, isPercent: true, showTotal: true }
    }
    if (key === "critDmg" || key.endsWith("CritDmg")) {
        return { key: "critDmg", label: "暴击伤害", order: 2, isPercent: true, showTotal: true }
    }
    if (key === "lacerationDmg") {
        return { key: "lacerationDmg", label: "锐暴伤害", order: 2, isPercent: true, showTotal: true }
    }
    if (key === "dmgBonus" || key === "directDamageBonus" || (key.endsWith("Dmg") && !key.endsWith("SheerDmg") && !key.endsWith("SharpDmg"))) {
        return { key: "dmgBonus", label: "增伤加成", order: 1, isPercent: true, showTotal: true }
    }
    if (key === "sheerDmgBonus" || key.endsWith("SheerDmg")) {
        return { key: "sheerDmg", label: "贯穿增伤", order: 1, isPercent: true, showTotal: true }
    }
    if (key === "sharpDmgBonus" || key.endsWith("SharpDmg")) {
        return { key: "sharpDmg", label: "锐化增伤", order: 1, isPercent: true, showTotal: true }
    }
    if (key === "targetDefense" || key === "levelCoefficient") {
        return { key: "defenseBase", label: "敌方与等级基准", order: 1, isPercent: false, showTotal: false }
    }
    if (key === "enemyDefReduction" || key === "enemyDefIgnore" || key.endsWith("DefIgnore")) {
        return { key: "defReduction", label: "减防 / 无视防御", order: 2, isPercent: true, showTotal: true }
    }
    if (key === "enemyDefFlatReduction") {
        return { key: "defFlatReduction", label: "固定减防", order: 3, isPercent: false, showTotal: true }
    }
    if (key === "penRatio") return { key: "penRatio", label: "穿透率", order: 4, isPercent: true, showTotal: true }
    if (key === "penFlat") return { key: "penFlat", label: "穿透值", order: 5, isPercent: false, showTotal: true }
    if (key === "targetResistance") return { key: "resistanceBase", label: "敌方基础抗性", order: 1, isPercent: true, showTotal: false }
    if (key === "enemyResReduction" || key === "allResIgnore" || key.endsWith("ResIgnore") || key.endsWith("ResReduction")) {
        return { key: "resReduction", label: "减抗 / 抗性无视", order: 2, isPercent: true, showTotal: true }
    }
    if (key === "stunMultiplier") return { key: "stunBase", label: "敌方失衡倍率", order: 1, isPercent: false, showTotal: false }
    if (key === "stunDmgMultiplierBonusCapAlways") return { key: "stunCap", label: "帷幕易伤上限", order: 3, isPercent: true, showTotal: false }
    if (key === "stunDmgMultiplierBonusFloorAlways") return { key: "stunFloor", label: "紊乱特殊失衡易伤（未失衡加算/失衡保底）（取最高）", order: 4, isPercent: true, showTotal: false }
    if (key.startsWith("stunDmgMultiplierBonus")) return { key: "stunBonus", label: "失衡易伤加成", order: 2, isPercent: true, showTotal: true }
    if (key === "skillMultiplier") return { key: "skillBase", label: "技能基础倍率", order: 1, isPercent: true, showTotal: false }
    if (key === "skillMultiplierScaleBonus") return { key: "skillScale", label: "倍率乘算加成", order: 2, isPercent: true, showTotal: true }
    if (key === "skillMultiplierBonus") return { key: "skillBonus", label: "倍率加算加成", order: 3, isPercent: true, showTotal: true }
    if (key === "hpDamageMultiplier") return { key: "hpDamageMultiplier", label: "生命附加倍率", order: 4, isPercent: true, showTotal: true }
    if (key === "anomalyProficiency") return { key: "anomalyProficiency", label: "局内异常精通", order: 1, isPercent: false, showTotal: true }
    if (key === "imbuementDmgBonus") return { key: "imbuementDmgBonus", label: "浸染增伤（取最高）", order: 1, isPercent: true, showTotal: true }
    if (key === "finalDmgBonus") return { key: "finalDmgBonus", label: "最终伤害提升", order: 1, isPercent: true, showTotal: true }
    if (key === "level" || key === "count" || key === "damageScale") {
        return { key: "eventInput", label: "事件配置", order: 1, isPercent: key === "damageScale", showTotal: false }
    }
    return {
        key: key || "other",
        label: FALLBACK_LABELS[key] ?? key ?? "其他",
        order: 50,
        isPercent: PERCENT_KEYS.has(key),
        showTotal: true,
    }
}

function buildWhiteBoxSourceGroups(sources = [], rowMeta, context = {}) {
    const groupMap = new Map()
    for (const source of sources) {
        const info = whiteBoxStatGroupInfo(source.stat, rowMeta, context)
        let group = groupMap.get(info.key)
        if (!group) {
            group = { ...info, items: [] }
            groupMap.set(info.key, group)
        }
        group.items.push(source)
    }

    const groups = [...groupMap.values()].sort((a, b) => a.order - b.order)
    for (const group of groups) {
        group.items.sort((a, b) =>
            (a._sortOrder ?? 99) - (b._sortOrder ?? 99)
            || (a._sortSubOrder ?? 0) - (b._sortSubOrder ?? 0)
            || (a._insertIndex ?? 0) - (b._insertIndex ?? 0))
    }

    const cleanedGroups = groups.map(group => {
        const totalValue = group.items.reduce((sum, item) => sum + Number(item.value ?? 0), 0)
        const totalDisplayValue = group.showTotal
            ? (group.isPercent ? formatDamagePercent(totalValue) : formatDamageNumber(totalValue, 4))
            : ""
        const note = group.note
            || (Number.isFinite(group.cap) && totalValue > group.cap + 1e-6 ? `有效上限 ${group.capLabel}` : "")
        const items = group.items.map(item => {
            const { _sortOrder, _sortSubOrder, _insertIndex, _projected, _rawStat, _rawValue, ...clean } = item
            void _sortOrder; void _sortSubOrder; void _insertIndex; void _projected; void _rawStat; void _rawValue
            return {
                ...clean,
                statGroup: group.key,
                statGroupLabel: group.label,
            }
        })
        return {
            key: group.key,
            label: group.label,
            totalValue: group.showTotal ? totalValue : null,
            totalDisplayValue,
            ...(note ? { note } : {}),
            items,
        }
    })

    return {
        sourceGroups: cleanedGroups,
        sources: cleanedGroups.flatMap(group => group.items),
    }
}

// Only these rows have no input or target-specific contribution. Skill
// modifiers are matched before reuse and must have identical object identity.
const SHARED_PANEL_ROWS = new Set([
    "basis.atk", "basis.def", "basis.anomalyProficiency", "basis.sheerForceBreakdown",
    "crit.ordinary", "crit.sharp", "bonus.damage", "bonus.ordinary", "target.anomalyProficiency",
])

function whiteBoxRowSources(rowMeta, event, sourceContext, helpers) {
    const { activeEffects = [], bonusTotals = {}, panel = {} } = sourceContext
    if (!rowMeta) return { sources: [], sourceGroups: [] }

    if (rowMeta.key === "target.defense" && event.kind === "sheer") return { sources: [], sourceGroups: [] }
    if (rowMeta.key === "target.resistance" && event.damageElement === "lumiflux") return { sources: [], sourceGroups: [] }
    const isRelease = event?.settlementType === "release"
    const isFrozenRelease = isRelease && Boolean(sourceContext.frozen)
    const frozenName = String(sourceContext.frozenAgentName ?? "外部施加者")
    // The calculator shares these inputs only between rows of a single
    // damage result. A frozen release can supply a different panel.
    const shared = isRelease || isFrozenRelease ? null : sourceContext.sharedSources
    const sourceByKey = shared?.byKey ?? whiteBoxSourceContext(activeEffects, sourceContext, helpers.localizedName)
    if (shared) shared.byKey = sourceByKey
    const rawSources = []
    const seen = new Set()
    let insertCounter = 0
    const addSource = (source, item, value, key, kind = "buff", extra = {}) => {
        const numeric = Number(value)
        if (!Number.isFinite(numeric) || (numeric === 0 && kind !== "input")) return
        const resolvedStat = key === "enemyDefReduction" && item?.displayStat === "enemyDefIgnore"
            ? "enemyDefIgnore"
            : key
        const sourceKey = String(source?.key ?? item?.sourceKey ?? item?.id ?? resolvedStat ?? "source")
        const baseId = `${sourceKey}:${item?.id ?? resolvedStat ?? kind}:${resolvedStat}`
        const id = extra.uniqueSuffix ? `${baseId}#${extra.uniqueSuffix}` : baseId
        if (seen.has(id)) return
        seen.add(id)
        const itemWithSourceName = item?.sourceName || source?.name
            ? { ...item, sourceName: item?.sourceName ?? source?.name }
            : item
        const sourceLabel = kind === "panel"
            ? `${helpers.localizedName(source?.name, "面板来源")}｜${FALLBACK_LABELS[resolvedStat] ?? WHITE_BOX_PANEL_STAT_LABELS[resolvedStat] ?? resolvedStat}`
            : whiteBoxSourceLabel(sourceKey, itemWithSourceName, sourceByKey, helpers.localizedName)
        const cat = source?.category && source?.categoryLabel
            ? { category: source.category, categoryLabel: source.categoryLabel, order: source.order ?? 60 }
            : whiteBoxSourceCategory(source, sourceKey, kind)
        // 只保留单条规则自身声明的条件，不再将父级容器的复合总说明（如 4 件套/队友整段说明）下发到单条乘区来源。
        const ruleCondition = helpers.localizedName(item?.condition, "")
        rawSources.push({
            id,
            label: sourceLabel,
            sourceKey,
            sourceType: source?.sourceType ?? item?.sourceType ?? kind,
            category: cat.category,
            categoryLabel: cat.categoryLabel,
            stat: resolvedStat,
            value: numeric,
            displayValue: item?.displayValue ?? whiteBoxSourceDisplayValue(numeric, resolvedStat),
            statLabel: resolvedStat === GUARANTEED_CRIT_MODIFIER_KIND
                ? "定向必暴覆盖"
                : FALLBACK_LABELS[resolvedStat] ?? WHITE_BOX_INPUT_STAT_LABELS[resolvedStat] ?? WHITE_BOX_PANEL_STAT_LABELS[resolvedStat] ?? resolvedStat,
            condition: ruleCondition,
            coverage: Number(item?.coverage ?? source?.coverage ?? 1),
            ...(item?.stacks !== undefined ? { stacks: item.stacks } : {}),
            ...(item?.buffModifierFactor !== undefined ? { buffModifierFactor: item.buffModifierFactor } : {}),
            ...(item?.buffModifierAddition !== undefined ? { buffModifierAddition: item.buffModifierAddition } : {}),
            _sortOrder: cat.order,
            _sortSubOrder: extra.sortSubOrder ?? 0,
            _insertIndex: insertCounter++,
            _projected: Boolean(extra.projected),
            _rawStat: extra.rawStat ?? "",
            _rawValue: extra.rawValue ?? 0,
        })
    }

    const panelStats = [...(rowMeta.panelStats ?? [])]
    if (event?.damageElement && ["bonus.damage", "bonus.ordinary"].includes(rowMeta.key)) {
        panelStats.push(`${event.damageElement}Dmg`)
    }
    const modifierKinds = new Set(rowMeta.modifierKinds ?? [])
    const element = String(event?.damageElement ?? "")
    if (element) {
        if (["bonus.damage", "bonus.ordinary"].includes(rowMeta.key)) modifierKinds.add(`${element}Dmg`)
        if (rowMeta.key === "bonus.sheer") modifierKinds.add(`${element}SheerDmg`)
        if (rowMeta.key === "bonus.sharp") modifierKinds.add(`${element}SharpDmg`)
        if (rowMeta.key === "crit.ordinary") modifierKinds.add(`${element}CritDmg`)
        if (rowMeta.key === "target.defense") modifierKinds.add(`${element}DefIgnore`)
        if (rowMeta.key === "target.resistance") {
            panelStats.push(`${element}ResIgnore`)
            modifierKinds.add(`${element}ResIgnore`)
            if (helpers.resReductionKeyByElement?.[element]) {
                modifierKinds.add(helpers.resReductionKeyByElement[element])
            }
        }
    }
    const isCustomPanel = Boolean(sourceContext.outOfCombat?.isCustomPanel)
    if (isCustomPanel && !sourceContext.modifiersOnly && !isFrozenRelease && rowMeta.key === "basis.danAnomalyProficiency") {
        panelStats.push("anomalyProficiency")
    }
    if (sourceContext.modifiersOnly) panelStats.length = 0
    if (rowMeta.key === "target.stun" && !helpers.normalizeEventStunned(event.stunned)
        && !(sourceContext.result?.targetBreakdown?.stunDmgMultiplierBonusCapAlways > 0)) {
        modifierKinds.delete("stunDmgMultiplierBonus")
    }

    const reuse = shared?.rows && SHARED_PANEL_ROWS.has(rowMeta.key)
        && !event.buildupContributors?.length && !sourceContext.modifiersOnly
    let matchedRow, cacheKey
    if (reuse) {
        cacheKey = rowMeta.key + ":" + element
        matchedRow = []
        for (const kind of modifierKinds) {
            if (kind) matchedRow.push(...helpers.matchingDamageModifiers(bonusTotals, event, kind))
        }
        const previous = shared.rows.get(cacheKey)
        if (previous && previous.matched.length === matchedRow.length
            && matchedRow.every((item, i) => item === previous.matched[i])) return previous.result
    }

    const collectLocalPanel = !sourceContext.modifiersOnly && !isFrozenRelease
    if (collectLocalPanel) {
        if (isCustomPanel && rowMeta.key === "basis.danOutOfCombatAtk") {
            const outAtk = Number(sourceContext.outOfCombat?.panel?.atk ?? 0)
            if (Number.isFinite(outAtk) && Math.abs(outAtk) > 1e-12) {
                addSource(
                    {
                        key: "customPanel:danOutOfCombatAtk",
                        sourceType: "panel",
                        category: "panel",
                        categoryLabel: "自定义面板",
                        order: 15,
                        name: { zhCN: "自定义面板" },
                    },
                    { id: "atk" },
                    outAtk,
                    "atk",
                    "buff",
                )
            }
        } else {
            const panelSources = shared?.panelSources ?? (isCustomPanel
                ? [...(activeEffects ?? [])]
                : [
                    ...(sourceContext.outOfCombat?.appliedEffects ?? []),
                    ...(activeEffects ?? []),
                ]
            )
            if (shared && !shared.panelSources) {
                shared.panelSources = panelSources
                shared.contributions = new Map()
            }
            for (const source of panelSources) {
                const sourceStats = source.resolvedStats ?? source.stats ?? []
                let ruleOccurrences
                const resolved = Array.isArray(source.resolvedStats) || source.scope === "outOfCombat"
                let projected = shared?.contributions.get(source)
                if (!projected) {
                    projected = sourceStats.map(stat => whiteBoxPanelContribution(stat, sourceContext, resolved, helpers))
                    shared?.contributions.set(source, projected)
                }
                for (let i = 0; i < sourceStats.length; i++) {
                    const stat = sourceStats[i]
                    const contribution = projected[i]
                    const contributionStat = contribution?.stat ?? stat?.stat
                    if (!panelStats.includes(contributionStat) && !modifierKinds.has(stat?.stat)) continue
                    const contributionItem = contribution?.displayValue
                        ? { ...stat, displayValue: contribution.displayValue }
                        : { ...stat }
                    const labelStat = contributionStat === "enemyDefReduction" && stat?.displayStat === "enemyDefIgnore"
                        ? "enemyDefIgnore"
                        : contributionStat
                    if (!contributionItem.label && String(source.sourceType ?? "") === "manual") {
                        contributionItem.label = { zhCN: FALLBACK_LABELS[labelStat] ?? labelStat }
                    }
                    const targetKey = panelStats.includes(contributionStat) ? contributionStat : stat.stat
                    const occKey = `${stat?.id ?? targetKey}:${targetKey}`
                    ruleOccurrences ??= new Map()
                    const occ = (ruleOccurrences.get(occKey) ?? 0) + 1
                    ruleOccurrences.set(occKey, occ)
                    addSource(
                        sourceByKey.get(String(source.key)) ?? source,
                        contributionItem,
                        panelStats.includes(contributionStat) ? stat.resolvedValue ?? contribution?.value ?? stat.value : stat.value,
                        targetKey,
                        "buff",
                        {
                            projected: Boolean(contribution?.projected),
                            rawStat: contribution?.rawStat ?? "",
                            rawValue: contribution?.rawValue ?? 0,
                            uniqueSuffix: occ > 1 ? String(occ) : "",
                        },
                    )
                }
            }
            if (isCustomPanel) {
                const outPanelForCustom = sourceContext.outOfCombatPanel ?? sourceContext.outOfCombat?.panel ?? null
                if (outPanelForCustom) {
                    for (const stat of panelStats) {
                        const outVal = Number(outPanelForCustom[stat] ?? 0)
                        if (!Number.isFinite(outVal) || Math.abs(outVal) <= 1e-12) continue
                        addSource(
                            {
                                key: `customPanel:${stat}`,
                                sourceType: "panel",
                                category: "panel",
                                categoryLabel: "自定义面板",
                                order: 15,
                                name: { zhCN: "自定义面板" },
                            },
                            { id: stat },
                            outVal,
                            stat,
                            "buff",
                        )
                    }
                }
            } else {
                for (const contribution of whiteBoxBasePanelSources(sourceContext, panelStats, helpers)) {
                    addSource(contribution.source, contribution.item, contribution.value, contribution.stat, "buff")
                }
                const key = shared && JSON.stringify(panelStats)
                const discSources = shared?.discs.get(key) ?? whiteBoxDriveDiscSources(sourceContext, panelStats, helpers)
                if (shared) shared.discs.set(key, discSources)
                for (const contribution of discSources) {
                    addSource(contribution.source, contribution.item, contribution.value, contribution.stat, "buff", {
                        sortSubOrder: contribution.sortSubOrder ?? 0,
                    })
                }
                const outPanelForRounding = sourceContext.outOfCombatPanel ?? sourceContext.outOfCombat?.panel ?? null
                const rawOutPanelForRounding = sourceContext.outOfCombat?.rawPanel ?? null
                if (outPanelForRounding && rawOutPanelForRounding) {
                    for (const [statKey, labelText] of [
                        ["hp", "局外生命值向上取整"],
                        ["atk", "局外攻击力向下取整"],
                    ]) {
                        if (!panelStats.includes(statKey)) continue
                        const rawVal = Number(rawOutPanelForRounding[statKey])
                        const roundedVal = Number(outPanelForRounding[statKey])
                        if (!Number.isFinite(rawVal) || !Number.isFinite(roundedVal)) continue
                        const delta = roundedVal - rawVal
                        if (Math.abs(delta) <= 1e-9) continue
                        const sign = delta >= 0 ? "+" : ""
                        addSource(
                            {
                                key: `rounding:outOfCombat:${statKey}`,
                                sourceType: "panel",
                                category: "panel",
                                categoryLabel: "局外取整",
                                order: 62,
                                name: { zhCN: labelText },
                            },
                            {
                                id: `rounding:${statKey}`,
                                displayValue: `${sign}${formatDamageNumber(delta, 4)}（${formatDamageNumber(rawVal, 4)} → ${formatDamageNumber(roundedVal, 0)}）`,
                            },
                            delta,
                            statKey,
                            "buff",
                        )
                    }
                }
            }
        }
    } else if (isFrozenRelease) {
        // 外部冻结快照的全局减防/减抗/失衡加成来自快照 buffTotals
        const frozenTotals = sourceContext.sourceBonusTotals ?? {}
        const frozenGlobalStats = [
            "enemyDefReduction",
            "enemyDefFlatReduction",
            "enemyResReduction",
            ...(element && helpers.resReductionKeyByElement?.[element] ? [helpers.resReductionKeyByElement[element]] : []),
            "stunDmgMultiplierBonus",
            "stunDmgMultiplierBonusAlways",
            "stunDmgMultiplierBonusCapAlways",
            "stunDmgMultiplierBonusFloorAlways",
        ]
        for (const statKey of frozenGlobalStats) {
            if (!modifierKinds.has(statKey)) continue
            const val = Number(frozenTotals[statKey] ?? 0)
            if (!val) continue
            addSource(
                {
                    key: `frozen:${statKey}`,
                    sourceType: "panel",
                    category: "panel",
                    categoryLabel: "冻结快照",
                    order: 65,
                    name: { zhCN: `${frozenName}｜原异常冻结增益` },
                },
                { id: statKey },
                val,
                statKey,
                "buff",
            )
        }
    }

    for (const stat of panelStats) {
        const value = Number(panel?.[stat] ?? 0)
        const knownContribution = rawSources
            .filter(source => source.sourceKey !== "panel" && source.stat === stat)
            .reduce((total, source) => total + Number(source.value ?? 0), 0)
        const remaining = value - knownContribution
        if (Math.abs(remaining) > 1e-6 * Math.max(1, Math.abs(value))) {
            addSource(
                isFrozenRelease
                    ? {
                        key: `panel:${stat}`,
                        sourceType: "panel",
                        category: "panel",
                        categoryLabel: "冻结快照",
                        order: 25,
                        name: { zhCN: `${frozenName}｜原异常冻结面板` },
                    }
                    : {
                        key: `panel:${stat}`,
                        sourceType: "panel",
                        name: { zhCN: "面板转换与其余加成" },
                    },
                { id: stat },
                remaining,
                stat,
                "panel",
            )
        }
    }

    const collectModifiers = (totals, targetEvent, lookupSourceByKey, fallbackSourcePrefix = "") => {
        const matched = matchedRow ?? [...modifierKinds].filter(Boolean)
            .flatMap(kind => helpers.matchingDamageModifiers(totals, targetEvent, kind))
        if (!matched.length) return
        const imbuementMax = Math.max(0, ...matched.filter(item => item.kind === "imbuementDmgBonus").map(item => item.value))
        const selectedImbuement = matched.find(item => item.kind === "imbuementDmgBonus" && item.value === imbuementMax)
        const stunFloorMax = Math.max(0, ...matched.filter(item => item.kind === "stunDmgMultiplierBonusFloorAlways").map(item => item.value))
        const selectedStunFloor = matched.find(item => item.kind === "stunDmgMultiplierBonusFloorAlways" && item.value === stunFloorMax)
        const modifierOccurrences = new Map()
        for (const modifier of matched) {
            if (modifier.kind === "imbuementDmgBonus" && modifier !== selectedImbuement) continue
            if (modifier.kind === "stunDmgMultiplierBonusFloorAlways" && modifier !== selectedStunFloor) continue
            const source = lookupSourceByKey
                ? sourceByKey.get(String(modifier.sourceKey ?? ""))
                : {
                    key: `frozenMod:${modifier.sourceKey ?? modifier.id ?? modifier.kind}`,
                    sourceType: "panel",
                    category: "panel",
                    categoryLabel: "冻结快照",
                    order: 68,
                    name: modifier.sourceName ?? { zhCN: `${fallbackSourcePrefix}原异常冻结增益` },
                }
            let value = modifier.value
            let modifierItem = modifier
            if (modifier.kind === "anomalyCritRatePerInitialMasteryAbove100") {
                const mastery = sourceContext.triggerOutOfCombatPanel?.anomalyMastery
                    ?? sourceContext.outOfCombatPanel?.anomalyMastery
                    ?? panel.anomalyMastery
                value = helpers.calculateInitialMasteryConvertedAnomalyCritRate(mastery, value)
                modifierItem = {
                    ...modifier,
                    displayValue: `${formatDamagePercent(value)}（掌控转换）`,
                }
            }
            const occKey = `${modifier.sourceKey ?? ""}:${modifier.id ?? modifier.kind}:${modifier.kind}`
            const occ = (modifierOccurrences.get(occKey) ?? 0) + 1
            modifierOccurrences.set(occKey, occ)
            addSource(source, modifierItem, value, modifier.kind, "buff", {
                uniqueSuffix: occ > 1 ? `m${occ}` : "",
            })
        }
    }

    if (isRelease) {
        const triggerOnlyTotals = sourceContext.triggerBonusTotals ?? helpers.releaseOnlyBonusTotals(bonusTotals)
        if (rowMeta.key === "crit.anomaly" || rowMeta.key === "skill.releaseMultiplier") {
            collectModifiers(triggerOnlyTotals, event, true)
        } else {
            const sourceEvent = { ...event, settlementType: "attribute", anomalyVariant: "normal" }
            const sourceTotals = sourceContext.sourceBonusTotals ?? helpers.releaseSourceBonusTotals(bonusTotals)
            collectModifiers(sourceTotals, sourceEvent, !isFrozenRelease, `${frozenName}｜`)
            collectModifiers(triggerOnlyTotals, event, true)
        }
    } else if (rowMeta.key === "bonus.damage"
        && event?.kind === "anomaly"
        && event?.settlementType === "attribute"
        && Array.isArray(event?.buildupContributors)
        && event.buildupContributors.length > 0
        && Array.isArray(sourceContext.result?.components)
        && sourceContext.result.components.length > 0) {
        collectModifiers(bonusTotals, event, true)
        const weightedOccurrences = new Map()
        for (const component of sourceContext.result.components) {
            const componentEvent = component?.input
            const share = Number(componentEvent?.buildupShare ?? 0)
            if (!componentEvent?.buildupSkillSource || !Number.isFinite(share) || share <= 0) continue
            const matched = [...modifierKinds].filter(Boolean)
                .flatMap(kind => helpers.matchingDamageModifiers(bonusTotals, componentEvent, kind))
                .filter(modifier => modifier?.target?.kind === "skill")
            for (const modifier of matched) {
                const source = sourceByKey.get(String(modifier.sourceKey ?? ""))
                const weightedValue = Number(modifier.value ?? 0) * share
                const occKey = `${modifier.sourceKey ?? ""}:${modifier.id ?? modifier.kind}:${modifier.kind}`
                const occ = (weightedOccurrences.get(occKey) ?? 0) + 1
                weightedOccurrences.set(occKey, occ)
                addSource(source, { ...modifier, displayValue: undefined }, weightedValue, modifier.kind, "buff", {
                    uniqueSuffix: `buildup${occ}`,
                })
            }
        }
    } else {
        collectModifiers(bonusTotals, event, true)
    }

    if (!sourceContext.modifiersOnly) {
        const input = (label, value, stat, displayValue) => addSource(
            { key: `input:${stat}`, sourceType: "input", name: label }, { id: stat, displayValue }, value, stat, "input")
        const target = sourceContext.result?.targetBreakdown ?? {}
        if (rowMeta.key === "target.defense") {
            input("敌方配置｜防御力", target.targetDefense, "targetDefense")
            input("等级系数", target.levelCoefficient, "levelCoefficient")
        }
        if (rowMeta.key === "target.resistance") input("敌方配置｜当前属性抗性", target.targetResistance, "targetResistance", formatDamagePercent(target.targetResistance))
        if (rowMeta.key === "target.stun") {
            const baseStunMultiplier = target.stunned || Number(target.stunDmgMultiplierBonusCapAlways ?? 0) > 0
                ? target.stunMultiplier
                : 1
            input("敌方配置｜失衡倍率", baseStunMultiplier, "stunMultiplier")
        }
        if (["skill.multiplier", "skill.sheerMultiplier"].includes(rowMeta.key)) {
            input(event.skillSource?.label ?? event.label ?? "手动技能倍率", Number(event.skillMultiplier), "skillMultiplier", formatDamagePercent(event.skillMultiplier))
        }
        if (rowMeta.key === "skill.polarizedAdditionalDamage") {
            input(
                event.additionalProficiencySkillSource?.label ?? "极性紊乱附加倍率",
                Number(event.additionalProficiencyMultiplier ?? 0),
                "additionalProficiencyMultiplier",
                formatDamagePercent(event.additionalProficiencyMultiplier),
            )
        }
        if (rowMeta.key === "target.level") {
            const effectiveLevel = isFrozenRelease
                ? (sourceContext.sourceAgentLevel ?? event.agentLevel)
                : event.agentLevel
            input(isFrozenRelease ? `${frozenName}｜角色等级` : "事件配置｜角色等级", effectiveLevel, "level")
        }
        if (rowMeta.key === "extra.count") input("事件配置｜次数", event.count, "count")
        if (rowMeta.key === "extra.damageScale") input("事件配置｜伤害比例", event.damageScale, "damageScale", formatDamagePercent(event.damageScale))
    }

    const merged = mergeWhiteBoxSources(rawSources, sourceContext, helpers.localizedName)
    const result = buildWhiteBoxSourceGroups(merged, rowMeta, sourceContext)
    if (reuse) shared.rows.set(cacheKey, { matched: matchedRow, result })
    return result
}

export function decorateWhiteBoxRows(rows = [], event, context = {}, rawHelpers) {
    const helpers = normalizedWhiteBoxHelpers(rawHelpers)
    return (rows ?? []).map((row, index) => {
        const label = String(row?.label ?? "")
        const known = WHITE_BOX_ROW_META[label] ?? {}
        const releaseFormulaKey = label.startsWith("异放公式：")
            ? `extra.releaseFormula.${label.slice("异放公式：".length)}`
            : ""
        const key = row?.key ?? known.key ?? (releaseFormulaKey || `row.${index}.${label || "unknown"}`)
        const group = row?.group ?? known.group ?? "extra"
        const formulaLines = Array.isArray(row?.formulaLines)
            ? [...row.formulaLines]
            : typeof row?.formula === "string" && row.formula.trim()
                ? row.formula.split(/\r?\n/u)
                : []
        const details = Array.isArray(row?.details) ? [...row.details] : []
        let compactFormulaLines = formulaLines
        if (row?.label === "分段明细" || String(row?.label ?? "").startsWith("异放公式：")) {
            details.push(...formulaLines)
            compactFormulaLines = []
        } else if (row?.label === "队伍异常评分") {
            const explanationLines = formulaLines.filter(line =>
                String(line).startsWith("丹所在队伍伤害的最大化")
                || String(line).startsWith("该结果用于比较丹的驱动盘方案"))
            if (explanationLines.length) {
                details.push(...explanationLines)
                compactFormulaLines = formulaLines.filter(line => !explanationLines.includes(line))
            }
        }
        if ((key === "result.finalDamage" || row?.label === "最终伤害")
            && typeof context.result?.displaySingleDamage === "number"
            && Number.isFinite(context.result.displaySingleDamage)) {
            const displaySingle = Number(context.result.displaySingleDamage)
            const singleTheoretical = Number(context.result.singleDamage ?? row?.value ?? 0)
            const eventCount = Number(context.result.count ?? event?.count ?? 1)
            const singleLine = Math.abs(eventCount - 1) <= 1e-9
                ? `实机单次跳字（向上取整）：${formatDamageNumber(displaySingle, 0)}（理论值 ${formatDamageNumber(singleTheoretical, 5)}）`
                : `实机单次跳字（向上取整）：${formatDamageNumber(displaySingle, 0)}（单次理论值 ${formatDamageNumber(singleTheoretical, 5)}；多次合计保留理论精度）`
            if (!details.includes(singleLine)) {
                details.push(singleLine)
            }
        }
        const isSegmentedParentRow = row?.displayValue === "分段" && row?.value === null
        const resolvedSources = isSegmentedParentRow
            ? { sources: [], sourceGroups: [] }
            : Array.isArray(row?.sources) && row.sources.length
                ? {
                    sources: row.sources,
                    sourceGroups: Array.isArray(row?.sourceGroups) ? row.sourceGroups : [],
                }
                : whiteBoxRowSources(known, event, context, helpers)
        return {
            ...row,
            ...(formulaLines.length || Array.isArray(row?.formulaLines) ? { formulaLines: compactFormulaLines } : {}),
            ...(details.length ? { details } : {}),
            key,
            group,
            groupLabel: WHITE_BOX_ROW_GROUPS[group] ?? WHITE_BOX_ROW_GROUPS.extra,
            summary: row?.summary ?? known.summary === true,
            priority: row?.priority ?? (known.summary ? 10 : 50),
            neutral: row?.neutral ?? (Number(row?.value) === 1 && group !== "result"),
            sources: resolvedSources.sources,
            sourceGroups: resolvedSources.sourceGroups,
        }
    })
}

export function decorateWhiteBoxEvent(event, context = {}, rawHelpers) {
    if (!event || !Array.isArray(event.whiteBoxRows)) return event
    const helpers = normalizedWhiteBoxHelpers(rawHelpers)
    const eventInput = event.input ?? event
    const isRelease = event.settlementType === "release" || eventInput?.settlementType === "release"
    const snapshot = isRelease ? (event.panelSnapshot?.sourceSnapshot ?? null) : null
    let rowContext = { ...context, result: event }
    if (isRelease) {
        rowContext.sharedSources = null
        const triggerOutOfCombatPanel = context.outOfCombatPanel ?? context.panel
        const triggerBonusTotals = helpers.releaseOnlyBonusTotals(context.bonusTotals ?? {})
        if (snapshot) {
            const frozenAgent = whiteBoxLookupAgent(snapshot.agentId, context)
            rowContext = {
                ...rowContext,
                frozen: true,
                frozenAgentName: helpers.localizedName(frozenAgent?.name, snapshot.agentId || "外部施加者"),
                panel: snapshot.panel ?? {},
                outOfCombatPanel: snapshot.outOfCombatPanel ?? snapshot.panel ?? {},
                triggerOutOfCombatPanel,
                sourceBonusTotals: helpers.releaseSourceBonusTotals(snapshot.buffTotals ?? {}),
                triggerBonusTotals,
                sourceAgentLevel: snapshot.agentLevel,
            }
        } else {
            rowContext = {
                ...rowContext,
                frozen: false,
                triggerOutOfCombatPanel,
                sourceBonusTotals: helpers.releaseSourceBonusTotals(context.bonusTotals ?? {}),
                triggerBonusTotals,
            }
        }
    }
    return {
        ...event,
        whiteBoxRows: decorateWhiteBoxRows(event.whiteBoxRows, eventInput, rowContext, helpers),
        ...(Array.isArray(event.components)
            ? { components: event.components.map(component => decorateWhiteBoxEvent(component, context, helpers)) }
            : {}),
    }
}
