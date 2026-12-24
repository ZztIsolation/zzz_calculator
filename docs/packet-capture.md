# 抓包导入与双模式协同

状态：现行专题规范。核对日期：2026-12-17；基准提交：`a025ad62de2d38dc3d4e2d58e8719f87defa1406`。

本文档是 PC 端原生抓包导入与双模式（抓包 / OCR）协同的主规范，覆盖三仓职责、暗发布与清单契约、本地协议 v5、写入安全边界、Windows 运行时差异及游戏大版本适配流程。数据字段格式见[导入导出格式](import-format.md)；本地存储与撤销机制见[本地数据](local-data.md)；跨模块不变量见[回归契约](regression-contract.md#本地数据与账号)。

## 三仓职责与调用链路

| 仓库 / 产物 | 职责 | 边界 |
| --- | --- | --- |
| `zzz_calculator`（本仓库） | 前端双模式入口（全局挂载于 [App.vue](../webapp/src/App.vue) 的 [GameImportModal.vue](../webapp/src/components/GameImportModal.vue) 与状态机 [packet-capture.ts](../webapp/src/stores/packet-capture.ts)）、清单模板与共用校验（[capture-manifest.json](../config/capture-manifest.json)、[validate-capture-manifest.js](../scripts/validate-capture-manifest.js)）、数字 ID 映射与两阶段导入事务（[core/account-import/](../core/account-import/index.js)）、工作台队友 Buff 自动联动 | 不在服务端接收用户背包，不直接操作本地网络或驱动 |
| `ZZZ-Scanner.Next`（`ZZZ-Scanner-Helper.exe` 1.4.0+，协议 v5） | 本机 loopback HTTP 令牌签发 + WebSocket 桥接；按 `capture-manifest.json` 下载、校验 SHA-256 并解压受管引擎；通过一次性 UAC 提权拉起抓包引擎、转发状态与快照、保证与 OCR 扫描互斥及退出清理 | 仅允许 HTTPS 下载远程清单/包（本地开发允许 loopback HTTP）；所有文件限定在受管数据目录内 |
| `zzz_packet_capture_0delay`（`zzz-capture-engine.exe`） | 基于 Windows 原生 PktMon 被动监听登录期 UDP 20501 游戏协议流量，按版本协议解码全账号驱动盘、音擎与代理人，输出 `zzz-calculator-account-snapshot` v1 JSON | 不读取游戏进程内存、不挂钩、不注入 DLL；退出时必须停止 PktMon 会话、不遗留后台捕获 |

调用链路：`网页发起抓包` → `Helper 1.4 校验 capture-manifest.json 与本地引擎完整性` → `UAC 提权启动 zzz-capture-engine.exe` → `引擎实时上报 waiting_login / capturing / packetCount` → `玩家进街区或退回登录页重进` → `引擎输出 account-snapshot v1 并干净退出` → `Helper 转发快照与摘要` → `前端展示差异预览并经两阶段事务写入 IndexedDB / localStorage`。

## 暗发布开关、清单与分发契约

- **前端运行开关**：[backend/server.js](../backend/server.js)、[scripts/build-pages.js](../scripts/build-pages.js) 与 [webapp/src/runtime/app-config.ts](../webapp/src/runtime/app-config.ts) 统一通过 `envFlag("PACKET_CAPTURE_UI_ENABLED") ?? true` 默认开启 `packetCaptureUiEnabled: true`；显式设置 `PACKET_CAPTURE_UI_ENABLED=false` 时回退为旧版单模式 OCR 扫描抽屉，隐藏双模式弹窗与抓包卡片。展柜页（`/import`）明确说明公开展柜仅能读取主页展示角色及所穿驱动盘，并通过 `/discs?open=import` 引导前往驱动盘仓库自动唤起同一双模式弹窗（仅打开界面、消费一次 URL 参数，不自动启动扫描或抓包）。
- **清单格式**：[config/capture-manifest.json](../config/capture-manifest.json) 固定 `schemaVersion: 1`，定义 `launcherMinVersion`（当前要求 `1.4.0`）、`engineVersion`、`supportedGameVersion`、`status`（`ready` / `updating` / `disabled`）、`statusMessage`、`support`（`os: "windows"`、`architectures`、`minWindowsBuild: 19041`）、`package`（含 `packageUrls`、`sha256`、`size`、`expandedSize`、`entry: "zzz-capture-engine.exe"`）、可选协议热更文件 `datamine` 与 `nap`（统一校验 SHA-256 并同步以 `--datamine` / `--nap` 传入引擎，避免仅更新 `datamine.json` 而 `nap.json` XOR 表不同步），以及可选 `ports`（1–8 个合法 UDP 端口列表，默认 `20501`）。
- **发布顺序与清单强校验门禁**：[validate-capture-manifest.js](../scripts/validate-capture-manifest.js) 统一校验 schemaVersion、launcherMinVersion、status、Windows x64 + minWindowsBuild、1–8 个去重合法 UDP 端口、HTTPS 下载地址（开发态可显式放行 loopback）、64 位 hex SHA-256、正整数体积与 `.exe` 入口，并由 [scripts/build-pages.js](../scripts/build-pages.js)、[vite.config.ts](../webapp/vite.config.ts) 与 [tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 共同执行；当 `capture-manifest.json` 处于 `"status": "ready"` 时，强校验 `config/helper-manifest.json` 的 `version >= launcherMinVersion`，防止未发布 Helper 1.4.0 前误开放抓包导致旧版助手陷入升级死循环。
- **清单单一事实源与构建分发**：前端下载链接、最新官方助手版本与最低兼容版本统一由 [helper-manifest.ts](../webapp/src/runtime/helper-manifest.ts) 从 `config/helper-manifest.json`、`config/capture-manifest.json`、`config/scanner-manifest.json` 派生构建基线，并在弹窗与设置页打开时动态刷新 `/downloads/zzz-scanner/helper-manifest.json`（只采纳不低于构建基线的合法 HTTPS/loopback 清单，防陈旧缓存倒退），严禁在前端业务代码中硬编码带版本号的 `ZZZ-Scanner-Helper.exe` 下载链接（由 [repository-integrity.test.js](../tests/repository-integrity.test.js) 强制守卫）。[scripts/build-pages.js](../scripts/build-pages.js) 与 [vite.config.ts](../webapp/vite.config.ts) 打包时共同校验并复制全部三份清单（`manifest.json`、`helper-manifest.json`、`capture-manifest.json`）至 `dist/pages/downloads/zzz-scanner/`；生产 [zzz-calculator.conf](../deploy/nginx/zzz-calculator.conf) 对三份清单统一设置 `no-cache, no-store, must-revalidate` 并指向 `/srv/zzz-download-origin`，[deploy-production.yml](../.github/workflows/deploy-production.yml) 与 [rollback-production.yml](../.github/workflows/rollback-production.yml) 部署/回滚前后同步校验三份公开清单哈希不变。
- **默认模式与降级表现**：开启 `PACKET_CAPTURE_UI_ENABLED` 后，空仓库双卡片与双模式「从游戏导入」弹窗默认优先展示「抓包读取」（位于首位，去除冗余营销标），「屏幕扫描 (OCR)」位于第二位作为免权限/云游戏/版本适配期保底方案；若当前已有活跃 OCR 扫描或待确认结果，再次打开弹窗仍优先回到 OCR 页签。未连接助手时按本机连接历史分流：首次用户优先展示温和的「下载扫描助手（主按钮） / 已安装，启动并连接」卡片，点击下载后自动开启 3 秒轮询并在安装运行后自动接上；曾连过助手的老用户打开即自动唤起 `zzz-scanner://` 并后台轮询；浏览器权限拒绝、403 来源拒绝或 WebSocket 阻断等确定性故障直接走紧凑错误卡，不套黄框、不盲目推下载。弹窗合并顶部重复助手状态栏、去除抓包三步卡与 OCR 四步进度条、保留抓包 PktMon 原理说明条；「旧盘处理」后置到差异预览中结合真实删除数与可展开完整删除清单决策；抓包超时引导改用 OCR 时先停止抓包再切换页签避免互斥死循环；错误代码、诊断编号与数据包计数统一折叠收进诊断详情。当清单为 `updating` 或 `disabled` 或非 Windows 系统时，空仓库自动将 OCR 卡片升为主按钮，弹窗内阻止启动抓包、展示原因并引导切回屏幕扫描（OCR）。
- **助手自升级隔离与事务确认**：抓包页与设置页的助手自升级复用 [helper-update-session.ts](../webapp/src/runtime/helper-update-session.ts) 的统一自检与事务确认流程（重连后必须先 `getDiagnostics()` 自检再 `confirmHelperUpdate(transactionId)`，防止 Helper 90 秒超时自动回滚）；升级进度优先于普通断连态以避免重启断连瞬间闪回未连接卡片，且不写入 OCR 准备态以避免误报「屏幕扫描正在进行中」；若当前连接存在在途的 OCR 准备（`ensure_scanner`）且未启动实际扫描，发起抓包升级前先取消准备并重连干净 WebSocket 会话以避免被 Helper 单线程会话循环阻塞；升级进行期间关闭弹窗不切断连接并提示后台更新。

## 本地协议 v5、互斥与事务安全边界

- **协议协商**：[scanner-bridge.js](../webapp/src/runtime/scanner-bridge.js) 通过握手能力字段识别 Helper 1.4.0（协议 v5，`capabilities` 含 `packet-capture`）；旧版 Helper 仅保留 OCR 并提示按需升级。
- **双模式互斥与多标签页隔离**：[game-import-coordination.ts](../webapp/src/runtime/game-import-coordination.ts) 保证同一时刻 OCR 扫描与抓包监听不可并行，任一侧进行中时禁用另一侧启动按钮；[packet-capture.ts](../webapp/src/stores/packet-capture.ts) 通过 `localStorage` 租约与 `sessionStorage` 标签页 ID 隔离跨标签页 WebSocket 广播，非发起标签页自动忽略他人抓包预览与自动入库事件并禁用重复启动。
- **账号锁定与多账号选择**：[GameImportModal.vue](../webapp/src/components/GameImportModal.vue) 提升挂载至 [App.vue](../webapp/src/App.vue)（位于 `<KeepAlive>` 与按账号重挂载的路由视图之外），确保在 `/discs` 切换目标账号时不会卸载弹窗或丢失完成态摘要。开始抓包前若本地存在多个账号，可在配置页通过目标账号下拉框（带各账号现有驱动盘数）选择导入账号并在开抓时同步切换；监听期间若在弹窗外意外切换计算器账号，确认写入必须被阻止（`CURRENT_OWNER_MISMATCH`），目标账号被删时保留已抓取快照并清空目标，停在预览页让用户重新选择。即使只剩一个账号，也不能自动改投。确认切号、重算范围或重新选择期间从库存确认目标已删除时，刷新可选名单并保留抓取数据，用户可直接重选。在差异预览态同样提供多账号下拉选择框，切换目标账号实时重算驱动盘/角色差异与 `uidMismatch` 告警（重算受阻时保留预览态并内联展示错误，不踢出预览），并在点击「确认导入」时自动切换当前账号后安全写入。若快照携带的 `account.uid` 与目标账号已有 Enka 绑定或历史抓包 UID 不一致，预览展示醒目告警。

- **覆盖范围确认**：删除明细从本次事务变更前后的实际盘记录生成。需要切号时，保留原预览的导入编号和时间，用新库存重建计划。核对受影响的盘、套装引用、角色配置和账号告警。对象、内容或引用改变时展示新预览并等用户确认。无关账号变化、仅盘序或对象键顺序改变时一次确认即可。写入锁内的账号、预览及事务校验继续生效。
- **完整度与丢包防误删**：抓包引擎在三类背包加载完成后保留 400ms 尾窗以防拆分响应截断，并在 `status.json` 透传 `integrity`（`complete`、`settledByTimeout`、`missedPackets`、`kcpGapsSkipped`、`kcpBacklogOverflows`、`missingCategories`）。一旦检测到超时兜底、系统缓冲区丢包或 KCP 缺口跳过，前端与实时同步强制锁定为「保留旧盘，只补新盘」（禁用破坏性覆盖删除）并引导重新抓包。
- **跨来源对账、共持保护与预设复用**：抓包与 Enka 双向支持按游戏唯一实例 UID（`accountSnapshot.instanceUid` ↔ `enkaZzz.equipmentUid`）原地合并更新，强化升级不产生重复盘，双阶段对账确保不同游戏实例 UID 的双胞胎盘与不同游戏账号 UID 的驱动盘互不误合并；Enka 换绑清理（[binding-session.js](../core/enka-import/binding-session.js)）与 OCR「同步删除缺失盘」均将 `accountSnapshot` 视为独立共持来源（仅剥离本源标签不删盘，并同步重算残留配装完整度与快照历史悬空引用）；抓包修改 Enka 追踪盘、角色或复用 Enka 预设时自动记录 `bindingSession` 非 Enka 变更并失效冲突的 Enka 撤销日志。当角色尚无 `snapshot-loadout` 且已有 Enka「展柜佩戴套装」的槽位盘位与本次抓包完全一致时，抓包无损复用该展柜套装（不修改其 Enka 归属与换绑契约），游戏内换盘后再生成独立 `snapshot-loadout`，卸光全部盘时解除选中而不删除 Enka 展柜预设。
- **卸光驱动盘清理**：若完整快照（显式 `driveDiscRefs: {}` 或抓包省略空 `equipped`）表明角色已卸光全部驱动盘，[plan-import.js](../core/account-import/plan-import.js) 必须清理原盘 `equippedBy`、删除陈旧的 `snapshot-loadout:<ownerId>:<agentId>` 预设并解除失效选中（不干扰用户自定义预设或 Enka 展柜预设）。
- **幂等收据与防倒灌**：[drive-disc-import-transaction.ts](../webapp/src/runtime/drive-disc-import-transaction.ts) 按 `(captureTaskId, snapshotSeq)` 记录 `captureReceipts` 与 `snapshotSha256`；同收据同摘要重复提交幂等跳过，同收据不同摘要必须拦截（`CAPTURE_RECEIPT_DIGEST_MISMATCH`）。覆盖模式（「与游戏背包保持一致」）下，[plan-import.js](../core/account-import/plan-import.js) 拒绝空驱动盘快照清空库存（`PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED`），并按 `packetCaptureWatermark` 拒绝早于已入库抓包时间的旧快照覆盖（`PACKET_CAPTURE_STALE_SNAPSHOT`）。
- **来源标记与范围选择**：抓包驱动盘写入 `provenance.accountSnapshot`（`sourceKind: "packet-capture"`、`instanceUid`），列表展示游戏实例序号 `#<uid>` 与「抓包」标签。预览支持实时切换「驱动盘 + 音擎与角色 / 仅驱动盘」与「保留旧盘，只补新盘 / 与游戏背包保持一致」；「仅驱动盘」模式不得覆盖角色配置或清空既有队友历史。
- **写入报错与提交后刷新状态分离**：抓包提交成功但页面回读失败时按「账号 + 任务 + 提交批次 + 请求序号」记录 `refreshOwner` 并提供只读「重新加载」入口；关窗重置、重新抓包、取消预览或停止抓包均清理陈旧 `refreshOwner`。实时同步下，旧同步的页面刷新告警与后续新同步的真实写入失败（`liveLastError`）独立并列呈现互不遮盖，且重试刷新成功绝不清空尚未解决的 `liveLastError`。回读更新库存、初始化工作台及发送页面完成通知前均需核对请求是否仍有效，切号后再切回也不接受旧回调。

## 队友联动与账号快照导出闭环

- **角色映射范围**：[map-snapshot.js](../core/account-import/map-snapshot.js) 先匹配可见主 C 目录（`displayAgents`），未命中时继续匹配可见队友 Buff 目录（`displayTeammateCombatBuffGroups` + `resolveTeammateByGameId`）并标为 `teammateOnly: true`。两类角色都写入按账号隔离的 `accountSnapshotImportState.byOwner[ownerId].history.byAgent` 及驱动盘配装（`snapshot-loadout:<ownerId>:<agentId>`），但 `teammateOnly` 角色不得写入 `buildSelection.byAgent`。
- **与 Enka 共存规则**：[enka-teammate-sources.ts](../webapp/src/runtime/enka-teammate-sources.ts) 通过 `mergeTeammateImportHistories()` 合并 Enka 与账号快照历史：`completeness: "full"` 优先于 `partial`，同级别按最新 `lastImportedAt` 取新。未绑定 Enka UID 时，账号快照/抓包队友记录仍可在工作台自动同步影画、核心技、关键技能等级、队友团队音擎精炼与四件套效果；用户手动修改始终优先，并可通过队友页签顶部「重置为导入配置」一键恢复导入值（保留手填面板与覆盖率）。
- **A 类队友往返导出**：[export-snapshot.js](../core/account-import/export-snapshot.js) 导出当前账号全量驱动盘、已配置主 C，以及合并历史中完整（`full`）且属于当前可见目录的队友（A 类队友），优先保障主 C 的驱动盘引用不冲突；既未建模也未进队友目录的 B 类角色不落库、不透传导出。
- **队友映射守护**：[tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 自动校验 `data/combat_buffs.json` 中全部可见队友均在 `data/enka_zzz_mapping.json` 或 [teammate-identities.js](../core/enka-import/teammate-identities.js) 具备游戏数字 ID（当前 34 位可见队友已 100% 覆盖，含 `1621 -> roxy` 洛克茜；若未来新增未上线测试角色暂无 ID，须显式登记白名单）。导入阶段若遇到未映射角色仍安全跳过且不阻断整包导入。

## Windows 运行时差异与已知排障约束

- **Win10 与 Win11 PktMon 双路径**：
  - Win10（Build ≥ 19041）：`PktMonApi.dll` 缺少 RealTime 导出时自动走 Legacy ETW 会话（`pktmon.exe` 控制面 + ETW 消费）。
  - Win11（含 26H2）：`PktMonApi.dll` 导出完整 `PacketMonitor*` RealTime API，引擎直接走原生 RealTime 会话；必须显式枚举并挂载网卡数据源（`PacketMonitorEnumDataSources` + `PacketMonitorAddSingleDataSourceToSession`）、配置双向 UDP 端口约束（`Port1` 与 `Port2`）并支持 Wi-Fi（`PKTMON_PAYLOAD_WIFI` 802.11 + QoS + SNAP）载荷解码，否则会静默 0 包超时。
- **进程、IPv4 分片与安全软件边界**：正常完成、用户取消或异常退出后，必须确认无残留 `zzz-capture-engine.exe` 且系统 `pktmon status` 为未运行状态；若用户取消时提权进程超过宽限窗口尚未完全退出，Helper 保留进程跟踪并在退出前拒绝并发重入（`capture_engine_stopping`），避免触发 `PKTMON_BUSY`。PktMon 实时/Legacy 路径均配置内核层 L4 UDP 端口过滤并关闭分片缓存（`reassembler: None`），确保 IPv4 首片即时交付而不因后续无 UDP 头的分片被内核过滤而卡死；有界 IPv4 分片重组器保留于通用 IP 解析与单测路径。若安全软件（Defender/360/火绒）拦截启动（Win32 225/5/1260），Helper 明确上报 `capture_engine_blocked_by_av` 并引导白名单放行或一键切回 OCR。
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
