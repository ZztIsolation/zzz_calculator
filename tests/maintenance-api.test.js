import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { createServer as createNetServer } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { SKILL_TARGET_STAT_KEYS } from "../core/effectRuleTargets.js"
import { serializeDataFile } from "../backend/data-file-serializer.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceDataDir = path.join(rootDir, "data")
const tempRoot = await mkdtemp(path.join(tmpdir(), "zzz-calculator-maintenance-"))
const tempDataDir = path.join(tempRoot, "data")
const port = await availablePort()
const baseUrl = `http://127.0.0.1:${port}`
let server = null
let serverOutput = ""

function availablePort() {
    return new Promise((resolve, reject) => {
        const probe = createNetServer()
        probe.unref()
        probe.once("error", reject)
        probe.listen(0, "127.0.0.1", () => {
            const address = probe.address()
            const selectedPort = typeof address === "object" && address ? address.port : 0
            probe.close(error => error ? reject(error) : resolve(selectedPort))
        })
    })
}

// Catalog rebuilds can keep the client busy past the server's idle timeout.
// Give each writer its own connection. A failed write must never be retried.
function fetchLocal(pathname, options = {}) {
    return fetch(`${baseUrl}${pathname}`, {
        ...options,
        headers: { ...options.headers, Connection: "close" },
    })
}

async function request(pathname, options = {}) {
    const response = await fetchLocal(pathname, options)
    const body = await response.json().catch(() => ({}))
    assert.equal(response.ok, true, `${options.method ?? "GET"} ${pathname}: ${response.status} ${JSON.stringify(body)}`)
    assert.notEqual(body.ok, false, `${options.method ?? "GET"} ${pathname}: ${JSON.stringify(body)}`)
    return body
}

async function catalog() {
    return (await request("/api/maintenance/catalog")).data
}

// Break an unrelated input only in this temporary catalog. Recovery must publish without rewriting the saved file.
async function withPublicationFailure(fileName, write) {
    const rulesPath = path.join(tempDataDir, "stat_rules.json")
    const rules = await readFile(rulesPath)
    const file = path.join(tempDataDir, fileName)
    const before = await readFile(file)
    let receipt
    try {
        await writeFile(rulesPath, "{broken")
        receipt = await write()
        assert.equal(receipt.catalogRefreshRequired, true, fileName)
        assert.equal((await request("/api/maintenance/catalog")).catalogRefreshRequired, true)
    } finally {
        await writeFile(rulesPath, rules)
    }
    const saved = await readFile(file)
    assert.ok(!before.equals(saved), `${fileName} must have been replaced`)
    await request("/api/maintenance/refresh-catalog", { method: "POST", headers: { Origin: baseUrl } })
    assert.deepEqual(await readFile(file), saved)
    assert.equal((await request("/api/maintenance/catalog")).catalogRefreshRequired, false)
    return receipt
}

async function save(resource, item, origin = baseUrl) {
    const conditions = await agentConditions(resource, item)
    const response = await fetchLocal(`/api/maintenance/${resource}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin, ...conditions },
        body: JSON.stringify(item),
    })
    const body = await response.json().catch(() => ({}))
    assert.equal(response.ok, true, `POST ${resource}: ${response.status} ${JSON.stringify(body)}`)
    assert.notEqual(body.ok, false)
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    return body
}

async function saveRejected(resource, item, expectedText) {
    const conditions = await agentConditions(resource, item)
    const response = await fetchLocal(`/api/maintenance/${resource}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl, ...conditions },
        body: JSON.stringify(item),
    })
    const body = await response.json().catch(() => ({}))
    assert.equal(response.status, 400, `POST ${resource} should reject unsupported legacy filters`)
    assert.equal(body.ok, false)
    assert.match(String(body.error ?? ""), new RegExp(expectedText))
    return body
}

async function remove(pathname) {
    const id = pathname.startsWith("/api/maintenance/agents/") ? decodeURIComponent(pathname.split("/").at(-1)) : null
    const conditions = id ? await agentConditions("agents", { id }) : {}
    return request(pathname, { method: "DELETE", headers: { Origin: baseUrl, ...conditions } })
}

async function removeRejected(pathname, expectedText) {
    const id = pathname.startsWith("/api/maintenance/agents/") ? decodeURIComponent(pathname.split("/").at(-1)) : null
    const conditions = id ? await agentConditions("agents", { id }) : {}
    const response = await fetchLocal(pathname, {
        method: "DELETE",
        headers: { Origin: baseUrl, ...conditions },
    })
    const body = await response.json().catch(() => ({}))
    assert.equal(response.status, 400, `DELETE ${pathname} should be rejected`)
    assert.equal(body.ok, false)
    assert.match(String(body.error ?? ""), new RegExp(expectedText))
    return body
}

async function agentConditions(resource, item) {
    if (resource !== "agents") return {}
    const revision = (await catalog()).agentRevisions[item.id]
    return revision ? { "If-Match": `"${revision}"` } : { "If-None-Match": "*" }
}

async function waitForServer() {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        try {
            const response = await fetchLocal("/api/health")
            if (response.ok) {
                return
            }
        } catch {
            // Server startup races are expected.
        }
        await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`Maintenance integration server did not start.\n${serverOutput}`)
}

function cloneWithId(item, suffix) {
    return {
        ...structuredClone(item),
        id: `${item.id}__${suffix}`,
    }
}

try {
    await mkdir(tempDataDir, { recursive: true })
    for (const fileName of await readdir(sourceDataDir)) {
        if (fileName.endsWith(".json") && fileName !== "user_drive_discs.json") {
            await copyFile(path.join(sourceDataDir, fileName), path.join(tempDataDir, fileName))
        }
    }

    const anomalyEffectsPath = path.join(tempDataDir, "anomaly_effects.json")
    const anomalyEffectsFixture = JSON.parse(await readFile(anomalyEffectsPath, "utf8"))
    anomalyEffectsFixture.effects.push(
        {
            id: "maintenance_api_turbulence_quarter",
            settlementType: "turbulence",
            sourceAnomalyEffect: "burn",
            label: { zhCN: "测试四分之一秒乱流" },
            element: "fire",
            fixedMultiplier: 9,
            tickMultiplier: 0.5,
            tickIntervalSeconds: 0.25,
            defaultDurationSeconds: 10,
            sourceStatus: "confirmed",
        },
        {
            id: "maintenance_api_turbulence_two_seconds",
            settlementType: "turbulence",
            sourceAnomalyEffect: "shock",
            label: { zhCN: "测试两秒乱流" },
            element: "electric",
            fixedMultiplier: 6.5,
            tickMultiplier: 1.25,
            tickIntervalSeconds: 2,
            defaultDurationSeconds: 10,
            sourceStatus: "confirmed",
        },
    )
    await writeFile(anomalyEffectsPath, `${JSON.stringify(anomalyEffectsFixture, null, 2)}\n`, "utf8")

    server = spawn(process.execPath, ["backend/server.js"], {
        cwd: rootDir,
        env: {
            ...process.env,
            NODE_ENV: "production",
            MAINTENANCE_ENABLED: "true",
            PORT: String(port),
            ZZZ_CALCULATOR_DATA_DIR: tempDataDir,
            MAINTENANCE_ALLOWED_ORIGINS: "https://trusted.example",
        },
        stdio: ["ignore", "pipe", "pipe"],
    })
    server.stdout.on("data", chunk => { serverOutput += chunk.toString() })
    server.stderr.on("data", chunk => { serverOutput += chunk.toString() })
    await waitForServer()

    const crossOriginCatalog = await fetchLocal("/api/catalog", {
        headers: { Origin: "https://read-only.example" },
    })
    assert.equal(crossOriginCatalog.status, 200)
    assert.equal(crossOriginCatalog.headers.get("access-control-allow-origin"), "*")

    for (const [method, pathname] of [
        ["POST", "/api/maintenance/agents"],
        ["DELETE", "/api/maintenance/agents/agent_a"],
        ["OPTIONS", "/api/maintenance/agents"],
    ]) {
        const response = await fetchLocal(pathname, {
            method,
            headers: {
                Origin: `http://evil.example:${port}`,
                Host: `evil.example:${port}`,
                "Content-Type": "application/json",
                ...(method === "OPTIONS" ? { "Access-Control-Request-Method": "POST" } : {}),
            },
            ...(method === "POST" ? { body: "{}" } : {}),
        })
        assert.equal(response.status, 403, `${method} maintenance request from a foreign Origin must be rejected`)
        assert.match((await response.json()).error, /cross-origin/i)
    }

    const field = cloneWithId((await catalog()).combatBuffs.fieldBuffs[0], "ultimate_skill_test")
    const skillStats = ["critDmg", ...SKILL_TARGET_STAT_KEYS.filter(stat => stat !== "critDmg")]
    field.effects = skillStats.map((stat, index) => ({
        id: `test_effect_${index}`, type: "fixed", mode: "flat", value: 10,
        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
        stat, coverage: { default: 1, min: 0, max: 1, step: 0.1 },
    }))
    await save("field-buffs", field)
    const reopened = (await catalog()).combatBuffs.fieldBuffs.find(item => item.id === field.id)
    assert.deepEqual(reopened.effects.map(effect => effect.stat), skillStats)
    assert.ok(reopened.effects.every(effect => effect.target.skillTargets[0].skillType === "ultimate"))
    for (const key of ["turbulenceDamageBonus", "baseMultiplierBonus", "turbulenceBaseMultiplierBonus",
        "disorderBaseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg"]) {
        await saveRejected("field-buffs", { ...field, effects: [{ ...field.effects[0], stat: key }] }, "技能增幅")
    }
    await remove(`/api/maintenance/field-buffs/${field.id}`)

    const genericResources = [
        ["agents", data => data.agents.agents],
        ["agent-skills", data => data.agentSkills.agentSkills, "agent_skills.json"],
        ["w-engines", data => data.wEngines.wEngines],
        ["drive-disc-sets", data => data.driveDiscSets.sets, "drive_disc_sets.json"],
        ["field-buffs", data => data.combatBuffs.fieldBuffs, "combat_buffs.json"],
    ]

    for (const [resource, itemsFor, faultFile] of genericResources) {
        const before = await catalog()
        const source = itemsFor(before)[0]
        assert.ok(source, `${resource} fixture must exist`)
        const copy = cloneWithId(source, "maintenance_api_copy")
        const result = await save(resource, copy, resource === "agents" ? "https://trusted.example" : baseUrl)
        const savedId = result.savedItem.id
        assert.equal(savedId, copy.id, `${resource} must preserve an existing internal id`)
        assert.ok(savedId)
        assert.ok(itemsFor(await catalog()).some(item => item.id === savedId), `${resource} save must persist after full reload`)
        await remove(`/api/maintenance/${resource}/${encodeURIComponent(savedId)}`)
        assert.equal(itemsFor(await catalog()).some(item => item.id === savedId), false, `${resource} delete must persist after full reload`)

        const idless = structuredClone(source)
        delete idless.id
        if (resource === "agents") {
            delete idless.skillGroups
            delete idless.defaultCalculationConfig
        }
        if (resource === "field-buffs") {
            idless.name = { zhCN: "自动标识场地 Buff" }
        }
        const generatedResult = faultFile
            ? await withPublicationFailure(faultFile, () => save(resource, idless))
            : await save(resource, idless)
        const generatedId = generatedResult.savedItem.id
        assert.ok(generatedId, `${resource} must generate an internal id`)
        assert.notEqual(generatedId, source.id)
        assert.ok(itemsFor(await catalog()).some(item => item.id === generatedId), `${resource} idless save must persist`)
        await remove(`/api/maintenance/${resource}/${encodeURIComponent(generatedId)}`)
        if (resource === "agent-skills") {
            const saved = await readFile(path.join(tempDataDir, "agent_skills.json"), "utf8")
            const original = await readFile(path.join(sourceDataDir, "agent_skills.json"), "utf8")
            assert.deepEqual(JSON.parse(saved), JSON.parse(original), "Skill edits must preserve all original rows")
            assert.equal(saved, original.replaceAll("\r\n", "\n"), "Saving skills must preserve the compact catalog format")
        }
        if (resource === "agents") {
            const saved = await readFile(path.join(tempDataDir, "agents.json"), "utf8")
            const original = await readFile(path.join(sourceDataDir, "agents.json"), "utf8")
            assert.deepEqual(JSON.parse(saved), JSON.parse(original), "Agent edits must preserve all original records")
            assert.equal(saved, original.replaceAll("\r\n", "\n"), "Saving agents must preserve the compact catalog format")
            assert.ok(Buffer.byteLength(saved, "utf8") <= 1024 * 1024, "Compact agents.json must stay within 1 MiB limit")
        }
    }

    // 风化来自异常目录。保存队友时须保留精确目标，并拒绝错用结算类型或不存在的条目。
    const velinaGroup = (await catalog()).combatBuffs.teammates.find(item => item.id === "velina")
    const { buffs: velinaBuffs, ...velinaTeammate } = velinaGroup
    const windBuffs = velinaBuffs.filter(buff => buff.effects.some(rule => rule.target?.anomalyEffects?.includes("wind_corrosion")))
    assert.equal(windBuffs.length, 3)
    for (const buff of windBuffs) {
        const result = await save("teammate-buffs", { teammate: velinaTeammate, buff })
        assert.deepEqual(result.savedItem.effects.map(rule => rule.target), buff.effects.map(rule => rule.target))
    }
    const targetWindRule = (settlementType, id) => {
        const buff = structuredClone(windBuffs[0])
        const rule = buff.effects.find(rule => rule.target?.anomalyEffects?.includes("wind_corrosion"))
        rule.target = { kind: "anomaly", settlementType, anomalyEffects: [id] }
        return { teammate: velinaTeammate, buff }
    }
    for (const [type, id] of [
        ["turbulence", "wind_corrosion"], ["attribute", "missing_anomaly"], ["attribute", "maintenance_api_turbulence_quarter"],
    ]) {
        await saveRejected("teammate-buffs", targetWindRule(type, id), "异常效果不存在或不属于所选结算类型")
    }
    const reread = (await catalog()).combatBuffs.teammates.find(item => item.id === "velina")
    for (const buff of windBuffs) {
        assert.deepEqual(reread.buffs.find(item => item.id === buff.id).effects.map(rule => rule.target), buff.effects.map(rule => rule.target))
    }
    const frost = targetWindRule("turbulence", "frost_frozen")
    await save("teammate-buffs", frost)
    const savedFrost = (await catalog()).combatBuffs.teammates.find(item => item.id === "velina").buffs.find(buff => buff.id === frost.buff.id)
    assert.deepEqual(savedFrost.effects.map(rule => rule.target), frost.buff.effects.map(rule => rule.target))
    await save("teammate-buffs", { teammate: velinaTeammate, buff: windBuffs[0] })

    const velina = structuredClone((await catalog()).agents.agents.find(item => item.id === "velina"))
    assert.ok(velina, "Velina must be available for compatibility repair coverage")
    velina.combatBuffs.corePassive.description.zhCN += " 文本维护回归"
    const velinaRule = velina.combatBuffs.corePassive.effects.find(rule => rule.id === "velina-turbulence-base-multiplier")
    assert.ok(velinaRule)
    velinaRule.value = 150
    const velinaRepairResult = await save("agents", velina, "https://trusted.example")
    assert.equal(
        velinaRepairResult.savedItem.combatBuffs.corePassive.effects.find(rule => rule.id === "velina-turbulence-base-multiplier").value,
        90,
    )
    assert.deepEqual(velinaRepairResult.compatibilityRepairs, [expectCompatibilityRepair(
        "combatBuffs.corePassive.effects[2].value",
        "corePassiveScaling",
        "turbulenceBaseMultiplierBonusPct",
        150,
        90,
    )])
    const reloadedVelinaAfterRepair = (await catalog()).agents.agents.find(item => item.id === "velina")
    assert.equal(reloadedVelinaAfterRepair.combatBuffs.corePassive.effects.find(rule => rule.id === "velina-turbulence-base-multiplier").value, 90)

    const driveDiscCatalog = await catalog()
    const driveDiscSource = driveDiscCatalog.driveDiscSets.sets.find(item => item.fourPiece?.selfBuff)
    assert.ok(driveDiscSource, "drive-disc fixture with a four-piece self Buff must exist")
    const targetedDriveDisc = cloneWithId(driveDiscSource, "maintenance_api_skill_target")
    targetedDriveDisc.fourPiece.selfBuff.effects = [{
        id: "maintenance_api_drive_disc_skill_target",
        type: "fixed",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
        },
        stat: "dmgBonus",
        mode: "flat",
        value: 20,
    }]
    delete targetedDriveDisc.fourPiece.selfBuff.scope
    const firstTargetedDriveDiscSave = await save("drive-disc-sets", targetedDriveDisc)
    assert.equal(firstTargetedDriveDiscSave.savedItem.fourPiece.selfBuff.scope, undefined)
    assert.deepEqual(firstTargetedDriveDiscSave.savedItem.fourPiece.selfBuff.effects[0].target.skillTargets, [
        { kind: "skillType", skillType: "ultimate" },
    ])
    const reloadedTargetedDriveDisc = (await catalog()).driveDiscSets.sets.find(item => item.id === targetedDriveDisc.id)
    assert.ok(reloadedTargetedDriveDisc, "targeted drive-disc save must persist after reload")
    const secondTargetedDriveDiscSave = await save("drive-disc-sets", reloadedTargetedDriveDisc)
    assert.equal(secondTargetedDriveDiscSave.savedItem.fourPiece.selfBuff.scope, undefined)
    assert.deepEqual(secondTargetedDriveDiscSave.savedItem.fourPiece.selfBuff.effects[0].target.skillTargets, [
        { kind: "skillType", skillType: "ultimate" },
    ])
    await remove(`/api/maintenance/drive-disc-sets/${encodeURIComponent(targetedDriveDisc.id)}`)

    const managedAgentCatalog = await catalog()
    const managedAgent = structuredClone(managedAgentCatalog.agents.agents.find(item => item.skillGroups?.length && item.combatBuffs?.corePassive?.effects?.some(rule => rule.coverage)))
    assert.ok(managedAgent, "agent fixture with skill groups and coverage must exist")
    Object.assign(managedAgent.skillGroups[0], { defaultCount: 9, minCount: 2, maxCount: 3, step: 0.5 })
    managedAgent.skillGroups[0].events[0].stunned = false
    const managedCoverageRule = managedAgent.combatBuffs.corePassive.effects.find(rule => rule.coverage)
    Object.assign(managedCoverageRule.coverage, { default: 0.65, min: 0.4, max: 0.6, step: 0.2 })
    const managedAgentResult = await save("agents", managedAgent)
    assert.deepEqual(
        {
            defaultCount: managedAgentResult.savedItem.skillGroups[0].defaultCount,
            minCount: managedAgentResult.savedItem.skillGroups[0].minCount,
            step: managedAgentResult.savedItem.skillGroups[0].step,
            hasMaxCount: Object.hasOwn(managedAgentResult.savedItem.skillGroups[0], "maxCount"),
        },
        { defaultCount: 1, minCount: 0, step: 1, hasMaxCount: false },
    )
    assert.equal(managedAgentResult.savedItem.combatBuffs.corePassive.coverage, undefined)
    assert.equal(managedAgentResult.savedItem.skillGroups[0].events[0].stunned, false)
    assert.deepEqual(
        managedAgentResult.savedItem.combatBuffs.corePassive.effects.find(rule => rule.id === managedCoverageRule.id).coverage,
        { default: 0.65, min: 0, max: 1, step: 0.1 },
    )

    managedAgent.importantSubStats = ["defPct", " critRate ", "defPct", "critDmg"]
    const importantSubStatsResult = await save("agents", managedAgent)
    assert.deepEqual(
        importantSubStatsResult.savedItem.importantSubStats,
        ["defPct", "critRate", "critDmg"],
        "important substats must survive the maintenance save round trip, deduplicated and trimmed",
    )
    const reloadedImportantSubStats = await catalog()
    assert.deepEqual(
        reloadedImportantSubStats.agents.agents.find(item => item.id === managedAgent.id).importantSubStats,
        ["defPct", "critRate", "critDmg"],
    )

    managedAgent.importantSubStats = []
    const clearedImportantSubStats = await save("agents", managedAgent)
    assert.equal(
        Object.hasOwn(clearedImportantSubStats.savedItem, "importantSubStats"),
        false,
        "an empty important substat list must be dropped instead of persisted",
    )

    managedAgent.importantPanelStats = ["atk", " critRate ", "atk", "critDmg", "penFlat"]
    const importantPanelStatsResult = await save("agents", managedAgent)
    assert.deepEqual(
        importantPanelStatsResult.savedItem.importantPanelStats,
        ["atk", "critRate", "critDmg", "penFlat"],
        "important panel stats must survive the maintenance save round trip, deduplicated and trimmed",
    )
    const reloadedImportantPanelStats = await catalog()
    assert.deepEqual(
        reloadedImportantPanelStats.agents.agents.find(item => item.id === managedAgent.id).importantPanelStats,
        ["atk", "critRate", "critDmg", "penFlat"],
    )

    managedAgent.importantPanelStats = []
    const clearedImportantPanelStats = await save("agents", managedAgent)
    assert.equal(
        Object.hasOwn(clearedImportantPanelStats.savedItem, "importantPanelStats"),
        false,
        "an empty important panel stat list must be dropped instead of persisted",
    )

    const skillBuffAgent = structuredClone(
        managedAgentCatalog.agents.agents.find(item => item.id === "sigrid"),
    )
    assert.ok(skillBuffAgent?.combatBuffs?.skillBuffs?.[0], "Sigrid skill Buff fixture must exist")
    const submittedSkillBuff = skillBuffAgent.combatBuffs.skillBuffs[0]
    delete submittedSkillBuff.id
    delete submittedSkillBuff.effects[0].id
    submittedSkillBuff.name.en = "Tempering"
    submittedSkillBuff.description.en = "Legacy maintenance-only text"
    submittedSkillBuff.buffModifiers = [{
        operation: "multiplyResolvedValue",
        factor: 1,
        targetBuffIds: ["agent:sigrid.corePassive"],
        targetEffectIds: ["sky-patrol-stance-crit-rate"],
        label: { zhCN: "测试修饰", en: "Test modifier" },
    }]
    const skillBuffSave = await save("agents", skillBuffAgent)
    const savedSkillBuff = skillBuffSave.savedItem.combatBuffs.skillBuffs[0]
    assert.ok(savedSkillBuff.id, "skill Buff id must be materialized")
    assert.ok(savedSkillBuff.effects[0].id, "skill Buff effect id must be materialized")
    assert.ok(savedSkillBuff.buffModifiers[0].id, "skill Buff modifier id must be materialized")
    assert.deepEqual(savedSkillBuff.name, { zhCN: "砥砺" })
    assert.deepEqual(savedSkillBuff.description, {
        zhCN: "发动[连携技：冰凌卷地]时获得[砥砺]，使后续[普通攻击：敛枪式]造成的伤害提升20%，持续50秒。",
    })
    assert.deepEqual(savedSkillBuff.sourceSkillRef, {
        agentSkillId: "sigrid",
        categoryId: "chain",
        moveId: "chain_ice_sweeps_the_earth",
    })
    const reloadedSkillBuffAgent = (await catalog()).agents.agents.find(item => item.id === "sigrid")
    const skillBuffResave = await save("agents", reloadedSkillBuffAgent)
    assert.equal(skillBuffResave.savedItem.combatBuffs.skillBuffs[0].id, savedSkillBuff.id)
    assert.equal(skillBuffResave.savedItem.combatBuffs.skillBuffs[0].effects[0].id, savedSkillBuff.effects[0].id)
    assert.equal(skillBuffResave.savedItem.combatBuffs.skillBuffs[0].buffModifiers[0].id, savedSkillBuff.buffModifiers[0].id)
    const skillBuffWithRow = structuredClone(reloadedSkillBuffAgent)
    skillBuffWithRow.combatBuffs.skillBuffs[0].sourceSkillRef.rowId = "damage"
    await saveRejected("agents", skillBuffWithRow, "不能保存倍率行")
    const soldier11 = structuredClone(managedAgentCatalog.agents.agents.find(item => item.id === "soldier_11"))
    const soldier11Save = await save("agents", soldier11)
    const savedEmpoweredPackage = soldier11Save.savedItem.skillGroups
        .find(group => group.id === "potential_empowered_fifth_package")
    assert.deepEqual(
        {
            authoredCountRange: savedEmpoweredPackage.authoredCountRange,
            defaultCount: savedEmpoweredPackage.defaultCount,
            minCount: savedEmpoweredPackage.minCount,
            step: savedEmpoweredPackage.step,
            hasMaxCount: Object.hasOwn(savedEmpoweredPackage, "maxCount"),
        },
        { authoredCountRange: true, defaultCount: 1, minCount: 0, step: 1, hasMaxCount: false },
    )
    const reloadedSoldier11 = (await catalog()).agents.agents.find(item => item.id === "soldier_11")
    assert.equal(Object.hasOwn(
        reloadedSoldier11.skillGroups.find(group => group.id === "potential_empowered_fifth_package"),
        "maxCount",
    ), false)

    // Release targets name an agent and one of that agent's Release profiles.
    // Saving must resolve them against the current agent roster.
    const managedFioni = (await catalog()).agents.agents.find(item => item.id === "fioni")
    const fioniTargets = structuredClone(managedFioni?.combatBuffs?.skillBuffs?.[0]?.effects?.[0]?.target?.releaseTargets)
    assert.ok(fioniTargets?.length, "Fioni Release target fixture must exist")
    const fioniSave = await save("agents", managedFioni)
    assert.deepEqual(
        fioniSave.savedItem.combatBuffs.skillBuffs[0].effects[0].target.releaseTargets,
        fioniTargets,
        "self-referencing Release targets must validate against the saved agent roster",
    )
    const reloadedFioni = (await catalog()).agents.agents.find(item => item.id === "fioni")
    assert.deepEqual(reloadedFioni.combatBuffs.skillBuffs[0].effects[0].target.releaseTargets, fioniTargets)

    const velinaAgent = structuredClone(managedAgentCatalog.agents.agents.find(item => item.id === "velina"))
    // Release migration is independent of the administrator-maintained default rotation.
    velinaAgent.defaultCalculationConfig.events = [{
        id: "velina-release-migration", kind: "anomaly", settlementType: "release",
        anomalyEffect: "wind_corrosion", releaseSource: "broad_vortex", count: 1, stunned: true,
    }]
    velinaAgent.defaultCalculationConfig.selectedEventId = "velina-release-migration"
    for (const source of ["micro_vortex", "broad_vortex", "ultimate_wind"]) {
        const legacy = structuredClone(velinaAgent)
        const event = legacy.defaultCalculationConfig.events[0]
        delete event.releaseSource
        event.triggerActorRef = { agentId: "velina", profileId: source }
        event.anomalySource = { actorRef: { agentId: "aria" }, snapshot: { agentId: "aria" } }
        const migrated = (await save("agents", legacy)).savedItem.defaultCalculationConfig.events[0]
        assert.equal(migrated.releaseSource, source)
        assert.equal(migrated.anomalyEffect, "wind_corrosion")
        assert.equal(Object.hasOwn(migrated, "triggerActorRef"), false)
        assert.equal(Object.hasOwn(migrated, "anomalySource"), false)
    }
    const invalidSourceAgent = structuredClone(velinaAgent)
    invalidSourceAgent.defaultCalculationConfig.events[0].releaseSource = "unknown_source"
    await saveRejected("agents", invalidSourceAgent, "releaseSource")
    const missingSourceAgent = structuredClone(velinaAgent)
    delete missingSourceAgent.defaultCalculationConfig.events[0].releaseSource
    const restored = (await save("agents", missingSourceAgent)).savedItem.defaultCalculationConfig.events[0]
    assert.equal(restored.releaseSource, "broad_vortex")
    const reloadedVelina = (await catalog()).agents.agents.find(item => item.id === "velina")
    assert.deepEqual(reloadedVelina.defaultCalculationConfig.events[0], restored)

    const danAgent = structuredClone(
        managedAgentCatalog.agents.agents.find(item => item.id === "remielle_dan"),
    )
    assert.ok(danAgent?.defaultCalculationConfig?.events?.[0], "Dan maintenance fixture must exist")
    for (const [field, invalidValue] of [
        ["teammateAttack", null],
        ["teammateAttack", ""],
        ["teammateAttack", false],
        ["luminescenceDamageSharePct", null],
        ["luminescenceDamageSharePct", ""],
        ["luminescenceDamageSharePct", true],
    ]) {
        const invalidDanAgent = structuredClone(danAgent)
        invalidDanAgent.defaultCalculationConfig.events[0][field] = invalidValue
        await saveRejected("agents", invalidDanAgent, field)
    }
    const legacyReferenceDanAgent = structuredClone(danAgent)
    legacyReferenceDanAgent.defaultCalculationConfig.events[0].referenceAnomalyProficiency = -1
    legacyReferenceDanAgent.defaultCalculationConfig.events[0].referenceLuminescenceDamageMultiplier = 0
    const cleanedDanResult = await save("agents", legacyReferenceDanAgent)
    const cleanedDanEvent = cleanedDanResult.savedItem.defaultCalculationConfig.events[0]
    assert.equal("referenceAnomalyProficiency" in cleanedDanEvent, false)
    assert.equal("referenceLuminescenceDamageMultiplier" in cleanedDanEvent, false)

    const timedAgent = structuredClone(managedAgentResult.savedItem)
    const disorderEffects = (await catalog()).anomalyEffects.effects.filter(item => item.settlementType === "disorder")
    const halfSecondDisorderEffect = disorderEffects.find(item => item.tickIntervalSeconds === 0.5)
    const wholeSecondDisorderEffect = disorderEffects.find(item => item.tickIntervalSeconds === 1)
    assert.ok(halfSecondDisorderEffect && wholeSecondDisorderEffect, "both Disorder interval fixtures must exist for elapsed-time cleaning")
    timedAgent.defaultCalculationConfig = {
        mode: "custom",
        selectedEventId: "maintenance-api-disorder",
        events: [
            {
                id: "maintenance-api-disorder",
                kind: "anomaly",
                settlementType: "disorder",
                anomalyEffect: halfSecondDisorderEffect.id,
                disorderType: "normal",
                elapsedSeconds: 3.2,
                count: 1,
                stunned: false,
            },
            {
                id: "maintenance-api-disorder-whole-second",
                kind: "anomaly",
                settlementType: "disorder",
                anomalyEffect: wholeSecondDisorderEffect.id,
                disorderType: "normal",
                elapsedSeconds: 4.5,
                count: 1,
                stunned: true,
            },
            {
                id: "maintenance-api-disorder-clamped",
                kind: "anomaly",
                settlementType: "disorder",
                anomalyEffect: wholeSecondDisorderEffect.id,
                disorderType: "normal",
                elapsedSeconds: Number(wholeSecondDisorderEffect.defaultDurationSeconds) + 20,
                count: 1,
                stunned: true,
            },
        ],
    }
    const timedAgentResult = await save("agents", timedAgent)
    assert.equal(timedAgentResult.savedItem.defaultCalculationConfig.events[0].elapsedSeconds, 3)
    assert.equal(timedAgentResult.savedItem.defaultCalculationConfig.events[0].stunned, false)
    assert.equal(timedAgentResult.savedItem.defaultCalculationConfig.events[1].elapsedSeconds, 5)
    assert.equal(
        timedAgentResult.savedItem.defaultCalculationConfig.events[2].elapsedSeconds,
        Number(wholeSecondDisorderEffect.defaultDurationSeconds) + 20,
        "elapsed Disorder time beyond the base duration must survive maintenance save",
    )

    const turbulenceTimedAgent = structuredClone(timedAgentResult.savedItem)
    turbulenceTimedAgent.defaultCalculationConfig = {
        mode: "custom",
        selectedEventId: "maintenance-api-turbulence-quarter",
        events: [
            {
                id: "maintenance-api-turbulence-quarter",
                kind: "anomaly",
                settlementType: "turbulence",
                anomalyEffect: "maintenance_api_turbulence_quarter",
                elapsedSeconds: 0.37,
                count: 1,
                stunned: true,
            },
            {
                id: "maintenance-api-turbulence-two-seconds",
                kind: "anomaly",
                settlementType: "turbulence",
                anomalyEffect: "maintenance_api_turbulence_two_seconds",
                elapsedSeconds: 3.1,
                count: 1,
                stunned: true,
            },
            {
                id: "maintenance-api-turbulence-long",
                kind: "anomaly",
                settlementType: "turbulence",
                anomalyEffect: "maintenance_api_turbulence_two_seconds",
                elapsedSeconds: 12.1,
                count: 1,
                stunned: true,
            },
        ],
    }
    const turbulenceTimedAgentResult = await save("agents", turbulenceTimedAgent)
    assert.equal(turbulenceTimedAgentResult.savedItem.defaultCalculationConfig.events[0].elapsedSeconds, 0.25)
    assert.equal(turbulenceTimedAgentResult.savedItem.defaultCalculationConfig.events[1].elapsedSeconds, 4)
    assert.equal(
        turbulenceTimedAgentResult.savedItem.defaultCalculationConfig.events[2].elapsedSeconds,
        12,
        "elapsed Turbulence time beyond the base duration must survive maintenance save",
    )

    const anomalyData = await catalog()
    const anomalySource = anomalyData.anomalyEffects.effects[0]
    const anomalyCopy = cloneWithId(anomalySource, "maintenance_api_copy")
    const anomalyResult = await save("anomaly-effects", anomalyCopy)
    const anomalySaved = anomalyResult.savedItem
    assert.ok((await catalog()).anomalyEffects.effects.some(item => item.id === anomalySaved.id))
    await remove(`/api/maintenance/anomaly-effects/${encodeURIComponent(anomalySaved.maintenanceType)}/${encodeURIComponent(anomalySaved.id)}`)
    assert.equal((await catalog()).anomalyEffects.effects.some(item => item.id === anomalySaved.id), false)

    const idlessAnomaly = structuredClone(anomalySource)
    delete idlessAnomaly.id
    const generatedAnomaly = (await withPublicationFailure("anomaly_effects.json",
        () => save("anomaly-effects", idlessAnomaly))).savedItem
    assert.match(generatedAnomaly.id, /^anomaly_[0-9a-f]{10}$/)
    await remove(`/api/maintenance/anomaly-effects/${encodeURIComponent(generatedAnomaly.maintenanceType)}/${encodeURIComponent(generatedAnomaly.id)}`)

    const bossData = await catalog()
    const fieldTemplate = bossData.combatBuffs.fieldBuffs.find(item => item.effects?.length > 1)
    assert.ok(fieldTemplate, "Boss Buff integration requires a multi-effect Field Buff template")
    const bossTemplate = {
        sourceType: "boss",
        scope: "inCombat",
        bossName: { zhCN: "集成测试 Boss" },
        bossSource: { zhCN: "集成测试" },
        sourcePeriod: { zhCN: "集成测试期" },
        description: { zhCN: "使用真实后端契约验证 Boss Buff。" },
        coverage: { default: 0.6, min: 0.4, max: 0.6, step: 0.2 },
        effects: structuredClone(fieldTemplate.effects).map(({ coverage: _coverage, ...rule }) => rule),
        buffModifiers: structuredClone(fieldTemplate.buffModifiers ?? []),
    }
    const bossCopies = [1, 2].map(index => ({
        ...structuredClone(bossTemplate),
        id: `boss__maintenance_api_concurrent_${index}`,
        bossName: { zhCN: `并发集成测试 Boss ${index}` },
    }))
    const bossResults = await Promise.all(bossCopies.map(item => save("boss-buffs", item)))
    const catalogAfterConcurrentBossSaves = await catalog()
    for (const result of bossResults) {
        assert.ok(catalogAfterConcurrentBossSaves.combatBuffs.bossBuffs.some(item => item.id === result.savedItem.id))
    }
    await Promise.all(bossResults.map(result => remove(`/api/maintenance/boss-buffs/${encodeURIComponent(result.savedItem.id)}`)))
    const catalogAfterConcurrentBossDeletes = await catalog()
    for (const result of bossResults) {
        assert.equal(catalogAfterConcurrentBossDeletes.combatBuffs.bossBuffs.some(item => item.id === result.savedItem.id), false)
    }

    const generatedBoss = (await save("boss-buffs", bossTemplate)).savedItem
    assert.match(generatedBoss.id, /^boss_buff_[0-9a-f]{10}$/)
    assert.equal(generatedBoss.coverage, undefined)
    assert.ok(generatedBoss.effects.length > 1)
    assert.ok(generatedBoss.effects.every(rule => JSON.stringify(rule.coverage) === JSON.stringify({ default: 0.6, min: 0, max: 1, step: 0.1 })))
    await remove(`/api/maintenance/boss-buffs/${encodeURIComponent(generatedBoss.id)}`)

    const bossArchiveTemplate = bossData.bosses.bosses[0]
    const { encounters: _encounters, ...bossProfileTemplate } = bossArchiveTemplate
    const groupedBoss = {
        ...structuredClone(bossProfileTemplate),
        id: "boss.maintenance_api_grouped",
        name: { zhCN: "分组维护集成测试 Boss" },
    }
    const groupedEncounter = {
        ...structuredClone(bossArchiveTemplate.encounters[0]),
        id: "boss_encounter.maintenance_api_grouped.p1",
        appearances: [{ modeId: "critical_assault", gameVersion: "9.9", phaseNo: 1 }],
        mechanics: [{ id: "legacy_mechanic", name: { zhCN: "旧机制" }, description: { zhCN: "应被剥离" } }],
        scoreRules: [{ id: "legacy_score", score: 100, description: { zhCN: "应被剥离" } }],
    }
    const groupedResult = await save("boss-buffs", { boss: groupedBoss, encounter: groupedEncounter })
    assert.equal(groupedResult.savedBoss.id, groupedBoss.id)
    assert.equal(groupedResult.savedEncounter.id, groupedEncounter.id)
    assert.equal(groupedResult.savedItem.id, groupedEncounter.id)
    for (const value of [groupedResult.savedEncounter, groupedResult.savedItem]) {
        assert.equal("mechanics" in value, false)
        assert.equal("scoreRules" in value, false)
    }
    assert.equal(groupedResult.data.version, 2)
    assert.ok(groupedResult.meta.bossCombatBuffs.every(item => !("mechanics" in item) && !("scoreRules" in item)))
    const groupedSavedBoss = (await catalog()).bosses.bosses.find(item => item.id === groupedBoss.id)
    assert.ok(groupedSavedBoss)
    assert.equal("mechanics" in groupedSavedBoss.encounters[0], false)
    assert.equal("scoreRules" in groupedSavedBoss.encounters[0], false)

    const concurrentEncounters = [2, 3].map(phaseNo => ({
        ...structuredClone(groupedEncounter),
        id: `boss_encounter.maintenance_api_grouped.p${phaseNo}`,
        appearances: [{ modeId: "critical_assault", gameVersion: "9.9", phaseNo }],
    }))
    await Promise.all(concurrentEncounters.map(encounter => save("boss-buffs", { boss: groupedBoss, encounter })))
    const groupedAfterConcurrentSave = (await catalog()).bosses.bosses.find(item => item.id === groupedBoss.id)
    assert.deepEqual(groupedAfterConcurrentSave.encounters.map(item => item.id).sort(), [groupedEncounter, ...concurrentEncounters].map(item => item.id).sort())

    await withPublicationFailure("bosses.json", () =>
        remove(`/api/maintenance/boss-buffs/${encodeURIComponent(groupedBoss.id)}/${encodeURIComponent(concurrentEncounters[0].id)}`))
    const groupedAfterEncounterDelete = (await catalog()).bosses.bosses.find(item => item.id === groupedBoss.id)
    assert.equal(groupedAfterEncounterDelete.encounters.some(item => item.id === concurrentEncounters[0].id), false)
    await remove(`/api/maintenance/boss-buffs/${encodeURIComponent(groupedBoss.id)}`)
    assert.equal((await catalog()).bosses.bosses.some(item => item.id === groupedBoss.id), false)

    const teammateData = await catalog()
    const teammateSource = teammateData.combatBuffs.teammates.find(item => item.buffs?.length)
    assert.ok(teammateSource, "teammate Buff fixture must exist")
    const { buffs: _buffs, ...teammateBase } = teammateSource
    const teammateId = `${teammateSource.id}__maintenance_api_copy`
    const buff = cloneWithId(teammateSource.buffs[0], "maintenance_api_copy")
    buff.scope = "inCombat"
    buff.effects = [
        {
            id: "legacy_chain_target",
            type: "fixed",
            stat: "dmgBonus",
            mode: "flat",
            value: 20,
            target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["chain_"] }] },
        },
        {
            id: "legacy_element_damage",
            type: "fixed",
            stat: "dmgBonus",
            mode: "flat",
            value: 15,
            appliesTo: { elements: ["physical", "fire"] },
        },
        {
            id: "all_res_ignore",
            type: "fixed",
            stat: "allResIgnore",
            mode: "flat",
            value: 15,
            target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
        },
        {
            id: "flinch_duration",
            type: "fixed",
            stat: "anomalyDurationBonusSeconds",
            mode: "flat",
            value: 5,
            target: { kind: "anomaly", settlementType: "disorder", anomalyEffects: ["flinch"] },
        },
        {
            id: "all_release_def_ignore",
            type: "fixed",
            stat: "enemyDefIgnore",
            mode: "flat",
            value: 8,
            target: { kind: "anomaly", settlementType: "release", anomalyEffects: [] },
        },
        {
            id: "broad_anomaly_damage",
            type: "fixed",
            stat: "anomalyDamageBonus",
            mode: "flat",
            value: 15,
            target: {
                kind: "default",
                settlementType: "attribute",
                anomalyEffects: ["assault"],
                anomalyVariants: ["normal"],
            },
        },
    ]
    // Three independent HTTP writers share combat_buffs.json. Read back all
    // records before deleting any to catch stale read-modify-write cycles.
    const parallelIds = [1, 2].map(index => `${teammateId}_concurrent_${index}`)
    const fieldCopy = cloneWithId(fieldTemplate, "concurrent_field")
    const [fieldSaved] = await Promise.all([
        save("field-buffs", fieldCopy),
        ...parallelIds.map(id => save("teammate-buffs", {
            teammate: { ...teammateBase, id },
            buff: cloneWithId(buff, id),
        })),
    ])
    const combined = (await catalog()).combatBuffs
    assert.ok(combined.fieldBuffs.some(item => item.id === fieldSaved.savedItem.id))
    for (const id of parallelIds) assert.ok(combined.teammates.some(item => item.id === id))
    for (const id of parallelIds) await remove(`/api/maintenance/teammate-buffs/${id}`)
    await remove(`/api/maintenance/field-buffs/${fieldSaved.savedItem.id}`)

    const teammateResult = await save("teammate-buffs", {
        teammate: { ...teammateBase, id: teammateId },
        buff,
    })
    assert.equal(teammateResult.savedItem.teammateId, teammateId)
    assert.equal(teammateResult.savedItem.teammateName.zhCN, teammateBase.name.zhCN)
    assert.deepEqual(teammateResult.savedItem.effects[0].target.skillTargets, [{ kind: "skillType", skillType: "chain" }])
    assert.deepEqual(teammateResult.savedItem.effects.slice(1, 3).map(rule => rule.stat), ["physicalDmg", "fireDmg"])
    const savedAllResIgnore = teammateResult.savedItem.effects[3]
    assert.equal(savedAllResIgnore.id, "all_res_ignore")
    assert.equal(savedAllResIgnore.stat, "allResIgnore")
    assert.equal(savedAllResIgnore.value, 15)
    assert.deepEqual(savedAllResIgnore.target, {
        kind: "skill",
        skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
    })
    const savedFlinchDuration = teammateResult.savedItem.effects[4]
    assert.equal(savedFlinchDuration.stat, "anomalyDurationBonusSeconds")
    assert.deepEqual(savedFlinchDuration.target, {
        kind: "anomaly",
        settlementType: "disorder",
        anomalyEffects: ["flinch"],
    })
    const savedAllRelease = teammateResult.savedItem.effects[5]
    assert.equal(savedAllRelease.stat, "enemyDefIgnore")
    assert.deepEqual(savedAllRelease.target, {
        kind: "anomaly",
        settlementType: "release",
    })
    const savedBroadAnomalyDamage = teammateResult.savedItem.effects.find(rule => rule.id === "broad_anomaly_damage")
    assert.ok(savedBroadAnomalyDamage)
    assert.equal(savedBroadAnomalyDamage.stat, "anomalyDamageBonus")
    assert.deepEqual(savedBroadAnomalyDamage.target, { kind: "default" })
    assert.equal(JSON.stringify(teammateResult.savedItem).includes("moveIdPrefixes"), false)
    assert.equal(JSON.stringify(teammateResult.savedItem).includes("appliesTo"), false)
    const reloadedTeammate = (await catalog()).combatBuffs.teammates.find(item => item.id === teammateId)
    assert.equal(reloadedTeammate?.attribute, teammateBase.attribute)
    assert.equal(reloadedTeammate?.specialty, teammateBase.specialty)
    const reloadedTeammateBuff = reloadedTeammate?.buffs.find(item => item.id === buff.id)
    assert.ok(reloadedTeammateBuff)
    assert.equal(reloadedTeammateBuff.effects.find(rule => rule.id === "all_res_ignore")?.stat, "allResIgnore")
    assert.deepEqual(reloadedTeammateBuff.effects.find(rule => rule.id === "flinch_duration")?.target, savedFlinchDuration.target)
    assert.deepEqual(reloadedTeammateBuff.effects.find(rule => rule.id === "all_release_def_ignore")?.target, savedAllRelease.target)
    assert.deepEqual(reloadedTeammateBuff.effects.find(rule => rule.id === "broad_anomaly_damage")?.target, { kind: "default" })

    const { buffs: robinBuffs, ...robinBase } = teammateData.combatBuffs.teammates.find(item => item.id === "robin")
    const robinCopy = { ...robinBase, id: "robin__maintenance_api_copy" }
    const robinAriaTemplate = robinBuffs.find(item => item.id === "robin.special.guardian_aria")
    const aria = {
        ...cloneWithId(robinAriaTemplate, "maintenance_api_copy"),
        effects: [{
            id: "maintenance_api_guardian_aria_def",
            type: "formula",
            target: { kind: "default" },
            stat: "defFlat",
            mode: "flat",
            source: { variable: "x", label: { zhCN: "知更鸟初始最大生命值" }, defaultValue: 26000, min: 0, step: 500 },
            formula: {
                expression: "clamp(floor((x - 16000) / 1000) * rate, 0, cap)",
                parameters: { rate: 80, cap: 800 },
                parameterSources: {
                    rate: { kind: "teammateSkillScaling", level14: 86, level16: 92 },
                    cap: { kind: "teammateSkillScaling", level14: 860, level16: 920 },
                },
                valueUnit: "storedValue",
            },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }],
        buffModifiers: [],
    }
    delete aria.mechanismRef
    delete aria.effectIds
    aria.effects[0].formula.parameterSources.rate.level14 = 87
    await save("teammate-buffs", { teammate: robinCopy, buff: aria })
    const savedAria = (await catalog()).combatBuffs.teammates.find(item => item.id === robinCopy.id).buffs.find(item => item.id === aria.id)
    assert.deepEqual(savedAria.effects[0].formula, aria.effects[0].formula)
    assert.deepEqual(savedAria.description, aria.description)
    await saveRejected("teammate-buffs", {
        teammate: robinCopy, buff: { ...aria, description: { zhCN: "提升{unknown}点防御力" } },
    }, "未定义队友技能成长参数")

    const linkedAria = {
        ...structuredClone(robinAriaTemplate),
        id: "maintenance_api_linked_aria",
    }
    await save("teammate-buffs", { teammate: robinCopy, buff: linkedAria })
    const rawLinkedAria = (await catalog()).combatBuffs.teammates
        .find(item => item.id === robinCopy.id).buffs.find(item => item.id === linkedAria.id)
    assert.deepEqual(rawLinkedAria.effects, [], "linked teammate buff stores no derived formula on disk")
    assert.deepEqual(rawLinkedAria.mechanismRef, { agentId: "robin", mechanismId: "guardian_aria" })
    const runtimeCatalog = await request("/api/catalog")
    const runtimeLinkedAria = runtimeCatalog.combatBuffs.find(item => item.id === linkedAria.id)
    assert.equal(runtimeLinkedAria.effects[0].formula.parameterSources.rate.level14, 86)
    assert.deepEqual(runtimeLinkedAria.effects[0].formula.parameters, { rate: 80, cap: 800 })
    await saveRejected("teammate-buffs", {
        teammate: robinCopy,
        buff: { ...linkedAria, id: "maintenance_api_missing_mechanism", mechanismRef: { agentId: "robin", mechanismId: "missing_mechanism" } },
    }, "找不到共享机制")
    await save("teammate-buffs", {
        teammate: robinCopy,
        buff: { ...linkedAria, id: "maintenance_api_inline_drift", effects: structuredClone(aria.effects) },
    })
    const cleanedDrift = (await catalog()).combatBuffs.teammates
        .find(item => item.id === robinCopy.id).buffs.find(item => item.id === "maintenance_api_inline_drift")
    assert.deepEqual(cleanedDrift.effects, [], "cleaner strips client-submitted derived rules on linked buffs")
    await remove(`/api/maintenance/teammate-buffs/${robinCopy.id}/maintenance_api_inline_drift`)

    const robinBeatTemplate = robinBuffs.find(item => item.id === "robin.core_guardian_aria_beat")
    const linkedBeat = {
        ...structuredClone(robinBeatTemplate),
        id: "maintenance_api_linked_beat",
        modifierIds: { guardian_aria_beat_amplify: "maintenance_api_linked_beat_mod" },
        buffModifiers: [{ id: "client_inline_drift_mod", operation: "multiplyResolvedValue", factor: 99, targetBuffIds: ["wrong"], targetEffectIds: [] }],
    }
    const robinCopyBuffsBeforeBeat = (await catalog()).combatBuffs.teammates
        .find(item => item.id === robinCopy.id).buffs
    const beatBuffOrder = [...robinCopyBuffsBeforeBeat.map(item => item.id).filter(id => id !== linkedBeat.id), linkedBeat.id]
    await save("teammate-buffs", { teammate: robinCopy, buff: linkedBeat, buffOrder: beatBuffOrder })
    const robinCopyGroupAfterBeat = (await catalog()).combatBuffs.teammates.find(item => item.id === robinCopy.id)
    const rawLinkedBeat = robinCopyGroupAfterBeat.buffs.find(item => item.id === linkedBeat.id)
    assert.deepEqual(robinCopyGroupAfterBeat.buffs.map(item => item.id), beatBuffOrder)
    assert.deepEqual(rawLinkedBeat.effects, [])
    assert.deepEqual(rawLinkedBeat.buffModifiers, [], "linked modifier buff stores no inline modifiers on disk")
    assert.deepEqual(rawLinkedBeat.mechanismRef, { agentId: "robin", mechanismId: "guardian_aria_beat" })
    assert.deepEqual(rawLinkedBeat.modifierIds, { guardian_aria_beat_amplify: "maintenance_api_linked_beat_mod" })
    const runtimeCatalogWithBeat = await request("/api/catalog")
    const runtimeLinkedBeat = runtimeCatalogWithBeat.combatBuffs.find(item => item.id === linkedBeat.id)
    assert.equal(runtimeLinkedBeat.buffModifiers[0].id, "maintenance_api_linked_beat_mod")
    assert.deepEqual(runtimeLinkedBeat.buffModifiers[0].targetBuffIds, [linkedAria.id])
    assert.deepEqual(runtimeLinkedBeat.buffModifiers[0].targetEffectIds, ["robin_special_guardian_aria_def"])
    await remove(`/api/maintenance/teammate-buffs/${robinCopy.id}`)

    // Shared mechanism API round-trips and reverse-reference protection (runs in isolated temp dataDir).
    {
        const astraGroupRaw = (await catalog()).combatBuffs.teammates.find(item => item.id === "yaojiayin")
        const astraRawBefore = JSON.stringify(await readFile(path.join(tempDataDir, "agents.json"), "utf8"))
        const astraLinks = astraGroupRaw.buffs.filter(item => item.mechanismRef?.mechanismId)
        assert.equal(astraLinks.length, 4, "yaojiayin has 4 linked teammate buffs")
        for (const linked of astraLinks) {
            assert.deepEqual(linked.effects, [], "linked teammate buff stores no derived effects on disk")
            await save("teammate-buffs", { teammate: { ...astraGroupRaw, buffs: astraGroupRaw.buffs }, buff: linked })
        }

        // Saving an expanded (projected) linked buff from /api/catalog strips derived copies on disk and round-trips.
        const expandedCatalog = await request("/api/catalog")
        for (const expandedId of ["yaojiayin.core_andante_atk", "yaojiayin.cinema_2.core_andante_atk_bonus", "yaojiayin.special_aria_buff", "yaojiayin.cinema_1.enemy_res_reduction"]) {
            const expandedBuff = expandedCatalog.combatBuffs.find(item => item.id === expandedId)
            assert.ok(expandedBuff.effects.length || expandedBuff.buffModifiers.length, `expanded ${expandedId} has projected rules`)
            await save("teammate-buffs", { teammate: { ...astraGroupRaw, buffs: astraGroupRaw.buffs }, buff: expandedBuff })
            const persisted = (await catalog()).combatBuffs.teammates
                .find(item => item.id === "yaojiayin").buffs.find(item => item.id === expandedId)
            assert.deepEqual(persisted.effects, [])
            assert.deepEqual(persisted.buffModifiers, [])
        }
        assert.equal(JSON.stringify(await readFile(path.join(tempDataDir, "agents.json"), "utf8")), astraRawBefore)

        // Cross-character pair mismatch: zhao does not own robin's guardian_aria mechanism.
        const robinGroupForMismatch = (await catalog()).combatBuffs.teammates.find(item => item.id === "robin")
        await saveRejected("teammate-buffs", {
            teammate: astraGroupRaw,
            buff: {
                ...structuredClone(robinGroupForMismatch.buffs.find(item => item.id === "robin.special.guardian_aria")),
                id: "cross_role_mismatch_probe",
                mechanismRef: { agentId: "zhao", mechanismId: "guardian_aria" },
            },
        }, "找不到共享机制")

        // Same-side target ambiguity in candidate group: group already has a C2 modifier targeting
        // core_andante_atk, so adding a second consumer of core_andante_atk must be rejected even
        // though the submitted buff itself has no modifiers.
        await saveRejected("teammate-buffs", {
            teammate: astraGroupRaw,
            buff: { ...structuredClone(astraLinks[0]), id: "duplicate_aria_consumer_probe" },
        }, "共享机制引用|cannot resolve|反向引用")

        // Delete a teammate target buff still modified by sibling C2 -> rejected and disk unchanged.
        const coreTeamBuffId = "yaojiayin.core_andante_atk"
        await removeRejected(`/api/maintenance/teammate-buffs/yaojiayin/${encodeURIComponent(coreTeamBuffId)}`, "共享机制引用|反向引用")
        assert.ok((await catalog()).combatBuffs.teammates.find(item => item.id === "yaojiayin").buffs.some(item => item.id === coreTeamBuffId))

        // Deleting an agent whose mechanisms are referenced by teammate buffs -> rejected and agent kept.
        await removeRejected("/api/maintenance/agents/yaojiayin", "共享机制引用|反向引用")
        assert.ok((await catalog()).agents.agents.some(item => item.id === "yaojiayin"))

        // Removing a mechanism from the owner agent while linked team buffs still reference it -> rejected.
        const astraAgentRaw = structuredClone((await catalog()).agents.agents.find(item => item.id === "yaojiayin"))
        astraAgentRaw.combatBuffs.sharedMechanisms = astraAgentRaw.combatBuffs.sharedMechanisms
            .filter(item => item.id !== "aria_buff")
        await saveRejected("agents", astraAgentRaw, "共享机制引用|反向引用|不存在")
        assert.equal((await catalog()).agents.agents.find(item => item.id === "yaojiayin").combatBuffs.sharedMechanisms.length, 4)

        // Expanded self linked buff round-trip: effects populated from runtime catalog -> stripped on save.
        const expandedAstra = expandedCatalog.agents.find(item => item.id === "yaojiayin")
        assert.ok(expandedAstra.combatBuffs.corePassive.effects.length > 0)
        await save("agents", expandedAstra)
        const savedAstraRaw = (await catalog()).agents.agents.find(item => item.id === "yaojiayin")
        assert.deepEqual(savedAstraRaw.combatBuffs.corePassive.effects, [])
        assert.deepEqual(savedAstraRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).effects, [])
    }

    // 4A followBuffCoverage reverse-reference protection & expanded save round-trip (isolated temp dataDir).
    {
        const lucyGroupRaw = (await catalog()).combatBuffs.teammates.find(item => item.id === "lucy")
        const lucyAgentRaw = structuredClone((await catalog()).agents.agents.find(item => item.id === "lucy"))
        const cheerTeamId = "lucy.ex_special_cheer_on"
        const lucyGroupOnDisk = async () => JSON.parse(await readFile(path.join(tempDataDir, "combat_buffs.json"), "utf8")).teammates
            .find(item => item.id === "lucy")

        // Expanded linked buffs from /api/catalog save back as pure refs on disk.
        const expandedCatalog = await request("/api/catalog")
        const expandedLucyCheer = expandedCatalog.combatBuffs.find(item => item.id === cheerTeamId)
        assert.equal(expandedLucyCheer.effects.length, 1)
        await save("teammate-buffs", { teammate: { ...lucyGroupRaw, buffs: lucyGroupRaw.buffs }, buff: expandedLucyCheer })
        const persistedLucyCheer = (await catalog()).combatBuffs.teammates.find(item => item.id === "lucy").buffs
            .find(item => item.id === cheerTeamId)
        assert.deepEqual(persistedLucyCheer.effects, [])
        assert.deepEqual(persistedLucyCheer.buffModifiers, [])
        assert.deepEqual(persistedLucyCheer.effectIds, { cheer_on_atk: "lucy_ex_special_cheer_on_atk" })
        const lucyGroupBeforeRejectedDelete = await lucyGroupOnDisk()

        // C4 followBuffCoverage depends on cheer_on mechanism: deleting target team buff or removing mechanism rejected on disk.
        await removeRejected(`/api/maintenance/teammate-buffs/lucy/${encodeURIComponent(cheerTeamId)}`, "共享机制引用|反向引用|cannot resolve")
        assert.deepEqual(await lucyGroupOnDisk(), lucyGroupBeforeRejectedDelete)

        const lucyMechanismRemoved = structuredClone(lucyAgentRaw)
        lucyMechanismRemoved.combatBuffs.sharedMechanisms = lucyMechanismRemoved.combatBuffs.sharedMechanisms
            .filter(item => item.id !== "cheer_on")
        await saveRejected("agents", lucyMechanismRemoved, "共享机制引用|反向引用|不存在|目标共享机制")

        const lucyMissingCoverage = structuredClone(lucyAgentRaw)
        delete lucyMissingCoverage.combatBuffs.sharedMechanisms.find(item => item.id === "cheer_on").effects[0].coverage
        const agentsFile = path.join(tempDataDir, "agents.json")
        const beforeMissingCoverage = await readFile(agentsFile)
        await saveRejected("agents", lucyMissingCoverage, "未配置覆盖率.*cheer_on_atk")
        assert.deepEqual(await readFile(agentsFile), beforeMissingCoverage)

        // Cleaner strips factor from followBuffCoverage templates before persistence (validation also rejects raw factor).
        const lucyFactorDraft = structuredClone(lucyAgentRaw)
        lucyFactorDraft.combatBuffs.sharedMechanisms
            .find(item => item.id === "cheer_on_crit_dmg").buffModifiers[0].factor = 2
        await save("agents", lucyFactorDraft)
        const cleanedMod = (await catalog()).agents.agents.find(item => item.id === "lucy")
            .combatBuffs.sharedMechanisms.find(item => item.id === "cheer_on_crit_dmg").buffModifiers[0]
        assert.equal(cleanedMod.factor, undefined)
        assert.equal(cleanedMod.operation, "followBuffCoverage")

        // Expanded self linked C4 & darkbreaker save back without inline effects, preserving legacy effectIds.
        const expandedLucyAgent = expandedCatalog.agents.find(item => item.id === "lucy")
        assert.ok(expandedLucyAgent.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 4).effects.length > 0)
        await save("agents", expandedLucyAgent)
        const savedLucyRaw = (await catalog()).agents.agents.find(item => item.id === "lucy")
        assert.deepEqual(savedLucyRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 4).effects, [])
        assert.deepEqual(savedLucyRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 4).effectIds, { cheer_on_crit_dmg_bonus: "lucy-c4-cheer-on-crit-dmg" })

        const expandedLuciaAgent = expandedCatalog.agents.find(item => item.id === "lucia_elowen")
        await save("agents", expandedLuciaAgent)
        const savedLuciaRaw = (await catalog()).agents.agents.find(item => item.id === "lucia_elowen")
        assert.deepEqual(savedLuciaRaw.combatBuffs.corePassive.effects, [])
        assert.deepEqual(savedLuciaRaw.combatBuffs.skillBuffs.find(item => item.id === "darkbreaker").effectIds, { darkbreaker_sheer_force: "lucia-skill-darkbreaker-sheer-force" })
    }

    // 4B soukaku / pan_yinhu / caesar_king shared mechanisms: expanded round-trip, template edit, reverse references.
    {
        const readDiskAgent = async id => JSON.parse(await readFile(path.join(tempDataDir, "agents.json"), "utf8")).agents.find(item => item.id === id)
        const readDiskGroup = async id => JSON.parse(await readFile(path.join(tempDataDir, "combat_buffs.json"), "utf8")).teammates.find(item => item.id === id)
        const expandedNow = async () => {
            await request("/api/maintenance/refresh-catalog", { method: "POST", headers: { Origin: baseUrl } })
            return request("/api/catalog")
        }

        // Saving expanded 4B consumers back to disk keeps pure refs and exact legacy effect/modifier IDs.
        // (Strip cleaner-normalized defaultChecked:false on cinemaBuffs and sourceLabel on teammate buffs before comparing.)
        const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)
        const stripSourceLabel = item => { const { sourceLabel, ...rest } = item; return rest }
        const expanded0 = await expandedNow()
        for (const agentId of ["soukaku", "pan_yinhu", "caesar_king"]) {
            const beforeAgent = await readDiskAgent(agentId)
            await save("agents", expanded0.agents.find(item => item.id === agentId))
            const afterAgent = await readDiskAgent(agentId)
            assert.deepEqual(afterAgent.combatBuffs.sharedMechanisms, beforeAgent.combatBuffs.sharedMechanisms, `${agentId} sharedMechanisms exact roundtrip`)
            assert.deepEqual(
                { ...afterAgent.combatBuffs, cinemaBuffs: stripCinDefault(afterAgent.combatBuffs.cinemaBuffs) },
                { ...beforeAgent.combatBuffs, cinemaBuffs: stripCinDefault(beforeAgent.combatBuffs.cinemaBuffs) },
                `${agentId} combatBuffs roundtrips with refs kept and effects cleared`,
            )
        }
        for (const groupId of ["soukaku", "pan_yinhu", "caesar_king"]) {
            const beforeGroup = await readDiskGroup(groupId)
            const group = beforeGroup
            for (const rawBuff of group.buffs) {
                const expandedBuff = expanded0.combatBuffs.find(item => item.id === rawBuff.id)
                assert.ok(expandedBuff && (expandedBuff.effects.length > 0 || expandedBuff.buffModifiers.length > 0))
                const draft = { ...rawBuff, effects: expandedBuff.effects, buffModifiers: expandedBuff.buffModifiers }
                await save("teammate-buffs", { teammate: group, buff: draft })
            }
            const savedGroup = await readDiskGroup(groupId)
            assert.deepEqual(savedGroup.buffs.map(stripSourceLabel), beforeGroup.buffs.map(stripSourceLabel), `${groupId} teammate buffs save back as pure refs with identical IDs`)
        }

        // Editing a shared template once updates both self and team consumers after real catalog refresh.
        const soukakuDraft = structuredClone(await readDiskAgent("soukaku"))
        soukakuDraft.combatBuffs.sharedMechanisms.find(item => item.id === "fly_the_flag_ice_dmg").effects[0].value = 24
        await save("agents", soukakuDraft)
        const panDraft = structuredClone(await readDiskAgent("pan_yinhu"))
        panDraft.combatBuffs.sharedMechanisms.find(item => item.id === "stupefaction_c1_dmg").effects[0].value = 12
        await save("agents", panDraft)
        const afterEdit = await expandedNow()
        assert.equal(afterEdit.agents.find(item => item.id === "soukaku").combatBuffs.additionalAbility.effects[0].value, 24)
        assert.equal(afterEdit.combatBuffs.find(item => item.id === "soukaku.additional_ice_damage").effects[0].value, 24)
        assert.equal(afterEdit.combatBuffs.find(item => item.id === "soukaku.additional_ice_damage").effects[0].id, "soukaku_additional_ice_damage")
        assert.equal(afterEdit.agents.find(item => item.id === "pan_yinhu").combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 1).effects[0].value, 12)
        assert.equal(afterEdit.combatBuffs.find(item => item.id === "pan_yinhu.cinema_1_stupefaction_dmg").effects[0].value, 12)

        // Reverse-reference protection: dependent modifiers/buffs block deleting or unlinking target consumers/mechanisms.
        const panGroupBefore = await readDiskGroup("pan_yinhu")
        await removeRejected(`/api/maintenance/teammate-buffs/pan_yinhu/${encodeURIComponent("pan_yinhu.additional_stupefaction_dmg")}`, "共享机制引用|反向引用|cannot resolve")
        await removeRejected(`/api/maintenance/teammate-buffs/pan_yinhu/${encodeURIComponent("pan_yinhu.core_open_meridians_sheer_force")}`, "共享机制引用|反向引用|cannot resolve")
        assert.deepEqual(await readDiskGroup("pan_yinhu"), panGroupBefore)

        const panAgentBefore = await readDiskAgent("pan_yinhu")
        for (const mechanismId of ["stupefaction_dmg", "open_meridians_sheer_force"]) {
            const broken = structuredClone(panAgentBefore)
            broken.combatBuffs.sharedMechanisms = broken.combatBuffs.sharedMechanisms.filter(item => item.id !== mechanismId)
            await saveRejected("agents", broken, "共享机制引用|反向引用|不存在|目标共享机制")
        }
        assert.deepEqual(await readDiskAgent("pan_yinhu"), panAgentBefore)

        const caesarGroupBefore = await readDiskGroup("caesar_king")
        await removeRejected(`/api/maintenance/teammate-buffs/caesar_king/${encodeURIComponent("caesar.core_radiant_aegis_atk")}`, "共享机制引用|反向引用|cannot resolve")
        assert.deepEqual(await readDiskGroup("caesar_king"), caesarGroupBefore)
        const caesarAgentBefore = await readDiskAgent("caesar_king")
        const caesarBroken = structuredClone(caesarAgentBefore)
        caesarBroken.combatBuffs.sharedMechanisms = caesarBroken.combatBuffs.sharedMechanisms.filter(item => item.id !== "radiant_aegis_atk")
        await saveRejected("agents", caesarBroken, "共享机制引用|反向引用|不存在|目标共享机制")
        assert.deepEqual(await readDiskAgent("caesar_king"), caesarAgentBefore)

        // Deleting the dependent C6 itself is allowed and does not get falsely rejected.
        await remove(`/api/maintenance/teammate-buffs/pan_yinhu/${encodeURIComponent("pan_yinhu.cinema_6_open_meridians_amplify")}`)
        await save("teammate-buffs", { teammate: panGroupBefore, buff: panGroupBefore.buffs.find(item => item.id === "pan_yinhu.cinema_6_open_meridians_amplify") })
    }

    // 4C qianxia / youye shared mechanisms: sandbox round-trip, template edit, reverse references.
    {
        const readDiskAgent = async id => JSON.parse(await readFile(path.join(tempDataDir, "agents.json"), "utf8")).agents.find(item => item.id === id)
        const readDiskGroup = async id => JSON.parse(await readFile(path.join(tempDataDir, "combat_buffs.json"), "utf8")).teammates.find(item => item.id === id)
        const expandedNow = async () => {
            await request("/api/maintenance/refresh-catalog", { method: "POST", headers: { Origin: baseUrl } })
            return request("/api/catalog")
        }
        const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)
        const stripSourceLabel = item => { const { sourceLabel, ...rest } = item; return rest }

        const expanded0 = await expandedNow()
        for (const agentId of ["qianxia", "youye"]) {
            const beforeAgent = await readDiskAgent(agentId)
            await save("agents", expanded0.agents.find(item => item.id === agentId))
            const afterAgent = await readDiskAgent(agentId)
            assert.deepEqual(afterAgent.combatBuffs.sharedMechanisms, beforeAgent.combatBuffs.sharedMechanisms, `${agentId} 4C sharedMechanisms exact roundtrip`)
            assert.deepEqual(
                { ...afterAgent.combatBuffs, cinemaBuffs: stripCinDefault(afterAgent.combatBuffs.cinemaBuffs) },
                { ...beforeAgent.combatBuffs, cinemaBuffs: stripCinDefault(beforeAgent.combatBuffs.cinemaBuffs) },
                `${agentId} 4C combatBuffs roundtrips with refs and IDs kept`,
            )
        }
        for (const groupId of ["qianxia", "youye"]) {
            const beforeGroup = await readDiskGroup(groupId)
            for (const rawBuff of beforeGroup.buffs) {
                const expandedBuff = expanded0.combatBuffs.find(item => item.id === rawBuff.id)
                assert.ok(expandedBuff && expandedBuff.effects.length > 0, `${rawBuff.id} expanded in /api/catalog`)
                const draft = { ...rawBuff, effects: expandedBuff.effects, buffModifiers: expandedBuff.buffModifiers }
                await save("teammate-buffs", { teammate: beforeGroup, buff: draft })
            }
            const savedGroup = await readDiskGroup(groupId)
            assert.deepEqual(savedGroup.buffs.map(stripSourceLabel), beforeGroup.buffs.map(stripSourceLabel), `${groupId} 4C teammate buffs save back as pure links with identical IDs`)
        }

        // Single template edit updates both self and team consumers; modifier template edit keeps legacy modifier IDs.
        const origQ = await readDiskAgent("qianxia")
        const origY = await readDiskAgent("youye")
        const qDraft = structuredClone(origQ)
        qDraft.combatBuffs.sharedMechanisms.find(item => item.id === "daydream_stun_dmg").effects[0].value = 34
        await save("agents", qDraft)
        const yDraft = structuredClone(origY)
        yDraft.combatBuffs.sharedMechanisms.find(item => item.id === "sweet_scare_c1").buffModifiers.find(m => m.id === "c1_amp_anomaly").factor = 1.4
        await save("agents", yDraft)
        const afterEdit = await expandedNow()
        assert.equal(afterEdit.agents.find(item => item.id === "qianxia").combatBuffs.additionalAbility.effects[0].value, 34)
        assert.equal(afterEdit.combatBuffs.find(item => item.id === "buff_23620b7000").effects[0].value, 34)
        assert.equal(afterEdit.combatBuffs.find(item => item.id === "buff_23620b7000").effects[0].id, "effect_3e2511fe0a")
        const selfYC1 = afterEdit.agents.find(item => item.id === "youye").combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 1)
        const teamYC1 = afterEdit.combatBuffs.find(item => item.id === "youye.cinema_1.amplify_additional_ability")
        assert.equal(selfYC1.buffModifiers.find(m => m.id === "youye-c1-amplify-additional-anomaly").factor, 1.4)
        assert.equal(teamYC1.buffModifiers.find(m => m.id === "youye_cinema1_amplify_additional").factor, 1.4)
        assert.deepEqual((await readDiskAgent("youye")).combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 1).effects, [])

        // Reverse-reference protection: deleting team additional target while team C1 links it -> HTTP 400, disk unchanged.
        const yGroupBefore = await readDiskGroup("youye")
        await removeRejected(`/api/maintenance/teammate-buffs/youye/${encodeURIComponent("youye.additional_ability.anomaly_damage_bonus")}`, "共享机制引用|反向引用|cannot resolve")
        assert.deepEqual(await readDiskGroup("youye"), yGroupBefore)

        // Deleting self additionalAbility while self C1 amplify modifier remains -> HTTP 400, disk unchanged.
        const currentDiskY = await readDiskAgent("youye")
        const brokenSelfY = structuredClone(currentDiskY)
        brokenSelfY.combatBuffs.additionalAbility = null
        await saveRejected("agents", brokenSelfY, "共享机制引用|反向引用|cannot resolve|目标")
        assert.deepEqual(await readDiskAgent("youye"), currentDiskY)

        // Deleting shared mechanism template while linked consumers still reference it -> HTTP 400, disk unchanged.
        const brokenTemplateY = structuredClone(origY)
        brokenTemplateY.combatBuffs.sharedMechanisms = brokenTemplateY.combatBuffs.sharedMechanisms.filter(item => item.id !== "tanuki_wish_anomaly_bonus")
        await saveRejected("agents", brokenTemplateY, "共享机制引用|反向引用|不存在|目标|机制")
        const diskYAfterRejected = await readDiskAgent("youye")
        assert.equal(diskYAfterRejected.combatBuffs.sharedMechanisms.length, 5)
        assert.ok(diskYAfterRejected.combatBuffs.sharedMechanisms.some(item => item.id === "tanuki_wish_anomaly_bonus"))

        // Unlinking team additional target (removing mechanismRef) while C1 modifier references that mechanism is rejected.
        const unlinkedTarget = { ...structuredClone(yGroupBefore.buffs.find(b => b.id === "youye.additional_ability.anomaly_damage_bonus")), mechanismRef: undefined, effectIds: undefined, effects: [] }
        delete unlinkedTarget.mechanismRef
        delete unlinkedTarget.effectIds
        await saveRejected("teammate-buffs", { teammate: yGroupBefore, buff: unlinkedTarget }, "共享机制|mechanismRef|effects|引用|规则")

        // Deleting the dependent C1 buff itself is allowed and restores cleanly.
        await remove(`/api/maintenance/teammate-buffs/youye/${encodeURIComponent("youye.cinema_1.amplify_additional_ability")}`)
        assert.equal((await readDiskGroup("youye")).buffs.some(b => b.id === "youye.cinema_1.amplify_additional_ability"), false)
        await save("teammate-buffs", { teammate: yGroupBefore, buff: yGroupBefore.buffs.find(b => b.id === "youye.cinema_1.amplify_additional_ability") })
        const byId = (a, b) => String(a.id).localeCompare(String(b.id))
        assert.deepEqual(
            (await readDiskGroup("youye")).buffs.map(stripSourceLabel).sort(byId),
            yGroupBefore.buffs.map(stripSourceLabel).sort(byId),
        )
    }

    const { buffs: astraBuffs, ...astraBase } = teammateData.combatBuffs.teammates.find(item => item.id === "yaojiayin")
    const astraCopy = { ...astraBase, id: "yaojiayin__maintenance_api_copy" }
    const astraSkill = cloneWithId(astraBuffs.find(item => item.id === "yaojiayin.cinema_1.enemy_res_reduction"), "maintenance_api_copy")
    delete astraSkill.mechanismRef
    delete astraSkill.effectIds
    astraSkill.effects = [{
        id: "maintenance_api_inline_aria_damage",
        type: "fixed",
        stat: "dmgBonus",
        mode: "flat",
        value: 20,
        target: { kind: "default" },
        valueSource: { kind: "teammateSkillScaling", field: "damage", level14: 22, level16: 24 },
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        requirement: { excludedAgentIds: ["yaojiayin"] },
    }]
    astraSkill.effects[0].valueSource.level16 = 23
    await save("teammate-buffs", { teammate: astraCopy, buff: astraSkill })
    const savedSkill = (await catalog()).combatBuffs.teammates.find(item => item.id === astraCopy.id).buffs[0]
    assert.deepEqual(savedSkill.effects.map(rule => rule.valueSource), astraSkill.effects.map(rule => rule.valueSource))
    astraSkill.effects[0].valueSource.level14 = null
    delete astraSkill.effects[0].valueSource.level14
    await saveRejected("teammate-buffs", { teammate: astraCopy, buff: astraSkill }, "12、14、16")
    await remove(`/api/maintenance/teammate-buffs/${astraCopy.id}`)

    const remielleSource = teammateData.combatBuffs.teammates.find(item => item.id === "remielle_dan")
    const { buffs: _remielleBuffs, ...remielleBase } = remielleSource
    const remielleCopyId = "remielle_dan__maintenance_api_copy"
    const remielleCoreCopy = cloneWithId(remielleSource.buffs.find(item => item.id === "remielle_dan.core_passive.alienation"), "maintenance_api_copy")
    await save("teammate-buffs", {
        teammate: { ...remielleBase, id: remielleCopyId },
        buff: remielleCoreCopy,
    })
    const reloadedRemielleCopy = (await catalog()).combatBuffs.teammates.find(item => item.id === remielleCopyId)
    assert.equal(reloadedRemielleCopy.runtimeParameters, undefined,
        "teammate maintenance should not create group runtime parameters")
    assert.deepEqual(reloadedRemielleCopy.buffs[0].runtimeParameters, remielleCoreCopy.runtimeParameters,
        "teammate maintenance should retain per-Buff runtime parameters")
    assert.deepEqual(
        reloadedRemielleCopy.buffs[0].effects.find(rule => rule.id === "remielle_dan_core_three_anomaly_alienation")
            .requirement.runtimeParameter,
        { id: "anomalyAgentCount", oneOf: [3] },
        "teammate maintenance should retain runtime-parameter requirements",
    )
    await remove(`/api/maintenance/teammate-buffs/${encodeURIComponent(remielleCopyId)}`)

    const orderSecondBuff = cloneWithId(reloadedTeammateBuff, "order_second")
    const orderThirdBuff = cloneWithId(reloadedTeammateBuff, "order_third")
    await save("teammate-buffs", {
        teammate: { ...teammateBase, id: teammateId },
        buff: orderSecondBuff,
    })
    assert.deepEqual(
        (await catalog()).combatBuffs.teammates.find(item => item.id === teammateId)?.buffs.map(item => item.id),
        [buff.id, orderSecondBuff.id],
        "legacy teammate saves without buffOrder should preserve the existing order and append new Buffs",
    )

    const requestedBuffOrder = [orderThirdBuff.id, buff.id, orderSecondBuff.id]
    await withPublicationFailure("combat_buffs.json", () => save("teammate-buffs", {
        teammate: { ...teammateBase, id: teammateId },
        buff: orderThirdBuff,
        buffOrder: requestedBuffOrder,
    }))
    assert.deepEqual(
        (await catalog()).combatBuffs.teammates.find(item => item.id === teammateId)?.buffs.map(item => item.id),
        requestedBuffOrder,
        "teammate maintenance should persist the complete requested Buff order atomically",
    )

    for (const invalidOrder of [
        requestedBuffOrder.slice(0, 2),
        [orderThirdBuff.id, buff.id, buff.id],
        [orderThirdBuff.id, buff.id, "unknown_buff"],
    ]) {
        await saveRejected("teammate-buffs", {
            teammate: { ...teammateBase, id: teammateId },
            buff: structuredClone(reloadedTeammateBuff),
            buffOrder: invalidOrder,
        }, "Buff 顺序")
        assert.deepEqual(
            (await catalog()).combatBuffs.teammates.find(item => item.id === teammateId)?.buffs.map(item => item.id),
            requestedBuffOrder,
            "invalid or stale Buff orders must not partially update the catalog",
        )
    }

    await remove(`/api/maintenance/teammate-buffs/${encodeURIComponent(teammateId)}/${encodeURIComponent(buff.id)}`)
    assert.equal((await catalog()).combatBuffs.teammates
        .find(item => item.id === teammateId)?.buffs.some(item => item.id === buff.id), false)

    const unsupportedLegacyBuff = cloneWithId(teammateSource.buffs[0], "unsupported_legacy_filter")
    unsupportedLegacyBuff.effects = [{
        id: "legacy_anomaly_filter",
        type: "fixed",
        target: { kind: "default" },
        stat: "anomalyDamageBonus",
        mode: "flat",
        value: 20,
        appliesTo: { anomalyEffects: ["burn"] },
    }]
    await saveRejected("teammate-buffs", {
        teammate: { ...teammateBase, id: `${teammateId}__unsupported` },
        buff: unsupportedLegacyBuff,
    }, "旧适用范围")

    const unsupportedSkillAnomalyBuff = cloneWithId(teammateSource.buffs[0], "unsupported_skill_anomaly_damage")
    unsupportedSkillAnomalyBuff.scope = "inCombat"
    unsupportedSkillAnomalyBuff.effects = [{
        id: "skill_anomaly_damage",
        type: "fixed",
        stat: "anomalyDamageBonus",
        mode: "flat",
        value: 20,
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
        },
    }]
    await saveRejected("teammate-buffs", {
        teammate: { ...teammateBase, id: `${teammateId}__unsupported_skill` },
        buff: unsupportedSkillAnomalyBuff,
    }, "技能增幅对象不支持该增幅类型")

    await saveRejected("teammate-buffs", {
        teammate: { name: { zhCN: "缺少属性队友" }, specialty: "support" },
        buff: structuredClone(teammateSource.buffs[0]),
    }, "teammate.attribute")

    const generatedTeammateInput = {
        teammate: {
            name: { zhCN: "自动标识队友" },
            attribute: teammateBase.attribute,
            specialty: teammateBase.specialty,
            images: structuredClone(teammateBase.images ?? {}),
        },
        buff: structuredClone(teammateSource.buffs[0]),
    }
    delete generatedTeammateInput.buff.id
    const generatedTeammate = (await save("teammate-buffs", generatedTeammateInput)).savedItem
    assert.match(generatedTeammate.teammateId, /^teammate_[0-9a-f]{10}$/)
    assert.match(generatedTeammate.id, /^buff_[0-9a-f]{10}$/)
    await remove(`/api/maintenance/teammate-buffs/${encodeURIComponent(generatedTeammate.teammateId)}`)
    assert.equal((await catalog()).combatBuffs.teammates.some(item => item.id === generatedTeammate.teammateId), false)

    // Capacity warnings follow saved bytes and freshly published uncompressed response bytes;
    // >1 MiB local saves still persist and catalog-refresh failure never reuses stale response size.
    const seedLimit = 1024 * 1024
    const t85 = Math.ceil(seedLimit * 0.85)
    const t90 = Math.ceil(seedLimit * 0.9)
    const buffsPath = path.join(tempDataDir, "combat_buffs.json")
    const baselineField = (await catalog()).combatBuffs.fieldBuffs[0]

    const rawBuffsBeforePad = await readFile(buffsPath, "utf8")
    assert.ok(Buffer.byteLength(rawBuffsBeforePad, "utf8") < t85)
    await writeFile(buffsPath, rawBuffsBeforePad + " ".repeat(t85 - Buffer.byteLength(rawBuffsBeforePad, "utf8")), "utf8")
    const paddedOriginalBytes = (await readFile(buffsPath)).byteLength
    const afterOriginal85 = await save("field-buffs", baselineField)
    const shrunkSavedBytes = (await readFile(buffsPath)).byteLength
    assert.equal(paddedOriginalBytes, t85)
    assert.ok(shrunkSavedBytes < t85, "diagnostic comparison: save shrinks padded original file")
    assert.equal(afterOriginal85.maintenanceWarning, undefined, "UI warning follows the new saved size rather than the old padded file")

    const currentBuffsBytes = shrunkSavedBytes
    const target85Bytes = t85 + 300
    const fill85Field = cloneWithId(baselineField, "capacity_85")
    fill85Field.description = { zhCN: "盘".repeat(Math.ceil((target85Bytes - currentBuffsBytes) / 3)) }
    const save85 = await save("field-buffs", fill85Field)
    const saved85Bytes = (await readFile(buffsPath)).byteLength
    assert.ok(saved85Bytes >= t85 && saved85Bytes < t90, `85% fixture lands inside [${t85}, ${t90}): ${saved85Bytes}`)
    assert.match(save85.maintenanceWarning, /容量提醒：combat_buffs\.json 保存后已达 1 MiB 上限的 85% 以上，建议控制后续新增内容。/)
    assert.doesNotMatch(save85.maintenanceWarning, /磁盘原文件|阈值|891290/)
    await remove(`/api/maintenance/field-buffs/${encodeURIComponent(fill85Field.id)}`)

    const rawBuffsFor90 = await readFile(buffsPath, "utf8")
    await writeFile(buffsPath, rawBuffsFor90 + " ".repeat(t90 - Buffer.byteLength(rawBuffsFor90, "utf8")), "utf8")
    assert.equal((await readFile(buffsPath)).byteLength, t90)
    const failedPublishWith90 = await withPublicationFailure("combat_buffs.json", () => save("field-buffs", baselineField))
    assert.equal(failedPublishWith90.maintenanceWarning, undefined, "failed refresh must not fabricate capacity warnings from stale state")

    const oversizedChineseField = cloneWithId(baselineField, "capacity_over_1mib")
    oversizedChineseField.description = { zhCN: "盘".repeat(380000) }
    const oversizeSave = await save("field-buffs", oversizedChineseField)
    const savedBuffsBytes = (await readFile(buffsPath)).byteLength
    assert.ok(savedBuffsBytes > seedLimit, `oversized Chinese save must exceed 1 MiB on disk (actual ${savedBuffsBytes})`)
    assert.equal(oversizeSave.savedItem.description.zhCN, oversizedChineseField.description.zhCN)
    assert.match(oversizeSave.maintenanceWarning, /保存后超过 1 MiB/)
    assert.match(oversizeSave.maintenanceWarning, /本地资料已保存/)
    assert.match(oversizeSave.maintenanceWarning, /生产发布单文件校验会失败/)
    assert.doesNotMatch(oversizeSave.maintenanceWarning, /磁盘原文件|阈值/)
    assert.equal((await fetchLocal("/api/catalog")).status, 200)

    const deleteOversize = await remove(`/api/maintenance/field-buffs/${encodeURIComponent(oversizedChineseField.id)}`)
    assert.equal(deleteOversize.maintenanceWarning, undefined, "warning clears once the saved file is back below 85%")
    assert.ok(Buffer.byteLength(await readFile(buffsPath, "utf8")) < t85)

    const liveCatalogResponse = await (await fetchLocal("/api/catalog")).text()
    assert.ok(Buffer.byteLength(liveCatalogResponse, "utf8") < 4 * seedLimit, "uncompressed /api/catalog response stays below 4 MiB")
    assert.equal((await readdir(tempDataDir)).some(fileName => fileName.endsWith(".tmp")), false)

    // Compact serializer edge-case regression: escaped quotes, backslashes, long strings, nested objects, and < 1 MiB check.
    const edgePayload = {
        agents: [
            {
                id: "edge_serializer_agent",
                name: { zhCN: '含"引号"与\\反斜杠\\的测试名', en: "Edge \"Quote\" \\Slash\\" },
                longText: "甲乙丙丁".repeat(400),
                leafObj: { a: 1, b: -2.5, c: true, d: false, e: null, f: 'x\\"y' },
                nested: {
                    innerLeaf: { level: "F", ratio: 0.35 },
                    list: [{ id: "one", count: 2 }, { id: "two", count: 3 }],
                },
            },
        ],
    }
    const serializedEdge = serializeDataFile("agents.json", edgePayload)
    assert.deepEqual(JSON.parse(serializedEdge), edgePayload)
    assert.ok(serializedEdge.includes('{"level":"F","ratio":0.35}'), "short leaf objects should compact to one line")
    assert.ok(Buffer.byteLength(await readFile(path.join(sourceDataDir, "agents.json"), "utf8")) <= 1024 * 1024, "data/agents.json must remain <= 1 MiB")
    assert.ok(Buffer.byteLength(await readFile(path.join(sourceDataDir, "agent_skills.json"), "utf8")) <= 1024 * 1024, "data/agent_skills.json must remain <= 1 MiB")

    console.log("maintenance API integration: ok (8 resources, generated ids, teammate group delete, same-origin guard, atomic concurrent writes)")
} finally {
    server?.kill()
    await rm(tempRoot, { recursive: true, force: true })
}

function expectCompatibilityRepair(path, sourceKind, field, from, to) {
    return { path, sourceKind, field, from, to }
}
