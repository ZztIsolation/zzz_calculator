import {
    defenseWhiteBoxRow, finalDamageWhiteBoxRow, formatDamageNumber, formatDamagePercent,
    imbuementWhiteBoxRow, resistanceWhiteBoxRow, stunWhiteBoxRow,
} from "./damageWhiteBox.js"
import { directCritWhiteBoxFormula } from "./guaranteedCrit.js"
import { PANEL_STAT_ROUNDING_EPSILON } from "./panelNumbers.js"

const DAMAGE_ELEMENT_LABELS = {
    physical: "物理",
    fire: "火",
    ice: "冰",
    electric: "电",
    ether: "以太",
    wind: "风",
    lumiflux: "流明",
}

export function damageElementLabel(damageElement) {
    return DAMAGE_ELEMENT_LABELS[damageElement] ?? damageElement
}

export function critDmgBonusWhiteBoxText(skillTargetedCritDmgBonus, elementCritDmgBonus) {
    return [
        skillTargetedCritDmgBonus ? `定向暴击伤害 ${formatDamagePercent(skillTargetedCritDmgBonus)}` : "",
        elementCritDmgBonus ? `属性伤害暴击伤害 ${formatDamagePercent(elementCritDmgBonus)}` : "",
    ].filter(Boolean).join(" + ")
}

export function critRateBonusWhiteBoxText(skillTargetedCritRateBonus) {
    return skillTargetedCritRateBonus
        ? `定向暴击率 ${formatDamagePercent(skillTargetedCritRateBonus)}`
        : ""
}

export function directDamageWhiteBoxRows({ event, damageBasisValue, outOfCombatPanel = null, rawOutOfCombatPanel = null, critMultiplier, critRateForDamage, baseCritRateForDamage = critRateForDamage, guaranteedCritCoverage = 0, overlapCritDmgContribution = 0, critDmg, baseCritDmg, skillTargetedCritRateBonus = 0, skillTargetedCritDmgBonus, elementCritDmgBonus, selectedDmgBonus, directDamageBonus, dmgMultiplier, imbuementMultiplier = 1, finalDamageMultiplier = 1, targetBreakdown, skillMultiplierBonus, skillMultiplierScaleBonus = 0, effectiveSkillMultiplier, hp = 0, hpDamageMultiplier = 0, additionalHpDamage = 0, finalDamage, singleDamage }) {
    const critModeLabel = {
        expected: "期望",
        crit: "暴击",
        nonCrit: "非暴击",
    }[event.critMode]
    const damageElementText = damageElementLabel(event.damageElement)
    const critRateBonusText = critRateBonusWhiteBoxText(skillTargetedCritRateBonus)
    const critDmgBonusText = critDmgBonusWhiteBoxText(skillTargetedCritDmgBonus, elementCritDmgBonus)
    const outAtk = Number(outOfCombatPanel?.atk ?? damageBasisValue)
    const rawOutAtk = Number(rawOutOfCombatPanel?.atk ?? outAtk)
    const inCombatAtkDelta = Number(damageBasisValue) - outAtk
    const hasOutAtkRounding = Math.abs(rawOutAtk - outAtk) > PANEL_STAT_ROUNDING_EPSILON
    const hasInCombatAtkDelta = Math.abs(inCombatAtkDelta) > PANEL_STAT_ROUNDING_EPSILON
    const atkFormula = hasOutAtkRounding || hasInCombatAtkDelta
        ? `局外攻击力 ${hasOutAtkRounding ? `${formatDamageNumber(rawOutAtk, 4)} → ${formatDamageNumber(outAtk, 0)}（向下取整）` : formatDamageNumber(outAtk, 0)}${hasInCombatAtkDelta ? ` ${inCombatAtkDelta >= 0 ? "+" : "-"} 局内增量 ${formatDamageNumber(Math.abs(inCombatAtkDelta), 4)}` : ""}`
        : "来自局内面板攻击力"
    const outHp = Number(outOfCombatPanel?.hp ?? hp)
    const rawOutHp = Number(rawOutOfCombatPanel?.hp ?? outHp)
    const inCombatHpDelta = Number(hp) - outHp
    const hasOutHpRounding = Math.abs(rawOutHp - outHp) > PANEL_STAT_ROUNDING_EPSILON
    const hasInCombatHpDelta = Math.abs(inCombatHpDelta) > PANEL_STAT_ROUNDING_EPSILON
    const hpFormula = hasOutHpRounding || hasInCombatHpDelta
        ? `局外生命值 ${hasOutHpRounding ? `${formatDamageNumber(rawOutHp, 4)} → ${formatDamageNumber(outHp, 0)}（向上取整）` : formatDamageNumber(outHp, 0)}${hasInCombatHpDelta ? ` ${inCombatHpDelta >= 0 ? "+" : "-"} 局内生命增量 ${formatDamageNumber(Math.abs(inCombatHpDelta), 4)}` : ""}`
        : "局内生命值"
    const hasHpAdditional = Number(hpDamageMultiplier) !== 0
    const baseDamageFormula = hasHpAdditional
        ? `(${formatDamageNumber(damageBasisValue)} × ${formatDamagePercent(effectiveSkillMultiplier)} + ${formatDamageNumber(hp)} × ${formatDamagePercent(hpDamageMultiplier)})`
        : `${formatDamageNumber(damageBasisValue)} × ${formatDamagePercent(effectiveSkillMultiplier)}`
    const rows = [
        {
            label: event.damageBasis === "anomalyProficiency" ? "局内异常精通" : "局内攻击力",
            formula: event.damageBasis === "anomalyProficiency" ? "本次伤害以局内异常精通为基础值" : atkFormula,
            value: damageBasisValue,
            displayValue: formatDamageNumber(damageBasisValue, 4),
        },
        {
            label: "技能倍率",
            formula: skillMultiplierScaleBonus
                ? `${event.skillSource?.label ?? event.label ?? "本次直伤倍率"}：${formatDamagePercent(event.skillMultiplier)} × (1 + 倍率乘算 ${formatDamagePercent(skillMultiplierScaleBonus)})${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`
                : event.skillSource
                ? `${event.skillSource.label} ${event.skillSource.levelLabel ?? `LV${event.skillSource.level}`}${skillMultiplierBonus ? `：基础倍率 ${formatDamagePercent(event.skillMultiplier)} + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`
                : `${event.label ?? "本次直伤倍率"}${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`,
            value: effectiveSkillMultiplier,
            displayValue: formatDamagePercent(effectiveSkillMultiplier),
        },
        ...(hasHpAdditional
            ? [{
                label: "生命附加伤害",
                formula: `${hpFormula} ${formatDamageNumber(hp, 4)} × 生命附加倍率 ${formatDamagePercent(hpDamageMultiplier)}（不受技能倍率加算/乘算影响）`,
                value: additionalHpDamage,
                displayValue: formatDamageNumber(additionalHpDamage),
            }, {
                label: "直伤基础伤害",
                formula: baseDamageFormula,
                value: damageBasisValue * effectiveSkillMultiplier + additionalHpDamage,
                displayValue: formatDamageNumber(damageBasisValue * effectiveSkillMultiplier + additionalHpDamage),
            }]
            : []),
        {
            label: "暴击乘区",
            formula: directCritWhiteBoxFormula({
                critMode: event.critMode,
                critModeLabel,
                baseCritRate: baseCritRateForDamage,
                critRateForDamage,
                baseCritDmg,
                critDmg,
                critRateBonusText,
                critDmgBonusText,
                guaranteedCritCoverage,
                overlapCritDmgContribution,
                formatDamagePercent,
                formatDamageNumber,
            }),
            value: critMultiplier,
            displayValue: formatDamageNumber(critMultiplier, 4),
        },
        {
            label: "增伤乘区",
            formula: `1 + 通用/属性增伤 ${formatDamagePercent(selectedDmgBonus)}${directDamageBonus ? ` + 技能目标增伤 ${formatDamagePercent(directDamageBonus)}` : ""}`,
            value: dmgMultiplier,
            displayValue: formatDamageNumber(dmgMultiplier, 4),
        },
        defenseWhiteBoxRow(targetBreakdown),
        resistanceWhiteBoxRow({ targetBreakdown, damageElementText }),
        stunWhiteBoxRow(targetBreakdown),
        imbuementWhiteBoxRow(imbuementMultiplier),
    ]
    if (finalDamageMultiplier !== 1) {
        rows.push(finalDamageWhiteBoxRow(finalDamageMultiplier))
    }
    if (event.damageScale !== 1) {
        rows.push({
            label: "伤害比例",
            formula: event.lockedByCinemaLevel > 0
                ? `该招式需 ${event.lockedByCinemaLevel} 影及以上解锁，当前影画未触发`
                : event.skillSource?.requiresStun && !event.stunned
                    ? "目标未失衡，本次攻击未触发"
                    : `本次额外伤害为原伤害的 ${formatDamagePercent(event.damageScale)}`,
            value: event.damageScale,
            displayValue: formatDamagePercent(event.damageScale),
        })
    }
    if (event.count !== 1) {
        rows.push({
            label: "事件次数",
            formula: "单次伤害 × 次数",
            value: event.count,
            displayValue: formatDamageNumber(event.count),
        })
    }
    rows.push({
        label: "最终伤害",
        formula: event.count === 1
            ? `${baseDamageFormula} × ${formatDamageNumber(critMultiplier, 4)} × ${formatDamageNumber(dmgMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.defenseMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.resistanceMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.activeStunMultiplier, 4)} × ${formatDamageNumber(imbuementMultiplier, 4)}${finalDamageMultiplier !== 1 ? ` × ${formatDamageNumber(finalDamageMultiplier, 4)}` : ""}${event.damageScale !== 1 ? ` × ${formatDamagePercent(event.damageScale)}` : ""}`
            : `${formatDamageNumber(singleDamage)} × ${formatDamageNumber(event.count)}`,
        value: finalDamage,
        displayValue: formatDamageNumber(finalDamage),
    })
    return rows
}
