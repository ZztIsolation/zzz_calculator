# 本地数据

状态：现行说明。核对日期：2026-11-18；基准提交：`9d51640c23697a849bdd3674b7f645a30c9f76b0`。源码实现和隔离测试不代表日常服务已更新。

覆盖浏览器本地数据：读取保护、账号与优化任务隔离、驱动盘仓库与选盘、完整个人备份、导入撤销、优化结果缓存和扫描翻页。必须保持的不变量见[回归契约](regression-contract.md#本地数据与账号)；存储键和数据归属见[建模说明](modeling.md#数据归属)。

## 存储与解析保护

当前保护库存 localStorage fallback、构筑选择、账号选择和优化设置；这些读取区分“键不存在”和“JSON 解析失败”。只有不存在时使用默认值；解析失败抛错、保留原字符串并阻止相关保存。

发生 JSON 解析失败时，页面提供“导出原始内容”，启动失败时也可进入完整备份恢复；IndexedDB、导入锁或事务恢复失败使用刷新/重试路径。扫描器偏好和维护草稿继续使用各自的读取与恢复逻辑，不属于本保护范围。该保护不意味着用户现有数据损坏，也不负责自动猜测、修补损坏内容。

## 账号与优化任务隔离

账号的新建、改名、切换、删除共用执行中状态。执行期间禁用重复操作；失败时显示具体原因，保留名称草稿或删除确认，账号列表的旧加载结果也不能覆盖后发操作。`switchAccount` 在同一把全局存储锁内同步更新库存 `currentOwnerId` 与共享选择键 `CURRENT_ACCOUNT_STORAGE_KEY`（进行中置入切号栅栏，普通只读摘要刷新 `readFreshSummaryReadOnly` 不回写共享选择键），并通过 `BroadcastChannel("zzz-calculator.sync.v1")` 与 `storage` 事件向同浏览器其他标签页广播状态变化（无打开弹窗且无未保存冲突时静默刷新，否则展示非侵入式重载提示）。`buildStore` 保存队列绑定已加载的 `loadedOwnerId`、角色与单角色配置基线（不逐次重读大库存）：本页主动切号先排空待保存队列，外部标签页先行切号或导入改写同角色配置时拒绝迟到的旧写入并保留草稿提示核对；仅同账号切角色时允许已排队旧角色写入完成但不回拨当前角色指针。

工作台开始优化前记录当前账号、角色和请求代号，已完成结果同时绑定 `completedOwnerId` 与 `completedAgentId`（离页切号后同角色返回工作台不会复用旧账号内存方案）。切换账号或角色时终止旧 Worker 并结算等待中的请求；离开工作台时只在仍有进行中任务时终止并结算，已完成结果保留到同账号会话内返回。已经排队的成功、错误、预估和进度消息都必须检查任务身份，只有当前任务的完整结果可自动选中方案。

搜索进度携带当前 Top 10 快照，临时结果只能查看，不能保存方案或锁定驱动盘；完整结果到达后才恢复这些操作。取消、错误、重置和 Worker 终止都会清理任务池、结算等待中的 Promise、丢弃临时结果并丢弃旧任务的回调。优化 Worker 的目录数据同时带内容指纹，目录对象复用但内容变化时必须重新发送。

## 驱动盘仓库与选盘

**分页。** 仓库每页数量可选 5 / 10 / 20 / 50 张（默认 5，减轻低配电脑一次渲染的压力；记住上次选择，键 `zzz-calculator.webapp.discs.pageSize.v2`）。公共选盘弹窗与关闭使用限制界面时的旧选盘弹窗都每页显示 20 张，旧弹窗固定该数量、不提供页大小选择。

**排序与筛选。** 两种选盘都默认按当前角色重要副词条的有效条数（含强化次数）从多到少排序，可切换为按套装；角色未配置重要副词条时只按套装排序。仓库筛选在完整库存上进行，匹配结果变化回到第一页；选盘筛选同样覆盖完整候选。两者都显示匹配总量和当前页码。分页仅截取渲染数组，优化候选和当前账号的批量导出不受页面、搜索或筛选限制。

**套装预设。** 预设统一解析主 C 与队友 Buff 目录角色（`catalogStore.knownAgents`），仅在角色完全不在目录时回退显示“未知角色（ID）”；支持按代理人、职业、属性和关键词（角色名、预设名、套装名）组合筛选，并按每页 12 套分页。全部角色且多套预设时默认折叠为紧凑摘要行（展示角色头像、职业/属性、套装组成徽标、完整度/专属数/评分），点击展开或选中单个角色/仅剩一套结果时自动展开六槽驱动盘卡片，顶部提供“全部展开 / 全部收起”。筛选与折叠不改变盘的专属、排除和穿戴关系；编辑器支持编辑名称、归属角色（含队友角色）与六槽选盘，新增预设默认属于当前选择的角色。

**缓存与刷新。**

- 只缓存最近一个账号的仓库页，其他页面沿用原有生命周期。离开仓库时关闭弹窗并卸载弹窗轮询，返回保留筛选和代理人选择；槽位筛选使用普通按钮，保留键盘访问和局部横向滚动。
- 库存视图只在账号相同、没有读取错误或加载任务、视图未替换且没有库存写入时复用。写入开始和结束均使缓存失效，包括失败写入；旧加载响应不会覆盖新响应。
- 切回浏览器标签页时，仓库监听 `visibilitychange`，在 `visibilityState === "visible"` 时自动重读库存；仓库页不再提供“刷新库存”按钮。缓存仅驻留内存，不改变存储格式。
- 正式目录已有的 `scanner-set-*` 编号不重复触发别名迁移与写回；按账号过滤时复用已规范化数据，避免重复指纹计算。

## 完整个人备份

入口为“设置 → 完整个人备份”。格式为 `zzz-calculator-personal-backup`，版本为 `1`。备份包含完整库存文档和本应用浏览器设置的原始字符串，覆盖全部账号、驱动盘、套装预设、来源、专属/排除、穿戴关系、绑定和事务历史，以及各账号角色计算配置、音擎、队友、Buff、事件、敌人和选盘记录。

备份范围由 `@runtime/local-store.js` 的 `isAppStorageKey` 统一定义：`zzz-calculator.` 前缀设置，`zzz_maintenance_vue_draft_` 与 `zzz_maintenance_agent_draft_` 维护草稿；库存 fallback 原串与无关站点键不进入备份。备份包含主题、扫描器偏好和扫描遥测客户端 ID 等浏览器级设置，请按敏感数据保管；不包含项目目录中的角色文件、游戏文件、扫描器安装文件，也不读取无关网站存储。

完整恢复采用整份替换，不合并账号。选择文件后会预览当前和目标的账号数、盘数、套装数、设置数及账号名称；先下载恢复前副本并勾选确认后才允许写入。预览后个人数据发生变化时拒绝应用，恢复前应关闭其他计算器标签页。

恢复复用既有全局写入锁和库存记录：先把旧库存与原始设置写入 `personalDataRestore` 临时日志，再写目标设置及最终库存。失败会回滚，刷新启动时先恢复中断日志，再执行原驱动盘和 Enka 事务恢复；不变更 IndexedDB 数据库、object store 或版本。

- 坏 fallback 只有在显式恢复且原始字符串仍一致时才可替换，恢复前副本保留原坏字符串。
- IndexedDB 可用时应用读写 IndexedDB，不读取 localStorage fallback；因此“坏 fallback 时拒绝完整备份导出、恢复时保留原始字符串”只适用于 fallback 模式（IndexedDB 不可用）。IndexedDB 模式中 fallback 里的旧原串不会被读取，也不进入备份。
- 存在可恢复的 `personalDataRestore` 日志时，设置页的“清除网页数据”会被拒绝，必须刷新完成恢复后才能清除；存储本身不可读时清除仍然可用，作为读不到数据时的显式逃生入口。

## 账号快照开放导入导出

除原有驱动盘导出（`zzz-calculator-drive-disc-export` v1，保留全部字段并附加可选 `gameSetId`）和在线 Enka 展柜导入外，`/import` 常驻提供基于游戏官方数字 ID 的 `zzz-calculator-account-snapshot` v1「单账号数据文件（JSON）」面板（不受 `enkaImportEnabled` 开关封锁；`/discs` 保留误选账号快照文件时的内嵌弹窗兜底；全站三处 JSON 文件入口共用 `classifyCalculatorJson` 识别误选文件类型及恢复副本并提供一键路由引导；字段规范见[账号快照开放导入导出格式](import-format.md)）。普通单账号文件与抓包快照一样，当 `driveDiscs` 为空且勾选 `removeMissing: true` 时拒绝清空库存（`ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED`）；面板与抓包预览在修改文本、切换文件、勾选范围或切号时通过世代计数器立即锁定旧计划，重算完成前禁用确认提交。导入通过既有账号级写入锁、跨存储两阶段事务与撤销日志落盘，更新主 C 练度（含潜能）、音擎与穿戴配装，同时将已收录的队友角色（含仅作队友的 `teammateOnly` 角色）写入按账号隔离的 `accountSnapshotImportState.byOwner[ownerId].history.byAgent` 与 `snapshot-loadout:<ownerId>:<agentId>`，不污染 `buildSelection.byAgent` 并保留用户自定义 Buff、伤害事件、敌人配置及 Enka UID 绑定；删号与一键撤销同步清理或回滚该账号的 `accountSnapshotImportState`。驱动盘同时支持游戏实例 `uid` 原位更新与内容指纹去重，未收录数字套装以 `game-set-<id>` 暂存并在目录更新后自动对齐；导出覆盖当前账号全部驱动盘、已配置主 C 与合并后完整的目录可见队友（A 类队友），跳过不完整或未收录角色。本机上次记录的扫描器目录路径（`zzz-calculator.scanner.last-storage-root.v1`）与本机已连过扫描助手标记（`zzz-calculator.helper.ever-connected.v1`）均属于本机临时键，不进入跨设备完整个人备份、恢复备份时保留，但在「清除网页数据」时一并清除。抓包入口、双模式互斥、幂等收据与水位线防倒灌见[抓包导入](packet-capture.md)。

## 撤销普通导入

入口为“驱动盘 → 撤销上次导入”。只保留当前账号最近一次成功 JSON / 扫描导入的撤销记录，复用既有导入事务构造反向事务。撤销记录保存反向快照与导入后状态指纹，不保存导入后的完整副本；预览和确认都会用指纹检查数据是否变化，确认阶段继续复用既有锁、回滚与中断恢复。

相关驱动盘被强化、删除，或当前账号配置、套装引用发生变化时拒绝撤销；仅切换当前角色不受影响，无关的新盘可以保留。撤销会恢复导入时的 `currentAgentId`，因此导入后切换过角色时，撤销可能把界面切回导入时的角色；这属于反向事务的一部分，不会跨账号。配置冲突检查按整个账号保守处理，因此某些与该次导入无关的配置编辑也会要求人工处理。撤销成功后清除本次撤销记录，不提供多步历史回退。

失败回滚、中断恢复和 Enka 撤销保留原语义；撤销会提示其再次失效之前被该导入失效的 Enka 撤销记录。完整备份恢复与普通导入撤销是两个独立操作，完整恢复不会自动执行导入撤销。

## 优化结果缓存

刷新或切回角色时，优化器会从 `zzz-calculator.webapp.optimizer-results.v1`（当前缓存版本 `2`，附 `calculationSemanticsVersion: 4`）恢复该账号、角色最近一次完整结果。缓存最多保留 6 组，属于可丢弃的派生数据：坏 JSON、旧版本/旧计算语义版本、配额失败或目录指纹不一致时视为无缓存（防止旧公式结果冒充），不影响并完整保留当前优化设置与用户输入；恢复时逐盘核对驱动盘内容指纹，已删除或词条变化的方案会被丢弃，当前角色选中名次不存在时回退到第一套剩余方案。旧结果只用于查看与继续保存，重新优化会生成新的目录指纹与结果。

没有可恢复缓存且模式仍为“优化结果”时，页面回退到“自选”并持久化该模式、给出提示，避免展示空的方案区；其他优化设置不受影响。

## 驱动盘优化条件

优化设置按角色保存。`minimumExtras` 记录手动添加的局外属性，空白项也可在刷新或切回角色后恢复。`minimums` 保存下限，只有已填写的值会影响搜索和结果是否过期。旧版已废弃的能量回复百分比不自动转为面板下限。

读取旧记录时统一使用精确搜索，暂未切换到的角色在下次加载时迁移。旧整数输入框保存的 `1` 沿用界面含义 1%，未标记单位且介于 0 和 1 之间的历史小数按比例转为百分点。新记录写入 `minimumPercentUnit: "percent"`，再次加载不重复转换。从旧自动模式切到手动时，原先未生效的参数单独保留在本地记录的 `legacyAutoRuntimeInputs` 中，不参与计算。优化配置和草稿的行为见[回归契约](regression-contract.md#优化器)。

## 扫描翻页

Scanner 1.0.53 基于 1.0.52 新增 3.4 驱动盘（星之碑、赤翼夜曲）OCR 名称目录，滚轮前基准确认、Helper 1.3.1 与协议 v4 不变。网页对本地客户端继续启用 fast-mode；云端暂时关闭高速模板，使用普通 PP-OCR、panel 稳定判定、safe 滚动接受和 recheck 重叠复核。2026-11-26 云端 1080p 实测中高速模板曾将“异常精通 +9”误认成“暴击伤害 9%”，普通模式 200 件与本地基准逐项一致；这是云端准确性保护，不代表已修复高速模板。服务器公开下载清单的切换独立于网站源码清单更新。

游戏 3.3 起点击背包最下面一行不再翻页。Scanner 1.0.49 默认的“点击底行”翻页会读到重复行，由重复保护以 `duplicate_guard` 停止。计算器的扫描请求默认带 `rowAdvanceMode: "wheel"`，使用 Scanner 自带的滚轮翻页并逐次核对位移；调用方显式提供 `rowAdvanceMode` 时仍保留该设置。

历史用户反馈在 1920×1080 下成功扫描 512 件；这不是真实游戏验收，也不代表已覆盖所有分辨率。扫描器版本与集成边界见[README 的扫描器集成](../README.zh-CN.md#扫描器集成)；Helper 1.4.0 协议 v5 的 PC 原生抓包与双模式协同见[抓包导入](packet-capture.md)。

## 验证入口

- `webapp/src/stores/reliability.test.ts`：账号操作防重复、任务重置后的回调隔离，以及坏库存、构筑和优化 JSON 保留原始内容并阻止相关保存。
- `webapp/src/runtime/storage-guard.test.ts`：缺失键默认值、坏 JSON 记录和多键原始内容导出；`storage-guard.js` 统一记录解析失败并导出原始内容。
- `webapp/src/App.test.ts`：解析失败与事务恢复失败的用户提示边界。
- `webapp/src/runtime/personal-backup.test.ts`：完整备份、过期预览、失败与中断恢复、坏 fallback，以及独立配置键保留。
- `webapp/src/runtime/personal-backup-indexeddb.test.ts`：IndexedDB 后端的恢复日志写入与清理、刷新时恢复中断日志、失败回滚，以及存在日志时拒绝清除数据。
- `webapp/e2e/personal-backup.e2e.ts`：真实浏览器中的完整备份导出与恢复流程。
- `webapp/src/runtime/drive-disc-import-transaction.test.ts`：普通导入撤销的账号隔离、指纹变化、连续导入、切角色、回退与中断恢复。
- `node tests/drive-disc-import.test.js`：套装编号迁移幂等与旧名别名兼容。
- `node tests/game-id-mapping.test.js`、`node tests/account-snapshot-import.test.js`：游戏数字 ID 双向映射、未知新套装占位对齐、开放账号快照解析/映射/仅作队友历史落库/A 类队友导出往返/抓包水位线与删号清理。
- `webapp/src/runtime/account-snapshot-import-transaction.test.ts`、`webapp/src/components/AccountSnapshotImportPanel.test.ts`、`webapp/e2e/account-snapshot-import.e2e.ts`：账号快照两阶段事务、失败回滚、中断恢复、抓包幂等收据、队友历史撤销与真实浏览器端到端流程。
- `webapp/src/stores/packet-capture.test.ts`、`webapp/src/components/GameImportModal.test.ts`、`webapp/src/runtime/scanner-bridge.test.ts`：双模式弹窗、Helper 1.4 协议 v5 与错误映射。
- `webapp/src/stores/local-store-indexeddb-compat.test.ts`：重复读取不写回、读取后的账号隔离。
- `webapp/src/stores/inventory-cache.test.ts`：缓存复用、刷新、写入失效、失败和请求/账号隔离。
- `webapp/src/views/DiscsView.test.ts`：默认 5 张、切换 50 张与页大小记忆、全量搜索、标签页可见时重读、代理人过滤、未知/公共角色、保存后显示对应预设。
- `webapp/src/components/DriveDiscPickerModal.test.ts`、`webapp/src/views/WorkbenchView.test.ts`：选盘分页与完整库存搜索、页大小记忆、有效副词条排序及旧选盘弹窗对齐。

仓库浏览器验收包括分页、预设切换、编辑保存回读、切账号、离开仓库关闭弹窗、导出范围以及桌面/窄屏布局。
