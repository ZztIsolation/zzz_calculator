// Resolve constants once per set combination. Only the per-disc contributions
// go through the readers in the scoring loop. Each event belongs to this plan.
export function prepareFixedScoreParameters(panel, events, bonus) {
    const { base, bonusReaderForKey } = panel
    for (const event of events) {
        const { damageKey, resIgnoreKey, resistanceFixedOne } = event
        event.elementBonusReader = damageKey ? bonusReaderForKey(damageKey) : null
        event.cElementDmg = damageKey ? bonus(damageKey) : 0
        event.resIgnoreBonusReader = !resistanceFixedOne && resIgnoreKey ? bonusReaderForKey(resIgnoreKey) : null
        event.cResIgnore = !resistanceFixedOne && resIgnoreKey ? bonus(resIgnoreKey) : 0

        if (event.kind === "direct") {
            event.staticPreFactor = event.imbuementMultiplier * event.finalDamageMultiplier
                * event.stunMultiplier * event.damageScale * event.count
        } else if (event.kind === "sharp") {
            event.staticSharpFactor = event.effectiveSkillMultiplier
                * event.imbuementMultiplier * event.finalDamageMultiplier
                * (1 + Number(event.sharpDmgBonus ?? 0))
                * event.stunMultiplier * event.damageScale * event.count
        } else if (event.kind === "sheer") {
            event.staticSheerFactor = event.effectiveSkillMultiplier
                * event.imbuementMultiplier * event.finalDamageMultiplier
                * (1 + event.sheerDmgBonus)
                * event.stunMultiplier * event.damageScale * event.count
        }
    }

    const flat = stat => bonus(stat + "Flat")
        + Number(base[stat] ?? 0) * (bonus(stat + "Pct") + bonus(stat + "PctBase"))
    return {
        cCritRate: bonus("critRate"),
        cCritDmg: bonus("critDmg"),
        cAtkStatic: flat("atk"),
        cAtkPctOut: bonus("atkPctOutOfCombat"),
        cHpStatic: flat("hp"),
        cHpPctOut: bonus("hpPctOutOfCombat"),
        cDefStatic: flat("def"),
        cDefPctOut: bonus("defPctOutOfCombat"),
        cPenFlat: bonus("penFlat"),
        cPenRatio: bonus("penRatio"),
        cDmgBonus: bonus("dmgBonus"),
        cSheerForceFlat: bonus("sheerForceFlat"),
        cLacerationDmg: bonus("lacerationDmg"),
        cAllResIgnore: bonus("allResIgnore"),
        cAmPct: bonus("anomalyMasteryPct"),
        cAmFlat: bonus("anomalyMasteryFlat"),
        cApFlat: bonus("anomalyProficiencyFlat"),
        cApPerAm140: bonus("anomalyProficiencyPerMasteryAbove140"),
    }
}
