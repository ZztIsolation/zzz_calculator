import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { loadCalculatorContext } from "../backend/calculator.js"
import {
  ACCOUNT_SNAPSHOT_FORMAT,
  ACCOUNT_SNAPSHOT_VERSION,
  buildAccountSnapshotImportPlan,
  createAccountSnapshotExport,
  isAccountSnapshotPayload,
  parseAccountSnapshot,
  snapshotLoadoutId,
} from "../core/account-import/index.js"
import {
  buildScannerImportPlan,
  createEmptyInventoryStore,
  createAccount,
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
  mismatchPlan.preview.warnings.some(w => w.includes("手动录入的驱动盘")),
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

console.log(`account-snapshot-import.test.js: all assertions passed (2000-disc reconcile: ${perfElapsedMs.toFixed(1)}ms)`)
