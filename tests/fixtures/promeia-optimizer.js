export function promeiaOptimizerInput() {
    return {
        agentId: "promeia",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1964",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:promeia.corePassive",
                "agent:promeia.additionalAbility",
                "wEngine:zzz_wiki_1964.self",
                "driveDisc4pc:zzz_wiki_1906.self",
            ],
        },
        damage: {
            mode: "custom",
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, special: 12, chain: 12 },
            selectedEventId: "release",
            events: [
                {
                    id: "release",
                    kind: "anomaly",
                    settlementType: "release",
                    anomalyEffect: "shatter",
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                    triggerActorRef: {
                        agentId: "promeia",
                        profileId: "promeia_merciless_judgment_release",
                    },
                    anomalySource: {
                        actorRef: { agentId: "promeia" },
                    },
                },
            ],
        },
        settings: {
            fourPieceSetId: "zzz_wiki_1906",
            twoPieceSetId: "phaethons_melody",
            algorithm: "exact-super-bound",
            objective: "damage",
            topN: 10,
            mainStatLimits: {
                4: ["anomalyProficiency"],
                5: ["iceDmg"],
                6: ["atkPct", "anomalyMastery"],
            },
        },
    }
}

export function promeiaOptimizerStore({ variants = 2, dualSets = false } = {}) {
    const main = [
        null,
        ["hpFlat", 2200],
        ["atkFlat", 316],
        ["defFlat", 184],
        ["anomalyProficiency", 92],
        ["iceDmg", 30],
        ["atkPct", 30],
    ]
    const driveDiscs = []
    const pushDisc = (slot, variant, setId, idPrefix) => {
        const [stat, value] = slot === 6 && variant % 2 ? ["anomalyMastery", 30] : main[slot]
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
            ].filter(s => s.stat !== stat),
            source: { type: "test", sequence: slot * 100 + variant },
        })
    }
    if (dualSets) {
        for (let slot = 1; slot <= 6; slot++) {
            for (const setId of ["zzz_wiki_1906", "phaethons_melody"]) {
                const idPrefix = `promeia-${setId === "zzz_wiki_1906" ? "four" : "two"}`
                for (let variant = 0; variant < variants; variant++) pushDisc(slot, variant, setId, idPrefix)
            }
        }
    } else {
        for (let slot = 1; slot <= 6; slot++) {
            for (let variant = 0; variant < variants; variant++) {
                pushDisc(slot, variant, slot <= 4 ? "zzz_wiki_1906" : "phaethons_melody", "promeia")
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
