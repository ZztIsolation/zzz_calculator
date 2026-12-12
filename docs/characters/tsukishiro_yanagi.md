# 月城柳（`tsukishiro_yanagi`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1221`（电属性、异常） |
| 首页与优化器 | 可见（`hidden: false`） |
| 专武 | 时流贤者（`zzz_wiki_915`，游戏 ID `14122`；沿用既有条目效果，仅回填 `relatedAgentId`） |
| 资料来源 | 官方百科词条 `916`（修订 `1793886390`，2026-12-12）：[官方快照](../sources/yanagi-official-1793886390.json) · Nanoka `3.4`（角色 `1221`，2026-12-12）：[Nanoka 快照](../sources/yanagi-nanoka-3.4.json) · 16 级逐行 fixture [yanagi-source-values.json](../../tests/fixtures/yanagi-source-values.json) |
| 实现核对 | 2026-12-12；基准提交 `71b74559a8730b133be0f425ba9ff82037870ab0`（`feat/yanagi-modeling` 分支） |
| 验证入口 | `npm run test:yanagi-damage`；目录与映射层由 `test:skill-targets`、`test:enka-import`、`test:maintenance-validation`、`test:repository-integrity` 覆盖 |

本文件记录月城柳的来源取值边界、默认目标、效果清单与验收边界。通用极性紊乱与计算语义见[建模说明](../modeling.md)，写法约定见[角色建模手册](../character-modeling-handbook.md)。

## 来源与取值边界

- **60 级基础面板（不含核心节点）**：生命 `7788`、攻击 `797`、防御 `612`、冲击 `86`、异常精通 `114`、异常掌控 `112`、暴击率 `5%`、暴击伤害 `50%`、穿透率 `0%`、能量自动回复 `120`。核心节点 A/C/E 各 `+12` 基础异常掌控（核心 F 合计 `148`），B/D/F 各 `+25` 基础攻击力（核心 F 合计 `872`）。Nanoka `3.4` 确认 `potential: []`，无潜能觉醒。
- **核心被动 1–7 级成长（月蚀）**：官方百科词条 `916` 与 Nanoka `3.4`（`1221501..1221507`）完全一致——紊乱倍率加算 `125% / 145% / 166% / 188% / 208% / 230% / 250%`，电属性伤害加成 `10% / 11.6% / 13.3% / 15% / 16.6% / 18.3% / 20%`。
- **官方百科单格人工笔误校准**：对比官方百科 `916` 与 Nanoka `3.4` 客户端线性成长参数，44 行 × 16 级共 704 格中 694 格完全一致，以下 10 格（7 行）在百科存在明显手工录错（倒退、重复相邻级或错位数字），技能表与 fixture 采用客户端精确线性值：
  - `强化特殊技：月华流转 / 突刺攻击伤害倍率` L8：百科 `258.1%` → 客户端 `268.1%`（步长 `14.9%`）
  - `连携技：星月相随 / 伤害倍率` L16：百科 `1431%` → 客户端 `1403.1%`（步长 `54.0%`）
  - `终结技：雷影天华 / 伤害倍率` L3 / L15：百科 `1786.88%` / `3464.8%` → 客户端 `1786.8%` / `3436.8%`（步长 `137.5%`）
  - `快速支援：风华斩 / 伤害倍率` L2 / L3：百科 `102.1%` / `102.1%` → 客户端 `102.2%` / `110.8%`（步长 `8.6%`）
  - `快速支援：风华斩 / 失衡倍率` L3 / L5：百科 `88.1%` / `99.3%` → 客户端 `92.0%` / `99.8%`（步长 `3.9%`）
  - `招架支援：流光反 / 连续招架失衡倍率` L1：百科 `150.3%` → 客户端 `150.2%`（步长 `6.9%`）
  - `支援突击：飞絮刺 / 失衡倍率` L7：百科 `408.1%` → 客户端 `408.2%`（步长 `14.6%`）
- **普攻双架势录法**：按用户拍板，将「普通攻击：夜见尊神乐」按上弦、下弦拆为两个独立招式（`basic_stance_jougen` 与 `basic_stance_kagen`，各含 1–5 段伤害/失衡倍率），均标 `skillType: "basic"`、`damageElement: "electric"`，并在描述注明第 1–2 段为物理伤害。
- **专武「时流贤者」（`zzz_wiki_915`）**：按用户决定保持既有目录效果完全不动（25%–35% 紊乱伤继续按无条件常驻规则生效，不增设 ≥375 异常精通门槛），仅回填 `relatedAgentId: "tsukishiro_yanagi"` 以支持工作台推荐关联。

## 默认计算目标

按用户拍板的**6 事件极简紊乱轴**，`defaultCalculationConfig` 配置为「**1 次普通感电紊乱（`elapsedSeconds: 0`，按感电与普通紊乱的时间守恒合并代表感电跳数与普通紊乱）+ 2 次强化特殊技直伤（突刺 + 下落）+ 1 次终结技直伤 + 2 次强化特殊技极性紊乱（`elapsedSeconds: 2`，挂接 `special_lunar_eclipse.polarized_ap_bonus`）+ 1 次终结技极性紊乱（`elapsedSeconds: 2`，`polarizedRatioPct: 15`，挂接 `ultimate_raiei_tenge.polarized_ap_bonus`）**」，全部事件设为失衡状态（`stunned: true`）。该轴兼顾直伤（让 6 影 `+20% exSpecial` 增伤与混沌爵士 4 件套生效）、普通紊乱（1:1 攻击/精通底盘）与 3 次极性紊乱（精通平方项），并通过影画变体同步反映 2/6 影的额外突刺直伤次数与极性比例成长：

- **0–1 影（根配置 `0影双强特一大招极简紊乱轴`）**：强特突刺 `×2`、强特极性紊乱 `polarizedRatioPct: 15`
- **2–5 影（变体 `2影双满突刺强特一大招紊乱轴`）**：强特突刺 `×6`（2 次 × 3 段）、强特极性紊乱 `polarizedRatioPct: 50`（基础 20% + 2 次额外突刺 × 15%）
- **6 影（变体 `6影双满突刺强特一大招紊乱轴`）**：强特突刺 `×10`（2 次 × 5 段）、强特极性紊乱 `polarizedRatioPct: 80`（基础 20% + 4 次额外突刺 × 15%）

终结技「雷影天华」触发的极性紊乱在全影画固定为 `15%` 比例并随 `chain` 技能等级成长。推荐驱动盘通过 `preferredDriveDiscs` 配置（4 件套默认「混沌爵士」「谶羽之誓」，2 件套不设默认限制）。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 发动强化特殊技后，全队施加紊乱倍率 +125%–250%（15 秒） | 核心被动 / 既有队友条目 | 发动强化特殊技 | 默认全局（仅紊乱消费） | `disorderBaseMultiplierBonus` | 核心 1–7 级查表，支持覆盖率 | 自身默认启用，覆盖率 100%；队友条目沿用 `yanagi.core_disorder_multiplier_bonus` | 已支持 |
| 强化特殊技命中敌人时，自身电伤 +10%–20%（15 秒） | 核心被动 | 强化特殊技命中 | 默认全局 | `electricDmg` | 核心 1–7 级查表，支持覆盖率 | 默认启用，覆盖率 100% | 已支持 |
| 队内有其他异常或电属性角色：架势切换后普攻电异常积蓄 +45%（8 秒） | 额外能力 | 阵营/特性条件 | 异常积蓄效率 | 无对应数值字段 | 固定 45% | 默认启用（纯描述） | **未建模**，保留原文 |
| 上弦架势增益：电属性伤害 +10%（切架势后保留 8 秒） | 招式 Buff（普攻上弦） | 上弦架势或切换后 8 秒内 | 默认全局 | `electricDmg` | 固定 10%，支持覆盖率 | 默认启用，可独立勾选 | 已支持；抗打断等级未建模 |
| 下弦架势增益：穿透率 +10%（切架势后保留 8 秒） | 招式 Buff（普攻下弦） | 下弦架势或切换后 8 秒内 | 默认全局 | `penRatio` | 固定 10%，支持覆盖率 | 默认启用，可独立勾选 | 已支持；打断等级未建模 |
| 强化特殊技 / 终结技触发极性紊乱：原紊乱 15% + 额外附加 725%–4100% 异常精通 | 招式机制（通用极性紊乱扩展） | 命中处于属性异常的敌人 | `settlementType: "disorder", disorderType: "polarized"` | `polarizedRatioPct` + `additionalProficiencySkillRef`（`polarizedDisorderMultiplier`）进入基础区 `ATK × 紊乱有效倍率 × 极性比例 + AP × 附加倍率` | 随 `special` / `chain` 1–16 级成长（L1 725% / L12 3200% / L16 4100%） | 强特极性紊乱进默认目标；终结技可自定义选择 | 已支持；不清除原异常的状态循环不模拟 |
| 1 影：拥有 ≥1 层[洞悉]时异常精通 +80（15 秒） | 影画 1 | 影画 ≥ 1 | 默认全局 | `anomalyProficiency` | 固定 80，支持覆盖率 | 随影画启用 | 已支持；受击耗层 1 秒无敌未建模 |
| 2 影：强特极性紊乱比例提至 20%，每额外突刺 +15%（最多 2 次 → 50%） | 影画 2 | 影画 ≥ 2 | 强特极性紊乱事件 | `polarizedRatioPct` + 2 影默认计算变体 | 20% / 35% / 50% | 2 影默认变体采用满突刺 50% | 已支持；突刺电积蓄 +20% 与额外 10 能量未建模 |
| 3 / 5 影：五项技能等级 +2 | 影画 3 / 5 | 影画 ≥ 3 / 5 | 技能等级 | 写入 `cinemaDescriptions` | 各 +2 | 手动输入最终等级 | 按仓库约定不重复加级 |
| 4 影：对处于[识破]的敌人攻击时穿透率 +16%（15 秒） | 影画 4 / 既有队友条目 | 影画 ≥ 4 | 默认全局 | `penRatio` | 固定 16%，支持覆盖率 | 随影画启用；队友条目沿用 `yanagi.cinema_4.insight_pen_ratio` | 已支持 |
| 6 影：森罗万象持续 30 秒，期间强化特殊技增伤 +20%；2 影额外突刺上限提至 4 次（→ 80%） | 影画 6 | 影画 ≥ 6 | `skillTag: "exSpecial"` + 6 影默认计算变体 | `dmgBonus`（限 `exSpecial`）+ `polarizedRatioPct: 80` | +20%；最高 80% | 随影画启用；6 影默认变体采用 80% | 已支持；前 4 次额外突刺能耗减半未建模 |

## 验收边界

- 核心技 `none` 至 `F` 七档：基础攻击 `797..872`、异常掌控 `112..148`、核心紊乱倍率加算 `125%..250%`、核心电伤 `10%..20%`。
- 上弦（`+10% electricDmg`）与下弦（`+10% penRatio`）两个 `skillBuffs` 可独立开关，不相互覆盖。
- 极性紊乱独立公式验证：`(ATK × (原紊乱基础倍率 + 紊乱倍率加算) × 极性比例 + AP × 技能等级附加倍率) × 增伤 × 防御 × 抗性 × 失衡 × (AP / 100) × 等级 × 紊乱增伤 × 异化 × 事件比例`，白盒输出「极性紊乱附加伤害」与「极性紊乱基础伤害」且与终值完全一致；省略 `polarizedRatioPct` 与附加倍率行的旧极性紊乱事件保持 25% 与 0 附加（兼容南宫羽）。
- 6 影 `+20% dmgBonus` 仅命中带 `exSpecial` 标签的强化特殊技，不命中普通特殊技、普攻、终结技或极性紊乱，且在 6 影默认 6 事件轴中通过强化特殊技突刺/下落直伤真实生效；`defaultCalculationConfig` 在 0/1/2/5/6 影依次解析为突刺 `×2 / ×2 / ×6 / ×6 / ×10` 与强特极性比例 `15% / 15% / 50% / 50% / 80%`。
- 感电、极性紊乱（0/6 影）与 6 事件默认紊乱轴（0/2/6 影）在全部 8 条计算路径（`prepared`、`legacy`、`compiled`、`indexed`、`dense`、`fixed`、`objectiveScalar`、`combinedScalar`）完全一致；小规模穷举 Top 10、浏览器内核运行时、Node Worker 并行与 10935 双套装 `exact-super-bound` 严格剪枝与 `exact-legacy` 完全一致。

## 交付核对

- 角色条目：完成（`data/agents.json`，`hidden: false`）
- 技能表：完成（`data/agent_skills.json`，11 个招式 / 44 行 / 1–16 级）
- 专武：完成（沿用 `data/w_engines.json` 既有 `zzz_wiki_915` 效果，仅回填 `relatedAgentId: "tsukishiro_yanagi"`）
- 队友条目：完成（保留 `data/combat_buffs.json` 既有 `tsukishiro_yanagi` 及两个既有 Buff ID 不改名）
- Enka 映射：完成（`core/enka-import/aliases.js` 登记 `1221 -> tsukishiro_yanagi`，经 `update-enka-metadata.js` 生成 `data/enka_zzz_mapping.json`）
- 头像与缩略图：完成（复用既有 `/assets/agents/tsukishiro_yanagi.png` 与缩略图）
- 来源快照：完成（`yanagi-official-1793886390.json`、`yanagi-nanoka-3.4.json` 及 `tests/fixtures/yanagi-source-values.json`，已登记索引）
- 专属测试：完成（`npm run test:yanagi-damage`，已接入 `package.json` 与 `scripts/ci-test-groups.js`；同步补齐 `CalculationConfigModal.test.ts` 前端预览与编辑回归）
- 目录基线：完成（`tests/skill-targets.test.js`、`tests/enka-import.test.js`）
- 角色索引与变更日志：完成（`docs/characters/README.md`、`docs/sources/README.md`、`docs/modeling.md`、`docs/changelog.md`）

## 未建模与待核实

- **未建模**：额外能力普攻电属性异常积蓄 +45%、1 影受击消耗[洞悉]获得 1 秒无敌、2 影突刺电属性异常积蓄 +20% 与每次额外突刺消耗 10 点能量、6 影前 4 次额外突刺能耗减半、架势切换时序/8 秒续杯与森罗万象接普攻第三段、普攻第 1–2 段物理伤害拆分、专武「时流贤者」`≥375` 异常精通门槛（按用户决定保持既有无条件规则不动）。
- **后续复用**：本次引入的通用极性紊乱扩展（`polarizedRatioPct`、`additionalProficiencySkillRef` / `additionalProficiencyMultiplierPct` 及 `polarizedDisorderMultiplier` 技能行类型）可直接复用于 3.4 卡芙卡等具备“自定义比例 + 精通附加”极性紊乱机制的角色。
