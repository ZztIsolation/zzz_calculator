import { calculateInCombatPanel } from "../../core/calculator-core.js"
import { velinaOptimizerInput, velinaOptimizerStore } from "./velina-optimizer.js"

const syntheticId = "benchmark_conditional"
const passive = `agent:${syntheticId}.corePassive`

// A manual effect cannot provide an in-combat formula. Use a private agent
// with a real passive and leave the original Release fixture unchanged.
export function benchmarkCatalog(source) {
    const agent = structuredClone(source.agentsMap.get("velina"))
    agent.id = syntheticId
    const conditional = {
        id: "conditional", type: "formula", scope: "inCombat", stat: "dmgBonus", mode: "flat",
        target: { kind: "default" }, requirement: { eventStunned: true },
        source: { kind: "inCombatStat", stat: "critDmg", variable: "x", unit: "storedPercent" },
        formula: { expression: "x * 0.2", valueUnit: "storedPercent", parameters: {} },
    }
    agent.combatBuffs = { corePassive: { scope: "inCombat", effects: [conditional] } }
    return {
        ...source,
        agents: [...source.agents, agent],
        agentsMap: new Map([...source.agentsMap, [agent.id, agent]]),
    }
}

function checkConditional(catalog, { store, input }) {
    const driveDiscs = [1, 2, 3, 4, 5, 6].map(slot => store.driveDiscs.find(disc => disc.partition === slot))
    const evaluate = activeBuffIds => calculateInCombatPanel(catalog, {
        ...input, driveDiscs, combatBuffs: { activeBuffIds },
    }).damage.events.map(event => event.finalDamage)
    const [hit, wind] = evaluate([passive])
    const [baseHit, baseWind] = evaluate([])
    if (!(hit > baseHit && baseHit > 0 && wind === baseWind && wind > 0)) {
        throw new Error("Conditional benchmark must increase only the stunned direct hit")
    }
}

// Fixed inventories and inputs shared by the Node and browser benchmarks.
export function additionalScenarios(catalog, enableObjectiveScalarKernel) {
    const agent = catalog.agentsMap.get("velina")
    const energy = agent.combatBuffs.corePassive.effects.find(rule => rule.source?.kind === "outOfCombatStat")
    function scenario(id, rule, events) {
        const input = velinaOptimizerInput({
            ...(rule
                ? { combatBuffs: { activeBuffIds: [], manualEffects: [{ id, effects: [rule] }] } }
                : { agentId: syntheticId, combatBuffs: { activeBuffIds: [passive] } }),
            damage: { mode: "custom", selectedEventId: events[0].id, events },
        })
        Object.assign(input.settings, { disableParallel: true, enableObjectiveScalarKernel, topN: 10 })
        return { id, store: velinaOptimizerStore({ variants: 2, variableEnergy: true }), input }
    }
    const scenarios = [
        scenario("conditional-mixed", null, [
            { id: "hit", kind: "direct", damageElement: "wind", skillMultiplier: 1000, stunned: true, count: 1 },
            { id: "wind", kind: "anomaly", settlementType: "attribute", anomalyEffect: "wind_corrosion", stunned: false, count: 1 },
        ]),
        scenario("release-fallback", { ...energy, id: "nonlinear", formula: { expression: "x * x" } },
            velinaOptimizerInput().damage.events),
    ]
    checkConditional(catalog, scenarios[0])
    return scenarios
}
