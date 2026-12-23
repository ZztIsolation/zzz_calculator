import assert from "node:assert/strict"
import { maintenanceBuffCleaners } from "../backend/maintenance/buffCleaners.js"
import { createMaintenanceQueue } from "../backend/maintenance/catalogState.js"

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
