import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createServer } from "node:net"
import * as fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { AgentMaintenanceHistory, agentRevision } from "../backend/agentMaintenance.js"

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const root = await fs.mkdtemp(path.join(os.tmpdir(), "zzz-agent-maintenance-api-"))
const dataDir = path.join(root, "data")
await fs.mkdir(dataDir)
for (const file of await fs.readdir(path.join(repo, "data"))) {
    if (file.endsWith(".json") && !file.startsWith("user_")) await fs.copyFile(path.join(repo, "data", file), path.join(dataDir, file))
}
const port = await new Promise((resolve, reject) => {
    const probe = createServer(); probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)) })
})
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ["backend/server.js"], {
    cwd: repo, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "development", MAINTENANCE_ENABLED: "true", ZZZ_CALCULATOR_DATA_DIR: dataDir },
})
let log = ""
server.stdout.on("data", chunk => { log += chunk })
server.stderr.on("data", chunk => { log += chunk })
const read = async () => (await (await fetch(`${base}/api/maintenance/catalog`)).json()).data
const write = async (item, headers = {}, method = "POST") => {
    const response = await fetch(`${base}/api/maintenance/agents${method === "DELETE" ? `/${item.id}` : ""}`, {
        method, headers: { "Content-Type": "application/json", Origin: base, ...headers },
        ...(method === "DELETE" ? {} : { body: JSON.stringify(item) }),
    })
    return { status: response.status, body: await response.json() }
}
const match = item => ({ "If-Match": `"${agentRevision(item)}"` })
const agentFile = path.join(dataDir, "agents.json")
try {
    let ready = false
    for (let i = 0; i < 100; i++) {
        try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break } } catch {}
        await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert(ready, log)
    const data = await read()
    const original = data.agents.agents.find(item => item.id === "velina")
    assert.equal(data.agentRevisions.velina, agentRevision(original))
    assert.equal((await write(original)).status, 428)
    assert.equal((await write(original, { "If-None-Match": "*" })).status, 412)
    const stale = structuredClone(original)
    delete stale.defaultCalculationConfig
    for (const profile of stale.anomalyReleaseProfiles) {
        delete profile.default
        if (profile.id === "micro_vortex") profile.default = true
    }
    stale.name.zhCN += " 旧草稿文本"
    const rejected = await write(stale, { "If-Match": `"${agentRevision(stale)}"` })
    assert.equal(rejected.status, 412)
    assert.deepEqual(rejected.body.currentItem.defaultCalculationConfig, original.defaultCalculationConfig)
    assert.equal((await new AgentMaintenanceHistory(dataDir).records()).length, 0)
    const textEdit = structuredClone(original)
    textEdit.name.zhCN += " 文本维护"
    textEdit.preferredDriveDiscs.defaultTwoPieceSetIds = ["moonlight_lullaby", "swing_jazz"]
    const preferredFourPieceSetId = textEdit.preferredDriveDiscs.defaultSetIds[0]
    const preferredFourPieceSet = data.driveDiscSets.sets.find(item => item.id === preferredFourPieceSetId)
    const preferredFourPieceRule = preferredFourPieceSet?.fourPiece?.selfBuff?.effects?.find(item => item.type === "stacked")
    if (preferredFourPieceRule) {
        textEdit.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs = {
            [`driveDisc4pc:${preferredFourPieceSetId}.self`]: {
                effects: {
                    [preferredFourPieceRule.id]: { stacks: 1, coverage: 0.5 },
                },
            },
        }
    }
    for (const invalid of [["missing_drive_disc"], "swing_jazz"]) {
        const rejectedPreference = await write({ ...textEdit, preferredDriveDiscs: { defaultTwoPieceSetIds: invalid } }, match(original))
        assert.equal(rejectedPreference.status, 400, JSON.stringify(rejectedPreference.body))
    }
    const saved = await write(textEdit, match(original))
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.equal(saved.body.agentRevision, agentRevision(saved.body.savedItem))
    assert.deepEqual(saved.body.savedItem.defaultCalculationConfig.events, original.defaultCalculationConfig.events)
    assert.deepEqual(saved.body.savedItem.defaultCalculationConfig.name, original.defaultCalculationConfig.name)
    assert.deepEqual(saved.body.savedItem.preferredDriveDiscs.defaultTwoPieceSetIds, ["moonlight_lullaby", "swing_jazz"])
    if (preferredFourPieceRule) {
        assert.deepEqual(
            saved.body.savedItem.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs[`driveDisc4pc:${preferredFourPieceSetId}.self`].effects[preferredFourPieceRule.id],
            { stacks: 1, coverage: 0.5 },
        )
    }
    assert.deepEqual((await read()).agents.agents.find(item => item.id === "velina").preferredDriveDiscs.defaultTwoPieceSetIds, ["moonlight_lullaby", "swing_jazz"])
    assert.equal((await write(original, match(original), "DELETE")).status, 412)

    // A disk edit must invalidate the revision, even without reloading the server catalog.
    const disk = JSON.parse(await fs.readFile(agentFile, "utf8"))
    const external = disk.agents.find(item => item.id === "velina")
    external.name.zhCN += " 外部修改"
    await fs.writeFile(agentFile, JSON.stringify(disk))
    assert.equal((await write(saved.body.savedItem, { "If-Match": `"${saved.body.agentRevision}"` })).status, 412)
    const current = (await read()).agents.agents.find(item => item.id === "velina")
    const other = disk.agents.find(item => item.id !== "velina")
    const otherEdit = structuredClone(other); otherEdit.name.zhCN += " 独立修改"
    assert.equal((await write(otherEdit, match(other))).status, 200)
    assert.equal((await read()).agentRevisions.velina, agentRevision(current))
    const first = { ...current, name: { zhCN: "并发一" } }
    const second = { ...current, name: { zhCN: "并发二" } }
    const concurrent = await Promise.all([write(first, match(current)), write(second, match(current))])
    assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 412])

    const clone = structuredClone(original); delete clone.id; delete clone.defaultCalculationConfig; delete clone.skillGroups
    const created = await write(clone, { "If-None-Match": "*" })
    assert.equal(created.status, 200, JSON.stringify(created.body))
    const createdItem = created.body.savedItem
    assert.equal((await write(createdItem, { "If-None-Match": "*" })).status, 412)
    assert.equal((await write(createdItem, match(createdItem), "DELETE")).status, 200)
    const afterDelete = await write(createdItem, match(createdItem))
    assert.equal(afterDelete.status, 412)
    assert.equal(afterDelete.body.currentItem, null)
    const history = await new AgentMaintenanceHistory(dataDir).records()
    assert.equal(history.filter(item => item.record.agentId === createdItem.id).length, 2)
    assert(history.every(item => item.record.status === "committed"))

    const preflight = await fetch(`${base}/api/maintenance/agents`, { method: "OPTIONS", headers: { Origin: base, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "If-Match" } })
    assert.match(preflight.headers.get("access-control-allow-headers"), /If-Match/)

    // Exercise actual catalog writes and reloads in this isolated temporary catalog.
    let critAgent = (await read()).agents.agents.find(item => item.id === "aria")
    const release = structuredClone(critAgent.defaultCalculationConfig.events[0])
    for (const critMode of ["expected", "crit", "nonCrit"]) {
        const events = [
            { id: "attribute", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", procCount: 1, count: 1, critMode },
            { id: "turbulence", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "corruption", elapsedSeconds: 0, count: 1, critMode },
            { ...release, id: "release", critMode },
        ]
        const candidate = { ...critAgent,
            defaultCalculationConfig: { mode: "custom", selectedEventId: "attribute", events },
            skillGroups: [{ id: "crit-outcomes", name: { zhCN: "暴击模式回读" }, defaultCount: 1, minCount: 0, step: 1, events }],
        }
        const outcome = await write(candidate, match(critAgent))
        assert.equal(outcome.status, 200, JSON.stringify(outcome.body))
        critAgent = (await read()).agents.agents.find(item => item.id === "aria")
        for (const rows of [critAgent.defaultCalculationConfig.events, critAgent.skillGroups[0].events]) {
            assert.deepEqual(rows.map(row => row.critMode), [critMode, critMode, critMode])
        }
    }

    // A broken history directory blocks mutation, rather than saving without evidence.
    const historyDirectory = path.join(dataDir, ".agent-history")
    await fs.rename(historyDirectory, `${historyDirectory}-held`)
    await fs.writeFile(historyDirectory, "unavailable")
    const beforeFailure = await fs.readFile(agentFile, "utf8")
    const latest = JSON.parse(beforeFailure).agents.find(item => item.id === "velina")
    const denied = await write({ ...latest, name: { zhCN: "不得落盘" } }, match(latest))
    assert(denied.status >= 400)
    assert.equal(await fs.readFile(agentFile, "utf8"), beforeFailure)
    await fs.rm(historyDirectory)
    await fs.rename(`${historyDirectory}-held`, historyDirectory)
    const jane = (await read()).agents.agents.find(item => item.id === "jane_doe")
    const editedJane = structuredClone(jane)
    editedJane.coreSkill.corePassiveScaling.levels[0].assaultCritRatePerAnomalyProficiencyPct = 0.09
    const janeSaved = await write(editedJane, match(jane))
    assert.equal(janeSaved.status, 200, JSON.stringify(janeSaved.body))
    const janeReread = (await read()).agents.agents.find(item => item.id === "jane_doe")
    const dynamicRule = janeReread.combatBuffs.corePassive.effects.find(rule => rule.formula?.parameterSources)
    assert.equal(dynamicRule.stat, "anomalyCritRate")
    assert.equal(dynamicRule.formula.parameters.rate, 0.09)
    assert.deepEqual(dynamicRule.target, { kind: "anomaly", settlementTypes: ["attribute", "turbulence", "release"], anomalyEffects: ["assault"] })
    assert.equal(janeReread.potentialVision.defaultLevel, 6)
    assert.deepEqual(janeReread.defaultCalculationConfig, jane.defaultCalculationConfig)
    const frenzy = janeReread.combatBuffs.skillBuffs.find(buff => buff.id === "frenzy")
    assert.deepEqual(frenzy.sourceSkillRef, { agentSkillId: "jane_doe", categoryId: "basic" })
    assert(frenzy.effects.some(rule => rule.stat === "atkFlat" && rule.source.kind === "inCombatStat"))

    // Saving an agent must preserve skillGroups[].orderSensitive: true instead of stripping it.
    const sunbringer = (await read()).agents.agents.find(item => item.id === "sunbringer")
    const sunbringerSaved = await write(structuredClone(sunbringer), match(sunbringer))
    assert.equal(sunbringerSaved.status, 200, JSON.stringify(sunbringerSaved.body))
    const sunbringerReread = (await read()).agents.agents.find(item => item.id === "sunbringer")
    assert.deepEqual(
        sunbringerReread.skillGroups.map(group => [group.id, Boolean(group.orderSensitive)]),
        [
            ["first_double", true],
            ["cinema6_double", true],
            ["first_single", true],
            ["preparation", false],
        ],
    )
    assert.equal(Object.hasOwn(sunbringerReread.skillGroups.find(group => group.id === "preparation"), "orderSensitive"), false)

    // Saving Banyue preserves addValue C2 buffModifiers and cross-source shared stackGroup across Additional Ability & C6.
    const banyue = (await read()).agents.agents.find(item => item.id === "banyue")
    const banyueSaved = await write(structuredClone(banyue), match(banyue))
    assert.equal(banyueSaved.status, 200, JSON.stringify(banyueSaved.body))
    const banyueReread = (await read()).agents.agents.find(item => item.id === "banyue")
    assert.equal(banyueReread.combatBuffs.additionalAbility.effects[0].stackGroup, "banyue_wisdom_king")
    assert.equal(banyueReread.combatBuffs.additionalAbility.effects[0].stackLabel?.zhCN, "明王层数")
    const rereadC2 = banyueReread.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2)
    assert.deepEqual(rereadC2.effects, [])
    assert.equal(rereadC2.buffModifiers.length, 2)
    assert.deepEqual(rereadC2.buffModifiers.map(m => [m.id, m.operation, m.value]), [
        ["banyue-c2-core-fire-dmg-extra", "addValue", 15],
        ["banyue-c2-core-crit-dmg-extra", "addValue", 15],
    ])
    const rereadC6 = banyueReread.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    assert.equal(rereadC6.effects[0].stackGroup, "banyue_wisdom_king")
    assert.equal(rereadC6.effects[0].stackLabel?.zhCN, "明王层数")
    assert.equal(rereadC6.effects[1].id, "banyue-c6-topple-peak-multiplier")
    assert.equal(rereadC6.effects[1].value, 600)

    // Maintenance API must reject addValue targeting skill rows (single or multi-target) without mutating disk,
    // while continuing to accept Claret C1 multiplyResolvedValue on skill rows.
    const banyueDiskBeforeReject = await fs.readFile(agentFile, "utf8")
    for (const badTargets of [
        { targetBuffIds: ["skill:banyue:basic:basic_topple_peak"], targetEffectIds: ["damage"] },
        { targetBuffIds: ["agent:banyue.corePassive", "skill:banyue:basic:basic_topple_peak"], targetEffectIds: ["banyue-core-fire-dmg", "damage"] },
    ]) {
        const badBanyue = structuredClone(banyueReread)
        badBanyue.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers = [{
            id: "test-banyue-skill-add",
            label: { zhCN: "非法技能加算" },
            operation: "addValue",
            value: 15,
            ...badTargets,
        }]
        const rejected = await write(badBanyue, match(banyueReread))
        assert.equal(rejected.status, 400, JSON.stringify(rejected.body))
        assert.ok(JSON.stringify(rejected.body).includes("不支持技能倍率行"), JSON.stringify(rejected.body))
        assert.equal(await fs.readFile(agentFile, "utf8"), banyueDiskBeforeReject, "Rejected addValue on skill row must not mutate disk")
    }
    // Publishing a committed agent a second time must not create another revision record.
    const rulesFile = path.join(dataDir, "stat_rules.json")
    const validRules = await fs.readFile(rulesFile)
    const agentHistory = new AgentMaintenanceHistory(dataDir)
    const historyBefore = await agentHistory.records()
    const agent = (await read()).agents.agents.find(item => item.id === "velina")
    const renamed = { ...agent, name: { zhCN: "待刷新角色" } }
    await fs.writeFile(rulesFile, "{broken")
    const pending = await write(renamed, match(agent))
    assert.equal(pending.status, 200)
    assert.equal(pending.body.catalogRefreshRequired, true)
    assert.equal(pending.body.agentRevision, agentRevision(pending.body.savedItem))
    assert.equal((await write(renamed, match(agent))).status, 412)
    await fs.writeFile(rulesFile, validRules)
    for (let count = 0; count < 2; count++) {
        assert.equal((await fetch(`${base}/api/maintenance/refresh-catalog`, { method: "POST" })).status, 200)
    }
    const afterRefresh = await agentHistory.records()
    assert.equal(afterRefresh.length, historyBefore.length + 1)
    assert.equal(afterRefresh.filter(item => item.record.afterRevision === pending.body.agentRevision
        && item.record.status === "committed").length, 1)
    assert.equal((await read()).agentRevisions.velina, pending.body.agentRevision)

    const claret = (await read()).agents.agents.find(item => item.id === "claret")
    const claretSaved = await write(structuredClone(claret), match(claret))
    assert.equal(claretSaved.status, 200, JSON.stringify(claretSaved.body))

    console.log("agent maintenance API: conditional writes, disk revisions, concurrent saves, deletion, history failure: ok")
} finally {
    if (server.exitCode === null) {
        const closed = new Promise(resolve => server.once("close", resolve)); server.kill(); await closed
    }
    await fs.rm(root, { recursive: true, force: true })
}
