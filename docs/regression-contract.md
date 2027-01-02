# 长期回归契约

状态：现行行为约定。核对日期：2026-11-29；基准提交：`9d51640c23697a849bdd3674b7f645a30c9f76b0`。本次核对为源码与既有测试静态审查，不代表重新运行全部业务测试或线上验收。

本文档只记录**改了容易坏、且不看文档想不到**的跨角色不变量和测试入口。公式与机制语义见[建模说明](modeling.md)；角色专属验收边界见[角色文档索引](characters/README.md)；布局见[布局契约](frontend-layout-contract.md)；本地数据细节见[本地数据](local-data.md)。目录配置是当前事实，历史样例不是恢复默认值的依据。

按任务读取：计算或角色改动读“计算与 Buff”“优化器”；维护页和目录改动读“目录与维护”；存储、备份、导入读“本地数据与账号”。

## 架构与路径一致性

从[改动路径](architecture.md#修改前先定位)找最小反例。模块依赖由[依赖检查](../tests/module-dependencies.test.js)验证，运行结果由[浏览器本地计算](../tests/browser-local-compute.test.js)和[生产服务](../tests/server-production.test.js)分别验证。

- 依赖方向见[架构边界](architecture.md#依赖和数据边界)。共享计算不得依赖页面、存储或文件系统，同一业务规则不得在前后端分别实现。
- 工作台各区只能修改授权字段。通过[类型检查](../webapp/src/types/workbench-contract.ts)和[分区测试](../webapp/src/workbench/workbenchLifecycle.test.ts)核对目录、快照、队友资料、计算结果、属性目标提示和库存的只读边界。[依赖检查](../tests/module-dependencies.test.js)从工作台组件目录的全部生产文件出发，包括页面单独注入的摘要与弹窗工具，禁止绕过接口加载会话、状态和存储模块。
- 浏览器重优化默认在本地 Worker（[optimizer.worker.ts](../webapp/src/workers/optimizer.worker.ts)，由 [stores/optimizer.ts](../webapp/src/stores/optimizer.ts) 创建）中运行；公开部署不得把用户仓库上传到共享服务端执行重计算。
- **路径一致性（下文所有计算条款默认适用）**：普通、白盒、快速总伤、prepared、compiled、indexed、dense、固定套装评分、Node Worker、浏览器 Worker 和严格优化器对同一输入必须同值。路径一致不能替代对机制正确性的独立算例。

## 计算与 Buff

- [公式来源范围](modeling.md#公式来源范围)须用独立算例覆盖无界、单边、双边、零、百分比和整数临界输入。分别核对实际生效值、预览、白盒、编译评分与反解门槛。自动面板来源未声明默认值时，不得用虚构的零值拒绝正下限。队友手填数值与主控投影分别验证。入口见[公式测试](../tests/formula.test.js)和[优化目标](../tests/optimizer-objectives.test.js)。

生命附伤测试应在固定攻击力时分开改变局内生命、技能等级和影画，核对末击与非末击。紊乱定向测试应在相同基底下比较不同技能来源及手填倍率。见[知更鸟](../tests/robin-damage.test.js)、[照](../tests/zhao-damage.test.js)、[卢西娅](../tests/lucia-elowen-damage.test.js)、[卡芙卡](../tests/kafka-damage.test.js)及[优化器穷举对照](../tests/fixtures/optimizer-safety-cases.js)。

验证入口：[公式](../tests/formula.test.js)、[效果目标](../tests/effect-rule-targets.test.js)、[白盒](../tests/damage-whitebox.test.js)、[自定义 Buff](../tests/custom-buffs.test.js)、[Buff 组件](../webapp/src/components/BuffPickerModal.test.ts)。

- 全局暴击率转固定攻击力必须在固定面板汇总后执行，并先于读取攻击力的伤害公式；定向技能暴击率不得参与转换，反向依赖必须被拒绝。封顶由角色公式声明；非暴击伤害目标也必须保留暴击率作为优化相关属性。验证见[赛维里安算例](../tests/severian-damage.test.js)与[浏览器 Worker](../webapp/e2e/severian.e2e.ts)。

- 默认角色来自可展示 catalog（优先 `data/agents.json` 顶层 `defaultAgentId`，隐藏或缺失时回退首个可见角色；下拉列表按 `defaultAgentId` 置顶）。老账号在 `defaultAgentId` 更新后通过独立键 `zzz-calculator.webapp.defaultAgentApplied.v1` 每账号一次性切换至新默认角色且保留既有角色配置，之后刷新与 Enka 导入/撤销后保持合法旧选择；角色切换后推荐音擎、核心技、影画、默认循环和默认 Buff 按新角色重新解析。音擎改装等级和影画等级夹紧到合法范围，没有核心技等级的角色允许 `none`。
- 计算支持单事件直伤、贯穿、锐化、异常、紊乱、自定义事件和角色 `defaultCalculationConfig`；影画变体取不超过当前影画的最高已配置等级；管理员默认循环载入后必须转换为运行态 `adminDefault`。
- 事件级 `stunned` 缺失默认 `true`，技能组引用展开时覆盖全部组内事件，各路径读取同一状态；目标配置不得保存全局 `stunned`，切换结算属性不得覆盖其他属性输入。
- 乘区归属必须保持[建模说明“乘区归属”](modeling.md#乘区归属)的语义：`stunDmgMultiplierBonusCapAlways`、`stunDmgMultiplierBonusFloorAlways`、事件级 `penRatio`、`damageRatioPct`、`anomalyDamageBonus` 的作用域与异放继承、`alienationCoefficientBonus`。独立算例须同时覆盖作用目标和排除目标；`anomalyVariant: polarizedAssault` 显示为“极性强击”。
- 伤害白盒来源溯源由计算核心（[core/damageWhiteBox.js](../core/damageWhiteBox.js)）在 `includeWhiteBox: true` 时装饰产出稳定 `key / group / details / sources / sourceGroups` 元数据，仅作展示审计，不得影响伤害公式、精度、持久化、compiled/dense、优化器或浏览器 Worker 路径。来源按属性维度分块汇总（带 `categoryLabel` 与分项合计），按固定核对顺序排列（基础白值 → 角色 → 音擎 → 驱动盘 → 套装 → 队友 → 场地/Boss → 手动）；音擎来源必须携带音擎本体名，套装标明 2/4 件套，核心技 A–F 同属性与同源同属性无差异多档规则自动合并；只保留单条规则自身 `item.condition`，不得将父级容器复合总说明下发到无关子规则。驱动盘主词条按 1–6 号位单独列出（`驱动盘x号位｜主词条 …`），副词条按完整词条名跨盘与跨套装合并（`驱动盘｜副词条 …`）并按目录 `statRules.driveDisc.sRankSubStatBaseStep` 折算基础 roll 数（单 roll 不显示“1 条”；非 S 级或无法映射回退按 1 条/词条计数）；`formulaLines` 可为空数组以避免详情弹窗与 `details` 重复渲染，但必须保留原始 `formula` 字段以兼容既有消费者。
- 异常掌控的百分比与固定点数不共用累加桶（取整算例见[爱丽丝](characters/alice_thymefield.md)）；音擎“空羽复归之诗”精 1 的 20% 默认异常增伤必须得到属性异常 `1.2`、紊乱 `1.0`、异放 `1.2`、耀变 `1.2`；“壳中之灵”只有以太伤害规则带以太属性要求，其异常增伤和紊乱增伤不得继承该要求；“谶羽之誓”使用默认作用域并额外要求装备者为 `lumiflux`。
- **局外取整、命破贯穿力拆分与展示/结算分离**（详见[建模说明](modeling.md#面板与单位)）：局外汇总后生命值向上取整、攻击力向下取整并保留 `rawPanel` 供白盒展示取整前后及来源溯源（不单独取整词条，不改防御/异常公式）；局内增量与直伤/贯穿结算保留小数（普通直伤局内含 Buff 保留小数为统一规则推断）。命破贯穿力在全部路径统一为 `局外贯穿力 = floor(局外整数HP × 0.1) + floor(局外整数ATK × 0.3) + 局外固定贯穿力` 与 `局内贯穿力 = 局外贯穿力 + 局内净生命增量 × 0.1 + 局内净攻击增量 × 0.3 + 局内固定贯穿力`（含动态修正、不重算局外、不重加固定项，保持 `exact-super-bound` 单调剪枝安全）。工作台 [PanelStatTable.vue](../webapp/src/components/PanelStatTable.vue) 局内 HP/ATK/贯穿力按近似整数展示（不误将局内生命一律 ceil，半值不推广至结算）；单次确定性伤害按一次跳字合计上取整供显示，保留理论值、期望与优化评分精度，不逐子段或全局合计上取整。照队友目录保留 `buff_7a09645b2f`（涌泉 5% 局外生命 + 满核心 +1000 攻击），独立拆分额外能力 `zhao.additional.cohesion`（队伍含强攻/异常/支援且照处于任意以太帷幕），调换队友与选人顺序无关且不向双人「仪玄+照」白送增伤，共享旧来源输入按字段兼容合并（不因新格式仅含覆盖率丢失旧生命输入）。
- 紊乱与乱流（语义见[建模说明](modeling.md#紊乱与乱流)）：按属性归属过滤，非风角色可添加乱流，风角色不能添加乱流或紊乱，紊乱不得使用风化；`elapsedSeconds` 的步长、保存归一化和计算精度读取目录项 `tickIntervalSeconds`，存储不得按基础时长截断。
- 异放保存为独立 `settlementType: "release"`，通用事件携带 `triggerActorRef`、倍率方案和唯一 `anomalySource`；新保存不得出现 `anomalyVariant: "release"` 或普通异常触发次数，旧事件与旧纯异放规则自动升级。当前角色作为来源读取实时面板，外部来源使用含角色、配置哈希、捕获时间、面板和修正参数的冻结快照，只有刷新才更新；敌人防御、抗性和事件失衡保持实时；不得实现 A+B 联合驱动盘搜索。
- 异放区间上界：固定套装异放评分内核只有在区间上界已实现时才能声明 `releaseIntervalBound: true`，该标记由 `compileForSetCounts()` 原样透传给严格优化器；搜索时还要检查组合评分方法是否可用，启用面板下限时也要能读取局外面板。缺少证明或必要方法时必须返回无限上界并禁止按此上界剪枝。“初始异常掌控→异常暴击率”的 clamp 公式与“初始异常掌控→异常增伤”的单调公式（含 `floor(x)` 与无上限线性形式）经白名单解析器证明单调后才可参与；其他动态公式、动态局外属性要求或无法证明的区间必须回退，并以 `releaseBoundFallbackReason`（`fixed-kernel-unavailable`、`dynamic-formula-unsupported`、`dynamic-out-of-combat-requirement`、`interval-bound-unsafe`）标明。固定套装评分还须通过普通评分对照、组合评分及适用的面板下限检查。试算失败分别记为 `mismatch`、`combined-mismatch`、`minimum-panel-mismatch`，抛出异常记为 `fixed-kernel-error`。失败的方案不得按异放上界剪枝。汇总多个套装或 Worker 时，只要有一个方案通过验证并启用上界，就保留启用标记，同时保留首个回退原因。该性能修复不得改变伤害语义。
- 异放影画语义见[建模说明](modeling.md#伤害与评分域)；最低影画必须同时约束方案列表、维护事件校验和实际计算，七档常量必须在普通、预览、白盒、编译及区间路径保持一致。入口：`test:nangongyu-damage`、`test:maintenance-validation` 与[浏览器回归](../webapp/e2e/nangongyu-release.e2e.ts)。
- 锋御域由 `core/sharpDamage.js` 统一处理，规则见[克拉蕾](characters/claret.md)。
- 默认 Buff、影画 Buff、用户手动取消项和 runtime 输入分别保存；Buff 弹窗只编辑草稿，确认后才应用，取消必须无副作用。
- 工作台自定义 Buff 由单一定义表 [core/customBuffDefinitions.js](../core/customBuffDefinitions.js) 驱动，只允许新建面向用户的精简白名单（桌面端采用常驻分类属性网格、别名搜索、面板 3×3 基准矩阵与 `固定防御力` 常用入口；技能定向不暴露无招式来源的 `disorderDamageBonus`）：六属性伤害加成必须分别保留；六属性版贯穿增伤、属性暴击伤害、属性无视防御、属性减抗和属性抗性无视不得在菜单中展开六选一；“全属性减抗%”与“当前属性减抗%”对称提供于全局与技能定向，当前属性减抗/抗性无视在新建时按唯一招式属性或当前结算属性预选、保存后固化为单属性字段（流明继续隐藏抗性选项），`enemyDefIgnore` 保留独立身份；每条自定义 Buff 自身保存 `enabled !== false` 独立启停（不混入 `selectedBuffIds`）与规则级覆盖率（界面 0%–100%、底层 0–1，接入计算核心原生覆盖率与白盒来源通道，未声明覆盖率的旧规则忽略残余注入，显式声明时按字段合并并保留 `0%`），工作台/弹窗计数与计算统一按启用项统计；存在生效的负值自定义增益时，精准优化器自动关闭 `safeForSuperBound` 与 `strictMonotonic` 安全回退穷举（停用或 0% 覆盖率不触发）；“异常掌控超过 140 时每点转异常精通”和“初始异常掌控超过 100 时每点转异常暴击率”不得向用户开放（后者在维护端也只能用于“异常目标 + 异放”）。维护端必须继续提供全部明确属性字段和阈值类型，计算核心及存量自定义 Buff（含隐藏旧属性、多效果组合与旧版全属性减抗）不得因用户白名单收窄而丢失兼容或有损回填；所有战斗增益属性须在三分类守门表中显式归类。
- 按[队友自动选择](modeling.md#teammate-selection)交叉验证[默认配队](../webapp/src/utils/teammateBuffPicker.test.ts)、[弹窗](../webapp/src/components/BuffPickerModal.test.ts)、[导入](../webapp/src/utils/enkaTeammates.test.ts)和[维护草稿](../webapp/src/components/maintenance/maintenance-model.test.ts)。改名不影响已指定的来源与影画。给旧核心加二影要求，导入核心 5 级时即使达到二影也不得自动勾选。
- [音擎旧档](modeling.md#engine-compatibility)未填层数时，组内每项都要取默认值。仅第二项写 0 层，配 0%、50%、100% 覆盖率时，[普通计算与保存回读](../webapp/src/stores/build.test.ts)必须保留零层。用对应新档核对评分与完整前十。
- 队友音擎 Buff：每个已勾选项独立选择合法范围内的精修等级，新勾选和缺失默认精 1，取消勾选和批量移除同时清理等级引用与 runtime。等级以 `{ id: "wEngine:<engineId>.team", sourceCategory: "wEngine", sourceKind: "wEngineTeam", wEngineModificationLevel }` 轻量引用保存在 `combat.addedBuffs`，同时保留 active ID 与引用，合法的旧 `addedBuffs`-only 引用恢复为启用；构建输入投影为 `combatBuffs.wEngineTeamModificationLevels[buffId]`；“自定义 N 条”只统计 `sourceKind === "custom"`。
- 配置技能循环与目标：角色当前普通技能等级覆盖存量事件的等级快照，核心技等级覆盖核心技事件快照；单个技能伤害、贯穿伤害或异常伤害模式下不得从事件列表新增、复制或删除事件。默认方案只读行以正常文本色展示中文静态值（含只读失衡状态），不得用低对比度禁用控件伪装只读；自定义循环允许逐事件切换失衡、次数与暴击模式，保存前必须等待本地持久化完成。
- 怪物防御与 Boss 目标联动：默认目标预设与 Boss 目录 `target.defense` 支持大于等于 `0` 且最多保留 `1` 位小数（常规 Lv70 口径：正常 Boss `952.8`、低防怪 `476.4`、高防怪 `1588`）。工作台启用 Boss 敌情 Buff 时，由 `effectiveTargetConfig` 自动派生采用该 Boss 的防御与六属性抗性而不覆盖底层自定义 `targetConfig`（取消 Boss 选择即恢复原自定义值）；显式切换为自定义目标时，必须复制当前有效防御与六属性抗性并同步移除该 Boss 敌情 Buff 及其运行时参数，防止残留隐藏敌情效果。
- 角色、音擎和 Buff 来源已有图片时显示真实资源；所有 catalog `/assets/...` 引用必须在构建时验证存在。

## 目录与维护

- 角色推荐主词条按 [4、5、6 号位的合法词条池](../data/stat_rules.json) 分别校验。维护页读取目录元数据，服务端读取自身已加载的目录。请求体附带的词条池不能改变校验结果。错位时返回 400 并指出号位与条目，文件、历史和版本均不变。版本已过期时优先返回 412。允许缺省、明确清空以及合法的旧格式。见[真实写入回归](../tests/agent-maintenance-api.test.js)。
- 推荐字段 `mainStatLimits` 或旧字段 `mainStats` 误存为字符串、数字、布尔值或数组时，打开草稿保留原值并提示格式错误，修正前不得保存。重新选择或明确清空时，只修复推荐主词条，保留其他字段的修改。见[编辑器纠错回归](../webapp/src/components/maintenance/editors/AgentEditor.test.ts)。
- 新建角色在首次提交前把内部编号保存到草稿，恢复后沿用相同编号和条件创建请求。未提供编号的直接 API 请求仍由后端分配。保存或删除时连接中断、回执无法解析或缺少成功凭据，维护页提示核对并阻止再次提交。明确已落盘但目录刷新失败时只允许重试刷新。
- 目录规范化成功但元数据构建失败时，同一请求的目录和元数据缓存一起失效。重试必须能重新下载，迟到的旧请求不能清除新缓存。

`test:production-deploy-manager` 按 UTF-8 字节分别核对磁盘文件和维护保存结果的 1 MiB 上限。角色、技能目录只紧凑排版，保留键序、数组顺序、值和单个末尾换行，再次保存应逐字节一致。保存后的文件和成功刷新后的目录响应分别在占用达到 85%、90% 时提醒，超过发布限制不阻断本地保存。容量提示不能覆盖历史恢复和刷新失败信息。`test:catalog-loader` 单独核对未压缩目录响应小于 4 MiB。模拟 gzip、浏览器实际传输、JSON 解析和重建索引分别记录，浏览器测量见[优化器基准](#优化器)。

验证入口：[维护校验](../tests/maintenance-validation.test.js)、[角色 API](../tests/agent-maintenance-api.test.js)、[维护界面](../webapp/src/views/MaintenanceView.test.ts)、[真实浏览器保存](../webapp/e2e/agent-maintenance.e2e.ts)。布局细节见[布局契约](frontend-layout-contract.md)。

**资源与界面**

- 维护页覆盖角色、角色技能、音擎、驱动盘套装、异常/紊乱、队友 Buff、场地 Buff 和 Boss Buff 八类资源（`systemBuffs` 不在导航显示），使用结构化表单：界面、搜索结果和保存预览不得显示或编辑内部 ID，不得恢复可编辑原始 JSON（角色技能维护器可在默认折叠的“技术信息”中只读显示 ID），不得合并成按字段名推断行为的通用递归编辑器。
- 角色默认计算方式区分“自定义”“最大化单个技能伤害/贯穿伤害”“最大化异常伤害”；技能倍率引用使用技能表、大类、招式和倍率行级联。默认循环根配置固定为 0 影，附加方案只能用未占用的 1–6 影并按等级排序；新增影画方案复制当前循环、重建全部事件 ID 并同步重映射 `selectedEventId`；删除目标事件后选择相邻事件，最后一个事件不可删除；弹窗取消不得修改角色草稿。
- 新建请求允许省略顶层 ID，后端校验前补齐顶层与嵌套 ID，已有 ID 不变；场地 Buff 按玩法、版本、期数和名称生成稳定 ID。异常资料读取 `anomalyEffects.effects` 并按 `settlementType` 区分 `attribute`、`disorder`、`turbulence`。

**增幅目标与规则**

- 增幅对象区分“常规属性/全局效果”“异常目标”“指定角色招式”“通用技能大类”“通用招式标签”。异常目标保存 `target.kind: "anomaly"` 和当前支持的结算类型；可选 `target.releaseTargets`（每项由 `agentId` 与 `profileId` 组成），非空时只能选单一异放结算并按触发者与方案身份匹配，空数组或缺失表示全部异放。
- `anomalyEffects` 缺失或空数组表示命中该结算类型的全部具体异常，非空才是精确白名单，保存和 API 返回省略空数组；异放的筛选指原异常，不筛选触发者或倍率方案；切换异常目标的结算类型必须重置为全部，离开属性异常时清除异常形态；异放定向规则不得伪装为普通异常形态。
- 校验上下文携带完整角色清单（维护页用目录角色并以当前草稿替换同一角色，保存接口用数据文件角色并以清理后的草稿替换），同一次保存中新增的异放方案必须能被引用。
- 队友增益的表单和保存接口按同一异常目录核对目标。只选乱流时，原异常限定为[乱流目录中的非风基底](../core/anomalySettlement.js)，包括烈霜，排除风化。留空表示全部合法基底。属性异常、异放及包含它们的混合结算仍可选风化。
- 标签模式支持多选，同一规则的标签按 OR 匹配，不得与指定招式或通用大类混用；合法标签白名单以 [core/skillTargets.js](../core/skillTargets.js) 的 `SKILL_TAGS` 为准。维护页与自定义 Buff 不得显示或新建 `moveIdPrefixes`，自定义 Buff 不得暴露缺少异常目标选择的 `anomalyDurationBonusSeconds`。
- 技能目标回归须定位到资源、所属条目和具体效果。交换两个不同效果的目标也应失败，有稳定标识的效果调整顺序仍须通过。维护清洗和队列的纯测试通过 `node tests/maintenance-pure.test.js` 单独运行，不读取目录或恢复维护历史。
- 每个招式必须保存合法 `skillType`，可选 `skillTags` 只能来自白名单且不重复；类型和标签不得根据中文名称或 ID 推断；冲刺攻击属 `dodge`、强化特殊技属 `special`、支援攻击属 `assist`，连携技与终结技独立匹配；同一角色的一个类型不得拆到多个技能目录；已知旧 ID 前缀在工作台加载、运行时匹配和维护保存前自动迁移，未知前缀阻止保存并给出可操作错误。招式名以“终结技：”开头的招式必须保存 `skillType: ultimate`（分类仍可为 `chain`），由 `test:skill-targets` 作目录一致性检查，不作为运行时推断；写成 `chain` 会让通用终结技增伤漏算、通用连携技增伤误算。名称以“冲刺攻击：”“强化特殊技：”“快速支援：”“支援突击：”“闪避反击：”开头的招式必须分别带 `dashAttack`、`exSpecial`、`assistAttack`、`assistAttack`、`dodgeCounter` 标签，同样由 `test:skill-targets` 检查；漏标会让以标签为目标的音擎和套装增伤漏算。
- 角色条目的头像路径保存在 `images.portrait`（维护页编辑器绑定该字段），不使用队友条目的 `images.icon`；由 `test:maintenance-validation` 检查全部角色。
- 影画 Buff 由所选影画等级自动启用（工作台逐级加入不高于当前影画的条目），不读取 `defaultChecked`；维护校验拒绝 `defaultChecked: true`，维护页不提供该开关，`test:maintenance-validation` 同时检查现有目录。技能来源 Buff 才使用 `defaultChecked: true`；核心被动与额外能力缺省为启用，存在施加者等无法自动确认的条件时可显式设置 `defaultChecked: false`，新选队友时保持关闭。
- 每个未隐藏的角色和音擎必须有 Enka 映射（`test:enka-import` 检查）；映射由 `scripts/update-enka-metadata.js` 在固定的 `ENKA_METADATA_COMMIT` 上生成，Enka 官方名与目录名不同的角色在 `core/enka-import/aliases.js` 登记覆盖，不手改生成文件。
- 不得显示或新建旧“适用范围”、伤害类型、伤害属性或技能限定筛选；新保存的规则不含 `appliesTo`（技能范围用 `target.kind: "skill"`，异常范围用 `target.kind: "anomaly"`，属性限制用明确的属性类型，多属性效果拆成共享层数的多条规则）。运行时继续计算旧 `appliesTo` 浏览器状态；可无损转换的筛选在保存前迁移，`damageKinds`、`anomalyEffects` 等无法无损转换的筛选保留读取兼容但阻止落盘并提示重选。
- 驱动盘 2 件套：普通面板型固定按局外面板效果校验，仅 `target.kind: "skill"` 的定向规则按局内事件增幅校验，凑齐后自动注入、不需活动 Buff ID；2 件套的非技能目标不得借伪造 `scope: "inCombat"` 写入事件规则。4 件套的 `selfBuff`/`teamBuff` 固定按局内 Buff 校验，无显式范围时必须允许技能增幅、事件增幅和 Buff 修饰器；清洗后的驱动盘数据省略 `scope` 与 `appliesToOutOfCombatPanel`。
- 效果规则可独立保存条件、持续时间、冷却时间、覆盖率、层数、`requirement.specialty` 和 `requirement.attribute`；时间字段不得自动推算覆盖率，缺失按 100%；团队效果的 `exclusiveGroup` 保证同组只结算一次，当前装备者的原始朋克效果优先于外部队友副本，忽略明细说明同名去重原因。
- 覆盖率只能配置在单条 `effects[]` 规则上：维护页逐规则开启并以 0%–100% 维护 `default`，运行时与持久化存储保持 0–1 小数（`min/max/step` 缺省 `0/1/0.1`），工作台全部 Buff 作用域（角色/音擎、队友/共享装备、场地/Boss）及优化器 4 件套触发规则界面统一按 0%–100% 转换展示；未开启的规则按 100% 计算并忽略运行时注入；旧父级 catalog/runtime 覆盖率读取兼容并迁移到各子规则，新保存不再写父级字段。
- 定向 `dmgBonus` 的维护文案为“技能目标伤害加成%”，`skillMultiplierBonus` 为“技能倍率加算%”，各界面不得混用。
- 技能组的 `defaultCount/minCount/step` 由系统固定为 `1/0/1`，技能组不保存也不执行最大次数；`eventCountRange.max` 只用于单条倍率行的真实机制上限，聚合后的次数不得重复套用单组上限（算例见[11号](characters/soldier_11.md)）。共享层数组通过中文显示名选择或新建，复制时重建组标识并保持范围内共享关系。
- 音擎 `effect.description.zhCN` 是纯展示文案：数值按精炼 1→5 用 `/` 枚举全部五档并与 `modificationValues` 一一对应（百分比逐档带 `%`，点数类整组只写一次单位）；禁止 `25%-35%` 这类区间写法；固定阈值（如“暴击率超过100%”）不属于精炼档位。图片来源与 `sources[]` 分开编辑，多条来源增删和往返不得相互覆盖；音擎与驱动盘效果可维护现有条件、持续时间、分段文案、覆盖率和 Buff 修饰器。
- 角色可维护 `importantSubStats`（取值限定为驱动盘副词条池属性标识，去重）与 `importantPanelStats`（同时作用于局外与局内面板；命破角色可选项含 `sheerForce`，锋御角色含 `lacerationDmg`）：只用于展示高亮，不得进入伤害计算、优化器、评分或排序；空数组保存时省略，旧数据缺少字段按未配置处理。
- 角色推荐优化目标 `preferredDriveDiscs.defaultObjectiveMode`（`damage` / `priority`）与 `preferredDriveDiscs.optimizationPriorities`（固定 `value > 0` 或动态 `targetSource: { kind: "mechanismCap", mechanismId }`，语义见[建模说明](modeling.md#优化与持久化)）由 [maintenanceValidation.js](../core/maintenanceValidation.js) 校验：模式枚举合法且禁止 `defaultObjectiveMode: "priority"` 配空属性规则、最多 5 项（最多 4 条属性规则）、仅允许单次且位于末位的 `output`、特性受限的局外属性白名单、`maximize` 后禁重、`reach.value` 须为正有限数字（拒绝布尔等非数字类型），以及 `mechanismCap` 引用存在性与封顶可解性（含 `derived` 规则的 `sourceStat` / `ratioSource` 一致性，公式 `source.min / max / integer` 导致无法封顶时校验拒绝）。服务端（[backend/server.js](../backend/server.js) `cleanPreferredDriveDiscs` / `cleanOptimizationPriority`）按字段清洗并保留无效结构供校验报错，支持保存回读；维护页保存预览（`maskedPreview`）对内部 ID 脱敏并转为中文模式/目标与机制名；角色复制新建（`cloneForCreate`）同步重映射 `mechanismId`、`targetMechanismId` 与 `effectId`；共享机制被 `optimizationPriorities` 的 `mechanismCap` 引用时，前端（`SharedMechanismEditor.vue`）与后端（`sharedMechanismCatalogReferenceIssues`）均阻止删除。

**队友 Buff**

- [队友技能成长](modeling.md#效果来源与目标)在 2→3、4→5 影及降档时，即使勾选项不变，也必须同步更新卡片、面板、白盒及优化评分。普通面板和自定义面板按相同的两个队友槽位读取影画，切换档位只触发当前面板重算。切换档位必须保留生命值和覆盖率，不得串用主控或另一队友的影画。验证见[队友计算](../tests/teammate-team-effects.test.js)、[队友弹窗](../webapp/src/components/BuffPickerModal.test.ts)和[浏览器优化](../tests/browser-local-compute.test.js)。
- 共享状态附加项`followBuffCoverage` 在目标关闭、目标覆盖 0%、50% 与 100% 时分别验证归零、归零、折算一次和完整生效；不得将预览结果写回运行时输入，且须保留显式手填 0。验证潘引壶一影与气绝、核心关闭下的六影贯穿修饰、苍角独立的加攻与冰伤、凯撒二影同侧增强。详见[4B 隔离浏览器测试](../webapp/e2e/shared-mechanism-phase4b.e2e.ts)。
- [千夏六影](characters/qianxia.md#六影暴击覆盖率)的必暴仅作用于命中的技能，不得改变面板和异常暴击率。基础 60%、半覆盖时技能有效暴击率须为 80%。同状态暴伤也为半覆盖时，期望伤害须等于两个完整状态伤害的均值。普通暴击率加成和强制暴击、非暴击模式保持原义。验证见[千夏回归](../tests/qianxia-damage.test.js)与[共享机制测试](../tests/shared-mechanism.test.js)。
- [共享辅助机制](modeling.md#效果来源与目标)的定义只录入一次，链接落盘不重复写入公式。保留旧开关和来源，验证主控实际等级、队友影画、受益人差异、来源冲突、显式零值、关闭与部分覆盖、同人排除、维护单条保存和无主控队友。修改一处定义必须影响所有引用方。仅供队友使用的效果不得回流主控。入口见[共享机制测试](../tests/shared-mechanism.test.js)、[维护接口](../tests/maintenance-api.test.js)、[角色计算回归](../tests/pan-yinhu-damage.test.js)、[前端输入兼容](../webapp/src/utils/sharedMechanismCandidates.test.ts)和[4B隔离浏览器测试](../webapp/e2e/shared-mechanism-phase4b.e2e.ts)。
- `scaleFormulaParameterByCoverage` 必须把来源规则覆盖率应用到计算用目标公式参数，运行时输入不被改写。维护校验拒绝不存在的来源/目标规则、非公式目标和未声明参数；共享机制模板的来源效果 ID 按来源消费者 `effectIds` 映射，显式跨 Buff 来源在模板中拒绝。丽娜的潜能穿透与攻防公式在覆盖率 `0/0.5/1` 下读到一致的穿透增量 `0/0.8/1.6` 个百分点。验证见 `test:shared-mechanism`、`test:maintenance-validation` 与 `test:rina-damage`。
- 卡芙卡队友感电延长只在用户选择“卡芙卡施加”时对相应紊乱/乱流规则生效。新选队友默认关闭，旧配置已保存的勾选保留；“格莉丝或未知来源”不延长。延长不得改变属性感电默认 `10` 跳。工作台来源声明取消、应用和重开由隔离浏览器回归覆盖。
- 影画决定等级的队友技能不得再显示手动等级输入。导入、刷新和显式重置均不得恢复旧等级，且必须保留独立覆盖率（含 0%）及队友面板输入。验证见[导入同步](../webapp/src/utils/enkaTeammates.test.ts)及[浏览器保存回读](../webapp/e2e/enka-teammate-sync.e2e.ts)。
- 队友角色分组在角色层保存合法 `attribute` 与 `specialty`，新增或保存时必填，`/api/catalog` 与 `/api/meta` 完整保留。两个槽位不能重复，保留特性筛选、中英文及拼音搜索。常规增益后按等级列出可见影画增益，可逐项勾选。无完整资料时核对普通增益和潜能默认值、升降影画、手动取消及调档。
- [队友资料刷新](local-data.md#队友导入与手动选择)必须区分抓包、快照和 Enka 标签，无有效资料不显示。换绑后旧 Enka 失效，当前账号快照保留。首次从管理员默认接入时不得把默认未选项当成手动取消。分批与一次导入应保留相同的旧勾选。手动影画和导入不同，首次与再次刷新的增益应一致，见[同步用例](../webapp/src/utils/enkaTeammates.test.ts)。
- [队伍弹窗](../webapp/src/components/BuffPickerModal.test.ts)中改影画不得把联动结果写成 `enabled:*` 手动键，单独手选后刷新要保留。重置按钮应说明可用条件，当前配置无差异时禁用。分别验证[取消与应用后回读](../webapp/e2e/enka-teammate-sync.e2e.ts)，保留场景输入及 0% 覆盖率。
- 槽位按账号和角色保存，替换队友只清理原队友的选择及运行时输入；旧配置超过两名队友且无槽位状态时，打开角色或环境作用域弹窗不得触发清理，进入队伍配置前先通过只读预检提示用户确认（取消返回不改写存档，确认后保留自身及自身音擎 Buff 并持久化重置其余）；保存失败恢复原配置并允许重试，确认整理成功后取消队伍弹窗不得撤销已完成的迁移。队友 Buff 支持删除当前 Buff 和确认后删除整个角色组；旧版 `zzz_maintenance_vue_draft_v1` 草稿可迁移到结构化草稿。

**协议、并发与安全**

- 只有角色维护优先恢复本标签的角色草稿。其他七类资源继续共用原来的本地草稿。清除网页数据或完整恢复成功后使旧标签副本失效，失败回滚保留原草稿。读取标签副本损坏时回退共享备份，共享存储异常时保留可用的标签副本。一个标签页保存或放弃不能误清另一页的新稿。关闭标签页后仅有最近一份共享后备，其他编辑随后覆盖该后备时，已关闭页的多份草稿无法全部恢复。用同一浏览器上下文的两个标签页验证冲突恢复和选边，独立浏览器上下文另测远端版本冲突。
- 跨资源引用使用可搜索的可读名称选项，复制条目重建拥有的嵌套 ID 并重写范围内引用。八类资源均支持新增、复制、编辑、校验、保存、删除、删除确认、未保存离开提示和本地草稿恢复。
- 保存或删除后重新获取完整 `/api/maintenance/catalog`。仅浏览器回读失败时，重试只重复 GET。文件已替换而运行目录重建失败时，服务端核对目标文件内容，确认后返回 `catalogRefreshRequired` 并保留上次完整公开目录和 ETag。此时重试先调用受维护权限和写入队列保护的 `POST /api/maintenance/refresh-catalog`，成功后再 GET 完整维护目录。刷新不得重发资料写入或重复记入角色历史。无法确认文件内容时保留草稿，停止重复提交，提示先核对磁盘。
- 技能目标的固定增幅读取核心校验允许的属性。终结技可用暴击伤害和各属性减抗。技能选项与可保存的属性须双向一致，异常专属选项不应出现在技能列表，旧值不得因打开编辑器而被改写。
- 目录加载共享进行中的请求和成功结果。接口与静态来源均失败后，下次加载可重试。显式失效后，旧请求的成功、报错和结束均不得改变新目录和加载状态。
- catalog 文件的 read-modify-write 串行执行并通过同目录临时文件原子替换。角色维护返回独立 `agentRevisions`：更新/删除用 `If-Match`，新增用 `If-None-Match: *`，版本在写入队列内以最新磁盘资料验证，缺少条件返回 428、过期返回 412；其他资源沿用原协议。
- 角色旧草稿采用基础快照、本机修改、最新资料三方合并（对象逐字段合并，数组整体；冲突显式选择；缺基线或角色已删除时保留草稿并阻止写回；v5 草稿保留冲突选择，失败和刷新不丢修改）。角色维护历史保存在 Git 忽略的 `data/.agent-history/`，每角色保留最近 30 次变更及前后快照；预写历史失败不得修改角色，落盘后完成标记失败应报告已保存并在后续恢复。
- 服务默认只监听 `127.0.0.1`；维护写入拒绝非 allowlist 的跨源 Origin（含 DNS rebinding），公开域名通过 `MAINTENANCE_ALLOWED_ORIGINS` 授权。维护关闭时 `/maintenance` 与 `/maintenance.html` 返回 404、维护 API 返回 403、导航隐藏入口；开启时 `/maintenance` 提供 Vue 页面，`/maintenance.html` 以 308 跳转到 `/maintenance`。

## 本地数据与账号

验证入口：[完整备份](../webapp/src/runtime/personal-backup.test.ts)、[IndexedDB 备份](../webapp/src/runtime/personal-backup-indexeddb.test.ts)、[备份恢复浏览器流程](../webapp/e2e/personal-backup.e2e.ts)、[存储兼容](../webapp/src/stores/local-store-indexeddb-compat.test.ts)、[导入事务](../tests/drive-disc-import-transaction.test.js)、[撤销](../webapp/src/runtime/drive-disc-import-transaction.test.ts)、[配装保存锁](../webapp/e2e/drive-disc-loadout-save-lock.e2e.ts)。

- [工作台初始化与重试](local-data.md#工作台初始化与提交后异常恢复)要延迟首次保存和队友同步，分别验证换人、同一轮切回原角色和当前角色真实失败。旧请求不得解锁优化或遗留错误，当前错误可重试。等待读库不丢第二套方案，读完才判定是否回退。见[会话测试](../webapp/src/workbench/workbenchLifecycle.test.ts)。
- [另一标签占锁时](../webapp/e2e/drive-disc-loadout-save-lock.e2e.ts)，改影画后切走再切回，释放锁并刷新仍应保留最新选择。[排队与双写](../webapp/src/stores/build.test.ts)分别验证外部更新不会被覆盖、保存失败可重试、未通过校验的弹窗草稿不回填。

**备份、撤销与缓存**

- 完整个人备份覆盖全部账号库存、套装预设、绑定、角色计算配置和应用设置，范围由统一的 `isAppStorageKey` 定义；库存 fallback 原串与无关站点键不得进入备份，恢复也不得删除或改写无关站点键。恢复先预览并核对数据指纹，确认前下载恢复前副本，经 `personalDataRestore` 事务日志写入，失败回滚、启动时恢复中断日志；存在日志时，除恢复事务自身外任何库存写入和“清除浏览器数据”必须被拒绝。坏库存 fallback 只有显式恢复且原始字符串未变时才可替换。细节见[本地数据](local-data.md#完整个人备份)。
- 普通导入撤销只允许当前账号最近一次成功 JSON/扫描导入；预览和确认都检查导入后状态指纹，相关驱动盘、配置或套装引用变化时拒绝（仅切换当前角色不受影响）；复用导入事务，失败回滚、中断恢复和冲突提示保留，成功后清除撤销记录。细节见[本地数据](local-data.md#撤销普通导入)。
- 优化结果刷新缓存（`zzz-calculator.webapp.optimizer-results.v1`，版本见[本地数据](local-data.md#优化结果缓存)）恢复时必须核对缓存版本、计算语义版本、目录指纹与每张盘的内容指纹，任一变化时不得把旧结果标为可用，同时保留用户输入与优化配置；算法标记缺失、为空或非当前精确算法，或未明确声明开启白名单安全上界剪枝、或约束语义版本非 4 时拒绝复用。单个方案损坏或名次无效时跳过该方案，修正选中名次不得改变自选或已有套装模式。缓存损坏或写入失败只能丢弃缓存；没有可恢复缓存且界面仍处于“优化结果”模式时，临时显示“自选”，保留「重新优化」按钮，不弹出或展示失效提示。切换角色、重试换人写入和草稿校验失败后仍保留原存档模式与排名，主动编辑后按新选择保存。细节见[本地数据](local-data.md#优化结果缓存)。
- 账号新建、改名、切换和删除必须防重复提交，失败时保留名称草稿或删除确认，旧账号列表加载结果不得覆盖后发操作，陈旧读取返回后必须落定加载状态。切号同步失败后不得靠迟到摘要解除错误，也不得向另一账号写入旧仓库草稿。详见[账号与优化任务隔离](local-data.md#账号与优化任务隔离)。`switchAccount` 必须在同一全局锁内同步更新库存 `currentOwnerId` 与 `CURRENT_ACCOUNT_STORAGE_KEY`，`buildStore` 持久化必须核对 `loadedOwnerId` 与单角色配置基线以拦截跨标签页切号后的迟到写入（仅同账号切角色允许已排队写入完成且不得回拨当前角色指针）。工作台优化任务与已完成结果必须绑定账号（`completedOwnerId`）、角色（`completedAgentId`）、请求代号和目录内容指纹：切换上下文、离页切号、重置、取消、错误或 Worker 终止后，旧任务的成功、错误、进度、预估消息与异账号内存结果一律丢弃，等待中的 Promise 必须结算，临时结果不得保留或写入缓存；搜索进度可携带当前 Top 10 快照但只能展示，不能保存或锁定，只有完整结果才可自动选中方案；离开工作台时仅在仍有进行中任务时终止并结算。

**读取、存储与导入**

- 库存 localStorage fallback、构筑选择、账号选择和优化设置的 JSON 解析失败必须保留原始内容并阻止相关保存，键不存在才使用默认值；页面提供原始内容导出入口，不得自动猜测或修补；扫描器偏好和维护草稿沿用各自的读取与恢复边界。
- 账号、当前账号、驱动盘、导入记录和套装预设继续使用既有 IndexedDB `zzz-calculator-user-store` 与 localStorage fallback `zzz-calculator.userStore.v1`，不迁移结构或键名；旧构建选择键 `zzz-calculator.homeSelection.v1` 继续用于尽力恢复；`zzz-calculator.webapp.build.v1` 的兼容保存必须透传未知角色字段和自定义事件字段，未来版本写入的异常来源快照、异放触发者及原异常来源引用不得被旧版删除。
- 驱动盘加载、Scanner 导入、Calculator 原生备份导入、直接 upsert 与保存必须复用同一套装规范化器：精确中文 `setName` 已在别名表中时，空 `setId` 或 `scanner-set-*` fallback 补为正式 ID，正式 ID 缺少 `canonicalSetName` 时补全；未知名称与自定义非 Scanner ID 保持原样。首次加载迁移只允许改变命中盘的 `setId` 和 `canonicalSetName`，不得改变仓库版本、顶层时间戳、盘数量与顺序、盘 ID、指纹、词条、锁定、装备、专属/排除、来源/raw、导入记录、账号、套装预设引用或未知扩展字段；重复加载不得再次写；IndexedDB 在同一 `readwrite` 事务内读取、转换、写回并等待完成，localStorage fallback 在无异步间隙的最新值上转换；持久化失败时当前页面仍使用内存补全结果，原始记录不被破坏；不得要求重新扫描或导入，不得变更 Helper、Scanner、manifest、协议、原生包或 IndexedDB schema。
- 驱动盘仓库始终按当前账号隔离，手动 1–6 号位、套装预设和优化结果互不复制或串改底层驱动盘。导出包含当前账号全部驱动盘且不受搜索、槽位或主词条筛选影响，不含其他账号或套装预设；原生文件使用带版本号的 `zzz-calculator-drive-disc-export` 格式，移除 `ownerId` 和派生指纹，回导时重算指纹并归入当前账号。原生导出文件与扫描器 JSON 共用导入预览和确认流程：同账号同 ID 记录原位更新，完整重复回导不新增副本，同内容不同 ID 的原生记录可在空账号中完整恢复；未知原生版本和损坏结构明确拒绝，不降级为扫描器数据解析。
- 游戏官方数字 ID 双向映射以 `data/enka_zzz_mapping.json` 与 `core/enka-import/teammate-identities.js` 为单一事实源，经 `loadCatalog` / `normalizeCatalog` 统一分发给服务端、浏览器与 Pages 静态构建（`gameIdMapping` 精简可序列化，`gameIdIndex` 非可枚举派生），不修改现有内部主键、不侵入维护页存储。开放账号快照格式 `zzz-calculator-account-snapshot` v1（规范见[导入导出格式](import-format.md)）同时支持驱动盘、音擎、主 C 角色与仅收录在队友 Buff 目录的角色（`teammateOnly`）：必须走既有账号锁与两阶段事务/撤销管道，按账号隔离持久化 `accountSnapshotImportState`，`teammateOnly` 角色写入队友历史与驱动盘配装但不得污染 `buildSelection.byAgent`；「仅驱动盘」模式不得清空既有队友历史；删号与撤销必须同步清理或回滚 `accountSnapshotImportState`（并向后兼容旧撤销日志）；导出账号快照同时覆盖已配置主 C 与合并后完整的目录可见队友（A 类队友，主 C 优先占位盘位防冲突），不透传未建模且未入队友目录的 B 类角色；使用独立 `provenance.accountSnapshot`，不得伪造或覆盖 `provenance.enkaZzz` 与 Enka UID 绑定，不得清空用户手工配置的队友、Buff、事件或敌人设置；抓包与普通单账号文件覆盖模式均必须拒绝空盘快照清空库存（`PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED` / `ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED`）及早于水位线的旧抓包快照，抓包与单账号文件预览修改参数期间必须锁定提交直至新预览计划落定，同 `(captureTaskId, snapshotSeq)` 收据必须校验摘要一致并幂等去重（详见[抓包导入](packet-capture.md)）；`zzz_wiki_2121` 主名为「荆棘玫瑰」并保留「棘刺玫瑰」历史别名兼容且不破坏老盘指纹与幂等读。验证入口：[数字 ID 映射](../tests/game-id-mapping.test.js)、[账号快照导入](../tests/account-snapshot-import.test.js)、[快照事务](../webapp/src/runtime/account-snapshot-import-transaction.test.ts)、[快照浏览器回归](../webapp/e2e/account-snapshot-import.e2e.ts)。
- 扫描器导入先展示差异，“同步删除缺失盘”只能在确认流程中显式启用；删除驱动盘、套装和账号必须展示影响范围，当前账号不可直接删除。扫描器本地/云客户端选择、Helper 连接、包准备进度、取消和导入结果保留；扫描 payload 与 manifest 由自动化测试锁定。

**优化结果一键锁定**

- “一键锁定”只处理当前选中方案的六张驱动盘，为当前角色写入 `reservedForAgentId`（与单盘专属锁一致，不是游戏内锁定标记，不处理其他方案、账号或角色的盘）。执行前按当前账号仓库最新记录确认 1–6 号位六张盘都存在，缺盘、失效或无当前角色时不可操作；六张盘均已专属当前角色时按钮切换为“一键解锁”，整批解除本方案的专属，写入前按最新库存核对归属，任一变化则整批停止并提示刷新，不解除其他角色专属，也不改主动排除记录或游戏锁定字段。
- 任一盘已专属于其他角色或被当前角色主动排除时，首次操作整批不写入，界面列出冲突盘、槽位及原专属角色或排除状态，用户确认后才整批更新，取消不产生修改；确认后的写入复用现有批量持久化路径，保留其他角色排除记录与无关字段，写入期间禁止重复操作，失败不显示成功也不遗留部分更新，成功后单盘与整套状态一致且刷新可恢复；不得触发新一轮优化、改变方案排名或把盘复制为新记录。槽位展示关系见[驱动盘布局](frontend-layout-contract.md#工作台)。

## 优化器

- [混合事件和多套装回归](../tests/fixtures/optimizer-linear.js)核对直伤、属性异常与紊乱合计的前十，以及不同核心等级的精通转化和优先级达标后的次序。多个四件套分支可在合榜后按各自的计算设置补齐详情。仅在单次计算内复用来源信息，外部冻结异放的来源独立处理。补齐详情期间必须能响应取消。
- 评分方式必须先核对数值，结果不符或非有限时仍立即回退。候选超过 768 种且具备专用搜索条件的串行伤害任务，保留可用专用上界的评分方式。单次评分耗时无法衡量可排除的组合量。其他任务的首轮计时若不利，可扩大样本复测一次。

- [固定套装上界回归](../tests/fixtures/optimizer-linear.js)由 `test:optimizer-safety` 执行。单一伤害目标的串行搜索在预计组合超过 768 且已有有效前十门槛时，才可使用[按整张盘计算的上界](modeling.md#优化与持久化)。通过 `linearBoundPlans` 确认实际启用。同步与异步均须对照完整前十、详情和组合数，覆盖最低面板、跨门槛增益、独立异常与紊乱和指定暴击。小仓、关闭专用评分、分片、属性优先、未支持的条件及负面板需覆盖回退。贯穿力达标才增加暴伤的反例须另与普通计算穷举对照。

- 目录复用以本次请求的目录和指纹为准。预估和正式搜索传入相同的有效指纹。首次发送、指纹改变或 Worker 重建时发送完整目录，复制或发送失败后下次请求必须能重试。无键的旧请求仍可用。携带新目录但不带键时清除旧键。省略目录却要求使用另一个键时，拒绝该任务。
- 仅消费当前任务的消息。无效进度不得覆盖已有进度或延长等待时间。格式错误的预估或完成响应终止任务，保留上一次成功缓存。临时榜在最终结果与返回条件全部通过检查前始终只读。错误、取消或条件无法解析时，清空临时榜，不覆盖上次成功缓存。最终榜要求六个不同号位、有效盘号、完整连续名次及正确排序。旧榜恢复单独遵守[优化结果缓存](local-data.md#优化结果缓存)。见[消息](../webapp/src/workers/optimizerProtocol.test.ts)、[会话](../webapp/src/workers/optimizerSession.test.ts)和[状态](../webapp/src/stores/optimizer.test.ts)回归。
- 先用固定盘号的穷举核对排名，再用[双四件套压力基准](../benchmarks/optimizer-branch-pressure.mjs)评估工作量。运行 `node benchmarks/optimizer-branch-pressure.mjs` 只做预估。增加 `--run --scale large --dist spread --quality both --order both --budget-ms 4000` 比较套装顺序，改用 `--dist all-eligible` 测试高命中率。按预计组合量、实际评分量、首次出现前十及取消响应区分。采样时间仅供诊断，取消后的结果不得计作完整榜单。

- 硬下限与优先级共用[属性定义](../core/optimizer-stats.js)，保留各自的输入校验和职业过滤方式。缺少职业信息时，优先级保留所有支持项，硬下限仅展示通用项。旧比例输入、界面百分点和面板回能分别测试。见[属性与单位](../webapp/src/utils/optimizerMinimums.test.ts)、[偏好回读](../webapp/src/stores/optimizer-preferences.test.ts)和[存档兼容规则](local-data.md)。
- 推荐主词条由[共享读取入口](../core/preferred-main-stats.js)识别新旧格式。词条分析可以回到当前号位的可选池，优化器仍须执行玩家设置的限制。自定义面板只把推荐用作标记。

条件混合循环基准使用合成角色的核心被动。计时前先检查开启公式时失衡直伤增加、非失衡异常伤害不变且两击均有伤害。性能对照使用 `npm run benchmark:optimizer` 和构建后的 `/optimizer-benchmark.html?runs=5&variants=3`。浏览器交替追加和去掉 `&kernel=0`，先核对前十盘号及分数，再比较同一场景的耗时中位数、范围、评分次数和回退原因。每页首次调用包含 Worker 启动，后续场景复用该线程。小库存复测可在单个进程设置 `OPTIMIZER_BENCHMARK_SCALE=small` 和 `OPTIMIZER_BENCHMARK_RUNS=5`。原始报告放在忽略的 `tmp/`，一并记录提交和未提交差异。关闭专用评分不能替代独立穷举。

验证入口：[优化器](../tests/optimizer.test.js)、[多级优化目标](../tests/optimizer-objectives.test.js)、[前端目标展示与对比](../webapp/src/utils/optimizerObjectives.test.ts)、[方案对比弹窗](../webapp/src/components/OptimizerComparisonModal.test.ts)、[fuzz](../tests/optimizer-fuzz.test.js)、[浏览器 Worker](../webapp/e2e/velina-optimizer.e2e.ts)。

- 多级优化目标（语义见[建模说明](modeling.md#优化与持久化)）：开启精准剪枝、关闭剪枝、`exact-legacy`、浏览器 Worker 与 Node 并行对同一 `priority` 输入必须产出严格一致的 Top 10 盘序、`rankingValues` 与 `objectiveValues`；`reach` 显式达标优先（如 `1.872000001` 临界不把未达标排在达标前）；跨越 8 位小数舍入边界时开/关剪枝与 Worker Top-10 必须一致；失效动态引用拦截保存；方案对比弹窗反向切换缺失值仅显 `—` 且缺原 `#1` 禁用最优比较；动态 `mechanismCap` 门槛须随核心技、技能等级、影画与潜能自动更新，变更上述输入须使旧结果缓存失效；背包内无候选达到软门槛 `reach` 时不得返回空列表，必须按字典序返回最接近目标的前十套；通用单调局外公式编译（含 `defFlat`、`critRate`、`critDmg`、`sheerForceFlat` 及事件 `anomalyDamageBonus`、`disorderDamageBonus`）在 `dense` 与固定标量核下必须与普通计算逐项一致，非单调或未通过采样核验的公式必须安全回退。

- 浏览器固定使用 `exact-super-bound`，默认开启严格白名单安全上界剪枝（`enableUpperBoundPruning: true`）。忽略请求注入的分片、内部任务和全局截止值，未命中白名单或未证明安全的规则（未知规则类型、未知修饰器操作、未知门槛字段、带上限门槛、未知公式来源或负值增益）自动回退到精确 `map` 评分并完整枚举。Node 保留公开算法名、输入输出、进度和取消契约，`exact-legacy` 用于完整枚举对照。关闭剪枝记为 `pruning-disabled`，未通过白名单/上界判定记为 `unproven-bound`。
- [独立穷举](../tests/optimizer-safety.test.js) 用普通计算逐套核对全目录全部可见角色（输出优先）及 13 位辅助推荐目标和合成白名单 fail-closed 反例的伤害、详情与完整排名，动态门槛使用夹具给出的独立值。回能的原始精度另用[跨舍入边界用例](../tests/optimizer-objectives.test.js)核对。构建后用[浏览器对照](../webapp/e2e/optimizer-safety.e2e.ts)及既有 Worker E2E 直接复验正式产物。
- [上界异常对照](../tests/optimizer-leaf-bound-guard.test.js)覆盖属性达标、最大化、输出及有限值相加溢出。不能用无效上界淘汰候选或跳到后续优先级，只有证实硬下限不可达到时才允许按下限失败淘汰。有效零分与缺少评分必须区分。
- 排名按每个分数独立取排序值，同一排序值以盘序及 ID 决定先后。绝对值小于一万时排序保留八位小数，其余保留十三位有效数字。仅排序使用此口径，展示分数、实际伤害与剪枝保护容差不变。在现有排序键相同的极少数情况下按原始盘号逐槽区分。验证临界近分、并行任务不同完成顺序及穷举一致性，最后一个四件套分支报告进度后再检查取消。
- Node 并行合并结果前再次核实取消状态，已取消的任务不发布完成结果。开发与生产模式按同一个原始 Store 对象识别会话，不同 Pinia 实例各自拥有浏览器 Worker，切换到预估或释放运行环境时清除临时榜与等待状态。允许优化无解时返回空列表。单个方案须有合法排名、有限分数和非空驱动盘列表，逐项核对盘 ID（含整数 ID），稀疏数组不能替代实际结果。
- “严格精准”必须保持完整 Top 10 驱动盘 ID、稳定顺序和浮点误差契约，合法方案不足 10 套时返回全部。`exact-legacy`、`exact-super-bound`、Node 并行和浏览器 Worker 在各类合法筛选后必须保留完整候选，不得在枚举前执行未经证明的单盘 dominance 删除，`candidateCountsBySlot` 与 `estimatedCombinationCount` 以完整合法空间为基准；非精准 `heuristic-potential` 可压缩候选，但等属性盘的稳定比较与最终结果统一用“来源顺序、驱动盘 ID”字典序，不得形成互相支配或空槽。完整候选空间仍可使用已声明安全的普通上界、后缀 Top-K 上界和异放 `releaseIntervalBound` 剪枝。
- 精准优化器与关闭剪枝的穷举必须具有相同 Top 10 盘 ID、稳定顺序和容差内分数，逐分支上界不得低于真实后代最大伤害；区间上界可用时 `scoredCombinationCount + prunedBySuperBound === estimatedCombinationCount`。
- 优化输入以 `settings.fourPieceSetIds` 保存候选 4 件套（兼容旧 `fourPieceSetId`），角色推荐以 `preferredDriveDiscs.defaultSetIds` 保存（兼容旧 `defaultSetId`），推荐只是缺省值而非白名单；手动选择及无来源标记的旧有效选择须跨切角色和刷新保留，手动空列表不得静默选回推荐或目录第一套，运行前仍需至少选一套。多套优化按候选顺序逐套调用单套严格内核，可复用当前全局第 10 名安全下界，最终结果严格等于各单套 Top 10 合并后的全局 Top 10；每条结果带实际 `fourPieceSetId`，总指标汇总预计量、进度与耗时并保留分套明细，取消覆盖准备、分支切换和分支内部计算。
- 角色默认 2 件套使用 `preferredDriveDiscs.defaultTwoPieceSetIds`，维护支持多选、清空、名称预览及保存回读；优化请求省略两件套参数时采用角色推荐，显式空数组表示不限，缺少候选盘时不得自动放宽。前端用 `twoPieceSetSource` 区分跟随推荐与手动设置，旧版无来源标记的已存值（含单数 `twoPieceSetId` 与空数组）按用户选择保留，`twoPieceDefaultsVersion` 不再授权覆盖，手动清空跨刷新保留，其他角色及优化条件不得被串改。
- 主词条仅在对应槽位参数缺省时采用角色推荐，显式空数组表示不限，非空数组按玩家所选过滤，不得隐式回填推荐；旧版自动保存的空数组也按不限处理（可能扩大搜索范围、增加耗时），不得推断或恢复此前被覆盖且未备份的选择；优化设置指纹包含筛选语义版本，不含该版本的旧结果指纹判为过期。
- 四件套按角色和套装保留触发参数。切换候选或保存其他限制不得清掉暂未入选套装的数据。旧版明确保存的自动模式继续采用规则默认值。首次编辑效果或恢复推荐时，未入选套装仍按规则默认值计算，不能激活旧覆盖率。共用层数同步到组内每条规则，单独设置的启用状态和覆盖率必须分别回读。
- “恢复推荐配置”同时重置草稿中的优化目标（默认优化模式与推荐优化优先级）、主词条、当前所选四件套的参数、面板下限及额外添加的属性，不更改套装选择。取消不写入，写入失败必须保留草稿和原来的生效配置。验收见 [配置弹窗](../webapp/src/components/OptimizerConfigModal.test.ts)和[优化设置](../webapp/src/stores/optimizer.test.ts)。
- 新角色推荐展示的属性默认不限，添加空白项不得使已完成结果过期。已有下限即使不在当前推荐中也必须可见和可移除。移除额外项必须同时清除它的下限。贯穿力只对命破开放，锐暴伤害只对锋御开放。见[本地数据](local-data.md#驱动盘优化条件)。
- 局外面板下限排除局内增益。浏览器百分比下限填 1 必须按 1% 过滤，支持一位小数。普通筛选、编译评分和上界判断使用相同单位及浮点容差，99.4% 暴击率应通过 99.4% 下限，未标记单位的旧调用仍兼容比例。
- `zzz-calculator.webapp.optimizer.v1` 的兼容基础读取版本 2、3、4：版本 2 保存单选四件套时同时写旧 `fourPieceSetId` 和单元素 `fourPieceSetIds`；回滚读取版本 3 时只用首项驱动旧 UI，但保留完整数组、未知角色字段、其他角色记录、顶层元数据和原版本号；版本 4 的面板下限支持所有角色设置防御力。
- 标准、白盒、compiled、dense、固定套装评分、乐观上界、Node 优化器和浏览器 Worker 必须按候选套装计数识别定向 2 件套并携带同一 `skillTags`（拂晓生花 2 件套只提升有技能来源的普通攻击，不提升终结技或手填倍率事件）。未限定额外 2 件套时只允许完整 4+2 和限定套装 6 件同套，4+1+1、5+1 不得进入预计组合数或结果；无合法计划时统一提示“已有驱动盘太少，无法组成 4+2 或 6 件同套。”，最低面板失败不得误用该提示。
- Node 适配器保留 `worker_threads` 并行；浏览器适配器只允许一个控制 Worker，禁止嵌套任务 Worker，保留事件循环让步和准备阶段进度；历史 `exact-super-bound-parallel` 浏览器设置静默迁移为 `exact-super-bound`。Worker 只复用内容指纹仍一致的目录数据，账号、库存、限制、计算输入或目录变化使缓存失效，取消、错误和部分结果不写入缓存。
- 状态机区分准备、运行、取消中、已取消、完成和错误，进入取消中后不保留可重复点击的取消操作。固定套装专用评分器、套装计数内核缓存、目标相关词条淘汰和后缀前沿必须带安全回退；固定/自动 4+2 fixture、Node 并行、浏览器串行、历史设置迁移、进度、取消及 160-seed fuzz 保持通过。

## 路由与发布

验证入口：[生产服务](../tests/server-production.test.js)、[晋级工作流](../tests/deploy-promotion-workflows.test.js)、[超时](../tests/production-deployment-timeouts.test.js)、[配置静态校验](../scripts/validate-deployment-config.js)。

- Vue 路由包括 `/`、`/discs`、`/accounts`、`/import`、`/settings`、受保护的 `/internal/scans` 和配置开启时的 `/maintenance`；旧 HTML 入口兼容跳转按服务端映射维护；角色导入、抓包双模式入口（`PACKET_CAPTURE_UI_ENABLED`）和维护另有运行配置门禁。`/downloads/zzz-scanner/capture-manifest.json` 在构建时通过 `schemaVersion: 1` 与 Windows 支持块校验，生产 Nginx 必须禁用缓存；详见[抓包导入](packet-capture.md#暗发布开关清单与分发契约)。
- Node 只服务 Vue 构建产物，不回退到旧静态前端，缺少产物时开发服务给出明确构建提示；非法 URL 百分号编码返回 400 且不得终止服务进程，路径只解码一次。
- `dist/`、`output/`、`downloads/`、日志和本地用户数据不进入 Git；`examples/`、业务数据、源代码和回归测试必须保留。
- main 的 Pull Request、push 和手动 CI 负责验证。PR CI 由四组 Node 回归、生产控制面 lane、四路 Playwright shard 和打包 lane 并行执行，必需检查仍为 `verify`；合并后的 main CI 只有在 tree SHA、CI workflow/lockfile 指纹、矩阵版本、同仓库 PR 及全部必需 lane 结果与成功 PR 证明一致时才复用测试，仍重新生成绑定当前 main 完整 SHA 的不可变产物，未匹配时回到完整验证。生产只由显式 `Promote deploy` 晋级，失败恢复使用 `Resume deploy`，推送 main 不部署生产；Pages 仅 `workflow_dispatch` 手动备用，默认不含维护页面。门禁与参数见[生产发布手册](production-deployment-runbook.md#工作流门禁表)。
- 生产计算/分析/优化 API 返回 403，退役账号与库存 API 返回 410；开发保留的预约、排除和配装适配器不代表生产恢复服务端库存。状态见[建模说明](modeling.md#接口状态)。

### 跨标签与异常回读

- 扫描面板在另一标签页切号后不得向新账号发起扫描，普通启动、管理员准备、删盘确认和保留结果重试分开验证；OCR 自动导入、冲突确认和保留结果重试三条路径的提交后回读失败均须在弹窗与仓库页给出只读恢复入口，且不误报全部成功。
- 导入、抓包与撤销需同时覆盖读取抛错及读取函数正常返回但记录错误。只读重试后核对实际库存、凭据和提交次数；抓包刷新状态绑定任务与提交批次，关窗/重置/停止清空旧警告，且实时同步的写入失败（`liveLastError`）不得被旧刷新警告遮盖或被刷新重试误清。展柜还需覆盖同账号请求乱序、切走后再切回与换绑后刷新恢复。
- 工作台初始化须拆分目录/角色与驱动盘库存依赖：库存失败不阻断自定义面板计算、不复用旧账号盘、不写回未完成配置，驱动盘区与队伍区重试均可恢复完整初始化；最优百分比须以同六盘身份与浮点容差共同判定，保留真实低分不冒充 100% 与同盘异常分差隐藏。
- 优化器 Worker 区分旧任务忽略、异常进度忽略与当前任务异常终态快速失败（含非法请求回错与正式完成六槽及提交库存内容核验、最多十套、从第一名连续编号且符合核心同分顺序，不等待 45 秒超时、不覆盖旧缓存）；缓存恢复逐套隔离坏方案、兼容规范化历史合法字符串槽位 `"1"`～`"6"`、保留原名次。
- 维护页未确认写入锁定态统一约束冲突面板全部修改与重载动作（保留安全导出草稿），服务端待刷新目录时「加载最新资料」自动先重建运行目录再回读；目录加载器在 `Promise.all` 快速失败回调内立即重试不得命中残留已拒绝的 `metaPromise`；维护浏览器沙箱校验须经 `realpath` 归一化并在 `tests/ci-contracts.test.js` 核验维护用例的 `@maintenance` 标签，整文件隔离的 agent-maintenance 由专项直接选中。组合用例位于 scanner-browser-feedback、enka-import、drive-disc-loadout-save-lock 浏览器测试。

## 验收要求

按影响范围运行聚焦检查：计算或共享逻辑变更完成根回归，UI 变更验证构建及实际浏览器流程，发布遵守[当前手册](production-deployment-runbook.md)。

- `npm test` 已包含 `npm run test:webapp`，不需要重复运行同一套 Vue 测试。
- UI 构建使用 `npm run build:webapp`。布局回归 `npm run test:layout` 自带构建，会覆盖当前检出的 `dist/pages`。需要保留日用产物时在含本轮修改的独立副本运行。
- 组件测试通过 Vue Test Utils 挂载时，Vue 警告会保留组件栈并使所属用例失败。测试需提供实际使用的 Pinia、路由或对应替身。
- `npm run test:server-production` 自动在临时副本内构建并提供静态服务。维护页写入专项用 `npm run test:maintenance-browser`，它另建临时源码、目录和独立端口，使用单个浏览器工作进程。两者都需 Git 工作区和已安装的前端依赖，默认禁用遥测并将遥测目录指向副本。遥测专项单独启用并使用临时目录。维护专项失败时重新执行该命令生成新副本，常规矩阵中的条件跳过不能替代实跑。
- Pages 兼容或发布产物变更验证 `npm run build:pages`；CI 产物需与冻结提交相同。
- 维护数据变更检查保存回读、旧草稿冲突和候选目录中的人工修改。
- 纯文档修改执行差异、链接、命令和仓库完整性检查，不要求为了文字修改运行全部计算、布局及生产流程。
