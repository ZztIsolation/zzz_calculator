import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { loadCalculatorContext } from "../backend/calculator.js"
import {
  ACCOUNT_SNAPSHOT_FORMAT,
  ACCOUNT_SNAPSHOT_VERSION,
  accountSnapshotImportHistoryForOwner,
  buildAccountSnapshotImportPlan,
  createAccountSnapshotExport,
  isAccountSnapshotPayload,
  mergeTeammateImportHistories,
  parseAccountSnapshot,
  snapshotLoadoutId,
} from "../core/account-import/index.js"
import {
  buildDriveDiscImportTransactionPlan,
} from "../core/drive-disc-import/transaction-plan.js"
import {
  buildScannerImportPlan,
  createEmptyInventoryStore,
  createAccount,
  deleteAccount,
  mergeDriveDiscProvenance,
  normalizeDriveDiscImport,
} from "../core/inventory-model.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const index = catalog.gameIdIndex

// 1. Format identification & rejection by legacy drive-disc-only parser
const sampleBase = {
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  exportedAt: "2026-12-06T12:00:00.000Z",
  source: { name: "unit-test-exporter", version: "1.0.0", kind: "packet-capture" },
  account: { uid: "1302309616" },
  skillLevelMode: "base",
  driveDiscs: [
    {
      id: "d1",
      uid: "90001",
      equipmentId: 34241, // 34200 荆棘玫瑰 S 1号位
      level: 15,
      locked: true,
      trash: false,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [
        { propertyId: 20103, rolls: 3 }, // S-rank auto-compute: 2.4 * 3 = 7.2
        { propertyId: 21103, value: 14.4, rolls: 3 },
      ],
    },
    {
      id: "d2",
      setId: 34400, // 赤翼夜曲
      slot: 4,
      rarity: "S",
      level: 15,
      mainStat: { propertyId: 20103, value: 24 },
      subStats: [
        { propertyId: 12102, value: 6 },
        { propertyId: 99999, value: 123 }, // unknown propertyId preserved safely
      ],
    },
    {
      id: "d3-future",
      equipmentId: 39945, // future unknown set 39900 S 5号位
      level: 15,
      mainStat: { propertyId: 12102, value: 30 },
      subStats: [],
    },
  ],
  wEngines: [
    { id: "we-1", uid: "5001", wEngineId: 14109, level: 60, modification: 5, phase: 2, locked: true },
  ],
  agents: [
    {
      agentId: 1041, // 11号 (has potentialVision)
      level: 60,
      promotion: 5,
      mindscape: 3, // +2 skill bonus in base mode
      coreSkill: "F",
      potential: 3,
      skills: { basic: 11, dodge: 10, assist: 10, special: 12, chain: 12 },
      equipped: {
        wEngineRef: "we-1",
        driveDiscRefs: { "1": "d1", "4": "d2" },
      },
    },
    {
      agentId: 1091, // 星见雅 (no potentialVision)
      level: 60,
      mindscape: 6,
      coreSkill: 6,
      potential: 2, // should be ignored with warning
      skillLevelMode: "effective",
      skills: { basic: 16, special: 15, chain: 16 },
      equipped: {
        wEngine: { wEngineId: 99999, level: 60, modification: 5, phase: 1 }, // uncatalogued wEngine -> warning & keep original
      },
    },
    {
      agentId: 9999, // uncatalogued agent -> skippedAgents
      level: 60,
      mindscape: 0,
      coreSkill: "F",
    },
  ],
}

assert.equal(isAccountSnapshotPayload(sampleBase), true)
assert.equal(isAccountSnapshotPayload([]), false)
assert.throws(
  () => normalizeDriveDiscImport(sampleBase, { gameIdIndex: index }),
  /Unsupported Drive Disc import format/,
  "legacy drive-disc importer must reject account-snapshot instead of falling back to Scanner",
)

// 2. Parse & skill level mode matrix (base vs effective, 0/2/3/4/5/6 mindscape)
for (const [mindscape, expectedBonus] of [[0, 0], [2, 0], [3, 2], [4, 2], [5, 4], [6, 4]]) {
  const parsedMatrix = parseAccountSnapshot({
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    skillLevelMode: "base",
    agents: [{
      agentId: 1041,
      mindscape,
      skills: { basic: 10, special: 12 },
    }],
  }, { gameIdIndex: index, statRules: catalog.statRules })
  assert.equal(parsedMatrix.agents[0].skillLevels.basic, 10 + expectedBonus, `base M${mindscape} basic`)
  assert.equal(parsedMatrix.agents[0].skillLevels.special, Math.min(16, 12 + expectedBonus), `base M${mindscape} special`)
}

const parsedEffective = parseAccountSnapshot({
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  skillLevelMode: "effective",
  agents: [{ agentId: 1091, mindscape: 6, skills: { basic: 16, dodge: 14 } }],
}, { gameIdIndex: index, statRules: catalog.statRules })
assert.deepEqual(parsedEffective.agents[0].skillLevels, { basic: 16, dodge: 14 })

// 3. Plan full import with pre-existing manual user build config (must be strictly preserved!)
const initialStore = createEmptyInventoryStore()
const initialBuildSelection = {
  version: 2,
  currentOwnerId: "default",
  byOwner: {
    default: {
      currentAgentId: "soldier_11",
      byAgent: {
        soldier_11: {
          agentLevel: 50,
          cinemaLevel: 0,
          coreSkillLevel: "D",
          potentialLevel: 0,
          wEngineId: "demara_battery_mark_ii",
          wEngineLevel: 40,
          wEngineModificationLevel: 1,
          combat: {
            activeBuffIds: ["custom:user-buff-1"],
            teammates: [{ slot: 1, agentId: "nicole", cinemaLevel: 6 }],
          },
          damage: {
            mode: "custom",
            events: [{ id: "user-event-1", kind: "direct", skillMultiplier: 500, count: 2 }],
            skillLevelsByCategory: { basic: 8 },
          },
          enemy: { level: 70, def: 953 },
          futureUnknownField: { sentinel: "keep-me" },
        },
        hoshimi_miyabi: {
          wEngineId: "hailfall_star_palace",
          wEngineLevel: 60,
          wEngineModificationLevel: 1,
        },
      },
    },
  },
}

const firstPlan = buildAccountSnapshotImportPlan({
  store: initialStore,
  buildSelection: initialBuildSelection,
  legacySelection: initialBuildSelection,
  ownerId: "default",
  input: sampleBase,
  catalog,
  importedAt: "2026-12-06T12:01:00.000Z",
  importId: "snap-import-1",
})

assert.equal(firstPlan.hasChanges, true)
assert.equal(firstPlan.preview.driveDiscs.summary.added, 3)
assert.equal(firstPlan.preview.driveDiscs.unknownSetGameIds.includes(39900), true)
assert.equal(firstPlan.preview.skippedAgents.length, 1)
assert.equal(firstPlan.preview.skippedAgents[0].gameId, 9999)
assert.ok(firstPlan.preview.warnings.some(w => w.includes("潜能系统")), "must warn when non-potential agent receives potential > 0")
assert.ok(firstPlan.preview.warnings.some(w => w.includes("#99999")), "must warn for uncatalogued W-Engine")
assert.ok(firstPlan.preview.warnings.some(w => w.includes("39900")), "must warn for uncatalogued drive disc set")
assert.ok(firstPlan.preview.warnings.some(w => w.includes("99999")), "must warn for unknown propertyId")

// Verify S-rank rolls auto-compute & set resolution
const importedD1 = firstPlan.nextStore.driveDiscs.find(d => d.provenance?.accountSnapshot?.instanceUid === "90001")
assert.ok(importedD1)
assert.equal(importedD1.setId, "zzz_wiki_2121")
assert.equal(importedD1.setName, "荆棘玫瑰")
assert.equal(importedD1.subStats[0].stat, "critRate")
assert.equal(importedD1.subStats[0].value, 7.2)
assert.equal(importedD1.equippedBy, "soldier_11")
assert.equal(importedD1.provenance?.enkaZzz, undefined, "snapshot import must NEVER fabricate enkaZzz provenance")

const importedFuture = firstPlan.nextStore.driveDiscs.find(d => d.setId === "game-set-39900")
assert.ok(importedFuture)
assert.equal(importedFuture.gameSetId, 39900)

// Verify Soldier 11 build updated progression/potential/wEngine/loadout while keeping user buffs/events/enemy/unknown fields
const s11Config = firstPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11
assert.equal(s11Config.agentLevel, 60)
assert.equal(s11Config.cinemaLevel, 3)
assert.equal(s11Config.coreSkillLevel, "F")
assert.equal(s11Config.potentialLevel, 3)
assert.deepEqual(s11Config.skillLevels, { basic: 13, dodge: 12, assist: 12, special: 14, chain: 14 })
assert.deepEqual(s11Config.damage.skillLevelsByCategory, { basic: 13, dodge: 12, assist: 12, special: 14, chain: 14 })
assert.equal(s11Config.wEngineId, "hailfall_star_palace")
assert.equal(s11Config.wEngineLevel, 60)
assert.equal(s11Config.wEngineModificationLevel, 2)
assert.equal(s11Config.discMode, "loadout")
assert.equal(s11Config.selectedLoadoutId, snapshotLoadoutId("default", "soldier_11"))
assert.equal(s11Config.manualDriveDiscIdsBySlot["1"], importedD1.id)
assert.deepEqual(s11Config.combat, initialBuildSelection.byOwner.default.byAgent.soldier_11.combat)
assert.deepEqual(s11Config.damage.events, initialBuildSelection.byOwner.default.byAgent.soldier_11.damage.events)
assert.deepEqual(s11Config.enemy, initialBuildSelection.byOwner.default.byAgent.soldier_11.enemy)
assert.deepEqual(s11Config.futureUnknownField, { sentinel: "keep-me" })

// Verify Miyabi kept original W-Engine when snapshot had uncatalogued W-Engine #99999, and did not receive potentialLevel
const miyabiConfig = firstPlan.nextBuildSelection.byOwner.default.byAgent.hoshimi_miyabi
assert.equal(miyabiConfig.wEngineId, "hailfall_star_palace")
assert.equal(miyabiConfig.potentialLevel, undefined)
assert.deepEqual(miyabiConfig.skillLevels, { basic: 16, special: 15, chain: 16 })

// 4. Repeat import of identical snapshot is strictly a no-op
const repeatPlan = buildAccountSnapshotImportPlan({
  store: firstPlan.nextStore,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: "default",
  input: sampleBase,
  catalog,
  importedAt: "2026-12-06T12:02:00.000Z",
  importId: "snap-import-2",
})
assert.equal(repeatPlan.hasChanges, false)
assert.equal(repeatPlan.preview.driveDiscs.summary.added, 0)
assert.equal(repeatPlan.preview.driveDiscs.summary.updated, 0)
assert.equal(repeatPlan.preview.driveDiscs.summary.skipped, 3)

// 5. Cross-source reconciliation: Enka + Scanner disc upgraded in-place without losing reservations, exclusions, or Enka provenance/binding
const scannerSeedPlan = buildScannerImportPlan(createEmptyInventoryStore(), [{
  "序号": 1,
  "名称": "棘刺玫瑰", // deprecated old scanner name!
  "槽位": 1,
  "品质": "S",
  "等级": 15,
  "最大等级": 15,
  "主属性": { "生命值": 2200 },
  "副属性": [{ "暴击率": "7.2%" }, { "暴击伤害": "14.4%" }],
}], { ownerId: "default", importedAt: "2026-12-06T11:00:00.000Z" })
const crossSourceStore = {
  ...scannerSeedPlan.nextStore,
  enkaImportState: {
    version: 1,
    byOwner: {
      default: { binding: { uid: "1302309616", boundAt: "2026-12-06T10:00:00.000Z" } },
    },
  },
  driveDiscs: [
    {
      ...scannerSeedPlan.nextStore.driveDiscs[0],
      reservedForAgentId: "claret",
      excludedForAgentIds: ["hoshimi_miyabi"],
    },
    {
      id: "enka-zzz:1302309616:77777",
      ownerId: "default",
      setId: "bloodwing_nocturne",
      setName: "赤翼夜曲",
      canonicalSetName: { zhCN: "赤翼夜曲", en: "Bloodwing Nocturne" },
      partition: 2,
      rarity: "S",
      level: 0,
      maxLevel: 15,
      statUnitVersion: 2,
      locked: true,
      equippedBy: "soldier_11",
      reservedForAgentId: "soldier_11",
      excludedForAgentIds: [],
      mainStat: { stat: "atkFlat", value: 79, mode: "flat", label: "攻击力" },
      subStats: [{ stat: "critRate", value: 2.4, mode: "pct", label: "暴击率" }],
      source: { type: "enka-zzz-showcase", uid: "1302309616", agentId: "soldier_11", equipmentUid: "77777", equipmentId: "34442" },
      provenance: {
        version: 1,
        enkaZzz: { uid: "1302309616", equipmentUid: "77777", equipmentId: "34442", lastAgentId: "soldier_11", firstSeenAt: "2026-12-06T10:00:00.000Z", lastSeenAt: "2026-12-06T10:00:00.000Z" },
      },
    },
  ],
}

const crossPlan = buildAccountSnapshotImportPlan({
  store: crossSourceStore,
  buildSelection: initialBuildSelection,
  legacySelection: initialBuildSelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    account: { uid: "1302309616" },
    driveDiscs: [
      // Same content as the old scanner 棘刺玫瑰 disc -> must merge by contentFingerprint!
      {
        id: "snap-rose",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }, { propertyId: 21103, value: 14.4 }],
      },
      // Same game instance uid 77777 as Enka disc, now upgraded +0 -> +15!
      {
        id: "snap-enka-upgraded",
        uid: "77777",
        equipmentId: 34442,
        level: 15,
        locked: true,
        mainStat: { propertyId: 12103, value: 316 },
        subStats: [{ propertyId: 20103, value: 7.2 }, { propertyId: 21103, value: 9.6 }],
      },
    ],
    agents: [{
      agentId: 1041,
      equipped: { driveDiscRefs: { "1": "snap-rose", "2": "snap-enka-upgraded" } },
    }],
  },
  catalog,
  importedAt: "2026-12-06T12:10:00.000Z",
})

assert.equal(crossPlan.nextStore.driveDiscs.length, 2, "must merge both discs without duplicates")
const mergedScannerRose = crossPlan.nextStore.driveDiscs.find(d => d.partition === 1)
assert.equal(mergedScannerRose.id, crossSourceStore.driveDiscs[0].id)
assert.equal(mergedScannerRose.reservedForAgentId, "claret", "must preserve reservation")
assert.deepEqual(mergedScannerRose.excludedForAgentIds, ["hoshimi_miyabi"], "must preserve exclusions")
assert.ok(mergedScannerRose.provenance?.scanner, "must keep scanner provenance")
assert.ok(mergedScannerRose.provenance?.accountSnapshot, "must append accountSnapshot provenance")

const upgradedEnka = crossPlan.nextStore.driveDiscs.find(d => d.id === "enka-zzz:1302309616:77777")
assert.ok(upgradedEnka, "Enka disc must be updated in-place by instance uid")
assert.equal(upgradedEnka.level, 15)
assert.equal(upgradedEnka.mainStat.value, 316)
assert.equal(upgradedEnka.reservedForAgentId, "soldier_11")
assert.deepEqual(upgradedEnka.provenance?.enkaZzz, crossSourceStore.driveDiscs[1].provenance.enkaZzz, "Enka provenance must remain untouched")
assert.deepEqual(crossPlan.nextStore.enkaImportState, crossSourceStore.enkaImportState, "Enka UID binding must remain untouched")
assert.equal(
  crossPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.manualDriveDiscIdsBySlot["1"],
  mergedScannerRose.id,
  "equipped ref must remap to merged existing disc ID",
)
assert.equal(
  crossPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.manualDriveDiscIdsBySlot["2"],
  "enka-zzz:1302309616:77777",
)

// 6. Multi-account isolation & removeMissing dangling reference cleanup
const createdAlt = createAccount(firstPlan.nextStore, { id: "alt", label: "小号" })
const multiAccountStore = createdAlt.nextStore
const altOwnerId = createdAlt.account.id
const altPlan = buildAccountSnapshotImportPlan({
  store: multiAccountStore,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: altOwnerId,
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    driveDiscs: [{
      id: "alt-d1",
      equipmentId: 31041,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 4.8 }],
    }],
    agents: [{
      agentId: 1041,
      level: 60,
      mindscape: 1,
      coreSkill: "E",
      potential: 99, // exceeds maxLevel -> must clamp & warn
      equipped: { driveDiscRefs: { "1": "alt-d1" } },
    }],
  },
  catalog,
  removeMissing: true,
})
assert.deepEqual(
  altPlan.nextStore.driveDiscs.filter(d => d.ownerId === "default"),
  firstPlan.nextStore.driveDiscs.filter(d => d.ownerId === "default"),
  "importing to alt account must not touch default account discs",
)
assert.deepEqual(
  altPlan.nextBuildSelection.byOwner.default,
  firstPlan.nextBuildSelection.byOwner.default,
  "importing to alt account must not touch default account build configs",
)
const maxS11Potential = Number(catalog.agentsMap.get("soldier_11")?.potentialVision?.maxLevel ?? 0)
assert.equal(altPlan.nextBuildSelection.byOwner[altOwnerId].byAgent.soldier_11.potentialLevel, maxS11Potential)
assert.ok(altPlan.preview.warnings.some(w => w.includes("已夹紧")))

// 7. Full numeric-ID export -> empty account round-trip
const exportedSnapshot = createAccountSnapshotExport({
  store: firstPlan.nextStore,
  buildSelection: firstPlan.nextBuildSelection,
  catalog,
  ownerId: "default",
  exportedAt: "2026-12-06T12:30:00.000Z",
})
assert.equal(exportedSnapshot.format, ACCOUNT_SNAPSHOT_FORMAT)
assert.equal(exportedSnapshot.version, ACCOUNT_SNAPSHOT_VERSION)
assert.equal(exportedSnapshot.skillLevelMode, "effective")
assert.equal(exportedSnapshot.driveDiscs.length, 3)
assert.equal(exportedSnapshot.driveDiscs[0].equipmentId, 34241)
assert.equal(exportedSnapshot.driveDiscs[0].setId, 34200)
const exportedS11 = exportedSnapshot.agents.find(a => a.agentId === 1041)
assert.ok(exportedS11, "exported agent must use numeric game agentId 1041")
assert.equal(exportedS11.potential, 3)
assert.equal(exportedS11.mindscape, 3)
assert.equal(exportedS11.equipped.wEngine.wEngineId, 14109)
assert.equal(exportedS11.equipped.wEngine.phase, 2, "exported W-Engine refinement must use official 'phase' field")
assert.equal(exportedS11.equipped.wEngine.modification, undefined, "exported W-Engine must not confuse refinement with 'modification'")
assert.equal(Object.keys(exportedS11.equipped.driveDiscRefs).length, 2)

// Verify modification (ascension 0..5) alone must NOT overwrite refinement (phase 1..5)
const ascensionOnlyPlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: {
    version: 2,
    currentOwnerId: "default",
    byOwner: {
      default: {
        currentAgentId: "soldier_11",
        byAgent: {
          soldier_11: {
            wEngineId: "hailfall_star_palace",
            wEngineLevel: 60,
            wEngineModificationLevel: 3,
          },
        },
      },
    },
  },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    agents: [{
      agentId: 1041,
      equipped: { wEngine: { wEngineId: 14109, level: 60, modification: 5 } },
    }],
  },
  catalog,
})
assert.equal(
  ascensionOnlyPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.wEngineModificationLevel,
  3,
  "W-Engine 'modification' (ascension) must never overwrite refinement when 'phase' is omitted",
)

const createdCopy = createAccount(createEmptyInventoryStore(), { id: "copy", label: "回导测试号" })
const roundTripStore = createdCopy.nextStore
const copyOwnerId = createdCopy.account.id
const roundTripPlan = buildAccountSnapshotImportPlan({
  store: roundTripStore,
  buildSelection: { version: 2, currentOwnerId: copyOwnerId, byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: copyOwnerId, byOwner: {} },
  ownerId: copyOwnerId,
  input: exportedSnapshot,
  catalog,
})
assert.equal(roundTripPlan.nextStore.driveDiscs.length, 3)
const copyS11 = roundTripPlan.nextBuildSelection.byOwner[copyOwnerId].byAgent.soldier_11
assert.equal(copyS11.agentLevel, 60)
assert.equal(copyS11.cinemaLevel, 3)
assert.equal(copyS11.coreSkillLevel, "F")
assert.equal(copyS11.potentialLevel, 3)
assert.deepEqual(copyS11.skillLevels, { basic: 13, dodge: 12, assist: 12, special: 14, chain: 14 })
assert.equal(copyS11.wEngineId, "hailfall_star_palace")
assert.equal(copyS11.wEngineModificationLevel, 2)
assert.equal(Object.keys(copyS11.manualDriveDiscIdsBySlot).length, 2)

// 8. Adversarial / malformed inputs must be strictly rejected
const badPayloads = [
  [{ format: ACCOUNT_SNAPSHOT_FORMAT, version: 99, driveDiscs: [] }, /不支持的账号快照版本/],
  [{ format: ACCOUNT_SNAPSHOT_FORMAT, version: 1 }, /至少需要包含/],
  [{ format: ACCOUNT_SNAPSHOT_FORMAT, version: 1, skillLevelMode: "weird", driveDiscs: [] }, /仅支持 "base" 或 "effective"/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [
      { id: "dup", equipmentId: 34241, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [] },
      { id: "dup", equipmentId: 34242, level: 15, mainStat: { propertyId: 12103, value: 316 }, subStats: [] },
    ],
  }, /重复 id/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [
      { id: "u1", uid: "same", equipmentId: 34241, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [] },
      { id: "u2", uid: "same", equipmentId: 34242, level: 15, mainStat: { propertyId: 12103, value: 316 }, subStats: [] },
    ],
  }, /重复游戏实例 uid/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [
      { id: "mismatch", equipmentId: 34241, slot: 4, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [] },
    ],
  }, /槽位.*不一致/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [
      { id: "shared", equipmentId: 34241, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [] },
    ],
    agents: [
      { agentId: 1041, equipped: { driveDiscRefs: { "1": "shared" } } },
      { agentId: 1091, equipped: { driveDiscRefs: { "1": "shared" } } },
    ],
  }, /同时被角色/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [
      { id: "slot1", equipmentId: 34241, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [] },
    ],
    agents: [
      { agentId: 1041, equipped: { driveDiscRefs: { "4": "slot1" } } },
    ],
  }, /槽位不匹配/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    agents: [{ agentId: 1041, mindscape: 7 }],
  }, /mindscape 必须为 0 到 6/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [],
    wEngines: [{ id: "bad-phase", wEngineId: 14109, phase: 0 }],
  }, /phase 必须为 1 到 5/],
  [{
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: 1,
    driveDiscs: [],
    wEngines: [{ id: "bad-mod", wEngineId: 14109, modification: 6 }],
  }, /modification 必须为 0 到 5/],
]
for (const [bad, pattern] of badPayloads) {
  assert.throws(() => parseAccountSnapshot(bad, { gameIdIndex: index }), pattern)
}

// 9. O(N) prebuilt index performance & exact match priority equivalence on 2000 discs
const largeCount = 2000
const existingLargeDiscs = []
const incomingLargeDiscs = []
const equipIds = [34241, 34242, 34243, 34444, 34445, 34446]
const mainSpecBySlot = {
  1: { propertyId: 11103, stat: "hpFlat", mode: "flat", label: "生命值", value: 2200 },
  2: { propertyId: 12103, stat: "atkFlat", mode: "flat", label: "攻击力", value: 316 },
  3: { propertyId: 13103, stat: "defFlat", mode: "flat", label: "防御力", value: 184 },
  4: { propertyId: 20103, stat: "critRate", mode: "pct", label: "暴击率", value: 24 },
  5: { propertyId: 12102, stat: "atkPct", mode: "pct", label: "攻击力百分比", value: 30 },
  6: { propertyId: 12102, stat: "atkPct", mode: "pct", label: "攻击力百分比", value: 30 },
}
for (let i = 0; i < largeCount; i += 1) {
  const equipId = equipIds[i % equipIds.length]
  const slot = equipId % 10
  const main = mainSpecBySlot[slot]
  const isRose = equipId < 34400
  const setId = isRose ? "zzz_wiki_2121" : "bloodwing_nocturne"
  const gameSetId = isRose ? 34200 : 34400
  const setName = isRose ? "荆棘玫瑰" : "赤翼夜曲"
  if (i < 800) {
    // Matched by accountSnapshot.instanceUid (upgraded level 12 -> 15)
    existingLargeDiscs.push({
      id: `snapshot-disc:default:uid-${i}`,
      ownerId: "default",
      setId,
      gameSetId,
      setName,
      partition: slot,
      rarity: "S",
      level: 12,
      maxLevel: 15,
      statUnitVersion: 2,
      locked: false,
      mainStat: { stat: main.stat, value: main.value, mode: main.mode, label: main.label, propertyId: main.propertyId },
      subStats: [
        { stat: "critRate", value: 2.4, mode: "pct", label: "暴击率", propertyId: 20103 },
        { stat: "critDmg", value: 4.8, mode: "pct", label: "暴击伤害", propertyId: 21103 },
      ],
      provenance: { version: 1, accountSnapshot: { instanceUid: `uid-${i}`, accountUid: "1302309616" } },
    })
    incomingLargeDiscs.push({
      id: `inc-${i}`,
      uid: `uid-${i}`,
      equipmentId: equipId,
      level: 15,
      mainStat: { propertyId: main.propertyId, value: main.value },
      subStats: [{ propertyId: 20103, value: 2.4 }, { propertyId: 21103, value: 4.8 }],
    })
  } else if (i < 1200) {
    // Matched by enkaZzz.equipmentUid (unchanged)
    existingLargeDiscs.push({
      id: `enka-zzz:1302309616:uid-${i}`,
      ownerId: "default",
      setId,
      gameSetId,
      setName,
      partition: slot,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      locked: false,
      mainStat: { stat: main.stat, value: main.value, mode: main.mode, label: main.label, propertyId: main.propertyId },
      subStats: [
        { stat: "critRate", value: 4.8, mode: "pct", label: "暴击率", propertyId: 20103 },
        { stat: "critDmg", value: 9.6, mode: "pct", label: "暴击伤害", propertyId: 21103 },
      ],
      provenance: { version: 1, enkaZzz: { uid: "1302309616", equipmentUid: `uid-${i}` } },
    })
    incomingLargeDiscs.push({
      id: `inc-${i}`,
      uid: `uid-${i}`,
      equipmentId: equipId,
      level: 15,
      locked: false,
      mainStat: { propertyId: main.propertyId, value: main.value },
      subStats: [{ propertyId: 20103, value: 4.8 }, { propertyId: 21103, value: 9.6 }],
    })
  } else if (i < 1800) {
    // Identical contentFingerprint pool (600 duplicate discs, no uid -> must consume in order without collisions)
    existingLargeDiscs.push({
      id: `dup-fp-existing-${i}`,
      ownerId: "default",
      setId: "zzz_wiki_2121",
      gameSetId: 34200,
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      locked: false,
      mainStat: { stat: "hpFlat", value: 2200, mode: "flat", label: "生命值", propertyId: 11103 },
      subStats: [
        { stat: "critRate", value: 4.8, mode: "pct", label: "暴击率", propertyId: 20103 },
        { stat: "atkPct", value: 3, mode: "pct", label: "攻击力百分比", propertyId: 12102 },
      ],
    })
    incomingLargeDiscs.push({
      id: `inc-${i}`,
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 4.8 }, { propertyId: 12102, value: 3 }],
    })
  } else {
    // 200 removed existing discs + 200 brand-new incoming discs
    existingLargeDiscs.push({
      id: `stale-existing-${i}`,
      ownerId: "default",
      setId: "zzz_wiki_2121",
      gameSetId: 34200,
      setName: "荆棘玫瑰",
      partition: 2,
      rarity: "S",
      level: 3,
      maxLevel: 15,
      statUnitVersion: 2,
      mainStat: { stat: "atkFlat", value: 100, mode: "flat", label: "攻击力", propertyId: 12103 },
      subStats: [{ stat: "defFlat", value: 15, mode: "flat", label: "防御力", propertyId: 13103 }],
    })
    incomingLargeDiscs.push({
      id: `brand-new-${i}`,
      uid: `new-uid-${i}`,
      equipmentId: equipId,
      level: 15,
      mainStat: { propertyId: main.propertyId, value: main.value },
      subStats: [{ propertyId: 20103, value: 7.2 }, { propertyId: 21103, value: 14.4 }],
    })
  }
}

const largeStore = {
  ...createEmptyInventoryStore(),
  driveDiscs: existingLargeDiscs,
}
const perfStart = performance.now()
const largePlan = buildAccountSnapshotImportPlan({
  store: largeStore,
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-09T12:00:00.000Z",
    source: { name: "zzz-packet-capture", version: "1.4.0", kind: "packet-capture" },
    account: { uid: "1302309616" },
    driveDiscs: incomingLargeDiscs,
  },
  catalog,
  removeMissing: true,
})
const perfElapsedMs = performance.now() - perfStart
assert.equal(largePlan.preview.driveDiscs.summary.updated, 800, "all 800 snapshot-uid discs updated in-place")
assert.equal(largePlan.preview.driveDiscs.summary.skipped, 1000, "400 enka-uid + 600 duplicate fingerprint discs matched without changes")
assert.equal(largePlan.preview.driveDiscs.summary.added, 200, "200 brand-new discs added")
assert.equal(largePlan.preview.driveDiscs.summary.removed, 200, "200 missing discs removed")
assert.equal(largePlan.nextStore.driveDiscs.length, 2000)
assert.ok(perfElapsedMs < 5000, `2000-disc O(N) reconcile took ${perfElapsedMs.toFixed(1)}ms, expected < 5000ms`)

// Verify instanceUid priority beats contentFingerprint when both exist in ownerDiscs
const priorityStore = {
  ...createEmptyInventoryStore(),
  driveDiscs: [
    {
      id: "fp-first",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 7.2 }],
    },
    {
      id: "enka-second",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 0,
      maxLevel: 15,
      statUnitVersion: 2,
      mainStat: { stat: "hpFlat", value: 550 },
      subStats: [{ stat: "critRate", value: 2.4 }],
      provenance: { version: 1, enkaZzz: { uid: "1302309616", equipmentUid: "prio-uid-1" } },
    },
    {
      id: "snap-third",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 0,
      maxLevel: 15,
      statUnitVersion: 2,
      mainStat: { stat: "hpFlat", value: 550 },
      subStats: [{ stat: "critRate", value: 2.4 }],
      provenance: { version: 1, accountSnapshot: { instanceUid: "prio-uid-1", accountUid: "1302309616" } },
    },
  ],
}
const priorityPlan = buildAccountSnapshotImportPlan({
  store: priorityStore,
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    account: { uid: "1302309616" },
    driveDiscs: [{
      id: "prio-inc",
      uid: "prio-uid-1",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 7.2 }],
    }],
  },
  catalog,
})
const upgradedPriority = priorityPlan.nextStore.driveDiscs.find(d => d.id === "snap-third")
assert.equal(upgradedPriority.level, 15, "accountSnapshot instanceUid must take precedence over enkaZzz uid and contentFingerprint")
assert.equal(priorityPlan.nextStore.driveDiscs.find(d => d.id === "enka-second").level, 0)

// 10. Packet-capture anti-backflow & empty-overwrite guards
assert.throws(
  () => buildAccountSnapshotImportPlan({
    store: firstPlan.nextStore,
    buildSelection: firstPlan.nextBuildSelection,
    legacySelection: firstPlan.nextLegacySelection,
    ownerId: "default",
    input: {
      format: ACCOUNT_SNAPSHOT_FORMAT,
      version: ACCOUNT_SNAPSHOT_VERSION,
      exportedAt: "2026-12-06T12:05:00.000Z",
      source: { name: "zzz-packet-capture", kind: "packet-capture" },
      driveDiscs: [],
    },
    catalog,
    removeMissing: true,
  }),
  error => error.code === "PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED",
  "empty packet-capture snapshot must never wipe discs when removeMissing=true",
)

assert.throws(
  () => buildAccountSnapshotImportPlan({
    store: firstPlan.nextStore,
    buildSelection: firstPlan.nextBuildSelection,
    legacySelection: firstPlan.nextLegacySelection,
    ownerId: "default",
    input: {
      format: ACCOUNT_SNAPSHOT_FORMAT,
      version: ACCOUNT_SNAPSHOT_VERSION,
      exportedAt: "2026-12-06T12:05:00.000Z",
      source: { name: "third-party-exporter", kind: "file" },
      driveDiscs: [],
    },
    catalog,
    removeMissing: true,
  }),
  error => error.code === "ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED",
  "empty ordinary account-snapshot file must also reject removeMissing=true instead of wiping discs",
)

// Stale packet-capture snapshot strictly earlier than recorded exportedAt (2026-12-06T12:00:00.000Z) must be rejected
assert.throws(
  () => buildAccountSnapshotImportPlan({
    store: firstPlan.nextStore,
    buildSelection: firstPlan.nextBuildSelection,
    legacySelection: firstPlan.nextLegacySelection,
    ownerId: "default",
    input: {
      format: ACCOUNT_SNAPSHOT_FORMAT,
      version: ACCOUNT_SNAPSHOT_VERSION,
      exportedAt: "2026-12-06T11:59:59.000Z",
      source: { name: "zzz-packet-capture", kind: "packet-capture" },
      driveDiscs: [{
        id: "stale-d1",
        uid: "90001",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      }],
    },
    catalog,
    removeMissing: true,
  }),
  error => error.code === "PACKET_CAPTURE_STALE_SNAPSHOT",
  "stale packet-capture snapshot must be rejected when removeMissing=true",
)

// Equal or newer exportedAt with removeMissing=true must succeed, and other accounts are isolated
const newerCapturePlan = buildAccountSnapshotImportPlan({
  store: firstPlan.nextStore,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-06T12:00:00.000Z",
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [{
      id: "same-time-d1",
      uid: "90001",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 7.2 }, { propertyId: 21103, value: 14.4 }],
    }],
  },
  catalog,
  removeMissing: true,
})
assert.equal(newerCapturePlan.nextStore.driveDiscs.length, 1)

// Non-overwrite (merge) mode is allowed even with empty driveDiscs
const mergeEmptyCapturePlan = buildAccountSnapshotImportPlan({
  store: firstPlan.nextStore,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-06T11:00:00.000Z",
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [],
  },
  catalog,
  removeMissing: false,
})
assert.equal(mergeEmptyCapturePlan.hasChanges, false)

// 10. Multi-account UID mismatch detection (Enka binding / previous capture UID) & manual disc removal warning
const storeWithEnkaAndManual = {
  ...firstPlan.nextStore,
  enkaImportState: {
    version: 1,
    byOwner: {
      default: { binding: { uid: "1302309616" } },
    },
  },
  driveDiscs: [
    ...firstPlan.nextStore.driveDiscs,
    {
      id: "disc-manual-keep-check",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 6,
      rarity: "S",
      level: 15,
      mainStat: { stat: "atkPct", value: 30 },
      subStats: [{ stat: "critRate", value: 4.8 }],
      source: { type: "manual" },
      provenance: { version: 1, manual: { lastEditedAt: "2026-12-06T12:00:00.000Z" } },
    },
  ],
}
const mismatchPlan = buildAccountSnapshotImportPlan({
  store: storeWithEnkaAndManual,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-06T13:00:00.000Z",
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    account: { uid: "1399999999" },
    driveDiscs: [{
      id: "alt-uid-d1",
      uid: "88888",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 4.8 }],
    }],
  },
  catalog,
  removeMissing: true,
})
assert.ok(mismatchPlan.preview.uidMismatch, "must flag UID mismatch when incoming UID differs from Enka/historical UID")
assert.equal(mismatchPlan.preview.uidMismatch.incomingUid, "1399999999")
assert.equal(mismatchPlan.preview.uidMismatch.enkaUid, "1302309616")
assert.ok(mismatchPlan.preview.uidMismatch.existingUids.includes("1302309616"))
assert.ok(
  mismatchPlan.preview.warnings.some(w => w.includes("手动添加的驱动盘")),
  "must warn when overwrite mode removes manual discs",
)

// Same UID produces no uidMismatch
const sameUidPlan = buildAccountSnapshotImportPlan({
  store: storeWithEnkaAndManual,
  buildSelection: firstPlan.nextBuildSelection,
  legacySelection: firstPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-06T13:00:00.000Z",
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    account: { uid: "1302309616" },
    driveDiscs: [{
      id: "same-uid-d1",
      uid: "90001",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 7.2 }],
    }],
  },
  catalog,
  removeMissing: false,
})
assert.equal(sameUidPlan.preview.uidMismatch, null)

// 11. Teammate-only agent mapping, loadout persistence, teammate history, discs-only preservation, and deleteAccount cleanup
const teammateCapturePayload = {
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  exportedAt: "2026-12-06T14:00:00.000Z",
  source: { name: "zzz-packet-capture", version: "1.0.2", kind: "packet-capture" },
  account: { uid: "1302309616" },
  skillLevelMode: "base",
  driveDiscs: [1, 2, 3, 4].map(slot => ({
    id: `yao-disc-${slot}`,
    uid: `9900${slot}`,
    equipmentId: 32840 + slot, // 32800 静听嘉音 S 1..4号位
    level: 15,
    locked: true,
    mainStat: { propertyId: 11103, value: 2200 },
    subStats: [{ propertyId: 12102, value: 9 }],
  })),
  wEngines: [
    { id: "we-yao", wEngineId: 14131, level: 60, phase: 2 }, // 玲珑妆匣
  ],
  agents: [
    {
      agentId: 1251, // 青衣 (teammate-only, not in agents.json)
      level: 60,
      mindscape: 2,
      coreSkill: "F",
      potential: 1, // ignored silently for teammateOnly
      skills: { basic: 7, dodge: 7, assist: 11, special: 12, chain: 11 },
      equipped: {
        wEngineRef: "we-yao",
        driveDiscRefs: { "1": "yao-disc-1", "2": "yao-disc-2", "3": "yao-disc-3", "4": "yao-disc-4" },
      },
    },
  ],
}

const teammatePlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  ownerId: "default",
  input: teammateCapturePayload,
  catalog,
  importedAt: "2026-12-06T14:01:00.000Z",
})

assert.equal(teammatePlan.hasChanges, true)
assert.equal(teammatePlan.preview.skippedAgents.length, 0, "teammate-only agent must not be skipped")
assert.equal(teammatePlan.preview.agents.length, 1)
assert.equal(teammatePlan.preview.agents[0].agentId, "qingyi")
assert.equal(teammatePlan.preview.agents[0].teammateOnly, true)
assert.equal(teammatePlan.preview.agents[0].hasChanges, true)
assert.equal(teammatePlan.preview.allMappedAgents[0].teammateOnly, true)
assert.equal(teammatePlan.nextBuildSelection.byOwner.default.byAgent.qingyi, undefined, "teammate-only agent must not pollute buildSelection")
assert.equal(teammatePlan.nextLegacySelection.byOwner.default.byAgent.qingyi, undefined)

const yaoLoadout = teammatePlan.nextStore.driveDiscLoadouts.find(l => l.id === snapshotLoadoutId("default", "qingyi"))
assert.ok(yaoLoadout, "must create snapshot loadout for teammate-only agent")
assert.equal(Object.keys(yaoLoadout.driveDiscIdsBySlot).length, 4)
assert.equal(teammatePlan.nextStore.driveDiscs.every(d => d.equippedBy === "qingyi"), true)

const yaoHistory = accountSnapshotImportHistoryForOwner(teammatePlan.nextStore, "default").byAgent.qingyi
assert.ok(yaoHistory, "must record teammate history for packet-capture import")
assert.equal(yaoHistory.sourceType, "account-snapshot")
assert.equal(yaoHistory.sourceKind, "packet-capture")
assert.equal(yaoHistory.completeness, "full")
assert.equal(yaoHistory.snapshot.cinemaLevel, 2)
assert.equal(yaoHistory.snapshot.coreSkillLevel, 6)
assert.equal(yaoHistory.snapshot.skillLevels.special, 12)
assert.deepEqual(yaoHistory.snapshot.wEngine, {
  id: "zzz_wiki_1107",
  name: "玲珑妆匣",
  level: 60,
  modificationLevel: 2,
})
assert.equal(yaoHistory.snapshot.selectedLoadoutId, snapshotLoadoutId("default", "qingyi"))
assert.equal(yaoHistory.snapshot.driveDiscCount, 4)

// Re-importing the exact same teammate snapshot is idempotent
const teammateReimport = buildAccountSnapshotImportPlan({
  store: teammatePlan.nextStore,
  buildSelection: teammatePlan.nextBuildSelection,
  legacySelection: teammatePlan.nextLegacySelection,
  ownerId: "default",
  input: teammateCapturePayload,
  catalog,
  importedAt: "2026-12-06T14:02:00.000Z",
})
assert.equal(teammateReimport.hasChanges, false)

// Drive-disc-only mode (selectedAgentIds: []) preserves existing teammate history
const discsOnlyAfterTeammate = buildAccountSnapshotImportPlan({
  store: teammatePlan.nextStore,
  buildSelection: teammatePlan.nextBuildSelection,
  legacySelection: teammatePlan.nextLegacySelection,
  ownerId: "default",
  input: teammateCapturePayload,
  catalog,
  selectedAgentIds: [],
  importedAt: "2026-12-06T14:03:00.000Z",
})
assert.ok(accountSnapshotImportHistoryForOwner(discsOnlyAfterTeammate.nextStore, "default").byAgent.qingyi)

// deleteAccount removes accountSnapshotImportState for the deleted owner only
const withSecondOwner = createAccount(teammatePlan.nextStore, { id: "alt", label: "小号" }).nextStore
const altTeammatePlan = buildAccountSnapshotImportPlan({
  store: withSecondOwner,
  buildSelection: teammatePlan.nextBuildSelection,
  legacySelection: teammatePlan.nextLegacySelection,
  ownerId: "alt",
  input: teammateCapturePayload,
  catalog,
  importedAt: "2026-12-06T14:04:00.000Z",
})
assert.ok(accountSnapshotImportHistoryForOwner(altTeammatePlan.nextStore, "alt").byAgent.qingyi)
const afterDeleteAlt = deleteAccount(altTeammatePlan.nextStore, "alt").nextStore
assert.deepEqual(accountSnapshotImportHistoryForOwner(afterDeleteAlt, "alt").byAgent, {})
assert.ok(accountSnapshotImportHistoryForOwner(afterDeleteAlt, "default").byAgent.qingyi)

// 12. Class-A teammate export & lossless round-trip (packet-capture + Enka merge + disc dedup + partial/unknown filtering)
const storeForTeammateExport = {
  ...teammatePlan.nextStore,
  enkaImportState: {
    version: 1,
    byOwner: {
      default: {
        binding: { uid: "1302309616" },
        history: {
          version: 1,
          byAgent: {
            // Older Enka record for qingyi -> packet-capture (14:01) must win over Enka (10:00)
            qingyi: {
              agentId: "qingyi",
              agentName: "青衣",
              uid: "1302309616",
              completeness: "full",
              lastImportedAt: "2026-12-06T10:00:00.000Z",
              snapshot: { cinemaLevel: 0, coreSkillLevel: 6, wEngine: null, selectedLoadoutId: null, driveDiscCount: 0 },
            },
            // Full Enka-only teammate (nicole -> 1031) -> must be exported
            nicole: {
              agentId: "nicole",
              agentName: "妮可",
              uid: "1302309616",
              completeness: "full",
              lastImportedAt: "2026-12-06T14:05:00.000Z",
              snapshot: {
                agentLevel: 60,
                cinemaLevel: 6,
                coreSkillLevel: 6,
                skillLevels: { special: 15 },
                wEngine: { id: "zzz_wiki_217", name: "聚宝箱", level: 60, modificationLevel: 5 },
                selectedLoadoutId: null,
                driveDiscCount: 0,
              },
            },
            // Partial Enka record (zhao) -> must be skipped
            zhao: {
              agentId: "zhao",
              agentName: "照",
              uid: "1302309616",
              completeness: "partial",
              lastImportedAt: "2026-12-06T14:06:00.000Z",
              snapshot: { driveDiscCount: 4 },
            },
            // Unknown / Class-B ghost record -> must be excluded by catalog filter
            unknown_unmodeled_agent: {
              agentId: "unknown_unmodeled_agent",
              agentName: "未建模角色",
              uid: "1302309616",
              completeness: "full",
              lastImportedAt: "2026-12-06T14:07:00.000Z",
              snapshot: { cinemaLevel: 3, coreSkillLevel: 6 },
            },
          },
        },
      },
    },
  },
}

// Simulate a playable DPS claiming qingyi's slot-1 disc manually -> playable DPS keeps it, teammate skips conflicting slot
const sharedDiscId = yaoLoadout.driveDiscIdsBySlot["1"]
const buildWithSharedDisc = {
  version: 2,
  currentOwnerId: "default",
  byOwner: {
    default: {
      currentAgentId: "soldier_11",
      byAgent: {
        soldier_11: {
          agentLevel: 60,
          cinemaLevel: 1,
          coreSkillLevel: "F",
          discMode: "manual",
          manualDriveDiscIdsBySlot: { "1": sharedDiscId },
        },
      },
    },
  },
}

const exportedWithTeammates = createAccountSnapshotExport({
  store: storeForTeammateExport,
  buildSelection: buildWithSharedDisc,
  catalog,
  ownerId: "default",
  exportedAt: "2026-12-06T15:00:00.000Z",
})

// Must parse cleanly without duplicate driveDiscRefs error
const reparsedExport = parseAccountSnapshot(exportedWithTeammates, { gameIdIndex: index, statRules: catalog.statRules })
assert.equal(reparsedExport.agents.length, 3, "must export configured DPS + full Class-A teammates only (soldier_11, nicole, qingyi)")

const exportedYao = exportedWithTeammates.agents.find(a => a.agentId === 1251)
assert.ok(exportedYao, "qingyi must be exported with numeric game agentId 1251")
assert.equal(exportedYao.level, 60)
assert.equal(exportedYao.mindscape, 2, "newer packet-capture mindscape must win over older Enka record")
assert.equal(exportedYao.coreSkill, "F")
assert.equal(exportedYao.skills.special, 12)
assert.deepEqual(exportedYao.equipped.wEngine, { wEngineId: 14131, level: 60, phase: 2 })
assert.equal(exportedYao.equipped.driveDiscRefs["1"], undefined, "disc already claimed by playable DPS must not be duplicated on teammate")
assert.equal(Object.keys(exportedYao.equipped.driveDiscRefs).length, 3)

const exportedNicole = exportedWithTeammates.agents.find(a => a.agentId === 1031)
assert.ok(exportedNicole, "Enka-only Class-A teammate nicole must be exported with numeric game agentId 1031")
assert.equal(exportedNicole.mindscape, 6)
assert.equal(exportedNicole.coreSkill, "F")
assert.deepEqual(exportedNicole.equipped.wEngine, { wEngineId: 13103, level: 60, phase: 5 })

assert.equal(exportedWithTeammates.agents.some(a => a.agentId === 1481 || a.agentId === "zhao"), false, "partial teammate history must not be exported")
assert.equal(exportedWithTeammates.agents.some(a => a.agentId === "unknown_unmodeled_agent"), false, "Class-B uncatalogued agent must not be exported")

// Round-trip into an empty account restores Class-A teammates without polluting buildSelection
const exportedCleanTeammates = createAccountSnapshotExport({
  store: teammatePlan.nextStore,
  buildSelection: teammatePlan.nextBuildSelection,
  catalog,
  ownerId: "default",
  exportedAt: "2026-12-06T15:05:00.000Z",
})
const roundTripTeammatePlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  ownerId: "default",
  input: exportedCleanTeammates,
  catalog,
  importedAt: "2026-12-06T15:06:00.000Z",
})
const restoredYao = accountSnapshotImportHistoryForOwner(roundTripTeammatePlan.nextStore, "default").byAgent.qingyi
assert.ok(restoredYao, "round-tripped snapshot must restore teammate-only history")
assert.equal(restoredYao.snapshot.cinemaLevel, 2)
assert.equal(restoredYao.snapshot.coreSkillLevel, 6)
assert.equal(restoredYao.snapshot.skillLevels.special, 12)
assert.deepEqual(restoredYao.snapshot.wEngine, { id: "zzz_wiki_1107", name: "玲珑妆匣", level: 60, modificationLevel: 2 })
assert.equal(restoredYao.snapshot.driveDiscCount, 4)
assert.equal(roundTripTeammatePlan.nextBuildSelection.byOwner.default.byAgent.qingyi, undefined)

// 13. Unequipping all drive discs clears stale snapshot-loadout and equippedBy (both explicit {} and packet-capture omitted equipped)
const unequipSoldierPayload = {
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  exportedAt: "2026-12-06T16:00:00.000Z",
  source: { name: "external-exporter", kind: "exporter" },
  driveDiscs: [
    {
      id: "disc-s11-1",
      uid: "51001",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 4.8 }],
    },
  ],
  agents: [
    {
      agentId: 1041,
      level: 60,
      mindscape: 1,
      equipped: { driveDiscRefs: { "1": "disc-s11-1" } },
    },
  ],
}
const equippedSoldierPlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } } },
  ownerId: "default",
  input: unequipSoldierPayload,
  catalog,
  importedAt: "2026-12-06T16:01:00.000Z",
})
assert.ok(equippedSoldierPlan.nextStore.driveDiscLoadouts.some(l => l.id === snapshotLoadoutId("default", "soldier_11")))
assert.equal(equippedSoldierPlan.nextStore.driveDiscs[0].equippedBy, "soldier_11")
assert.equal(equippedSoldierPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.selectedLoadoutId, snapshotLoadoutId("default", "soldier_11"))

// Partial non-capture JSON omitting `equipped` preserves existing loadout
const partialOmitEquippedPlan = buildAccountSnapshotImportPlan({
  store: equippedSoldierPlan.nextStore,
  buildSelection: equippedSoldierPlan.nextBuildSelection,
  legacySelection: equippedSoldierPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "manual-json", kind: "exporter" },
    agents: [{ agentId: 1041, mindscape: 2 }],
  },
  catalog,
  importedAt: "2026-12-06T16:02:00.000Z",
})
assert.ok(partialOmitEquippedPlan.nextStore.driveDiscLoadouts.some(l => l.id === snapshotLoadoutId("default", "soldier_11")), "partial exporter omitting equipped must preserve loadout")
assert.equal(partialOmitEquippedPlan.nextStore.driveDiscs[0].equippedBy, "soldier_11")

// Explicit empty driveDiscRefs: {} clears stale loadout, equippedBy, and selectedLoadoutId
const explicitUnequipPlan = buildAccountSnapshotImportPlan({
  store: equippedSoldierPlan.nextStore,
  buildSelection: equippedSoldierPlan.nextBuildSelection,
  legacySelection: equippedSoldierPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    ...unequipSoldierPayload,
    agents: [{ agentId: 1041, level: 60, mindscape: 1, equipped: { driveDiscRefs: {} } }],
  },
  catalog,
  importedAt: "2026-12-06T16:03:00.000Z",
})
assert.equal(explicitUnequipPlan.nextStore.driveDiscLoadouts.some(l => l.id === snapshotLoadoutId("default", "soldier_11")), false, "unequipping all discs must delete stale snapshot-loadout")
assert.equal(explicitUnequipPlan.nextStore.driveDiscs[0].equippedBy, null, "unequipping all discs must clear disc.equippedBy")
assert.equal(explicitUnequipPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.selectedLoadoutId, null, "unequipping all discs must clear deleted snapshot-loadout selection")

// Packet-capture snapshot omitting `equipped` for a teammate-only agent who unequipped all discs also clears stale loadout & equippedBy
const teammateUnequippedCapture = buildAccountSnapshotImportPlan({
  store: teammatePlan.nextStore,
  buildSelection: teammatePlan.nextBuildSelection,
  legacySelection: teammatePlan.nextLegacySelection,
  ownerId: "default",
  input: {
    ...teammateCapturePayload,
    agents: [
      {
        agentId: 1251,
        level: 60,
        mindscape: 2,
        coreSkill: "F",
        skills: { basic: 7, dodge: 7, assist: 11, special: 12, chain: 11 },
      },
    ],
  },
  catalog,
  importedAt: "2026-12-06T16:04:00.000Z",
})
assert.equal(teammateUnequippedCapture.nextStore.driveDiscLoadouts.some(l => l.id === snapshotLoadoutId("default", "qingyi")), false, "packet-capture unequipped teammate must delete stale snapshot-loadout")
assert.equal(teammateUnequippedCapture.nextStore.driveDiscs.every(d => d.equippedBy === null), true, "packet-capture unequipped teammate must clear equippedBy on all discs")
assert.equal(accountSnapshotImportHistoryForOwner(teammateUnequippedCapture.nextStore, "default").byAgent.qingyi.snapshot.selectedLoadoutId, null)
assert.equal(accountSnapshotImportHistoryForOwner(teammateUnequippedCapture.nextStore, "default").byAgent.qingyi.snapshot.driveDiscCount, 0)

// Twin disc isolation: incoming snapshot disc with a different strong game UID must NOT hijack
// an existing Enka or snapshot disc that happens to share the exact same visible stats.
const twinBaseStore = {
  ...createEmptyInventoryStore(),
  driveDiscs: [
    {
      id: "enka-zzz:1302309616:twin-1001",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      mainStat: { stat: "hpFlat", mode: "flat", value: 2200 },
      subStats: [{ stat: "critRate", mode: "percent", value: 7.2 }],
      provenance: {
        version: 1,
        enkaZzz: { uid: "1302309616", equipmentUid: "twin-1001" },
      },
    },
  ],
}
const twinCapturePlan = buildAccountSnapshotImportPlan({
  store: twinBaseStore,
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [
      {
        id: "twin-2002",
        uid: "twin-2002",
        equipmentId: 33941,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
    ],
  },
  catalog,
  removeMissing: false,
})
assert.equal(twinCapturePlan.nextStore.driveDiscs.length, 2, "distinct game instance UIDs must not collapse via contentFingerprint")
assert.equal(twinCapturePlan.preview.driveDiscs.summary.added, 1)

// Scheme A: When an agent already has an Enka showcase loadout with identical slot disc IDs
// and no snapshot-loadout yet, packet capture reuses the Enka loadout without duplicating presets.
// When the agent later changes a disc in-game, packet capture creates snapshot-loadout while leaving Enka intact.
const enkaReuseLoadoutId = "enka-zzz:1302309616:soldier_11"
const enkaReuseDisc1Id = "enka-zzz:1302309616:enka-disc-1"
const enkaReuseDisc2Id = "enka-zzz:1302309616:enka-disc-2"
const enkaReuseStore = {
  ...createEmptyInventoryStore(),
  driveDiscs: [
    {
      id: enkaReuseDisc1Id,
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      equippedBy: "soldier_11",
      mainStat: { stat: "hpFlat", mode: "flat", value: 2200 },
      subStats: [{ stat: "critRate", mode: "percent", value: 7.2 }],
      provenance: {
        version: 1,
        enkaZzz: { uid: "1302309616", equipmentUid: "enka-disc-1", lastAgentId: "soldier_11" },
      },
    },
    {
      id: enkaReuseDisc2Id,
      ownerId: "default",
      setId: "zzz_wiki_2121",
      setName: "荆棘玫瑰",
      partition: 2,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      statUnitVersion: 2,
      equippedBy: "soldier_11",
      mainStat: { stat: "atkFlat", mode: "flat", value: 316 },
      subStats: [{ stat: "critDmg", mode: "percent", value: 14.4 }],
      provenance: {
        version: 1,
        enkaZzz: { uid: "1302309616", equipmentUid: "enka-disc-2", lastAgentId: "soldier_11" },
      },
    },
  ],
  driveDiscLoadouts: [
    {
      id: enkaReuseLoadoutId,
      ownerId: "default",
      agentId: "soldier_11",
      name: "展柜佩戴套装 - 11号",
      driveDiscIdsBySlot: { 1: enkaReuseDisc1Id, 2: enkaReuseDisc2Id },
      source: { type: "enka-zzz-showcase", uid: "1302309616", agentId: "soldier_11" },
    },
  ],
}
const enkaReuseBuildSelection = {
  version: 2,
  currentOwnerId: "default",
  byOwner: {
    default: {
      currentAgentId: "soldier_11",
      byAgent: {
        soldier_11: {
          discMode: "loadout",
          selectedLoadoutId: enkaReuseLoadoutId,
        },
      },
    },
  },
}
const reuseSameSlotsPlan = buildAccountSnapshotImportPlan({
  store: enkaReuseStore,
  buildSelection: enkaReuseBuildSelection,
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [
      {
        id: "enka-disc-1",
        uid: "enka-disc-1",
        equipmentId: 33941,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
      {
        id: "enka-disc-2",
        uid: "enka-disc-2",
        equipmentId: 33942,
        level: 15,
        mainStat: { propertyId: 12103, value: 316 },
        subStats: [{ propertyId: 21103, value: 14.4 }],
      },
    ],
    agents: [
      {
        agentId: 1041,
        level: 60,
        mindscape: 1,
        equipped: { driveDiscRefs: { 1: "enka-disc-1", 2: "enka-disc-2" } },
      },
    ],
  },
  catalog,
})
assert.equal(reuseSameSlotsPlan.nextStore.driveDiscLoadouts.length, 1, "identical slots must reuse Enka showcase loadout without duplicating")
assert.equal(reuseSameSlotsPlan.nextStore.driveDiscLoadouts[0].id, enkaReuseLoadoutId)
assert.equal(reuseSameSlotsPlan.nextStore.driveDiscLoadouts[0].source.type, "enka-zzz-showcase", "Enka loadout ownership must remain untouched")
assert.equal(reuseSameSlotsPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.selectedLoadoutId, enkaReuseLoadoutId)

// After swapping slot 2 to a different disc in-game, packet capture creates snapshot-loadout while preserving Enka loadout
const swappedDiscPlan = buildAccountSnapshotImportPlan({
  store: reuseSameSlotsPlan.nextStore,
  buildSelection: reuseSameSlotsPlan.nextBuildSelection,
  legacySelection: reuseSameSlotsPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [
      {
        id: "enka-disc-1",
        uid: "enka-disc-1",
        equipmentId: 33941,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
      {
        id: "new-disc-2",
        uid: "new-disc-2",
        equipmentId: 33942,
        level: 15,
        mainStat: { propertyId: 12103, value: 316 },
        subStats: [{ propertyId: 20103, value: 9.6 }],
      },
    ],
    agents: [
      {
        agentId: 1041,
        level: 60,
        mindscape: 1,
        equipped: { driveDiscRefs: { 1: "enka-disc-1", 2: "new-disc-2" } },
      },
    ],
  },
  catalog,
})
assert.equal(swappedDiscPlan.nextStore.driveDiscLoadouts.length, 2, "changed slots must create snapshot-loadout alongside Enka loadout")
assert.ok(swappedDiscPlan.nextStore.driveDiscLoadouts.some(l => l.id === enkaReuseLoadoutId && l.source.type === "enka-zzz-showcase"))
const createdSnapLoadout = swappedDiscPlan.nextStore.driveDiscLoadouts.find(l => l.id === snapshotLoadoutId("default", "soldier_11"))
assert.ok(createdSnapLoadout)
assert.equal(createdSnapLoadout.status, "incomplete")
assert.deepEqual(createdSnapLoadout.missingSlots, [3, 4, 5, 6])
assert.equal(swappedDiscPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.selectedLoadoutId, snapshotLoadoutId("default", "soldier_11"))

// 21. Audit regressions: unequipping all discs clears Scheme-A reused Enka selectedLoadoutId & manual slots without deleting Enka loadout
const unequipReusedPlan = buildAccountSnapshotImportPlan({
  store: reuseSameSlotsPlan.nextStore,
  buildSelection: {
    ...reuseSameSlotsPlan.nextBuildSelection,
    byOwner: {
      default: {
        ...reuseSameSlotsPlan.nextBuildSelection.byOwner.default,
        byAgent: {
          soldier_11: {
            ...reuseSameSlotsPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11,
            manualDriveDiscIdsBySlot: { 1: enkaReuseDisc1Id },
          },
        },
      },
    },
  },
  legacySelection: reuseSameSlotsPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [],
    agents: [
      {
        agentId: 1041,
        level: 60,
        mindscape: 1,
        equipped: { driveDiscRefs: {} },
      },
    ],
  },
  catalog,
})
assert.equal(unequipReusedPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.selectedLoadoutId, null, "unequipping must clear Scheme-A reused Enka selectedLoadoutId")
assert.deepEqual(unequipReusedPlan.nextBuildSelection.byOwner.default.byAgent.soldier_11.manualDriveDiscIdsBySlot, {}, "unequipping must clear manualDriveDiscIdsBySlot")
assert.ok(
  unequipReusedPlan.nextStore.driveDiscLoadouts.some(l => l.id === enkaReuseLoadoutId),
  "unequipping must NOT delete the Enka showcase loadout record",
)

// Unequipping when snapshot-loadout exists must record deletedLoadoutIds
const unequipSnapLoadoutPlan = buildAccountSnapshotImportPlan({
  store: swappedDiscPlan.nextStore,
  buildSelection: swappedDiscPlan.nextBuildSelection,
  legacySelection: swappedDiscPlan.nextLegacySelection,
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [],
    agents: [{ agentId: 1041, level: 60, mindscape: 1, equipped: { driveDiscRefs: {} } }],
  },
  catalog,
})
assert.deepEqual(unequipSnapLoadoutPlan.deletedLoadoutIds, [snapshotLoadoutId("default", "soldier_11")])

// 22. Audit regressions: two-pass reconcileDriveDiscs prevents twin/earlier new-UID disc from stealing a later strong-UID disc
const existingUidStore = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    account: { uid: "1302309616" },
    driveDiscs: [
      {
        id: "orig-a",
        uid: "777001",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
    ],
    agents: [],
  },
  catalog,
}).nextStore
const origDiscId = existingUidStore.driveDiscs[0].id
// Now import a twin disc with NEW uid "777002" BEFORE the original uid "777001"
const twoPassPlan = buildAccountSnapshotImportPlan({
  store: existingUidStore,
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    account: { uid: "1302309616" },
    driveDiscs: [
      {
        id: "new-twin",
        uid: "777002",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
      {
        id: "orig-again",
        uid: "777001",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
    ],
    agents: [],
  },
  catalog,
})
assert.equal(twoPassPlan.nextStore.driveDiscs.length, 2, "two-pass matching must keep both twins as distinct discs")
const keptOrig = twoPassPlan.nextStore.driveDiscs.find(d => d.id === origDiscId)
assert.equal(keptOrig?.provenance?.accountSnapshot?.instanceUid, "777001", "original stored disc must keep its strong UID 777001")
assert.ok(twoPassPlan.nextStore.driveDiscs.some(d => d.id !== origDiscId && d.provenance?.accountSnapshot?.instanceUid === "777002"))

// Cross-account-UID fingerprint protection: same fingerprint from different account UID must NOT merge
const diffUidPlan = buildAccountSnapshotImportPlan({
  store: existingUidStore,
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    account: { uid: "9999999999" },
    driveDiscs: [
      {
        id: "other-acc-same-stats",
        uid: "777001",
        equipmentId: 34241,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 7.2 }],
      },
    ],
    agents: [],
  },
  catalog,
})
assert.equal(diffUidPlan.nextStore.driveDiscs.length, 2, "different accountUid must not merge onto existing disc by fingerprint or UID")

// 23. Audit regressions: mergeDriveDiscProvenance preserves non-null identity fields when incoming omits them
const mergedProv = mergeDriveDiscProvenance(
  {
    version: 1,
    accountSnapshot: {
      accountUid: "1302309616",
      instanceUid: "777001",
      equipmentId: 34241,
      firstSeenAt: "2026-12-01T00:00:00.000Z",
      lastSeenAt: "2026-12-01T00:00:00.000Z",
    },
  },
  {
    version: 1,
    accountSnapshot: {
      accountUid: null,
      instanceUid: "",
      equipmentId: null,
      lastSeenAt: "2026-12-11T00:00:00.000Z",
    },
  },
)
assert.equal(mergedProv.accountSnapshot.accountUid, "1302309616")
assert.equal(mergedProv.accountSnapshot.instanceUid, "777001")
assert.equal(mergedProv.accountSnapshot.equipmentId, 34241)
assert.equal(mergedProv.accountSnapshot.firstSeenAt, "2026-12-01T00:00:00.000Z")
assert.equal(mergedProv.accountSnapshot.lastSeenAt, "2026-12-11T00:00:00.000Z")

// 24. Audit regressions: Scheme-A reused Enka loadout invalidates Enka undo in transaction plan
const enkaUndoStore = {
  ...enkaReuseStore,
  enkaImportState: {
    version: 1,
    byOwner: {
      default: {
        binding: { uid: "1302309616", boundAt: "2026-12-01T00:00:00.000Z" },
        undoJournal: {
          id: "enka-tx-1",
          ownerId: "default",
          uid: "1302309616",
          status: "committed",
          affectedDriveDiscIds: [],
          affectedLoadoutIds: [enkaReuseLoadoutId],
          affectedAgentIds: [],
        },
      },
    },
  },
}
const reuseForTx = buildAccountSnapshotImportPlan({
  store: enkaUndoStore,
  buildSelection: enkaReuseBuildSelection,
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    driveDiscs: [
      { id: "enka-disc-1", uid: "enka-disc-1", equipmentId: 33941, level: 15, mainStat: { propertyId: 11103, value: 2200 }, subStats: [{ propertyId: 20103, value: 7.2 }] },
      { id: "enka-disc-2", uid: "enka-disc-2", equipmentId: 33942, level: 15, mainStat: { propertyId: 12103, value: 316 }, subStats: [{ propertyId: 21103, value: 14.4 }] },
    ],
    agents: [{ agentId: 1041, level: 60, mindscape: 1, equipped: { driveDiscRefs: { 1: "enka-disc-1", 2: "enka-disc-2" } } }],
  },
  catalog,
})
assert.deepEqual(reuseForTx.reusedLoadoutIds, [enkaReuseLoadoutId])
const txWithReusedLoadout = buildDriveDiscImportTransactionPlan({
  kind: "account-snapshot-import",
  ownerId: "default",
  transactionId: "tx-reused-enka-loadout",
  store: enkaUndoStore,
  nextStore: reuseForTx.nextStore,
  buildSelection: enkaReuseBuildSelection,
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  nextBuildSelection: reuseForTx.nextBuildSelection,
  nextLegacySelection: reuseForTx.nextLegacySelection,
  deletedDriveDiscIds: reuseForTx.deletedDriveDiscIds,
  deletedLoadoutIds: reuseForTx.deletedLoadoutIds,
  affectedLoadoutIds: reuseForTx.reusedLoadoutIds,
  affectedAgentIds: reuseForTx.affectedAgentIds,
})
assert.equal(txWithReusedLoadout.nextStore.enkaImportState.byOwner.default.undoJournal.status, "invalidated", "reusing Enka loadout must invalidate Enka undoJournal")
assert.ok(txWithReusedLoadout.enkaUndoInvalidation, "reusing Enka loadout must record enkaUndoInvalidation metadata")
assert.deepEqual(txWithReusedLoadout.enkaUndoInvalidation.overlap.loadoutIds, [enkaReuseLoadoutId])

// 25. Audit regressions: partial snapshot keeps completeness="partial" and teammate A->B->A ping-pong bumps timestamp
const partialSnapPlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  importedAt: "2026-12-01T00:00:00.000Z",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "partial-exporter", kind: "exporter" },
    agents: [{ agentId: 1041, level: 60 }],
  },
  catalog,
})
const partialHist = accountSnapshotImportHistoryForOwner(partialSnapPlan.nextStore, "default").byAgent.soldier_11
assert.equal(partialHist.completeness, "partial")

const pingPongInitial = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: {} },
  ownerId: "default",
  importedAt: "2026-12-01T00:00:00.000Z",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    agents: [{ agentId: 1041, level: 60, mindscape: 2, coreSkill: "F" }],
  },
  catalog,
})
const storeWithNewerEnkaHistory = {
  ...pingPongInitial.nextStore,
  enkaImportState: {
    version: 1,
    byOwner: {
      default: {
        history: {
          version: 1,
          byAgent: {
            soldier_11: {
              agentId: "soldier_11",
              agentName: "11号",
              completeness: "full",
              lastImportedAt: "2026-12-05T00:00:00.000Z",
              snapshot: { agentLevel: 60, cinemaLevel: 3 },
            },
          },
        },
      },
    },
  },
}
// Re-importing identical snapshot at T3 > T2 must bump snapshot's lastImportedAt so snapshot wins over T2 Enka
const pingPongReimport = buildAccountSnapshotImportPlan({
  store: storeWithNewerEnkaHistory,
  buildSelection: pingPongInitial.nextBuildSelection,
  legacySelection: pingPongInitial.nextLegacySelection,
  ownerId: "default",
  importedAt: "2026-12-10T00:00:00.000Z",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    source: { name: "zzz-packet-capture", kind: "packet-capture" },
    agents: [{ agentId: 1041, level: 60, mindscape: 2, coreSkill: "F" }],
  },
  catalog,
})
const mergedPingPong = mergeTeammateImportHistories(
  pingPongReimport.nextStore.enkaImportState.byOwner.default.history.byAgent,
  accountSnapshotImportHistoryForOwner(pingPongReimport.nextStore, "default").byAgent,
)
assert.equal(mergedPingPong.soldier_11.sourceType, "account-snapshot", "re-importing snapshot after newer Enka must reclaim teammate history win")
assert.equal(mergedPingPong.soldier_11.lastImportedAt, "2026-12-10T00:00:00.000Z")

// 26. Audit regressions: createAccountSnapshotExport null/empty coercion, hollow agent skipping, unknown stat raw.propertyId, and UID fallback
const exportRegressionStore = {
  ...createEmptyInventoryStore(),
  driveDiscs: [
    {
      id: "disc-unknown-stat",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      partition: 1,
      rarity: "S",
      level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "unknown_98765", value: 42, raw: { propertyId: 98765 } }],
      provenance: {
        version: 1,
        accountSnapshot: { accountUid: "555666777", instanceUid: "999111" },
      },
    },
  ],
}
const exportRegressionSelection = {
  version: 2,
  currentOwnerId: "default",
  byOwner: {
    default: {
      byAgent: {
        // Hollow agent with null/empty values must NOT coerce to 0 and must be skipped
        soldier_11: {
          agentLevel: null,
          cinemaLevel: "",
          coreSkillLevel: "",
          wEngineId: "",
          wEngineLevel: null,
          wEngineModificationLevel: "",
        },
        hoshimi_miyabi: {
          agentLevel: 60,
          cinemaLevel: null,
          coreSkillLevel: "F",
          wEngineId: "hailfall_star_palace",
          wEngineLevel: null,
          wEngineModificationLevel: "",
        },
      },
    },
  },
}
const exportedReg = createAccountSnapshotExport({
  store: exportRegressionStore,
  buildSelection: exportRegressionSelection,
  ownerId: "default",
  catalog,
})
assert.equal(exportedReg.account.uid, "555666777", "export must fall back to unique disc accountSnapshot.accountUid when no Enka binding exists")
assert.equal(exportedReg.driveDiscs[0].subStats[0].propertyId, 98765, "export must emit raw.propertyId fallback for unknown stats")
assert.equal(exportedReg.agents.length, 1, "hollow agent with only null/empty fields must be skipped")
assert.equal(exportedReg.agents[0].agentId, 1091)
assert.equal("mindscape" in exportedReg.agents[0], false, "null cinemaLevel must not coerce to 0")
assert.equal("level" in exportedReg.agents[0].equipped.wEngine, false, "null wEngineLevel must not coerce to 0")
assert.equal("phase" in exportedReg.agents[0].equipped.wEngine, false, "empty wEngineModificationLevel must not coerce to 0")

// 3.4 W-Engine #13022 (烛光诡计) on Sunbringer (1601) must import cleanly with zero uncataloged-W-Engine warning
const sunbringerCandlelitPlan = buildAccountSnapshotImportPlan({
  store: createEmptyInventoryStore(),
  buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "sunbringer", byAgent: {} } } },
  legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "sunbringer", byAgent: {} } } },
  ownerId: "default",
  input: {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-12T00:30:00.000Z",
    source: { name: "zzz-capture-engine", version: "1.0.3", kind: "packet-capture" },
    skillLevelMode: "base",
    driveDiscs: [],
    wEngines: [{ id: "we_13022", uid: "5001", wEngineId: 13022, level: 60, modification: 5, phase: 5 }],
    agents: [
      {
        agentId: 1601,
        level: 60,
        promotion: 5,
        mindscape: 0,
        coreSkill: 6,
        equipped: { wEngineRef: "we_13022" },
      },
    ],
  },
  catalog,
  importedAt: "2026-12-12T00:30:01.000Z",
})
assert.equal(sunbringerCandlelitPlan.preview.warnings.length, 0, "Sunbringer equipped with #13022 must produce zero warnings")
assert.equal(sunbringerCandlelitPlan.nextBuildSelection.byOwner.default.byAgent.sunbringer.wEngineId, "zzz_wiki_2291")
assert.equal(sunbringerCandlelitPlan.nextBuildSelection.byOwner.default.byAgent.sunbringer.wEngineLevel, 60)
assert.equal(sunbringerCandlelitPlan.nextBuildSelection.byOwner.default.byAgent.sunbringer.wEngineModificationLevel, 5)

// 27. PR #173: all 13 new playable agents import/export/re-import round-trip (13 x 6 = 78 discs, numeric IDs, potential, base->effective skill levels)
{
  const slot4Atk = { propertyId: 12102, value: 30 }
  const slot4Crit = { propertyId: 20103, value: 24 }
  const slot5Atk = { propertyId: 12102, value: 30 }
  const slot5Pen = { propertyId: 23103, value: 24 }
  const slot6Er = { propertyId: 30502, value: 60 }
  const slot6Am = { propertyId: 31402, value: 30 }
  const slot6Impact = { propertyId: 12202, value: 18 }
  const pr173Agents = [
    { id: "nicole", agentId: 1031, wEngineId: 13103, wEngineKey: "zzz_wiki_217", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Crit, slot5: slot5Atk, slot6: slot6Er },
    { id: "soukaku", agentId: 1131, wEngineId: 13113, wEngineKey: "zzz_wiki_215", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Atk, slot5: slot5Atk, slot6: slot6Er },
    { id: "lucy", agentId: 1151, wEngineId: 13115, wEngineKey: "zzz_wiki_486", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Atk, slot5: slot5Atk, slot6: slot6Er, mindscape: 6, baseSkills: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 } },
    { id: "pan_yinhu", agentId: 1421, wEngineId: 13142, wEngineKey: "zzz_wiki_1345", setGameId: 33700, setKey: "zzz_wiki_1907", twoPieceGameId: 31400, twoPieceKey: "hormone_punk", slot4: slot4Atk, slot5: slot5Atk, slot6: slot6Er, coreSkill: "D" },
    { id: "zhao", agentId: 1341, wEngineId: 14134, wEngineKey: "zzz_wiki_1753", setGameId: 33700, setKey: "zzz_wiki_1907", twoPieceGameId: 31200, twoPieceKey: "shockstar_disco", slot4: slot4Crit, slot5: slot5Pen, slot6: slot6Impact },
    { id: "caesar_king", agentId: 1071, wEngineId: 14107, wEngineKey: "zzz_wiki_799", setGameId: 33700, setKey: "zzz_wiki_1907", twoPieceGameId: 31200, twoPieceKey: "shockstar_disco", slot4: slot4Crit, slot5: slot5Atk, slot6: slot6Impact },
    { id: "robin", agentId: 1661, wEngineId: 14166, wEngineKey: "zzz_wiki_2333", setGameId: 33700, setKey: "zzz_wiki_1907", twoPieceGameId: 31200, twoPieceKey: "shockstar_disco", slot4: slot4Crit, slot5: slot5Pen, slot6: slot6Impact },
    { id: "lucia_elowen", agentId: 1451, wEngineId: 14145, wEngineKey: "zzz_wiki_1611", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Atk, slot5: slot5Atk, slot6: slot6Er },
    { id: "qianxia", agentId: 1491, wEngineId: 14149, wEngineKey: "zzz_wiki_1826", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 33000, twoPieceKey: "phaethons_melody", slot4: slot4Crit, slot5: slot5Pen, slot6: slot6Am },
    { id: "yaojiayin", agentId: 1311, wEngineId: 14131, wEngineKey: "zzz_wiki_1107", setGameId: 32800, setKey: "zzz_wiki_1001", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Atk, slot5: slot5Atk, slot6: slot6Er },
    { id: "youye", agentId: 1411, wEngineId: 14141, wEngineKey: "zzz_wiki_1463", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31600, twoPieceKey: "swing_jazz", slot4: slot4Atk, slot5: slot5Pen, slot6: slot6Er },
    { id: "rina", agentId: 1211, wEngineId: 14121, wEngineKey: "zzz_wiki_218", setGameId: 33400, setKey: "moonlight_lullaby", twoPieceGameId: 31100, twoPieceKey: "puffer_electro", slot4: slot4Crit, slot5: slot5Pen, slot6: slot6Er, potential: 5 },
    { id: "kafka", agentId: 1651, wEngineId: 14165, wEngineKey: "zzz_wiki_14165", setGameId: 31800, setKey: "chaos_jazz", twoPieceGameId: 33000, twoPieceKey: "phaethons_melody", slot4: slot4Atk, slot5: slot5Pen, slot6: slot6Am },
  ]
  const pr173Discs = pr173Agents.flatMap((entry, idx) => {
    const mainBySlot = {
      1: { propertyId: 11103, value: 2200 },
      2: { propertyId: 12103, value: 316 },
      3: { propertyId: 13103, value: 184 },
      4: entry.slot4,
      5: entry.slot5,
      6: entry.slot6,
    }
    return [1, 2, 3, 4, 5, 6].map(slot => {
      const setGameId = slot <= 4 ? entry.setGameId : entry.twoPieceGameId
      const mainStat = mainBySlot[slot]
      const subStats = [
        { propertyId: 20103, value: slot === 4 && mainStat.propertyId === 20103 ? 4.8 : 7.2 },
        ...(mainStat.propertyId === 12102 ? [{ propertyId: 21103, value: 9.6 }] : [{ propertyId: 12102, value: 6 }]),
        { propertyId: 12103, value: 19 + idx },
      ]
      return {
        id: `pr173-disc-${entry.id}-${slot}`,
        uid: `88${String(idx + 1).padStart(2, "0")}${slot}`,
        equipmentId: setGameId + 40 + slot, // S-rank slot 1..6
        level: 15,
        locked: true,
        mainStat,
        subStats,
      }
    })
  })
  assert.equal(pr173Discs.length, 78, "PR #173 fixture must contain 13 x 6 = 78 discs")

  const pr173Payload = {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: "2026-12-25T12:00:00.000Z",
    source: { name: "zzz-packet-capture", version: "1.5.0", kind: "packet-capture" },
    account: { uid: "1302309699" },
    skillLevelMode: "base",
    driveDiscs: pr173Discs,
    wEngines: pr173Agents.map((entry, idx) => ({
      id: `pr173-we-${entry.id}`,
      uid: `7700${idx + 1}`,
      wEngineId: entry.wEngineId,
      level: 60,
      modification: 5,
      phase: 1,
    })),
    agents: pr173Agents.map(entry => ({
      agentId: entry.agentId,
      level: 60,
      promotion: 5,
      mindscape: entry.mindscape ?? 0,
      coreSkill: entry.coreSkill ?? "F",
      ...(entry.potential !== undefined ? { potential: entry.potential } : {}),
      skills: entry.baseSkills ?? { basic: 10, dodge: 10, assist: 10, special: 10, chain: 10 },
      equipped: {
        wEngineRef: `pr173-we-${entry.id}`,
        driveDiscRefs: Object.fromEntries([1, 2, 3, 4, 5, 6].map(slot => [String(slot), `pr173-disc-${entry.id}-${slot}`])),
      },
    })),
  }

  const pr173Plan = buildAccountSnapshotImportPlan({
    store: createEmptyInventoryStore(),
    buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
    legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
    ownerId: "default",
    input: pr173Payload,
    catalog,
    importedAt: "2026-12-25T12:01:00.000Z",
    importId: "pr173-import-1",
  })

  assert.deepEqual(pr173Plan.preview.warnings, [], `PR #173 13-agent 78-disc import must produce 0 warnings, got: ${JSON.stringify(pr173Plan.preview.warnings)}`)
  assert.deepEqual(pr173Plan.preview.skippedAgents, [], "PR #173 13-agent import must produce 0 skipped agents")
  assert.equal(pr173Plan.nextStore.driveDiscs.length, 78, "all 78 discs must be imported into inventory store")

  const pr173BuildAgents = pr173Plan.nextBuildSelection.byOwner.default.byAgent
  const pr173History = accountSnapshotImportHistoryForOwner(pr173Plan.nextStore, "default").byAgent
  for (const entry of pr173Agents) {
    assert.ok(!catalog.agentsMap.get(entry.id)?.teammateOnly, `${entry.id} must not be teammateOnly`)
    assert.ok(pr173BuildAgents[entry.id], `${entry.id} must be written into nextBuildSelection`)
    assert.equal(pr173BuildAgents[entry.id].wEngineId, entry.wEngineKey, `${entry.id} W-Engine resolved`)
    assert.ok(pr173History[entry.id], `${entry.id} must also be written into accountSnapshotImportState history`)
    const expectedLoadoutId = snapshotLoadoutId("default", entry.id)
    assert.equal(pr173BuildAgents[entry.id].selectedLoadoutId, expectedLoadoutId, `${entry.id} selectedLoadoutId must point to auto-generated snapshot loadout`)
    const loadout = pr173Plan.nextStore.driveDiscLoadouts.find(l => l.id === expectedLoadoutId)
    assert.ok(loadout, `${entry.id} auto-generated driveDiscLoadouts entry must exist`)
    assert.equal(Object.keys(loadout.driveDiscIdsBySlot).length, 6, `${entry.id} loadout must bind all 6 slots`)
    for (const slot of [1, 2, 3, 4, 5, 6]) {
      const slotKey = String(slot)
      const discId = pr173BuildAgents[entry.id].manualDriveDiscIdsBySlot?.[slotKey]
      assert.ok(discId, `${entry.id} slot ${slot} disc id must be bound in manualDriveDiscIdsBySlot`)
      assert.equal(loadout.driveDiscIdsBySlot[slotKey], discId, `${entry.id} slot ${slot} loadout binding must match manualDriveDiscIdsBySlot`)
      const disc = pr173Plan.nextStore.driveDiscs.find(d => d.id === discId)
      assert.ok(disc, `${entry.id} equipped slot ${slot} disc must exist`)
      assert.equal(disc.partition, slot, `${entry.id} slot ${slot} partition must match`)
      assert.equal(disc.equippedBy, entry.id, `${entry.id} slot ${slot} disc must belong to ${entry.id}`)
      const expectedSetKey = slot <= 4 ? entry.setKey : entry.twoPieceKey
      assert.equal(disc.setId, expectedSetKey, `${entry.id} slot ${slot} drive disc set resolved`)
    }
  }
  assert.equal(pr173BuildAgents.rina.potentialLevel, 5, "Rina potentialLevel must be 5")
  assert.deepEqual(pr173BuildAgents.lucy.skillLevels, { basic: 16, dodge: 16, assist: 16, special: 16, chain: 16 }, "Lucy M6 base 12 skills must boost to 16")
  assert.equal(pr173BuildAgents.pan_yinhu.coreSkillLevel, "D", "Pan Yinhu coreSkill D must be preserved")

  const pr173Export = createAccountSnapshotExport({
    store: pr173Plan.nextStore,
    buildSelection: pr173Plan.nextBuildSelection,
    catalog,
    ownerId: "default",
    exportedAt: "2026-12-25T12:05:00.000Z",
  })
  assert.equal(pr173Export.skillLevelMode, "effective")
  assert.equal(pr173Export.agents.length, 13, "must export exactly 13 agents without duplicates")
  assert.equal(new Set(pr173Export.agents.map(a => a.agentId)).size, 13, "exported agentIds must be unique")
  assert.equal(pr173Export.driveDiscs.length, 78, "must export all 78 drive discs without duplicates")
  assert.equal(new Set(pr173Export.driveDiscs.map(d => d.id)).size, 78, "exported disc ids must be unique")
  const exportedDiscsById = new Map(pr173Export.driveDiscs.map(d => [d.id, d]))
  for (const disc of pr173Export.driveDiscs) {
    assert.equal(typeof disc.equipmentId, "number", `exported equipmentId must be numeric: ${disc.equipmentId}`)
  }
  const seenExportedRefs = new Set()
  for (const agent of pr173Export.agents) {
    assert.equal(typeof agent.agentId, "number", `exported agentId must be numeric: ${agent.agentId}`)
    assert.equal(typeof agent.equipped?.wEngine?.wEngineId, "number", `exported wEngineId must be numeric for agent ${agent.agentId}`)
    const refs = agent.equipped?.driveDiscRefs ?? {}
    assert.deepEqual(Object.keys(refs).sort(), ["1", "2", "3", "4", "5", "6"], `exported agent ${agent.agentId} must carry complete 6-slot driveDiscRefs`)
    for (const [slotKey, refId] of Object.entries(refs)) {
      assert.ok(!seenExportedRefs.has(refId), `exported disc ref ${refId} must not be duplicated across agents`)
      seenExportedRefs.add(refId)
      const exportedDisc = exportedDiscsById.get(refId)
      assert.ok(exportedDisc, `exported ref ${refId} must exist in exported driveDiscs`)
      assert.equal(String(exportedDisc.slot), slotKey, `exported ref ${refId} slot must match key ${slotKey}`)
    }
  }
  assert.equal(seenExportedRefs.size, 78, "all 78 exported discs must be referenced exactly once")
  const exportedRina = pr173Export.agents.find(a => a.agentId === 1211)
  assert.equal(exportedRina.potential, 5, "exported Rina must keep potential 5")
  const exportedLucy = pr173Export.agents.find(a => a.agentId === 1151)
  assert.deepEqual(exportedLucy.skills, { basic: 16, dodge: 16, assist: 16, special: 16, chain: 16 }, "exported Lucy must carry effective level 16 skills")
  const exportedPan = pr173Export.agents.find(a => a.agentId === 1421)
  assert.equal(exportedPan.coreSkill, "D", "exported Pan Yinhu must keep coreSkill D")

  const pr173ReimportPlan = buildAccountSnapshotImportPlan({
    store: createEmptyInventoryStore(),
    buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
    legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
    ownerId: "default",
    input: pr173Export,
    catalog,
    importedAt: "2026-12-25T12:10:00.000Z",
    importId: "pr173-reimport-1",
  })
  assert.deepEqual(pr173ReimportPlan.preview.warnings, [], `PR #173 re-import must produce 0 warnings, got: ${JSON.stringify(pr173ReimportPlan.preview.warnings)}`)
  assert.deepEqual(pr173ReimportPlan.preview.skippedAgents, [])
  assert.equal(pr173ReimportPlan.nextStore.driveDiscs.length, 78, "re-import must preserve all 78 drive discs")
  const reimportedAgents = pr173ReimportPlan.nextBuildSelection.byOwner.default.byAgent
  assert.equal(Object.keys(reimportedAgents).length, 13)
  for (const entry of pr173Agents) {
    assert.deepEqual(
      Object.keys(reimportedAgents[entry.id].manualDriveDiscIdsBySlot ?? {}).sort(),
      ["1", "2", "3", "4", "5", "6"],
      `re-imported ${entry.id} must retain all 6 slots`,
    )
    const reimportedLoadout = pr173ReimportPlan.nextStore.driveDiscLoadouts.find(l => l.id === snapshotLoadoutId("default", entry.id))
    assert.ok(reimportedLoadout, `re-imported ${entry.id} loadout must exist`)
    assert.equal(Object.keys(reimportedLoadout.driveDiscIdsBySlot).length, 6, `re-imported ${entry.id} loadout must bind all 6 slots`)
  }
  assert.equal(reimportedAgents.rina.potentialLevel, 5, "re-imported Rina potentialLevel must remain 5")
  assert.deepEqual(reimportedAgents.lucy.skillLevels, { basic: 16, dodge: 16, assist: 16, special: 16, chain: 16 }, "re-imported Lucy skills must stay 16 without double-boosting")
  assert.equal(reimportedAgents.pan_yinhu.coreSkillLevel, "D", "re-imported Pan Yinhu coreSkillLevel must stay D")

  // Negative assertion: sharing the same disc across two PR #173 agents' driveDiscRefs must be rejected
  const duplicateRefPayload = {
    ...pr173Payload,
    agents: [
      {
        agentId: 1031,
        equipped: { driveDiscRefs: { "1": "pr173-disc-nicole-1" } },
      },
      {
        agentId: 1131,
        equipped: { driveDiscRefs: { "1": "pr173-disc-nicole-1" } },
      },
    ],
  }
  assert.throws(
    () => buildAccountSnapshotImportPlan({
      store: createEmptyInventoryStore(),
      buildSelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
      legacySelection: { version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "nicole", byAgent: {} } } },
      ownerId: "default",
      input: duplicateRefPayload,
      catalog,
      importedAt: "2026-12-25T12:15:00.000Z",
      importId: "pr173-dup-ref-reject",
    }),
    /同时被角色/,
    "cross-agent duplicate driveDiscRefs must be rejected",
  )
}

console.log(`account-snapshot-import.test.js: all assertions passed (2000-disc reconcile: ${perfElapsedMs.toFixed(1)}ms)`)
