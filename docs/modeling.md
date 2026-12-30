# 建模说明

状态：现行规范。核对日期：2026-11-18；基准提交：`9d51640c23697a849bdd3674b7f645a30c9f76b0`（本地源码静态核对，不是生产审计）。

本文档维护通用模型语义，回答“模型怎么算”。必须保持的行为和测试入口见[回归契约](regression-contract.md)；新增角色先读[角色制作指南](character-authoring-guide.md)；角色专属内容见[角色文档索引](characters/README.md)。[整理前建模说明](archive/modeling-before-2026-10-08.md)只是历史证据。

## 范围与架构

- 角色基础面板使用人工维护的 60 级数据。伤害事件的等级参数不会把基础面板替换成任意等级的成长。
- 计算器评估选定的事件和条件快照，支持直伤、命破（Sheer）、锋御（Sharp）、属性异常、紊乱、异放（Release）、乱流（Turbulence）、可复用技能组，以及依赖影画和潜能的配置。
- 流明（Luminescence）是独立的队伍比较评分，不是可加入循环伤害的实际伤害事件，见[蕾米埃尔·丹](characters/remielle_dan.md)。
- 不模拟能量、喧响值、动画时间、资源转换、异常积蓄和自动 Buff 覆盖率。这类机制保留在描述里，不要翻译成模型不支持的伤害效果。
- [core](../core) 承载可跨平台复用的计算、规范化、校验和搜索；浏览器本地计算，重优化在 Worker 中运行。
- [浏览器运行时](../webapp/src/runtime)适配目录、持久化、导入和扫描器通信；[backend](../backend) 提供目录与资源、本地维护、Enka 代理和有限诊断。生产不接收用户库存做服务端计算。

## 数据归属

| 数据 | 权威输入与消费者 |
| --- | --- |
| 角色面板、核心/影画/潜能效果、技能组与默认配置 | [agents.json](../data/agents.json)、[核心成长](../core/corePassiveScaling.js)、[潜能成长](../core/potentialVision.js) |
| 技能大类、显式类型与标签、招式和等级倍率行 | [agent_skills.json](../data/agent_skills.json)、[技能目标](../core/skillTargets.js) |
| 音擎效果与精炼数值 | [w_engines.json](../data/w_engines.json) |
| 驱动盘套装效果 | [drive_disc_sets.json](../data/drive_disc_sets.json) |
| 属性异常、紊乱、乱流定义 | [anomaly_effects.json](../data/anomaly_effects.json) |
| 队友 Buff 与场地 Buff | [combat_buffs.json](../data/combat_buffs.json) |
| Boss 稳定身份与分版本敌情 | [bosses.json](../data/bosses.json) |
| Enka 身份与装备 | [映射快照](../data/enka_zzz_mapping.json)、[适配器](../core/enka-import/entity-mapping.js) |
| 账号、库存和配装 | 浏览器 IndexedDB `zzz-calculator-user-store` 与既有 localStorage fallback；[适配器](../webapp/src/runtime/local-store.js) |
| 构筑与优化器选择 | 浏览器 store 与既有带版本的 localStorage 载荷；[build](../webapp/src/stores/build.ts)、[optimizer](../webapp/src/stores/optimizer.ts) |

角色的 `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs` 保存推荐 4 件套的优化器手动触发快照，键使用现有的 `driveDisc4pc:<setId>.self/team`，效果项只保存明确维护的 `stacks` 与 `coverage`。首次初始化时补齐缺省参数，用户保存的字段优先。主动恢复推荐时重新读取当前目录。浏览器提交已经解析好的参数，优化内核不得再次叠加目录推荐。使用同一套装的工作台配装沿用该套装的生效参数。

局外面板下限使用最终局外面板的单位逐项比较。冲击力、异常掌控和能量自动回复即使来自百分比主词条，也按面板数值直接比较。显示取整不改变筛选精度。搜索上界和最终筛选都在面板单位下允许 `1e-11` 的浮点尾差。浏览器提交 `minimumPercentUnit: "percent"` 时，暴击率、暴击伤害、穿透率和锐暴伤害的输入均除以 100 后再比较。未标注单位的旧调用保留原有规则，绝对值大于 1 的百分比属性按百分点处理，其余按比例处理。

本地维护写入目录 JSON。保存不等于提交，也不会更新生产。打包使用已提交的受跟踪文件：组装发布前要先核对有意的目录修改（包括删除）。旧的服务端库存文件不是浏览器库存来源。

Node 服务提供 `/api/catalog` 和投影后的 `/api/meta`；Pages 构建器用同一份数据生成静态目录和配置。过期的服务或静态构建仍可能显示旧目录，需要核对实际消费者。

## 面板与单位

[A/B 试算](scenario-comparison-plan.md#snapshot)将副词条的带符号条数乘以目录步长。替换主属性时扣除原值，再加入该号位允许的 S 级满级目标数值。组合改动只在局外汇总阶段加入一次。两种来源沿用下列取整与派生规则，试加词条不参与套装件数、库存或优化排名。

1. 由角色、匹配的音擎基础属性和核心节点建立基础面板。总基础攻击力包含三者；锋御的基础防御力遵循同一规则。音擎恰好声明一个为正的 `atkBase` 或 `defBase`。
2. 应用无条件的装备、套装和局外效果。不要重复计入已包含在来源展示面板里的核心加成。
3. 由选定效果推导局内面板和事件修正。`outOfCombatStat` 自动读取完成的面板；外部队友输入保持独立快照。
4. 对每组候选面板求值依赖候选的公式。在支持的地方一次性编译表达式，而不是在候选缺失时把它编译成数值。
5. 面板取整、命破贯穿力与展示/结算分离规则（基于 15 位 60 级角色官方面板及仪玄/伊芙琳实机跳字核对，区分实测与推断）：
   - **局外面板取整与保留小数**：局外汇总后（不单独对每条词条取整），实际参与计算的局外生命值向上取整（`ceil(rawHp - 1e-9)`）、局外攻击力向下取整（`floor(rawAtk + 1e-9)`），同时在 `outOfCombat.rawPanel` 保留原始小数用于白盒审计。所有以局外面板为基准的百分比 Buff（如 `hpPctOutOfCombat`、`atkPctOutOfCombat`）及依赖局外生命/攻击的公式使用上述整数；以白值为基准的加成、独立队友输入、固定值与动态转换语义保持不变。局内增量与最终结算保留小数（普通直伤局内含 Buff 保留小数属按统一规则推断，非实机逐项实测）；局外防御力与异常掌控仅按已有面板展示规则处理，不改变防御、异常或特殊伤害基数公式。
   - **命破贯穿力（`specialty: "rupture"`）全路径共享公式**：局外贯穿力 `floor(局外整数HP × 0.1 + 1e-9) + floor(局外整数ATK × 0.3 + 1e-9) + 局外固定贯穿力`；局内贯穿力 `局外贯穿力 + 局内净生命增量 × 0.1 + 局内净攻击增量 × 0.3 + 局内固定贯穿力`（增量含适用动态修正，不重算局外，不重复叠加固定项；单调非减，严格保持优化器上界剪枝安全）。普通、白盒、prepared、compiled、indexed、dense、固定套装评分、Worker 与优化器复用同一规则。
   - **工作台面板与确定性跳字展示分离**：[PanelStatTable.vue](../webapp/src/components/PanelStatTable.vue) 局外列保持生命向上取整、攻击/防御/异常掌控向下取整及既有精度；局内列的生命、攻击与贯穿力按近似整数展示（匹配已见实测样本 `20148×1.05=21155.4→21155`、`20650×1.05=21682.5→21682`、`18139×1.05=19045.95→19046`、`+144.576→+145`、`+44.4672→+44`，半值采用偶数舍入对齐已见样本，但奇半值尚未全面实测确认、不推广至结算）；绝不将局内生命一律向上取整。单次确定性伤害（`crit / nonCrit / sharpCrit / lacerationCrit` 且 `count = 1`）按一次相应跳字合计向上取整（`ceil(v - 1e-9)`）生成展示值（`displaySingleDamage / displayDamage / displayTotalDamage`），原始理论精确值、期望模式、多事件全局合计、分段子项与优化评分均保留浮点精度，不擅自逐子段或对全局合计上取整。重要属性高亮不改变数值、优化权重、排序或公式语义。

目录值、面板小数、百分点和公式单位是不同的表示。使用属性元数据和公式的 `valueUnit`/来源单位约定，不要套用统一的百分比换算。核心成长来自结构化成长表，而不是解析描述文本。

异常掌控的百分比与固定点数不共用累加桶：核心技固定加成属于角色白值，局外 `anomalyMastery` 百分比乘白值，局内百分比乘局外面板，`anomalyMasteryFlat` 最后相加。显示取整不代表所有依赖公式都使用取整值：各取整点由使用它的公式单独规定，复用转换前先看对应角色文件和回归条款。

核心节点的基础冲击力 `{ "stat": "impact", "mode": "flat", "target": "base" }`（Nanoka 属性 `12201`，如凯撒每节点 `+6`）先加到 `level60.impact` 上，再乘冲击力%，最后加固定冲击力：面板 = (白值 + 核心) × (1 + 冲击力%) + 固定冲击力。`impactFlat` 仍是百分比之后再加的固定值，只用于原文写明固定冲击力的来源。

## 效果、来源与目标

效果保留自己的归属：核心被动、额外能力、影画、招式来源 Buff、音擎、套装、队友、场地或 Boss。招式来源 Buff 使用 `combatBuffs.skillBuffs[]`：必须有名称、描述、布尔默认状态，以及引用当前角色技能目录/大类的 `sourceSkillRef`，可进一步限定到某个招式（省略 `moveId` 表示目录级来源）；不得携带倍率行或引用其他角色。来源不是技能的状态（如浸染）可不填 `sourceSkillRef`，改填 `source` 来源标签（如“异常效果”），标签显示为“来源标签｜Buff 名”；两者都缺失仍判无效，填了不完整的 `sourceSkillRef` 仍按技能来源校验。前台把它归入“自身 Buff”，以 `agent:<角色>.skill.<Buff>` 作为选择和运行时键。它不是任何提到招式的效果的通用容器。

| 关注点 | 当前规则 |
| --- | --- |
| 固定、叠层、派生和公式规则 | 复用[共享效果](../core/shared-combat.js)和[公式求值](../core/effectFormula.js)；引用核心/潜能成长 |
| 通用面板/全局效果 | 使用默认目标，并遵守正确的 scope 与属性语义 |
| 技能目标 | 显式技能类型、合法标签，或角色/大类/招式/行；`ultimate` 与 `chain` 即使共用等级表也不同 |
| 异常目标 | 指定一个或多个结算类型；`attribute`、`turbulence`、`release` 可共用一条规则；缺省或空的异常白名单表示所选结算的全部异常，规范保存时省略空白名单 |
| 条件约束 | 属性、特性、排除、角色身份和事件条件只约束自己所在的规则 |
| 覆盖率 | 按单条效果规则配置；目录/运行时用 `0..1`，维护页用百分比。缺省按 100% 计算并忽略注入的覆盖 |
| 叠层 | 共享控件保留共享身份；同一角色跨自身 Buff 来源可共用同一 `stackGroup`（运行时、工作台与维护校验同步，旧存档冲突优先保留单边非默认手动值，双边非默认冲突按主来源顺序归并）；`activationStacks` 阈值不是额外的无条件效果 |
| Buff 修饰器 | 支持 `multiplyResolvedValue`（乘算已解析效果，可用于 Buff 效果或既有技能倍率行）、`addValue`（加算基础数值并随目标规则覆盖率缩放，**仅用于 Buff 效果规则、不支持技能倍率行**；技能倍率加算使用 `skillMultiplierBonus`）、`addFormulaParameters`（对目标公式参数加数值）和 `scaleFormulaParameterByCoverage`（按来源规则覆盖率缩放目标公式参数）。`followBuffCoverage` 让附加效果跟随目标状态。修饰器只应用一次，来源关闭或目标缺失时不能留下额外收益。保存时必须能解析所引用的规则 |
| 持续时间与冷却 | 是描述或显式公式参数，不自动推导覆盖率 |

**队友技能成长**　显式标记 `teammateSkillScaling` 的固定值或公式参数按技能练满计算。0～2、3～4、5～6 影分别使用 12、14、16 级。只读取队友槽位的影画，单独勾选影画增益不改变技能等级。导入资料仍提供影画，实际技能等级不参与这些队友增益。读取旧配装时会清除已取消的手填或导入等级，下次保存时写回。覆盖率、生命值、主控角色的技能配置和原始导入资料均保留。

只有启用了此类增益的队友，工作台才会把对应槽位的影画按队友 ID 写入 `combatBuffs.teammateCinemaLevels`。无槽位记录的旧配置沿用队友选择器的推断规则。共享计算核心在应用修饰器和编译评分前解析技能档位，缺少对应队友影画时按 0 影处理。录入方法见[角色建模手册](character-modeling-handbook.md#四原文句式与建模写法)。

**主控与队友共享辅助机制**　角色在 `combatBuffs.sharedMechanisms` 中维护公式、成长和修饰关系。核心被动、额外能力、技能或影画与同角色队友条目通过 `mechanismRef` 引用定义。加载目录时，[共享机制模块](../core/sharedMechanism.js)按受益人展开标准效果。没有主控模型的队友和未迁移的效果仍可独立维护。

- 面板和等级由提供增益的角色决定。主控的属性转换读取自身局外面板，核心按所选等级、技能按对应类别的最终等级取值。缺少技能等级时沿用 12 级。队友使用独立来源输入，核心按满级，技能沿用上方的队友影画分档。固定效果和公式参数可以使用同一类 1–16 级成长表。
- 固定值默认两侧相同。存在 `teamValue` 时其他角色取该值，零值也有效。百分比加攻的基数仍取受益人的相应面板。队友规则自动排除提供增益的角色。阵容推荐、两侧开关和覆盖率仍各自保存。
- 同一状态触发的附加效果用 `followBuffCoverage` 声明依赖目标 Buff 的启用状态与覆盖率。它按目标覆盖率缩放一次，不改写保存的运行时覆盖率；目标关闭或为 0% 时附加效果为 0。附加项自己的开关与手动覆盖仍独立。显式手填 0 保持不变，纯修饰器条目不伪造效果覆盖输入。
- 共享修饰器用 `targetMechanismId` 和模板效果定位同侧目标。`addFormulaParameters` 先在目标已解析的成长参数上加 `parameterDeltas`，再执行目标公式及封顶，最后只按目标规则折算一次覆盖率。`scaleFormulaParameterByCoverage` 从来源 Buff 规则读取运行时覆盖率，以 `baseValue × 来源覆盖率` 写入计算用目标公式参数，不改写持久化 `runtimeInputs`；来源和目标标识必须可解析，目标必须是声明了该参数的公式规则。共享模板内省略 `sourceBuffId` 时，从修饰器所属机制的来源规则读取覆盖率，并在投影时按来源消费者的 `effectIds` 映射来源规则 ID；共享模板暂不支持显式跨 Buff `sourceBuffId`。原效果关闭时修饰器没有收益。`multiplyResolvedValue` 和 `addValue` 保留原意。
- 从两条独立来源迁到一个来源时，保留原 Buff 开关。旧手填数值按来源标记归并，只有旧增强项手填时可回填原效果。缺少手动标记时，将显式零值或非默认值视为手填。两边均已手填且冲突时使用原效果的值，保留旧值并提示。显式零值不视为空，旧增强项的独立覆盖率不再参与计算。
- 维护页在角色侧编辑定义，链接条目显示对应效果预览。保存时清除派生副本。单条队友请求不含完整分组时，校验读取已保存的同组条目并合入当前草稿。字段写法见[角色建模手册](character-modeling-handbook.md#四原文句式与建模写法)。

自身效果可以设置 `requirement.minPotentialLevel` / `maxPotentialLevel`。潜能物化在面板和事件编译前过滤未生效的规则，不阻止在 P0 选择已录入招式。动态 `valueSource` 支持固定和叠层规则：普通叠层的解析值是每层值；带 `activationStacks` 时是固定的激活量。结构化成长来源存在时，P0 兼容值可以是 0。

### 乘区归属

- `dmgBonus` 进入增伤乘区；`skillMultiplierBonus` 直接加到所选技能倍率；穿透率、无视防御和降防相互独立。逐击修正先于非线性的目标因子聚合；描述保留触发、范围和等级值，计算读取结构化数据。
- `finalDmgBonus`（最终伤害提升%）是独立于普通增伤区、锐化增伤区和贯穿增伤区的乘法乘区，按 `max(0, 1 + 最终伤害提升合计)` 作用于匹配的直伤、贯穿和锐化事件（普通计算、白盒、快速总伤、compiled、dense、固定套装评分与优化器一致；为 0 时白盒省略该行）。
- 事件级 `penRatio`（技能目标）与面板穿透率相加：`降防后的防御 × (1 - 面板穿透率 - 事件穿透率) - 穿透值`，不得转换为无视防御或敌方降防。白盒必须能审计面板值与事件定向值。
- 默认作用域的 `anomalyDamageBonus` 进入属性异常、异放和耀变的同一异常增伤乘区，不作用于紊乱；紊乱只读取 `disorderDamageBonus`。异常增伤乘区与通用 `dmgBonus` 分离。
- 精确指定属性异常的 `anomalyDamageBonus` 与防御修正作为原异常来源规则，由异放继承一次；显式异放规则是触发侧额外规则，两者不得因目录重复录入而双算；继承不得扩大到紊乱或耀变。不新增异放专属增伤字段。
- `alienationCoefficientBonus` 是不向玩家自定义 Buff 菜单开放的内部事件修正，独立形成 `1 + 加成/100` 的异化乘区；属性异常、异放和紊乱乘入该区，异放只从原异常来源（实时数据或外部冻结快照）继承，触发者侧不得重复乘算。耀变评分使用其专用异化公式。具体角色验收见[蕾米埃尔·丹](characters/remielle_dan.md)。
- `stunDmgMultiplierBonusCapAlways` 表示捕获的失衡易伤“加成上限”而非固定增伤：匹配事件无论是否失衡，都按 `min(目标配置失衡倍率 + 失衡倍率加算, 1 + 上限)` 计算。未失衡事件不应用普通失衡易伤，但仍应用 `stunDmgMultiplierBonusAlways`。
- `stunDmgMultiplierBonusFloorAlways` 仅用于异常目标的紊乱结算，表示“未失衡加算、已失衡保底”的失衡易伤字段（记 `F` 为已换算小数的取值，默认 0）：`F = 0` 时现有结果保持不变；未失衡时按 `max(0, 1 + A + F)` 加算（`A` 为 `stunDmgMultiplierBonusAlways`）；已失衡时按 `max(m, 1 + F)` 保底（`m = max(0, C + B + A)`）；同时存在 `stunDmgMultiplierBonusCapAlways`（`K > 0`）时先保底再封顶：`min(max(captured, 1 + F), 1 + K)`。多个来源合并时在乘入覆盖率后取最大值而非相加；覆盖率仍先乘进 `value` 再合并（如 0.5 覆盖率下 `F = 0.175`，属已知近似）。该字段不参与异放来源继承。
- 伤害事件的 `damageRatioPct` 同时作用于白盒、快速总伤、编译评分和固定套装优化路径；普通事件管理不显示该技术比例输入，但维护端、存量载荷和计算语义保留。`damageBasis: anomalyProficiency` 的直伤不随攻击力变化。
- 六种 `*CritDmg` 属性暴击伤害只增加同属性直伤和贯穿伤害的暴击伤害；六种 `*DefIgnore` 只增加同属性事件的无视防御。两组类型覆盖标量、编译、稠密优化器和白盒，不影响其他属性或异常专用暴击乘区。

新的维护数据使用显式目标，不再使用 `appliesTo` 或招式 ID 前缀。运行时保留兼容；可无损迁移的旧值被规范化，无法无损转换的筛选必须产生可操作的维护错误，不能悄悄放宽效果范围。维护页支持的字段比玩家自定义 Buff 白名单更宽。

### 公式来源范围

公式读面板时，先将来源换算到公式使用的单位。只有来源声明 `storedPercent` 时才把面板比例乘以 100。手填来源已经使用输入框的单位。声明 `integer` 时先取整，再分别套用 `source.min` 与 `source.max`，最后代入表达式。缺省的一侧没有限制，显式零值有效。效果覆盖率在求值后折算一次。

核对[公式计算](../core/effectFormula.js)时要区分两个读数。局内动态公式的 `rawSourceValue` 保留原面板小数。局外来源和手填公式的已解析效果中，这个字段保留按公式单位换算、按要求取整、尚未应用上下限的数值。若面板穿透率为 0.246，公式以百分点为单位并要求整数，前者为 0.246，后者为 25。最终代入表达式的是应用边界后的 `sourceValue`。

例如，生命值 12956 按 2% 转攻击，来源上限 10000 时增加 200 点，去掉上限时增加 259.12 点。共享机制给队友设置的手填范围只用于队友输入，主控读取自身面板时沿用主控投影。推算动态目标时也要先确定使用哪一侧的规则，若来源范围内无法封顶，就不能给出虚假的达标值。

### 核心来源的公式参数

公式规则可以用 `formula.parameterSources` 把声明的数值参数绑定到核心成长。初始行保留为持久化的兼容值；维护页同步它，运行时物化所选核心等级。只有核心被动和技能来源的自身 Buff 能声明这类来源，且必须带完整的初始与 A–F 表，不能与精炼绑定冲突。

局内自身公式可以把完成后的异常精通转换为默认目标的固定攻击力，或属性异常暴击率；也可以把全局暴击率转换为固定攻击力（来源单位 `storedPercent`，结果 `storedValue`）。这些来源在固定面板汇总后已经确定，不接受反向的攻击力转面板暴击率公式。攻击力阶段先于伤害公式运行；目标定向的暴击率保持为事件修正，不改变普通面板暴击率，也不参与攻击力转换。不支持的依赖和输出在校验时失败；固定评分在专用标量或上界不可用时使用既有的 dense 回退。角色专属规则见[简·杜](characters/jane_doe.md)和[赛维里安](characters/severian_lowell.md)。

### 定向必暴与同状态暴伤

主控独立 Buff 的局内技能定向规则用 `guaranteedCrit: true` 标明必暴。固定暴击率数值为 100，未标记时仍作为普通暴击率加成。必暴只作用于匹配的直伤和贯穿招式，不抬高面板暴击率，也不传给异常或锐化伤害。

- 设其他加成结算后的暴击率为 `r`，必暴覆盖率为 `p`。有效暴击率为 `p + (1 − p) × r`。
- `pairedCritDmgEffectIds` 引用同一 Buff 的面板暴伤规则。设基础暴伤为 `D`，额外暴伤满额为 `B`、覆盖率为 `q`，假设两个状态窗口重叠的比例为 `m = min(p, q)`。额外暴伤在重叠窗口必定触发，在余下的 `q − m` 中按 `r` 触发。
- 因此期望暴击乘区为 `1 + [p + (1 − p) × r] × D + [m + (q − m) × r] × B`。暴伤面板仍按 `D + q × B` 展示。指定暴击或非暴击时按该模式结算。计算不改写已保存的覆盖率。

## 事件、技能组与默认值

### 直伤的生命附加伤害

当招式同时有常规倍率和按最大生命值增加的伤害时，保留原技能行的基础属性。用技能定向的 `hpDamageMultiplier` 规则表示附加部分，存储单位为百分点。技能等级取自效果所属的技能类别，和触发这次伤害的招式可以不同。

每次命中的基础伤害按 `原基础属性 × 有效技能倍率 + 局内最大生命值 × 生命倍率` 计算。技能倍率的加算和乘算只改第一项。两项相加后再应用本次命中的暴击、增伤、防御、抗性、失衡、伤害比例和次数。白盒的基础伤害合计可展开查看两项。只有命中目标行的直伤才有附伤，按末击结算时不能把附伤摊到途中各段。

对自动生成的多段合计行，选择整招的生命附加倍率只计算一份，按各段原倍率占比分配。若只在末击附加伤害，须明确选择末击倍率行，完整数值只给这一段。见[多段合计对照](../tests/hp-damage-multiplier.test.js)。

目前按附伤与原命中共用乘区估算。技能资料给出了比例和触发条件，游戏内各乘区的实际归属仍待同面板实测。具体规则见[知更鸟](characters/robin.md)、[照](characters/zhao.md)和[卢西娅](characters/lucia_elowen.md)。

### 直伤技能倍率乘算

技能目标的 `skillMultiplierScaleBonus` 使用存储的百分点，只作用于直伤。设人工倍率为 M、乘算加成为 s（换算为小数）、加算倍率为 b，结果为 `max(0, M × (1 + s) + b)`；它不乘 b，也不进入普通增伤乘区。

自身局内公式可以由最终的普通面板暴击率产生这个技能目标修正，来源和结果都使用 `storedPercent`；事件目标的暴击率不作为来源。候选评分会重新求值该公式，不支持的标量内核使用 dense 评分，无法证明的动态公式会关闭单调剪枝。见[伊芙琳](characters/evelyn_chevalier.md)和[角色回归测试](../tests/pr81-characters.test.js)。

显式的 `followUp` 技能标签表示人工标注的追加攻击。技能标签目标使用 OR 匹配；仅凭伤害描述不能确立该标签，见[猫又的分类边界](characters/nekomata.md#驱动盘与分类边界)。

技能来源事件选择一条人工维护的倍率行。下面这个佩洛伊斯终结技事件只含本体，不含隐含的突袭训令：

```json
{
  "kind": "direct",
  "count": 1,
  "stunned": true,
  "critMode": "expected",
  "skillRef": {
    "agentSkillId": "pyrois",
    "categoryId": "chain",
    "moveId": "ultimate_total_annihilation",
    "rowId": "damage"
  }
}
```

- 当前构筑的技能等级是最终等级，不要重复叠加影画等级加成；它们覆盖存量事件中的过期等级快照。
- `stunned` 属于每个事件，缺失时默认 `true`；技能、贯穿、异常、紊乱和技能组引用都必须有。技能组引用展开时覆盖全部组内事件。目标配置不再保存全局失衡开关；旧非管理员存档按“事件显式值、旧目标值、默认 true”迁移，管理员默认循环始终以管理员事件配置为准。
- 仅在敌人失衡时触发的直伤招式可在招式上设 `requiresStun: true`。事件未失衡时保留倍率和次数，将该招式的伤害比例置零。技能组中的其他招式照常结算。该字段不自动生成派生攻击，次数由事件指定。
- 生成的总倍率事件在存储和界面上是一个事件，但在直伤、锋御与命破（`sheer`）全部路径对依赖命中段的非线性/子段定向效果都会展开来源行逐段结算；`hit_N_*` 派生或强化替代行不并入主段合计且不打断主段连续序列；聚合的倍率加算只计一次，不是每个子段一次。见[希格莉德测试](../tests/sigrid-damage.test.js)与[伊德海莉测试](../tests/yidhari-damage.test.js)。
- 技能组名称描述其实际子事件。技能组重复没有上限；真实的倍率行上限（`eventCountRange.max`）先验证每组的子事件，再聚合重复的组。
- `defaultCalculationConfig` 是人工维护的内容，不是模拟。影画解析选择不超过所选影画的最高已配置阈值；匹配的潜能变体先于影画变体解析。
- 每个已录入的招式/技能组在 P0 都可选。潜能只控制数值成长，P0 不获得 P2–P6 的 Buff 数值。
- 工作台把管理员配置载入为运行态 `adminDefault`（资料中的 `custom/single/sheer/anomaly` 模式载入时统一转换，这样同一角色切换影画才会刷新到对应的最高可用变体）；用户自定义配置保持独立的持久化语义。
- 可选的 `defaultTeammates` 只在角色没有保存过队友选择器或显式 Buff 选择时生效，选取两名人工维护的队友及其不超过人工维护影画的 Buff；保存过的空选择同样具有权威性。默认值不授予队友装备，也不推断覆盖率。队友状态的优先级是 **用户手动修改 > 完整 Enka 导入 > 管理员默认**：完整 Enka 快照可以更新没有手动覆盖的字段，普通刷新绝不替换手动字段；没有来源标记的旧队伍按用户配置处理，不会被 Enka 自动采用。
- 角色可以有意省略管理员默认和技能组。薇薇安的按方案单次异放 fallback 就是这种情况，不是内容缺失。

目录拥有当前默认值。具体的人工维护数值只在相关专题或回归条款里描述，不要在模板里复制。见[技能组展开](../core/calculationSkillGroups.js)和[默认值解析](../core/defaultCalculationConfig.js)。

## 伤害与评分域

| 域 | 边界与实现 |
| --- | --- |
| 直伤 | [计算核心](../core/calculator-core.js)应用人工维护的基础和标准因子；攻击类型 `pierce` 元数据不会选择命破 |
| 命破 | 专用的贯穿力基础语义，不是改名的普通攻击力伤害 |
| 锋御 | `armorer` / `kind: sharp` 选择防御力基础和最多两次暴击判定；公式由 [sharpDamage.js](../core/sharpDamage.js) 负责。普通暴击率以角色的上限喂给锋御；普通直伤/命破的暴击概率上限为 100%。详见[克拉蕾](characters/claret.md) |
| 属性异常 | 属性、异常基础、触发次数和匹配的异常效果 |
| 紊乱 | 原非风异常和剩余时间模型，不继承全部属性异常的增伤/暴击区 |
| 异放 | [anomalyRelease.js](../core/anomalyRelease.js) 解析来源/触发者归属和带单位的表达式，且不重复计入效果 |
| 乱流 | 非风基础、显式已流逝时间，使用非风角色自己的面板，见下节 |
| 流明 | [独立的比较评分](characters/remielle_dan.md)及其目标 |

锋御白盒把普通增伤和锋御专属增伤分开；普通暴击伤害与锐暴伤害是不同的属性。

通用异放事件保留 `triggerActorRef` 和 `anomalySource`。当前来源跟随实时构筑面板，外部快照在优化期间保持固定。每个贡献者先计算完整的非线性异常单元，再合并；能表示归属不等于存在完整的跨角色配装选择器或 A+B 联合优化。固定异放倍率（`resultMode: "fixedAnomalyMultiplier"`）直接以表达式结果作为异放基础倍率（不再乘原异常单次倍率，也不继承 `attribute`/`default` 目标的 `baseMultiplierBonus`，仅计入显式 `release` 目标的 `baseMultiplierBonus`，且主计算与白盒共用同一次解析）；异放事件修正支持 `releaseProficiencyYieldBonus`（精通收益修正）与 `releaseMultiplierBonus`（独立异放倍率提升修正），两者分别在表达式中以独立 `releaseModifier` 节点乘算，不得合并为同一加算桶。

异放方案的 `minimumCinemaLevel` 是0–6的整数门槛；运行时兼容旧字段 `minCinemaLevel`，维护保存统一迁移到标准字段，两者冲突时拒绝保存。常量节点可声明七个有限数值的 `cinemaValues`（依次为0–6影），或按伤害属性映射的 `valuesByElement`（覆盖全部 `supportedElements`，两者互斥），按当前触发者影画或事件伤害属性取值后应用节点单位；均未声明时读取 `value`。影画与属性上下文贯穿普通求值、暴击附加公式、白盒、倍率预览、编译评分和区间上界，不从外部异常来源快照推断，也不由旧事件快照覆盖当前构筑。

属性异常事件（`settlementType: "attribute"`）的显式 `procCount` 与 `buildupContributors` 遵循以下边界：
- 显式传入 `procCount` 时不再叠加 `anomalyDurationBonusSeconds`（用于时间守恒的截断持续异常如 4 秒灼烧 `procCount: 8`，或额外固定跳数结算如六影 1800% 额外灼烧 `procCount: 18`）；省略 `procCount` 时保持默认跳数并按异常持续时间延长折算额外跳数。
- 仅 `settlementType: "attribute"` 允许配置 `buildupContributors: [{ skillRef, share }]`（单项 `0 < share <= 1`，合计 `<= 1`，余量按无技能增伤来源计）。运行时按占比展开为加权异常子单元，只从匹配对应 `skillRef` 的技能目标规则继承 `dmgBonus` 与同属性 `*Dmg`（含静态规则与局内动态公式，并遵守 `eventStunned`、`elements` 与 `damageKinds` 筛选），严格排除暴击率、暴击伤害、技能倍率加/乘算、`directDamageBonus` 以及技能目标的抗性无视/无视防御/穿透率（避免与异常目标规则重复计入）；白盒在“增伤乘区”按占比汇总加权来源并保留“分段明细”，普通计算、fastTotal、compiled、dense、固定套装标量核与严格优化器路径一致。

爱芮的玩家编辑器把来源限定为她自己的侵蚀，见[爱芮](characters/aria.md)；维琳娜使用 `releaseSource` 并省略冗余的通用字段，见[维琳娜](characters/velina.md)。

### 紊乱与乱流

- 非风属性异常 A 与非风属性异常 B 连续触发时结算紊乱，紊乱基于先触发的 A。
- 风化与任意非风属性异常连续触发时结算乱流，不结算紊乱；乱流基于非风属性异常，顺序只通过该异常的剩余时间影响 `T`。
- 风化仍可作为普通属性异常事件。风属性角色不能添加乱流或紊乱，紊乱目录不能选择风化。

乱流事件只保存非风基底异常、已流逝时间、次数和失衡状态：

```json
{
  "kind": "anomaly",
  "settlementType": "turbulence",
  "anomalyEffect": "burn",
  "elapsedSeconds": 0,
  "count": 1,
  "stunned": true
}
```

它不保存风化来源、第二异常、来源面板快照、剩余时间、待确认倍率或特殊形态。正式伤害使用当前非风属性角色的面板；维琳娜作为队友只通过已选择的队友 Buff 提供乱流倍率、乱流增伤和抗性无视。异常代理人的完整组队伤害不在本模型内。

`T` 是应用持续时间延长后的非风异常剩余时间。新事件 `elapsedSeconds=0`，默认吃满 `floor(T)`。`elapsedSeconds` 的编辑步长、保存归一化和计算精度读取所选目录项的 `tickIntervalSeconds`（目录默认：火和以太 0.5 秒，物理、冰、电和烈霜 1 秒；未知旧异常回退 0.5 秒）；任意输入按最近的对应间隔归一化，例如 1 秒类事件的 `4.5` 秒归一化为 `5` 秒，目录自定义的 `0.25` 秒事件按 `0.25` 秒归一化。

事件存储不得按基础时长截断，因为最终计算可能叠加异常持续时间延长。目录倍率预览按基础持续时间夹紧；最终计算按“基础持续时间 + 当前命中的 `anomalyDurationBonusSeconds`”夹紧，并重算剩余时间、跳数和倍率。

| 基底 | 固定倍率 | 时间项 |
| --- | ---: | ---: |
| 强击 | 800% | `floor(T) × 7.5%` |
| 碎冰 | 1300% | `floor(T) × 7.5%` |
| 灼烧 | 900% | `floor(T / 0.5) × 50%` |
| 感电 | 650% | `floor(T) × 125%` |
| 侵蚀 | 650% | `floor(T / 0.5) × 62.5%` |
| 烈霜 | 0% | `floor(T) × 75%` |

倍率目录是版本化的已确认资料；不再使用 pending 倍率或事件内手填固定倍率。

乱流公式：`攻击区 × 乱流倍率 × 增伤区 × 异常精通区 × 防御区 × 抗性区 × 异常减易伤区 × 失衡易伤区 × 等级区 × （异常增伤区 + 乱流增伤区）× 异常暴击区 × 异常爆伤区`。

紊乱只使用紊乱倍率、紊乱增伤和通用基础乘区，不读取通用异常增伤或异常暴击/爆伤。乱流按基底属性读取属性伤害和抗性，火乱流不能读取风属性伤害。

极性紊乱（`disorderType: "polarized"`）默认按原紊乱有效倍率的 `25%` 结算（兼容南宫羽等既有事件），并支持两个可选扩展字段：
- `polarizedRatioPct`：正数百分比，覆盖默认 `25%` 极性比例（如月城柳 0/2/6 影对应的 `15% / 50% / 80%`）。
- `additionalProficiencySkillRef`（绑定技能表中的 `kind: "polarizedDisorderMultiplier"` 倍率行，随工作台对应技能等级自动更新）或 `additionalProficiencyMultiplierPct`（手动回退百分比）：在紊乱基础伤害区内叠加 `局内异常精通 × 附加倍率`，即基础区为 `局内攻击力 × 紊乱有效倍率 × 极性比例 + max(0, 异常精通) × 附加倍率`，随后再与增伤、防御、抗性、失衡、异常精通区（`异常精通 / 100`）、等级区、紊乱增伤区、异化乘区及事件比例相乘。该基础区对攻击力与异常精通单调非递减，全路径贯通普通计算、白盒（展示「极性紊乱附加伤害」与「极性紊乱基础伤害」）、编译/稠密/固定套装评分及 `exact-super-bound` 严格优化器。

极性紊乱的全属性抗性无视、无视防御可以指定附加精通倍率行。只有事件的附加精通来源匹配该行才生效。整招目标、技能类别、招式标签、相同的极性比例或手填倍率都不能代替来源。普通紊乱和无来源事件仍按通用规则计算，见[卡芙卡](characters/kafka.md)。

### 异常三档结果

[anomalyCrit.js](../core/anomalyCrit.js) 支持 `expected`、`crit` 和 `nonCrit`；缺省或未知模式规范化为 `expected`。支持的事件是 `kind: "anomaly"` 且结算类型缺省、`attribute`、`release` 或 `turbulence`；紊乱不支持。

有限的暴击率被夹紧到 0–1，有限的暴击伤害被夹紧为非负；非有限输入按 0 处理。有效暴击率 r > 0 且伤害 d > 0 时，三档乘数分别为 `1 + r × d`、`1 + d` 和 `1`。不支持的事件，或暴击率/伤害为 0 时，即使请求 `crit` 也始终使用乘数 1。`resolveAnomalyCritState` 保留规范化后的请求模式，但在暴击不可用时报告有效模式为 `nonCrit`。

`anomalyDamageVariants` 在暴击不可用时不返回任何变体；否则每档的单次伤害为基础单次伤害乘该档乘数，最终伤害为单次伤害乘事件次数。

## 优化与持久化

严格优化使用与普通计算相同的事件语义。要保持完整的 Top 10 ID、稳定顺序和数值容差，而不只是最高分。上界需要证明和小规模穷举核对；不支持的快速路径必须安全回退。Node worker 与浏览器 Worker 有各自独立的执行适配器。

- **评分精度**　按 1–6 号位逐条换算驱动盘词条，再结算套装。预热确认和正式评分每套独立累加。硬下限与属性排序使用舍入前的局外值。战斗公式读取与普通计算一致的 12 位小数局外面板，结果详情沿用此口径。不能用展示值重建排名，也不能用回溯相减后的余数判定公式门槛。
- **候选依赖**　战斗中按局外面板派生的效果，必须等该套盘的面板算出后再求值。延迟公式沿用选中该规则时逐字段合并好的运行参数。嵌套字段优先，未给出的字段继承旧格式，显式 0 有效。

- **多级优化目标**（[optimizer-objectives.js](../core/optimizer-objectives.js)）：支持「伤害优先」（`damage`）与「属性优先」（`priority`）两种模式。`priority` 模式最多 5 级（最多 4 项局外面板属性规则，`output` 仅允许位于优先级末位，末级默认补齐为自身计算目标 `output`；重复 `output` 及某属性设为 `maximize` 后的同属性规则自动丢弃）。属性规则分为软达标 `reach` 与最大化 `maximize`，支持基础、暴击与穿透、异常与能量属性，以及仅向命破/锋御开放的 `sheerForce`、`lacerationDmg`。严格按**局外面板值**逐级字典序比较（容差 `PRIORITY_REACH_EPSILON = 1e-11`）：`reach` 规则在排名向量（`rankingValues`）中采用显式达标前置位二元组 `[met ? 1 : 0, met ? 0 : actual]`，确保已达标方案永远排在未达标方案之前，不受小数舍入或容差干扰；所有候选均未满足软门槛 `reach` 时不判无解，而是按同一字典序返回最接近目标的前十套方案。排序由 [optimizer-ranking.js](../core/optimizer-ranking.js) 的 `compareRankingVectors` / `compareRankingScalar` 逐级比较 `rankingValues` 后按盘序与 ID 稳定破平。
- **共享机制动态封顶门槛**：`reach` 规则可声明 `targetSource: { kind: "mechanismCap", mechanismId }`（可选 `effectId`）。解析时直接复用主控核心技缩放（含 `derived` 规则的 `sourceStat` 与 `ratioSource: { kind: "corePassiveScaling", field }`）、技能等级成长（`skillLevelsByCategory`）、影画/潜能修饰及共享机制公式修饰器，求解达到封顶值的最低局外面板阈值并按属性精度向上取整对齐：`derived` 规则按 `cap / (ratio / 100)` 闭式求解，顶层 `clamp(expr, min, cap)` 的 `formula` 规则同步套用公式来源的 `integer / min / max` 预处理与 `source.unit` 单位口径（`storedPercent` vs `storedValue`），经 16 点单调性核验后二分求解。仅队友侧生效、无主控消费方的共享机制直接从机制模板物化求解，不自动叠加队友侧影画修饰器。
- **通用单调局外公式编译**：[effectFormula.js](../core/effectFormula.js) 的 `compileMonotonicFormulaExpression` 对局外公式做结构归纳，静态证明关于自变量单调不减（允许 `+`、减常量、乘非负常量、除正常量、`floor`/`ceil`/`round`、`min`/`max` 及常量边界 `clamp`；拒绝减变量表达式、负乘数、除变量与非线性乘积），并经 `wrapOutOfCombatFormulaEvaluator` 采样校验与解释器逐点一致后编译为零分配闭包。[calculator-core.js](../core/calculator-core.js) 的 `DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS` 覆盖 `defFlat`、`critRate`、`critDmg`、`sheerForceFlat`，`DENSE_SUPPORTED_OUT_OF_COMBAT_EVENT_MODIFIER_STATS` 覆盖 `anomalyDamageBonus`、`disorderDamageBonus`，使对应公式可进入 `dense` 数组评分与超级上界剪枝。
- **属性优先多级剪枝与合法支配预筛**：[driveDiscOptimizer-core.js](../core/driveDiscOptimizer-core.js) 的 `checkPrioritySuperBoundPrune` 先在乐观局外面板上检查硬性 `minimums`，再逐级比较乐观上界向量与当前第 10 名阈值向量（`effectivePriorityCutoffVector`）；多级上界剪枝与快速淘汰统一复用最终排序键比较函数（`compareUpperBoundScalar` / `compareRankingScalar`），仅当乐观值加误差余量在分桶排序键下仍不可能领先门槛时才剪枝或进入下一级。线性/单调局外属性层级即使在末级 `output` 不可用 `safeForSuperBound` 或缺少 `releaseIntervalBound` 时仍可安全剪枝，同时关闭多套分支间的标量截断。启用 `enableObjectiveRelevantDominance` 且元数据 `strictMonotonic` 时，`relevantStatIds` 通过 `PRIORITY_PANEL_TO_DISC_STATS` 并入属性优先目标对应的驱动盘主/副词条，防止预筛误删贡献盘。

保留用户选择、未知的兼容字段和账号边界。读取失败不等于空存储。新的目录默认值不得替换已保存的自定义配置。角色版本号、三方草稿合并和按角色历史保护维护数据，见[回归契约的维护条款](regression-contract.md#目录与维护)。

## 接口状态

[服务端路由](../backend/server.js)和 [Vue 路由](../webapp/src/router.ts)才是权威实现。下表只是状态图，不是重复的 schema。

| 接口 | 状态 |
| --- | --- |
| `GET /api/health`、`/api/meta`、`/api/catalog`、`/api/app-config` | 正常的服务/目录接口 |
| `/api/enka/zzz/:uid` | 受运行配置门禁的代理；目录里存在角色不等于已有映射 |
| `/api/maintenance/*` | 仅本地或显式启用，有来源（Origin）防护；角色写入需要版本号条件 |
| `/api/calculate/*`、`/api/analysis/*`、`/api/optimize/*` | 开发/验证接口；生产返回 403 |
| `/api/accounts*`、`/api/user-drive-discs*` | 已退役的用户数据接口返回 410；数据属于浏览器存储 |
| 预约/排除/配装适配器 | 部分是仅开发的例外；生产拒绝已退役的用户数据路由 |
| `/internal/scans` 与诊断 | 单独保护的运维入口，不是库存上传通道 |

## 来源与验证

固定官方结构化资料的版本号。克拉蕾专用导入器已停用，旧命令在读取或写入前直接退出。仅供追溯的源码见 `git show 9a0e87f:scripts/import-claret-official-data.mjs`。原脚本固定的官方百科条目与版本为 2145（1788411769）、2188（1788433458）、2189（1788433825）、2190（1788440333）和 2200（1788787729）。更新请使用维护页，保留现行人工值、删除、隐藏和图片路径。来源分歧、补充等级和不支持的效果记录在专题或 fixture 数据里。该流程由[角色制作指南](character-authoring-guide.md#阶段一资料核对)维护。

公式变更需要核对受影响的普通/白盒、compiled、dense、固定评分、Worker 和优化器路径；界面变更需要字段/保存/重载验证。路径一致本身不能独立证明机制正确。验收使用[回归契约](regression-contract.md)和 package 脚本。

仍在本模型之外：任意等级的基础面板成长、自动的战斗和资源时间线、全队联合驱动盘搜索，以及明确未建模的记录效果。已实现的影画、条件装备、队友/场地 Buff、导入和混合伤害事件不属于延期功能。
