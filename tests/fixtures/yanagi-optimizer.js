export function yanagiOptimizerInput({ cinemaLevel = 0, polarizedRatioPct = null } = {}) {
    const ratioPct = polarizedRatioPct ?? (cinemaLevel >= 6 ? 80 : cinemaLevel >= 2 ? 50 : 15)
    const thrustCount = cinemaLevel >= 6 ? 10 : cinemaLevel >= 2 ? 6 : 2
    return {
        agentId: "tsukishiro_yanagi",
        coreSkillLevel: "F",
        cinemaLevel,
        wEngineId: "zzz_wiki_915",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:tsukishiro_yanagi.corePassive",
                "agent:tsukishiro_yanagi.additionalAbility",
                "agent:tsukishiro_yanagi.skill.stance_jougen",
                "agent:tsukishiro_yanagi.skill.stance_kagen",
                "wEngine:zzz_wiki_915.self",
                "driveDisc4pc:chaos_jazz.self",
            ],
        },
        damage: {
            mode: "custom",
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
            selectedEventId: "yanagi_ex_polarized_disorder",
            events: [
                {
                    id: "yanagi_shock_disorder",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "normal",
                    elapsedSeconds: 0,
                    count: 1,
                    stunned: true,
                },
                {
                    id: "yanagi_ex_thrust",
                    kind: "direct",
                    count: thrustCount,
                    stunned: true,
                    critMode: "expected",
                    skillRef: {
                        agentSkillId: "tsukishiro_yanagi",
                        categoryId: "special",
                        moveId: "special_lunar_eclipse",
                        rowId: "thrust_damage",
                    },
                },
                {
                    id: "yanagi_ex_plunge",
                    kind: "direct",
                    count: 2,
                    stunned: true,
                    critMode: "expected",
                    skillRef: {
                        agentSkillId: "tsukishiro_yanagi",
                        categoryId: "special",
                        moveId: "special_lunar_eclipse",
                        rowId: "plunge_damage",
                    },
                },
                {
                    id: "yanagi_ultimate_direct",
                    kind: "direct",
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                    skillRef: {
                        agentSkillId: "tsukishiro_yanagi",
                        categoryId: "chain",
                        moveId: "ultimate_raiei_tenge",
                        rowId: "damage",
                    },
                },
                {
                    id: "yanagi_ex_polarized_disorder",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    polarizedRatioPct: ratioPct,
                    additionalProficiencySkillRef: {
                        agentSkillId: "tsukishiro_yanagi",
                        categoryId: "special",
                        moveId: "special_lunar_eclipse",
                        rowId: "polarized_ap_bonus",
                    },
                    elapsedSeconds: 2,
                    count: 2,
                    stunned: true,
                },
                {
                    id: "yanagi_ult_polarized_disorder",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    polarizedRatioPct: 15,
                    additionalProficiencySkillRef: {
                        agentSkillId: "tsukishiro_yanagi",
                        categoryId: "chain",
                        moveId: "ultimate_raiei_tenge",
                        rowId: "polarized_ap_bonus",
                    },
                    elapsedSeconds: 2,
                    count: 1,
                    stunned: true,
                },
            ],
        },
        settings: {
            fourPieceSetId: "chaos_jazz",
            twoPieceSetId: "freedom_blues",
            algorithm: "exact-super-bound",
            objective: "damage",
            topN: 10,
            mainStatLimits: {
                4: ["anomalyProficiency", "atkPct"],
                5: ["electricDmg", "penRatio"],
                6: ["anomalyMastery", "atkPct"],
            },
        },
    }
}

export function yanagiOptimizerStore({ variants = 2, dualSets = false } = {}) {
    const main = [
        null,
        ["hpFlat", 2200],
        ["atkFlat", 316],
        ["defFlat", 184],
        ["anomalyProficiency", 92],
        ["electricDmg", 30],
        ["atkPct", 30],
    ]
    const driveDiscs = []
    const pushDisc = (slot, variant, setId, idPrefix) => {
        let [stat, value] = main[slot]
        if (slot === 4 && variant % 2 === 1) [stat, value] = ["atkPct", 30]
        if (slot === 5 && variant % 2 === 1) [stat, value] = ["penRatio", 24]
        if (slot === 6 && variant % 2 === 1) [stat, value] = ["anomalyMastery", 30]
        driveDiscs.push({
            id: `${idPrefix}-${slot}-${variant}`,
            ownerId: "default",
            partition: slot,
            setId,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: "atkPct", value: 3 + variant * 6 },
                { stat: "anomalyProficiency", value: 9 + (1 - (variant % 2)) * 18 },
                { stat: "penFlat", value: slot + variant * (9 + 2 ** slot / 100) },
            ].filter(item => item.stat !== stat),
            source: { type: "test", sequence: slot * 100 + variant },
        })
    }
    if (dualSets) {
        for (let slot = 1; slot <= 6; slot++) {
            for (const setId of ["chaos_jazz", "freedom_blues"]) {
                const idPrefix = `yanagi-${setId === "chaos_jazz" ? "four" : "two"}`
                for (let variant = 0; variant < variants; variant++) pushDisc(slot, variant, setId, idPrefix)
            }
        }
    } else {
        for (let slot = 1; slot <= 6; slot++) {
            for (let variant = 0; variant < variants; variant++) {
                pushDisc(slot, variant, slot <= 4 ? "chaos_jazz" : "freedom_blues", "yanagi")
            }
        }
    }
    return {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "Synthetic" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs,
    }
}
