# 当前变更日志

状态：当前发布和实现摘要入口。核对日期：2026-12-27；基准提交：`02c3b1b`（已合入 `origin/main @ 82d3266`）。

这里记录近期已经进入当前仓库的变化，采用“问题 / 变化 / 关键边界 / 验证”格式。详细公式和长期不变量分别维护在[建模说明](modeling.md)、[角色指南](character-authoring-guide.md)和[回归契约](regression-contract.md)；2026年5月至9月的完整历史位于[归档日志](archive/changelog-2026-05-to-2026-09.md)，2026年10月1日至13日的条目位于[10月归档](archive/changelog-2026-10.md)。提交进入仓库不等于生产已部署，发布状态以实际 CI/CD evidence 为准。

## 2027-01-02 — 工作台架构解耦、跨页数据保护与旧配装兼容

- **问题**　工作台此前同时承担状态、计算、同步与保存，快速换人切号、其他标签页改写或导入数据，以及保存排队阻塞时，可能出现旧角色错误残留、已选优化名次被重置、驱动盘仓库短暂显示异账号盘或跨页写回覆盖新配装；旧配装在洛克茜额外能力覆盖率、旧音擎手填层数及队友增益回读时也可能丢失手动设置。
- **变化**　① **工作台拆分与精确重算**：分离计算输入、工作台会话与分区组件，仅在实际影响计算的输入变化时触发重算（同编号驱动盘改属性立即重算，仓库备注或切换自定义循环明细不再误重算或令榜单过期）；优化按钮与提示共用就绪判定，切角色保留有效方案名次并隔离旧错误；旧优化缓存失效时静默预览自选并保留「重新优化」按钮，不再影响撤销上次导入。② **跨页与多账号保护**：按角色维护待写编辑与读取基线，保存排队或失败后切角色、切页返回均可恢复编辑并重试；切号期间暂停编辑，自动同步在读取账号、库存和发布摘要前持续复查弹窗与待写状态，点击「重新加载最新数据」优先完成重载并在重载期间暂停写入；暂缓切号时仓库与页头账号保持一致并拦截跨账号删改；自定义面板同步保存角色与音擎等级。③ **队友同步与旧配装兼容**：统一队友来源、影画门槛与手动覆盖合并入口，保留同一来源上次已应用的队友增益并在队伍中提示核对额外能力与未满级核心；分批导入、旧档升影画和换绑展柜保留对应手选项与覆盖率，重置仅清目标队友并恢复导入音擎精修及四件套归属，修复队友方案下拉遮挡；保留洛克茜旧配装手动覆盖率（含 0%）与旧音擎手填层数（含 0 层），正式音擎编号优先于旧编号。
- **边界**　不改动伤害公式、优化器搜索排序口径及本地存储键；因队友目录补充显式来源与影画字段，更新后旧优化榜单需重新优化，原有配装、优化条件和撤销导入记录保留；整页刷新不保留内存中未写入的编辑。
- **验证**　[工作台会话](../webapp/src/workbench/workbenchLifecycle.test.ts)、[配装与保存](../webapp/src/stores/build.test.ts)、[跨页重载](../webapp/src/App.test.ts)、[账号与库存](../webapp/src/stores/inventory.test.ts)、[队友回读](../webapp/src/utils/enkaTeammates.test.ts)、[写入锁回归](../webapp/e2e/drive-disc-loadout-save-lock.e2e.ts)及[模块边界](../tests/module-dependencies.test.js)。

## 2027-01-02 — 维护页队友增益来源与异常目标校验

- **问题**　队友增益此前依赖来源文案猜测影画与类别，改名可能影响自动勾选；维护页保存维琳娜的额外能力、影画一和影画二时可能提示「风化」不存在，切换到纯乱流目标时又会放行风化而误拒烈霜。
- **变化与边界**　为 [combat_buffs.json](../data/combat_buffs.json) 全部 135 条队友增益补齐显式 `abilityType` 与 `cinemaLevel`，维护页支持分开编辑来源类型与影画要求；表单与保存接口按异常目录核对目标，纯乱流候选与校验统一使用非风乱流基底（可指定烈霜，拒绝风化）。原有队友增益数值与作用范围不变，保留属性异常、异放、混合结算与旧分表异常目录兼容。
- **验证**　[维护页表单](../webapp/src/views/MaintenanceView.test.ts)、[维护校验](../tests/maintenance-validation.test.js)和[保存回读](../tests/maintenance-api.test.js)。

## 2027-01-02 — 驱动盘仓库支持一键重置全部使用限制

- **问题**　在驱动盘数量较多时，需要将多张已锁定给角色或已主动排除的驱动盘恢复为公共可用状态，此前只能逐张手动解除。
- **变化**　在驱动盘仓库（`/discs`）槽位栏同排右侧新增条件显示的「重置使用限制（N）」按钮（仅开启专属锁定时显示「重置专属锁定（N）」），点击经二次确认后按当前账号原子清空全部专属锁定与主动排除（含锁定盘下休眠态的排除记录），同时在工作台 `? 锁/排说明` 气泡底部补充前往驱动盘页批量管理与重置的提示。
- **边界**　仅重置当前账号下驱动盘的专属锁定与主动排除标记，不删除驱动盘本体与套装预设，保留游戏原装锁定/穿戴信息及其他账号数据；关闭限制功能或当前账号无标记盘时不展示入口。
- **验证**　[排除核心回归](../tests/drive-disc-exclusions.test.js)、[库存状态单测](../webapp/src/stores/inventory.test.ts)、[驱动盘页面单测](../webapp/src/views/DiscsView.test.ts)及真实浏览器[使用限制回归](../webapp/e2e/drive-disc-reservations.e2e.ts)与[布局回归](../webapp/e2e/layout.e2e.ts)覆盖桌面/窄屏布局、二次确认、原子清空与跨账号隔离。

## 2027-01-01 — 卡芙卡默认推荐自由蓝调 4 件套和回能 2 件套

- **变化**　卡芙卡默认选自由蓝调 4 件套，搭配摇摆爵士、月光骑士颂或赤翼夜曲 2 件套。4 号位默认只选异常精通。
- **边界**　保留手动选择。5、6 号位、默认循环和伤害公式不变。固定循环未计入加快积蓄后可能多出的异常次数。
- **验证**　[选盘回归](../tests/optimizer-objectives.test.js)核对三种回能套装和手动选择，[角色回归](../tests/kafka-damage.test.js)核对主词条筛选后的前十名。

## 2027-01-01 — 卡芙卡默认循环改为两轮狩猎，6 号位默认选能量自动回复

- **问题**　原方案需要预存 45 点即兴宣奏，且没有计入队友引爆感电的普通紊乱。
- **变化**　每轮狂想接三次宣叙，两轮后释放一次失序回响，另计一次普通感电紊乱。6 号位默认只选能量自动回复，可手动解除。保留自定义循环和已保存的主词条选择。
- **边界**　[六次掣电](characters/kafka.md#默认计算目标)按感电四次、侵蚀和灼烧各一次估算，均使用卡芙卡面板。
- **验证**　[角色回归](../tests/kafka-damage.test.js)覆盖逐项伤害、影画加成与优化前十。工作台已核对默认方案及自定义循环保存回读。

## 2027-01-01 — 补齐两期防卫战，开放 3.4 第三期危局强袭战

- **问题**　防卫战 3.3 第三期缺失，3.4 第二期已开期但仍隐藏。危局强袭战 3.4 第三期的场地与敌情此前仅作预录。
- **变化**　补录「瞬风裂界」「炎霆焚星」「灵域碎壁」，开放「极炎烬狱」「雷殛崩序」「寂灭生息」。按要求提前开放「尖峰」「电离」「焰绽」及库萨里库、提丰·破坏者型、以太异体·特里薇亚、异构·基塔布鲁·滞变畸兽四条敌情，补齐特里薇亚的操作得分说明。工作台默认展示危局第三期，已选增益保持不变。场地共 81 条，可选 78 条，防卫战 3.4 第三期继续隐藏。
- **来源**　Nanoka `3.5.3+21449960`，以下均为北京时间。[防卫战 62062](https://zzz.nanoka.cc/shiyu/62062)（2026-11-27 04:00 至 12-11 03:59）、[防卫战 62064](https://zzz.nanoka.cc/shiyu/62064)（2026-12-25 04:00 至 2027-01-08 03:59）、[危局 690531](https://zzz.nanoka.cc/boss/690531)（2027-01-01 04:00 至 01-15 03:59）。
- **尖峰**　自动判断主控和两名队友中是否有防护角色。满足时获得 15% 防御力和 10% 火抗无视，移除最后一名防护角色时两项加成消失。旧配装中这两项的覆盖率不再生效，锋御暴击后的锐化加成仍可单独调整。其他场地保持原有操作。
- **边界**　「炎霆焚星」仅防御力限定锋御。「灵域碎壁」常驻 30 点异常精通，以太帷幕内的攻击力与无视以太抗性分别按覆盖率计算。危局场地与敌情的伤害数值沿用核对后的预录值，提丰火抗沿用来源元素表与既有截图口径。失衡恢复速度、异常积蓄效率、喧响值、回能、壁垒承伤和操作得分仅保留说明。
- **本地验证**　场地、Boss、维护校验、百分比、技能目标、目录加载、效果目标、资源完整性与前端构建通过。前端全测首次与构建并行时有 6 项超时，构建完成后限制为最多 3 个并发进程，131 个文件、1,916 项全部通过。浏览器实测默认期次、跨期筛选和隐藏，三期各选一条增益搭配库萨里库，刷新后选择与总伤害均一致。

- **自动判断验证**　覆盖防护主控、未勾增益的防护队友、双防护、移除队友、旧覆盖率、维护保存与回读。两组有无防护的优化前十与逐套计算一致。

## 2026-12-31 — 缩短优化前后的库存检查时间

- **问题**　库存较大时，点击优化后和显示结果前都要等待重复的库存处理。
- **变化**　只核对所选账号的驱动盘属性、套装和使用限制，省去整理导入历史的时间。
- **边界**　每次仍读取最新库存。已有存档、优化条件和排名规则不变。
- **验证**　[库存兼容与工作台对照](refactoring-plan.md#task-c27)。

## 2026-12-31 — 驱动盘优化提速（本地验收）

- **问题**　库存较大或同时选择多个套装时，搜索和生成结果详情都可能耗时较长。
- **变化**　优化器能更早排除无法进入前十的搭配。部分混合伤害、纯异常、指定暴击、面板下限和条件增益也能加速。多套装串行搜索先合榜，再补齐入榜详情。属性优先模式减少了重复比较。
- **边界**　保留原有伤害、面板达标和同分排序规则。异放、乱流和部分动态公式仍使用原搜索。实际耗时随配置和库存变化。
- **验证**　[工作台与回归](refactoring-plan.md#task-c26) · [实测数据](refactoring-plan.md#log-0547) · [适用范围](modeling.md#优化与持久化)。

## 2026-12-30 — 工作台模式切换条与自定义面板体验优化

- **问题**　① 切换「驱动盘配装 / 自定义面板」需要跳转设置页，操作路径偏长；② 自定义面板输入框将显示取整与原值混淆，失焦可能误改精确数值，非法草稿缺少就地提示；③ 4 件套与 2 件套下拉列表信息密度低，纯面板 2 件套与带局内效果的 2 件套不易区分；④ 填入当前配装未同步 4 件套触发设置，缓存优化结果失效时导入入口可能消失，重置裸装缺少撤销，切换套装或属性后分析与状态偶有陈旧。
- **变化**　① 工作台三栏上方新增紧凑的「驱动盘配装 / 自定义面板」模式切换条（与设置页双向同步），保持一屏零滚动；其他标签页正在运行优化任务或存在未保存草稿时暂缓跨标签页自动切换。② 自定义面板常态按局外面板精度展示，聚焦显示精确原值并全选，无修改失焦不回写；非法输入实时标红，「其他属性」折叠项有异常时显示异常计数；导入当前配装时去除浮点尾差并保留结算精度。③ 4 件套与 2 件套共用双列大图标可搜索选择器，支持搜索、键盘导航、推荐高亮、效果详情与清空；2 件套置顶带局内战斗效果的分组并对纯面板 2 件套温和提示；「填入当前配装」优先选取带局内效果的 2 件套，同步带入 4 件套触发设置（有自定义调整时标记为「已调」），并在优化结果缓存失效时自动回退自选配装。④ 裸装基线态禁用「重置裸装」，重置后原地提供一步「撤销重置」；切换 4 件套时清理旧触发设置并校验归属，变更面板或套装后按最新计算键重算分析，隐藏自定义面板模式下不适用的优化目标达标徽标，并清理恢复缓存榜单时的残留进度状态。
- **边界**　不改动 `data/*.json` 目录数值、`config/*-manifest.json`、浏览器存储键或既有伤害公式口径；默认配装与已保存的个人设置保持兼容。
- **验证**　通过自定义面板核心与套装效果回归、仓库完整性检查、前端单测（130 文件 / 1,896 项）、生产构建，以及自定义面板与全视口布局端到端检查（76/76）。

## 2026-12-29 — Scanner 2.0.2 滚动校验与清单切换

- **问题**　部分高分/高缩放或小幅滚动场景下，仅依赖滚动条位移易出现误停；迟到滚动、重复行与末尾位置也需要更稳妥的复核与完整覆盖门禁。
- **变化**　计算器切换至 [Scanner 发布提交 c7c798a](https://github.com/ZztIsolation/ZZZ-Scanner.Next/commit/c7c798a668500ae9719eacb8e754116e41f086d3)（workflow run `52494001361`）的正式清单（SHA-256 `8b63ef656e8ef2bb95f68e53e398e43c34cf4f2aa3bacba876609b869e805f6b`）。清单切换脚本白名单扩展为 `1.0.54` / `2.0.1` / `2.0.2`，保留 `2.0.1` 与 `1.0.54` 回退路径；Helper `1.4.0`、协议 v5、抓包引擎 `1.0.3` 与网页导入规则保持不变。详情见[扫描翻页](local-data.md#扫描翻页)。
- **边界**　原反馈 1600×900、144 DPI 及 3000 件实仓仍待真机复验；全仓单行滚动 P95 增加约 12.8%（合并中位数 +3.09%），继续在后续版本跟踪。
- **验证**　`switch-scanner-manifest.mjs` 预览与切换通过，`repository-integrity` 与 `scanner-bridge`（含 `2.0.2 -> 2.0.1` 回退）回归通过。

## 2026-12-29 — 优化任务与结果恢复（已随 #185 发布）

[PR #185](https://github.com/ZztIsolation/zzz_calculator/pull/185) 已发布至生产，包含下方两项优化器和维护页改动。见[发布核验](refactoring-plan.md#log-0494)。

- **问题**　角色基础属性发生变化后，旧结果仍可能显示为有效。异常进度可能使搜索中断。目录发送失败后，再次运行可能遗漏目录。不同账号如有相同盘号，还需要核对盘的归属。
- **变化**　计算目录更新后，工作台会让旧榜单失效。损坏的优化条件不会阻止页面恢复。优化器会忽略异常进度，拒绝不完整的最终结果。重新启动时会按需发送目录，恢复方案时核对库存所属账号。
- **边界**　保留既有的同分排序、自选方案、手动条件和配装。此前按展示信息保存的榜单需要重新优化。套装换序仅做隔离对照，没有改变搜索顺序。
- **验证**　覆盖角色基础攻击变化、缓存损坏、异常完成消息、浏览器取消与重试、跨账号同号盘、旧版升级、穷举排名与双四件套压力对照。见[验收台账](archive/refactoring-plan-through-2026-12-29.md#pr173-r2)。

## 2026-12-28 — 优化器安全剪枝守卫、下限剪枝修复与旧结果缓存失效（已随 #185 发布）

- **问题**　① 面板下限未达标或偏严时，内部剪枝在截止值为 `-Infinity` / `null` 时直接跳过下限检查，导致 0% 剪枝退化为全量枚举；② #183 引入的静态外部负增益在 `optimizerStatMetadata` 中二次乘覆盖率，且未检查乱流事件下的 `anomalyDamageBonus + turbulenceDamageBonus < 0` 叠加与零盘真实基础暴伤（含缺失/`NaN`/音擎负属性），可能将反号规则误判为安全剪枝；③ 带面板下限或优先级模式预热与叶子过滤未走标量上界快路径，关闭标量核时叶子还可能回落未上界舍入的普通标量评分；④ 小数面板下限保守容差与最终判定的浮点余量相同、非数值上界与缺失摘要可能被强制转 `0`，以及多 4 件套准备期心跳、完成计数、临时结果盘 ID 协议过滤和预热统计存在边界缺陷。
- **变化**　① [calculator-core.js](../core/calculator-core.js) 移除负增益覆盖率二次乘算，补充乱流事件联合负值检查与基于零盘真实局外面板的暴伤非负/有限校验；② [driveDiscOptimizer-core.js](../core/driveDiscOptimizer-core.js) 抽出 `canBranchMeetMinimums` 在无有限截止值时即执行硬下限剪枝，为小数面板下限保守判定叠加浮点余量，严格限定叶子/预热快筛仅使用 `scoreUpperBoundScalar`，统一严化摘要与标量上界有限数值校验，补齐严苛下限二段预热、优先级叶子标量快筛、多 4 件套准备期心跳/取消/协议校验及并行/多套预热统计合并；③ [optimizer.ts](../webapp/src/stores/optimizer.ts) 将计算语义版本由 `8` 升至 `9`，使旧版结果缓存安全失效，同步更新[本地数据](local-data.md#优化结果缓存)与[上界守卫回归](../tests/optimizer-leaf-bound-guard.test.js)（含全量目录 46 角色 / 266 Buff / 106 音擎 / 32 套装安全门禁及跨账号缓存失效测试）。
- **边界**　保留浏览器单 Worker 架构、UI 布局以及全部账号、驱动盘库存、角色配装、手动限制与自定义循环；仅旧版优化结果缓存需重跑刷新，不改变任何目录数值或精确排序口径。
- **验证**　合并前在本地工作树 `fix/optimizer-plan1-guards` 串行通过 `optimizer-leaf-bound-guard`（含 46 角色 / 266 Buff / 106 音擎 / 32 套装门禁与全部临界反例）、`test:optimizer-objectives`、`test:optimizer-progress`、`test:optimizer-api`、`test:compiled-score`、`test:compiled-panel-score`、`test:formula`、`test:sunbringer`、`test:repository-integrity`、`ci-test-groups --check`、`test:optimizer-fuzz`（160 种子）、`test:optimizer`、`optimizer-safety.test.js`（76 用例 / 46 角色 / 76 并行 Worker）、`test:browser-local-compute`、`test:velina-optimizer`、`test:webapp`（126 文件 / 1,832 用例，含 v8→v9 跨账号缓存失效永久回归）、`build:webapp` 与 `playwright e2e/optimizer-safety.e2e.ts`（4/4 通过）。

## 2026-12-28 — 统一优化规则与推荐主词条校验（已随 #185 发布）

- **问题**　角色维护页的主属性选项与目录分开维护，可能保存不属于该号位的推荐。打开旧格式时，原有选择还可能被误读为不限。
- **变化**　维护页和服务端按目录校验推荐主词条。目录加载失败时保留草稿，可重新加载。推荐格式损坏时提示重新选择，修正时保留其他修改。优化器共用属性、单位和推荐读取规则，公式计算与预览共用来源处理。
- **边界**　保留角色默认值和玩家手动选择。未设置的号位继承推荐，明确清空仍为不限。R1 保留方案一采用的计算语义版本，旧榜单按[优化结果缓存](local-data.md#优化结果缓存)规则失效。
- **验证**　[第二阶段 R1](archive/refactoring-plan-through-2026-12-29.md#pr173-r1) 的 59 组固定样本共 590 条排名与基线一致。12 次非法保存均被拒绝，文件、历史与版本保持不变。四组测试清单共 103 项分批通过，构建通过。默认布局矩阵 264 项通过、74 项按条件跳过，维护专项 23 项通过。

## 2026-12-28 — 目录容量、公式边界与优化结果说明（已随 #182 发布）

- **问题**　角色目录接近单文件发布上限。部分公式只填上限时未按上限计算，快速评分缺失时还可能错过更优方案。优化结果容易让人把首套未达标理解成整个背包都无解。
- **变化**　角色和技能目录紧凑保存，维护页在容量达到 85% 和 90% 时提醒。统一[公式来源范围](modeling.md#公式来源范围)，修正丽娜手填穿透率的封顶目标。无法确定上界时保留候选精算。工作台区分首套与当前方案，对比页说明排序原因，词条分析只建议合法调整。
- **边界**　目录数值、角色默认方案和个人设置保留。[旧优化榜单](local-data.md)需重新计算。词条建议不保证背包已有可替换的盘。
- **验证**　59 组面板与白盒、590 套配装的排名和得分与基线一致。见[第一阶段验收记录](archive/refactoring-plan-through-2026-12-29.md#stage1)和[生产发布核验](archive/refactoring-plan-through-2026-12-29.md#log-0364)。

## 2026-12-27 — 放宽辅助默认主词条、恢复浏览器白名单剪枝与发布前缺陷收口（已随 #181 发布）

- **问题**　① 12 位属性优先辅助原有的 4/5/6 号位输出向主词条限制会在优化前误排高辅助属性盘；② P01 全局禁用浏览器上界剪枝使默认主 C 与辅助在中大库存下耗时退化 20–32 倍；③ 全量审查发现 7 处边缘缺陷与 1 处上游 CI 秒跳变竞态（含省略 `mainStatLimits` 后维护页渲染异常、编译路径异常暴击漏算初始异常掌控转换、Node 并行指标 `NaN`/双计、维护页版本下拉漏 `3.4`、多段直伤白盒漏显生命附伤行等）。
- **变化**　① 除柚叶保留 6 号位异常掌控、丽娜保留 5 号位穿透率、卡芙卡维持输出限制外，放开其余 10 位辅助的默认主词条限制，由多级优化优先级决定配装（同步防护维护页缺省 `mainStatLimits` 渲染）；② [calculator-core.js](../core/calculator-core.js) 将 `optimizerStatMetadata` 收紧为默认拒绝（fail-closed）白名单，浏览器 Worker 恢复安全上界剪枝并升级约束语义版本至 `v4`（详见 [P04](archive/refactoring-plan-through-2026-12-29.md#task-p04)）；③ 修复上述编译异常暴击、Node 并行统计、节点剪枝与叶子快筛取整对齐、多段生命附伤白盒、工作台模式切换清理与弹窗关闭、Worker 排名向量长度校验、维护页 `3.4` 版本/参数文案同步，以及 [production-deploy-manager.integration.sh](../tests/production-deploy-manager.integration.sh) 的 `SECONDS` 墙钟竞态；合入主线 Scanner `2.0.1`、新版双语 README 与 OCR 提示。
- **边界**　保留已保存的个人主词条与自定义循环；未证明单调或含非常规修饰器的规则自动回退精确评分，不牺牲 Top 10 一致性。
- **验证**　见[网站候选验收记录](archive/refactoring-plan-through-2026-12-29.md#pr173-queue)。

## 2026-12-27 — 修订生命附伤、掣电和后三位角色的默认方案（已随 #181 发布）

- **问题**　知更鸟、照和卢西娅的部分招式缺少生命值带来的伤害。卡芙卡的掣电缺少专属的影画加成。
- **变化**　知更鸟默认计算一次震律齐鸣，照用霜迸接满蓄最终裁决，卡芙卡用三轮宣叙接失序回响。卢西娅沿用三次破晓接失衡终结技，生命附伤只给合唱末击。旧优化榜单需要重新计算，个人配装、优化条件和自定义循环保留。
- **边界**　生命附伤暂按共用原招式乘区估算。照默认只在最终裁决结算蓄力。卡芙卡默认目标已感电，起手有 60 点能量和至少 45 点即兴宣奏。四影连携掣电缺少可识别的来源，暂不自动计算对应的抗性无视。
- **验证**　见[第三批默认输出轴验收](archive/refactoring-plan-through-2026-12-29.md#task-p07)。

## 2026-12-27 — 调整十位角色的默认输出轴（已随 #181 发布）

- **问题**　部分辅助角色以失衡期终结技代表个人输出，和常用支援动作差异较大。
- **变化**　妮可、露西、耀嘉音、丽娜按一次代表招式计算。潘引壶、凯撒、千夏、卢西娅按各自的技能组合计算。苍角加入霜寒紊乱，柚叶合计首轮 40 秒直伤与一次强击。属性优先模式的末级输出和伤害优先模式都使用当前方案的总伤。
- **边界**　仅更新默认方案，保留自定义循环、角色增益开关和优化优先级。次数为固定假设，具体条件见[各角色说明](characters/README.md)。
- **验证**　见[默认输出轴验收](archive/refactoring-plan-through-2026-12-29.md#task-p05)和[执行记录](archive/refactoring-plan-through-2026-12-29.md#pr173-queue)。

## 2026-12-26 — Scanner 2.0.1 扫描提速

- 本地 1920×1080、100% 缩放的 DXGI 高速模式提前读取已稳定的驱动盘详情，在仓库中段一次滚动两行。其他环境沿用原扫描方式。
- 计算器使用 [Scanner 发布提交 df58a95](https://github.com/ZztIsolation/ZZZ-Scanner.Next/commit/df58a950ed8a67adec1f5cb200286c78977fa01f) 的正式清单。清单切换工具支持在 `2.0.1` 和 `1.0.54` 之间切换，校验构建提交和双包摘要。Helper `1.4.0`、协议 v5、抓包引擎 `1.0.3` 及网页导入规则保持不变。详情见[扫描翻页](local-data.md#扫描翻页)。

## 2026-12-26 — 修正优化排名和结果恢复（已随 #181 发布）

- **问题**　局外属性派生、混合格式的覆盖率和临界取整可能改变候选排名，甚至造成有盘却无结果。
- **变化**　按槽位逐套计算，排名、门槛和伤害分别遵循[评分精度](modeling.md#优化与持久化)。旧优化榜单不再恢复，已保存的盘和优化条件保留。
- **边界**　本批先在浏览器临时关闭剪枝以固定正确性基线；后续已由 [P04](archive/refactoring-plan-through-2026-12-29.md#task-p04) 以严格白名单方式恢复浏览器安全上界剪枝（见上方 2026-12-27 条目）。
- **验证**　见[优化器回归契约](regression-contract.md#优化器)与[验收台账](archive/refactoring-plan-through-2026-12-29.md#pr173-queue)。

## 2026-12-25 — 多级优先级优化器、辅助推荐配装与维护页（已随 #181 发布）

- **多级优化与动态门槛**　优化器支持切换「伤害优先 / 属性优先」，最多配置 5 项顺序目标（固定数值达标、动态机制封顶、属性最大化与自身输出），统一按局外面板口径判定。动态门槛可从共享机制反推，支持线性/阶梯 `clamp` 公式与带来源属性、核心成长比例的 `derived` 规则，随核心技、技能等级、影画与潜能自动变化；搜索剪枝与结果排序严格遵循逐级优先语义。
- **推荐配装与默认规则**　更新 13 位辅助/副 C 的默认 4 件套与优化目标：妮可、苍角、露西、潘引壶、照、凯撒、知更鸟、卢西娅、千夏、耀嘉音、柚叶、丽娜默认进入「属性优先」（含动态机制封顶或固定门槛）；卡芙卡保持默认「伤害优先」，并附局外能量自动回复 `≥ 2.88` 的可选模板。（默认输出轴与默认主词条已于 2026-12-27 进一步修订，见上方最新条目。）
- **单调局外公式加速**　扩展单调局外公式编译支持，照、柚叶等含单调局外生命/攻击/异常掌控公式的配装现可走 `dense` 编译路径与固定套装内核，计算结果与普通路径一致。
- **工作台与方案对比**　工作台主布局不增高，优化配置收敛为单页设置（集成模式切换与优先级编辑）；新增方案对比弹窗与局外目标微型达标徽标，直观呈现首套最优理由及各候选方案的差距项。
- **校验与维护**　[maintenanceValidation.js](../core/maintenanceValidation.js) 新增默认优化模式、优化优先级、动态来源可解性及 `derived` 规则 `sourceStat` / `ratioSource` 校验，守护推荐配装与共享机制的关联一致性。
- **已知边界**　仅队友侧生效的共享机制按基础模板反推，不自动叠入队友侧影画修饰器（例如低核心技 + 6 影潘引壶时仍按核心基础比例计算，核心 F 下 0–6 影均为 `3000`）；Enka 展柜接口不返回潜能等级，相关门槛按当前面板所选潜能计算。
- **验证**　对应测试入口为 [optimizer-objectives.test.js](../tests/optimizer-objectives.test.js)、[agent-maintenance-api.test.js](../tests/agent-maintenance-api.test.js)、[account-snapshot-import.test.js](../tests/account-snapshot-import.test.js)、各角色专项测试及维护页与布局回归；生产记录见[历史交付核对](archive/refactoring-plan-through-2026-12-29.md#log-0277)。

## 2026-12-25 — 辅助增益与维护页（已随 #181 发布）

- **主控与队友**　逐条核对 13 名角色的 55 条队友增益。44 条与主控共用同一份定义，5 条只供队友使用，6 条因受益范围或输入方式不同而独立维护。保留原有标识、层数、覆盖率及手填来源，详见[队友增益与共享机制](characters/teammates.md)。
- **等级与联动**　露西「加油！」和卢西娅「破暗」按主控特殊技等级或队友影画取值。露西四影跟随「加油！」、潘引壶一影跟随「气绝」，手填零覆盖仍保留。苍角冰伤与涡流加攻独立，凯撒二影只放大同侧核心加攻。
- **作用范围**　知更鸟只给击破角色加攻 800 点，六影的必暴只作用于自身「震律齐鸣」。耀嘉音一影保留叠层。照的凝聚力和一、二影共用定义，队友核心只提供帷幕增益。妮可六影保留能量场层数和对应暴击率。
- **计算修正**　[千夏六影](characters/qianxia.md#六影暴击覆盖率)的必暴按状态计算期望。基础暴击率 60%、必暴覆盖 50% 时有效暴击率为 80%，面板仍为 60%。丽娜潜能的穿透率和攻防换算都按穿透增益的有效覆盖率计算。
- **来源与边界**　新选卡芙卡作队友时，感电延长默认关闭，可手动指定感电来源，已有配置保留。柚叶按局外异常掌控换算增伤，专武局内加成是否应计入仍待实测。（卢西娅合唱末段生命附伤与辅助默认优先级已于 2026-12-27 补齐，见上方最新条目。）
- **维护**　支持编辑必暴状态及关联暴伤、按来源覆盖率缩放公式参数。修正未展开的共享目标被误判为缺失、联动目标缺少覆盖率时校验异常，以及窄屏共享卡片和成长表横向溢出。
- **验证**　[共享机制回归](../tests/shared-mechanism.test.js)核对主控、队友、旧档和优化器前十。[千夏算例](../tests/qianxia-damage.test.js)对照完整状态、部分覆盖、白盒和编译评分。维护页使用独立临时目录验证保存、重开与删除保护。

## 2026-12-24 — 知更鸟、耀嘉音和照的共享增益（已随 #181 发布）

- **问题**　同一技能分两处维护，主控与队友的技能等级可能不同步。耀嘉音二影曾单独读取攻击，核心关闭后仍有加攻。
- **变化**　[知更鸟](characters/robin.md)的守护咏叹和重音节拍、[耀嘉音](characters/yaojiayin.md)的核心、二影和咏叹华彩、[照](characters/zhao.md)的凝聚力和二影使用[共享定义](modeling.md#效果来源与目标)。耀嘉音二影沿用核心输入和覆盖率，照二影区分本人和其他受益者。
- **边界**　仅迁移上述机制。其他队友仍可独立维护。辅助优先级和全队联合选盘未纳入这次变更。
- **验证入口**　见[队友增益回归](regression-contract.md#计算与-buff)和[浏览器回归](../webapp/e2e/shared-mechanism-phase3b.e2e.ts)。

## 2026-12-24 — Scanner 1.0.54 集成与两阶段接收端保护

- **阶段一接收端加固**　[PR #176](https://github.com/ZztIsolation/zzz_calculator/pull/176)（`024cdaa`）上线旧扫描连接超时废弃、并发启动拦截、`1.0.54+` 覆盖标记与单件 S 级驱动盘字段/数值校验，以及按实际 `OCR_MIN_HELPER_VERSION` 动态判断的助手升级引导。
- **阶段二清单切换**　将 `config/scanner-manifest.json` 切换至由受控提交 `5bd9a9850ae77a1d6c7443c744a31f4c34d192bb` 构建发布的正式 Scanner `1.0.54`（`launcherMinVersion: 1.4.0`，Helper 保持冻结在 `1.4.0`、协议 v5，旧版 `1.3.1` 保留协议 v4 升级路径），同步更新仓库完整性/桥接测试、双语 README、本地数据文档与浏览器端到端夹具。

## 2026-12-23 — 新增十三位可选主控及卡芙卡队友（已随 #181 发布）

- 问题：
  - 妮可（`1031`）、苍角（`1131`）、露西（`1151`）、潘引壶（`1421`）、照（`1341`）、凯撒（`1071`）、知更鸟（`1661`）、卢西娅（`1451`）、千夏（`1491`）、耀嘉音（`1311`）、浮波柚叶（`1411`）、丽娜（`1211`）此前只有队友条目，不能作为主控计算伤害或优化驱动盘。
  - 卡芙卡（`1651`）尚未收录，其“紊乱特殊失衡易伤”（未失衡加算、已失衡保底）没有对应字段。
  - 凯撒核心节点“冲击力 `+6`”（Nanoka 属性 `12201`）是基础值，没有对应写法；潘引壶专武「震元奇枢」（`zzz_wiki_1345`）原文只提升 **[强化特殊技]** 与 **[终结技]**，数据却覆盖了全部特殊技。
- 变化：
  - **十三位主控（[data/agents.json](../data/agents.json)、[data/agent_skills.json](../data/agent_skills.json)、[data/w_engines.json](../data/w_engines.json)）**：补齐面板、技能表、核心与影画效果、专武关联、头像和 Enka 映射，默认各算一次失衡终结技，规则与来源见[角色文档](characters/README.md)。卡芙卡的默认目标另含终结技自带的一次 `[极性紊乱]`；她的 `[掣电]` 用现有极性紊乱事件手动计算，附加异常精通倍率写成 5 条 `polarizedDisorderMultiplier` 行。丽娜含 3.4 潜能觉醒 P0–P6（默认 P6）。
  - **队友条目（[data/combat_buffs.json](../data/combat_buffs.json)）**：保留原有 Buff ID，每条效果加 `excludedAgentIds`，本人作主控时不重复计入。露西 `[加油！]` 改为按初始攻击力计算的公式，默认值仍得 `+600`。知更鸟、卢西娅、耀嘉音沿用按队友影画取档的写法。
  - **卡芙卡队友**：核心被动、额外能力与影画一，新增字段 `stunDmgMultiplierBonusFloorAlways`，语义见[建模说明](modeling.md)，边界见[队友角色说明](characters/teammates.md#卡芙卡kafka)。
  - **核心节点（[calculator-core.js](../core/calculator-core.js)、[CoreSkillEditor.vue](../webapp/src/components/maintenance/CoreSkillEditor.vue)）**：支持基础冲击力，先加到基础值再乘冲击力%；维护页下拉增加基础冲击力、生命值%、攻击力%。核心技摘要中的基础能量自动回复与基础冲击力改为按实际单位显示。
  - **`agent_skills.json` 紧凑序列化（[data-file-serializer.js](../backend/data-file-serializer.js)）**：沿用 `agents.json` 的 1 空格缩进与叶子对象单行格式。加入前十一人后原格式为 `1.08 MiB`，会超过生产单文件 `1 MiB` 上限；改后含十三人约 `0.85 MiB`，部署控制面不变。该文件因此整体重排，除新增条目外数值不变。
- 关键边界：
  - 护盾、回复、回能、喧响值等非伤害机制不建模。默认终结技假设自身前置增益已生效。
  - 露西 `[加油！]` 固定按 16 级参数计算；主控知更鸟、卢西娅、耀嘉音的自身招式增益固定按 12 级计算，不随所选技能等级变化。
  - 卡芙卡 1 影、6 影只对 `[掣电]` 生效的无视抗性 / 防御未建模；丽娜与卡芙卡的 `[感电]` 延长只改变感电紊乱与乱流，属性异常 `[感电]` 因目录缺少时长字段而不变（现有限制）。
  - 未确认事项与实机核对方法见各角色文档的“待核实”。
- 验证：PR #173 原分支在本地 Windows / Node 26 运行其当时清单中的 98 个脚本（97 个 Node 脚本并行执行，另含前端 105 个文件 1426 项）、`npm run build:webapp`、`ci-test-groups --check` 与 `validate-deployment-config` 通过；`test:layout` 因当时本机缺少 Playwright 浏览器未运行。

## 2026-12-23 — 网站重构正式发布

- **正式发布**　[PR #174](https://github.com/ZztIsolation/zzz_calculator/pull/174) 已随[网站版本 `256b15a` 上线](https://github.com/ZztIsolation/zzz_calculator/actions/runs/51369419141)。新旧正式包之间的升级、回退、再次升级和备用存储验证通过。公网五个主要页面及浏览器配置回读正常，详见[生产交付记录](archive/refactoring-plan-through-2026-12-29.md#log-0260)。
- **已知限制**　切换角色后，如果保存还在排队，立即刷新可能回到上次保存的角色。新旧版本都能在写入锁被占用时复现，详见[本地数据说明](local-data.md#账号与优化任务隔离)。

## 2026-12-23 — 工作台切号、扫描恢复与优化结果复核（F16–F21）

- 库存读取失败时隐藏旧角色伤害并暂停优化条件编辑。同一角色重试保留输入。
- 扫描部分失败和提交后刷新失败可以分别恢复。抓包、快照和撤销会忽略已经失效的刷新请求。
- 最优提示仅对相同六张盘容忍浮点尾差。新结果按原有排名规则校验，回包仅为候选涉及的盘计算指纹。历史方案仍逐套恢复。
- 保留当前伤害公式、库存与备份格式、扫描删盘保护及扫描器 1.0.53。验证范围见[收尾记录](archive/refactoring-plan-through-2026-12-29.md#task-f21)。

## 2026-12-23 — 六批结构重构与质量收尾（F01–F15）：数据与跨账号安全保护、工作台异常恢复、最优对比识别与工程测试收口

- 问题：① 手动驱动盘导入、OCR 扫描、抓包、展柜、单账号快照与撤销在跨标签页切号、写入后页面回读失败及旧预览失效场景下存在误删、跨账号写入或误报成功隐患；② 工作台初始化将目录/角色与驱动盘库存硬串联，库存读取失败会连带阻断自定义面板且驱动盘区重试无法恢复工作台；③ 优化器快捷路径与工作台完整计算间的极小浮点尾差会导致完全相同的背包第 1 套在保存为套装或自选后误标「达最优 99.9%」；④ 优化器 Worker 异常终态消息曾静默丢弃拖成 45 秒超时，维护页冲突操作在未确认写入锁定态下存在漏锁与目录待刷新重试死循环，目录加载器存在 `Promise.all` 快速失败立即重试竞态，计算核心与规则模块存在职责不同的同名技能属性常量。
- 变化：
  - **数据与导入安全收口（[local-store.js](../webapp/src/runtime/local-store.js)、[storage-keys.js](../webapp/src/runtime/storage-keys.js)、[ownerSelection.js](../core/ownerSelection.js)、[buildPersistence.ts](../webapp/src/runtime/buildPersistence.ts)、[inventory.ts](../webapp/src/stores/inventory.ts)、[packet-capture.ts](../webapp/src/stores/packet-capture.ts)、[OcrScannerPanel.vue](../webapp/src/components/OcrScannerPanel.vue)、[GameImportModal.vue](../webapp/src/components/GameImportModal.vue)、[DiscsView.vue](../webapp/src/views/DiscsView.vue)、[ImportView.vue](../webapp/src/views/ImportView.vue)、[AccountSnapshotImportPanel.vue](../webapp/src/components/AccountSnapshotImportPanel.vue)、[DriveDiscImportUndo.vue](../webapp/src/components/DriveDiscImportUndo.vue)）**：统一本地存储键分类与备份清理边界，按需迁移旧版单账号配装并保留默认账号。第二份配置写入失败时尝试恢复第一份，恢复失败时报告错误。保持严格扫描完整性与跨账号删盘保护（L05/F01）；补齐手动导入、OCR 三条提交路径、抓包单次/实时同步、展柜换绑/撤销、单账号快照与普通撤销的提交后只读恢复与二次失败反馈，抓包旧刷新告警与后续实时写入错误（`liveLastError`）独立隔离互不遮盖；保存落盘后重置并发读合并 Promise 防止写后脏读。
  - **工作台初始化拆分与方案 C 最优对比（[workbenchLifecycle.ts](../webapp/src/workbench/workbenchLifecycle.ts)、[optimalComparison.ts](../webapp/src/utils/optimalComparison.ts)、[WorkbenchView.vue](../webapp/src/views/WorkbenchView.vue)、[OptimizerResultSelector.vue](../webapp/src/components/OptimizerResultSelector.vue)）**：拆分目录/角色与驱动盘库存加载，库存读取失败时允许自定义面板独立运行、严格隔离上一账号库存并禁止未完成配置写回，驱动盘区与队伍区重试统一走完整工作台恢复；最优对比改为“同六盘身份 + 浮点误差窗口”联合判定（消除叶瞬光等同六盘浮点尾差误显 99.9%，保留不同盘 99.95%～99.99% 不冒充 100%，并在同盘显著分差时隐藏判断避免掩盖异常）。
  - **计算核心、优化器与维护页可靠性（[panelNumbers.js](../core/panelNumbers.js)、[directDamageWhiteBox.js](../core/directDamageWhiteBox.js)、[fixed-score-capabilities.js](../core/fixed-score-capabilities.js)、[calculator-core.js](../core/calculator-core.js)、[driveDiscOptimizer-core.js](../core/driveDiscOptimizer-core.js)、[optimizerProtocol.ts](../webapp/src/workers/optimizerProtocol.ts)、[optimizerSession.ts](../webapp/src/workers/optimizerSession.ts)、[optimizer.ts](../webapp/src/stores/optimizer.ts)、[server.js](../backend/server.js)、[routes.js](../backend/maintenance/routes.js)、[MaintenanceView.vue](../webapp/src/views/MaintenanceView.vue)、[catalog-loader.js](../webapp/src/runtime/catalog-loader.js)）**：等价拆分面板取整/贯穿力、直伤白盒、固定评分能力判定、维护路由与清洗器，理清运行时事件属性与维护页技能目标属性边界；优化器 Worker 按实例隔离并区分旧任务忽略、异常进度忽略与当前任务异常终态快速失败（含非法请求报错、正式六槽及提交库存内容核验），缓存恢复兼容规范化历史合法字符串槽位 `"1"`～`"6"`；维护页冲突面板全操作受 `editorLocked` 约束并保留草稿导出，待刷新目录时「加载最新资料」自动先重建运行目录；修复 `catalog-loader.js` 的 `Promise.all` 快速失败立即重试竞态。
  - **工程与测试收尾（[ci-test-manifest.js](../scripts/ci-test-manifest.js)、[ci-contracts.test.js](../tests/ci-contracts.test.js)、[maintenance-sandbox.ts](../webapp/e2e/maintenance-sandbox.ts)、[isolated-webapp.js](../tests/isolated-webapp.js)、[import-claret-official-data.mjs](../scripts/import-claret-official-data.mjs)）**：收敛单一测试清单与用例级 Playwright 矩阵校验，隔离生产服务与维护页写入构建副本，使用 `realpathSync` 归一化维护沙箱路径并校验所有 `maintenanceSandbox` 用例登记，停用旧版克拉蕾导入器，清理 19 组无引用工作台旧样式。
- 关键边界：不调整伤害公式、优化器搜索算法、人工维护目录数据、IndexedDB/备份存储格式、扫描器 1.0.53 清单与生产部署工作流；真实游戏扫描、Windows 系统提权、实机助手和在线展柜导入未实测。
- 验证：见[本地全量回归与数值对照](archive/refactoring-plan-through-2026-12-29.md#log-0259)和[正式包与生产验收](archive/refactoring-plan-through-2026-12-29.md#log-0260)。

## 2026-12-21 — 驱动盘优化条件与面板临界值

- 主词条、局外面板最低值和四件套效果集中在同一窗口。可单独添加面板属性，留空的项目不参与筛选。
- 修复了刚好达标的方案因浮点尾差被过滤的问题。筛选仍按实际面板值判断，显示取整不改变门槛。从自动切换到手动设置时，旧的未生效参数不参与计算。
- [PR #172](https://github.com/ZztIsolation/zzz_calculator/pull/172) 随 [`070c9a4` 发布](https://github.com/ZztIsolation/zzz_calculator/actions/runs/50708110334)。旧设置的读取规则见[驱动盘优化条件](local-data.md#驱动盘优化条件)。

## 2026-12-20 — 零号·安比与格莉丝的额外二件套

- 移除两名角色的默认二件套限制，用户仍可在优化器中自行指定套装。此项调整只改动角色推荐配置。
- [PR #171](https://github.com/ZztIsolation/zzz_calculator/pull/171) 随 [`074a1f7` 发布](https://github.com/ZztIsolation/zzz_calculator/actions/runs/50631453027)。

## 2026-12-20 — 第四阶段建模（方案 A）：`agents.json` 紧凑序列化扩容、局内暴伤定向转化与零号·安比 / 格莉丝主控

- 问题：① [data/agents.json](../data/agents.json) 体积已达 `960.9 KB`，距生产单文件 1 MiB 校验上限仅余 `85.6 KB`；② 零号·安比核心被动「电位差」按自身局内暴击伤害的一定比例（`15..30%`，潜能 1 起额外 `+5%` 达 `35%`）转化为 `[追加攻击]` 暴击伤害，原有 `effectFormula.js` 与标量评分核尚未放行 `inCombatStat: critDmg → critDmg(skill)`，且全局增伤来源分派与事件条件处理存在缺失；③ 零号·安比（`1381`）与格莉丝（`1181`）尚未录入主控数据、3.4 潜能觉醒（P1–P6）、全技能表与 Enka 映射。
- 变化：
  - **`agents.json` 紧凑序列化扩容（[data-file-serializer.js](../backend/data-file-serializer.js)、[server.js](../backend/server.js)、[data/agents.json](../data/agents.json)、[maintenance-api.test.js](../tests/maintenance-api.test.js)）**：将目录序列化抽离为纯函数并将 `agents.json` 改为 1 空格缩进 + 纯叶子小对象单行格式，不改动生产控制面即可在新增两位主控与完整潜能分档后将文件控制在 `~755 KB`（留足 `290+ KB` 余量），并补充转义/长串/嵌套与 1 MiB 回归断言。
  - **局内暴伤转化、标量核统一分派与事件条件对齐（[effectFormula.js](../core/effectFormula.js)、[calculator-core.js](../core/calculator-core.js)、[maintenanceValidation.js](../core/maintenanceValidation.js)、[EffectRulesEditor.vue](../webapp/src/components/maintenance/EffectRulesEditor.vue)、[BuffModifiersEditor.vue](../webapp/src/components/maintenance/BuffModifiersEditor.vue)、[formula.test.js](../tests/formula.test.js)）**：放行自身来源 `inCombatStat: critDmg → critDmg(skill)` 并统一两套标量核来源分派与混合核暴击依赖标记（修复 `critDmg → default dmgBonus` 严格优化漏解）；全局增伤动态公式挂 `eventStunned`/`eventDamageKind` 统一按事件修正结算，并与维护校验及编辑器口径对齐；新增 `addSkillTag` Buff 修饰支持按潜能与额外能力动态附加招式标签。
  - **新增主控零号·安比（`soldier_0_anby` / `1381`）与格莉丝（`grace_howard` / `1181`）（[data/agents.json](../data/agents.json)、[data/agent_skills.json](../data/agent_skills.json)、[data/w_engines.json](../data/w_engines.json)、[data/combat_buffs.json](../data/combat_buffs.json)、[data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json)、[agentTaxonomy.ts](../webapp/src/utils/agentTaxonomy.ts)、[soldier_0_anby.md](characters/soldier_0_anby.md)、[grace_howard.md](characters/grace_howard.md)）**：补全两位角色完整 3.4 潜能觉醒（P1–P6，默认 P6）、P0 与 P1–P6 分档默认轴（安比 6 影按 24 白雷闭合结算 `0+4` 电磁涡流，连携/终结技通过额外能力 `addSkillTag` 仅在 P1+ 且开启额外能力时视为追击；格莉丝补齐 3 次脉冲手雷直伤并按官方百科修订 `1797594875` 录入固定 `357%` 六属性异放）、6 档影画说明与推荐主词条、双源核对 1–16 级技能表、关联既有专武（`zzz_wiki_1197` 牺牲洁纯、`zzz_wiki_214` 嵌合编译器）、带头像图标的队友条目、300×300 官方铺底头像与缩略图、Enka `1381/1181` 主控映射、`test:soldier-0-anby-damage` / `test:grace-damage` 与 `phase4-agents.e2e.ts`。
- 关键边界：零号·安比普攻自动合计取强化三段（不含 `hit_3_finisher`）；格莉丝核心被动电异常积蓄效率、感电预叠稳态假设与普攻物理+电混伤拆分不做动态时间线模拟；安比队友条目默认按满潜快照计，详见各自角色专题文档。
- 验证：在独立工作树分支 `feat/modeling-phase4`（基于 `origin/main@81d7c0b`）运行全量 4 组 CI 测试（85 项脚本 + 前端 Vitest）、`npm run build:server`、三项全库技能巡检（`check-releases --expect-fixed` / `check-buff-coupling` / `check-hit-totals`）与隔离端口 Playwright 浏览器 E2E（含真实打包浏览器 Worker 严格 Top-10 对照）。

## 2026-12-20 — 卢西娅、耀嘉音和蕾米埃尔的队友技能随影画调整

- 卢西娅原先固定按 12 级计算，耀嘉音和蕾米埃尔手动切换影画后仍沿用旧技能等级。
- 三人现按[队友技能成长](modeling.md#效果来源与目标)自动取档，取消耀嘉音和蕾米埃尔的技能等级输入。卢西娅的生命值和每条增益的覆盖率继续独立调整。
- 按技能练满估算，未练满时可能高估收益。露西仍按 600 点攻击力计算。耀嘉音 16 级增伤的资料差异见[队友角色说明](characters/teammates.md#耀嘉音yaojiayin)。
- 本地验证覆盖双槽切档、旧存档与导入同步、维护保存回读、白盒和浏览器优化器前十名对照。

## 2026-12-20 — 知更鸟「守护咏叹」随影画提升

- 原先所有影画都按 12 级特殊技计算，3 影起会少算防御力。
- [知更鸟](characters/teammates.md#知更鸟robin)的技能卡片、局内面板、白盒和优化器现按队友影画自动选档。即使勾选项不变，切档也会重新计算。调整其他无关队友的槽位不会改变计算输入。
- 默认特殊技已练满。切档保留初始生命值、覆盖率和重音节拍选择。此前用自定义固定防御力补差的配装需要手动取消补差。
- 本地验证覆盖影画升降档、导入与存档回读、维护保存、桌面和手机宽度下的队友卡片，以及优化器前十名与独立固定防御力算例的对照。

## 2026-12-20 — 自定义 Buff 系统精简版方案 B（首版）：统一属性架构、面板补齐与计算/优化器缺陷修复

- 问题：① 自定义 Buff 长期依赖两份手写数组，缺失固定防御力、固定生命值、穿透值、异常精通、异常掌控（固定/%）、冲击力（固定/%）与能量自动回复% 等 9 项常规面板入口。② 存在 6 处会直接影响计算、展示或存量数据的缺陷：当前属性减抗误存为全局 `enemyResReduction` 导致混伤角色全属性吃满减抗；指定角色「该大类全部招式」因表单丢空 `moveId` 立即跳回第一招；旧版隐藏属性编辑时按数组下标回退为固定攻击力；规则覆盖率仅展示未接入计算与白盒；工作台按 `activeBuffIds` 计数导致自定义 Buff 始终显示 `0`；多条自定义规则共用默认 ID 导致白盒来源串名；且生效的负值自定义增益会导致精准优化器错误剪枝漏解。
- 变化：
  - **统一属性定义与治理守门（[customBuffDefinitions.js](../core/customBuffDefinitions.js)、[shared-combat.js](../core/shared-combat.js)、[calculator-core.js](../core/calculator-core.js)）**：建立单一自定义 Buff 属性定义表（取消下拉数组下标绑定，改用稳定 `optionId`）与原生分组元数据，补齐 9 项常规面板属性与「固定防御」常用入口；新增全核心战斗增益属性的三分类守门表与自动化检查；全局与技能定向对称提供「全属性减抗%」与「当前属性减抗%」（新建按唯一招式属性或当前结算属性预选，保存后固化为单属性，流明继续隐藏抗性选项）；技能定向暂停新建无招式来源的 `disorderDamageBonus`；`enemyDefIgnore` 保留独立身份不再靠文案猜测。
  - **计算原生通道、覆盖率、白盒与负值优化器安全（[calculator-core.js](../core/calculator-core.js)、[shared-combat.js](../core/shared-combat.js)、[build.ts](../webapp/src/stores/build.ts)、[optimizer.ts](../webapp/src/stores/optimizer.ts)）**：将自定义 Buff 的 `stats` 与 `effects` 经共享 `buildCustomBuffManualEntries` 接入 `calculateInCombatPanel` 与 `createInCombatPanelCalculator` 的原生规则覆盖率与 `runtimeInput` 通道（按字段合并多处运行时、未声明覆盖率忽略残余注入、显式声明完整保留 `0%`，`sanitizeAddedCombatBuffs` 同步透传 `enabled` / `coverage` / `optionId`），统一按 `enabled !== false` 过滤并分配唯一规则 ID 消除白盒来源串名与重复标签；`optimizerStatMetadata` 在存在生效负值自定义增益时同步关闭 `safeForSuperBound` 与 `strictMonotonic` 安全回退穷举（停用或 0% 覆盖率不触发）；升级优化结果缓存 `calculationSemanticsVersion` 至 `3`。
  - **桌面端常驻属性网格与工作台联动（[useCustomBuffPanel.ts](../webapp/src/components/workbench/buffs/useCustomBuffPanel.ts)、[useEnvironmentBuffPanel.ts](../webapp/src/components/workbench/buffs/useEnvironmentBuffPanel.ts)、[EnvironmentBuffModalPanel.vue](../webapp/src/components/workbench/buffs/EnvironmentBuffModalPanel.vue)、[useBuffDraftSession.ts](../webapp/src/components/workbench/buffs/useBuffDraftSession.ts)、[BuffPickerModal.vue](../webapp/src/components/BuffPickerModal.vue)、[WorkbenchView.vue](../webapp/src/views/WorkbenchView.vue)）**：拆出独立 `useCustomBuffPanel.ts`，将左栏升级为 `58fr` 常驻分类属性网格（顶部复用 `WorkbenchSegmentedControl` 分段滑块切换增幅对象，含常驻别名搜索如暴伤/爆伤/固防、常用分类、面板 `3×3` 攻/生/防基准矩阵、带官方属性图标的 `2×3` 六属性增伤/锐化、指定招式可折叠摘要条、紧贴网格末行的数值/0%–100% 覆盖率/添加卡与按需展开备注名），支持点属性自动聚焦数值框、回车添加及连续添加保留对象/招式上下文，无全局变更时弱化底栏「应用选择」；修复「该角色此大类的全部招式」跳回第一招与重复点击对象重置属性；右栏 `42fr` 改为属性名优先的紧凑清单（默认自动命名去重、一键启停、点击数值原地微调、新增项短暂强调、完整展示作用范围与 `<100%` 覆盖率、修复 `<4` 条搜索框消失锁死筛选，并对旧隐藏属性/多效果/失效招式做只读安全保护，对旧版全属性减抗如实按全属性标注并允许编辑）；底栏「应用选择」与「保存并继续」以及切换编辑条目新增未提交草稿拦截提示；修正工作台胶囊与摘要计数。
  - **测试与契约同步（[tests/custom-buffs.test.js](../tests/custom-buffs.test.js)、[tests/shared-combat.test.js](../tests/shared-combat.test.js)、[BuffPickerModal.test.ts](../webapp/src/components/BuffPickerModal.test.ts)、[build.test.ts](../webapp/src/stores/build.test.ts)、[optimizer.test.ts](../webapp/src/stores/optimizer.test.ts)、[webapp/e2e/custom-buffs.e2e.ts](../webapp/e2e/custom-buffs.e2e.ts)、[webapp/e2e/calculation-modal-layout.e2e.ts](../webapp/e2e/calculation-modal-layout.e2e.ts)、[package.json](../package.json)、[scripts/ci-test-groups.js](../scripts/ci-test-groups.js)、[docs/regression-contract.md](regression-contract.md)）**：新增自定义 Buff 专项计算/优化器/治理回归入口 `test:custom-buffs` 与端到端浏览器回归 `custom-buffs.e2e.ts`，同步 CI 清单、弹窗布局 E2E 与回归契约。
- 关键边界：首版保留全局/指定角色招式/通用技能大类三种增幅对象与单条编辑结构；六属性自由选择器、技能定向双暴/穿透、多效果编辑器、异常结算目标、技能标签、复制按钮、按角色特性动态推荐与未匹配循环诊断延后至二期；存量旧版 `enemyResReduction` 配置不自动猜测改写，仅如实标注按全属性生效。
- 验证：在隔离 worktree 分支 `feat/custom-buff-v2` 完成 `npm run build:webapp`、`node scripts/ci-test-groups.js --check`、全量 CI 测试组与 Playwright 跨分辨率 E2E（含 `custom-buffs.e2e.ts` 与 `calculation-modal-layout.e2e.ts`）。

## 2026-12-19 — 第三阶段建模与修复：爱芮/柏妮思固定倍率异放、核心基础回能机制、自定义面板防丢与奥菲丝/希希芙主控

- 问题：① 2026-12-18 正式服热更后，全库仍剩爱芮与柏妮思处于旧比例异放（`originalAnomalyRatio`）；② 核心技 A/C/E 的「基础能量自动回复 +0.12」经 1080p 实机面板证实为基础加法 `(1.2 + 0.36) × (1 + 回能%)`（满配 `3.744`），旧实现把柏妮思录成三个 `+10%` 百分比相加，导致高回能配装少算 `0.288~0.504`；③ `compileInitialEnergyFormula` 与固定标量核尚不支持带基础偏置的 `atkFlat` 与事件修正 `electricDefIgnore`，且维护页切回能来源误设 `storedPercent`；④ 自定义面板 260ms 防抖保存下立刻刷新或快速切角色/切模式会丢末次改动。
- 变化：
  - **自定义面板防丢持久化与精度修复（[custom-panel-storage.ts](../webapp/src/runtime/custom-panel-storage.ts)、[custom-panel.ts](../webapp/src/stores/custom-panel.ts)、[customPanel-core.js](../core/customPanel-core.js)、[WorkbenchView.vue](../webapp/src/views/WorkbenchView.vue)、[personal-backup.ts](../webapp/src/runtime/personal-backup.ts)、[local-store.js](../webapp/src/runtime/local-store.js)、[App.vue](../webapp/src/App.vue)）**：通过 `sessionStorage` 同步暂存校验后草稿（带基线指纹、递增序号与失效版本号）并排队执行加锁提交；冲突状态下冻结自动提交、仅在显式点击“保留当前”时按观察版本复核覆盖；通过失效版本号与锁内账号校验拦截清空/删号/恢复后的在途旧写入回写，且恢复失败回滚保留原草稿；同页队列追踪自身已确认指纹避免自冲突，正式提交前按当次输入重算异常源快照并在共享 Buff 变更时同步持久化；自定义面板保留完整 `energyRegen` 精度避免跨档进位。
  - **爱芮与柏妮思固定倍率异放收口（[data/agents.json](../data/agents.json)、[releaseUiDescriptors.ts](../webapp/src/components/workbench/calculation/releaseUiDescriptors.ts)、[aria.md](characters/aria.md)、[burnice_white.md](characters/burnice_white.md)）**：按官方百科 `1793`（修订 `1797658045`）与 `840`（修订 `1797658330`）将两人切至 `fixedAnomalyMultiplier`（爱芮 7 档 `9..18%`、柏妮思六属性固定 `300%`），全库 7 名异放角色 26 个方案 `originalAnomalyRatio` 归零。
  - **核心基础回能节点与初始回能公式编译（[calculator-core.js](../core/calculator-core.js)、[effectFormula.js](../core/effectFormula.js)、[maintenanceValidation.js](../core/maintenanceValidation.js)、[CoreSkillEditor.vue](../webapp/src/components/maintenance/CoreSkillEditor.vue)、[EffectRulesEditor.vue](../webapp/src/components/maintenance/EffectRulesEditor.vue)）**：新增 `energyRegenBase` 核心基础回能节点并单独迁移柏妮思 A/C/E（60% 回能由 `2.28` 校准为 `2.496`，80% 为 `2.808`）；扩展初始回能带偏置阶梯公式编译支持 `atkFlat` 与 `electricDefIgnore`（含 `multiplyResolvedValue` 修饰器与固定标量核 `scoreObjectiveScalar` / `scoreCombinedScalar`）；修复维护页回能公式单位误设 `storedPercent`。
  - **新增主控奥菲丝&「鬼火」（`1301`）与希希芙（`1521`）（[data/agents.json](../data/agents.json)、[data/agent_skills.json](../data/agent_skills.json)、[data/w_engines.json](../data/w_engines.json)、[data/combat_buffs.json](../data/combat_buffs.json)、[data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json)、[orphie_magusa.md](characters/orphie_magusa.md)、[xixifu.md](characters/xixifu.md)）**：补齐两人主控数据、紧凑单行技能表（奥菲丝拆火刀 `followUp`、希希芙 `蚀骨` 归属 `basic`）、专武关联（`zzz_wiki_1586` 嚣枪喧焰、`zzz_wiki_1941` 鳞齿寻踪）、队友条目纠偏与补缺（保留全部旧 ID）、Enka `1301/1521` 主控映射与 `test:orphie-damage` / `test:xixifu-damage` 优化器穷举回归。
- 关键边界：回能转换中间档 `floor` 阶梯与连续线性待实机单变量复核；柏妮思 `灼热抛接法` 直伤倍率百科仍为空暂未录入；奥菲丝与希希芙默认循环按各自单失衡周期自身输出建模（6 号位团队满额回能取舍详见专题文档）。
- 验证：全量 `npm test`（含 82 组脚本与前端单测）、`npm run build:server`、全库 Skill 检查脚本（`check-releases --expect-fixed` / `check-buff-coupling` / `check-hit-totals`）及隔离 Playwright 浏览器回归。

## 2026-12-19 — 第二阶段角色建模：南宫羽二影踉跄与固定倍率异放、薇薇安方案 B（潜能/技能库/六影）与仪玄四影实证收口

- 问题：① 南宫羽二影「踉跄」额外 `+30%` 失衡易伤在自身与队友（`buff_2c59dfda5b`）条目中均写为独立规则，导致关闭额外能力或覆盖率未满时仍凭空叠加 `+30%`（基础 150% 下错得 `180/180/195/210%` 而非 `150/150/180/210%`）；且 2026-12-18 3.4 正式服热更已将南宫羽与薇薇安的异放统一为固定倍率（官方百科 `1852` 修订 `1797609880` 与 `1276` 修订 `1797609837`）。② 薇薇安此前缺少技能库、潜能觉醒「星月诗篇」（P1–P6）、完整六影说明、四影三招必暴、六影 1–5 护羽特殊异放方案与队友潜能增益；同时原有 `defaultDamageConfig` 优先展开 `skillGroups`，会抢占无管理员默认配置的异放角色单次默认目标；固定倍率异放白盒与稠密评分路径在存在非 `release` 目标的 `baseMultiplierBonus` 规则时会误显或误算修正。③ 仪玄四影「静心」需核实 3.4 正式服实际消耗与两招共享口径。
- 变化：
  - **共享核心与前端最小通用扩展（[anomalyRelease.js](../core/anomalyRelease.js)、[shared-combat.js](../core/shared-combat.js)、[calculator-core.js](../core/calculator-core.js)、[damageWhiteBox.js](../core/damageWhiteBox.js)、[maintenanceValidation.js](../core/maintenanceValidation.js)、[build.ts](../webapp/src/stores/build.ts)、[useEventBreakdown.ts](../webapp/src/components/workbench/calculation/useEventBreakdown.ts)、[CalculationEventInspector.vue](../webapp/src/components/workbench/calculation/CalculationEventInspector.vue)、维护页编辑器）**：新增独立异放乘区 `releaseMultiplierBonus`（与 `releaseProficiencyYieldBonus` 独立乘算）并贯通普通、白盒、编译、稠密、固定套装、区间上界、维护校验与工作台预览；修复固定倍率异放结算、白盒与 `damageModifierAppliesToCompiledEvent` 的 `baseMultiplierBonus` 目标隔离（仅 `release` 目标生效，`attribute`/`default` 不误算亦不误显）；调整 `defaultDamageConfig` 回退优先级为“显式管理员默认 > 异放单事件默认 > 纯技能组展开”（无角色名硬编码）并在降影画时自动回退已锁定高影画异放方案。
  - **南宫羽（`nangongyu`，`1511`）缺陷修复与固定倍率更新（[data/agents.json](../data/agents.json)、[data/combat_buffs.json](../data/combat_buffs.json)、[docs/characters/nangongyu.md](characters/nangongyu.md)、[tests/nangongyu-damage.test.js](../tests/nangongyu-damage.test.js)）**：自身与队友二影踉跄改为 `addValue` Buff 修饰器（保留既有 ID `buff_ce11acbda2` / `buff_2c59dfda5b` 及老档兼容，失衡易伤严格为 `150/150/180/210%`，非失衡为 `100%`）；核心七档与 8 个异放方案统一迁移至 3.4 正式服固定倍率（常规 450%、六影 500%，每层 `+25%`、二影核心颤音每层 `+35%`），保留原 8 方案 ID 与默认四层颤音。
  - **薇薇安（`vivian`，`1331`）方案 B 完整落地（[data/agents.json](../data/agents.json)、[data/agent_skills.json](../data/agent_skills.json)、[data/combat_buffs.json](../data/combat_buffs.json)、[data/w_engines.json](../data/w_engines.json)、[docs/characters/vivian.md](characters/vivian.md)、[tests/vivian-damage.test.js](../tests/vivian-damage.test.js)、[webapp/e2e/vivian-phase2.e2e.ts](../webapp/e2e/vivian-phase2.e2e.ts)）**：入库 5 大类 15 招式 40 行技能表（1–16 级，按 Nanoka 3.4 线性公式修正百科 3 格笔误，保持单行数值紧凑格式）；核心七档与 6 个异放方案（默认 `core_passive` + 六影 `cinema6_special_release_1..5`）统一采用百科 `1797609837` 固定倍率；补全潜能觉醒 P1–P6（新构筑默认 P6，保留老档/显式 P0，区分积蓄效率仅描述、自身掌控为局内固定值、全队增伤 `7%×3`、全队紊乱 `+15%` 与自身异放独立 `+20..65%`）；补全 6 档影画说明、4 影三招必暴（仅直伤）与 3 组实战常用 `skillGroups`（保持默认单次自源侵蚀异放、不预选队友）；保留既有 2 条队友增益并新增 `vivian.potential.starlight_poem`；校验专武「飞鸟星梦」（`zzz_wiki_1277`）五档并留存三份正式快照与来源 fixture。
  - **仪玄（`yixuan`，`1371`）四影「静心」实证记录与回归（[docs/characters/yixuan.md](characters/yixuan.md)、[tests/yixuan-damage.test.js](../tests/yixuan-damage.test.js)）**：采纳保守方案，不改 `core/` 与 `data/agents.json` 既有默认值（`2 层 × 100%`）及 5 组技能组；在角色专题补记 3.4 正式服实证消耗机制（无主 HUD 图标、`凝云术` 与 `墨烬影消` 整套共享、结束后一次性清空 `2→0`）、按轴手调覆盖率指引（`50% / 75% / 100%`）、20 组盘库满编配队 `0.0000%` 优化灵敏度及未单拆窄边界，并在测试中锁定四影覆盖率与 `[1,1] === [2,0]` 三路径等价。
- 关键边界：爱芮与柏妮思的 2026-12-18 固定倍率异放迁移留待后续阶段（本轮不改）；薇薇安六影 3 护羽（`3×`）经 3.4 实机同帧跳字验证、5 护羽（`5×`）来自原文，1/2/4 护羽为线性推导；薇薇安参考轴与单次默认选盘对照作为研究证据记录但不改变用户选定的方案 B 默认目标；仪玄单次喧响大/琉音转大/六影调息大独立 `0→1` 跳字与中途打断帧序尚无公开孤立样本；单事件模型不模拟异常积蓄速度与持续跳数时间线。
- 验证：运行两角色与仪玄专项、全套异放/白盒/维护/编译/目录大小测试、角色建模 Skill v0.3.0 专项检查、完整 `npm test`、`npm run build:webapp` 与独立临时副本上的 Playwright 浏览器回归（含工作台、Worker 优化器与维护保存回读）。

## 2026-12-18 — 技能目录保存与发布校验

- 完整技能表超过了生产验证副本的单文件 1 MiB 上限。维护页保存时将每条技能的等级数值排在同一行，保留原有字段、顺序和精度。
- 维护接口测试检查保存回读后内容与格式是否一致，部署管理器测试逐项检查验证目录的文件大小。生产上限和校验流程不变。

## 2026-12-18 — 自定义面板与强攻角色配装分析

- 在设置中切换工作台模式后，可直接输入局外属性、选择套装，查看副词条收益曲线并比较主词条。切回驱动盘模式可恢复原配装。
- 席德、朱鸢、浅羽悠真与三名已开放的命破角色可同时选择，主控角色共 29 名。自选技能会按影画限制可用招式，已保存的选择保留原引用。
- 自定义面板单独保存，驱动盘优化仍在驱动盘模式下运行。验证入口见[面板计算](../tests/custom-panel-core.test.js)、[模式切换](../webapp/e2e/custom-panel.e2e.ts)和[角色配置回读](../webapp/e2e/seed-zhu-yuan.e2e.ts)。

## 2026-12-18 — 修正伊德海莉分段合计与命破子段定向隔离、般岳明王共享层数与二影核心依赖

- 问题：① [core/skillMultiplierCandidates.js](../core/skillMultiplierCandidates.js) 在遇到 `hit_N_*` 派生替代行（如伊德海莉 `basic_shattered_grief` 插入的 `hit_1_derived` 125.1%）时会打断连续主段块，导致 `__generated_hit_total` 漏算 `hit_1`（仅合二三段 588.6% 而非普通三段 710.9%）；同时命破（`sheer`）计算路径缺少总倍率逐段展开，仅开启伊德海莉第三段 +30% 增伤时 `hit_1`/`hit_2` 会外溢蹭吃第三段增益（旧版总计较二三段之和高 7.27%）。② 般岳额外能力「绝巅」（5%/层）与六影「降世明王」（8%/层）原为两套独立叠层控件，在六影下只调额外能力至 1 层会得到 29% 而非 13%；二影「嗔恨如刀」原为独立固定规则，关闭核心被动或调整核心覆盖率时仍凭空提供 +15% 火伤与 +15% 暴伤。
- 变化：
  - **派生变体跳过与命破分段展开（[skillMultiplierCandidates.js](../core/skillMultiplierCandidates.js)、[calculator-core.js](../core/calculator-core.js)）**：`firstValidHitBlock` 跳过紧邻主段的 `hit_N_*` 互斥/派生变体行（既不并入总计也不打断主段连续块）；为 `sheer` 事件补齐 `generatedSkillComponents` 透传、`generatedSheerDamageComponentEvents` 展开与 `aggregateGeneratedSheerDamageEvent` 聚合，同步贯通普通计算、白盒、快速总伤、compiled、indexed、dense、固定套装评分与严格优化器/Worker 路径，并补齐仅部分子段命中 `finalDmgBonus` 时的父白盒“分段”标识。
  - **跨来源共享层数组与 `addValue` Buff 修饰器（[shared-combat.js](../core/shared-combat.js)、[calculator-core.js](../core/calculator-core.js)、[damageWhiteBox.js](../core/damageWhiteBox.js)、[maintenanceValidation.js](../core/maintenanceValidation.js)、[server.js](../backend/server.js)、[useBuffDraftSession.ts](../webapp/src/components/workbench/buffs/useBuffDraftSession.ts)、[build.ts](../webapp/src/stores/build.ts)、[BuffModifiersEditor.vue](../webapp/src/components/maintenance/BuffModifiersEditor.vue)、[EffectRulesEditor.vue](../webapp/src/components/maintenance/EffectRulesEditor.vue)、[AgentEditor.vue](../webapp/src/components/maintenance/editors/AgentEditor.vue)）**：在计算核心、工作台与持久化统一支持同一角色跨自身 Buff 的共享 `stackGroup`（含单边手改优先于未改默认值、双边冲突按权威主来源归并的旧存档兼容策略）及 `buffModifiers` 的 `addValue` 加算操作（仅限修饰 Buff 效果规则、拒绝技能倍率行，随目标规则覆盖率缩放，关闭原 Buff 时贡献为 0，无说明兜底文案不暴露内部 ID）；维护页补齐角色自身 Buff 候选、`addValue` 表单过滤与切换保护及跨 Buff 共享层数组编辑校验。
  - **般岳目录修订与测试文档同步（[data/agents.json](../data/agents.json)、[tests/yidhari-damage.test.js](../tests/yidhari-damage.test.js)、[tests/banyue-damage.test.js](../tests/banyue-damage.test.js)、[tests/damage-whitebox.test.js](../tests/damage-whitebox.test.js)、[tests/maintenance-validation.test.js](../tests/maintenance-validation.test.js)、[tests/agent-maintenance-api.test.js](../tests/agent-maintenance-api.test.js)、[tests/shared-combat.test.js](../tests/shared-combat.test.js)、[BuffPickerModal.test.ts](../webapp/src/components/BuffPickerModal.test.ts)、[build.test.ts](../webapp/src/stores/build.test.ts)、[MaintenanceView.test.ts](../webapp/src/views/MaintenanceView.test.ts)、[docs/characters/yidhari.md](characters/yidhari.md)、[docs/characters/banyue.md](characters/banyue.md)、[docs/modeling.md](modeling.md)）**：般岳额外能力与六影共用 `stackGroup: "banyue_wisdom_king"`（「明王层数」），二影改为修饰核心被动的两条 `addValue` 修饰器，保留全部旧 ID、默认三层收益与六影独立 `摧岳 +600%`。
- 关键边界：伊德海莉 `hit_1_derived` 保持独立可选且不混入 `__generated_hit_total`，单独 `hit_3` 默认轴不变；`addValue` Buff 修饰器仅支持 Buff 效果（不支持技能倍率行），般岳旧存档若单独保存过 2 影旧覆盖率读取不报错但实际覆盖率统一跟随核心被动；般岳六影在关闭额外能力时保留独立明王 0–3 层（0/8/16/24%）与 `摧岳 +600%`，无击破/支援队友下六影明王具体数值口径留待实机复核；当前分支不改变默认角色与隐藏开关。
- 验证：运行两角色专项回归、白盒/维护/API/全量 `npm test`、`npm run build:webapp`、隔离 `origin/main` 预演兼容验证、Playwright 浏览器回归与角色建模 Skill 0.2.0 两项通用检查。

## 2026-12-18 — 开放浅羽悠真，按单次失衡爆发选盘

- 原模型只收录终结技和强化特殊技，按单次大招选盘时无法反映冲刺攻击增伤和潜能电抗无视的收益。潜能「贯注」只乘基础攻击力，漏掉了驱动盘对局外面板的贡献。
- [浅羽悠真](characters/asaba_harumasa.md)已接入工作台、优化器与 Enka 展柜导入。技能库从 4 招扩展到 19 招，贯注改按局外面板计算。默认按一次失衡内的终结技、连携技、强化特殊技和十刀飞弦·斩评分，觉醒后包含散华与逐雷。保留原单大组，新增失衡三刀和琉音双大组。
- 默认开启超频，假设队伍满足条件且已叠满锋芒和如影相随，不预选队友。逐雷在目标未失衡时不造成伤害，暂不计冲刺类增伤。电壶、箭矢与影画额外攻击按快照和手动次数处理。
- 整合至强攻角色合入分支并适配 PR #159 局外面板取整规则后复跑全量角色、目录、优化器与前端回归。

## 2026-12-18 — 新增「席德」（`seed`）与朱鸢（`zhu_yuan`）全量建模、专武关联与实战默认方案

- 问题：目录此前已收录「席德」的队友条目（`seed.core_vanguard_bright_attack`、`seed.cinema_2_encirclement_def_ignore`）及两把 S 级强攻专武「机巧心种」（`zzz_wiki_1553`）与「防暴者Ⅵ型」（`zzz_wiki_211`），但尚未作为可选主控角色录入「席德」（`1461`）与朱鸢（`1241`）；「席德」的队友条目缺少强攻定位约束与排除自身守卫，「防暴者Ⅵ型」的 8 次充能以太普攻/冲刺增伤规则尚未开放显式覆盖率控制。
- 变化：
  - **「席德」（`seed`，游戏 ID `1461`）完整交付**：依据官方百科词条 `1499`（修订 `1793886074`）与 Nanoka `3.4`（`1461`）交叉核对并保存原始快照，校准百科 8 格手工笔误（含 `绯芯爆裂` L13 失衡 `61.2% → 621.2%`），在 [data/agent_skills.json](../data/agent_skills.json) 录入 6 大类 16 招式 40 行倍率（按物理/电拆分 `霜蕊轮舞` 1–2 段与 3–4 段，为 `落华·重戮` 拆分常规/快速 `damage` 与 `铁萼雨幕` 衔接 `ex_chained_damage` 两行，独立建模 6 影 `有心论` 165%×3 额外激光）；在 [data/agents.json](../data/agents.json) 录入 60 级白值、核心 A–F 节点与 `花链协议` 七档成长（仅吃自身 `[强袭]` 与 `[围杀]`）、额外能力 `奇兵轰临`、1/2/4/6 影增益（2 影能耗增伤严格锁定 `ex_chained_damage` 不外溢）、4 个常用技能组及按用户决定配置的 0/1/6 影**双强攻轮切单轮个人输出**默认方案（区分失衡前轮切与失衡期爆发，不计第二强攻伤害、不预设默认队友）；在 [data/w_engines.json](../data/w_engines.json) 为 `zzz_wiki_1553` 绑定 `relatedAgentId: "seed"`；在 [data/combat_buffs.json](../data/combat_buffs.json) 保留既有队友 Buff ID 不变并补齐 `requirement: { specialty: "attack", excludedAgentIds: ["seed"] }` 防非强攻误吃与自身双吃。
  - **朱鸢（`zhu_yuan`，游戏 ID `1241`）完整交付**：依据官方百科词条 `634`（修订 `1792245766`）与 Nanoka `3.4`（`1241`）交叉核对并保存原始快照，校准百科 10 格手工笔误（含 `掩护射击` L8 失衡 `84.3% → 68.2%`）并保留 `终结技：歼灭模式MAX` 失衡倍率 14 格精确两位小数；在 [data/agent_skills.json](../data/agent_skills.json) 录入 6 大类 15 招式 45 行倍率（按客户端积蓄与实机跳字将突击模式 `不许动！` 拆为 1/3 物理段与 2/4/5 以太段且分支内采用连续 `hit_N` 行号，确保玩家可选总倍率分别完整聚合 `361.9%` 与 `880.7%` 而不漏算二段；将压制模式 `请勿抵抗` 与 `火力压制` 拆为互斥的普通弹物理分支与强化霰弹以太分支，独立建模 6 影 `以太余温` 220%×4 额外鹿弹）；在 [data/agents.json](../data/agents.json) 录入 60 级白值、核心 `特种弹药` 失衡内外双规则（核心 F 非失衡 `+40%` / 失衡 `+80%`，仅命中压制强化霰弹）、额外能力 `武装协同` `+30%` 暴击、2/4 影强化霰弹专属增益、3.x 合法推荐盘（`拂晓行纪`、`拂晓生花`、`混沌重金属`）、4 个常用技能组及按用户决定配置的 0/1/6 影**单次失衡爆发**默认方案（18 / 27 枚强化霰弹与 8 枚余温鹿弹，不预设默认队友）；在 [data/w_engines.json](../data/w_engines.json) 为 `zzz_wiki_211` 绑定 `relatedAgentId: "zhu_yuan"` 并为充能增伤补齐 `coverage`；入库 `300×300` 官方标准方头并生成缩略图，在 [agentTaxonomy.ts](../webapp/src/utils/agentTaxonomy.ts) 补齐拼音检索别名，并同步 `1461 -> seed` 与 `1241 -> zhu_yuan` Enka 映射。
  - **测试与文档**：新增 [tests/seed-damage.test.js](../tests/seed-damage.test.js)、[tests/zhu-yuan-damage.test.js](../tests/zhu-yuan-damage.test.js)、两套 16 级来源 fixture 及浏览器端到端回归 [webapp/e2e/seed-zhu-yuan.e2e.ts](../webapp/e2e/seed-zhu-yuan.e2e.ts)，接入 `package.json` 与 `scripts/ci-test-groups.js`，同步更新 `tests/skill-targets.test.js`、`tests/attack-w-engines.test.js`、[docs/characters/seed.md](characters/seed.md)、[docs/characters/zhu_yuan.md](characters/zhu_yuan.md)、角色索引与来源快照索引。
- 关键边界：席德 `[钢能]` 与能量 `1:0.5` 转化、2 影超 60 能耗延长弹幕段数、6 影 3 秒自动冷却，以及朱鸢 `[强化霰弹]` 动态收支、1 影耗尽触发时序、6 影 12 弹计数与 -30 能耗、「防暴者Ⅵ型」8 次充能自动逐击扣减均不做自动时间线模拟；席德 6 影额外激光的电属性、触发次数及两角色 6 影额外攻击归入 `cinema` 大类、朱鸢 1–6 影 27 弹约 14 秒窗口（需延长失衡队友或手动连携前压）与「防暴者Ⅵ型」对三段连射的充能扣减粒度均在角色专题中明确区分录像事实与快照假设；朱鸢 `支援突击：自卫还击` 因双源无物理/以太子段分拆倍率按单条以太招式录入。
- 验证：整合至基于最新 `main` 的强攻角色合入分支并适配 PR #159 局外取整规则后复跑回归。

## 2026-12-18 — 正式开放三位 S 级命破代理人（星徽·比利、伊德海莉、般岳）

- 问题：在 3.4 第二期危局强袭战更新中暂设 `hidden: true` 的三位 S 级命破代理人（星徽·比利、伊德海莉、般岳）已完成本地实机验证，确认正式向终端用户开放。
- 变化：
  - **开放主控与队友目录（[data/agents.json](../data/agents.json)、[data/combat_buffs.json](../data/combat_buffs.json)）**：将 `starlight_billy`（星徽·比利）、`yidhari`（伊德海莉）、`banyue`（般岳）主控条目的 `hidden` 设为 `false`（可见主控 `23 → 26`，安比与浅羽悠真保持隐藏），并移除 `yidhari` 与 `banyue` 队友分组的 `hidden: true`（可见队友分组 `35 → 37`）；同步保留 `/discs` 隐藏角色下拉过滤逻辑。
  - **同步测试与文档（[tests/starlight-billy-damage.test.js](../tests/starlight-billy-damage.test.js)、[tests/yidhari-damage.test.js](../tests/yidhari-damage.test.js)、[tests/banyue-damage.test.js](../tests/banyue-damage.test.js)、[tests/formula.test.js](../tests/formula.test.js)、[docs/characters/README.md](characters/README.md)、三篇角色文档、[README.zh-CN.md](../README.zh-CN.md)、[README.md](../README.md)）**：还原可见性与队友属性/特性计数断言，更新角色可见状态与发布摘要。
- 关键边界：三位角色的技能表、专武关联、头像缩略图、默认计算轴与 Enka 游戏 ID 映射（`1531 / 1051 / 1471`）保持不变，站点默认角色仍为 `sunbringer`；未建模细节仍见各自角色文档。
- 验证：在独立发布工作树运行完整 `npm test`、`npm run test:webapp`、`npm run build:webapp`、`npm run build:server` 与部署配置校验，再走 PR 合入 `main` 与 `Promote deploy`。

## 2026-12-18 — 瘦身 `/api/catalog` 与静态目录导出，剔除前端可重建的派生副本

- 问题：生产部署候选 `c48e4b2` 在生产主机沙盒校验阶段返回 `execStatus=57`（`EXIT_SERVER_ENDPOINT_FAILURE`），排查确认 [server.js](../backend/server.js) 直接对完整内存上下文调用 `JSON.stringify(catalog)`，将前端 `normalizeCatalog()` 每次加载都会原位重新派生的 9 个 `display*` 重复集合（合计约 1.76 MB）及 10 个空 `*Map` 占位字段一并序列化输出，导致 `/api/catalog` 体积升至 `4,213,085` 字节，超出主机校验器 `4 MiB`（`4,194,304` 字节）单次响应上限（生产服务未切换、保持旧版 `5fc6353` 健康运行）。
- 变化：
  - **统一瘦身目录传输载荷（[core/calculator-core.js](../core/calculator-core.js)、[backend/calculator.js](../backend/calculator.js)、[backend/server.js](../backend/server.js)、[scripts/build-pages.js](../scripts/build-pages.js)）**：新增共享 `toWireCatalog(catalog)` 仅剔除 `display*` 派生重复数组与 `Map` 实例，保留 `defaultAgentId` 及全部主数据集合（`agents`、`agentSkills`、`wEngines`、`driveDiscSets`、`combatBuffs`、`teammateCombatBuffGroups`、`bosses`、`statRules`、`examples`、`gameIdMapping` 等）；`/api/catalog` 与 `static/catalog.json` 统一经由 `toWireCatalog()` 序列化，响应体积由 `4,213,085` 字节降至约 `2.45 MB`（-42%）。
  - **补齐往返等价与体积上限回归（[tests/catalog-api.test.js](../tests/catalog-api.test.js)）**：校验 `/api/catalog` 不含 `display*` / `*Map` 字段、体积严格低于 `4 MiB` 生产校验上限，且经 `normalizeCatalog()` 还原后的全量对象、派生集合、查找 Map 及 `buildMeta()` 结果与内存全量目录完全一致。
- 关键边界：所有前端与测试均通过 `catalog-loader.js` 的 `normalizeCatalog()` 自动重建 `display*` 集合与查找 Map，无业务行为变化；外部直读 `/api/catalog` 主字段（`agents`、`driveDiscSets`、`combatBuffs`、`bosses` 等）的脚本与生产门禁均保持兼容。
- 验证：本地运行 `test:catalog-loader`（含 `catalog-api.test.js`）、`test:server-production`、`test:maintenance-api`、`test:repository-integrity`、`npm run test:webapp`、`npm run build:webapp`、`npm run build:server` 与 `validate-deployment-config.js`。

## 2026-12-18 — 解禁并校准 3.4 第二期危局强袭战场地 Buff 与 Boss 敌情（同步第三期「尖峰」预录值）

- 问题：3.4 第二期危局强袭战（第 52 期，`2026-12-18 04:00 ~ 2027-01-01 03:59`）已正式开期，但此前基于 Nanoka `3.5.1+21067791` 预录入的 3 条场地 Buff、4 条 Boss 敌情及火/电双弱点新版「异构·基塔布鲁·滞变畸兽」仍处于 `hidden: true` 隐藏状态；且对照绝区零官方百科词条 `2392`（危局强袭战·第 52 期，修订 `1797561195`，`https://baike.mihoyo.com/zzz/wiki/content/2392/detail?mhy_presentation_style=fullscreen`）与 Nanoka `3.5.2+21242081`（`https://zzz.nanoka.cc/boss/690521`、`690531`）核对发现：① 3.4 危局第二期「攻砭」的 `[锋御]` 火属性伤害与锐化伤害由 `20%/20%` 上调为 `25%/25%`；② 第 52 期「新生之结·无名容盏」彻底移除了 51 期 `[裂核]` 叠层机制，重做为 `[完美反制]` 首领 `[控制技]` 使失衡易伤倍率提升 `35%`、全队锐暴伤害提升 `30%`，且首领失衡期间全队锐暴伤害额外提升 `15%`（异常伤害降低 `40%` 不变）；③ 3.4 危局第三期（`2027-01-01 ~ 2027-01-15`，仍隐藏）「尖峰」的全队防御力与锐化伤害由 `10%/10%` 上调为 `15%/15%`。
- 变化：
  - **场地 Buff 更新与解禁（[data/combat_buffs.json](../data/combat_buffs.json)）**：取消 `field.critical_assault.v3_4.p2.gongbian`（攻砭）、`field.critical_assault.v3_4.p2.xuyan`（墟湮）、`field.critical_assault.v3_4.p2.niyong`（逆涌）的 `hidden: true` 标记（总场地 Buff 78，可见 66→69，其余 9 条未开期继续隐藏）；将「攻砭」描述与结构化规则 `fireDmg` / `sharpDmgBonus` 更新为 `25%`；将仍隐藏的 `field.critical_assault.v3_4.p3.jianfeng`（尖峰）描述与 `defPct` / `sharpDmgBonus` 同步为 `15%`。工作台场地 Buff 弹窗按期号优先规则自动默认展示「危局强袭战 · 3.4 版本第二期」。
  - **Boss 与敌情更新与解禁（[data/bosses.json](../data/bosses.json)）**：将 `boss.integrated_girtablullu_stagnant_aberrant.v3_4` 与 3.4 第二期全部 4 条危局敌情（`newborn_knot_nameless_vessel.v3_4.p2`、`dream_bound_ye_shiyuan.v3_4.p2`、`girtablullu.v3_4.p2`、`integrated_girtablullu_stagnant_aberrant.v3_4.p2`）设为 `hidden: false`（总 Boss 29、可见 28→29；总敌情 50、可见 42→46，3.4 第三期 4 条继续隐藏）；按官方百科 `2392` 重构 `newborn_knot_nameless_vessel.v3_4.p2` 的 `enemyIntel` 与 `playerBuffs`（`newborn_knot_v3_4_p2_perfect_counter` 失衡易伤 `+35%` + 锐暴伤害 `+30%`、`newborn_knot_v3_4_p2_stunned_laceration` 失衡期间 `eventStunned: true` 锐暴伤害 `+15%`，保留 `v3_4.p1` 历史记录不变）；补齐「基塔布鲁」`v3_4.p2` 与「异构·基塔布鲁·滞变畸兽」`v3_4.p2/p3` 的操作得分原文并补充官方百科 `2392` 来源链接（保留正确词条名 `[凋蚀印记]`，不照搬百科中一处 `[调蚀印记]` 笔误）。
  - **测试与文档同步（[tests/field-buffs.test.js](../tests/field-buffs.test.js)、[tests/boss-catalog.test.js](../tests/boss-catalog.test.js)、[BuffPickerModal.test.ts](../webapp/src/components/BuffPickerModal.test.ts)、[README.zh-CN.md](../README.zh-CN.md)、[README.md](../README.md)）**：更新可见/隐藏基线计数与默认期断言，补齐「攻砭」「墟湮」「逆涌」「尖峰」及「新生之结」第 52 期失衡内外锐暴伤害独立算例验证。
- 关键边界：击破失衡值、毁伤回喧响、异常回能、异常积蓄抗性、侵蚀壁垒承伤与操作得分等未建模机制继续仅保留在描述中；3.4 第二期防卫战（`2026-12-25` 开期）与第三期危局/防卫战继续保持 `hidden: true`。
- 验证：本分支整合 `chore/hide-new-rupture-agents`（`9e82762`）后运行目录维护全部聚焦测试、完整 `npm test`、`npm run test:webapp`、`npm run build:webapp`、`npm run build:server`，再走 PR 合入 `main` 与 `Promote deploy`。

## 2026-12-18 — 暂隐藏新增三位命破角色并收口 `/discs` 隐藏角色下拉过滤

- 问题：本次准备先将 `main` 上的面板取整/贯穿力/照额外能力拆分、仪玄复核与技能目标浮窗发布至生产，而新增的三位 S 级命破角色（星徽·比利、伊德海莉、般岳）暂缓对外开放；同时此前驱动盘仓库页 `/discs` 的角色下拉直接读取未过滤的 `knownAgents`，会暴露隐藏角色（含既有隐藏的安比与浅羽悠真）并使新建套装预设默认落到隐藏角色。
- 变化：
  - **目录暂隐藏（[data/agents.json](../data/agents.json)、[data/combat_buffs.json](../data/combat_buffs.json)）**：将 `starlight_billy`、`yidhari`、`banyue` 主控条目与 `yidhari`、`banyue` 队友分组均标记为 `hidden: true`；保留 Enka 映射、专武关联与完整技能/测试数据，待后续统一开放时切回 `false` 即可。
  - **收口 `/discs` 下拉过滤（[catalog.ts](../webapp/src/stores/catalog.ts)、[useDiscInventory.ts](../webapp/src/components/discs/useDiscInventory.ts)、[useDiscLoadoutPresets.ts](../webapp/src/components/discs/useDiscLoadoutPresets.ts)、[DiscsView.vue](../webapp/src/views/DiscsView.vue)）**：新增 `displayKnownAgents`（仅含可见主控与可见队友）供 `/discs` 角色下拉与专属/排除筛选选项使用，新建预设默认选中首个可见角色；`knownAgents` 保持全量供历史已绑定驱动盘与套装预设名称解析，编辑已绑定隐藏角色的旧预设/专属盘仍保留原可读名称。
  - **测试与文档同步**：更新三位命破角色专项测试的 `hidden: true` 断言，补充 `catalog.test.ts` 与 `DiscsView.test.ts` 隐藏角色下拉过滤单测，并同步角色索引与三篇角色文档状态。
- 关键边界：隐藏角色的数据、Enka 映射与本地维护页编辑能力完整保留；待正式开放时改回 `hidden: false` 并还原三处可见性断言即可。
- 验证：本地在 `chore/hide-new-rupture-agents` 运行受影响 Node 目录/角色/导入/公式回归、全量 `npm run test:webapp` 与 `npm run build:webapp`（尚未合并 `main` 或执行 `Promote deploy`）。

## 2026-12-18 — 对齐局外生命/攻击取整、命破局外/局内贯穿力拆分、展示与结算分离、照额外能力独立拆分及基础白值修正

- 问题：对照 15 位 60 级代理人官方面板及仪玄/伊芙琳实机跳字核验发现：① 局外面板汇总后的生命值向上取整、攻击力向下取整直接参与局外基准百分比与后续伤害结算，此前仅在前端展示了取整，且错误地把局内总生命/攻击再次取整后换算命破贯穿力；② 工作台局内面板误将局内生命一律向上取整，且未按单次确定性跳字合计上取整展示；③ [data/combat_buffs.json](../data/combat_buffs.json) 中照的核心被动 `buff_7a09645b2f` 捆绑了额外能力「凝聚力」增伤（需队伍存在强攻/异常/支援），导致双人「仪玄+照」白送增伤；④ [data/agents.json](../data/agents.json) 中佩洛伊斯 60 级能量自动回复误录为 `120`（官方实机 `100` / `1.0` 点/秒），隐藏条目安比的异常精通与异常掌控录反（应为 `93 / 94`）。
- 变化：
  - **局外取整与命破贯穿力全路径拆分（[core/calculator-core.js](../core/calculator-core.js)、[core/damageWhiteBox.js](../core/damageWhiteBox.js)）**：局外面板汇总后生命值按 `ceil(rawHp - 1e-9)`、攻击力按 `floor(rawAtk + 1e-9)` 参与计算（不单独取整词条，保留 `outOfCombat.rawPanel` 供白盒展示取整前后与来源溯源，不改防御/异常公式与特殊伤害基数）；局内增量与最终结算保留小数。命破贯穿力在普通、白盒、prepared、compiled、indexed、dense、固定套装评分、`scoreObjectiveScalar`、Worker 与严格优化器全路径统一为 `局外贯穿力 = floor(局外整数HP × 0.1) + floor(局外整数ATK × 0.3) + 局外固定贯穿力` 与 `局内贯穿力 = 局外贯穿力 + 局内净生命增量 × 0.1 + 局内净攻击增量 × 0.3 + 局内固定贯穿力`（含适用动态修正、不重算局外、不重加固定项，保持单调非减与 `exact-super-bound` 剪枝安全）；单次确定性伤害（`crit / nonCrit / sharpCrit / lacerationCrit` 且 `count = 1`）生成 `displaySingleDamage / displayDamage / displayTotalDamage`（按一次跳字合计上取整，保留理论浮点、期望与优化评分精度，不逐子段或对全局合计上取整）。
  - **工作台展示分离与优化结果缓存升级（[PanelStatTable.vue](../webapp/src/components/PanelStatTable.vue)、[DamageSummaryBar.vue](../webapp/src/components/DamageSummaryBar.vue)、[DamageWhiteBox.vue](../webapp/src/components/DamageWhiteBox.vue)、[optimizer.ts](../webapp/src/stores/optimizer.ts)）**：局外面板保持生命向上取整、攻击/防御/异常掌控向下取整与既有精度；局内生命/攻击/贯穿力按近似整数展示（匹配已见样本 `21155.4→21155`、`21682.5→21682`、`19045.95→19046`、`+144.576→+145`、`+44.4672→+44`，不将局内生命一律向上取整）；白盒浮窗与详情保留取整前后、贯穿增量来源与 4–5 位小数精度，确定性单次事件展示上取整跳字；升级优化结果缓存 `zzz-calculator.webapp.optimizer-results.v1` 至版本 `2`（附 `calculationSemanticsVersion: 2`）防旧公式结果冒充，完整保留用户输入与优化配置。
  - **照额外能力独立拆分与兼容（[data/combat_buffs.json](../data/combat_buffs.json)、[core/shared-combat.js](../core/shared-combat.js)、[build.ts](../webapp/src/stores/build.ts)、[useTeamBuffPanel.ts](../webapp/src/components/workbench/buffs/useTeamBuffPanel.ts)、[useBuffDraftSession.ts](../webapp/src/components/workbench/buffs/useBuffDraftSession.ts)、[teammateBuffPicker.ts](../webapp/src/utils/teammateBuffPicker.ts)、[core.d.ts](../webapp/src/types/core.d.ts)）**：保留 `buff_7a09645b2f`（涌泉 5% 局外生命 + 满核心 +1000 攻击），单独拆出额外能力 `zhao.additional.cohesion`（保留 `effect_zhao_hp_to_dmg` 初始生命公式，标明队伍含强攻/异常/支援且处于任意以太帷幕条件）；队伍配置弹窗调换队友按团队特性顺序无关联动、保留手动不启用意图、双人「仪玄+照」不白送增伤；通过共享 `mergeLegacySplitBuffRuntimeInput` / `extractLegacyZhaoAdditionalEffectRuntime` 在计算核心、存档迁移（`zhaoAdditionalSplitVersion: 1`）与草稿会话中按字段兼容旧 `buff_7a09645b2f` 生命/覆盖率输入（新格式仅改覆盖率时不丢失旧生命输入、不重复计算）。
  - **目录修正、实机回归与文档同步（[data/agents.json](../data/agents.json)、[tests/yixuan-damage.test.js](../tests/yixuan-damage.test.js)、[tests/evelyn-damage.test.js](../tests/evelyn-damage.test.js)、[docs/modeling.md](modeling.md)、[docs/regression-contract.md](regression-contract.md)、[docs/local-data.md](local-data.md)）**：保留佩洛伊斯 `energyRegen: 100` 与安比 `anomalyProficiency: 93 / anomalyMastery: 94` 修正；补齐脱敏实机仪玄（原配装 / A 裸打 / 妮可精 5 含羞恶面 2–3 层 / 带照 / B 与卸 5 号位）与伊芙琳（卸 1 号位 / 卸 3 号位两段合计）回归测试、白盒与优化器 Top 10 穷举对照，并同步角色文档。
- 关键边界：局内面板展示的半值取整仅在 `20650 × 1.05 = 21682.5 → 21682` 偶半值样本核实，尚未在奇半值全面实测确认，仅限展示层不推广至结算；仪玄三层含羞恶面样本中的妮可额外以太增伤 `25%` 为根据实机伤害推断；普通直伤局内含攻击 Buff 保留小数为按统一规则推断，未标作实测；冲击力百分比取整方向暂保持现行展示。
- 验证：本轮在分支 `feat/panel-rounding-and-sheer-force` 运行了聚焦 Node 计算/白盒/目录/优化器与 fuzz 回归、聚焦 Vitest 单测（249 项）与 `npm run build:webapp`（含缩略图校验与 `vue-tsc`）；综合全量 `npm test` 与浏览器端到端验证由独立验收负责。

## 2026-12-17 — 新增 S 级命破角色「星徽·比利」「伊德海莉」「般岳」全量建模、复核升级「仪玄」与 Buff 技能目标浮窗重构

- 问题：目录此前已收录四把 S 级命破专武（辉骑面铠 `zzz_wiki_2002`、海妖摇篮 `zzz_wiki_1664`、怒目金刚 `zzz_wiki_1721`、青溟笼舍 `zzz_wiki_1342`），但仅录入仪玄（`yixuan`）一名主控角色，尚缺星徽·比利（`1531`）、伊德海莉（`1051`）、般岳（`1471`）三位 S 级命破主 C 的角色条目、技能倍率表、队友增益与 Enka 映射；同时早期录入的仪玄缺少官方百科来源快照、满 6 档影画说明、核心被动动态成长绑定、额外能力搓球失衡条件、预设技能组及角色专题与专属测试；工作台 Buff 弹窗中长技能目标列表原先以行内展开挤占布局，影响阅读。
- 变化：
  - **星徽·比利（`starlight_billy`，物理命破，`1531`）**：依据官方百科 `1927`（修订 `1794576032`）、Nanoka `3.4`（`1531`）与 Enka `20f2a25` 录入 15 招式 / 40 行技能表（合并官方破折号笔误 `—段失衡倍率 → 一段失衡倍率`，校准 `204.%`、`151.3.%`、终结技 Lv13 `3329.7%` 与孤轮失衡 Lv16 `235.3%`）、60 级白值（`8497 / 784 / 445`）、核心被动七档暴伤（`45%–90%`）、额外能力「炽热星辉」0–2 层定向增伤、影画 1/2/4/6（2 影拆为三招 `+50%` 增伤与仅涡轮孤轮可调覆盖率 `+50%` 暴伤；6 影 `+18%` 贯穿增伤及终结技/最高马力两套独立 `0–2 × 100%` 技能倍率加算），关联专武 `zzz_wiki_2002`，经原生音视频复核配置 0–1 影 / 2–6 影单大双马力（1 失衡前合轴 + 1 失衡内）默认轴及 5 个常用连招与琉音双大参考 `skillGroups`。
  - **伊德海莉（`yidhari`，冰命破，`1051`）**：依据官方百科 `1538`（修订 `1792244616`）与 Nanoka `3.4`（`1051`，736 格数值 0 差异）录入 14 招式 / 46 行技能表、60 级白值（`8497 / 784 / 448`）、核心被动压血 `<50%` 七档增伤（`50%–100%`）、`[以太帷幕·涌泉]` 自身与 `combat_buffs.json` 全队 `+5%` 最大生命值队友条目（`yidhari.skill.ether_veil_wellspring`）、蓄力派生三段碎惘沉击 `+30%` 增伤、额外能力 `+30%` 暴伤与 `exSpecial` 寒冰触手倍率行、影画 1/2/4/6（1 影普攻/强特 `20%` 冰抗无视），关联专武 `zzz_wiki_1664`，经原生音视频复核配置 0 影（双帷幕连携 + 2 套三蓄 + 1 套超级强特完整派生）与 1–6 影（双帷幕连携 + 3 发极寒重碾完整派生）默认轴及 6 个 `skillGroups`。
  - **般岳（`banyue`，火命破，`1471`）**：依据官方百科 `1626`（修订 `1793886009`）与 Nanoka `3.4`（`1471`）录入 20 招式 / 58 行技能表、60 级白值（`8497 / 784 / 445`）、核心被动七档固定贯穿力（`150–300` 点）与火伤/暴伤（各 `18%–36%`）、额外能力 `[明王]` 0–3 层火伤、影画 1/2/4/6（1 影 `[战栗]` `10%` 火抗降低同步建 `banyue.cinema_1.tremor_fire_res_reduction` 队友条目 + 指定六招 `10%` 贯穿增伤；4 影指定四招 `30%` 增伤；6 影 `[明王]` 额外 `+8%/层` 与 `摧岳` `+600%` 技能倍率加算），关联专武 `zzz_wiki_1721`，经原生音视频复核配置 0–6 影怒相双四式+摧岳倾山+终结默认轴及 5 个 `skillGroups`。
  - **仪玄（`yixuan`，玄墨/以太命破，`1371`）复核升级**：保护既有 17 个招式/行 ID 与 0/2/6 影默认轴，补齐缺失的快速/招架支援及失衡/能耗行（19 招式 / 54 行），为核心被动补绑 `corePassiveScaling`（`30%–60%`）并排除普通特殊技 `烬影诀`、为额外能力 `+30%` 搓球增伤补齐 `eventStunned: true`、为 2 影抗性无视排除 `烬影诀`，补齐满 6 档 `cinemaDescriptions`、对齐 3.4 成熟轴的 5 个搓球/墨痕化形/聚气阵法/双连携琉音三终结技 `skillGroups` 及词条 `1299` / `1342` 校验元数据。
  - **Buff 技能目标浮窗重构（[SkillTargetText.vue](../webapp/src/components/workbench/buffs/SkillTargetText.vue)、[StandardBuffRow.vue](../webapp/src/components/workbench/buffs/StandardBuffRow.vue)、[EnvironmentBuffModalPanel.vue](../webapp/src/components/workbench/buffs/EnvironmentBuffModalPanel.vue)、[TeammateBuffCard.vue](../webapp/src/components/TeammateBuffCard.vue)）**：将多技能目标展开交互抽离为共用 `SkillTargetText` 浮窗组件（支持悬停/点击固定/键盘焦点与 Esc 关闭），移除跨面板透传的 `expandedSkillTargets` 状态并补齐对应单测。
  - **资源、映射、测试与文档**：入库官方 `300×300` 标准方头并生成 `191` 张缩略图，在 [agentTaxonomy.ts](../webapp/src/utils/agentTaxonomy.ts) 登记拼音与百科全名别名，经 `scripts/update-enka-metadata.js` 生成 `28` 名可见角色映射；新增 12 份原始来源快照、4 份 `source-values` fixture、4 篇角色专题（[starlight_billy.md](characters/starlight_billy.md)、[yidhari.md](characters/yidhari.md)、[banyue.md](characters/banyue.md)、[yixuan.md](characters/yixuan.md)）及 4 套专项测试并接入 `package.json` 与 `scripts/ci-test-groups.js`。
- 关键边界：四位命破角色的贯穿力均由计算核心单次 `0.1×HP + 0.3×ATK + sheerForceFlat` 推导，严禁重复加血转模；闪能（`rp_recover = 2.0/s`）、决意、嗔火/山威、术法值/玄墨值及烧血/回血动态时间线仍属未建模范围；站点 `defaultAgentId` 保持 `sunbringer` 不变。
- 验证：本地在 `feat/rupture-agents` 同步最新 `main` 后复跑 `ci-test-groups --check`、四套命破角色专项测试、共享核心/目录完整性/技能目标/Enka 回归、`npm run test:webapp` 与 `npm run build:webapp`。

## 2026-12-17 — 驱动盘仓库与「从游戏导入」双模式弹窗体验精简、新老用户引导分流与文案纠偏

- 问题：双模式导入弹窗存在顶部助手状态栏与下方卡片双份按钮/转圈重复、助手升级重启断连瞬间闪回未连接卡、抓包三步教学卡与配置/预览双套选项堆砌、超时点“切换到屏幕扫描”未停抓包导致互斥死循环、账号中途变动重算预览后提示未展示、首次未装助手直接弹黄色报错套娃且主次按钮倒置；OCR 面板堆叠四步圆点进度条/重复标题/常驻版本号/关闭态诊断条，错误卡正文裸露错误代码、诊断编号与 `Helper/Scanner/WebSocket` 等底层术语，且存在 3 条可能误导玩家数据决策的报错/确认文案；驱动盘页在空仓库仍渲染全套无效筛选与分页、出现双主按钮竞争，盘库副词条斜杠难比对、缺少组合筛选与排序、槽位数字不随筛选联动、编辑盘后页码丢失且 JSON 导入弹窗不支持拖拽文件。
- 变化：
  - **「从游戏导入」双模式弹窗精简与流程修复（[GameImportModal.vue](../webapp/src/components/GameImportModal.vue)、[packet-capture.ts](../webapp/src/stores/packet-capture.ts)、[scanner-storage-cache.ts](../webapp/src/runtime/scanner-storage-cache.ts)、[local-store.js](../webapp/src/runtime/local-store.js)）**：移除顶部重复状态条与抓包三步卡（保留用户手写的 PktMon 原理说明原文）；助手更新态优先于断连态彻底消除重启闪屏；未连接助手按本机连接历史（`zzz-calculator.helper.ever-connected.v1`，不入跨设备备份）分流——首次用户温和展示「下载扫描助手（主按钮） / 已安装，启动并连接」且点击下载即启动 3 秒后台轮询装完即连，老用户自动唤起协议并轮询，确定性权限/403/连接故障直接走紧凑 `ScannerErrorState`；「旧盘处理」后置到预览页结合真实变化量与可展开完整删除清单决策，选“仅驱动盘”隐藏空音擎角色卡，超时改用 OCR 先停抓包再切页签，预览顶部显式展示重算刷新提示。
  - **OCR 面板对齐、错误紧凑化与高风险文案纠偏（[OcrScannerPanel.vue](../webapp/src/components/OcrScannerPanel.vue)、[ScannerErrorState.vue](../webapp/src/components/ScannerErrorState.vue)、[scanner-errors.ts](../webapp/src/runtime/scanner-errors.ts)、[scanner-bridge.js](../webapp/src/runtime/scanner-bridge.js)、[inventory.ts](../webapp/src/stores/inventory.ts)、[plan-import.js](../core/account-import/plan-import.js)）**：删除 OCR 四步进度条、常驻版本号、只读品质格与关闭态匿名诊断框，前提提示置顶、分辨率与高级设置按需折叠并补齐底部「取消」按钮；预览取消静默前 8 条截断、统一主词条格式化且部分失败不遮挡已导入汇总；普通错误卡收为紧凑左对齐并将错误代码与诊断编号统一折入「查看诊断详情」；修正存储满引导清理站点数据、抓包覆盖低估手录盘删除范围、OCR 删除确认框绝对化描述与安全软件白名单强引导，并全站统一中文「扫描助手 / 扫描器」术语。
  - **驱动盘仓库、筛选分页与文件导入升级（[DiscsView.vue](../webapp/src/views/DiscsView.vue)、[DiscInventoryPanel.vue](../webapp/src/components/discs/DiscInventoryPanel.vue)、[DriveDiscSubStatLine.vue](../webapp/src/components/DriveDiscSubStatLine.vue)、[DriveDiscPagination.vue](../webapp/src/components/DriveDiscPagination.vue)、[driveDiscPagination.ts](../webapp/src/utils/driveDiscPagination.ts)、[useDiscInventory.ts](../webapp/src/components/discs/useDiscInventory.ts)、[DiscBatchImportModal.vue](../webapp/src/components/discs/DiscBatchImportModal.vue)、[DiscEditorModal.vue](../webapp/src/components/discs/DiscEditorModal.vue)、[DiscLoadoutPresetsPanel.vue](../webapp/src/components/discs/DiscLoadoutPresetsPanel.vue)）**：空仓库隐藏无效筛选/槽位/分页及置灰导出并将主按钮焦点让给空态引导卡；列表副词条改为 `2×2` 对齐网格、槽位显式 `X号位`、新增可折叠「副词条筛选」（多选+同时/任一+最少强化次数）与排序下拉、槽位数字随筛选动态联动；分页支持首页/末页/页码直跳并在编辑驱动盘后保留当前页码；JSON 导入弹窗升级为文件选择+拖拽区优先、粘贴框按需展开且勾选删除缺失自动刷新预览；精简套装预设折叠摘要并修正「展开本页 / 收起本页」文案。
- 关键边界：纯网站前端与提示文案迭代，不修改已发布的 Helper/Scanner 二进制与下载清单哈希；穿戴/预设反查与预设一键复制留待后续阶段。
- 验证：在分支 `feat/discs-and-import-ux-polish` 完成 `npm run test:webapp`、`npm run build:webapp`、`node --test tests/account-snapshot-import.test.js tests/repository-integrity.test.js` 及跨 5 档视口 Playwright E2E 验证，随后走 PR CI 与 `Promote deploy` 正式发布。

## 2026-12-17 — 助手版本单一事实源治理、双模式升级阻塞与误报修复、抓包设为默认首选项

- 问题：前端 [inventory.ts](../webapp/src/stores/inventory.ts) 仍硬编码 `1.3.1` 助手下载地址，与线上已发布的 `helper-manifest.json`（`1.4.0`）脱节导致新老用户手动下载均落回旧版；双模式弹窗此前默认进 OCR 页签，连上 `1.3.1` 后自动触发 `ensure_scanner` 占满 Helper 单线程会话循环，切去抓包点一键升级会卡死在 `10%`，且 `update_helper` 进度转发给 OCR Store 会将 `scanStatus` 置为 `"downloading"` 误报「屏幕扫描（OCR）正在进行中」；设置页升级重启后未调用 `confirmHelperUpdate` 会在 90 秒后触发助手自动回滚，弹窗关闭也未保护升级中连接；`vite.config.ts` 构建漏复制 `helper-manifest.json`，生产发布/回滚工作流校验漏掉 `capture-manifest.json`，仓库完整性测试与 README 也未与清单版本联动。
- 变化：
  - **统一版本事实源与升级事务确认（[helper-manifest.ts](../webapp/src/runtime/helper-manifest.ts)、[helper-update-session.ts](../webapp/src/runtime/helper-update-session.ts)、[vite.config.ts](../webapp/vite.config.ts)、[vitest.config.ts](../webapp/vitest.config.ts)）**：前端助手发布版本、下载地址与最低兼容版本统一由 `config/helper-manifest.json`、`config/capture-manifest.json` 与 `config/scanner-manifest.json` 注入构建基线，并在弹窗与设置页打开时动态刷新 `/downloads/zzz-scanner/helper-manifest.json`（拦截非法源与陈旧版本倒退）；`vite.config.ts` 补齐三份清单（`manifest.json`、`helper-manifest.json`、`capture-manifest.json`）共同校验与输出；抽离 `confirmPendingHelperUpdateOnBridge` / `startHelperRestartReconnect` 供抓包、OCR 与设置页共用，补齐重启自检与事务提交，并在设置页识别旧版 `1.3.1` 主动提示升级。
  - **修复升级阻塞、误报与关窗断链（[scanner-bridge.js](../webapp/src/runtime/scanner-bridge.js)、[game-import-coordination.ts](../webapp/src/runtime/game-import-coordination.ts)、[inventory.ts](../webapp/src/stores/inventory.ts)、[packet-capture.ts](../webapp/src/stores/packet-capture.ts)、[GameImportModal.vue](../webapp/src/components/GameImportModal.vue)、[SettingsView.vue](../webapp/src/views/SettingsView.vue)）**：拆分 OCR 真实扫描（`isOcrScanRunning`）与 OCR 准备态（`isOcrPreparing`），隔离 `upgradeHelperForCapture` 进度回调不再污染 `inventoryStore.scanStatus`；发起抓包升级时若存在在途 `ensure_scanner` 先取消准备并重连干净 WebSocket 会话避免单线程阻塞；将助手升级中状态纳入连接生命周期保护，关闭弹窗不再掐断升级连接。
  - **抓包设为默认并移除 OCR「推荐」标签（[GameImportModal.vue](../webapp/src/components/GameImportModal.vue)、[DiscInventoryPanel.vue](../webapp/src/components/discs/DiscInventoryPanel.vue)、[packet-capture.ts](../webapp/src/stores/packet-capture.ts)）**：双模式弹窗与空仓库引导卡片将「抓包读取（极速）」调整为左首位及默认打开项，移除「屏幕扫描（OCR）」的「推荐」徽章并在抓包不可用时自动提升 OCR 按钮为主操作；同步更新键盘 `Home`/`End` 导航、文档与 README。
  - **门禁与测试补齐（[repository-integrity.test.js](../tests/repository-integrity.test.js)、[deploy-production.yml](../.github/workflows/deploy-production.yml)、[rollback-production.yml](../.github/workflows/rollback-production.yml)、[helper-manifest.test.ts](../webapp/src/runtime/helper-manifest.test.ts)、[helper-upgrade.e2e.ts](../webapp/e2e/helper-upgrade.e2e.ts)）**：新增前端禁止硬编码助手下载链接、三清单构建输出、生产/回滚工作流三清单防篡改及 README 助手版本一致性守卫，并补齐清单刷新、升级去阻塞、事务确认与默认抓包升级端到端回归。
- 关键边界：生产主机侧控制面脚本 [zzz-calculator-deploy](../deploy/production/zzz-calculator-deploy) 需经独立主机 bootstrap 评审升级，本次仅更新 GitHub Actions 公开验证流程而不擅自改动控制面脚本；上游 `ZZZ-Scanner.Next` 仓库已在独立分支 `fix/sync-frozen-helper-1.4.0` 同步 `1.4.0` 冻结发版元数据，尚未推送或合入远端。
- 验证：本仓分支 `fix/helper-versioning-and-capture-default` 本地通过 `test:repository-integrity`、`scripts/validate-deployment-config.js`、`test:deployment-workflows`、`test:deployment-timeouts`、`test:scanner-bridge`、`test:browser-compatibility`、`test:server-production`、`build:webapp`（核验三份清单均输出）、`test:webapp`（101 文件 / 1,333 用例）与 5 个 Playwright E2E 套件（85 通过 / 30 按视口跳过 / 0 失败）；均为本地分支验证，尚未合入 `main` 或部署生产。

## 2026-12-16 — 全站 v3.1 界面与交互一致性升级、工作台三栏与四步弹窗重构、怪物 1 位小数防御与巨石组件拆解

- 问题：旧版工作台在宽屏下空间利用率低、切盘或跑优化时纵向跳动，左栏混合长展开区导致队友与环境 Buff 易漏选；音擎与选人级联不够直观、角色属性归类与拼音检索分散在多处，Buff 与四件套覆盖率在 `0–1` 小数与 `0%–100%` 百分比间口径不一；驱动盘副词条 2×2 排列背离游戏竖排直觉且方案顶栏重复右栏总伤害评分；伤害白盒超过 9 项出现网格空缺或原地撑高；驱动盘仓库存在内层 `620px` 套滚、重复文本槽位下拉与暴露给用户的原始 JSON，导入/账号/设置页存在双主按钮竞争与弹窗外壳不统一；`WorkbenchView` 内联重复了一套选盘弹窗，且 `BuffPickerModal`（7,656 行）与 `CalculationConfigModal`（6,432 行）体量过大、残留已废弃的 `SkillPickerModal`；怪物防御存在 `952 / 953 / 952.8` 口径差异并需手动点击同步。
- 变化：
  - **全局设计令牌、统一百分比覆盖率与角色分类收口（[tokens.css](../webapp/src/styles/tokens.css)、[theme-overrides.ts](../webapp/src/runtime/theme-overrides.ts)、[coveragePercent.ts](../webapp/src/utils/coveragePercent.ts)、[agentTaxonomy.ts](../webapp/src/utils/agentTaxonomy.ts)）**：升级现代无衬线字体栈与全站数值 `tabular-nums` 等宽对齐，浅色主按钮校准为同色相钴蓝微明度渐变（`#2e52f0 → #2447e5`）配 `1px` 内高光与克制阴影、深色保持电光黄 `#e3fb40` 配墨字，统一 `--app-radio-card-*` / `--app-accent-surface` / `--app-seg-*` 令牌；将角色/队伍/场地/Boss Buff 与计算配置四件套的界面覆盖率输入全部统一为 `0%–100%`（底层仍存 `0–1`）并剥离效果行尾缀重复覆盖率文字；抽离共享七属性归并、官方图标路径与拼音/别名检索工具 `agentTaxonomy.ts`。
  - **工作台三栏、周边选择器与四步接力弹窗升级（[WorkbenchView.vue](../webapp/src/views/WorkbenchView.vue)、[AgentSelect.vue](../webapp/src/components/AgentSelect.vue)、[WEngineSelect.vue](../webapp/src/components/WEngineSelect.vue)、[TeammateInlinePicker.vue](../webapp/src/components/TeammateInlinePicker.vue)、[OptimizerSetChoiceModal.vue](../webapp/src/components/workbench/OptimizerSetChoiceModal.vue)、[OptimizerConfigModal.vue](../webapp/src/components/OptimizerConfigModal.vue)）**：主工作台放宽至 `1580px`（`360 / 780 / 416` 三栏）并引入 `--wb-breath` 视口纵向平滑呼吸与 12/13 行面板齐平（`1440×900` 零滚动）；槽位卡改为左圆形盘面主词条+左下锁排操作、右 4 条副词条竖排对齐，顶栏改为 4A 有效副词条主指标条与背包最优对比胶囊，存为套装接入 5A 智能命名；`WEngineSelect` 替换级联框为带官方特性图标筛选、实时搜索与视口自避让的浮层选择器；`TeammateInlinePicker` 接入双行官方属性/特性图文胶囊；`OptimizerSetChoiceModal` 增加效果分类筛选胶囊与 4 件套描述匹配，`OptimizerConfigModal` 多条四件套规则改为双列紧凑卡；左栏四步作用域弹窗支持按草稿状态一键接力跳转，自定义循环采用 100% 全宽紧凑表 + 单一右侧按需开合面板。
  - **副页面 v3.1 重构、顶栏快捷切号、全环境开启抓包双模式入口与跨账号安全加固（[DiscsView.vue](../webapp/src/views/DiscsView.vue)、[ImportView.vue](../webapp/src/views/ImportView.vue)、[AccountsView.vue](../webapp/src/views/AccountsView.vue)、[SettingsView.vue](../webapp/src/views/SettingsView.vue)、[TopbarAccountMenu.vue](../webapp/src/components/TopbarAccountMenu.vue)、[AccountSnapshotImportPanel.vue](../webapp/src/components/AccountSnapshotImportPanel.vue)、[PersonalBackupPanel.vue](../webapp/src/components/PersonalBackupPanel.vue)、[calculatorJsonClassifier.ts](../webapp/src/utils/calculatorJsonClassifier.ts)、[scanner-storage-cache.ts](../webapp/src/runtime/scanner-storage-cache.ts)）**：将 `packetCaptureUiEnabled` 在本地开发、静态构建与生产服务统一默认开启为 `true`（保留 `PACKET_CAPTURE_UI_ENABLED=false` 紧急关停）；顶栏常驻「展柜」（`/import` 不再被 `enkaImportEnabled` 重定向封锁）并原位升级 `30px` 单行截断的快捷账号菜单 `TopbarAccountMenu.vue`；`/discs` 顶栏改为 `WorkbenchSegmentedControl` 切换「驱动盘库存 / 套装预设」（支持 `?tab=presets` 及 `?open=import` 一次性自动唤起「扫描 / 读取」双模式弹窗），移除 `620px` 内层套滚，支持多选套装图标筛选、角色递增预设命名；`/import` 重构为 `1020px` 居中单层流，明确提示公开展柜仅能读取主页展示角色及所穿驱动盘并引导前往 `/discs?open=import` 录入完整仓库与非展柜信息，将「本次读取角色」双列头像卡紧贴首卡正下方，正名「单账号数据文件（JSON）」面板（修复「全不选 → 仅选有变更」基准丢失与改选项异步乱序竞态），按需展示独立双撤销条与合并 Enka/快照历史的默认折叠「已同步 N 名角色」卡片；`/accounts` 去除套框改为双列单层卡（内联铅笔重命名、0 盘导向 `/discs`、移除多余展柜跳转与单账号导出按钮、删前只读刷新最新计数）；`/settings` 收口为外观主题分段切换、网页数据+完整个人备份合并卡、扫描器存储与诊断（未连 Helper 时也展示上次记录的本机目录或默认 `%LOCALAPPDATA%\ZZZScannerNext` 并支持一键复制路径，本机路径键不进入跨设备完整备份）、末尾危险操作四卡；加固跨标签页同步与切号栅栏（`accountStore.switchTo` 统一内聚取消优化与 `buildStore.suspendPersistence` 写入租约、`loadedOwnerId`/单角色基线防串号、`switchAccount` 锁内同步选择键、`optimizerStore` `completedOwnerId` 内存结果隔离、普通空盘快照防清库 `ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED` 及全站三处 JSON 入口统一格式分类引导）。
  - **怪物 1 位小数防御、伤害白盒与前端状态机深度解耦（[calculator-core.js](../core/calculator-core.js)、[data/bosses.json](../data/bosses.json)、[DamageWhiteBox.vue](../webapp/src/components/DamageWhiteBox.vue)、[DamageWhiteBoxDetailsModal.vue](../webapp/src/components/DamageWhiteBoxDetailsModal.vue)、[BuffPickerModal.vue](../webapp/src/components/BuffPickerModal.vue)、[CalculationConfigModal.vue](../webapp/src/components/CalculationConfigModal.vue)、[DiscsView.vue](../webapp/src/views/DiscsView.vue)）**：统一 Lv70 Boss 与预设怪物 1 位小数精确防御（`952.8 / 476.4 / 1588`）及 4A Boss 目标自动联动；白盒升级为 `1–12` 项无空缺自适应栅格、永久语义折叠、左侧 `150ms` 推导浮窗与统一 `.calculation-modal` 详情弹窗；全量角色 `1:1` 头像与 32 套圆形驱动盘 WebP 入库，将与 `main` 同名的 27 张改写原图及占位 SVG（`empty-e2b6d25d.svg`）全部切换为 `-<sha256前8位>` 内容版本文件名并重生成缩略图；将工作台自选选盘统一收敛至单一 `DriveDiscPickerModal.vue`，废除 `BuffPickerModal` 与 `CalculationConfigModal` 的百字段大上下文透传与无作用域全局 CSS，按领域重构为薄草稿底座（`useBuffDraftSession.ts` / `useCalculationDraft.ts`）+ 三域按需挂载 Composable + 共用 `<StandardBuffRow>` 与单一 `<CalculationEventInspector>`（合并自定义与默认方案 300 行重复事件表单，抽离 `useEventBreakdown.ts` 与 `releaseUiDescriptors.ts`）+ 组件级 `<style scoped>`；将 75 条原无作用域 Buff 单测全量实景迁移至现行三域面板并退役 `LegacyUnscopedBuffPanel.vue`、`SkillPickerModal.vue`、`TeammateSelect.vue`、`useAdaptiveCascaderMenu.ts` 与 `DamageWhiteBoxSourcesPopover.vue`；将 3,349 行的 `DiscsView.vue` 拆解为 `components/discs/` 下的库存/预设双面板、独立 Composable 与 4 个业务弹窗，并将工作台辅助弹窗拆分为 `SaveLoadoutModal.vue`、`SchemeReservationConflictModal.vue` 与 `WorkbenchQuickModals.vue`；从 Git 跟踪移除 `.artideck/` 原型草图并在 [repository-integrity.test.js](../tests/repository-integrity.test.js) 增加静态资源内容哈希防覆盖、`.artideck/` 禁跟踪、可见角色/队友拼音别名覆盖率及 `components/` 零孤儿 `.vue` 组件四项自动化守卫。
  - **首屏包按需懒加载、构建告警清理与 Pages 构建加速（[App.vue](../webapp/src/App.vue)、[WorkbenchView.vue](../webapp/src/views/WorkbenchView.vue)、[build-storage.ts](../webapp/src/runtime/build-storage.ts)、[local-store.js](../webapp/src/runtime/local-store.js)、[build-pages.js](../scripts/build-pages.js)）**：将双模式游戏导入弹窗 `GameImportModal` 与工作台 6 个重型二级弹窗（`BuffPickerModal`、`CalculationConfigModal`、`DriveDiscAnalysisModal`、`DriveDiscPickerModal`、`OptimizerConfigModal`、`OptimizerSetChoiceModal`）改为 `defineAsyncComponent` + 粘性按需挂载与悬停/聚焦意图预热，切断 `account.ts` / `packet-capture.ts` 对 `build.ts` 与计算核心的根包静态牵引，并统一 `drive-disc-import-transaction.ts` 静态导入以消除 Vite 动静态混用告警（实测生产构建 `app.js` 由 `966.58 kB` 降至 `730.90 kB` / `-24.4%`，`WorkbenchView.js` 由 `552.55 kB` 降至 `236.99 kB` / `-57.1%`，`WorkbenchView.css` 由 `254.52 kB` 降至 `111.10 kB` / `-56.3%`）；将 `scripts/build-pages.js` 扫描器包拉取升级为国内 CDN 优先、连接/卡死/总超时自动回退 GitHub Release、分段进度日志及本地 `downloads/` 字节与 SHA-256 强校验缓存跨次构建复用，并同步对齐 `production-storage-roundtrip.mjs` 与 `validate-deployment-config.js` 的新版优化器完成态与弹窗断言。
- 关键边界：怪物 1 位小数防御（`953 → 952.8`、`476 → 476.4`）带来与精确公式一致的细微基础防御乘区校准（已同步相关算例断言）；队伍装备保持全队共享唯一集合语义，暂不按单名队友独立存储装备槽位；底层 Buff 与四件套覆盖率存储及计算核心仍保持 `0–1` 小数，不触发存量浏览器存档迁移；阶段四组件拆解与首屏弹窗按需懒加载不改变任何计算语义或目录数值。
- 验证：本地运行完整 `npm test`（全部 72 组 Node 计算/目录/优化器/缓存回归与 Vitest `100` 文件 / `1,324` 项单测全部通过）、`npm run test:repository-integrity`、`node scripts/validate-deployment-config.js`、`node scripts/validate-playwright-matrix.js`、`npm run build:webapp`、`npm run build:pages`、`npm run build:server` 及跨 5 个桌面/缩放/移动端视口（优化矩阵 238 项用例，最新一轮增量复跑受影响的账号/设置/主题/布局 5 个 E2E 套件：`76` 通过、`8` 按视口跳过、`0` 失败）的 Playwright 浏览器端到端回归；均为 `codex/artideck-workbench` 功能分支本地验证，尚未合入 `main` 或部署生产。

## 2026-12-13 — 核对并修订猫又（`nekomata`）机制、默认方案、驱动盘推荐并开放可见

- 问题：猫又此前标记为 `hidden: true`，其 P1–P6 默认循环遗漏核心潜能招式「闪避反击：绒爪穿刺」，额外能力「猫步秀」默认关闭，推荐驱动盘包含无正式追加攻击标签的「如影相随」，`cinemaBuffs` 含 2/3/5 影空条目且缺少 `cinemaDescriptions`，`nekomata-meatball-potential-crit-dmg` 的 `minPotentialLevel` 设为 `1`（导致 P1 展示 `+0%` 规则），原版普攻期望组含浮点长小数 `1.6666666666666665`，且尚未对照官方百科词条 `378` 完成最终核实。
- 变化：
  - **官方来源与实机机制核实**：抓取并保存[官方百科词条 378 快照](sources/nekomata-official-1785926798.json)（修订 `1785926798`，SHA-256 `46a6d74836ee4c09a83bdacb8c3a93d6fce6c7a578ce82337b6e248b07e58622`）并与 Nanoka `3.4`（与 `3.3.12` 字节级一致）交叉验证全部面板、33 行 × 1–16 级技能倍率与潜能 2–6 暴伤（0 误差）；拆帧核实官方百科词条 378 的「普通攻击：猫猫爪刺（招式强化）」与「普通攻击：赤色之刃（招式强化）」实机演示动画并对照官方日语文本（`斬撃を3回放つ`），确认“重复攻击三次”为**总计 3 次**来回穿刺斩击，同时确认「超凶爪印」不含正式 `[追加攻击]` 标签。
  - **角色数据与默认配置修订（[data/agents.json](../data/agents.json)）**：开放猫又可见（`hidden: false`）；潜能 P1–P6 默认方案补入 **2 次**「闪避反击：绒爪穿刺」（对应单失衡窗口呼噜能量收支），方案名称统一为 `0影原版失衡：1大2强化技3套普攻` 与 `0影潜能失衡：1大2绒爪穿刺2强化技3套普攻＋10爪印`；默认启用额外能力「猫步秀」（`defaultChecked: true`）；推荐驱动盘移除如影相随，改为「啄木鸟电音、獠牙重金属、激素朋克、河豚电音」并补齐 4 件套运行时默认快照；`cinemaBuffs` 精简为仅含建模数值效果的 1/4/6 影并补齐 1–6 影 `cinemaDescriptions`；将 `nekomata-meatball-potential-crit-dmg` 的 `minPotentialLevel` 修正为 `2`；将 `basic_expected` 技能组改为全整数三套普攻（`hit_1`–`hit_4` 各 3 次、`hit_5` 合计 5 次，原版默认引用 `count: 1`），彻底消除无限小数展示。
  - **回归测试与文档**：同步清理 [data/agent_skills.json](../data/agent_skills.json) 中猫又招式描述残留的 `[Icon_*]` 与 `[状态]`（修正为 `[呼噜能量]`）占位符并更新来源元数据至官方百科 `378` / Nanoka `3.4`；在 [tests/pr81-characters.test.js](../tests/pr81-characters.test.js) 与 [tests/fixtures/pr81-characters.js](../tests/fixtures/pr81-characters.js) 切换猫又夹具至啄木鸟电音并新增猫又 C0 P6 全默认循环独立手算公式、P0/P1/P2/P6 潜能与猫步秀定向覆盖、C1/C4/C6 独立算例、无占位符与全整数次数、无空影画及 Enka `1021` 正常导入断言，同步更新 [webapp/src/stores/pr81-characters.test.ts](../webapp/src/stores/pr81-characters.test.ts)、[docs/characters/nekomata.md](characters/nekomata.md)、[docs/characters/README.md](characters/README.md)、[docs/sources/README.md](sources/README.md) 与 [docs/character-modeling-handbook.md](character-modeling-handbook.md)。
- 关键边界：呼噜能量动态收支、动作时长、二影能量获得效率、失衡生成与自动强击积蓄仍属未建模范围；猫又推荐盘默认满层/满覆盖假设不替代队伍实战验证。
- 验证：本地运行 `test:pr81-characters`、`test:maintenance-validation`、`test:default-calculation-config`、`test:calculation-skill-groups`、`test:enka-import`、`test:game-id-mapping`、`test:repository-integrity`、`test:skill-targets`、`test:catalog-loader`、`test:account-snapshot-import`、`test:damage-whitebox`、`test:maintenance-api`、`test:optimizer`、`test:webapp`（85 文件 / 1158 用例）与 `npm run build:webapp`，并核验 `127.0.0.1:8787` 实机接口返回；均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-12 — 新增月城柳（`tsukishiro_yanagi`）全量建模与通用极性紊乱扩展

- 问题：目录中月城柳仅存在队友条目与专武「时流贤者」（`zzz_wiki_915`），尚未作为可选主控角色录入；同时既有极性紊乱实现写死 `25%` 比例且不支持技能等级驱动的「异常精通附加基础伤害」（月城柳强化特殊技/终结技极性紊乱与后续卡芙卡类机制均依赖该公式）。
- 变化：
  - **通用极性紊乱扩展（向后兼容）**：在 [damageEventMultipliers.js](../core/damageEventMultipliers.js)、[calculator-core.js](../core/calculator-core.js)、[damageWhiteBox.js](../core/damageWhiteBox.js)、[maintenanceValidation.js](../core/maintenanceValidation.js)、[server.js](../backend/server.js) 及技能表新增 `polarizedDisorderMultiplier` 行类型，并为 `disorderType: "polarized"` 事件增加可选 `polarizedRatioPct`（省略时保持 `25%` 兼容南宫羽）与 `additionalProficiencySkillRef` / `additionalProficiencyMultiplierPct`（在基础区按 `ATK × 紊乱有效倍率 × 极性比例 + AP × 附加倍率` 结算，保持对 `(ATK, AP)` 单调非递减，同步贯通白盒、8 条评分路径与 `exact-super-bound` 严格剪枝）；同步补齐 [CalculationConfigModal.vue](../webapp/src/components/CalculationConfigModal.vue)、[CalculationEventFields.vue](../webapp/src/components/maintenance/CalculationEventFields.vue) 与 [CoreSkillEditor.vue](../webapp/src/components/maintenance/CoreSkillEditor.vue) 交互与说明推导。
  - **月城柳完整交付**：在 [data/agent_skills.json](../data/agent_skills.json) 录入 11 个招式 / 44 行 / 1–16 级倍率（普攻按上弦/下弦拆分为两招，强化特殊技与终结技挂接 `polarizedDisorderMultiplier` 附加倍率行，7 行 10 格官方百科人工笔误按 Nanoka `3.4` 客户端精确线性值校准）；在 [data/agents.json](../data/agents.json) 录入 `tsukishiro_yanagi` 60 级白值、核心 A–F 节点与核心被动七档成长、上弦/下弦双架势 `skillBuffs`、1/4/6 影 Buff（6 影限定 `exSpecial`）、1–6 影说明、推荐盘及 6 事件极简紊乱默认轴（`1× 普通感电紊乱(t=0) + 2× 强特直伤（突刺×2/×6/×10 + 下落×2）+ 1× 终结技直伤 + 2× 强特极性紊乱(t=2, 15%/50%/80%) + 1× 终结技极性紊乱(t=2, 15%)`）；保留 [data/combat_buffs.json](../data/combat_buffs.json) 既有队友条目及 ID 不动；[data/w_engines.json](../data/w_engines.json) 仅回填 `zzz_wiki_915.relatedAgentId = "tsukishiro_yanagi"` 而不改动既有效果规则；在 [aliases.js](../core/enka-import/aliases.js) 登记 `1221 -> tsukishiro_yanagi` 并重生成 [data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json)。
  - **测试与文档**：新增 [tests/yanagi-damage.test.js](../tests/yanagi-damage.test.js)、[tests/fixtures/yanagi-source-values.json](../tests/fixtures/yanagi-source-values.json)、[tests/fixtures/yanagi-optimizer.js](../tests/fixtures/yanagi-optimizer.js) 并接入 `package.json` 与 `scripts/ci-test-groups.js`；更新 `tests/skill-targets.test.js`、`tests/enka-import.test.js`、`webapp/src/components/CalculationConfigModal.test.ts`；新增 [docs/characters/tsukishiro_yanagi.md](characters/tsukishiro_yanagi.md) 并同步角色索引、来源索引与[建模说明](modeling.md)。
- 关键边界：额外能力普攻电积蓄 +45%、1 影 1 秒无敌、2 影突刺积蓄 +20% 与额外耗能、6 影前 4 次突刺能耗减半、普攻第 1–2 段物理伤害拆分及专武 ≥375 异常精通门槛均保持未建模/不改既有口径。
- 验证：本地在 `feat/yanagi-modeling` 分支变基至最新 `main`（含柏妮思与普罗米娅）后运行 `node scripts/ci-test-groups.js --check`、全量 `npm test` 与 `npm run build:webapp`；远端以 PR CI `verify` 为准。

## 2026-12-12 — 新增冰属性异常角色「普罗米娅」（`promeia`）建模、队友条目与局外掌控转异放增伤优化器支持

- 问题：目录此前已收录普罗米娅专武「朔月裁霜」（`zzz_wiki_1964`）与专属驱动盘「囚徒手记」（`zzz_wiki_1906`），但缺少普罗米娅本体角色、技能表、队友条目与 Enka `1541` 映射；同时计算核心与维护校验此前仅允许局外异常掌控公式输出 `anomalyCritRate`，尚未支持无上限 `max(floor(x) - threshold, 0) * rate` 局外公式输出 `anomalyProficiency` 与 `anomalyDamageBonus`（`release`）并接入严格优化器区间上界剪枝。
- 变化：
  - **计算核心与维护表单扩展**：在 [core/effectFormula.js](../core/effectFormula.js) 新增 `isInitialMasteryReleaseDamageRule`、`compileInitialMasteryReleaseDamageFormula`，并在 `compileMonotonicOutOfCombatFormula` 支持无上限 `max(floor(x) - threshold, 0) * rate` / `max(x - threshold, 0) * rate` 单调预编译；在 [core/calculator-core.js](../core/calculator-core.js) 将 `anomalyProficiencyFlat`（含 `BONUS_KEY_MAP` 规范化）与 `initialMasteryReleaseDamage` 接入普通、白盒、compiled、indexed、dense、固定套装目标内核及 `exact-super-bound` 异放区间上界；同步扩展 [core/maintenanceValidation.js](../core/maintenanceValidation.js)、[webapp/src/components/maintenance/maintenance-model.ts](../webapp/src/components/maintenance/maintenance-model.ts) 与 [webapp/src/components/maintenance/EffectRulesEditor.vue](../webapp/src/components/maintenance/EffectRulesEditor.vue)。
  - **普罗米娅完整目录交付**：依据官方百科词条 `1926`（修订 `1794576043`）、Nanoka `3.4`（`1541`）与 Enka `20f2a25` 在 [data/agent_skills.json](../data/agent_skills.json) 新增 14 招式 / 39 行 1–16 级技能倍率，在 [data/agents.json](../data/agents.json) 新增 `promeia`（60 级白值、核心 A–F 节点与 `330%–635%` 核心异放倍率、核心被动 `floor(初始掌控)` 转自身精通与全队异放增伤、额外能力霜寒 +3s 与有罪推定 40% 异放无视防、影画 1/2/6 与 4 套异放方案；按策略 A 省略重型管理员循环，由工作台默认生成单次失衡自源绝裁异放），在 [data/w_engines.json](../data/w_engines.json) 为 `zzz_wiki_1964` 回填 `relatedAgentId: "promeia"`，在 [data/combat_buffs.json](../data/combat_buffs.json) 新增 `promeia` 队友条目（`promeia.core.release_damage`、`promeia.additional.drink_ice`、`promeia.cinema_1.presumption_of_guilt`），下载官方头像生成缩略图（188 张），并经 `scripts/update-enka-metadata.js` 生成 `1541 -> promeia` 映射。
  - **测试与文档**：新增 [tests/promeia-damage.test.js](../tests/promeia-damage.test.js)、[tests/fixtures/promeia-optimizer.js](../tests/fixtures/promeia-optimizer.js)、[tests/fixtures/promeia-source-values.json](../tests/fixtures/promeia-source-values.json) 与 [docs/characters/promeia.md](characters/promeia.md)，接入 `package.json` 与 `scripts/ci-test-groups.js`，更新 [tests/skill-targets.test.js](../tests/skill-targets.test.js)、[tests/enka-import.test.js](../tests/enka-import.test.js)、[webapp/src/components/maintenance/maintenance-model.test.ts](../webapp/src/components/maintenance/maintenance-model.test.ts)、[docs/characters/README.md](characters/README.md)、[docs/sources/README.md](sources/README.md) 与 [docs/regression-contract.md](regression-contract.md)。
- 关键边界：核心被动掌控转模按用户决定使用 `floor(初始异常掌控)` 向下取整，2 影按加算 `+120%`（仅限消耗霜刑的绝裁异放）；寒蚀值/霜刑/喧响回复、30% 冰异常积蓄效率与 6 影 15 秒额外异放冷却调度保留在描述与 `unsupportedMechanics` 中。
- 验证：本地在 `feat/promeia-modeling` 分支变基至最新 `main` 后运行 `node scripts/ci-test-groups.js --check`、聚焦与全量回归及 `npm run build:webapp`；远端以 PR CI `verify` 为准。

## 2026-12-12 — 属性异常积蓄技能增伤加权（`buildupContributors`）、灼热抛接法异放与柏妮思 P6 分影画默认循环

- 问题：柏妮思（`burnice_white`）此前默认目标仅为「0影单次余烬」，未覆盖紊乱队循环中的双喷、连携、终结技、时间守恒灼烧+火紊乱、潜能「强化特殊技：灼热抛接法」异放与 6 影特殊余烬/1800% 额外灼烧结算；同时实测表明属性异常会按参与积蓄的各技能占比继承对应技能的伤害加成（如混沌爵士 4 件套强化特殊技/支援攻击增伤、柏妮思核心被动精通转余烬增伤），计算核心此前缺少通用的积蓄技能占比语义。
- 变化：
  - **通用属性异常积蓄技能增伤加权（[core/calculator-core.js](../core/calculator-core.js)、[core/damageWhiteBox.js](../core/damageWhiteBox.js)、[core/maintenanceValidation.js](../core/maintenanceValidation.js)）**：为 `settlementType: "attribute"` 属性异常事件新增可选字段 `buildupContributors: [{ skillRef, share }]`（单项 `0 < share <= 1`、合计 `<= 1`），按积蓄占比展开为加权异常子单元并贯穿普通计算、白盒、fastTotal、compiled、dense、固定套装标量核与 `exact-super-bound` 严格优化器；只继承匹配技能目标的 `dmgBonus` 与同属性 `*Dmg`（含静态规则与局内动态公式），严格排除暴击、倍率加算/乘算与技能目标抗性无视（防六影火抗无视双算）；白盒在“增伤乘区”汇总加权来源并附“分段明细”；同时在非直伤固定套装标量核中安全放开“异放与仅定向 `eventDmgFormulas` 共存”的区间上界条件，使柏妮思默认循环启用 `releaseIntervalBound` 剪枝。
  - **异放按属性常量与灼热抛接法（[core/anomalyRelease.js](../core/anomalyRelease.js)、[ReleaseExpressionEditor.vue](../webapp/src/components/maintenance/ReleaseExpressionEditor.vue)）**：在异放公式 `constant` 节点新增与 `cinemaValues` 互斥的 `valuesByElement` 映射及维护编辑器支持；为柏妮思新增默认异放方案 `scorch_toss_release`（原异常单次基础倍率以太 480% / 电 240% / 火 600% / 物理 40% / 冰 60% / 风 24%，`minimumCinemaLevel: 0`）。
  - **柏妮思 P6 四档影画默认循环（[data/agents.json](../data/agents.json)、[CalculationConfigModal.vue](../webapp/src/components/CalculationConfigModal.vue)、[DefaultCalculationConfigModal.vue](../webapp/src/components/maintenance/DefaultCalculationConfigModal.vue)）**：将柏妮思 `defaultCalculationConfig` 升级为 0/1/4/6 影四档 P6 双周期紊乱循环（含 1 次失衡连携、1 次失衡终结技、3 次时间守恒 4 秒截断灼烧 `procCount: 8` + 剩余 9 秒火紊乱 `elapsedSeconds: 4`、2 次灼热抛接法异放、4/6 影双喷 `damageRatioPct: 120` 与 6 影 8 次特殊余烬 + 2 次 `procCount: 18` 1800% 额外灼烧结算），工作台只读展示 `buildupContributors` 并在切换非属性异常结算类型时自动清理；同步更新 [docs/modeling.md](modeling.md) 与 [docs/characters/burnice_white.md](characters/burnice_white.md)。
  - **回归测试**：在 [tests/burnice-damage.test.js](../tests/burnice-damage.test.js) 与 [tests/maintenance-validation.test.js](../tests/maintenance-validation.test.js) 补齐时间守恒灼烧+火紊乱、六属性灼热抛接法异放、6 影 1800% 额外灼烧、静态/动态 `buildupContributors` 独立手算与排除边界、白盒零残差溯源、0–6 影默认循环解析、全路径一致及 C0/C4/C6 严格优化器 `exact-super-bound` 与穷举 Top-10 对拍测试。
- 关键边界：燃点/能量资源、[流火] 动态叠层、1.35/1.5 秒触发节奏与积蓄效率仍不做动态时间线模拟，仅以默认轴事件权重与 `buildupContributors` 占比近似；官方词条仍未提供「灼热抛接法」直伤倍率，该招式仅建模异放部分。
- 验证：本地运行完整 `npm test`（全部 Node 回归含 `test:burnice-damage`、`test:compiled-panel-score`、`test:maintenance-validation`、`test:optimizer`、`test:optimizer-fuzz` 等 + Vitest `85` 文件 / `1152` 项全部通过）及 `npm run build:webapp`（缩略图检查、`vue-tsc --noEmit`、Vite 构建与 Worker 产物全部通过）；均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-12 — 补录音擎「烛光诡计」（#13022）与「蛛蜕遗歌」（#14165）、修复导入队友音擎自动带入及优化队友重置交互

- 问题：玩家抓包导入佩戴 3.3 活动锋御音擎「烛光诡计」（`#13022`）的挽昼时触发“当前目录未收录”告警，对照 3.4 正式服游戏数据表（106 把音擎）尚缺 `13022` 与 `14165` 两把音擎及数字 ID 映射；老用户本地残留的 `manualKeys`（含「队友音擎」页签批量移除未选音擎造成的污染）会压制新选导入队友自动带入其团队音擎（如知更鸟的「星韵流彩」）；队友卡片和影画旁的「恢复导入」按钮语义不清、修改覆盖率等非导入参数误标「用户修改」，顶部「从导入资料重新同步」文案也不够直观且无差异时仍可点击。
- 变化：
  - **补录 3.4 音擎与数字 ID 映射**：在 [data/w_engines.json](../data/w_engines.json) 新增 `zzz_wiki_2291`「烛光诡计」（A 级锋御，60 级基础防御 356 / 防御力 +40%，效果「惊吓时刻」：发动强化特殊技暴击率 +8%/9.2%/10.4%/11.6%/12.8% 持续 40 秒、对生命值低于 50% 敌人增伤 +15%/17.3%/19.5%/21.8%/24%，来源：官方百科词条 `2291` 修订 `1792759159` 与 Nanoka `3.4` `weapon/13022.json`）与 `zzz_wiki_14165`「蛛蜕遗歌」（S 级异常，60 级基础攻击 713 / 能量自动回复 +60%，效果「千丝娑罗」：电属性装备者发动强化特殊技造成电属性伤害叠 0–3 层共享层数，每层异常精通 +30/35/39/44/48 点持续 30 秒，3 层固定激活通用增伤 +35%/40.3%/45.5%/50.8%/56% 与紊乱伤害提升 +15%/17%/20%/22%/24%，来源：Nanoka `3.4` `weapon/14165.json` 与 Enka API-docs `20f2a25`）；入库两张图标并经 `npm --prefix webapp run assets:thumbnails` 生成缩略图（总计 187 张），经 `scripts/update-enka-metadata.js` 在 `ENKA_METADATA_COMMIT=20f2a252183db70a06bcd4efe80e3ec1e4a45492` 重新生成 [data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json)（3.4 全量 106/106 把音擎覆盖）。
  - **修复导入队友音擎自动带入**：在 [enkaTeammates.ts](../webapp/src/utils/enkaTeammates.ts) 新选/重选已导入队友且其团队音擎尚未选中时清理陈旧 `manualKeys`/`overrides` 以自动采纳导入精炼（同时保留提前手选高精炼与队友在位期间手动取消勾选的刷新持久性）；在 [BuffPickerModal.vue](../webapp/src/components/BuffPickerModal.vue) 移除/替换队友时按 `teammateImportStatus === 'imported'` 判守清理归属音擎 `manualKeys`（保护另一槽位共享音擎），并使「队友音擎」页签的「添加/移除当前列表」跳过状态未变项以杜绝 `manualKeys` 污染。
  - **精简队友重置交互与标签口径**：移除 [TeammateBuffCard.vue](../webapp/src/components/TeammateBuffCard.vue) 与影画下拉框旁两处「恢复导入」按钮及 `kind: 'restore'`；新增 `hasImportedRuntimeOverride()` 将「用户修改」标签收紧为仅修改可导入字段（勾选状态或可导入技能等级）时显示；顶部按钮更名为「重置为导入配置」，增加动态悬浮提示（说明同步影画、技能等级、音擎、Buff 勾选与驱动盘并保留手填面板与覆盖率）、无差异自动禁用（比较 `addedBuffs` 时按稳定键排序避免自定义 Buff 顺序误判）与点击轻提示；同步更新 [docs/packet-capture.md](packet-capture.md) 与 [docs/regression-contract.md](regression-contract.md)。
  - **回归测试**：在 [tests/w-engine-modification.test.js](../tests/w-engine-modification.test.js)、[tests/game-id-mapping.test.js](../tests/game-id-mapping.test.js)、[tests/account-snapshot-import.test.js](../tests/account-snapshot-import.test.js)、[webapp/src/utils/enkaTeammates.test.ts](../webapp/src/utils/enkaTeammates.test.ts)、[webapp/src/components/BuffPickerModal.test.ts](../webapp/src/components/BuffPickerModal.test.ts) 与 [webapp/e2e/enka-teammate-sync.e2e.ts](../webapp/e2e/enka-teammate-sync.e2e.ts) 补齐全部回归断言。
- 关键边界：「烛光诡计」的 `<50%` 目标生命值条件与「蛛蜕遗歌」的触发时机由玩家在工作台按独立覆盖率/层数控制；「蛛蜕遗歌」因国服官方百科尚未上线对应词条，当前以 `zzz_wiki_14165` 暂编且未绑定未收录角色 `relatedAgentId`，后续百科上线后可补齐词条链接与修订号。
- 验证：本地运行完整 `npm test`（含全部 Node 与 Vitest 回归）、`npm run build:webapp`（含 `--check` 缩略图校验、`vue-tsc --noEmit` 与 Vite 构建）及 Playwright `e2e/enka-teammate-sync.e2e.ts`（`desktop-1366` / `mobile-390`）；随后按 PR CI 与 `Promote deploy` 流程发布验证。

## 2026-12-11 — 原生抓包导入全链路接入、队友局内 Buff 联动、套装预设折叠筛选与边界加固

- 问题：PC 端驱动盘导入此前仅依赖屏幕扫描（OCR）与 6 角色 Enka 展柜，无法一次性读取完整背包、音擎及全部代理人；已导入角色在工作台选择队友时未能联动其影画/团队音擎/四件套；驱动盘页「套装预设」角色增多后展开过长且仅在队友目录的角色显示「未知角色」；账号快照导入面板同时挂在两个页面且交互粗糙；此外，抓包链路在弱网丢包防误删、`nap.json` 与 `datamine.json` 协议热更统一、卸光驱动盘清脏状态、多标签页并发隔离及 `localStorage` 降级配额等边界需要上线前排雷加固。
- 变化：
  - **双模式抓包导入与安全边界（[docs/packet-capture.md](packet-capture.md)）**：新增暗发布开关 `PACKET_CAPTURE_UI_ENABLED`（默认关闭）与 [config/capture-manifest.json](../config/capture-manifest.json)（暗发占位 `status: "updating"`，支持可选 `datamine`、`nap` 与 `ports`）及共用清单强校验器 [validate-capture-manifest.js](../scripts/validate-capture-manifest.js)；实现双模式弹窗 [GameImportModal.vue](../webapp/src/components/GameImportModal.vue)（提升挂载至 [App.vue](../webapp/src/App.vue) 避免 `/discs` 切账号卸载）与状态机 [packet-capture.ts](../webapp/src/stores/packet-capture.ts)（对接 Helper 1.4.0 协议 v5 与原生 PktMon 引擎 `zzz-capture-engine.exe`，保持默认 OCR 主推与双模式互斥）；支持街区挂机引导、差异预览实时切换「全账号 / 仅驱动盘」与「安全合并 / 与游戏背包保持一致」（重算失败内联提示不踢出预览）、配置页与预览页多账号目标选择（带盘数提示，切换即重算差异并在确认时同步切换账号，自动兼容删除目标账号回退）、账号锁定防串号、完成态精简主次按钮（「完成」为主、「再次抓包」为次，幂等/无变更时归零计数并隐藏撤销提示）、幂等收据防倒灌、完整度/丢包检测自动锁定安全合并模式、跨标签页任务归属隔离与关闭/失焦租约清理、本地导入中免疫桥接断连，以及增强版一键复制诊断信息（含 Windows Build、抓包后端与完整度摘要）。
  - **队友局内 Buff 联动、跨来源去重与 A 类队友往返导出**：将可见队友目录全部 34 位角色（含补齐 `1621 -> roxy` 洛克茜）接入 [core/enka-import/teammate-identities.js](../core/enka-import/teammate-identities.js) 与 [tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 自动化覆盖率守卫；在 [core/account-import/](../core/account-import/index.js) 按账号持久化 `accountSnapshotImportState` 队友历史并统一与 Enka 历史合并（修复 Enka ↔ 快照反复交替导入时的时间戳竞争与局部快照 `completeness: "partial"` 误升 `full`），工作台 [BuffPickerModal.vue](../webapp/src/components/BuffPickerModal.vue) 无需绑定 Enka UID 即可自动联动队友影画、团队音擎精炼与四件套；[export-snapshot.js](../core/account-import/export-snapshot.js) 支持无损导出 A 类队友并去重主 C 冲突盘位（修复空值转 0、空壳角色导出、未知词条 `raw.propertyId` 回退与无 Enka 绑定时 `account.uid` 回退）；角色游戏内卸光全部驱动盘时自动清理旧 `snapshot-loadout`、`equippedBy` 及方案 A 复用 Enka 选中项与手动槽位（不删 Enka 预设）；打通抓包 ↔ Enka 按游戏实例 UID 两阶段双向原地更新与双胞胎盘/跨账号 UID 隔离，保留 `mergeDriveDiscProvenance` 非空身份字段，Enka 换绑清理（[binding-session.js](../core/enka-import/binding-session.js)）与 OCR 同步删除均保护 `accountSnapshot` 共持来源，抓包改动 Enka 追踪盘/角色或复用 Enka 预设时同步写入 `bindingSession` 并失效冲突的 Enka 撤销日志。
  - **驱动盘套装预设与账号快照导入面板优化**：在 [DiscsView.vue](../webapp/src/views/DiscsView.vue) 新增 `catalogStore.knownAgents`（同步透传至 [DriveDiscPickerModal.vue](../webapp/src/components/DriveDiscPickerModal.vue)）消除「未知角色」，将套装预设重构为默认折叠摘要行（单选/单结果自动展开、支持职业/属性筛选与关键词搜索并按 12 条分页），移除驱动盘页重复的快照面板；重设计 [AccountSnapshotImportPanel.vue](../webapp/src/components/AccountSnapshotImportPanel.vue)（仅保留在 `/import`，强制 `requireCurrentOwner` 并在账号切换时自动重建预览，支持拖拽上传、折叠粘贴区与可读中文差异展示）。
  - **存储性能、依赖锁与发布门禁**：核心快照克隆改用 `structuredClone`（带安全回退），[local-store.js](../webapp/src/runtime/local-store.js) 在 `localStorage` 降级遇 `QuotaExceededError` 时自动精简已提交的 `undoJournal`（保留崩溃恢复 `pendingJournal`）并给出明确配额错误码；[scripts/build-pages.js](../scripts/build-pages.js)、[webapp/vite.config.ts](../webapp/vite.config.ts) 与 [tests/repository-integrity.test.js](../tests/repository-integrity.test.js) 共用 `validate-capture-manifest.js` 校验并强制 `capture-manifest.json` 处于 `ready` 时 `helper-manifest.json >= launcherMinVersion` 的发布顺序门禁；移除 `webapp/package.json` 硬编码的 Linux Rollup 可选依赖并重刷纯净跨平台 `webapp/package-lock.json`（无本地/链接残留，`npm ci --ignore-scripts` 通过）。
- 关键边界：正式线默认仍为 `PACKET_CAPTURE_UI_ENABLED=false` 与 `capture-manifest.json` `status: "updating"`（暗发布占位），未改变既有 OCR 扫描器 1.0.53 / Helper 1.3.1 与计算核心公式；抓包引擎目前导出 `account.server` 但尚未从混淆登录包中提取玩家 `account.uid`，多账号场景由前端显式提醒核对；本次改动在功能分支完成，尚未合入 `main` 或部署生产。
- 验证：经四路独立子智能体两轮逐行复核并完成全部 P0/P1/P2 修复；本地完成 Win10 + 干净 Win11 26H2 真机抓包与网页联调验证，并在本分支运行 `npm run test:ci-group-foundation`（全部 16 组基础/目录/部署回归）、`account-snapshot-import`、`game-id-mapping`、`enka-import`、`drive-disc-import-transaction`、`scanner-bridge`、`server-production`、`accounts`、`drive-disc-import`、`drive-disc-reconciliation`、`node scripts/validate-deployment-config.js`、`node scripts/ci-test-groups.js --check`、`npm --prefix webapp ci --ignore-scripts`、`npm run test:webapp`（85 文件 / 1147 项）、`npm run build:webapp`（185 张缩略图校验、`vue-tsc --noEmit`、Vite 构建），以及 Rust 抓包引擎工作区单测（104 项通过，1 项忽略）与 Release 编译、Helper 1.4.0 全部 89 项回归测试与 NativeAOT Release 发布。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-11 — 解禁 3.4 版本第一期防卫战场地 Buff 并设为默认显示

- 问题：3.4 版本第一期式舆防卫战场地 Buff（`熔锋焚胄`、`燎火连环`、`罡风破阵`，来源于此前依据 Nanoka `3.5.1+21067791` / `zzz.nanoka.cc/shiyu/62063` 预录入的条目）仍处于 `hidden: true` 隐藏状态，工作台场地 Buff 弹窗默认仅展示 3.4 第一期危局强袭战。
- 变化：在 [data/combat_buffs.json](../data/combat_buffs.json) 中移除 `field.defense_v5.v3_4.p1.rongfeng_fenzhou`、`field.defense_v5.v3_4.p1.liaohuo_lianhuan`、`field.defense_v5.v3_4.p1.gangfeng_pozhen` 的 `hidden: true` 标记（总场地 Buff 仍为 78 条，可见条目 63→66，其余 3.4 第二/三期 12 条继续隐藏）；依托 [BuffPickerModal.vue](../webapp/src/components/BuffPickerModal.vue) 既有的版本/期数排序规则（同版本同期防卫战优先），工作台场地 Buff 默认自动展示 3.4 第一期防卫战，3.4 第一期危局强袭战保留在同版本下拉第二项；同步更新 [tests/field-buffs.test.js](../tests/field-buffs.test.js)（可见数基线与 3.4 第一期防卫战三条数值/限定校验）和 [webapp/src/components/BuffPickerModal.test.ts](../webapp/src/components/BuffPickerModal.test.ts) 真实目录默认期断言。
- 关键边界：默认显示不等于自动勾选，既有用户已选 Buff 与历史期条目保持不变；招架支援失衡值、火属性异常积蓄效率、全队回能及触发冷却等未建模机制继续仅保留在描述中。
- 验证：本地运行 `test:field-buffs`、`test:boss-catalog`、`test:maintenance-validation`、`test:percent-sanity`、`test:skill-targets`、`test:catalog-loader`、`test:effect-rule-targets`、`test:repository-integrity`、`BuffPickerModal.test.ts` 与 `npm run build:webapp`；均为本地检查，不代表远端 CI 或生产验收。

## 2026-12-09 — 全库目录巡检修复（珂蕾妲潜能与队友/维琳娜公式/音擎/驱动盘/场地与 Boss 校准）

- 问题：Issue #134 指出珂蕾妲潜能觉醒将锐暴伤害误配为 `sharpDmgBonus`，随后对全库 6 类目录逐条核对又发现多处技能描述与结构化参数不一致的缺陷（琉音额外能力重复计入失衡易伤、柚叶核心被动增伤错录为 `15.04`、奥菲丝与维琳娜回能公式浮点截断、多把音擎把异常积蓄效率/固定回能错录或漏录自身效果与错误目标、4 套老驱动盘局内大攻击基准仍为 `baseAtk`、摇摆爵士未进全队 Buff、云岿如我满层阈值未挂接层数、刹那熔光误录贯穿伤害、提丰未叠层、法厄同 3.0 与基塔布鲁 3.1 漏录玩家增伤、叶释渊缺失衡条件等）。
- 变化：
  - **队友 Buff（[data/combat_buffs.json](../data/combat_buffs.json)）**：将 `koleda.potential.demolition_operation` P2–P6 改为 `lacerationDmg`；移除 `liuyin` 额外能力重复的 30% 失衡易伤；将 `youye` 核心被动 `15.04` 修正为 `15`；为 `orphie_magusa` 回能公式补 `+ 0.0001` 防浮点截断；为 `rina` 额外能力补感电 +3 秒持续时间；为 `velina` 队友条目补齐风化增伤与无视风抗；将 `vivian` 队友一影异常增伤放宽为默认目标（覆盖乱流与耀变）；将 `zhao` 一影改为 `allResIgnore`；修正 `yaojiayin` 标签错字、去重 `nangongyu`/`youye` 重复 `effect.id` 并同步 `remielle_dan` 一影文案。
  - **角色公式（[data/agents.json](../data/agents.json)、[core/effectFormula.js](../core/effectFormula.js)）**：按用户决定仅修复 `velina` 核心被动两条回能公式的 `+ 0.0001` 浮点截断，并扩展 `compileInitialEnergyFormula` 同步支持编译与严格优化器路径。
  - **音擎（[data/w_engines.json](../data/w_engines.json)）**：移除 `时流贤者`、`轰鸣座驾` 误录为 `anomalyMastery` 的异常积蓄效率及 `思络成歌`、`铸梦炉歌` 误录为百分比的固定点/秒回能；补全 `首席跟班`、`裁纸刀`、`焰心桂冠`、`玉壶青冰` 的 `selfBuff`；修正 `幻变魔方`（`exSpecial`）、`「月相」-晦`（`default`）与 `「月相」-望`（`dashAttack`/`dodgeCounter`）目标；为 `兔能环`、`正版变身器` 补 `basis: "outOfCombatHp"`；为 `思络成歌`、`青漪灵鼎`、`牺牲洁纯`、`机巧心种`、`索魂影眸` 的满层奖励绑定 `stackGroup + activationStacks`。
  - **驱动盘套装（[data/drive_disc_sets.json](../data/drive_disc_sets.json)）**：将 `摇摆爵士` 4 件套迁至 `teamBuff` 并加全队唯一组；将 `云岿如我` 3 层贯穿伤害绑定共享层数阈值；将 `如影相随`、`啄木鸟电音`、`河豚电音`、`雷暴重金属` 4 套老盘局内攻击力基准统一改为 `outOfCombatAtk`；为 `雪兔梦游仙境`、`月光骑士颂`、`山大王`、`静听嘉音` 补齐穿戴者特性与全队唯一约束。
  - **场地 Buff 与 Boss（[data/combat_buffs.json](../data/combat_buffs.json)、[data/bosses.json](../data/bosses.json)）**：将 `刹那熔光` 改为 `sharpDmgBonus`、`制霜` 改为 `exSpecial`、`鸣风刺电` 补 `eventStunned`；将 6 条早期场地异常增伤目标改为 `default`，移除 `攻砭` 与 `幻霜蚀锋` 敌方减益的过严特性限制；将 `提丰·破坏者型` 改为 6 层叠层（每层 10%）、补全 `焚昼余火·法厄同` 3.0 第三期异放增伤与 `基塔布鲁` 3.1 第三期乱流增伤、为 `魇缚者·叶释渊` 全部 4 期暴伤补 `eventStunned`。
  - 同步更新对应回归测试并补充边界断言（[tests/formula.test.js](../tests/formula.test.js)、[tests/velina-damage.test.js](../tests/velina-damage.test.js)、[tests/w-engine-modification.test.js](../tests/w-engine-modification.test.js)、[tests/attack-w-engines.test.js](../tests/attack-w-engines.test.js)、[tests/drive-disc-set-effects.test.js](../tests/drive-disc-set-effects.test.js)、[tests/field-buffs.test.js](../tests/field-buffs.test.js)、[tests/boss-catalog.test.js](../tests/boss-catalog.test.js)、[tests/skill-targets.test.js](../tests/skill-targets.test.js)）。
- 关键边界：除维琳娜外其余角色自身条目、音擎 `青溟笼舍`/`震元奇枢`、以及 `沧浪行歌`/`拂晓行纪`/`折枝剑歌`/`锋蚀`/`爱丽丝二影` 等项按用户明确决定保持现况不变。
- 验证：本地运行完整 `npm test`（全部 70 组 Node 回归）、`npm run test:webapp`（82 文件 / 1071 项）与 `npm run build:webapp`，随后通过 PR CI 与 `Promote deploy` 发布验收。

## 2026-12-09 — 全角色驱动盘优化器正确性修复、剪枝安全加固与全链路提速

- 问题：对全库 23 名角色逐一审查驱动盘严格优化器发现多处正确性与性能缺陷——柏妮思快速评分将仅限招式目标的动态增伤重复计入全局面板导致回退慢路径，维琳娜 1 影及以上异放的快速路径漏继承风抗无视等原异常乘区；南宫羽、柏妮思 2–6 潜、简、伊芙琳、赛维里安、蕾米埃尔·丹及佩戴「荆棘玫瑰」的锋御角色（克拉蕾、挽昼）因公式或条件未接入高速内核而耗时高达 17–99 秒；回溯加减存在浮点精度漂移风险；清空最低面板残留空值误触发慢路径，真实最低面板不达标时 `scoreTieEpsilon(-Infinity)` 产生 `NaN` 导致剪枝失效；非单调规则（上限型条件、递减局外公式、负倍率衍生规则）与无区间上界的异放存在误剪风险；后缀前沿检查与槽位顺序存在“假剪枝”开销，多四件套任务重复初始化状态。
- 变化：
  - 在 [core/effectFormula.js](../core/effectFormula.js) 扩展单调局外/局内公式预编译（逐点与解释器对拍，使用 `/ 100` 保持位级一致并拒绝 `null`/空串边界强制转 0）；在 [core/calculator-core.js](../core/calculator-core.js) 修复柏妮思技能目标动态增伤隔离与维琳娜异放继承乘区白名单，为全 23 名角色接入高速目标内核与可复用异放代理对象，限制局外公式密集编译属性白名单，并在 `optimizerStatMetadata` 中补齐全来源（含手工/队友/场地/Boss）非单调规则与负倍率衍生规则的 `safeForSuperBound` 与 `strictMonotonic` 标记。
  - 在 [core/driveDiscOptimizer-core.js](../core/driveDiscOptimizer-core.js) 将回溯累加改为按层拷贝（零减法漂移），对含阈值/取整规则的叶子节点按 1–6 号位固定顺序预筛；修复 `normalizedMinimumValue`、`globalCutoffScore` 空值过滤与 `scoreTieEpsilon` 无穷大容差溢出，在启用最低面板时对异放保持真实区间上界剪枝并校验 `scoreCombinedScalar` 与 `outOfCombatPanelValue`；调整 4/5/6 号位优先搜索、优化单盘与后缀剪枝门槛、增加测速预热，并在多四件套任务复用已准备分支并传递全局前 10 分数线。
  - 在 [tests/compiled-panel-score.test.js](../tests/compiled-panel-score.test.js) 与 [tests/optimizer.test.js](../tests/optimizer.test.js) 补齐全部角色高速内核对拍、剪枝安全闸门、最低面板与多四件套回归测试。
- 关键边界：手工配置上限型非单调条件、负值/递减公式或异放使用外部队友快照时，严格优化器自动关闭上界剪枝并执行安全遍历以保证前 10 名与穷举完全一致；不改变维护目录数据、公开接口结构或浏览器存储格式。
- 验证：经独立审核子智能体两轮审查通过；本地在 `fix/optimizer-correctness-and-speed` 分支完成 `node scripts/ci-test-groups.js --check`、全量 `npm test`、`npm run build:webapp`、`npm run build:server`、`node scripts/validate-deployment-config.js` 及全 23 角色穷举对拍与压测（23.4 万组合单线程耗时统一降至 0.07–0.53 秒）。

## 2026-12-08 — 伤害白盒乘区来源溯源、扁平详情弹窗与右栏文案精简

- 问题：工作台右下角伤害白盒此前仅展示乘区数值与公式文本，用户无法直接核对每个乘区中角色、音擎、核心技、驱动盘、队友 Buff、敌方配置与手动修正的实际贡献；同时伤害汇总常驻显示绿色“即时刷新”标签，白盒标题保留了冗余的“随当前驱动盘方案实时刷新”副标题与手动“刷新”按钮。
- 变化：
  - 在 [core/damageWhiteBox.js](../core/damageWhiteBox.js) 与 [core/calculator-core.js](../core/calculator-core.js) 为 `includeWhiteBox: true` 路径增加白盒行装饰器（`WHITE_BOX_ROW_META`、`decorateWhiteBoxEvent`），产出稳定 `key / group / details / sources / sourceGroups` 元数据并覆盖 `最终伤害乘区`（`finalDmgBonus`）、`浸染乘区`（`imbuementDmgBonus`）、`skillMultiplierScaleBonus`、`enemyDefIgnore`（防重）、锐暴定向 `critRate`、异放失衡修正/异放公式稳定 `key`、配置项中文 `statLabel` 以及烬痕/烬灭等 3.4 新机制；按原异常（含外部冻结快照）与异放触发者双口径隔离 `release` 事件来源与修饰器；分离 `stunDmgMultiplierBonusCapAlways`（帷幕易伤上限）与加算失衡易伤并修正未失衡基数；显式溯源局内百分比面板转换与异常掌控超 140 转精通，减少面板残差；分段直伤/锐化/贯穿按稳定 `key` 聚合差异并清空已标“分段”父行的误导性来源；来源按属性维度分块汇总（区分异常暴击率/异常暴击伤害，按总值提示暴击率有效上限，非连续核心技显示 `A/C/E`）并按核对顺序排序，统一来源大类徽标与主体命名（音擎显式带本体名如「蜃炎梦火（灼息）」，套装强制标明 2/4 件套，核心技与同源多档固定规则自动合并且防 ID 碰撞），仅保留单条规则自身 `condition`；驱动盘主词条按 1–6 号位单列、副词条跨盘跨套装合并并按 `sRankSubStatBaseStep` 折算基础 roll 数；保留原始 `formula` 字段兼容下游测试，同时用空 `formulaLines` 避免弹窗与 `details` 重复渲染。
  - 在工作台右下角采用轻量融合方案：保留 [DamageWhiteBox.vue](../webapp/src/components/DamageWhiteBox.vue) 默认折叠式列表（仅最终结果行默认展开），展开乘区后在推导区呈现公式、明细与紧凑来源按钮（[当时的 DamageWhiteBoxSourcesPopover.vue](https://github.com/ZztIsolation/zzz_calculator/blob/649b8b1378486a3b3927c0540603fbac6c99943c/webapp/src/components/DamageWhiteBoxSourcesPopover.vue)，配合共享 [useWhiteBoxSourcePopover.ts](../webapp/src/composables/useWhiteBoxSourcePopover.ts) 解决点击/外部点击竞态、点击固定不劫持、`Escape` 仅关弹层不穿透弹窗、`Tab` 失焦收起与 320/390px 窄屏折行），并在工具栏提供“查看详情”入口打开双主题适配的扁平七组详情弹窗（[DamageWhiteBoxDetailsModal.vue](../webapp/src/components/DamageWhiteBoxDetailsModal.vue)，支持弹窗内直接切换事件与视口 flex 限高）；所有样式统一使用 [tokens.css](../webapp/src/styles/tokens.css) 明暗双主题语义变量。
  - 精简 [DamageSummaryBar.vue](../webapp/src/components/DamageSummaryBar.vue)（普通目标标题改为“当前总伤害”，正常态隐藏“即时刷新”常驻标签，保留骨架屏、防抖涨跌提示与完整离场过渡）与 [WorkbenchResultColumn.vue](../webapp/src/components/workbench/WorkbenchResultColumn.vue)（移除冗余白盒副标题和手动刷新按钮）。同步[布局契约](frontend-layout-contract.md#工作台)与[回归契约](regression-contract.md#计算与-buff)。
- 关键边界：来源溯源与 roll 计数仅用于白盒展示与审计，只在 `includeWhiteBox: true` 时执行，不改变伤害公式、精度、持久化、compiled/dense、优化器或浏览器 Worker 路径。
- 验证：本地运行 `npm run test:ci-group-calculation`、`npm run test:ci-group-optimizer`、`npm run test:repository-integrity`、`npm run test:webapp`（82 文件 / 1071 项）、`npm run build:webapp`（缩略图检查、`vue-tsc --noEmit`、Vite 构建）以及 Playwright `e2e/layout.e2e.ts` 与 `e2e/theme.e2e.ts`（覆盖 5 视口档位、真实二次点击收起、teleport 弹层无溢出与 `Escape` 分层关闭）。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-08 — 驱动盘副词条「当前最后一条 / 新增一条」收益分析与弹窗精简

- 问题：驱动盘分析弹窗此前仅展示“每加一条副词条”的边际提升，难以对比当前配装已投入的“最后一条”与继续堆叠“新增一条”的边际衰减；同时副词条条形图仅最佳项常驻数值，主词条卡片与收益曲线页存在冗余列和重复柱状图，百分比与固定值成对属性标签在不同页签不够统一。
- 变化：
  - 在 [core/driveDiscAnalysis-core.js](../core/driveDiscAnalysis-core.js) 扩展副词条分析同时输出“当前最后一条”与“新增一条”两套边际收益指标及对应测试（[tests/drive-disc-analysis.test.js](../tests/drive-disc-analysis.test.js)）。
  - 在 [DriveDiscAnalysisModal.vue](../webapp/src/components/DriveDiscAnalysisModal.vue)（及 [DriveDiscAnalysisModal.test.ts](../webapp/src/components/DriveDiscAnalysisModal.test.ts)、[webapp/e2e/theme.e2e.ts](../webapp/e2e/theme.e2e.ts)）为边际收益条形图增加“当前最后一条 / 新增一条”切换并常驻右侧对齐百分比，精简副词条差异表为「候选副词条 / 当前词条数 / 当前最后一条 / 新增一条」（百分比为主、绝对差值为次级灰字），替换参考表仅保留正收益降序，主词条差异卡片去除内部来源标签与固定满级数值列，收益曲线页去除重复柱状图，全页签统一攻击/防御/生命成对属性的 `%` 与「（固定）」标注；同步[工作台布局契约](frontend-layout-contract.md#工作台)中的「驱动盘分析弹窗」说明。
- 关键边界：仅调整驱动盘词条分析输出与分析弹窗呈现，不改变伤害核心公式、目录数据或驱动盘持久化结构。
- 验证：PR #139 合并前通过对应单测与主题 E2E 校验。

## 2026-12-07 — 游戏数字 ID 映射底座、开放账号快照导入导出（含潜能）与「荆棘玫瑰」正名修复

- 问题：驱动盘/音擎目录长期混用英文 slug、`zzz_wiki_*` 与 `scanner-set-*` 内部 ID，外部导出工具与未来本地抓包工具难以按游戏官方数字 ID 对接；本地 JSON 导入此前仅支持纯驱动盘，无法一键导入带影画、核心技、技能等级、潜能、音擎和穿戴驱动盘的完整代理人数据；此外 `zzz_wiki_2121` 在目录中被错录为「棘刺玫瑰」并在 [core/enka-import/aliases.js](../core/enka-import/aliases.js) 反向将正名「荆棘玫瑰」映射为错名（Issue #134）。
- 变化：
  - 将 [data/drive_disc_sets.json](../data/drive_disc_sets.json) 中 `zzz_wiki_2121` 正名为「荆棘玫瑰」，移除反向别名并经 `npm run update:enka-metadata` 重新生成 [data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json)；在 [core/inventory-model.js](../core/inventory-model.js) 保留「棘刺玫瑰 → 荆棘玫瑰」向后兼容别名与 `resolveDriveDiscDisplaySetName`，前端展示与仓库搜索自动回正旧盘名称且不改写存量 IndexedDB 或驱动盘指纹；同步 [scripts/production-storage-roundtrip.mjs](../scripts/production-storage-roundtrip.mjs) 对旧名 `棘刺玫瑰` 迁移后目标名 `荆棘玫瑰` 的校验断言。
  - 新增 [core/game-id-mapping.js](../core/game-id-mapping.js) 并在 [backend/calculator.js](../backend/calculator.js)（通过 `loadEnkaMappingSnapshot` 优先读取生产打包的 `backend/enka_zzz_mapping.runtime.json` 并回退 `data/enka_zzz_mapping.json`）与 [core/calculator-core.js](../core/calculator-core.js) 通过 catalog 统一向服务端、浏览器与 Pages 静态构建下发轻量 `gameIdMapping` 与派生 `gameIdIndex`；原有 `zzz-calculator-drive-disc-export` v1 导入新增支持数字 `setId` / `equipmentId` / `propertyId` 及未收录新套装 `game-set-<id>` 占位对齐，导出附加可选 `gameSetId`。
  - 新增 [core/account-import/](../core/account-import/index.js) 实现 `zzz-calculator-account-snapshot` v1（规范见 [docs/import-format.md](import-format.md)，音擎字段对齐游戏内术语：`phase` 1–5 精炼/叠影、`modification` 0–5 突破等级）的解析、映射、多源对账（支持游戏实例 `uid` 原位更新与内容指纹去重）、角色局部配置合并（含 `potentialLevel` 与 `skillLevelMode: "base" | "effective"`）与数字 ID 快照导出；接入 [webapp/src/runtime/account-snapshot-import-transaction.ts](../webapp/src/runtime/account-snapshot-import-transaction.ts) 复用既有账号锁、两阶段持久化、失败回滚、中断恢复与一键撤销；新增 [AccountSnapshotImportPanel.vue](../webapp/src/components/AccountSnapshotImportPanel.vue) 挂入 [ImportView.vue](../webapp/src/views/ImportView.vue) 与 [DiscsView.vue](../webapp/src/views/DiscsView.vue)（仓库批量导入误传快照 JSON 时自动识别跳转）。
- 关键边界：项目内部主键保持不变以零风险兼容存量浏览器数据、备份与驱动盘指纹；开放账号快照使用独立 `provenance.accountSnapshot`，不改写 Enka UID 绑定与 `provenance.enkaZzz`，不清空用户手工配置的队友、Buff、事件或敌人；`ZZZ-Scanner.Next` 的 OCR 字典更名保留到 Scanner 下次发版同步，当前计算器侧已通过兼容别名完全兜底；`koleda.potential.demolition_operation` 字段问题独立后续跟进。
- 验证：本地完成未改动基线录制与修改后真实持久化浏览器升级回归（977 张真实扫描盘含 8 张旧名玫瑰盘、旧版 v1 导出回导、旧版个人备份恢复、451 张历史多账号库存往返），并运行 `npm test`、合并 `origin/main` 后的聚焦回归与部署门禁校验、`npm run build:server` 生产产物打包以及 Playwright E2E（含 `account-snapshot-import.e2e.ts`、`enka-import.e2e.ts`、`unified-drive-disc-import.e2e.ts`、`personal-backup.e2e.ts` 与 `layout.e2e.ts`）。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-06 — 3.4 版本全部危局/防卫战场地 Buff 与危局三期 Boss 敌情入库（未开期默认隐藏）

- 问题：系统目录此前停留在 3.3 第三期危局强袭战（2026-11-20 至 2026-12-02），缺少已于 2026-12-02 上线的 3.4 第一期危局强袭战场地 Buff 与 Boss 敌情，且 [core/maintenanceValidation.js](../core/maintenanceValidation.js) 的场地 Buff 版本白名单 `FIELD_BUFF_GAME_VERSIONS` 尚未包含 `"3.4"`；同时需要提前预录入 3.4 其余两期危局与三期防卫战内容并在开放前保持隐藏，不影响工作台默认选中当期。
- 变化：在 [core/maintenanceValidation.js](../core/maintenanceValidation.js) 中将 `"3.4"` 加入 `FIELD_BUFF_GAME_VERSIONS`，并在 [webapp/src/utils/combatBuffs.ts](../webapp/src/utils/combatBuffs.ts) 的 `fieldBuffCandidates`/`bossBuffCandidates` 补齐 `hidden !== true` 兜底过滤；依据 Nanoka `3.5.1+21067791` 来源 JSON（危局 `690511`/`690521`/`690531`、防卫战 `62063`/`62064`/`62065`）在 [data/combat_buffs.json](../data/combat_buffs.json) 新增 3.4 全部 6 期共 18 条场地 Buff（`fieldBuffs` 60→78，仅 3.4 危局第一期「淬火」「环缭」「炽灭」公开，其余 5 期 15 条均设 `hidden: true`）；在 [data/bosses.json](../data/bosses.json) 新增 3 个 Boss 条目（`boss.newborn_knot_nameless_vessel`、`boss.integrated_kusariku` 与 `hidden: true` 的火电弱点变体 `boss.integrated_girtablullu_stagnant_aberrant.v3_4`，下载并保存 2 张本地 `.webp` 头像至 `webapp/public/assets/bosses/`）及 3.4 危局三期共 12 条敌情（Boss 26→29、可见 28；总敌情 38→50、可见 42；仅 3.4 第一期 4 条公开，第二/三期 8 条均设 `hidden: true`）；同步 `tests/field-buffs.test.js`、`tests/boss-catalog.test.js`、`tests/skill-targets.test.js`、`tests/maintenance-validation.test.js` 与 `webapp/src/components/BuffPickerModal.test.ts` 基线及可见/隐藏过滤断言。
- 关键边界：3.4 危局第一期「异构·库萨里库」经用户实机确认无异常伤害减免；「异构·基塔布鲁·滞变畸兽」3.4 第二/三期中的 `侵蚀壁垒` 受到伤害 +25% 属壁垒破盾机制，不建模为通用增伤，仅保留在描述中；异常积蓄效率、能量/喧响值回复、失衡值累积、操作得分与触发冷却等未建模机制只保留在描述中；`zone_type: 1002` 阶段沿用 3.2/3.3 惯例归入 `critical_assault`；到期解锁时只需将对应期数场地 Buff 与 Boss/敌情的 `hidden` 改为 `false` 并更新测试基线。待核实：3.4 危局第一期「异构·库萨里库」在来源 JSON 中 `monster_weakness` 为火属性、`monster.element` 各项为 0，当前按火弱点、无抗性录入；3.4 未来五期在正式开服解锁前如游戏内文案或数值有热更，解锁时再核对调整。
- 验证：本地运行 `test:field-buffs`、`test:boss-catalog`、`test:maintenance-validation`、`test:percent-sanity`、`test:skill-targets`、`test:catalog-loader`、`test:effect-rule-targets`、`test:repository-integrity`、`BuffPickerModal.test.ts` 与 `npm run build:webapp`；均为本地检查，不代表远端 CI 或生产验收。

## 2026-12-06 — 锋御/命破自定义事件防误加直伤、存量自动转换与词条分析影画透传修复

- 问题：工作台 [CalculationConfigModal.vue](../webapp/src/components/CalculationConfigModal.vue) 与维护页 [CalculationEventsEditor.vue](../webapp/src/components/maintenance/CalculationEventsEditor.vue) 的自定义事件按钮栏此前无条件展示创建普通直伤（`direct`）的「添加技能」按钮，排在「添加锐化 / 添加贯穿」之前；锋御（挽昼、克拉蕾）或命破（仪玄）用户排自定义轴时极易误点「添加技能」，导致主计算与驱动盘词条分析按普通攻击力直伤（暴击率 100% 封顶、不吃防御力、吃攻击力与爆伤）错误结算；此外 [core/driveDiscAnalysis-core.js](../core/driveDiscAnalysis-core.js) 的 `scoreInput()` 漏传了 `agentLevel`、`cinemaLevel`、`potentialLevel` 与 `wEngineLevel`。
- 变化：工作台与维护页的技能添加按钮按角色特性互斥展示——普通角色显示「添加技能」（`direct`）、命破角色仅显示「添加技能（贯穿）」（`sheer`）、锋御角色仅显示「添加技能（锐化）」（`sharp`），并在事件添加入口与维护页事件类型下拉（[CalculationEventFields.vue](../webapp/src/components/maintenance/CalculationEventFields.vue)）同步限制；[webapp/src/stores/build.ts](../webapp/src/stores/build.ts) 的 `normalizeDamageEvent` 在读取历史配置时自动将锋御误存的 `direct` 事件转为 `sharp`（同步归一 `critMode`）、将命破误存的 `direct` 事件转为 `sheer`，完整保留招式、倍率、次数与失衡开关；[core/driveDiscAnalysis-core.js](../core/driveDiscAnalysis-core.js) 补齐 `agentLevel`/`cinemaLevel`/`potentialLevel`/`wEngineLevel` 透传；补充单测并同步 [webapp/e2e/layout.e2e.ts](../webapp/e2e/layout.e2e.ts)。
- 关键边界：仅对锋御（`armorer`）与命破（`rupture`）的 `direct` 事件做自动转换，异常/紊乱/乱流/异放/耀变/技能组及其他特性角色不受影响。
- 验证：本地运行 `npm run test:drive-disc-analysis`、聚焦 Vitest（`CalculationConfigModal.test.ts`、`build.test.ts`、`MaintenanceView.test.ts`）、`npm run build:webapp`、`npm run build:server`，并通过 PR CI 与 `Promote deploy` 全流程验收。

## 2026-12-06 — 默认展示最新主打角色（`defaultAgentId`）与按账号一次性切换

- 问题：工作台默认选中角色此前固定回退到 `meta.displayAgents[0]`（叶瞬光），而 [webapp/src/stores/catalog.ts](../webapp/src/stores/catalog.ts) 中仍残留着过时的 `claret`（克拉蕾）下拉置顶硬编码；且已访问过的老用户浏览器中已持久化 `currentAgentId`，网站更新推出新角色后无法自动看到新角色。
- 变化：在 [data/agents.json](../data/agents.json) 顶层新增 `"defaultAgentId": "sunbringer"` 并经 [core/calculator-core.js](../core/calculator-core.js) 透传至 `catalog` 与 `meta`（隐藏或缺失时安全回退）；[webapp/src/stores/catalog.ts](../webapp/src/stores/catalog.ts) 移除 `claret` 硬编码，改为按 `defaultAgentId` 自动置顶；[webapp/src/stores/build.ts](../webapp/src/stores/build.ts) 新增独立存储键 `zzz-calculator.webapp.defaultAgentApplied.v1` 按账号记录已应用的 `defaultAgentId`，每次发版更新 `defaultAgentId` 后每个账号首次打开自动切到最新角色一次（保留其他角色全部已存配置，后续刷新尊重用户自行切换），并在 Enka 导入/撤销后刷新（[ImportView.vue](../webapp/src/views/ImportView.vue)）与账号删除（[account.ts](../webapp/src/stores/account.ts)）保持一致；同步单测、Playwright e2e 与 [scripts/production-storage-roundtrip.mjs](../scripts/production-storage-roundtrip.mjs) 存储回读门禁。
- 关键边界：`zzz-calculator.webapp.defaultAgentApplied.v1` 属轻量 UI 偏好键，坏 JSON 容错忽略且不阻断启动，不改写 `zzz-calculator.webapp.build.v1` 与 `zzz-calculator.homeSelection.v1` 结构，不影响导入撤销与完整个人备份；以后换新主打角色只需修改 `data/agents.json` 的 `defaultAgentId`。
- 验证：将在本次发布前统一执行完整本地回归、部署校验、打包、PR CI 与生产晋级验收。

## 2026-12-06 — 挽昼技能组精简对齐与维护保存 `orderSensitive` 保留修复

- 问题：挽昼在 `data/agents.json` 保留的 7 个旧版技能组存在明显重复与口径冲突——`variable_maim` 与 `maim` 事件完全相同、`second_single` 与 `first_single` 全影画计算结果 100% 一致、`extra_yellow` 仅为旧两轮轴单招碎片；`first_double` 漏掉第二次投枪后的第 2 颗黄星并将 3 次毁伤错置于投枪后，导致与管理员默认「0影失衡内双投」不一致；缺少「6影失衡内双投」技能组；`preparation` 仍按旧测试服倍率配比、未体现大/中挽交替且缺少失衡前毁伤，同时排在首位导致工作台新增技能组默认以 `stunned: true` 插入失衡前招式；此外 `backend/server.js` 的 `cleanCalculationSkillGroups` 在保存清洗时静默丢弃 `orderSensitive`，且 `data/agents.json` 缺失 `orderSensitive: true` 导致 `test:sunbringer` 失败。
- 变化：在 [backend/server.js](../backend/server.js) 的 `cleanCalculationSkillGroups` 中保留 `orderSensitive: true`；将挽昼 `skillGroups` 精简重构为 4 组并调整顺序——`first_double`（0–5影失衡内双投，补回第 2 颗黄星并将 3 次毁伤移至连携后，与默认轴同值）、`cinema6_double`（6影失衡内双投，与 6 影默认轴同值）、`first_single`（失衡内单投，毁伤置于连携后，收尾同步 3.4 正式服更高倍率的 `以挽昼之名 → 焚夜·曦生（改）`）和置于末位的 `preparation`（失衡前常规招式：斩棘×2、执旌×1、不灭热忱×2、虔志如初×1、曦生（改）×2、晦尽（改）×1、毁伤×3）；前三组顺次结算组均开启 `orderSensitive: true`；补充 [tests/sunbringer-rotation.test.js](../tests/sunbringer-rotation.test.js) 与 [tests/agent-maintenance-api.test.js](../tests/agent-maintenance-api.test.js) 的技能组结构、默认轴同值、失衡前毁伤顺延烬痕及维护保存 `orderSensitive` 回读测试，并同步[挽昼专题](characters/sunbringer.md)。
- 关键边界：管理员默认轴（`defaultCalculationConfig`）保持原有 9 行内联结构不变；技能组展开仍由技能组引用事件的 `stunned` 统一覆盖组内子事件，因此在自定义轴添加 `preparation` 时需手动关闭该组「失衡」开关（已在描述中标明）；本次改动未提交、未推送、未部署。
- 验证：本地运行 `npm run test:sunbringer`、`test:calculation-skill-groups`、`test:maintenance-validation`、`test:maintenance-api`、`test:repository-integrity`、`test:skill-targets`、`npm test` 与 `npm run build:webapp`。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-05 — 橘福福 3.4 潜能觉醒、知更鸟队友 Buff、专武「星韵流彩」修正与独立最终伤害乘区

- 问题：3.4 橘福福潜能觉醒 P1–P6 的失衡易伤与连携技/终结技最终伤害此前错归进普通额外能力与影画二（仅录 P2 一档且混入普通 `dmgBonus`），核心被动还混入两条仅限自身的 `impactFlat` 规则导致工作台出现重复输入框；知更鸟 `[守护咏叹]` 错归核心被动且缺少影画三/五的 14/16 级成长，影画二抗性无视错用 `enemyResReduction`；知更鸟专武「星韵流彩」此前使用了测试服旧数值（16%/10%）、HoYoLAB 词条 ID `zzz_wiki_1238`，且把全队锐暴伤害错写成 `sharpDmgBonus`。
- 变化：在计算核心（[core/calculator-core.js](../core/calculator-core.js)、[core/sharpDamage.js](../core/sharpDamage.js)、[core/damageWhiteBox.js](../core/damageWhiteBox.js)、[core/shared-combat.js](../core/shared-combat.js)、[core/maintenanceValidation.js](../core/maintenanceValidation.js)）与维护选项中新增独立乘区 `finalDmgBonus`（最终伤害提升%），贯通直伤、贯穿、锐化、白盒、compiled、dense、固定套装与严格优化器；重构橘福福 `juhufu.potential.fierce_tiger`（P1 失衡易伤 +20%，P2–P6 连携/终结技独立最终伤害 3%/8% 至 10%/25%）并清理核心被动自身规则与影画二错位项；将知更鸟 `[守护咏叹]` 拆为 `robin.special.guardian_aria`（`特殊技（12级）`，同卢西娅口径不单建三/五影画，与重音节拍 ×1.25 叠加至 1000），统一精简队友短标题并修正影画二为 `allResIgnore`；将「星韵流彩」更正为国服百科 `zzz_wiki_2333`、3.4 正式服精 1–5 数值（锐暴伤害 `lacerationDmg` 15%–24%、追击全队增伤 `dmgBonus` 8.5%–13.6%×2），重命名资源/缩略图并刷新 `data/enka_zzz_mapping.json`（`14166 -> zzz_wiki_2333`）；工作台选定队友时默认勾选潜能 Buff（默认最高档），无 Enka 导入时不显示「管理员默认 / 用户修改」来源标签；统一清除全库队友描述中的“选中本 Buff 表示……”冗余提示并更新建模手册；保存 3.4 官方与 Nanoka 来源快照并补充回归测试。
- 关键边界：队友潜能 Buff 选中角色时默认启用最高档，用户可手动取消或调档；知更鸟 `[守护咏叹]` 按特殊技 12 级与每超过 1000 点初始最大生命值向下取整计算（同仓库照/卢西娅口径），触发时序与资源回复不模拟；「星韵流彩」护盾值提升与全队唯一性保留在描述中。
- 验证：本地运行 `npm run test:formula`、`test:damage-whitebox`、`test:teammate-team-effects`、`test:w-engine-modification`、`test:maintenance-validation`、`test:enka-import`、`test:repository-integrity`、`test:optimizer`、`npm test` 与 `npm run build:webapp`。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-03 — 挽昼 3.4 正式服数据同步、专武迁移、Enka 映射与核心缺陷修复

- 问题：分支上挽昼仍停留在测试服 `3.4.12+20749856` 口径，缺少 3.4 正式服官方百科快照与 Enka 映射（导致 `test:enka-import` 失败）；3.4 正式服互换了「强化特殊技：焚夜·曦生（改）」与「强化特殊技：燃灯·晦尽（改）」的伤害/失衡倍率；专武 ID 仍为 `dragonfire_mirage` 而非规范的 `zzz_wiki_2330`；顺序敏感技能组在重复展开时把总次数写入单轮 `skillGroupExpansion.repeatCount`，进入 `calculateInCombatPanel` 后产生 `N²` 重复倍增；挽昼多轮技能组未开启 `orderSensitive`；核心被动「极昼」与自身额外能力缺少覆盖率配置；严格优化器 `exact-super-bound` 使用固定绝对容差 `1e-8`，在 800 万以上高总伤轴下会因浮点结合顺序差误剪第 10 名候选。
- 变化：保存 3.4 正式服官方百科（`2290` 修订 `1796207825`、`2330` 修订 `1796178443`）与 Nanoka `3.4` 正式服快照并清理旧测试服快照；同步 `data/agent_skills.json` 两招互换倍率及正式服核心/影画描述与全角标点 `＝`；迁移专武 ID 为 `zzz_wiki_2330`（保留 `legacyIds: ["dragonfire_mirage"]`）并重命名图标与缩略图；升级 `ENKA_METADATA_COMMIT` 至 `20f2a252183db70a06bcd4efe80e3ec1e4a45492` 重新生成 `data/enka_zzz_mapping.json`（覆盖 `1601`、`14160`、`34300`、`34400`）；修复 [core/calculationSkillGroups.js](../core/calculationSkillGroups.js) 顺序展开单轮 `repeatCount` 与 [core/driveDiscOptimizer-core.js](../core/driveDiscOptimizer-core.js) 随分数量级缩放的 `scoreTieEpsilon`；保留挽昼 7 个技能组并为 `first_single`/`first_double`/`second_single` 开启 `orderSensitive: true`；为极昼与众愿一心补齐 `durationSeconds`/`coverage`；增强 [core/maintenanceValidation.js](../core/maintenanceValidation.js) 对 `sharpProfile.ember` 招式与倍率行存在性的校验；同步[挽昼专题](characters/sunbringer.md)、[角色索引](characters/README.md)与[来源快照索引](sources/README.md)。
- 关键边界：4 影在 3.4 正式服措辞调整后当前维持同区加算（`60% × (1 + 35% + 65%) = 120%`），已在专题标注待实机复核；2/4/6 影烬痕结算仍随 `cinemaLevel` 自动生效，未建模资源循环与斩杀线；本次仅在 `feat/sunbringer-alignment` 实施，未合入 `main`。
- 验证：本地运行 `npm run test:sunbringer`、`test:enka-import`、`test:calculation-skill-groups`、`test:maintenance-validation`、`test:skill-targets`、`test:drive-disc-set-effects`、`test:repository-integrity`、`test:optimizer`、`npm test` 与 `npm run build:webapp`。均为本地验证，不代表远端 CI 或生产验收。

## 2026-12-02 — 3.4 新驱动盘支持与 Scanner 1.0.53 集成

- 问题：3.4 版本新增两套驱动盘「星之碑」「赤翼夜曲」，计算器目录、Scanner 导入别名表、Enka 套装映射及扫描器清单尚停留在 1.0.52。
- 变化：在 `data/drive_disc_sets.json` 新增「星之碑」（2件防御力 +16%，4件暴击率 +12%、火属性锐化伤害无视 20% 防御）与「赤翼夜曲」（2件能量自动回复 +20%，4件自身暴击伤害 +30%、击破队友全队锐化伤害 +8%），补充图标、缩略图、Scanner 导入别名与 Enka 预览映射；在 `core/calculator-core.js` 与 `core/maintenanceValidation.js` 补齐 `eventDamageKind` 过滤及密集锐化评分路径的按元素无视防御汇总；同步集成 Scanner 1.0.53 的 schema-v3 manifest。
- 关键边界：赤翼夜曲 4 件套 5% 失衡值不进入伤害乘区、仅保留说明；Helper 1.3.1、协议 v4 与扫描/导出行为不变。
- 验证：Scanner Release 由合并提交 `ff1fa5e69ad1b5b34217386d42afee559c24ac04` 构建；驱动盘效果（含密集优化器对拍）、导入别名、维护校验、仓库完整性与 Scanner bridge 回归全部通过。

## 2026-11-30 — 挽昼测试服建模与系统规范对齐

- 问题：主线目录缺少挽昼（1601）的锋御面板、锐化招式倍率、烬痕/烬灭结算、专属音擎「蜃炎梦火」与驱动盘套装「星之碑」；原 PR 存在测试服绕过 Enka 门禁、单角色硬编码参考盘、缺少队友条目及维护页未接入新字段等问题。
- 变化：依据 Nanoka 测试服 `3.4.12+20749856` 录入挽昼角色条目（含核心、6 档影画说明、0/6 影失衡内双投默认轴与保留的技能组）、28 个招式 75 行倍率、专武「蜃炎梦火」、专属输出套装「星之碑」（34300）与同版本辅助套装「赤翼夜曲」（34400）及图标/缩略图与导入别名；移除工作台单角色硬编码参考盘与 Enka preview 注入；在 `data/combat_buffs.json` 新增挽昼队友条目（额外能力「领袖之证」全队锋御 +25% 锐暴伤害）；补齐 `sharpProfile.ember`、`skillGroups[].orderSensitive` 与 `requirement.eventDamageKind` 的维护校验与维护页编辑支持；在当前维护分支中将挽昼、蜃炎梦火、星之碑与赤翼夜曲设为可见，便于工作台试算；同步[挽昼专题](characters/sunbringer.md)与[来源快照索引](sources/README.md)。
- 关键边界：烬痕按每个已结算锐化命中的实际伤害积攒，在永昼之炬或此愿结算时生成独立烬灭事件且不重复乘失衡倍率；顺序敏感技能组使用有序展开与大整数压缩；测试服条目在 Enka 上游收录并核对正式服资料前保持隐藏；未建模愿火、旗令、愿核、喧响值、残痕积蓄效率与斩杀线。
- 验证：本地运行 `npm run test:sunbringer`、`test:maintenance-validation`、`test:skill-targets`、`test:enka-import`、`test:drive-disc-set-effects`、`test:teammate-team-effects`、`test:repository-integrity`、`test:webapp`、`build:webapp` 与 `scripts/ci-test-groups.js --check`。均为本地验证，浏览器 E2E 与线上发布另行验收。

## 2026-11-30 — Scanner 1.0.52 集成

- 问题：部分 DPI 和重绘时序下，Scanner 1.0.51 可能在最后一次点击尚未完成重绘时采集滚动基准，导致误报滚动冲突或存在漏行风险。
- 变化：集成 Scanner 1.0.52 的 schema-v3 manifest；Helper 1.3.1、协议 v4 和导出格式保持不变。Scanner 在滚轮前连续确认选中框与最后点击格子一致。
- 关键边界：本地客户端继续使用 fast-mode；云端普通 PP-OCR、panel 稳定判定、safe 滚动接受和 recheck 重叠复核保持不变。
- 验证：Scanner Release 由合并提交 `29aedf0833126398c5b1da7d894fde99b5817f4e` 构建；Calculator 的 manifest、Scanner bridge 和仓库完整性断言同步到 1.0.52。

## 2026-11-23 — 柏妮思核心被动的技能目标显示简化

- 问题：核心被动的“技能目标伤害加成%”由局内异常精通公式产生，Buff 卡片直接展示 `clamp(floor(max(x, 0) / 10) * 1, 0, 30)` 和来源属性，读起来像公式而不是结果。
- 变化：[shared-combat.js](../core/shared-combat.js) 的局内公式文本新增“作用于指定招式的伤害加成”分支：有面板时显示“技能目标伤害加成%：提升17%（技能：柏妮思·怀特/核心被动：余烬/余烬伤害倍率）”，无面板时显示“提升待计算”，不再拼接表达式；专属测试加入 12%/30% 两档文案断言。
- 关键边界：只影响 `stat: dmgBonus` 且 `target.kind: skill` 的自身局内公式（此前后者没有可用路径），其他公式、固定值与潜能行文案不变。
- 验证：`test:burnice-damage`、`test:shared-combat`、`test:webapp`（1048 项）、`build:webapp` 通过；8787 服务已加载新 bundle，卡片文案实测为“技能目标伤害加成%：提升17%”。

## 2026-11-23 — 柏妮思·怀特完整建模

- 问题：柏妮思·怀特（`burnice_white`）此前只有队友条目（影画二热意洞穿），工作台、优化器和 Enka 导入都不能选她为主控；专武灼心摇壶也没有绑定角色。
- 变化：新增 `data/agents.json` 角色条目（60 级面板、核心 A–F、核心被动、额外能力、影画 1/2/4/6、潜能觉醒、推荐盘与默认目标“0影单次余烬”）、`data/agent_skills.json` 技能表（15 个招式、47 行，含核心被动余烬与六影特殊余烬）、`zzz_wiki_841.relatedAgentId`、队友条目补充额外能力的灼伤时长 +3 秒、`1171 → burnice_white` 的 Enka 映射、角色专题与来源快照索引。
- 关键边界：余烬按核心 1–7 级取 175/205/235/262/290/320/350%，一影 +100 个百分点；精通加成用局内公式只作用于余烬，公式输出到指定招式的 `dmgBonus` 需要放宽 `isAllowedInCombatFormulaOutput`，潜能参数来源需要 `materializePotentialVisionRule` 支持 `parameterSources`，两处扩展都有专属断言。未建模：燃点/能量与 1.35–1.5 秒节奏、+65% 火属性积蓄、流火与灼热抛接法（官方无直伤倍率）、六影额外灼烧结算 1800%、混合招式的物理占比。
- 验证：`test:burnice-damage`、`test:skill-targets`、`test:maintenance-validation`、`test:repository-integrity`、`test:enka-import`、`test:formula`、`test:damage-whitebox`、`test:compiled-score`、`test:compiled-panel-score`、`test:optimizer`、`test:anomaly-damage`、`test:shared-combat`、`test:default-calculation-config`、`test:effect-rule-targets` 通过。均为本地检查，不代表远端 CI 或生产验收。

## 2026-11-22 — 赛维里安公开显示

- 问题：赛维里安与专武禁罪囚笼此前为 `hidden: true`，工作台、优化器选择和公开 Enka 导入都不可用。
- 变化：`data/agents.json` 的 `severian_lowell.hidden` 与 `data/w_engines.json` 的 `zzz_wiki_2305.hidden` 改为 `false`；[角色专题](characters/severian_lowell.md)的“首页与优化器”“专武”“验收边界”同步改为公开显示，专属测试的 `agent.hidden`/`weapon.hidden` 与 `displayAgents`/`displayWEngines` 断言改为公开状态，维护页草稿断言改为读取目录值。
- 关键边界：公开只影响选择与导入可见性，不改角色数值、默认循环、Buff 默认值或 Enka 映射；维护页仍可编辑。隐藏期间的历史条目保留原记录。
- 验证：`test:severian-damage`、`test:enka-import`、`test:maintenance-api`、`test:webapp`（1047 项）通过。

## 2026-11-22 — 赛维里安浸染描述修正

- 问题：浸染 Buff 描述写成“队伍中角色触发其他属性异常形成浸染”，与机制不符：浸染由风化状态下首次非风属性伤害触发，不需要先触发另一种异常。
- 变化：`severian_lowell.combatBuffs.skillBuffs.imbuement.description` 改为“敌人处于风化状态时，队伍中角色首次对其造成非风属性（火、冰、电、物理、以太）伤害，形成对应属性的浸染……”并删去结尾的推导说明；效果 `condition` 同步改为“敌人处于风化状态且队伍首次造成非风属性伤害形成浸染”。文案依据见[角色专题](characters/severian_lowell.md)与官方维琳娜机制前瞻。
- 关键边界：只改文案，`imbuementDmgBonus` 10%、默认勾选与覆盖率口径不变；`system.imbuement` 仍保留旧文案并保持隐藏。单人风属性队伍仍无法实际触发浸染，默认按条件满足计算仍是偏乐观假设，但不再用“触发异常”表述。
- 验证：`test:maintenance-validation`、`test:severian-damage`、`test:webapp` 通过；8787 目录 API 回读新文案。

## 2026-11-22 — 赛维里安普通攻击疾锋技能组

- 问题：赛维里安此前只能把普通攻击：疾锋的一至四段分别加四个独立事件，不能作为一个按钮组合整体重复；按用户要求需要把这一套普攻收成一个技能组。
- 变化：在 `severian_lowell.skillGroups` 新增 `gale_edge_sequence`（显示名“疾锋1至4段（不含第四段极限闪避分支）”，`defaultCount` 1、`minCount` 0、`step` 1），子事件为 `basic`/`basic_move_1` 的 `row_1`（一段）、`damage_2`（二段）、`damage_3`（三段）、`damage_4`（四段），全部 `kind: "direct"`、`count: 1`、`stunned: true`、`critMode: "expected"`。第四段取普通命中，`basic_gale_edge_dodge_fourth`（第四段极限闪避成功）保持独立替代招式，不并入组内，避免多段合计时重复求和。同步[角色专题](characters/severian_lowell.md)的取值边界、默认目标与交付核对，并把专属测试的“无技能组”断言改为校验组结构、展开结果与替代段排除。
- 关键边界：技能组只表达四段倍率本身，不含极限闪避成功后的倍率提升、流息累积、无敌帧、动作时间或段数打断判定，也不复制第四段替代招式；默认循环不引用该组，仍直接使用原四个事件（技能组重复次数由工作台选择）。
- 验证：`test:severian-damage`（用 `tmp/` 中性化 `hidden` 断言的副本通过；原命令仍因工作区既有 `hidden` 冲突在首条断言失败）、`test:maintenance-validation`、`test:repository-integrity`（201 项目录资源）、`test:calculation-skill-groups`、`test:catalog-loader`、`test:damage-whitebox`、`test:compiled-score`、`test:optimizer`、`test:default-calculation-config`、`test:maintenance-api` 通过；`node tmp/verify_severian_skillgroup.mjs` 确认维护校验、清洗与严格展开为四行。均为本地检查，不代表远端 CI 或生产验收。

## 2026-11-22 — 赛维里安浸染独立乘区

- 问题：赛维里安作为风属性角色可吃到浸染的 10% 独立乘区，但通用条目 `system.imbuement` 隐藏，工作台选不到。
- 变化：在 `severian_lowell.combatBuffs.skillBuffs` 新增 `imbuement`（`imbuementDmgBonus` +10%，`defaultChecked: true`，覆盖率默认1，只作用于普通、贯穿、锐化直伤）。与洛克茜额外能力可同时选择，沿用既有“同类取最高”，不叠加；`system.imbuement` 保持隐藏且未改。
- 关键边界：默认循环因此整体 ×1.1，默认按“敌人已风化、队伍首次造成非风属性伤害形成浸染”计算，而该角色无默认队友，属偏乐观假设。来源不是技能，故不挂 `sourceSkillRef`，改用 `source` 标签“异常效果”，界面显示“异常效果｜浸染”；为此放宽 `skillBuffs` 校验（无 `sourceSkillRef` 且有来源标签即合法，半填的技能引用仍报错）、服务端清洗（有标签且未选技能时不写空引用）和维护页编辑器（新增“来源标签”输入与“无”目录选项）。
- 验证：`test:severian-damage`（用 `tmp/` 中性化 `hidden` 断言的副本通过；原命令仍因工作区既有 `hidden` 冲突失败）、`test:maintenance-validation`、`test:repository-integrity`、`test:damage-whitebox`、`test:compiled-score`、`test:optimizer`、`test:default-calculation-config`、`test:maintenance-api`、`test:enka-import`、`test:field-buffs`、`BuffPickerModal.test.ts`、`combatBuffs.test.ts` 通过；`test:webapp` 1047 项中仅工作区既有的 `draft.hidden` 断言失败。本地检查，不代表远端 CI 或生产验收。

## 2026-11-22 — 赛维里安默认计算循环

- 问题：赛维里安（`severian_lowell`）此前按约定没有 `defaultCalculationConfig`，工作台只能从单个手动事件起步，与用户当前要求的固定循环不符。
- 变化：按用户要求新增默认循环“0影2强普2连携1大招1强特”（`mode: "custom"`、`cinemaLevel: 0`、本配置无 `variants`）：普通攻击：苍风影猎（`basic`/`basic_move_3`/`row_1`）×2、连携技：冽刃收割（`chain`/`chain_move_1`/`row_1`）×2、终结技：戮灭的风灾（`chain`/`chain_move_2`/`row_1`）×1、强化特殊技：瞬风裂毁（`special`/`special_move_2`/`row_1`）×1，四个事件均为 `direct`、`stunned: true`、`critMode: "expected"`，同类事件合并为一个 `count`。同步[角色专题](characters/severian_lowell.md)的“默认计算目标”与“交付核对”，并把专属测试中“无默认配置”的断言改为校验事件结构。
- 关键边界：按期望暴击和失衡状态计算，不模拟 `[流息]` 上限与回复（苍风影猎×2 只看倍率）、烁影/凭风/风起、自动闪避、无敌帧、喧响和计时器。强化特殊技的 `row_1`（组合技伤害倍率）与 `damage_2`（风刃最大伤害倍率）是点按与长按两种互斥用法，默认循环按用户要求的点按组合技只取 `row_1`，不叠加长按风刃；`energy_cost_*` 与 `daze_*` 行不入循环。技能组与 `defaultTeammates` 仍不创建，其他角色条目未改动。待核实：本次只改默认循环，未处理工作区中角色/专武 `hidden` 标记的未提交改动，因此角色专题“验收边界”的“继续隐藏”与专属测试的 `hidden: true` 断言仍需与那次改动一并核对。
- 验证：本地 `test:maintenance-validation`、`test:repository-integrity`（201 项目录资源）、`test:catalog-loader`、`test:skill-targets`、`test:percent-sanity`、`test:effect-rule-targets`、`test:field-buffs`、`test:boss-catalog`、`test:default-calculation-config`、`test:calculation-skill-groups`、`test:maintenance-api`、`test:enka-import`、`test:damage-whitebox`、`test:compiled-score`、`test:optimizer` 与 `build:webapp` 通过；`node tmp/verify_severian_loop.mjs` 确认新配置能通过维护校验、清洗不丢字段，并解析出四个事件与`selectedEventId`。`test:severian-damage` 中新增的默认循环断言通过（用 `tmp/` 里仅中性化 `hidden` 断言的副本验证）；原命令仍在 `agent.hidden`/`weapon.hidden` 两条断言失败，`test:webapp` 亦在 `maintenance-model.test.ts` 的 `draft.hidden` 断言失败——两处都是工作区既有 `hidden: false` 与测试 `hidden: true` 的冲突，不由本次默认循环改动引起。均为本地检查，不代表远端 CI 或生产验收。

## 2026-11-19 — 危局强袭战 3.3 第三期场地 Buff 与敌情

- 问题：3.3 版本第三期危局（2026-11-20 04:00 至 2026-12-02 03:59）此前未入库，场地页签与 Boss 页签在 3.3 只能默认到第二期，第三期的场地 Buff 与敌情数据缺失。
- 变化：依据 [nanoka.cc/boss/690501](https://zzz.nanoka.cc/boss/690501) 页面内嵌来源 JSON（`https://static.nanoka.cc/zzz/3.4.4+20539349/zh/boss/690501.json`，周期 2026-11-20 04:00 至 2026-12-02 03:59），在 `data/combat_buffs.json` 新增三条 `field.critical_assault.v3_3.p3.*` 场地 Buff（`fieldBuffs` 共 60 项）：**掠霜**建模风属性伤害 +30% 与风属性伤害抗性无视 30%，以及 `[强攻]` 特性暴击伤害 +40%、`[普通攻击]` 伤害 +50%；**奔霆**建模防御力 +10%（按局外防御力）、锐化伤害 +15%，以及发动 `[强化特殊技]`/`[特殊技]`/`[终结技]` 后电属性与风属性伤害 +20%（持续 15 秒，独立覆盖率）；**极魄**建模 `[异常]` 特性攻击力 +10%（按局外攻击力）与触发式属性异常伤害 +20%（持续 20 秒，独立覆盖率）。`data/bosses.json` 新增本期四条敌情：熔狱行赭（`boss_encounter.molten_hunt.v3_3.p3`）、库萨里库（`boss_encounter.kusariku.v3_3.p3`）、焚昼余火·法厄同（`boss_encounter.scorched_horizon_phaethon.v3_3.p3`）与异构·基塔布鲁（新建 `boss.integrated_girtablullu.v3_3` 记录及 `boss_encounter.integrated_girtablullu.v3_3.p3`）；Boss 目录 25→26、敌情 34→38，未新增图片资源。异构·基塔布鲁本期目标数据（弱点风/火）与此前记录（弱点与抗性均为空）不同，按维护手册新建带版本后缀的 Boss 条目，旧条目保持原样。
- 关键边界：火属性和风属性异常积蓄效率、全队获得 20 点能量、`[紊相值]` 积累、操作得分、部位破坏、失衡与触发冷却等未建模机制只保留在逐字来源文本中，不生成效果规则；`[紊相]` 按固定窗口描述，触发类效果使用独立覆盖率而不推导触发时机。同一来源页面还包含 `zone_type 1002` 模式（mode 690502）的异构·基塔布鲁阶段；3.2 第三期、3.3 第一期与第二期均按 `critical_assault` 记录该阶段，本期沿用。场地页默认期依据“同版本取最高期号”变为 `危局强袭战 · 3.3版本 · 第三期`，默认显示不等于自动勾选，旧期内容与用户勾选保持不变。待核实：`boss.integrated_girtablullu` 与 `boss.integrated_girtablullu.v3_2` 的弱点/抗性为空，而本期来源为风/火，未回溯修改旧期数据；掠霜、奔霆、极魄的拼音 ID（`lueshuang`、`benting`、`jipo`）为本项目命名，来源无拼音依据；熔狱行赭本期敌情文本与第二期相同，仍按各期独立条目录入。
- 验证：本地运行 `test:field-buffs`（新增 3.3 第三期数值与排除断言）、`test:boss-catalog`（Boss 26、敌情 38、条目 69、效果 82 基线）、`test:maintenance-validation`、`test:skill-targets`（技能目标 122→123）、`test:percent-sanity`、`test:effect-rule-targets`、`test:catalog-loader`、`test:repository-integrity`（201 项目录资源，无新增资源）、`test:default-calculation-config`、`test:maintenance-api` 与 `build:webapp`；`BuffPickerModal.test.ts` 71 项通过，真实目录默认 `critical_assault|3.3|3`。均为本地检查，不代表远端 CI 或生产验收。

## 2026-11-19 — 防卫战第二期与隐藏赛维里安整合

- 问题：防卫战3.3第二期与赛维里安停留在旧分支，main未包含这批资料；角色初稿存在核心成长未引用、暴击率转攻击力静默失效、六影错录、多段技能仅采首值与专武导入缺失。
- 变化：从当前main增量加入「岚火燎天」「炽阳焚夜」「极凛破界」（场地共57项，来源 Nanoka `3.4.3+20291004/zh/shiyu/62061.json`）；修订后加入[赛维里安](characters/severian_lowell.md)、禁罪囚笼、头像/缩略图及生成的Enka映射。核心效果读取七档成长；额外能力允许全局暴击率转固定攻击力并先于伤害公式计算；六影对完整苍风影猎固定加350个百分点；技能保留39行来源资料，另派生一影登场替代招式，补齐支援/强化特殊技标签。专武使用官方词条2305，旧ID14163兼容；同风、影画和专武触发效果有独立覆盖率。新增来源快照、角色专题、专属算例与浏览器测试，并把多行提取、公式支持范围和ID区分补回手册。
- 整合边界：按角色/目录条目提取，原main所有既有记录逐项保持相同；旧分支对其他角色的影画说明/空条目删除及其配套测试不混入此次防卫战和赛维里安交付，保留本会话已确定的当前main规则。三/五影只保留说明，六档影画说明齐全；不创建管理员循环、技能组或队友预设。角色与专武均为 `hidden: true`，工作台、优化器选择和公开Enka导入继续隐藏；维护页保留编辑入口。不模拟资源、自动闪避和时间线，苍风影猎只支持完整招式加算，不伪造末击基础倍率；场地Buff不模拟触发时间与计分。没有生产晋级。
- 验证：完整 `npm test` 通过（前端79个文件、1045项）；`build:webapp`、缩略图179项与201项目录资源检查通过。角色专项覆盖独立算例、核心/影画/精炼档位、合法和排除目标、旧ID兼容、普通/compiled/indexed/dense/固定套装以及独立穷举Top10、Node Worker；桌面1440和移动390共6项浏览器检查通过，包含维护保存回读、隐藏状态与真实浏览器Worker。均为本地验证；远端检查以PR运行结果为准。

## 2026-11-18 — 蕾米埃尔头像改用本地资源

- 问题：蕾米埃尔·丹的角色头像仍指向官方远程链接，未使用仓库已有的本地头像和缩略图；手册误记为本地资源缺失。
- 变化：重新下载官方头像，确认其 SHA-256 与已提交的 `webapp/public/assets/agents/remielle_dan.png` 一致；将角色的 `images.portrait` 改为 `/assets/agents/remielle_dan.png`，与队友条目复用同一资源；重新生成缩略图，并移除手册中已解决的偏差。
- 关键边界：原图为 300×300 PNG，缩略图为 192×192 WebP；重新生成后的图片、清单和内容哈希均无变化。保留官方来源链接，不改变角色机制或计算配置。
- 验证：本地 `test:repository-integrity`（199 项目录资源）、`test:maintenance-validation`、`test:remielle-teammate-buffs`、`test:luminescence` 与 `build:webapp` 通过；构建内缩略图检查通过（177 张），并查看生成的缩略图确认内容完整。未运行浏览器端到端测试，不代表线上验收。

## 2026-11-18 — 手册偏差处理与三个队友条目

- 问题：手册第十一节列出的偏差：dodgeCounter、assistAttack、dashAttack、exSpecial 标签在 20 个招式上漏标（`dodgeCounter` 晚于 7 个旧角色加入且未回填，其余是新角色没有按既有写法补标），以这些标签为目标的音擎与套装增伤会漏算；简和菲欧妮的头像写在 `images.icon`，维护页编辑器绑定 `portrait`；菲欧妮、薇薇安、克拉蕾的全队效果没有队友条目（原先的测试和文档明确写“不建立灼蚀队友 Buff”，现按用户决定改为必须建立）。
- 变化：按招式名前缀补齐 20 个招式的标签（闪避反击 7、快速支援与支援突击 8、冲刺攻击 2、强化特殊技 3）；简和菲欧妮改用 `images.portrait`，`officialPage` 地址已在 `sources` 中，不再单独保存；新增三个队友条目：菲欧妮（灼蚀异常暴击率与暴击伤害，核心 F 级、额外能力 +15%、影画一 +25%，外部初始异常掌控默认 255）、薇薇安（额外能力全队侵蚀伤害与紊乱 +12%，影画一预言易伤 +16%）、克拉蕾（残锋锐暴伤害 +25%，仅锋御主控生效）；新增 `test:teammate-team-effects` 并接入 `npm test`；`test:skill-targets` 增加招式名前缀与标签对应检查，`test:maintenance-validation` 增加角色 `images.portrait` 检查；`test:formula` 与 `test:fioni-damage` 的队友目录断言同步。
- 关键边界：补标会改变装备了这些音擎或套装时相关角色的计算结果：防暴者Ⅵ型、旋钻机-赤轴、残心青囊、如影相随、极地重金属现在作用于克拉蕾和维琳娜的冲刺攻击，鎏金花信与混沌爵士作用于维琳娜的强化特殊技，混沌爵士的支援增伤作用于爱芮、佩洛伊斯、维琳娜、艾莲、南宫羽、菲欧妮、猫又的快速支援与支援突击；标签依据是官方招式名前缀，未逐一用游戏内实测核对。克拉蕾残锋条目目前没有可见的实际使用者（目录中只有她自己是锋御）。菲欧妮外部掌控默认 255 是项目假设。星见雅、爱丽丝的队友条目按用户决定暂不建模；南宫羽等既有队友 Buff ID 不改名。
- 验证：完整 `npm test` 通过（前端 79 个文件、1043 项用例），缩略图 `--check` 通过（177 张）；队友条目的独立算例覆盖菲欧妮掌控 0 至 400 的暴击率分段、三条效果叠加、不命中紊乱、命中乱流，薇薇安侵蚀与非侵蚀的区分，克拉蕾对锋御与非锋御主控的区别。未运行浏览器端到端测试，不代表线上验收。

## 2026-11-18 — 角色建模手册

- 问题：新角色常在录入后经多轮返工才达到预期。原因之一是既有建模习惯没有成文：生成者只能从 20 个已有角色里猜写法；专武和 Enka 映射在指南里各只有一句话；效果清单要求填写却不存档；已有数据在命名、影画 Buff 档位、默认方案取值上互不一致。
- 变化：新增[角色建模手册](character-modeling-handbook.md)：生成顺序与分诊、交付包清单（含专武、队友条目、Enka、头像、测试基线）、命名与标识约定、原文句式到数据结构的对照、技能表与默认方案规则、专武和 Enka 流程、推荐配装模板、询问边界和已知偏差。AGENTS 路由表、文档索引、制作指南和角色模板同步链接；模板新增必填的效果清单表和“交付核对”一节。约定均来自 20 个已有角色数据的横向比对和已确认的用户决定。
- 关键边界：只改文档，不改数据；手册第十一节列出与新约定不一致的现有数据（技能标签漏标、队友条目缺失、图片字段不统一），它们是否有意待核实。Enka 上游缺失时让角色保持隐藏是本次采用的假设，尚待用户确认。
- 验证：新增文档与相关入口共 96 个相对链接和锚点逐一核对无失效；`test:repository-integrity` 与 `git diff --check` 见本次提交；未运行业务测试。

## 2026-11-18 — 克拉蕾终结技类型、Enka 映射与影画默认启用修正

- 问题：克拉蕾「终结技：血华誓·千锤百炼」的 `skillType` 误存为 `chain`，通用终结技增伤漏算、通用连携技增伤误算；菲欧妮专武（Enka 14164）及另外 28 个目录音擎没有 Enka 映射，Enka 导入时提示音擎无法映射；映射文件靠手工补丁维护，生成脚本在固定提交上无法重新生成（11号、希格莉德缺名称覆盖），简的映射名与目录名不一致；13 个影画 Buff 带有无效的 `defaultChecked: true`（运行时按影画等级自动启用，不读取该字段），维护页还提供了会误导的“默认启用”开关。
- 变化：克拉蕾终结技改为 `ultimate`，影画四的精确目标和一处测试输入同步；`ENKA_METADATA_COMMIT` 升至 `9780bb7`，补两个名称覆盖后用 `update-enka-metadata.js` 重新生成（新增 29 个音擎映射，简的名称改为“简·杜”）；13 个影画 Buff 的 `defaultChecked` 改为 `false`，维护页移除影画 Buff 的“默认启用”开关，维护校验拒绝影画 Buff 的 `defaultChecked: true`。新增三项自动检查：“终结技：”招式类型、可见角色与音擎的 Enka 映射覆盖、目录中无默认启用的影画 Buff。
- 关键边界：未改任何公式；影画 Buff 仍按所选影画等级自动启用。星见雅、爱丽丝以及薇薇安、克拉蕾、菲欧妮的全队效果尚未建立队友条目，另行处理。dodgeCounter、assistAttack、dashAttack、exSpecial 标签在部分角色招式上缺失，仍待核实游戏语义，本次未改。Enka 映射的生成输出会重排原先手写的角色条目顺序，语义差异只有简的名称。
- 验证：完整 `npm test` 通过（前端 79 个文件、1043 项用例），`npm run build:webapp` 通过；`test:skill-targets`、`test:enka-import`、`test:enka-server`、`test:maintenance-validation` 含新增检查；未运行浏览器端到端测试，不代表线上验收。

## 2026-11-18 — 异放影画修复与回归入口补齐

- 问题：南宫羽六影方案使用旧门槛字段，二影常量成长未进入公式求值；工作台缺少南宫羽层数方案选择器。佩洛伊斯元数据仍引用已移动文档，艾莲集成测试未进入默认测试链。
- 变化：迁移南宫羽八个方案的门槛字段，运行时兼容旧名，维护保存拒绝冲突；七档常量按当前构筑影画进入普通、白盒、倍率预览、暴击附加公式、编译和区间评分。维护页增加七档数值编辑，工作台为多方案异放显示受影画门槛约束的选择器。修正文档路径并增加引用检查，南宫羽专项与艾莲集成测试接入 `npm test`。
- 关键边界：保留当前人工维护目录，仅修改八个门槛字段及一处文档路径；简和南宫羽仍无人工技能组。核心四层颤音在0/1影乘2，2–6影乘2.4，六影颤音改仍乘2；未增加自动时间轴、联合优化或游戏实测结论，见[南宫羽边界](characters/nangongyu.md#未建模边界与测试覆盖)。未提交、推送或部署。
- 验证：完整 `npm test` 通过（包含79个前端测试文件、1043项用例），前端构建通过；南宫羽专项核对独立倍率、固定套装上界、64套独立穷举Top 10及Node/浏览器运行时路径。真实Chrome通过五种尺寸的15项南宫羽浏览器用例，覆盖方案选择与持久化、临时目录保存回读、控件边界和Worker连续影画计算；`test:layout -- -- layout.e2e.ts fioni-modeling.e2e.ts --workers=1`另通过72项、按既有条件跳过8项（包含匹配到的计算弹窗布局文件）。159处本地文档链接检查及 `git diff --check` 通过。均为本地验证，不代表线上验收。

## 2026-11-18 — 文档体系重组

- 问题：现行文档约 8.4 万 token，仅回归契约就占约 2.2 万；角色专属规则散落在回归契约、制作指南和专题里；变更日志日期乱序、验证行冗长；部分内容与代码或数据不符；已提交的 `tmp/` 调查产物会干扰检索；周期目录维护（每期场地 Buff 与 Boss）没有操作文档。
- 变化：
  - 入口：[AGENTS.md](../AGENTS.md) 增加项目概览、代码布局和任务路由表（角色与计算 / 周期目录维护 / 界面与本地功能 / 发布与部署）；本文档索引降级为分工与格式标准；双语 README 的文档区只链接索引，更新摘要保留最近五条。
  - 结构：10 个角色/机制专题与新增的 8 个角色文件移入 `docs/characters/<角色ID>.md`（低优先级，按[角色索引](characters/README.md)读取）；回归契约重写为跨角色不变量（476 行降到 135 行）；建模说明翻译为中文并并入通用的紊乱/乱流规则与乘区归属；新增[周期目录维护手册](catalog-maintenance.md)；本地数据工具与驱动盘性能合并为[本地数据](local-data.md)；布局契约按功能重组；部署管理器与恢复手册翻译为中文并去掉与门禁表重复的内容；本变更日志按日期倒序，2026-10-01 至 13 日的条目移入[归档](archive/changelog-2026-10.md)。
  - 修正：发布手册新增工作流门禁表与 Resume 前置步骤；分页（可选 5/10/20/50，选盘弹窗 20）与切回标签页重读、顶栏高度变量、菲欧妮灼蚀作用范围、简与南宫羽无人工技能组、异常三档说明等与代码或数据不符之处。
  - 移出：已提交的 `tmp/` 和根目录 `.tmp_*` 调查产物（58 个文件），并加入忽略规则。
- 关键边界：不改代码或数据。文档记录了几处与实现不符、需另行处理的问题：南宫羽异放方案的六影门槛（数据字段 `minCinemaLevel` 与代码读取的 `minimumCinemaLevel` 不一致）和二影常量成长（`cinemaValues` 无人读取）已在[南宫羽](characters/nangongyu.md#已知缺陷)记录并给出复现命令；顶栏高度变量窄屏不更新、`tests/ellen-integration.test.js` 未接入 `npm test`、`data/agents.json` 佩洛伊斯记录的 `modelingNotes` 仍指向已移动的旧路径 `docs/pyrois-modeling.md`，均仅记录，未修改。
- 验证：本地运行 `test:repository-integrity`、`validate-deployment-config.js`、部署工作流与超时测试、临时链接与锚点检查（42 个文件 0 失效）和 `git diff --check`；未运行业务测试，不代表远端 CI 或生产验收。

## 2026-11-06 — 危局强袭战 3.3 第二期 Boss 与场地 Buff

- 问题：3.3 版本第二期危局（2026-11-06 至 2026-11-20）此前未入库，场地页签与 Boss 页签在 3.3 只能默认到第一期。条目收尾时用户在维护页调整了锋蚀的穿透率规则，本次按维护页保存结果发布。
- 变化：依据 [nanoka.cc/boss/690491](https://zzz.nanoka.cc/boss/690491) 页面内嵌来源 JSON（`https://static.nanoka.cc/zzz/3.4.2+20052336/zh/boss/690491.json`，周期 2026-11-06 04:00 至 2026-11-20 03:59）与用户提供的游戏内截图，在 `data/combat_buffs.json` 新增三条 `field.critical_assault.v3_3.p2.*` 场地 Buff（`fieldBuffs` 共 54 项）：**灼曜**建模 `[异常]` 特性攻击力 +10%（按局外攻击力）、触发后全队异常精通 +30 点与属性异常伤害 +10%（持续 15 秒，独立覆盖率）；**岚劫**建模风属性伤害 +40%、风属性暴击伤害 +40%，以及 `[强攻]` 特性攻击力 +25% 与 `[普通攻击]` 伤害 +40%；**锋蚀**建模电属性伤害 +30%、锐化伤害 +10%、穿透率 +20%（维护页后续调整为不限定特性）与 `[强攻]`/`[锋御]` 特性 `[特殊技]`/`[强化特殊技]` 伤害 +30%（按特性拆成两条同值规则）。`data/bosses.json` 新增本期四条敌情与区域增益：僭越者（`boss.hollow_venger`，弱点火/抗性冰）、熔狱行赭（在既有 Boss 上追加本期敌情）、自律强袭单位·「提丰·破坏者型」（`boss.typhon_destroyer`，弱点电/风/抗性火）与复写体·猎血清道夫（本期弱点火/风、抗性物理，因目标数据不同新建 `boss.replica_blood_hunter_janitor.v3_3` 版本条目；3.1 条目保持不变）；Boss 目录 22→25、敌情 30→34，并新增三张本地 Boss 头像。
- 关键边界：火属性异常积蓄效率、异常积蓄效率、失衡值提升/积累、部位破坏、能量、支援点数、抗打断与操作得分等未建模机制只保留在逐字来源文本中，不生成效果规则；站点占位标题 `(Test1)TBD` 不作为 Buff 名称，条目按机制命名；维护页将锋蚀的 `[锋御]` 重复穿透率规则并入一条不限定特性规则，本次按维护结果保留；`[强攻]` 或 `[锋御]` 无法由单条 requirement 表达，特殊技伤害按特性拆成同值规则；「无视首领 40% 防御力」按 `enemyDefIgnore` 处理；提丰抗性按来源元素表与游戏内截图记为火（来源 JSON 的 `monster_resistance` 为空），保留截图口径。只新增目录数据，不改变计算语义、弹窗布局或用户勾选；同版本更高期的场地数据优先，真实目录默认显示 `危局强袭战 · 3.3版本 · 第二期`，默认显示不等于自动勾选。待核实：3.3 第一期既有 `boss.ether_mutant_trivia` 与本期的僭越者引用同一个 nanoka 头像来源（`Monster_HollowVenger.webp`），且 3.3 第一期来源页的 69048101 现显示为僭越者；本期不回溯修改第一期数据，保留差异另行核对。
- 验证：本地运行 `test:field-buffs`、`test:boss-catalog`、`test:maintenance-validation`、`test:repository-integrity`（199 项目录资源，较基线新增三张头像）、`test:percent-sanity`、`test:skill-targets`（目标数 118→121）、`test:catalog-loader`、`test:effect-rule-targets` 与 `build:webapp`；`BuffPickerModal.test.ts` 71 项通过，真实目录默认 `critical_assault|3.3|2`。均为本地检查，不代表远端 CI 或生产验收。

## 2026-11-03 — 暂时隐藏猫又与浅羽悠真

- 问题：11-01 重建 PR81 时将尚未核对完毕的[猫又](characters/nekomata.md)、[浅羽悠真](characters/asaba_harumasa.md)与已交付的[伊芙琳](characters/evelyn_chevalier.md)一并写入 `main`；前台工作台因此可选中未完成核对的角色。
- 变化：仅将两人目录记录改为 `hidden: true`，沿用维护页「首页/优化器显示」开关。模型、技能、Buff、头像、Enka 映射和测试算例保留；伊芙琳保持可见。
- 关键边界：不撤回角色内容，不隐藏专武钢铁肉垫、残心青囊；维护页仍可编辑。工作台、优化器和 Enka 导入不再列出这两人，已保存的浏览器配置不会删除。
- 验证：未在本条记录；提交进入 `main` 后按发布手册走 Promote，不直接 push `deploy`。

## 2026-11-01 — 补全伊芙琳技能倍率表

- 变化：补齐普通攻击、闪避攻击、支援和普通特殊技，共14个带倍率表的招式、42行数值；目录仅保存核对后的最终1–16级数值，现有四个招式的ID及倍率保持兼容。
- 范围：遵循[伊芙琳专题](characters/evelyn_chevalier.md)的普攻火伤约定；不新增技能组、重复状态倍率、六影追击事件或相关Buff。保留当前单次终结技默认目标及人工维护的角色描述。
- 验证：本地完整 `npm test`（前端 1041 项）与前端构建通过；专项覆盖倍率、排除目标、独立算例、分段合计、各评分路径、独立穷举 Top 10 及 Node/浏览器 Worker；Playwright 在隔离数据副本验证技能资料保存回读和工作台刷新恢复。均为本地验证。

## 2026-11-01 — 基于当前 main 重建 PR81 三角色分支

- 问题：PR81 后续分支 `58cfc0b` 落后于当前 main，包含旧异放接口和过时的目录测试基线，不能整体覆盖。
- 变化：以 main `b857be0` 为基线建立 `codex/pr81-characters-refresh`，迁入[猫又](characters/nekomata.md)、[浅羽悠真](characters/asaba_harumasa.md)、[伊芙琳](characters/evelyn_chevalier.md)及技能、默认目标、Buff、三把专武关联、头像/缩略图和 Enka 映射；接入直伤技能倍率乘算与如影相随定向两件套。保留原作者 George0590 与 GuanshanJoy 的贡献归属。
- 关键边界：按 ID 比较确认已有角色、技能记录保持不变，装备只修改三把专武和如影相随；未迁入旧南宫羽异放改造，未改变当前菲欧妮及 Release 接口。保留三角色已有来源版本、固定状态假设和未建模范围，不模拟时间轴或自动资源收支；没有推送、合并或生产发布。
- 验证：本地完整 `npm test`（前端 1041 项）、`build:webapp` 与缩略图校验通过；新增三角色独立算例、作用/排除目标、各评分路径、独立穷举 Top 10（含不足十套）、Node Worker、维护清洗和 Enka 解析映射检查。
- 浏览器验收：Playwright 在隔离目录副本验证三角色的维护保存回读、工作台选择与刷新恢复、1440/390px 无横向溢出，以及构建后 Worker 的 Top 10、进度、取消和复用；截图保存在本地 `output/`，不进入发布目录，不代表远端 CI 或线上验收。

## 2026-10-31 — 防卫战 3.3 第一期场地 Buff（补齐危局强袭战同期条目）

- 问题：3.3 版本第一期此前只有危局强袭战的炽陨、烁穹、极韵入库，防卫战 v5 同期没有场地 Buff；场地页签在 3.3 只能默认到危局强袭战。
- 变化：依据用户提供的游戏内截图与 [nanoka.cc/shiyu/62060](https://zzz.nanoka.cc/shiyu/62060)（页面内嵌来源 JSON `https://static.nanoka.cc/zzz/3.4.1+19851435/zh/shiyu/62060.json`，周期 2026-10-30 04:00 至 2026-11-13 03:59），在 `data/combat_buffs.json` 新增三条 `field.defense_v5.v3_3.p1.*` 场地 Buff（`fieldBuffs` 共 51 项）：**焚韵燃竭**建模火属性伤害 +20%（仅 `[异常]` 特性）与触发式属性异常伤害加成 +30%（触发后持续 20 秒，覆盖率可调）；**刃铠裂宸**建模锐化伤害加成 +20% 与防御力 +20%（按局外防御力）；**凝能霜爆**建模以太伤害 +20%、冰属性伤害 +20% 与暴击伤害 +40%（仅 `[强攻]` 特性）。场地页签沿用既有“同版本同阶段双模式并存时优先防卫战”的排序，因此真实目录默认显示 `防卫战 v5 · 3.3版本 · 第一期`。
- 关键边界：能量恢复、喧响值回复、敌人失衡恢复速度降低 15%（持续 15 秒）以及“每 20 秒可触发一次”的触发冷却只保留在机制描述中，未建模资源变化或自动覆盖率（[建模说明](modeling.md#范围与架构)明确不模拟能量、喧响值、资源转换与自动 Buff 覆盖率）；属性异常暴击触发条件保留为描述并由手动覆盖率表达，不自动推算触发。只新增目录数据，不改变计算语义、弹窗布局、分组或交互；默认显示不等于自动勾选，旧期条目与用户勾选保持不变。
- 验证：本地运行 `test:field-buffs`、`test:maintenance-validation`、`test:percent-sanity`、`test:skill-targets`、`test:repository-integrity`（193 项目录资源）与 `build:webapp`；`BuffPickerModal.test.ts` 覆盖真实目录默认 `defense_v5|3.3|1`。均为本地检查，不代表远端 CI 或生产验收。

## 2026-10-30 — 控制面审计期限放宽（#113）

- 变化：控制面审计超时由 30 秒调整为 90 秒，清理宽限由 15 秒调整为 30 秒；恢复流程 runner 总预算同步为 125 秒（120 秒执行加 5 秒终止）。详细期限只维护在[部署控制面说明](../deploy/production/README.md)和[恢复手册](../deploy/production/RECOVERY.md)。
- 验证：以 #113 的 CI 为准；期限校验见 `tests/production-deployment-timeouts.test.js`。

## 2026-10-29 — 发布前加固（清除数据保护、IndexedDB 备份测试与文档同步）

- 问题：`clearAllBrowserData()` 绕过全局库存锁直接删除 IndexedDB 与本地键，可能在存在可恢复 `personalDataRestore` 日志时清掉唯一的恢复前快照；完整备份此前只有 localStorage 路径的单测，IndexedDB 后端与真实浏览器恢复流程缺少回归入口；工作台右栏吸顶偏移仍写死像素。
- 变化：`clearAllBrowserData()` 参与全局库存锁，并在存在可恢复 `personalDataRestore` 日志时拒绝删除数据，提示刷新完成恢复后再清除；存储本身不可读时仍可清除，保留显式逃生入口。新增 IndexedDB 个人备份单测 `webapp/src/runtime/personal-backup-indexeddb.test.ts` 与浏览器完整备份/恢复 e2e `webapp/e2e/personal-backup.e2e.ts`；工作台右栏吸顶偏移改为 `calc(var(--app-topbar-height) + 18px)`；文档核对基准、布局契约、本地数据、回归条款与双语 README 摘要同步。
- 关键边界：不改变存储键、数据结构、IndexedDB 数据库/object store/版本、目录数据或计算语义；清除数据仍删除全部应用键并重建数据库，不触碰无关站点键；不改变发布流程和部署产物。
- 验证：本地 `npm test`（webapp 1032 项）、`test:layout:ci`（326 passed / 109 skipped）、`validate-deployment-config.js` 与 `build:webapp` 通过；`build:server`/`build:pages` 按 CI 命令复核。本地运行不代表远端 CI 或生产验收。

## 2026-10-28 — 工作台 Buff/事件交互与 Buff 选择弹窗（#111，收敛 #104–#106）

- 问题：工作台「局内 Buff」与事件摘要平铺、难以扫读；方案来源用普通单选按钮；Buff 弹窗所有说明和参数一次性展开，长列表难浏览；工作台也缺少统一的展开按钮与顶栏高度基准。
- 变化：局内 Buff 默认收起并持久化、按来源分组、标题显示已启用数量；事件摘要默认收起，开关固定在标题行；方案来源改为支持方向键的分段控件；Buff 弹窗改为一行一个 Buff、效果/特性筛选、已选置顶与页签计数、长技能列表折叠、固定宽高；新增 `ExpandToggle`、顶栏高度变量与工作台区块圆角/间距统一。
- 关键边界：**不改变布局结构**——工作台仍使用普通页面滚动，右栏仍为「面板 → 最终伤害 → 白盒」；既有右栏在 >1280px 下保留吸顶定位，偏移由 `--app-topbar-height` 派生，未新增吸顶、三栏等高、栏内滚动或结果优先；不包含吸附/响应式重排、视觉截图基线；#104 原布局改版与其前置依赖一并收敛到本 PR。
- 验证：本地 webapp 单测、构建、根目录回归和 Playwright 主题+布局/Buff 弹窗场景通过；远端 CI 以该 PR 检查为准。

## 2026-10-27 — PR #103 工作台结果栏与套装选择弹窗拆分（内部重构）

- 问题：`WorkbenchView` 同时承担左/中/右三栏与结果、白盒、套装弹窗逻辑，文件过大且样式在主视图与子组件间重复，后续工作台改版难以分层。
- 变化：右栏（面板 → 结果条 → 伤害白盒）抽成 `components/workbench/WorkbenchResultColumn.vue`；4/2 件套弹窗抽成 `components/workbench/OptimizerSetChoiceModal.vue`（草稿仅点“应用限制”提交）；共用区块样式移到全局 `styles/workbench.css`。
- 关键边界：纯内部重构，不改变计算、持久化键、右侧栏目顺序、弹窗草稿语义与视觉；保留 #93 任务清理、#94 结果恢复提示、#97“不预填 4 件套首套”行为；不包含吸顶布局、分段控件、Buff 弹窗改版等后续层。实现边界见[布局契约](frontend-layout-contract.md#工作台)。
- 验证：本地 webapp 单测、构建、根目录回归和 Playwright 主题+布局 19/19 通过；远端 CI 以该 PR 检查为准。

## 2026-10-26 — PR #102 驱动盘分析副词条收益条形图

- 问题：词条分析只有精确表格，难以一眼看出“再刷一条时哪个副词条收益最高”。
- 变化：在差异计算上方增加边际收益条形图，按每加一条副词条的伤害提升排序；最佳项常驻显示百分比，其余项在悬停或键盘聚焦时显示；攻击力百分比与固定值自动补 `%` /“（固定）” 区分；精确数据表与替换参考保留。完整规则见[布局契约](frontend-layout-contract.md#工作台)。
- 关键边界：只增加展示层，不改变分析计算与收益排序口径；无正收益时条长为 0 且不标记最佳；弹窗窄屏不得横向溢出；不包含抓包、数据文件或其他 UI 改版。
- 验证：本地 webapp 单测、构建、根目录回归和 Playwright 主题+布局 19/19（含分析弹窗深色可读性）通过；远端 CI 以该 PR 检查为准。

## 2026-10-25 — PR #101 工作台结果区细节与技能快捷设置

- 问题：面板区用两张表分别展示局外/局内，对照关系需要来回看；白盒推导全部展开、信息密度高；逐项调整技能等级步骤多；手动/已有套装评分与有效副词条分散在不同位置。
- 变化：面板改为一张「属性 / 局外 / 局内」表，只显示原始数值（不推导差值，任一侧无数据时显示 `—`）；评分与有效副词条分卡展示；白盒推导默认折叠并提供“全部展开/全部收起”；新增“全 Lv12 / 全满级”技能等级快捷设置；驱动盘空槽显示可点击占位。完整规则见[布局契约](frontend-layout-contract.md#工作台)。
- 关键边界：不改变伤害计算、配置结构与持久化键；快捷设置只在用户点击时批量写入有变化的类别并一次性持久化；面板不再用 0 冒充缺失的局内数据，也不展示任何增量结论。
- 验证：本地 webapp 单测、构建、根目录回归和 Playwright 主题+布局 19/19 通过；远端 CI 以该 PR 检查为准。

## 2026-10-25 — PR #100 设置与库存操作整理

- 问题：账号页是横向面板列表，当前账号不突出；库存工具栏常驻“刷新/批量导出”按钮，筛选条件多时看不到当前生效项；设置页的“清除网页数据”与普通存储信息混在一起，容易误触。
- 变化：账号改为卡片网格并突出当前账号；库存工具栏保留“扫描”为唯一主按钮，批量导出保留为常驻按钮，删除“刷新库存”按钮并改为切回浏览器标签页时自动重读库存；新增“已筛选”标签（可单独清除/全部清除）；设置页把清除网页数据移入页面末尾的红色危险操作区。完整规则见[布局契约](frontend-layout-contract.md#驱动盘仓库与设置)。
- 关键边界：只调整入口与呈现，不改变库存/账号数据语义；刷新行为改为标签页可见时重读当前账号库存（其他标签页改写数据不再需要手动按钮，同一页面内的外部改动仍需整页刷新）；筛选标签限宽换行，不得造成页面横向溢出；不包含后续工作台改版（pr6 链）的任何文件。
- 验证：本地 webapp 单测、构建、根目录回归通过；Playwright 主题+布局用例含 320px 长搜索词无横向溢出断言；远端 CI 以该 PR 检查为准。

## 2026-10-25 — PR #99 主导航滑块与窄屏可滚动导航

- 问题：主导航原来靠每个链接各自的选中底色，切页时没有连续反馈；窄屏下链接被压扁，空间不足时文字被裁切且导航不能局部滚动。
- 变化：主导航改为胶囊容器 + 当前页滑块，切页时用缓存的链接坐标只做 `transform` 动画（0.34s），首帧用静态选中底色兜底；尺寸、功能开关与最终路由变化时重新测量；`prefers-reduced-motion` 下关闭过渡并跳过切页等待。≤900px 导航恢复独立横向滚动，链接宽度由内容决定。完整规则见[布局契约](frontend-layout-contract.md#顶栏导航)。
- 关键边界：只改导航呈现与滚动容器，不改变路由、页面结构、计算、角色数据或本地偏好存储；滑块阴影改用 `tokens.css` 的 `--app-shadow-sm` 语义变量；不包含后续工作台改版（pr6 链）的任何文件。
- 验证：本地 webapp 单测、构建、根目录回归通过；Playwright 覆盖六个入口点击、`aria-current`、滑块对齐（≤2px）、320/360/390px 局部滚动与减少动画偏好；远端 CI 以该 PR 检查为准。

## 2026-10-24 — 本地数据与优化器体验批次（#91–#94、#96–#98）

- #91 完整个人备份/恢复：整份替换，提供预览、恢复前副本、`personalDataRestore` 事务日志与刷新启动恢复；范围包含浏览器级设置，不改变 IndexedDB schema 或数据库版本。规则见[本地数据工具](local-data.md#完整个人备份)。
- #92 普通导入撤销：只处理当前账号最近一次 JSON / 扫描导入，构造反向事务并核对导入后指纹；撤销会恢复导入时的当前角色，记录按账号隔离。规则见[本地数据工具](local-data.md#撤销普通导入)。
- #93 账号与优化任务隔离；#94 刷新恢复最近一次完整优化结果（最多 6 组，按目录与逐盘内容指纹校验；旧结果只用于查看与继续保存，临时结果从不保存）。
- #96 驱动盘分页（5/10/20/50，选盘弹窗固定 20，按有效副词条条数排序）；#97 优化器偏好语义（主词条显式空数组表示不限，旧版自动保存的空数组可能扩大搜索范围与耗时；两件套旧值按用户选择保留，不再被静默替换为推荐）；#98 首屏分包与级联选择器延迟初始化。
- 关键边界：批次包含用户可见的交互与性能变化（分页、刷新后恢复结果、偏好语义、首屏加载），但不包含数据文件、目录内容或服务端接口变更；#96/#98 只改变渲染与加载路径，#97 只改变优化约束解释与候选空间（可能改变优化方案与耗时，但不改变伤害计算口径），#94 只缓存既有完整结果。
- 验证：各 PR 的测试与构建结果见对应 PR 的检查记录；本次文档同步未重跑该批次，不把历史记录当作当前验证。分页与缓存边界见[回归契约](regression-contract.md#本地数据与账号)，偏好语义见[优化器](regression-contract.md#优化器)。

## 2026-10-24 — 菲欧妮精准优化剪枝修复

- 问题：默认异放事件叠加初始异常掌控→异常暴击率 clamp 公式后，固定套装 objective 内核无法给出异放区间上界，`releaseIntervalBound=false`，精准优化退化为全枚举；真实库存 283,708 组合实测约 186s。
- 变化：新增 `compileInitialMasteryAnomalyCritFormula` 白名单解析器，仅编译可证明单调的 `clamp(base + max(x - threshold, 0) * rate, 0, cap)`；固定套装 objective 内核以区间上界纳入该项，`releaseIntervalBound` 可为 true；严格优化器 metrics 新增 `releaseIntervalBoundEnabled` 与 `releaseBoundFallbackReason` 诊断。机制见[菲欧妮专题](characters/fioni.md#优化器)，验收边界见[回归契约](regression-contract.md#优化器)。
- 关键边界：只支持上述可证明形状，其他动态公式或无法证明的区间继续返回无限上界并全枚举；伤害语义不变，Top 10 与 `exact-legacy` 全等，`scoredCombinationCount + prunedBySuperBound === estimatedCombinationCount`。
- 验证：`npm test` 全部通过（含菲欧妮、固定评分、Worker、优化器与 WebApp 883 项）；`npm run build:server` 通过并生成绑定当前 SHA 的服务器制品。当前仍需通过远端 CI/CD 后才能视为生产发布。

## 2026-10-23 — CI 浏览器布局套件并行（#109）

- 问题：CI 的浏览器布局回归单进程运行，是发布检查的主要耗时项；部署配置静态校验仍要求旧的 `npm run test:layout`。
- 变化：新增 `test:layout:ci`（`npm --prefix webapp run test:layout -- --workers=2`），CI 在已完成的 `build:webapp` 之后用它运行布局套件，不重复根构建；`scripts/validate-deployment-config.js` 的必需命令同步为 `npm run test:layout:ci`。
- 关键边界：只影响 CI 并行度与静态校验期望，本地 `npm run test:layout` 语义不变，不改变生产行为、构建产物或部署流程。
- 验证：该 PR 同时更新了静态校验期望；实际布局通过数量以对应 CI run 为准，本文不预写结果。

## 2026-10-23 — PR #90 主题切换与深色可读性

- 问题：三态偏好只有运行时接口，没有用户按钮；工作台和部分弹窗的浅色硬编码导致深色文字不可读。
- 变化：参考本地“绝区零计算器”打包版的顶栏按钮交互，增加电脑/太阳/月亮三态切换；Naive UI 深色主题同步导入，移除独立下载、重试和启动等待，集中共享主题配置；修复工作台、选盘、分析、Buff、配置弹窗和库存的主题颜色。完整规则见[布局契约](frontend-layout-contract.md#深色模式与颜色变量)。
- 关键边界：沿用偏好存储键；只改变呈现，不改变计算、排序、角色数据、账号管理或工作台结构。没有引入其他待合并 PR 的导航动画或工作台重排；不宣称首屏减包或彻底消除闪烁。
- 验证：本地 WebApp 单测 911 项、类型检查与生产构建通过；主题浏览器聚焦测试 6 项覆盖 1440/390/320px、键盘、刷新、路由、系统变化、弹窗草稿和关键文本对比度；仓库完整性与链接检查通过；未在本地重跑完整计算与布局套件，未合并或部署。

## 2026-10-23 — 危局强袭战 3.3 第一期 Boss 与场地 Buff

- 来源：[nanoka.cc 690481](https://zzz.nanoka.cc/boss/690481)，本期为 2026-10-23 至 2026-11-06。新增炽陨、烁穹、极韵，以及特里薇亚、未知复合侵蚀体、薇斯珀、异构·基塔布鲁·滞变畸兽的本期敌情与 Buff。
- 场地和 Boss 选择器按最新版本默认显示 3.3 第一期；默认显示不等于自动选中，旧期内容和用户勾选仍保留。
- 炽陨队伍异常人数使用手动人数输入；触发增益使用独立覆盖率。火属性异常额外增伤只指定灼烧来源；极韵额外 25% 使用事件失衡条件。凋蚀印记两条增伤共享 0–3 层，锐化使用独立锐化伤害加成。
- 沿用现有快照模型，不模拟异常积蓄、失衡值积累与恢复速度、能量、喧响值、操作得分、部位和壁垒伤害。触发与持续时间保留在正常机制描述中，不自动推算覆盖率。
- 本次为独立工作树本地预览，不代表线上发布。
- 验证：本地运行场地数值回归、Boss 目录及层数回归、compiled-score、资源完整性；`BuffPickerModal.test.ts` 62 项与 WebApp 构建通过；真实浏览器确认两类筛选默认 3.3 第一期、三场地和四 Boss 可见、四张头像加载成功、页面无横向溢出。均为本地验证。

## 2026-10-16 — 防卫战 3.2 第三期 Buff 与默认选择

- 变化：新增鸣风刺电、秦音共振和刹那熔光三条场地 Buff，并让同版本同一期同时存在危局强袭战与防卫战时默认显示防卫战（默认选择规则见[周期目录维护手册](catalog-maintenance.md#一场地-buff)）。本条原只载于 README 更新摘要。
