import { characterStore } from "./pr81-characters.js"

export function priorityCutoffCase(catalog) {
    const agentId = "lucy"
    const ownerId = "second"
    const store = characterStore(1)
    for (const disc of store.driveDiscs) disc.ownerId = ownerId
    const first = store.driveDiscs.shift()
    const variant = (sequence, atkFlat, critRate, critDmg = 4.8) => ({
        ...first, id: "order-" + sequence, source: { type: "scanner", sequence },
        subStats: [
            { stat: "atkFlat", value: atkFlat }, { stat: "critRate", value: critRate },
            { stat: "critDmg", value: critDmg },
        ],
    })
    // Only 1, 2 and 3 reach 2954 ATK. Crit rate puts 1 ahead of the
    // stronger 3, then damage breaks the tie between 3 and 2.
    // The nine higher-damage misses tie across ranks 10 and 11.
    store.driveDiscs.push(
        ...Array.from({ length: 9 }, (_, i) => variant(12 - i, 19, 12, 14.4)),
        variant(2, 38, 4.8), variant(3, 57, 4.8, 19.2),
        { ...variant(1, 38, 7.2), reservedForAgentId: agentId },
        { ...variant(0, 76, 12), ownerId: "default" },
        { ...variant(15, 76, 12), reservedForAgentId: "nicole" },
        { ...variant(16, 76, 12), excludedForAgentIds: [agentId] },
    )
    const input = {
        ownerId, agentId, coreSkillLevel: "F", wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId).id,
        damage: catalog.agentsMap.get(agentId).defaultCalculationConfig,
        settings: {
            fourPieceSetIds: [first.setId], twoPieceSetIds: ["hormone_punk"], mainStatLimits: { 4: [], 5: [], 6: [] },
            objectiveMode: "priority", optimizationPriorities: [
                { type: "reach", stat: "atk", value: 2954 },
                { type: "maximize", stat: "critRate" }, { type: "output" },
            ],
        },
    }
    return {
        label: "priority cutoff", catalog, store, input, targets: { atk: 2954 },
        expectedCount: 10, expectedCombinations: 12,
        expectedFirstSlotIds: [1, 3, 2, 4, 5, 6, 7, 8, 9, 10].map(i => "order-" + i),
    }
}
