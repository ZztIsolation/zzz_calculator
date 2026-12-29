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
function fetchLocal(pathname, options = {}) {
    return fetch(`${base}${pathname}`, {
        ...options,
        headers: { ...options.headers, Connection: "close" },
    })
}
const server = spawn(process.execPath, ["backend/server.js"], {
    cwd: repo, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "development", MAINTENANCE_ENABLED: "true", ZZZ_CALCULATOR_DATA_DIR: dataDir },
})
let log = ""
server.stdout.on("data", chunk => { log += chunk })
server.stderr.on("data", chunk => { log += chunk })
const read = async () => (await (await fetchLocal("/api/maintenance/catalog")).json()).data
const write = async (item, headers = {}, method = "POST") => {
    const response = await fetchLocal(`/api/maintenance/agents${method === "DELETE" ? `/${item.id}` : ""}`, {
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
        try { if ((await fetchLocal("/api/health")).ok) { ready = true; break } } catch {}
        await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert(ready, log)
    const data = await read()
    {
        const qianxia = data.agents.agents.find(item => item.id === "qianxia")
        const c6 = agent => agent.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 6)
        const rate = agent => c6(agent).effects.find(rule => rule.stat === "critRate")
        const broken = structuredClone(qianxia)
        rate(broken).pairedCritDmgEffectIds = ["missing"]
        const before = await fs.readFile(agentFile)
        const rejectedPair = await write(broken, match(qianxia))
        assert.equal(rejectedPair.status, 400)
        assert.match(rejectedPair.body.error, /同一 Buff/)
        assert.deepEqual(await fs.readFile(agentFile), before)
    }
    {
        const historyStore = new AgentMaintenanceHistory(dataDir)
        const diskRina = JSON.parse(await fs.readFile(agentFile, "utf8")).agents.find(item => item.id === "rina")
        const beforeBytes = await fs.readFile(agentFile)
        const beforeRevision = agentRevision(diskRina)
        const beforeHistoryCount = (await historyStore.records()).length
        const assertUnchanged = async label => {
            assert.deepEqual(await fs.readFile(agentFile), beforeBytes, `${label}: agents.json must stay byte-identical`)
            const afterDiskRina = JSON.parse(await fs.readFile(agentFile, "utf8")).agents.find(item => item.id === "rina")
            assert.equal(agentRevision(afterDiskRina), beforeRevision, `${label}: disk revision unchanged`)
            assert.equal((await historyStore.records()).length, beforeHistoryCount, `${label}: history count unchanged`)
        }
        for (const [slot, badStat] of [[4, "penRatio"], [5, "anomalyMastery"], [6, "critRate"]]) {
            for (const format of ["mainStatLimits", "mainStats"]) {
                const draft = structuredClone(diskRina)
                const preferred = structuredClone(draft.preferredDriveDiscs ?? {})
                if (format === "mainStats") {
                    preferred.mainStats = { ...preferred.mainStatLimits, [slot]: [badStat] }
                    delete preferred.mainStatLimits
                } else {
                    preferred.mainStatLimits = { ...preferred.mainStatLimits, [slot]: [badStat] }
                }
                draft.preferredDriveDiscs = preferred
                // Forged request pools claim the misplaced stat is legal for this slot.
                draft.statRules = { driveDisc: { mainStatPools: { [slot]: [badStat] } } }
                const res = await write(draft, match(diskRina))
                const label = `slot ${slot} ${badStat} (${format})`
                assert.equal(res.status, 400, `${label}: expected 400, got ${res.status} ${String(res.body?.error ?? res.body?.code ?? "").slice(0, 300)}`)
                const errorText = JSON.stringify(res.body)
                assert.match(errorText, /mainStatLimits/, `${label}: error should locate mainStatLimits`)
                assert.match(errorText, new RegExp(`mainStatLimits[^0-9]{0,10}${slot}(?![0-9])`), `${label}: error should locate slot ${slot}: ${errorText}`)
                await assertUnchanged(label)
            }
        }
        const staleRina = { ...structuredClone(diskRina), name: { ...diskRina.name, zhCN: `${diskRina.name.zhCN} 过期草稿` } }
        assert.notEqual(agentRevision(staleRina), beforeRevision)
        const misplacedDraft = structuredClone(diskRina)
        misplacedDraft.preferredDriveDiscs = {
            ...misplacedDraft.preferredDriveDiscs,
            mainStatLimits: { ...misplacedDraft.preferredDriveDiscs?.mainStatLimits, 4: ["penRatio"] },
        }
        const staleConflict = await write(misplacedDraft, match(staleRina))
        assert.equal(staleConflict.status, 412, `stale If-Match should win over 400 validation: ${String(staleConflict.body?.error ?? staleConflict.body?.code ?? "").slice(0, 300)}`)
        await assertUnchanged("stale If-Match")
    }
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

    const preflight = await fetchLocal("/api/maintenance/agents", { method: "OPTIONS", headers: { Origin: base, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "If-Match" } })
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
        assert.equal((await fetchLocal("/api/maintenance/refresh-catalog", { method: "POST" })).status, 200)
    }
    const afterRefresh = await agentHistory.records()
    assert.equal(afterRefresh.length, historyBefore.length + 1)
    assert.equal(afterRefresh.filter(item => item.record.afterRevision === pending.body.agentRevision
        && item.record.status === "committed").length, 1)
    assert.equal((await read()).agentRevisions.velina, pending.body.agentRevision)

    const claret = (await read()).agents.agents.find(item => item.id === "claret")
    const claretSaved = await write(structuredClone(claret), match(claret))
    assert.equal(claretSaved.status, 200, JSON.stringify(claretSaved.body))

    // 4D rina / kafka / nicole isolated HTTP sandbox: expanded save roundtrip, single-source edit, runtimeParameter roundtrip, reverse-reference rejections.
    {
        const httpJson = async (pathname, options = {}) => {
            const response = await fetchLocal(pathname, {
                ...options,
                headers: { Origin: base, ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers ?? {}) },
            })
            const body = await response.json().catch(() => ({}))
            return { status: response.status, body }
        }
        const agentPost = async item => {
            const latest = await read()
            const currentDisk = latest.agents.agents.find(a => a.id === item.id)
            return httpJson("/api/maintenance/agents", {
                method: "POST",
                headers: { "If-Match": `"${agentRevision(currentDisk)}"` },
                body: JSON.stringify(item),
            })
        }
        const diskAgents = async () => JSON.parse(await fs.readFile(path.join(dataDir, "agents.json"), "utf8")).agents
        const diskGroups = async () => JSON.parse(await fs.readFile(path.join(dataDir, "combat_buffs.json"), "utf8")).teammates
        const refreshExpanded = async () => {
            await httpJson("/api/maintenance/refresh-catalog", { method: "POST" })
            const res = await httpJson("/api/catalog")
            return res.body
        }
        const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)

        const expanded0 = await refreshExpanded()
        for (const agentId of ["rina", "kafka", "nicole"]) {
            const beforeRaw = (await diskAgents()).find(a => a.id === agentId)
            const res = await agentPost(expanded0.agents.find(a => a.id === agentId))
            assert.equal(res.status, 200, JSON.stringify(res.body))
            const afterRaw = (await diskAgents()).find(a => a.id === agentId)
            assert.deepEqual(afterRaw.combatBuffs.sharedMechanisms, beforeRaw.combatBuffs.sharedMechanisms, `${agentId} sharedMechanisms exact roundtrip`)
            assert.deepEqual(
                { ...afterRaw.combatBuffs, cinemaBuffs: stripCinDefault(afterRaw.combatBuffs.cinemaBuffs) },
                { ...beforeRaw.combatBuffs, cinemaBuffs: stripCinDefault(beforeRaw.combatBuffs.cinemaBuffs) },
                `${agentId} 4D combatBuffs roundtrip keeps refs and inline rules`,
            )
        }

        // Inline Kafka additional runtimeParameters and requirement.runtimeParameter survive maintenance save.
        {
            const beforeGroups = await diskGroups()
            const kGroup = beforeGroups.find(g => g.id === "kafka")
            const kAddRaw = kGroup.buffs.find(b => b.id === "kafka.additional.forgiveness_not_mercy")
            const expKAdd = (await refreshExpanded()).combatBuffs.find(b => b.id === "kafka.additional.forgiveness_not_mercy")
            const res = await httpJson("/api/maintenance/teammate-buffs", {
                method: "POST",
                body: JSON.stringify({ teammate: kGroup, buff: { ...kAddRaw, effects: expKAdd.effects, buffModifiers: expKAdd.buffModifiers } }),
            })
            assert.equal(res.status, 200, JSON.stringify(res.body))
            const afterKGroup = (await diskGroups()).find(g => g.id === "kafka")
            const afterKAdd = afterKGroup.buffs.find(b => b.id === "kafka.additional.forgiveness_not_mercy")
            assert.equal(afterKAdd.defaultChecked, false)
            assert.deepEqual(afterKAdd.runtimeParameters, kAddRaw.runtimeParameters)
            assert.deepEqual(afterKAdd.effects.map(e => e.requirement?.runtimeParameter), kAddRaw.effects.map(e => e.requirement?.runtimeParameter))
            assert.deepEqual(afterKGroup.buffs.map(b => b.id), kGroup.buffs.map(b => b.id), "Kafka teammate buff IDs/order unchanged after save")
        }

        // Single template edit propagates to both self and team consumers for Nicole ether buff.
        {
            const origNicole = (await diskAgents()).find(a => a.id === "nicole")
            const draft = structuredClone(origNicole)
            draft.combatBuffs.sharedMechanisms.find(m => m.id === "ether_dmg_additional").effects[0].value = 28
            const res = await agentPost(draft)
            assert.equal(res.status, 200, JSON.stringify(res.body))
            const expanded = await refreshExpanded()
            assert.equal(expanded.agents.find(a => a.id === "nicole").combatBuffs.additionalAbility.effects[0].value, 28)
            assert.equal(expanded.combatBuffs.find(b => b.id === "nicole.additional_ether_damage").effects[0].value, 28)
            assert.equal(expanded.combatBuffs.find(b => b.id === "nicole.additional_ether_damage").effects[0].id, "nicole_additional_ether_damage")
        }

        // Reverse-reference protection on teammates and shared templates (HTTP 400, disk unchanged).
        const rinaGroupBefore = (await diskGroups()).find(g => g.id === "rina")
        const rinaFileBefore = (await diskAgents()).find(a => a.id === "rina")
        const delBlocked = await httpJson(`/api/maintenance/teammate-buffs/rina/${encodeURIComponent("rina.core_pen_ratio")}`, { method: "DELETE" })
        assert.equal(delBlocked.status, 400, `expected 400 for deleting referenced team core, got ${delBlocked.status}`)
        assert.deepEqual((await diskGroups()).find(g => g.id === "rina"), rinaGroupBefore, "rejected delete leaves rina group on disk unchanged")

        const brokenRina = structuredClone(rinaFileBefore)
        brokenRina.combatBuffs.sharedMechanisms = brokenRina.combatBuffs.sharedMechanisms.filter(m => m.id !== "core_pen_ratio_to_others")
        const postBlocked = await agentPost(brokenRina)
        assert.equal(postBlocked.status, 400, `expected 400 for deleting referenced shared mechanism, got ${postBlocked.status}`)
        assert.deepEqual((await diskAgents()).find(a => a.id === "rina").combatBuffs.sharedMechanisms, rinaFileBefore.combatBuffs.sharedMechanisms)

        // Deleting dependent team C1 itself is allowed and can be restored cleanly.
        const delC1 = await httpJson(`/api/maintenance/teammate-buffs/rina/${encodeURIComponent("rina.cinema_1.core_pen_ratio_amplify")}`, { method: "DELETE" })
        assert.equal(delC1.status, 200)
        const restoreC1 = await httpJson("/api/maintenance/teammate-buffs", {
            method: "POST",
            body: JSON.stringify({ teammate: rinaGroupBefore, buff: rinaGroupBefore.buffs.find(b => b.id === "rina.cinema_1.core_pen_ratio_amplify") }),
        })
        assert.equal(restoreC1.status, 200, JSON.stringify(restoreC1.body))
        const byId = (a, b) => String(a.id).localeCompare(String(b.id))
        const stripSL = item => { const { sourceLabel, ...rest } = item; return rest }
        assert.deepEqual(
            (await diskGroups()).find(g => g.id === "rina").buffs.map(stripSL).sort(byId),
            rinaGroupBefore.buffs.map(stripSL).sort(byId),
            "restored rina group matches original buff set",
        )
        await httpJson("/api/maintenance/refresh-catalog", { method: "POST" })
    }

    // 4D scaleFormulaParameterByCoverage link validation over HTTP: legal passes, broken links 400 and disk unchanged.
    {
        const readDiskAgentsDoc = async () => JSON.parse(await fs.readFile(agentFile, "utf8"))
        const readDiskRina = async () => (await readDiskAgentsDoc()).agents.find(a => a.id === "rina")
        const postRina = async draft => {
            const latest = await read()
            const currentDisk = latest.agents.agents.find(a => a.id === "rina")
            const response = await fetchLocal("/api/maintenance/agents", {
                method: "POST",
                headers: { "Content-Type": "application/json", Origin: base, "If-Match": `"${agentRevision(currentDisk)}"` },
                body: JSON.stringify(draft),
            })
            return { status: response.status, body: await response.json() }
        }
        const baseRina = structuredClone(await readDiskRina())
        const legal = await postRina(baseRina)
        assert.equal(legal.status, 200, `legal Rina sync config must pass HTTP save: ${JSON.stringify(legal.body)}`)

        const mutations = [
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].targetEffectIds = ["bad_target_effect"] },
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].targetEffectIds = ["rina-potential-pen-ratio"] },
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].parameter = "bad_param_name" },
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].sourceEffectId = "bad_source_effect" },
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].sourceBuffId = "agent:rina.bad_source_buff" },
            draft => { draft.combatBuffs.corePassive.buffModifiers[0].targetBuffIds = ["agent:rina.bad_target_buff"] },
        ]
        for (const [index, mutate] of mutations.entries()) {
            const diskBefore = await readDiskAgentsDoc()
            const draft = structuredClone(await readDiskRina())
            mutate(draft)
            const res = await postRina(draft)
            assert.equal(res.status, 400, `broken link case ${index} should return 400, got ${res.status} ${JSON.stringify(res.body)}`)
            assert.equal(res.body.ok, false)
            assert.deepEqual(await readDiskAgentsDoc(), diskBefore, `rejected case ${index} must not mutate agents.json on disk`)
        }
    }

    // 4E robin / yaojiayin / zhao isolated HTTP sandbox: expanded roundtrip, single template edit, reference & reverse-reference rejections.
    {
        const httpJson = async (pathname, options = {}) => {
            const response = await fetchLocal(pathname, {
                ...options,
                headers: { Origin: base, ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers ?? {}) },
            })
            const body = await response.json().catch(() => ({}))
            return { status: response.status, body }
        }
        const agentPost = async item => {
            const latest = await read()
            const currentDisk = latest.agents.agents.find(a => a.id === item.id)
            return httpJson("/api/maintenance/agents", {
                method: "POST",
                headers: { "If-Match": `"${agentRevision(currentDisk)}"` },
                body: JSON.stringify(item),
            })
        }
        const diskAgentsDoc = async () => JSON.parse(await fs.readFile(agentFile, "utf8"))
        const diskAgents = async () => (await diskAgentsDoc()).agents
        const diskGroups = async () => JSON.parse(await fs.readFile(path.join(dataDir, "combat_buffs.json"), "utf8")).teammates
        const refreshExpanded = async () => {
            await httpJson("/api/maintenance/refresh-catalog", { method: "POST" })
            const res = await httpJson("/api/catalog")
            return res.body
        }
        const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)
        const stripSourceLabel = item => { const { sourceLabel, ...rest } = item; return rest }
        const byId = (a, b) => String(a.id).localeCompare(String(b.id))

        const expanded0 = await refreshExpanded()
        for (const agentId of ["robin", "yaojiayin", "zhao"]) {
            const beforeRaw = (await diskAgents()).find(a => a.id === agentId)
            const res = await agentPost(expanded0.agents.find(a => a.id === agentId))
            assert.equal(res.status, 200, JSON.stringify(res.body))
            const afterRaw = (await diskAgents()).find(a => a.id === agentId)
            assert.deepEqual(afterRaw.combatBuffs.sharedMechanisms, beforeRaw.combatBuffs.sharedMechanisms, `${agentId} 4E sharedMechanisms exact roundtrip`)
            for (const slot of ["corePassive", "additionalAbility"]) {
                const beforeB = beforeRaw.combatBuffs[slot]
                const afterB = afterRaw.combatBuffs[slot]
                assert.deepEqual(afterB.mechanismRef, beforeB.mechanismRef, `${agentId} ${slot} mechanismRef`)
                assert.deepEqual(afterB.effectIds, beforeB.effectIds, `${agentId} ${slot} effectIds`)
                assert.deepEqual(afterB.effects, beforeB.effects, `${agentId} ${slot} effects`)
                assert.deepEqual(afterB.buffModifiers, beforeB.buffModifiers, `${agentId} ${slot} buffModifiers`)
            }
            assert.deepEqual(stripCinDefault(afterRaw.combatBuffs.cinemaBuffs), stripCinDefault(beforeRaw.combatBuffs.cinemaBuffs), `${agentId} cinemaBuffs roundtrip keeps refs and inline rules`)
        }

        // Team linked buffs stay raw links on expanded save; standalone buffs keep inline rules.
        for (const groupId of ["robin", "yaojiayin", "zhao"]) {
            const groupBefore = (await diskGroups()).find(g => g.id === groupId)
            const expanded = await refreshExpanded()
            for (const rawBuff of groupBefore.buffs) {
                const exp = expanded.combatBuffs.find(b => b.id === rawBuff.id)
                assert(exp, `expanded catalog contains ${rawBuff.id}`)
                const res = await httpJson("/api/maintenance/teammate-buffs", {
                    method: "POST",
                    body: JSON.stringify({
                        teammate: groupBefore,
                        buff: { ...rawBuff, effects: exp.effects, buffModifiers: exp.buffModifiers },
                    }),
                })
                assert.equal(res.status, 200, JSON.stringify(res.body))
            }
            const groupAfter = (await diskGroups()).find(g => g.id === groupId)
            assert.deepEqual(
                groupAfter.buffs.map(stripSourceLabel).sort(byId),
                groupBefore.buffs.map(stripSourceLabel).sort(byId),
                `${groupId} teammate buffs roundtrip preserves refs, mappings and inline effects`,
            )
        }

        // Single template edit propagates to self & team consumers while preserving mapped effect IDs.
        {
            const origRobin = (await diskAgents()).find(a => a.id === "robin")
            const draft = structuredClone(origRobin)
            draft.combatBuffs.sharedMechanisms.find(m => m.id === "symphonic_def_ignore").effects[0].value = 24
            const res = await agentPost(draft)
            assert.equal(res.status, 200, JSON.stringify(res.body))
            const expanded = await refreshExpanded()
            const selfC1 = expanded.agents.find(a => a.id === "robin").combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1)
            const teamC1 = expanded.combatBuffs.find(b => b.id === "robin.cinema_1.symphonic_blessing")
            assert.equal(selfC1.effects[0].value, 24)
            assert.equal(selfC1.effects[0].id, "robin-c1-def-ignore")
            assert.equal(teamC1.effects[0].value, 24)
            assert.equal(teamC1.effects[0].id, "robin_cinema_1_def_ignore")
            assert.deepEqual(teamC1.mechanismRef, { agentId: "robin", mechanismId: "symphonic_def_ignore" })
        }

        // Reverse-reference / broken link protection: HTTP 400 and disk byte-for-byte unchanged.
        const agentsFileBefore = await fs.readFile(agentFile, "utf8")
        for (const [agentId, mechanismId] of [
            ["robin", "resonant_aria_dmg"],
            ["yaojiayin", "cinema1_res_reduction"],
            ["zhao", "off_field_all_res_ignore"],
        ]) {
            const beforeDoc = await fs.readFile(agentFile, "utf8")
            const broken = structuredClone((await diskAgents()).find(a => a.id === agentId))
            broken.combatBuffs.sharedMechanisms = broken.combatBuffs.sharedMechanisms.filter(m => m.id !== mechanismId)
            const res = await agentPost(broken)
            assert.equal(res.status, 400, `${agentId} deleting referenced ${mechanismId} must 400, got ${res.status} ${JSON.stringify(res.body)}`)
            assert.equal(await fs.readFile(agentFile, "utf8"), beforeDoc, `${agentId} rejected delete must not mutate agents.json`)
        }
        assert.equal(await fs.readFile(agentFile, "utf8"), agentsFileBefore)

        // Deleting team guardian aria referenced by guardian_aria_beat modifier is rejected (400) and group unchanged.
        {
            const groupsBefore = await fs.readFile(path.join(dataDir, "combat_buffs.json"), "utf8")
            const delBlocked = await httpJson(`/api/maintenance/teammate-buffs/robin/${encodeURIComponent("robin.special.guardian_aria")}`, { method: "DELETE" })
            assert.equal(delBlocked.status, 400, `expected 400 deleting referenced robin.special.guardian_aria, got ${delBlocked.status}`)
            assert.equal(await fs.readFile(path.join(dataDir, "combat_buffs.json"), "utf8"), groupsBefore, "rejected delete leaves combat_buffs.json unchanged")

            const badLinkGroup = structuredClone((await diskGroups()).find(g => g.id === "yaojiayin"))
            badLinkGroup.buffs.find(b => b.id === "yaojiayin.cinema_1.enemy_res_reduction").mechanismRef.mechanismId = "missing_c1_mech"
            const badPost = await httpJson("/api/maintenance/teammate-buffs", {
                method: "POST",
                body: JSON.stringify({ teammate: badLinkGroup, buff: badLinkGroup.buffs.find(b => b.id === "yaojiayin.cinema_1.enemy_res_reduction") }),
            })
            assert.equal(badPost.status, 400, JSON.stringify(badPost.body))
            assert.equal(await fs.readFile(path.join(dataDir, "combat_buffs.json"), "utf8"), groupsBefore, "rejected broken team mechanismRef leaves combat_buffs.json unchanged")
        }
        await httpJson("/api/maintenance/refresh-catalog", { method: "POST" })
    }

    // preferredDriveDiscs.defaultObjectiveMode & optimizationPriorities: lossless roundtrip, edits, and 400 rejections.
    {
        const diskAgentsDoc = async () => JSON.parse(await fs.readFile(agentFile, "utf8"))
        const diskAgentById = async id => (await diskAgentsDoc()).agents.find(a => a.id === id)
        const postAgent = async draft => {
            const latest = await read()
            const currentDisk = latest.agents.agents.find(a => a.id === draft.id)
            return write(draft, match(currentDisk))
        }

        // 1. Lossless roundtrip for fixed-threshold (robin), dynamic mechanismCap (lucy, yaojiayin), and explicit defaultObjectiveMode (kafka).
        const expectedFixedAndDynamic = {
            robin: {
                defaultObjectiveMode: undefined,
                optimizationPriorities: [
                    { type: "reach", stat: "hp", value: 26000 },
                    { type: "maximize", stat: "energyRegen" },
                    { type: "output" },
                ],
            },
            lucy: {
                defaultObjectiveMode: undefined,
                optimizationPriorities: [
                    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
                    { type: "maximize", stat: "energyRegen" },
                    { type: "output" },
                ],
            },
            yaojiayin: {
                defaultObjectiveMode: undefined,
                optimizationPriorities: [
                    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" } },
                    { type: "maximize", stat: "energyRegen" },
                    { type: "output" },
                ],
            },
            kafka: {
                defaultObjectiveMode: "damage",
                optimizationPriorities: [
                    { type: "reach", stat: "energyRegen", value: 2.88 },
                    { type: "output" },
                ],
            },
        }
        for (const [agentId, expected] of Object.entries(expectedFixedAndDynamic)) {
            const before = await diskAgentById(agentId)
            assert.equal(before.preferredDriveDiscs.defaultObjectiveMode, expected.defaultObjectiveMode, `${agentId} initial defaultObjectiveMode`)
            assert.deepEqual(before.preferredDriveDiscs.optimizationPriorities, expected.optimizationPriorities, `${agentId} initial optimizationPriorities`)
            const saved = await postAgent(structuredClone(before))
            assert.equal(saved.status, 200, `${agentId} lossless roundtrip failed: ${JSON.stringify(saved.body)}`)
            const after = await diskAgentById(agentId)
            assert.deepEqual(after.preferredDriveDiscs, before.preferredDriveDiscs, `${agentId} preferredDriveDiscs must survive save roundtrip`)
            const reread = (await read()).agents.agents.find(a => a.id === agentId)
            assert.deepEqual(reread.preferredDriveDiscs, before.preferredDriveDiscs, `${agentId} maintenance catalog reread must preserve preferredDriveDiscs`)
        }

        // 2. Edit defaultObjectiveMode and optimizationPriorities (dynamic mechanism + fixed numeric string + extraneous value stripped).
        const lucyBeforeEdit = await diskAgentById("lucy")
        const lucyEdited = structuredClone(lucyBeforeEdit)
        lucyEdited.preferredDriveDiscs.defaultObjectiveMode = "  priority  "
        lucyEdited.preferredDriveDiscs.optimizationPriorities = [
            { type: " reach ", stat: " atk ", targetSource: { kind: " mechanismCap ", mechanismId: " cheer_on ", effectId: "   " }, value: 9999 },
            { type: "reach", stat: "energyRegen", value: "2.5" },
            { type: "maximize", stat: "critRate" },
            { type: "output" },
        ]
        const lucyEditSaved = await postAgent(lucyEdited)
        assert.equal(lucyEditSaved.status, 200, JSON.stringify(lucyEditSaved.body))
        const lucyAfterEdit = await diskAgentById("lucy")
        assert.equal(lucyAfterEdit.preferredDriveDiscs.defaultObjectiveMode, "priority")
        assert.deepEqual(lucyAfterEdit.preferredDriveDiscs.optimizationPriorities, [
            { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
            { type: "reach", stat: "energyRegen", value: 2.5 },
            { type: "maximize", stat: "critRate" },
            { type: "output" },
        ])
        assert.equal(Object.hasOwn(lucyAfterEdit.preferredDriveDiscs.optimizationPriorities[0], "value"), false)
        assert.equal(Object.hasOwn(lucyAfterEdit.preferredDriveDiscs.optimizationPriorities[0].targetSource, "effectId"), false)

        // Restore Lucy preferredDriveDiscs to keep sandbox clean for subsequent assertions.
        const lucyRestore = structuredClone(lucyAfterEdit)
        lucyRestore.preferredDriveDiscs = lucyBeforeEdit.preferredDriveDiscs
        assert.equal((await postAgent(lucyRestore)).status, 200)

        // 3. Reject invalid inputs with 400 and leave agents.json byte-for-byte unchanged.
        const invalidCases = [
            {
                name: "invalid defaultObjectiveMode string",
                mutate: draft => { draft.preferredDriveDiscs.defaultObjectiveMode = "invalid" },
            },
            {
                name: "non-string defaultObjectiveMode",
                mutate: draft => { draft.preferredDriveDiscs.defaultObjectiveMode = 123 },
            },
            {
                name: "non-array optimizationPriorities",
                mutate: draft => { draft.preferredDriveDiscs.optimizationPriorities = "energyRegen" },
            },
            {
                name: "targetSource pointing to missing mechanismId",
                mutate: draft => {
                    draft.preferredDriveDiscs.optimizationPriorities = [
                        { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "missing_mechanism" } },
                    ]
                },
            },
            {
                name: "targetSource with mismatched stat",
                mutate: draft => {
                    draft.preferredDriveDiscs.optimizationPriorities = [
                        { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
                    ]
                },
            },
            {
                name: "deleting shared mechanism still referenced by optimizationPriorities after removing self consumers",
                mutate: draft => {
                    draft.combatBuffs.sharedMechanisms = draft.combatBuffs.sharedMechanisms.filter(m => m.id !== "cheer_on")
                    for (const bucket of ["skillBuffs", "cinemaBuffs"]) {
                        for (const buff of draft.combatBuffs[bucket] ?? []) {
                            if (buff?.mechanismRef?.mechanismId === "cheer_on") {
                                delete buff.mechanismRef
                                delete buff.effectIds
                                buff.effects = []
                            }
                        }
                    }
                },
                errorPattern: /optimizationPriorities.*cheer_on|cheer_on/s,
            },
        ]
        for (const testCase of invalidCases) {
            const diskBefore = await fs.readFile(agentFile, "utf8")
            const draft = structuredClone(await diskAgentById("lucy"))
            testCase.mutate(draft)
            const res = await postAgent(draft)
            assert.equal(res.status, 400, `${testCase.name}: expected 400, got ${res.status} ${JSON.stringify(res.body)}`)
            assert.equal(res.body.ok, false)
            if (testCase.errorPattern) {
                assert.match(JSON.stringify(res.body), testCase.errorPattern, `${testCase.name}: unexpected error body`)
            }
            assert.equal(await fs.readFile(agentFile, "utf8"), diskBefore, `${testCase.name}: must not mutate agents.json on disk`)
        }
    }

    console.log("agent maintenance API: conditional writes, disk revisions, concurrent saves, deletion, history failure: ok")
} finally {
    if (server.exitCode === null) {
        const closed = new Promise(resolve => server.once("close", resolve)); server.kill(); await closed
    }
    await fs.rm(root, { recursive: true, force: true })
}
