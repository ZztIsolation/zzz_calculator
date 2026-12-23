import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { loadCalculatorContext, normalizeCatalog } from "../backend/calculator.js"
import {
  buildDriveDiscEquipmentId,
  buildGameIdIndex,
  compactGameIdMapping,
  driveDiscSetGameId,
  normalizeUnknownGameSetId,
  parseDriveDiscEquipmentId,
  parsePositiveGameId,
  parseUnknownGameSetId,
  propertyGameId,
  resolveAgentByGameId,
  resolveDriveDiscEquipment,
  resolveDriveDiscSetByGameId,
  resolvePropertyByGameId,
  resolveTeammateByGameId,
  resolveWEngineByGameId,
  agentGameId,
  wEngineGameId,
} from "../core/game-id-mapping.js"
import {
  createDriveDiscExport,
  createEmptyInventoryStore,
  DRIVE_DISC_EXPORT_FORMAT,
  DRIVE_DISC_EXPORT_VERSION,
  migrateDriveDiscSetAliases,
  normalizeDriveDiscImport,
} from "../core/inventory-model.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const enkaMapping = JSON.parse(await readFile(path.join(rootDir, "data", "enka_zzz_mapping.json"), "utf8"))

// 1. Catalog automatically attaches compact gameIdMapping (serializable) and non-enumerable gameIdIndex
assert.ok(catalog.gameIdMapping, "loadCatalog must include compact gameIdMapping")
assert.equal(Object.prototype.propertyIsEnumerable.call(catalog, "gameIdIndex"), false, "gameIdIndex must be non-enumerable")
assert.equal(catalog.gameIdMapping.driveDiscEquipment, undefined, "compact gameIdMapping should omit redundant equipment table")

const serializedCatalog = JSON.parse(JSON.stringify(catalog))
assert.equal(serializedCatalog.gameIdIndex, undefined, "JSON.stringify(catalog) must not emit gameIdIndex")
assert.ok(serializedCatalog.gameIdMapping, "JSON.stringify(catalog) must preserve gameIdMapping for browser/Pages")

const browserNormalized = normalizeCatalog(serializedCatalog)
const index = browserNormalized.gameIdIndex
assert.ok(index, "normalizeCatalog must rebuild gameIdIndex in browser")

// 2. 100% 1:1 bidirectional coverage for all visible agents, W-Engines, and Drive Disc sets
for (const agent of catalog.displayAgents ?? []) {
  const gid = agentGameId(index, agent.id)
  assert.ok(gid != null, `visible agent ${agent.id} must have a numeric gameId`)
  const resolved = resolveAgentByGameId(index, gid)
  assert.equal(resolved?.id, agent.id, `agent gameId ${gid} must reverse-resolve to ${agent.id}`)
}
for (const wEngine of catalog.displayWEngines ?? []) {
  const gid = wEngineGameId(index, wEngine.id)
  assert.ok(gid != null, `visible W-Engine ${wEngine.id} must have a numeric gameId`)
  const resolved = resolveWEngineByGameId(index, gid)
  assert.equal(resolved?.id, wEngine.id, `W-Engine gameId ${gid} must reverse-resolve to ${wEngine.id}`)
}
for (const set of catalog.displayDriveDiscSets ?? []) {
  const gid = driveDiscSetGameId(index, set.id)
  assert.ok(gid != null, `visible Drive Disc set ${set.id} must have a numeric gameId`)
  const resolved = resolveDriveDiscSetByGameId(index, gid)
  assert.equal(resolved?.id, set.id, `Drive Disc set gameId ${gid} must reverse-resolve to ${set.id}`)
}

// 3. Verify 34200 resolves to canonical 荆棘玫瑰 (zzz_wiki_2121)
const roseSet = resolveDriveDiscSetByGameId(index, 34200)
assert.equal(roseSet?.id, "zzz_wiki_2121")
assert.equal(roseSet?.name, "荆棘玫瑰")
assert.equal(driveDiscSetGameId(index, "zzz_wiki_2121"), 34200)

// 4. Verify teammate numeric ID lookup
assert.equal(resolveTeammateByGameId(index, 1031)?.id, "nicole")
assert.equal(agentGameId(index, "nicole"), 1031)
assert.equal(resolveTeammateByGameId(index, 1651)?.id, "kafka")

// 5. Verify equipmentId parsing matches all 576 entries in enka_zzz_mapping.json
for (const [equipmentId, entry] of Object.entries(enkaMapping.driveDiscEquipment)) {
  const resolved = resolveDriveDiscEquipment(index, equipmentId)
  assert.ok(resolved, `equipmentId ${equipmentId} must parse`)
  assert.equal(resolved.known, true)
  assert.equal(resolved.setId, entry.setId)
  assert.equal(resolved.rarity, entry.rarity)
  assert.equal(resolved.maxLevel, entry.maxLevel)
  assert.equal(resolved.levelScale, entry.levelScale)
  assert.equal(
    buildDriveDiscEquipmentId(resolved.setGameId, resolved.rarity, resolved.slot),
    Number(equipmentId),
    `equipmentId ${equipmentId} must round-trip`,
  )
}

// 6. Verify future unknown equipmentId / setGameId graceful fallback & subsequent auto-alignment
assert.equal(parsePositiveGameId("39900"), 39900)
assert.equal(parsePositiveGameId("woodpecker_electro"), null)
assert.equal(parseDriveDiscEquipmentId("39999"), null) // invalid slot 9
assert.equal(parseDriveDiscEquipmentId("39951"), null) // invalid rarity digit 5
const futureEquip = resolveDriveDiscEquipment(index, 39945)
assert.deepEqual(futureEquip, {
  equipmentId: 39945,
  setGameId: 39900,
  slot: 5,
  rarity: "S",
  maxLevel: 15,
  levelScale: 0.2,
  known: false,
  setId: "game-set-39900",
  setName: "套装 #39900",
  canonicalSetName: null,
})
assert.equal(normalizeUnknownGameSetId(39900), "game-set-39900")
assert.equal(parseUnknownGameSetId("game-set-39900"), 39900)
assert.equal(driveDiscSetGameId(index, "game-set-39900"), 39900)

// 7. Property ID bidirectional lookup
assert.equal(resolvePropertyByGameId(index, 20103)?.stat, "critRate")
assert.equal(propertyGameId(index, "critRate"), 20103)
assert.equal(resolvePropertyByGameId(index, 32303)?.stat, "windDmg")
assert.equal(propertyGameId(index, "windDmg"), 32303)
assert.equal(resolvePropertyByGameId(index, 99999), null)

// 8. Native drive disc JSON import supports numeric setId, equipmentId, propertyId, and unknown future setId
const numericImport = normalizeDriveDiscImport({
  format: DRIVE_DISC_EXPORT_FORMAT,
  version: DRIVE_DISC_EXPORT_VERSION,
  exportedAt: "2026-12-06T00:00:00.000Z",
  sourceAccount: { label: "数字ID导入测试" },
  driveDiscs: [
    {
      id: "num-equip-1",
      equipmentId: 34241,
      level: 15,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 7.2 }],
    },
    {
      id: "num-set-2",
      setId: 34400,
      slot: 4,
      rarity: "S",
      level: 15,
      mainStat: { propertyId: 20103, value: 24 },
      subStats: [{ propertyId: 21103, value: 14.4 }],
    },
    {
      id: "num-future-3",
      equipmentId: 39945,
      level: 15,
      mainStat: { propertyId: 12102, value: 30 },
      subStats: [],
    },
  ],
}, { ownerId: "default", gameIdIndex: index })

assert.equal(numericImport.driveDiscs[0].setId, "zzz_wiki_2121")
assert.equal(numericImport.driveDiscs[0].setName, "荆棘玫瑰")
assert.equal(numericImport.driveDiscs[0].partition, 1)
assert.equal(numericImport.driveDiscs[0].rarity, "S")
assert.equal(numericImport.driveDiscs[0].mainStat.stat, "hpFlat")
assert.equal(numericImport.driveDiscs[0].subStats[0].stat, "critRate")

assert.equal(numericImport.driveDiscs[1].setId, "bloodwing_nocturne")
assert.equal(numericImport.driveDiscs[1].setName, "赤翼夜曲")
assert.equal(numericImport.driveDiscs[1].partition, 4)

assert.equal(numericImport.driveDiscs[2].setId, "game-set-39900")
assert.equal(numericImport.driveDiscs[2].gameSetId, 39900)
assert.equal(numericImport.driveDiscs[2].partition, 5)

// Once catalog learns 39900 later, migrateDriveDiscSetAliases upgrades game-set-39900 idempotently
const futureCatalogMapping = compactGameIdMapping({
  ...enkaMapping,
  driveDiscSuits: {
    ...enkaMapping.driveDiscSuits,
    39900: { id: "future_test_set", name: "未来测试套装" },
  },
})
const futureIndex = buildGameIdIndex(futureCatalogMapping)
const storeWithFutureDisc = { ...createEmptyInventoryStore(), driveDiscs: [numericImport.driveDiscs[2]] }
const upgradedStore = migrateDriveDiscSetAliases(storeWithFutureDisc, { gameIdIndex: futureIndex })
assert.notEqual(upgradedStore, storeWithFutureDisc)
assert.equal(upgradedStore.driveDiscs[0].setId, "future_test_set")
assert.equal(upgradedStore.driveDiscs[0].setName, "未来测试套装")
assert.deepEqual(upgradedStore.driveDiscs[0].canonicalSetName, { zhCN: "未来测试套装" })
assert.equal(
  migrateDriveDiscSetAliases(upgradedStore, { gameIdIndex: futureIndex }),
  upgradedStore,
  "upgraded game-set-* migration must be strictly idempotent",
)

// 9. Native drive disc export attaches optional gameSetId without breaking v1 structure
const exported = createDriveDiscExport(
  { ...createEmptyInventoryStore(), driveDiscs: [numericImport.driveDiscs[0]] },
  { gameIdIndex: index, exportedAt: "2026-12-06T01:00:00.000Z" },
)
assert.equal(exported.format, DRIVE_DISC_EXPORT_FORMAT)
assert.equal(exported.version, DRIVE_DISC_EXPORT_VERSION)
assert.equal(exported.driveDiscs[0].setId, "zzz_wiki_2121")
assert.equal(exported.driveDiscs[0].gameSetId, 34200)

// 10. 3.4 newly cataloged W-Engines: Candlelit Scheme (13022) & Requiem Araneae (14165)
const candlelitMapping = resolveWEngineByGameId(index, 13022)
assert.equal(candlelitMapping?.id, "zzz_wiki_2291")
assert.equal(candlelitMapping?.name, "烛光诡计")
assert.equal(candlelitMapping?.gameId, 13022)
assert.equal(wEngineGameId(index, "zzz_wiki_2291"), 13022)
const requiemMapping = resolveWEngineByGameId(index, 14165)
assert.equal(requiemMapping?.id, "zzz_wiki_14165")
assert.equal(requiemMapping?.name, "蛛蜕遗歌")
assert.equal(requiemMapping?.gameId, 14165)
assert.equal(wEngineGameId(index, "zzz_wiki_14165"), 14165)

console.log("game-id-mapping.test.js: all assertions passed")
