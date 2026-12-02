import assert from "node:assert/strict"
import { test } from "node:test"
import { EventEmitter } from "node:events"
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DriveCaptureManager } from "../backend/driveCapture.js"
import { validateCaptureExport, normalizeDeclaredUid } from "../core/drive-disc-capture.js"
import { buildScannerImportPlan, createEmptyInventoryStore, normalizeInventoryStore } from "../core/inventory-model.js"
import { buildDriveDiscImportTransactionPlan, driveDiscImportBaseMatches } from "../core/drive-disc-import/transaction-plan.js"

const fixture = JSON.parse(await readFile(new URL("./fixtures/drive-capture-v1.json", import.meta.url), "utf8"))
const sets = [{ id: "woodpecker_electro" }]
const payload = () => structuredClone(fixture)
const options = { ownerId: "default", captureImport: true, removeMissing: false }

test("capture preserves native units, item identity and local references across repeats/upgrades", () => {
    const input = payload()
    validateCaptureExport(input, { driveDiscSets: sets, expectedCount: 1 })
    const first = buildScannerImportPlan(createEmptyInventoryStore(), input, options)
    assert.equal(first.summary.added, 1)
    const disc = first.nextStore.driveDiscs[0]
    assert.equal(disc.id, "10000000000000001")
    assert.equal(disc.mainStat.value, 30)
    assert.equal(disc.subStats[0].value, 4.8)
    assert.equal(disc.provenance.calculatorJson.exporter, "zzz-drive-exporter")
    disc.equippedBy = "hoshimi_miyabi"
    disc.reservedForAgentId = "hoshimi_miyabi"
    disc.excludedForAgentIds = ["ellen_joe"]
    first.nextStore.driveDiscLoadouts = [{ id: "my-build", ownerId: "default", driveDiscIdsBySlot: { 6: disc.id } }]
    const before = normalizeInventoryStore(first.nextStore)
    const repeat = buildScannerImportPlan(before, input, { ...options, sourcePath: "new-task" })
    assert.equal(repeat.summary.added, 0)
    input.driveDiscs[0].locked = false
    input.driveDiscs[0].level = 12
    const upgraded = buildScannerImportPlan(before, input, options)
    assert.equal(upgraded.summary.updated, 1)
    assert.equal(upgraded.nextStore.driveDiscs[0].id, disc.id)
    assert.equal(upgraded.nextStore.driveDiscs[0].locked, false)
    for (const field of ["equippedBy", "reservedForAgentId", "excludedForAgentIds"]) {
        assert.deepEqual(upgraded.nextStore.driveDiscs[0][field], before.driveDiscs[0][field])
    }
    assert.deepEqual(upgraded.nextStore.driveDiscLoadouts, before.driveDiscLoadouts)
    assert.equal(upgraded.summary.removed, 0)
    assert.equal(normalizeDeclaredUid(""), "")
    assert.equal(normalizeDeclaredUid(" 123456789 "), "123456789")
    assert.throws(() => normalizeDeclaredUid("abc"))
})

test("equal attributes with different item IDs stay distinct; legacy identity requires a decision", () => {
    const input = payload()
    input.driveDiscs.push({ ...structuredClone(input.driveDiscs[0]), id: "10000000000000002" })
    const two = buildScannerImportPlan(createEmptyInventoryStore(), input, options)
    assert.equal(two.summary.added, 2)
    const legacy = { ...payload().driveDiscs[0], id: "scanner-old", ownerId: "default", source: { type: "zzz-scanner", sequence: 7 } }
    const store = { ...createEmptyInventoryStore(), driveDiscs: [legacy] }
    const review = buildScannerImportPlan(store, payload(), options)
    assert.equal(review.hasUnresolvedConflicts, true)
    const conflict = review.reconciliation.conflicts[0]
    const merged = buildScannerImportPlan(store, payload(), { ...options, resolutions: { [conflict.key]: { action: "update", existingId: "scanner-old" } } })
    assert.equal(merged.nextStore.driveDiscs.length, 1)
    assert.equal(merged.nextStore.driveDiscs[0].id, "scanner-old")
    assert.ok(merged.nextStore.driveDiscs[0].provenance.scanner)
    assert.ok(merged.nextStore.driveDiscs[0].provenance.calculatorJson)
    assert.equal(buildScannerImportPlan(merged.nextStore, payload(), options).hasUnresolvedConflicts, false)
    const separate = buildScannerImportPlan(store, payload(), { ...options, resolutions: { [conflict.key]: { action: "add" } } })
    assert.equal(separate.nextStore.driveDiscs.length, 2)
})

test("capture overwrite keeps confirmed local identity and removes missing discs of every rarity only for its owner", () => {
    const input = payload()
    const store = buildScannerImportPlan(createEmptyInventoryStore(), input, options).nextStore
    const confirmed = store.driveDiscs[0]
    confirmed.id = "my-local-disc"
    confirmed.equippedBy = "hoshimi_miyabi"
    confirmed.reservedForAgentId = "hoshimi_miyabi"
    confirmed.excludedForAgentIds = ["ellen_joe"]
    const missing = ["S", "A", "B"].map(rarity => ({
        ...structuredClone(input.driveDiscs[0]), id: `old-${rarity}`, ownerId: "default", rarity,
        level: 0, maxLevel: { S: 15, A: 12, B: 9 }[rarity], source: { type: "manual" },
    }))
    const otherDisc = { ...structuredClone(missing[0]), ownerId: "other" }
    store.owners.push({ id: "other", label: "Other" })
    store.driveDiscs.push(...missing, otherDisc)
    store.driveDiscLoadouts = [
        { id: "mine", ownerId: "default", driveDiscIdsBySlot: { 6: confirmed.id } },
        { id: "theirs", ownerId: "other", driveDiscIdsBySlot: { 6: otherDisc.id } },
    ]
    const before = normalizeInventoryStore(store)
    const beforeSnapshot = structuredClone(before)
    input.driveDiscs[0].locked = false
    input.driveDiscs[0].level = 12
    const plan = buildScannerImportPlan(before, input, {
        ...options, captureOverwrite: true, removeMissingRarities: ["S"],
    })
    assert.equal(plan.hasUnresolvedConflicts, false)
    assert.equal(plan.preview.captureOverwrite, true)
    assert.equal(plan.preview.removeMissing, true)
    assert.equal(plan.preview.removeMissingRarities, null)
    assert.equal(plan.preview.nextCount, 1)
    assert.equal(plan.summary.added, 0)
    assert.equal(plan.summary.updated, 1)
    assert.equal(plan.summary.removed, 3)
    assert.deepEqual(new Set(plan.deletedDriveDiscIds), new Set(missing.map(disc => disc.id)))
    const after = plan.nextStore.driveDiscs.find(disc => disc.ownerId === "default")
    assert.equal(after.id, "my-local-disc")
    assert.equal(after.level, 12)
    assert.equal(after.locked, false)
    for (const field of ["equippedBy", "reservedForAgentId", "excludedForAgentIds"]) {
        assert.deepEqual(after[field], before.driveDiscs[0][field])
    }
    assert.deepEqual(plan.nextStore.driveDiscLoadouts, before.driveDiscLoadouts)
    assert.deepEqual(plan.nextStore.driveDiscs.filter(disc => disc.ownerId === "other"), before.driveDiscs.filter(disc => disc.ownerId === "other"))
    assert.deepEqual(before, beforeSnapshot)
})

test("capture overwrite replaces unverified same-ID records without inheriting restrictions or references", () => {
    const input = payload()
    const oldId = input.driveDiscs[0].id
    const legacy = {
        ...structuredClone(input.driveDiscs[0]), ownerId: "default", source: { type: "manual" },
        equippedBy: "hoshimi_miyabi", reservedForAgentId: "hoshimi_miyabi", excludedForAgentIds: ["ellen_joe"],
    }
    const store = normalizeInventoryStore({
        ...createEmptyInventoryStore(), driveDiscs: [legacy],
        driveDiscLoadouts: [{ id: "mine", ownerId: "default", driveDiscIdsBySlot: { 6: oldId }, idsBySlot: { 6: oldId } }],
    })
    const selection = {
        version: 2, currentOwnerId: "default", byOwner: {
            default: { byAgent: { miyabi: { manualDriveDiscIdsBySlot: { 6: oldId }, manualDriveDiscsBySlot: { 6: oldId }, driveDiscIdsBySlot: { 6: oldId } } } },
            other: { byAgent: { ellen: { manualDriveDiscIdsBySlot: { 6: oldId } } } },
        },
    }
    const plan = buildScannerImportPlan(store, input, { ...options, captureOverwrite: true })
    assert.equal(plan.hasUnresolvedConflicts, false)
    assert.equal(plan.summary.added, 1)
    assert.equal(plan.summary.removed, 1)
    assert.equal(plan.nextStore.driveDiscs.length, 1)
    const replacement = plan.nextStore.driveDiscs[0]
    assert.notEqual(replacement.id, oldId)
    assert.equal(replacement.equippedBy, null)
    assert.equal(replacement.reservedForAgentId ?? null, null)
    assert.deepEqual(replacement.excludedForAgentIds, [])
    assert.deepEqual(plan.driveDiscIdRemap, {})
    assert.deepEqual(plan.nextStore.driveDiscLoadouts[0].driveDiscIdsBySlot, {})
    const transaction = buildDriveDiscImportTransactionPlan({
        kind: "calculatorJson", ownerId: "default", store, nextStore: plan.nextStore,
        buildSelection: selection, legacySelection: selection,
        deletedDriveDiscIds: plan.deletedDriveDiscIds, driveDiscIdRemap: plan.driveDiscIdRemap,
    })
    assert.deepEqual(transaction.nextStore.driveDiscLoadouts[0].idsBySlot, {})
    assert.equal(transaction.nextStore.driveDiscLoadouts[0].status, "incomplete")
    for (const document of [transaction.nextBuildSelection, transaction.nextLegacySelection]) {
        for (const field of ["manualDriveDiscIdsBySlot", "manualDriveDiscsBySlot", "driveDiscIdsBySlot"]) {
            assert.deepEqual(document.byOwner.default.byAgent.miyabi[field], {})
        }
        assert.deepEqual(document.byOwner.other, selection.byOwner.other)
    }
    assert.equal(driveDiscImportBaseMatches({ store, buildSelection: selection, legacySelection: selection, journal: transaction.journal }), true)
    const changedStore = structuredClone(store)
    changedStore.driveDiscs[0].locked = !changedStore.driveDiscs[0].locked
    assert.equal(driveDiscImportBaseMatches({ store: changedStore, buildSelection: selection, legacySelection: selection, journal: transaction.journal }), false)
})

test("capture overwrite deletes duplicate historical strong identities and clears only deleted references", () => {
    const input = payload()
    const store = buildScannerImportPlan(createEmptyInventoryStore(), input, options).nextStore
    const first = store.driveDiscs[0]
    first.id = "canonical"
    first.createdAt = "2026-10-19T00:00:00.000Z"
    const duplicate = { ...structuredClone(first), id: input.driveDiscs[0].id, createdAt: "2026-10-20T00:00:00.000Z" }
    store.driveDiscs.push(duplicate)
    store.driveDiscLoadouts = [
        { id: "canonical-build", ownerId: "default", driveDiscIdsBySlot: { 6: first.id } },
        { id: "duplicate-build", ownerId: "default", driveDiscIdsBySlot: { 6: duplicate.id } },
    ]
    const plan = buildScannerImportPlan(store, input, { ...options, captureOverwrite: true })
    assert.equal(plan.summary.historicalDuplicates, 1)
    assert.equal(plan.summary.removed, 1)
    assert.deepEqual(plan.nextStore.driveDiscs.map(disc => disc.id), [first.id])
    assert.deepEqual(plan.driveDiscIdRemap, {})
    assert.deepEqual(plan.nextStore.driveDiscLoadouts[0].driveDiscIdsBySlot, { 6: first.id })
    assert.deepEqual(plan.nextStore.driveDiscLoadouts[1].driveDiscIdsBySlot, {})
    assert.ok(plan.preview.warnings.every(warning => !warning.includes("未新增或删除历史记录")))
})

test("capture overwrite keeps equal-content game IDs distinct and is repeatable without legacy conflicts", () => {
    const input = payload()
    input.driveDiscs.push({ ...structuredClone(input.driveDiscs[0]), id: "10000000000000002" })
    const store = {
        ...createEmptyInventoryStore(), driveDiscs: [
            { ...structuredClone(input.driveDiscs[0]), id: "scanner-old", ownerId: "default", source: { type: "zzz-scanner", sequence: 7 } },
        ],
    }
    const first = buildScannerImportPlan(store, input, { ...options, captureOverwrite: true })
    assert.equal(first.hasUnresolvedConflicts, false)
    assert.equal(first.summary.added, 2)
    assert.equal(first.summary.removed, 1)
    assert.deepEqual(first.nextStore.driveDiscs.map(disc => disc.provenance.calculatorJson.sourceRecordId), input.driveDiscs.map(disc => disc.id))
    const repeat = buildScannerImportPlan(first.nextStore, input, { ...options, captureOverwrite: true })
    assert.equal(repeat.hasUnresolvedConflicts, false)
    assert.equal(repeat.summary.added, 0)
    assert.equal(repeat.summary.removed, 0)
    assert.equal(repeat.summary.updated, 0)
    assert.equal(repeat.nextStore.driveDiscs.length, 2)
})

test("capture overwrite rejects an older snapshot after a newer snapshot was imported", () => {
    const newer = payload()
    newer.exportedAt = "2026-11-23T10:00:00.000Z"
    newer.driveDiscs[0].level = 15
    const newerPlan = buildScannerImportPlan(createEmptyInventoryStore(), newer, {
        ...options, captureOverwrite: true, importedAt: "2026-11-23T10:01:00.000Z",
    })
    const older = payload()
    older.exportedAt = "2026-11-23T09:00:00.000Z"
    older.driveDiscs[0].level = 12

    assert.throws(() => buildScannerImportPlan(newerPlan.nextStore, older, {
        ...options, captureOverwrite: true, importedAt: "2026-11-23T10:02:00.000Z",
    }), /过期|较早|最新/)
})


test("capture ordering resolves simultaneous exports per owner, including old import history", () => {
    const base = {...options, captureOverwrite: true}
    const snapshot = payload()
    const store = buildScannerImportPlan(createEmptyInventoryStore(), snapshot, {
        ...base, captureDigest: "first", captureStartedAt: 200,
    }).nextStore
    const plan = (target, extra) => buildScannerImportPlan(target, snapshot, {...base, ...extra})
    assert.throws(() => plan(store, {captureDigest: "other", captureStartedAt: 100}), /早于/)
    assert.throws(() => plan(store, {captureDigest: "other", captureStartedAt: 200}), /无法确定/)
    assert.equal(plan(store, {captureDigest: "other", captureStartedAt: 300}).summary.skipped, 1)
    assert.equal(plan(store, {captureDigest: "first", captureStartedAt: 200}).summary.skipped, 1)
    assert.equal(plan(store, {ownerId: "second", captureDigest: "other", captureStartedAt: 100}).summary.added, 1)

    const legacy = buildScannerImportPlan(createEmptyInventoryStore(), snapshot, base).nextStore
    const later = {...snapshot, exportedAt: new Date(Date.parse(snapshot.exportedAt) + 1000).toISOString()}
    assert.equal(buildScannerImportPlan(legacy, later, {...base, captureDigest: "next"}).summary.skipped, 1)
})

test("capture overwrite is rejected for empty captures and ordinary native import sources", () => {
    for (const mutate of [
        input => { input.driveDiscs = [] },
        input => { input.sourceAccount.label = "ordinary-backup" },
        input => { input.sourceAccount.id = "unverified-account" },
    ]) {
        const input = payload(); mutate(input)
        assert.throws(() => buildScannerImportPlan(createEmptyInventoryStore(), input, { ...options, captureOverwrite: true }), /覆盖库存/)
    }
    assert.throws(() => buildScannerImportPlan(createEmptyInventoryStore(), payload(), { ...options, captureImport: false, captureOverwrite: true }), /覆盖库存/)
})

test("capture rejects unsupported versions, sets, stats, units, numbers and duplicate item IDs", () => {
    for (const mutate of [
        x => { x.version = 2 }, x => { x.driveDiscs = [] },
        x => { x.driveDiscs[0].setId = "unknown"; x.driveDiscs[0].setName = "unknown" },
        x => { x.driveDiscs[0].subStats[0].stat = "unknown" },
        x => { x.driveDiscs[0].subStats[0].stat = "impact" },
        x => { x.driveDiscs[0].partition = 1 },
        x => { x.driveDiscs[0].subStats[0].value = null },
        x => { x.driveDiscs[0].subStats[0].value = -1 },
        x => { x.driveDiscs[0].subStats[0].mode = "flat" },
        x => { x.driveDiscs[0].level = 16 },
        x => { x.driveDiscs[0].locked = "false" },
        x => { x.driveDiscs[0].id = 10000000000000001 },
        x => { x.driveDiscs.push(structuredClone(x.driveDiscs[0])) },
    ]) {
        const input = payload(); mutate(input)
        assert.throws(() => validateCaptureExport(input, { driveDiscSets: sets }))
    }
})

async function harness(t, { probeGame = async () => false } = {}) {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "zzz-capture-test-"))
    let time = Date.now()
    let child
    const manager = new DriveCaptureManager({ rootDir, driveDiscSets: sets, platform: "win32", now: () => time, probeGame,
        launch: () => { child = new EventEmitter(); return child } })
    clearInterval(manager.timer)
    await mkdir(path.dirname(manager.executable), { recursive: true })
    await writeFile(manager.executable, "test fixture, never executed")
    t.after(async () => { await manager.close(); assert.ok(rootDir.startsWith(path.join(os.tmpdir(), "zzz-capture-test-"))); await rm(rootDir, { recursive: true, force: true }) })
    return {
        manager, rootDir,
        start: () => manager.start({ ownerId: "default", ownerLabel: "测试账号", declaredUid: "" }),
        exit: code => child.emit("exit", code),
        advance: ms => { time += ms },
        write: (file, content) => writeFile(path.join(manager.directory(), file), typeof content === "string" ? content : JSON.stringify(content)),
        report: (phase, extra = {}) => writeFile(path.join(manager.directory(), "status.json"), JSON.stringify({ protocolVersion: 1, taskId: manager.current.id, seq: manager.current.seq + 1, phase, round: 1, ...extra })),
    }
}

test("only the matching successful report plus validated atomic result enables preview", async t => {
    const h = await harness(t); const task = await h.start()
    await h.write("calculator.json", payload())
    await h.report("succeeded", { resultFile: "calculator.json", discCount: 1 })
    await h.manager.tick()
    await assert.rejects(h.manager.result(task.id), /尚未明确成功/)
    h.exit(0); await h.manager.tick()
    assert.equal(h.manager.current.phase, "ready")
    assert.equal((await h.manager.result(task.id)).payload.driveDiscs.length, 1)
    await h.write("calculator.json", { ...payload(), exportedAt: "2026-10-20T00:00:00.000Z" })
    await assert.rejects(h.manager.result(task.id), /发生变化/)
})

test("failed new task never reads the previous task's successful file", async t => {
    const h = await harness(t); const first = await h.start()
    await h.write("calculator.json", payload()); await h.report("succeeded", { resultFile: "calculator.json", discCount: 1 })
    h.exit(0); await h.manager.tick()
    const second = await h.start()
    assert.notEqual(second.id, first.id)
    h.exit(0); await h.manager.tick()
    assert.equal(h.manager.current.phase, "failed")
    await assert.rejects(h.manager.result(second.id))
    await assert.rejects(h.manager.result(first.id))
})

test("a new task receives recent saved sessions so a second login can pair and decrypt", async t => {
    const h = await harness(t)
    const session = async (name, withManifest = true) => {
        const dir = path.join(h.manager.directory(), "captures", name, "extracted", "commands")
        await mkdir(dir, { recursive: true })
        if (withManifest) await writeFile(path.join(dir, "commands.jsonl"), "{}\n")
    }
    const first = await h.start()
    await session("zzz-exporter-capture-20261022-005547-586")
    await h.report("failed", { errorCode: "RECOVERY_UNAVAILABLE" })
    h.exit(1); await h.manager.tick()
    assert.equal(h.manager.current.errorCode, "RECOVERY_UNAVAILABLE")
    const cancelled = await h.start()
    await session("zzz-exporter-capture-20261022-005600-000")
    await h.manager.cancel(cancelled.id); h.exit(1); await h.manager.tick()
    assert.equal(h.manager.current.phase, "cancelled")

    const second = await h.start()
    const copied = await readdir(path.join(h.rootDir, ".local-runtime", "drive-exporter", "tasks", second.id, "captures"))
    // 只带上解密失败或成功过的会话；取消的任务不带
    assert.deepEqual(copied, ["zzz-exporter-capture-20261022-005547-586"])
    assert.notEqual(second.id, first.id)
    h.exit(1); await h.manager.tick()

    h.advance(3 * 60 * 60_000)
    const late = await h.start()
    await assert.rejects(readdir(path.join(h.rootDir, ".local-runtime", "drive-exporter", "tasks", late.id, "captures")))
})

test("starting a task prunes task folders older than three days but keeps the five most recent", async t => {
    const h = await harness(t)
    const tasksDir = path.join(h.rootDir, ".local-runtime", "drive-exporter", "tasks")
    const day = 24 * 60 * 60_000
    const fake = async (index, ageMs) => {
        const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`
        await mkdir(path.join(tasksDir, id, "captures"), { recursive: true })
        await writeFile(path.join(tasksDir, id, "task.json"), JSON.stringify({ id, startedAt: Date.now() - ageMs, phase: "failed" }))
        return id
    }
    const old = []
    for (let index = 1; index <= 6; index += 1) old.push(await fake(index, (3 + index) * day))
    const recent = await fake(9, 2 * day)
    await mkdir(path.join(tasksDir, "not-a-task"), { recursive: true })
    const current = await h.start()
    const left = (await readdir(tasksDir)).sort()
    // 当前任务 + 最近的 4 个保留；更早且超过 3 天的删除；非任务目录不碰
    assert.deepEqual(left, [old[0], old[1], old[2], recent, current.id, "current.json", "not-a-task"].sort())
})

test("legacy needs_second_login status is rejected and never treated as success", async t => {
    const h = await harness(t); const task = await h.start()
    await h.write("calculator.json", payload()); await h.report("needs_second_login")
    h.exit(0); await h.manager.tick()
    assert.equal(h.manager.current.phase, "failed")
    assert.equal(h.manager.current.errorCode, "RECOVERY_UNAVAILABLE")
    await assert.rejects(h.manager.result(task.id))
})

for (const scenario of ["half-json", "bad-version", "wrong-count", "missing-file", "escaped-path", "wrong-task", "wrong-protocol"]) {
    test(`invalid result is blocked: ${scenario}`, async t => {
        const h = await harness(t); const task = await h.start()
        const input = payload()
        if (scenario === "bad-version") input.version = 9
        if (scenario !== "missing-file") await h.write("calculator.json", scenario === "half-json" ? "{\"format\":" : input)
        await h.report("succeeded", { resultFile: scenario === "escaped-path" ? "../calculator.json" : "calculator.json",
            discCount: scenario === "wrong-count" ? 2 : 1,
            ...(scenario === "wrong-task" ? { taskId: "another-task" } : {}),
            ...(scenario === "wrong-protocol" ? { protocolVersion: 2 } : {}) })
        h.exit(0); await h.manager.tick()
        assert.equal(h.manager.current.phase, "failed")
        await assert.rejects(h.manager.result(task.id))
    })
}

test("duplicate starts, cancellation, timeout, UAC refusal and process exit are bounded", async t => {
    const h = await harness(t); let task = await h.start()
    await assert.rejects(h.start(), /已有采集/)
    await h.manager.cancel(task.id)
    await h.write("calculator.json", payload()); await h.report("succeeded", { resultFile: "calculator.json", discCount: 1 })
    h.exit(0); await h.manager.tick()
    assert.equal(h.manager.current.phase, "cancelled")
    await assert.rejects(h.manager.result(task.id))
    task = await h.start(); h.advance(61_000); await h.manager.tick()
    assert.equal(h.manager.current.phase, "timed_out")
    assert.equal(await readFile(path.join(h.manager.directory(), "cancel"), "utf8"), task.id)
    await assert.rejects(h.start())
    h.exit(1); task = await h.start()
    await h.write("launch.json", { errorCode: "UAC_REJECTED", error: "User cancelled" }); h.exit(1); await h.manager.tick()
    assert.equal(h.manager.current.errorCode, "UAC_REJECTED")
    task = await h.start(); h.exit(1); await h.manager.tick()
    assert.equal(h.manager.current.errorCode, "PROCESS_EXITED")
})

test("service restart cancels incomplete work; ready results remain recoverable", async t => {
    const h = await harness(t); const task = await h.start()
    clearInterval(h.manager.timer)
    const restored = new DriveCaptureManager({ rootDir: h.rootDir, driveDiscSets: sets })
    clearInterval(restored.timer)
    await restored.initialized
    assert.equal(restored.current.errorCode, "SERVICE_RESTARTED")
    assert.equal(await readFile(path.join(restored.directory(), "cancel"), "utf8"), task.id)
    await assert.rejects(restored.result(task.id))
    await restored.close()
    const ready = await harness(t)
    const readyTask = await ready.start()
    await ready.write("calculator.json", payload())
    await ready.report("succeeded", { resultFile: "calculator.json", discCount: 1 })
    ready.exit(0); await ready.manager.tick()
    const reopened = new DriveCaptureManager({ rootDir: ready.rootDir, driveDiscSets: sets })
    clearInterval(reopened.timer)
    await reopened.initialized
    assert.equal(reopened.current.phase, "ready")
    assert.equal((await reopened.result(readyTask.id)).payload.driveDiscs.length, 1)
    await reopened.close()
})


test("pollTask marks immediateTraffic only when UDP 20501 packets arrive right after waiting_login", async t => {
    const fast = await harness(t)
    await fast.start()
    await fast.report("waiting_login")
    await fast.manager.tick()
    fast.advance(600)
    await fast.report("capturing")
    await fast.manager.tick()
    assert.equal(fast.manager.current.immediateTraffic, true)
    assert.equal(typeof fast.manager.current.waitingLoginAt, "number")
    assert.equal(typeof fast.manager.current.capturingAt, "number")

    const normal = await harness(t)
    await normal.start()
    await normal.report("waiting_login")
    await normal.manager.tick()
    normal.advance(5_000)
    await normal.report("capturing")
    await normal.manager.tick()
    assert.equal(normal.manager.current.immediateTraffic, false)
})
