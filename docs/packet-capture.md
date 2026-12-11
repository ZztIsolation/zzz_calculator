# 抓包导入与双模式协同

状态：现行专题规范。核对日期：2026-12-11；基准提交：`d3e0f8cd083133d14e10064c500108e50fecd736`。本次核对覆盖本仓库与配套抓包/助手仓库源码，不代表生产已公开启用抓包入口。

本文档是 PC 端原生抓包导入与双模式（抓包 / OCR）协同的主规范，覆盖三仓职责、暗发布与清单契约、本地协议 v5、写入安全边界、Windows 运行时差异及游戏大版本适配流程。数据字段格式见[导入导出格式](import-format.md)；本地存储与撤销机制见[本地数据](local-data.md)；跨模块不变量见[回归契约](regression-contract.md#本地数据与账号)。

## 三仓职责与调用链路

| 仓库 / 产物 | 职责 | 边界 |
| --- | --- | --- |
| `zzz_calculator`（本仓库） | 前端双模式入口（[GameImportModal.vue](../webapp/src/components/GameImportModal.vue)、[packet-capture.ts](../webapp/src/stores/packet-capture.ts)）、清单模板（[capture-manifest.json](../config/capture-manifest.json)）、数字 ID 映射与两阶段导入事务（[core/account-import/](../core/account-import/index.js)）、工作台队友 Buff 自动联动 | 不在服务端接收用户背包，不直接操作本地网络或驱动 |
| `ZZZ-Scanner.Next`（`ZZZ-Scanner-Helper.exe` 1.4.0+，协议 v5） | 本机 loopback HTTP 令牌签发 + WebSocket 桥接；按 `capture-manifest.json` 下载、校验 SHA-256 并解压受管引擎；通过一次性 UAC 提权拉起抓包引擎、转发状态与快照、保证与 OCR 扫描互斥及退出清理 | 仅允许 HTTPS 下载远程清单/包（本地开发允许 loopback HTTP）；所有文件限定在受管数据目录内 |
| `zzz_packet_capture_0delay`（`zzz-capture-engine.exe`） | 基于 Windows 原生 PktMon 被动监听登录期 UDP 20501 游戏协议流量，按版本协议解码全账号驱动盘、音擎与代理人，输出 `zzz-calculator-account-snapshot` v1 JSON | 不读取游戏进程内存、不挂钩、不注入 DLL；退出时必须停止 PktMon 会话、不遗留后台捕获 |

调用链路：`网页发起抓包` → `Helper 1.4 校验 capture-manifest.json 与本地引擎完整性` → `UAC 提权启动 zzz-capture-engine.exe` → `引擎实时上报 waiting_login / capturing / packetCount` → `玩家进街区或退回登录页重进` → `引擎输出 account-snapshot v1 并干净退出` → `Helper 转发快照与摘要` → `前端展示差异预览并经两阶段事务写入 IndexedDB / localStorage`。

## 暗发布开关、清单与分发契约

- **前端暗发布开关**：[backend/server.js](../backend/server.js) 通过环境变量 `PACKET_CAPTURE_UI_ENABLED=true|1` 向 `/api/app-config` 暴露 `packetCaptureUiEnabled`（缺省为 `false`）；[scripts/build-pages.js](../scripts/build-pages.js) 同步将该标志写入 `static/app-config.json`。关闭时保持既有单模式 OCR 扫描抽屉，不渲染双模式弹窗与抓包横幅。
- **清单格式**：[config/capture-manifest.json](../config/capture-manifest.json) 固定 `schemaVersion: 1`，定义 `launcherMinVersion`（当前要求 `1.4.0`）、`engineVersion`、`supportedGameVersion`、`status`（`ready` / `updating` / `disabled`）、`statusMessage`、`support`（`os: "windows"`、`architectures`、`minWindowsBuild: 19041`）、`package`（含 `packageUrls`、`sha256`、`size`、`expandedSize`、`entry: "zzz-capture-engine.exe"`）、可选协议热更文件 `datamine` 与 `nap`（统一校验 SHA-256 并同步以 `--datamine` / `--nap` 传入引擎，避免仅更新 `datamine.json` 而 `nap.json` XOR 表不同步），以及可选 `ports`（1–8 个合法 UDP 端口列表，默认 `20501`）。
- **发布顺序门禁**：[tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 强制校验：当 `capture-manifest.json` 处于 `"status": "ready"` 时，`config/helper-manifest.json` 的 `version` 必须 `>= capture-manifest.json` 的 `launcherMinVersion`，防止未发布 Helper 1.4.0 前误开放抓包导致旧版助手陷入升级死循环。
- **构建校验与静态分发**：[scripts/build-pages.js](../scripts/build-pages.js) 与 [vite.config.ts](../webapp/vite.config.ts) 打包时校验并复制 `capture-manifest.json` 至 `dist/pages/downloads/zzz-scanner/capture-manifest.json`；`status: "ready"` 时必须提供非空 `package.packageUrls`。生产 [zzz-calculator.conf](../deploy/nginx/zzz-calculator.conf) 对 `/downloads/zzz-scanner/capture-manifest.json` 设置 `no-cache, no-store, must-revalidate` 并指向下载源目录 `/srv/zzz-download-origin`，压缩包本体沿用 `/downloads/` 长缓存。
- **默认主推与降级表现**：即使开启 `PACKET_CAPTURE_UI_ENABLED`，空仓库与双模式弹窗仍默认保留 OCR 为保底主推；当清单为 `updating` 或 `disabled` 时，前端必须阻止启动抓包、展示原因并一键引导切回屏幕扫描（OCR）。

## 本地协议 v5、互斥与事务安全边界

- **协议协商**：[scanner-bridge.js](../webapp/src/runtime/scanner-bridge.js) 通过握手能力字段识别 Helper 1.4.0（协议 v5，`capabilities` 含 `packet-capture`）；旧版 Helper 仅保留 OCR 并提示按需升级。
- **双模式互斥与多标签页隔离**：[game-import-coordination.ts](../webapp/src/runtime/game-import-coordination.ts) 保证同一时刻 OCR 扫描与抓包监听不可并行，任一侧进行中时禁用另一侧启动按钮；[packet-capture.ts](../webapp/src/stores/packet-capture.ts) 通过 `localStorage` 租约与 `sessionStorage` 标签页 ID 隔离跨标签页 WebSocket 广播，非发起标签页自动忽略他人抓包预览与自动入库事件并禁用重复启动。
- **账号锁定与防串号**：开始抓包时冻结目标 `targetOwnerId`；若玩家在等待或预览期间切换了计算器账号，确认写入必须被阻止（`CURRENT_OWNER_MISMATCH`），目标账号被删时阻止写入（`TARGET_OWNER_MISSING`）。若快照携带的 `account.uid` 与当前账号已有 Enka 绑定或历史抓包 UID 不一致，预览必须展示醒目告警；若仓库存在多个账号且本次抓包未携带游戏 UID，预览也必须展示人工核对目标账号提醒。
- **完整度与丢包防误删**：抓包引擎在三类背包加载完成后保留 400ms 尾窗以防拆分响应截断，并在 `status.json` 透传 `integrity`（`complete`、`settledByTimeout`、`missedPackets`、`kcpGapsSkipped`、`kcpBacklogOverflows`、`missingCategories`）。一旦检测到超时兜底、系统缓冲区丢包或 KCP 缺口跳过，前端与实时同步强制锁定为「保留旧盘，只补新盘」（禁用破坏性覆盖删除）并引导重新抓包。
- **卸光驱动盘清理**：若完整快照（显式 `driveDiscRefs: {}` 或抓包省略空 `equipped`）表明角色已卸光全部驱动盘，[plan-import.js](../core/account-import/plan-import.js) 必须清理原盘 `equippedBy`、删除陈旧的 `snapshot-loadout:<ownerId>:<agentId>` 预设并解除失效选中（不干扰用户自定义预设）。
- **幂等收据与防倒灌**：[drive-disc-import-transaction.ts](../webapp/src/runtime/drive-disc-import-transaction.ts) 按 `(captureTaskId, snapshotSeq)` 记录 `captureReceipts` 与 `snapshotSha256`；同收据同摘要重复提交幂等跳过，同收据不同摘要必须拦截（`CAPTURE_RECEIPT_DIGEST_MISMATCH`）。覆盖模式（「与游戏背包保持一致」）下，[plan-import.js](../core/account-import/plan-import.js) 拒绝空驱动盘快照清空库存（`PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED`），并按 `packetCaptureWatermark` 拒绝早于已入库抓包时间的旧快照覆盖（`PACKET_CAPTURE_STALE_SNAPSHOT`）。
- **来源标记与范围选择**：抓包驱动盘写入 `provenance.accountSnapshot`（`sourceKind: "packet-capture"`、`instanceUid`），列表展示游戏实例序号 `#<uid>` 与「抓包」标签。预览支持实时切换「驱动盘 + 音擎与角色 / 仅驱动盘」与「保留旧盘，只补新盘 / 与游戏背包保持一致」；「仅驱动盘」模式不得覆盖角色配置或清空既有队友历史。

## 队友联动与账号快照导出闭环

- **角色映射范围**：[map-snapshot.js](../core/account-import/map-snapshot.js) 先匹配可见主 C 目录（`displayAgents`），未命中时继续匹配可见队友 Buff 目录（`displayTeammateCombatBuffGroups` + `resolveTeammateByGameId`）并标为 `teammateOnly: true`。两类角色都写入按账号隔离的 `accountSnapshotImportState.byOwner[ownerId].history.byAgent` 及驱动盘配装（`snapshot-loadout:<ownerId>:<agentId>`），但 `teammateOnly` 角色不得写入 `buildSelection.byAgent`。
- **与 Enka 共存规则**：[enka-teammate-sources.ts](../webapp/src/runtime/enka-teammate-sources.ts) 通过 `mergeTeammateImportHistories()` 合并 Enka 与账号快照历史：`completeness: "full"` 优先于 `partial`，同级别按最新 `lastImportedAt` 取新。未绑定 Enka UID 时，账号快照/抓包队友记录仍可在工作台自动同步影画、核心技、关键技能等级、队友团队音擎精炼与四件套效果；用户手动修改始终优先并支持「恢复导入」。
- **A 类队友往返导出**：[export-snapshot.js](../core/account-import/export-snapshot.js) 导出当前账号全量驱动盘、已配置主 C，以及合并历史中完整（`full`）且属于当前可见目录的队友（A 类队友），优先保障主 C 的驱动盘引用不冲突；既未建模也未进队友目录的 B 类角色不落库、不透传导出。
- **队友映射守护**：[tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 自动校验 `data/combat_buffs.json` 中全部可见队友均在 `data/enka_zzz_mapping.json` 或 [teammate-identities.js](../core/enka-import/teammate-identities.js) 具备游戏数字 ID（当前 34 位可见队友已 100% 覆盖，含 `1621 -> roxy` 洛克茜；若未来新增未上线测试角色暂无 ID，须显式登记白名单）。导入阶段若遇到未映射角色仍安全跳过且不阻断整包导入。

## Windows 运行时差异与已知排障约束

- **Win10 与 Win11 PktMon 双路径**：
  - Win10（Build ≥ 19041）：`PktMonApi.dll` 缺少 RealTime 导出时自动走 Legacy ETW 会话（`pktmon.exe` 控制面 + ETW 消费）。
  - Win11（含 26H2）：`PktMonApi.dll` 导出完整 `PacketMonitor*` RealTime API，引擎直接走原生 RealTime 会话；必须显式枚举并挂载网卡数据源（`PacketMonitorEnumDataSources` + `PacketMonitorAddSingleDataSourceToSession`）、配置双向 UDP 端口约束（`Port1` 与 `Port2`）并支持 Wi-Fi（`PKTMON_PAYLOAD_WIFI` 802.11 + QoS + SNAP）载荷解码，否则会静默 0 包超时。
- **进程、IPv4 分片与安全软件边界**：正常完成、用户取消或异常退出后，必须确认无残留 `zzz-capture-engine.exe` 且系统 `pktmon status` 为未运行状态；若用户取消时提权进程超过宽限窗口尚未完全退出，Helper 保留进程跟踪并在退出前拒绝并发重入（`capture_engine_stopping`），避免触发 `PKTMON_BUSY`。PktMon 管道内置有界 IPv4 UDP 分片重组（应对 PPPoE/VPN MTU 分片）；若安全软件（Defender/360/火绒）拦截启动（Win32 225/5/1260），Helper 明确上报 `capture_engine_blocked_by_av` 并引导白名单放行或一键切回 OCR。
- **网络环境与冷启动**：部分游戏加速器或代理 TUN 模式可能遮蔽 UDP 登录流量，超时提示须引导用户确认退回登录页重进或临时切回 OCR。Helper 1.4.0 在无桌面运行库的干净 Windows 上拉起 self-contained OCR 子进程时，冷启动 WebSocket 握手预算为 45 秒。

## 游戏大版本适配与紧急降级流程

当游戏大版本更新导致协议字段或 XOR seed 变化时，必须按以下顺序操作：

1. **立即降级**：将公开下载源的 `capture-manifest.json` 切为 `"status": "updating"` 并写明提示，网页自动阻止抓包并引导玩家切回 OCR，避免错误解码入库。
2. **协议适配**：在 `zzz_packet_capture_0delay` 按其 `docs/game-version-bump.md` 完成抓包采样、census、datamine 更新、golden 测试与 release 构建，校验 `zzz-capture-engine.exe` 无额外运行库依赖。
3. **打包校验**：生成新版 `zzz-capture-engine-<ver>-win-x64.zip`（含 `THIRD_PARTY_NOTICES.md` 与 `licenses/`），计算 SHA-256、压缩与展开体积，更新下载源的 `capture-manifest.json`（`supportedGameVersion`、`engineVersion`、`package`）。
4. **双系统真机验收**：在 Win10 与干净 Win11 环境下验证原生引擎直测、网页全流程（下载校验 → UAC → 街区挂机引导 → 退回登录页捕获 → 预览切换 → 导入与队友联动 → 一键撤销 → `pktmon status` 无残留）后再将线上清单切回 `"status": "ready"`。

## 验收入口

- 核心映射与快照导入导出：`node --test tests/game-id-mapping.test.js tests/account-snapshot-import.test.js tests/drive-disc-import-transaction.test.js tests/scanner-bridge.test.js`
- 前端桥接、状态机、事务、错误映射与队友同步：`webapp/src/runtime/scanner-bridge.test.ts`、`webapp/src/runtime/scanner-errors.test.ts`、`webapp/src/runtime/account-snapshot-import-transaction.test.ts`、`webapp/src/stores/packet-capture.test.ts`、`webapp/src/utils/enkaTeammates.test.ts`、`webapp/src/utils/driveDiscProvenance.test.ts`
- 弹窗与组件：`webapp/src/components/GameImportModal.test.ts`、`webapp/src/components/AccountSnapshotImportPanel.test.ts`、`webapp/src/components/BuffPickerModal.test.ts`
- 浏览器与构建验证：`webapp/e2e/account-snapshot-import.e2e.ts`、`webapp/e2e/layout.e2e.ts`、`node tests/server-production.test.js`、`npm run build:pages`
