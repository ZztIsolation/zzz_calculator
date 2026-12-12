# 普罗米娅（`promeia`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1541`；官方百科词条 `1926`（修订 `1794576043`） |
| 首页与优化器 | 可见（`hidden: false`） |
| 专武 | 朔月裁霜（`zzz_wiki_1964`，Enka `14154`） |
| 资料来源 | 官方百科词条 `1926`（修订 `1794576043`）、Nanoka `3.4`（`1541`）、Enka API-docs `20f2a252183db70a06bcd4efe80e3ec1e4a45492`；获取日期 `2026-12-12`；快照位于 [promeia-official-1794576043.json](../sources/promeia-official-1794576043.json) 与 [promeia-nanoka-3.4.json](../sources/promeia-nanoka-3.4.json) |
| 实现核对 | 2026-12-12；基准提交 `71b7455`（分支 `feat/promeia-modeling`） |
| 验证入口 | `npm run test:promeia-damage` |

本文件记录普罗米娅的专属建模决定、效果归属、验收边界与未建模边界；通用异放与优化器规则见[建模说明](../modeling.md)和[回归契约](../regression-contract.md)。

## 来源与取值边界

- **主来源**：米游社官方百科结构化接口 `entry_page?entry_page_id=1926`（修订 `1794576043`），用于全部 14 个含倍率表招式的 1–16 级精确倍率、核心 A–F 固定异放倍率、影画 1–6 原文及官方立绘头像。
- **交叉核对**：Nanoka `3.4`（`1541`）与 Enka `avatars.json`（`1541`）对 60 级未计核心白值（生命 `7788`、攻击 `797`、防御 `612`、冲击 `86`、异常精通 `114`、异常掌控 `112`、双暴 `5% / 50%`、回能 `120`）、核心 A–F 节点（A/C/E 各 `+12` 基础异常掌控，B/D/F 各 `+25` 基础攻击；F 级攻击 `872`、掌控 `148`）以及核心被动初始至 F 档固定异放倍率（`330% / 385% / 435% / 485% / 535% / 585% / 635%`）完全一致。
- **跨来源微小尾数差异**：官方百科展示的个别招式等级存在 0.1% 级显示取整差异（如`普通攻击：偏锋`四段 1 级官方 `204.6%` vs Nanoka 线性公式 `204.7%`、一段 12 级官方 `100.3%` vs Nanoka `100.4%`）；技能表按官方百科逐级提取，并同步在 [promeia-source-values.json](../../tests/fixtures/promeia-source-values.json) 供测试核对。
- **空倍率招式**：`闪避：霏步`与`强化特殊技：处刑式·匿影`在官方表均无伤害或失衡倍率行，不建空倍率招式。

## 默认计算目标

采用**策略 A（极简无重轴）**：有意省略 `defaultCalculationConfig` 和 `skillGroups`（与薇薇安一致）。工作台选择普罗米娅后，由 [build.ts](../../webapp/src/stores/build.ts) 的 `defaultReleaseDamageConfigForAgent` 自动生成单次失衡自源碎冰异放事件（方案 `promeia_merciless_judgment_release`，即`强化特殊技：处刑式·绝裁`消耗霜刑异放，核心 F 下 0–1 影 `635%`、2–6 影 `755%`）。

- 其余 3 项异放方案（连携技 `100%`、终结技 `250%`、6 影额外 `200%`）及全部 14 个直伤招式均已录入目录，供自定义循环按配队自由组合；通用异放保留外部原异常来源快照切换能力（不锁死自源）。
- 推荐驱动盘默认 4 件套为「囚徒手记」（`zzz_wiki_1906`），2 件套为「法厄同之歌」（`phaethons_melody`）；主词条候选 4 号精通/攻击、5 号冰伤/攻击/穿透率、6 号异常掌控/攻击；重要副词条为 `anomalyProficiency`、`atkPct`，重要面板属性为 `atk`、`anomalyProficiency`、`anomalyMastery`。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 初始异常掌控 > 150，每超 1 点提升自身 1.5 点异常精通 | 核心被动：盗火 | 局外异常掌控 > 150 | 自身全局面板 | `anomalyProficiency`（`outOfCombatStat` 公式） | `max(floor(x) - 150, 0) * 1.5`，无上限 | 默认启用 | 用户决定按 `floor(初始异常掌控)` 向下取整；局内临时掌控不参与 |
| 初始异常掌控 > 150，每超 1 点提升全队 0.35% 异放伤害 | 核心被动：盗火 | 局外异常掌控 > 150 | 全队 `release` | `anomalyDamageBonus`（`outOfCombatStat` 公式） | `max(floor(x) - 150, 0) * 0.35%`，无上限 | 默认启用 | 同上取整口径；同步建队友条目 `promeia.core.release_damage`（外部默认掌控 `248`，提供 `+34.3%`） |
| 绝裁终结一击消耗 1 霜刑触发固定倍率异放 | 核心被动：盗火 | 命中 6 属性异常敌人 | `release` 主方案 | `fixedAnomalyMultiplier` + `coreSkillScaling` | 初始/A–F：`330/385/435/485/535/585/635%` | 默认方案 | 与 2 影 `+120%` 在方案表达式内加算 |
| 全队施加[霜寒]持续时间 +3 秒 | 额外能力：饮冰 | 队内有其他异常或支援 | `disorder`（`frozen`）与 `turbulence`（`shatter`） | `anomalyDurationBonusSeconds = 3` | 固定 +3 秒 | 默认启用 | 常规冰异常霜寒 10s→13s，不扩展星见雅 20s `frost_frozen`；同步进队友条目 |
| 强特命中施加[有罪推定]，全队异放无视 40% 防御 | 额外能力：饮冰 | 队内条件 + 强特命中（30s） | 全队 `release` | `enemyDefIgnore = 40` | 覆盖率默认 100% | 默认启用 | 同步进队友条目 `promeia.additional.drink_ice` |
| 发动强特冰异常积蓄效率 +30%（30s） | 额外能力：饮冰 | 队内条件 + 发动强特 | — | — | — | — | 未建模，记入 `unsupportedMechanics` |
| 连携技：倒悬清算重击触发固定 100% 异放 | 连携技 | 命中 6 属性异常敌人 | `release` 独立方案 | `promeia_chain_release` | 固定 100% | 手动选用 | 不消耗霜刑，不吃 2 影 `+120%` |
| 终结技：彻骨磔罚重击触发固定 250% 异放 | 终结技 | 命中 6 属性异常敌人 | `release` 独立方案 | `promeia_ultimate_release` | 固定 250% | 手动选用 | 不消耗霜刑，不吃 2 影 `+120%` |
| 全队对[有罪推定]敌人异放额外无视 20% 防御 | 影画一：理想稚嫩 | 1 影 + 有罪推定 | 全队 `release` | `enemyDefIgnore = 20` | 覆盖率默认 100% | 随影画启用 | 与额外能力合计 60% 无视防；同步进队友条目 `promeia.cinema_1.presumption_of_guilt` |
| 异常精通 +40；耗霜刑异放倍率提升 120% | 影画二：信念飘摇 | 2 影 | 面板 + `promeia_merciless_judgment_release` | `anomalyProficiency = 40`；方案 `cinemaValues` `+120%` | F 级 `635% → 755%` | 随影画启用 | 用户决定按加算 +120 个百分点，仅限绝裁异放 |
| 耗霜刑触发异放时每 15s 额外触发 200% 特殊异放 | 影画六：故事未完待续 | 6 影（15s CD） | `release` 独立方案 | `promeia_c6_extra_release`（`minimumCinemaLevel: 6`） | 固定 200% | 手动选用 | 不直接叠死进绝裁单次倍率，不吃 2 影 `+120%` |
| 属性异常、[紊乱]无视敌人 15% 全属性抗性 | 影画六：故事未完待续 | 6 影 | `attribute/turbulence/release` 与 `disorder` 两条规则 | `allResIgnore = 15` | 固定 15% | 随影画启用 | 不作用于直伤；自源/外部异放均只乘算一次（不双算） |
| 寒蚀值/霜刑/喧响回复/寒誓衔接/4 影回寒蚀 | 核心、1/4/6 影 | 战斗循环 | — | — | — | — | 纯资源与动作节奏，未建模 |

### 核心扩展（为普罗米娅补齐的通用能力）

- [effectFormula.js](../../core/effectFormula.js)：新增 `isInitialMasteryReleaseDamageRule` 与 `compileInitialMasteryReleaseDamageFormula`，并扩展 `compileMonotonicOutOfCombatFormula` 支持无上限 `max(floor(x) - threshold, 0) * rate` / `max(x - threshold, 0) * rate` 单调表达式。
- [maintenanceValidation.js](../../core/maintenanceValidation.js)、[maintenance-model.ts](../../webapp/src/components/maintenance/maintenance-model.ts)、[EffectRulesEditor.vue](../../webapp/src/components/maintenance/EffectRulesEditor.vue)：允许 `outOfCombatStat: anomalyMastery` 公式指向 `target.kind: "anomaly"` 的 `anomalyDamageBonus`（`attribute/turbulence/release`）。
- [calculator-core.js](../../core/calculator-core.js)：将 `anomalyProficiencyFlat` 纳入 `DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS`（同时通过 `BONUS_KEY_MAP` 规范 `anomalyProficiency` 键），并将 `initialMasteryReleaseDamage` 接入普通、白盒、compiled、indexed、dense、固定套装目标内核及 `exact-super-bound` 区间上界。

## 验收边界

- `floor(初始异常掌控)` 边界：`150.9` 掌控转换增益必须为 `0`，`151` 转为 `+1.5` 精通与 `+0.35%` 异放增伤，`248.64` 按 `248` 转为 `+147` 精通与 `+34.3%` 异放增伤；局内临时掌控不得改变转换结果。
- 影画与方案隔离：2 影 `+120%` 只作用于 `promeia_merciless_judgment_release`（`635% → 755%`），不得影响 `promeia_chain_release`（`100%`）、`promeia_ultimate_release`（`250%`）和 `promeia_c6_extra_release`（`200%`）；5 影及以下不可选用 6 影额外方案。
- 目标隔离：`[有罪推定]`（40%+20% 无视防）与掌控转异放增伤只命中 `release`，不命中属性碎冰、紊乱、乱流与直伤；6 影 15% 全抗无视命中属性异常、乱流、紊乱、自源异放（仅 1 次）与外部原异常异放（仅 1 次），不命中直伤；额外能力 `[霜寒]` `+3` 秒只命中 `frozen` 紊乱与 `shatter` 乱流，不扩展 `frost_frozen` 与 `burn`。
- 优化器严格性：默认单次自源异放及 10,935 组合双套装库存下，严格优化器必须报告 `releaseIntervalBoundEnabled: true`、`releaseBoundFallbackReason: null`，Top 10 ID 与分数与关闭剪枝的 `exact-legacy` 及 Node 并行完全一致，且 `scoredCombinationCount + prunedBySuperBound === estimatedCombinationCount`。

## 交付核对

- 角色条目（`data/agents.json`）：完成
- 技能表（`data/agent_skills.json`）：完成（14 招式、39 行、1–16 级）
- 专武（`data/w_engines.json`）：完成（既有 `zzz_wiki_1964` 回填 `relatedAgentId: "promeia"`）
- 队友条目（`data/combat_buffs.json`）：完成（`promeia.core.release_damage`、`promeia.additional.drink_ice`、`promeia.cinema_1.presumption_of_guilt`）
- Enka 映射（`data/enka_zzz_mapping.json`）：完成（`1541 -> promeia`，`14154 -> zzz_wiki_1964`）
- 头像与缩略图（`webapp/public/assets/agents/promeia.png` 及缩略图）：完成
- 来源快照与 fixture（`docs/sources/promeia-official-1794576043.json`、`docs/sources/promeia-nanoka-3.4.json`、`tests/fixtures/promeia-source-values.json`）：完成
- 专属测试（`tests/promeia-damage.test.js`，已接入 `package.json` `npm test` 与 `scripts/ci-test-groups.js`）：完成
- 目录基线（`tests/skill-targets.test.js`）：完成
- 角色索引与变更日志（`docs/characters/README.md`、`docs/sources/README.md`、`docs/changelog.md`、`docs/regression-contract.md`）：完成

## 未建模与待核实

- 未建模：寒蚀值/霜刑积累、异放回喧响（0.5s CD）、寒誓衔接重霜、镣锁赦罪自动闪避、30% 冰异常积蓄效率、6 影额外异放的 15 秒自动冷却调度。
- 待后续实测复核：6 影 15% 全抗无视在“队友触发普罗米娅所挂冰异常的异放”与“普罗米娅触发队友原异常的异放”两种跨角色归属下的游戏实测细节；当前实现按触发者侧 `attribute/turbulence/release` 结算一次。
