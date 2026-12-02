# 抓包导入完整性与速度实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让抓包完整快照不会覆盖更新的库存，并把覆盖模式的盘匹配从重复全表扫描改为索引查找。

**Architecture:** 在 `core/inventory-model.js` 的抓包覆盖规划入口按账号和导出时间拒绝过期快照，并只对抓包覆盖模式使用计算器原生来源 ID 索引。保留现有 `drive-disc-import-transaction` 两阶段日志、基线校验、回滚和恢复逻辑。

**Tech Stack:** Node.js 原生测试、现有库存模型、现有浏览器 IndexedDB 事务模块。

**Spec:** `docs/superpowers/specs/2026-11-23-drive-capture-integrity-speed-design.md`

## Global Constraints

- 向导仅接入自动同步、结果状态及覆盖说明，继续使用显式启动和停止。
- 只改 `codex/drive-capture-integrity-speed` 工作树。
- 覆盖只作用于冻结的目标账号，空或无效快照继续拒绝。
- 保留现有事务回滚和配装引用清理。

## Review Focus

- 同一账号的新快照入库后，旧快照重新预览必须被拒绝。由任务 1 覆盖。
- 不同账号的最新快照不能触发过期拒绝。由任务 1 的隔离断言覆盖。
- 两张内容相同但 ID 不同的盘仍必须保持两条记录。由任务 2 的既有回归覆盖。
- 事务中断后恢复仍要按照 prepared journal 选择完成或回滚。由任务 3 运行现有事务套件覆盖。
- 2,000 张盘的覆盖规划和提交结果要保持盘数、属性和配装引用一致。由任务 3 的合成基准覆盖。

### Task 1: Reject stale capture snapshots

**Files:**
- Modify: `core/inventory-model.js: around buildScannerImportPlan`
- Test: `tests/drive-capture.test.js`

- [x] **Step 1: Write the failing test**

  Add a test that imports a newer native capture, then attempts to plan an older capture for the same owner and source account. Assert the plan throws an expiry error.

- [x] **Step 2: Run test to verify it fails**

  Run `npm.cmd run test:drive-capture`. The new test failed because the old snapshot was accepted.

- [x] **Step 3: Implement the smallest guard**

  Compare `sourceExportedAt` of the incoming validated native capture with the newest capture import for the same local owner and source account. Reject only when the stored timestamp is newer. Leave merge, ordinary native import, and other-owner behavior unchanged.

- [x] **Step 4: Run test to verify it passes**

  Run `npm.cmd run test:drive-capture` and check the capture regressions.

### Task 2: Index native capture matches

**Files:**
- Modify: `core/inventory-model.js: planDriveDiscReconciliation`
- Test: `tests/drive-capture.test.js` existing native identity and overwrite cases

- [x] **Step 1: Preserve behavior assertions**

  Keep assertions for same native ID updates, distinct native IDs, legacy replacement, duplicate history cleanup, and other-owner isolation.

- [x] **Step 2: Implement the indexed lookup**

  Build a map from `calculatorJsonProvenanceKey` to current record IDs once per plan. In calculator export overwrite mode, resolve same-source candidates through that map and exact ID lookup. Skip content and identity scans in that mode because unverified matches are discarded by the existing overwrite rule. Keep existing scans for merge, scanner, and Enka paths.

- [x] **Step 3: Run behavior and benchmark checks**

  Run `npm.cmd run test:drive-capture` and the 2,000-disc synthetic benchmark. Compare the combined planning, commit, and readback time in the same browser.

### Task 3: Verify transaction and recovery boundaries

**Files:**
- Modify: none unless a regression appears
- Test: `tests/drive-disc-import-transaction.test.js`, `webapp/src/runtime/drive-disc-import-transaction.test.ts`, `webapp/src/stores/drive-capture.test.ts`

- [x] **Step 1: Run focused transaction tests**

  Run `npm.cmd run test:drive-disc-import-transaction`, `npm.cmd run test:drive-disc-import`, and the webapp transaction/store tests if the webapp dependencies are available.

- [x] **Step 2: Check recovery invariants**

  Confirm prepared journal recovery, owner revalidation, repeated task refresh, and failed commit behavior remain green. Report browser-level crash recovery as untested if the suite cannot exercise a real tab close.

### Task 4: Full verification and review

**Files:**
- Review: all changed files and worktree diff

- [x] **Step 1: Run full capture and inventory regression tests**

  Run `npm.cmd run test:drive-capture`, `npm.cmd run test:drive-disc-import`, `npm.cmd run test:drive-disc-reconciliation`, and `npm.cmd run test:drive-disc-import-transaction`.

- [x] **Step 2: Run diff checks and inspect scope**

  Run `git diff --check`, inspect `git status --short`, and check the capture panel integration and confirm the exporter and real account data were untouched.

## 验收记录

同一台机器、同一 ego lite 浏览器，每轮从 2,000 张合成盘开始，各增加、更新、移除 100 张，检查结果盘数、物品及保留的配装引用。计时覆盖读取库存、解析 JSON、生成计划、写入 IndexedDB 和回读。原个人版三轮 5,330 / 4,891 / 4,893 毫秒，功能分支 1,290 / 1,059 / 1,115 毫秒。

两个同源标签页各自冻结同一任务并并发提交，回读只有一条导入记录。另在真实 IndexedDB 写入准备阶段日志，随后导航到恢复页，回读为已提交。测试使用合成库存。游戏登录与采集耗时未测量。
