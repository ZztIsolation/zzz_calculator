import assert from "node:assert/strict"
import { maintenanceBuffCleaners } from "../backend/maintenance/buffCleaners.js"
import { createMaintenanceQueue } from "../backend/maintenance/catalogState.js"
import { migrateLegacySharpOverflowEffect } from "../core/legacySharpOverflow.js"

{
    const { cleanEffectRule } = maintenanceBuffCleaners(() => "generated")
    const rate = { id: "marrow-overflow-rate", stat: "sharpOverflowPerCritRate", value: 0.8 }
    const cap = { id: "marrow-overflow-cap", stat: "sharpOverflowCap", value: 40 }
    for (const remnant of [rate, { kind: cap.stat }, { id: cap.id }]) {
        assert.equal(cleanEffectRule(remnant), null)
        const partial = { effects: [remnant] }
        assert.equal(migrateLegacySharpOverflowEffect(partial), partial)
    }
    const next = migrateLegacySharpOverflowEffect({ effects: [rate, cap] })
    assert.equal(next.effects.length, 1)
    assert.equal(cleanEffectRule(next.effects[0]).id, "marrow-overflow-damage")
    assert.equal(cleanEffectRule({ stat: "sharpCritRate" }).stat, "critRate")
}

{
    const { cleanFieldBuff } = maintenanceBuffCleaners(prefix => prefix + "-id")
    const original = {
        id: "field.old", enabled: false, name: { zhCN: "修改后的场地" },
        period: { modeId: "defense", gameVersion: "3.3", phaseNo: 2 },
        effects: [{ stat: "atkPct", coverage: 0, value: 20 }], extra: "preserve",
    }
    const cleaned = cleanFieldBuff(original, { originalId: "field.original" })
    assert.equal(cleaned.id, "field.original")
    assert.equal(cleaned.extra, "preserve")
    assert.equal(cleaned.effects[0].coverage, 0)
    assert.equal(cleaned.enabled, false)
    assert.equal(cleaned.effects[0].id, "effect-id")
    assert.equal(original.effects[0].id, undefined)
    const queue = createMaintenanceQueue()
    const events = []
    const first = queue(async () => {
        events.push("first")
        await Promise.resolve()
        events.push("failed")
        throw new Error("failed request")
    })
    const second = queue(() => events.push("second"))
    await assert.rejects(first, /failed request/)
    await second
    assert.deepEqual(events, ["first", "failed", "second"])
}

console.log("standalone field cleaner and maintenance queue passed")
