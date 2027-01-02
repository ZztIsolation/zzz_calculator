# 架构与改动路径

状态：本地源码与回归核对。核对日期：2027-01-02；基准提交：`b86521a3b268bae181134e3f414ef029f9b2a69a`。

## 一张图看职责

箭头从调用方指向它使用的能力。蓝色是交互与任务，绿色是规则与计算，黄色是数据读写。普通计算和选盘都在浏览器完成。图中以 Node 提供目录为例，静态部署可直接读取目录文件。

```mermaid
flowchart TB
    Page["工作台页面"] --> Controls["优化条件与进度"]
    Page --> Discs["驱动盘与方案"]
    Page --> Setup["角色、队伍与循环"]
    Page --> Result["结果与白盒展示"]
    Setup --> Picker["队伍弹窗"]
    Page --> Session["工作台会话"]
    Setup --> Panels["分区数据与操作"]
    Controls ---> Panels
    Discs ---> Panels
    Session --> Opt["优化任务与缓存"]
    Adopt ---> Merge
    Panels ---> Session
    Session --> Context["账号、角色与就绪条件"]
    Session --> Sync["队友资料读写"]
    Sync ---> Adopt["队友同步规则"]
    Sync --> State["配装与面板状态"]
    Merge["手动选择与合并"] --> TeamRules["队友来源、影画与队伍条件"]
    Adopt --> TeamRules
    Opt ---> Worker["选盘 Worker"]
    Reload ------> State
    Worker --> Search["候选、搜索与排名"]
    Search --> Score["评分与安全上界"]
    Score --> Rules["战斗条件与公式"]
    Session --> Input["战斗输入与变更判断"]
    State --> Calc["面板、伤害与白盒"]
    Sync --> Storage["浏览器存储与写入锁"]
    State ---> Save["配装会话与待写选择"]
    Calc --> Rules
    Context --> Inventory["账号与库存事务"]
    Save --> Encode["新旧存档构造"]
    Save --> Storage
    Adopt ---> Sources["导入来源与装备"]
    Inventory --> Storage
    Import["仓库与导入"] ----> Inventory
    Import ---> Events["跨页通知"]
    Reload["跨页刷新与提示"] ------> Events
    Reload --> Policy["配装状态与重载判断"]
    State --> Policy
    Save --> Policy
    Inventory --> Policy
    Reload -----> Inventory
    Context --> API["Node 目录服务"]
    Edit["维护页"] --> API
    API --> Data["目录文件"]
    Context --> State
    API --> Validation["维护校验"]
    Opt --> Input
    Rules --> Catalog["目录定义与共享规则"]
    Input --> Rules
    Input --> TeamRules
    State --> Defaults["默认配队与旧档还原"]
    Defaults --> TeamRules
    Picker ---> TeamRules
    Picker --> Adopt
    Edit --> TeamRules
    TeamRules ---> Catalog
    Validation --> Catalog
    classDef ui fill:#eaf3ff,stroke:#769bc2,color:#143e68
    classDef compute fill:#e7f6f2,stroke:#63a899,color:#16483f
    classDef data fill:#fff4df,stroke:#cc9952,color:#604424
    class Page,Reload,Setup,Picker,Sync,Controls,Discs,Result,Panels,Session,Context,Opt,Worker,State,Import,Edit ui
    class Encode,Adopt,Sources,Merge,Input,Defaults,TeamRules,Calc,Search,Score,Rules,Catalog,Validation,Policy compute
    class Events,Save,Storage,Inventory,API,Data data
```

## 修改前先定位

先写清**要改什么行为、谁决定规则、要读写什么、什么必须保持不变**。在图中沿箭头找规则，逆着箭头找受影响的入口。只改目录数值时按[目录手册](catalog-maintenance.md)核对。

| 要改什么 | 从哪里开始 | 连带检查 | 先用什么输入验证 |
| --- | --- | --- | --- |
| 分区交互 | [角色与队伍](../webapp/src/components/workbench/WorkbenchSetupColumn.vue)、[优化控制](../webapp/src/components/workbench/WorkbenchOptimizerPanel.vue)、[驱动盘方案](../webapp/src/components/workbench/WorkbenchDiscsPanel.vue)或[右栏](../webapp/src/components/workbench/WorkbenchResultColumn.vue) | [分区接口](../webapp/src/workbench/workbenchPanels.ts)、[锁定操作](../webapp/src/workbench/useDiscRestrictions.ts) | [分区类型检查](../webapp/src/types/workbench-contract.ts)禁止改共享对象，[页面测试](../webapp/src/views/WorkbenchView.test.ts)核对右栏收到的结果只读 |
| 切号与刷新 | [重载判断](../webapp/src/runtime/buildSync.ts)、[跨页通知处理](../webapp/src/App.vue)、[工作台会话](../webapp/src/workbench/workbenchLifecycle.ts)和[上下文](../webapp/src/workbench/workbenchContext.ts) | [重算](../webapp/src/workbench/useWorkbenchCalculation.ts)、[队友同步](../webapp/src/workbench/useWorkbenchBuffs.ts)、[方案恢复](../webapp/src/stores/optimizer.ts) | [保存失败后收到导入通知](../webapp/src/App.test.ts)，保留编辑并提示。再查[换人、重试和排名恢复](../webapp/src/workbench/workbenchLifecycle.test.ts) |
| 默认循环 | [角色目录](../data/agents.json)和[默认方案](../core/defaultCalculationConfig.js) | [还原已存选择](../webapp/src/calculation/restoreBuild.ts)和[计算输入](../webapp/src/calculation/buildInput.ts) | 以[卡芙卡](../tests/kafka-damage.test.js)为例，独立核对事件与推荐词条，新建与已保存方案分别验证 |
| 队伍条件 | [战斗条件](../core/shared-combat.js)和[维护校验](../core/maintenanceValidation.js) | [战斗输入](../webapp/src/calculation/buildInput.ts)、[普通计算与评分](../core/calculator-core.js) | 以[尖峰](../tests/field-buffs.test.js)为例，关闭队友增益，只改槽位，核对预览、重算、白盒与前十 |
| 队友自动勾选 | [影画和资格判断](../webapp/src/calculation/teammateSelection.ts)、[手动标记和旧档](../webapp/src/calculation/teammateState.ts)、[手动选择与合并](../webapp/src/calculation/teammateOverrides.ts) | [默认配队](../webapp/src/calculation/buffConfig.ts)、[弹窗](../webapp/src/components/workbench/buffs/useTeamBuffPanel.ts)、[资料来源与装备](../webapp/src/utils/teammateSources.ts)、[同步入口](../webapp/src/utils/enkaTeammates.ts)、[维护草稿](../webapp/src/components/maintenance/maintenance-model.ts) | [重置照再补入耀嘉音](../webapp/src/utils/enkaTeammates.test.ts)，保留耀嘉音手选项。再查[旧档主动改影画](../webapp/src/components/BuffPickerModal.test.ts) |
| 增益与旧档 | [音擎编号](../core/wEngineBuffKeys.js)、[层数](../core/shared-combat.js)或[共享来源取值](../webapp/src/calculation/sharedMechanismRuntime.ts) | [还原选择](../webapp/src/calculation/restoreBuild.ts)、[输入](../webapp/src/calculation/buildInput.ts)、[冲突提示](../webapp/src/utils/sharedMechanismUi.ts) | [仅第二项填零层](../webapp/src/stores/build.test.ts)，换覆盖率后核对回读、普通计算和评分 |
| 重算与榜单 | [战斗输入](../webapp/src/calculation/buildInput.ts)和[变更判断](../webapp/src/calculation/inputFingerprint.ts) | [重算](../webapp/src/workbench/useWorkbenchCalculation.ts)、[方案比较](../webapp/src/workbench/useWorkbenchComparison.ts)与[榜单](../webapp/src/stores/optimizer.ts) | [同盘改词条](../webapp/src/views/WorkbenchView.test.ts)应重算，改抗性隐藏最优对比，还原后可再次比较 |
| 优化启动 | [优化会话](../webapp/src/workbench/useWorkbenchOptimization.ts) | [就绪条件](../webapp/src/workbench/workbenchContext.ts)和[优化按钮](../webapp/src/components/workbench/WorkbenchOptimizerPanel.vue) | [延迟首次保存](../webapp/src/workbench/workbenchLifecycle.test.ts)，检查按钮、提示和实际任务入口是否一致 |
| 自定义面板 | [模式切换](../webapp/src/views/WorkbenchView.vue)和[面板状态](../webapp/src/stores/custom-panel.ts) | [重算](../webapp/src/workbench/useWorkbenchCalculation.ts)和[展示](../webapp/src/components/workbench/WorkbenchResultColumn.vue) | [库存失败仍可算](../webapp/src/workbench/workbenchLifecycle.test.ts)，[切回驱动盘](../webapp/e2e/custom-panel.e2e.ts)恢复选择 |
| 选盘提速 | [候选](../core/optimizer-candidates.js)、[搜索](../core/driveDiscOptimizer-core.js)和[排名](../core/optimizer-ranking.js) | [评分](../core/calculator-core.js)和[浏览器 Worker](../webapp/src/workers/optimizer.worker.ts) | 相同输入[独立穷举](../tests/optimizer-safety.test.js)，核对完整前十、合法数量与回退，再测速 |
| 账号与保存 | [配装状态判断](../webapp/src/runtime/buildSync.ts)、[配装会话](../webapp/src/runtime/buildSession.ts)和[读写适配](../webapp/src/runtime/build-storage.ts) | [配装状态](../webapp/src/stores/build.ts)、[存档构造](../webapp/src/runtime/buildPersistence.ts) | [占用写入锁](../webapp/e2e/drive-disc-loadout-save-lock.e2e.ts)，改影画、换人、换页再回来。另查[弹窗打开期间跨页改档](../webapp/src/stores/build.test.ts) |

例如要给队友核心加二影要求，先改[目录](../data/combat_buffs.json)的影画门槛，保留核心来源。用同一个二影角色分别导入 5 级和 6 级核心，核对弹窗、刷新和手动选择。若现有判断已满足[规则](modeling.md#teammate-selection)，计算公式和选盘搜索都可以保持原样。

表中链接指向源码或测试。从仓库根目录运行 `npm --prefix webapp run test -- src/workbench/workbenchLifecycle.test.ts` 可单测会话。替换文件路径即可检查其他前端用例。改完按[任务路由](../AGENTS.md#任务路由表)补齐验收。

## 两条容易混淆的改动路径

**配装保存**　当前编辑决定是否显示重试，账号内所有待写角色共同决定能否切号。下图只描述已应用的编辑。弹窗草稿确认前单独保留。

```mermaid
stateDiagram-v2
    [*] --> 无待写
    无待写 --> 保存中: 应用编辑并排队
    保存中 --> 无待写: 当前编辑双写成功
    保存中 --> 失败: 写入失败
    失败 --> 保存中: 重试或再次编辑
    保存中 --> 冲突: 账号或读取版本改变
    冲突 --> 无待写: 主动重载
    失败 --> 无待写: 主动重载
```

切回同一角色时恢复原编辑。切号先等写入结束，自动刷新在读取账号、库存后复查编辑状态。查[状态与重载判断](../webapp/src/runtime/buildSync.ts)、[账号隔离与重试](local-data.md#账号与优化任务隔离)。

**队友配置**　先按账号和绑定关系认定资料来源，再按槽位筛选可用资料。影画先于增益门槛，装备先定提供者，最后合并手选项并清理失效字段。普通刷新与主动重置的差别见[队友导入与手动选择](local-data.md#队友导入与手动选择)。

## 依赖和数据边界

- [核心](../core/)不调用页面、浏览器存储或 Node 服务。普通计算与评分可共享准备步骤，普通计算不加载搜索、剪枝或排名。目录规范化、面板与评分编译目前仍在[同一文件](../core/calculator-core.js)中。
- [页面](../webapp/src/views/WorkbenchView.vue)负责布局、模式切换和跨区操作。角色、优化、方案区通过分区接口读取实时数据，右栏只接收展示数据。等级、装备和套装预设保留编辑入口。共享记录、数组、库存索引和分析输入只读，锁定与排除须走对应操作。多个区域共用[配装摘要](../webapp/src/components/workbench/useBuildSummary.ts)与[方案比较](../webapp/src/workbench/useWorkbenchComparison.ts)。
- 每次进入工作台建立一份上下文，重算、队友同步、优化和锁定操作共享账号、角色与库存状态。会话负责加载、恢复与重试。只有最新一次选择能更新错误和就绪状态，见[工作台初始化](local-data.md#工作台初始化与提交后异常恢复)。
- [配装状态](../webapp/src/stores/build.ts)保存本次选择与结果。[还原选择](../webapp/src/calculation/restoreBuild.ts)、[战斗输入](../webapp/src/calculation/buildInput.ts)和[求值](../webapp/src/calculation/evaluateBuild.ts)不依赖页面、状态实例或存储。跨模块字段见[计算类型](../webapp/src/types/calculation.ts)。
- [工作台](../webapp/src/workbench/useWorkbenchBuffs.ts)负责[读取资料](../webapp/src/runtime/enka-teammate-sources.ts)和提交配装。自动同步与队伍弹窗共用[同步规则](../webapp/src/utils/enkaTeammates.ts)，按来源选取记录与装备，先确定生效影画，再合并开关和手填参数。弹窗只改草稿。
- [导入通知](../webapp/src/runtime/cross-tab-sync.ts)由[应用入口](../webapp/src/App.vue)接收，账号页读取摘要时也要[核对待写账号](../webapp/src/stores/account.ts)。
- [增益候选](../webapp/src/calculation/combatBuffCandidates.ts)和[手动来源取值](../webapp/src/calculation/sharedMechanismRuntime.ts)供计算与编辑器共用。[名称](../webapp/src/utils/combatBuffs.ts)和[冲突提示](../webapp/src/utils/sharedMechanismUi.ts)由界面补全。存档和计算共用[队友选择格式](../webapp/src/calculation/teammateState.ts)。
- 配装会话管理同一账号各角色的待写选择与读取基线。[存档构造](../webapp/src/runtime/buildPersistence.ts)为切回角色和正式保存生成相同格式，读写适配负责双写与回滚。运行时和通用工具不得反向引用状态实例或页面。
- 重算只看有效输入，保存还要保留[玩家的手动选择](local-data.md#队友导入与手动选择)。账号、目录、库存、设置与计算条件决定[优化结果能否复用](local-data.md#优化结果缓存)。
- [Worker 协议](../webapp/src/workers/optimizerProtocol.ts)核对任务身份及消息结构，临时榜只读，终榜通过验证后才能被保存。[维护 API](../backend/maintenance/routes.js)在服务端独立校验写入，客户端检查仅用于反馈。

[模块依赖检查](../tests/module-dependencies.test.js)随 `npm run test:browser-local-compute` 执行。它检查静态环和越层引用。计算层与存档构造的直接及间接运行时依赖限于 `core/` 和前端的 `calculation/`、`types/`。监听漏项、切号后迟到的异步结果以及保存失败时的草稿需要通过实际操作验证，见[回归契约](regression-contract.md)。
