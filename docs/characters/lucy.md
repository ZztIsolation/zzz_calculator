# 露西（`lucy`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1151`（火属性、支援） |
| 首页与优化器 | 可见（`hidden: false`） |
| 专武 | 好斗的阿炮（`zzz_wiki_486`，游戏 ID `13115`；已设 `relatedAgentId: "lucy"`） |
| 资料来源 | 官方百科词条 `493`（修订 `1793770554`，2026-12-19）：[角色官方快照](../sources/lucy-official-1793770554.json) · 专武词条 `486`（修订 `1737351201`）：[专武官方快照](../sources/lucy-official-weapon-1737351201.json) · Nanoka `3.4` 正式服（角色 `1151`，2026-12-19）：[角色快照](../sources/lucy-nanoka-3.4.json)（音擎 `13115` 的 Nanoka 数据未单独归档） · 16 级逐行核对表 [lucy-source-values.json](../../tests/fixtures/lucy-source-values.json) |
| 实现核对 | 2026-12-19；基准提交 `8fe15eab308e8d93cffe540e86a7724cd4d7002b` 之上的 `feat/supports-batch1-nicole-soukaku-lucy` 工作区（未提交） |
| 验证入口 | `npm run test:lucy-damage`（已加入 `package.json` 与 `scripts/ci-test-groups.js`）；队友条目公式见 `test:teammate-team-effects`；目录与导入层由 `test:skill-targets`、`test:enka-import`、`test:game-id-mapping`、`test:maintenance-validation`、`test:repository-integrity` 覆盖 |

本文件覆盖露西（露西亚娜·德·蒙特夫）升级为可选主控后的技能倍率、自身与队友 `[加油！]` 机制、影画取舍、默认计算目标与未建模边界。通用计算语义见[建模说明](../modeling.md)，交付清单见[角色建模手册](../character-modeling-handbook.md)。

## 来源与取值边界

- **来源哈希**（记录于 `data/agents.json` 的 `verification`）：官方百科 `493` SHA-256 `3da7dd2d3d9a917b5b73cb858287247220bc57b6fd2c26bb101b2441763c5ad0`；Nanoka `3.4`（`character/1151.json`）SHA-256 `e190a637fb802fdc0a90e7cac9879b4c2ffb6f48df3b57eb1e10c45fe3a751d6`。
- **60 级基础面板（不含核心节点）**：生命 `8025`、攻击 `583`、防御 `612`（Nanoka 向下取整公式计算，与官方百科词条 `493`「满级数据」行 `8025 / 583 / 612` 一致）、冲击力 `86`、暴击率 `5%`、暴击伤害 `50%`、异常精通 `93`、异常掌控 `94`、穿透率 `0%`、基础能量自动回复 `1.2` 点/秒（数据存 `120`）。
- **核心节点 A–F 增量**：A/C/E 各 `+0.12` 点/秒**基础**能量自动回复（Nanoka 属性 `30501`「基础能量自动回复」；数据写法 `{ "stat": "energyRegenBase", "value": 0.12, "mode": "flat", "target": "base" }`），核心 F 基础值 `1.56` 点/秒，能量回复百分比乘在基础值上：面板 = `(1.2 + 0.12 × 已达到的 A/C/E 节点数) × (1 + 能量回复%)`。专武好斗的阿炮高级属性为能量回复 `+50%`，核心 F 无盘时为 `1.56 × 1.5 = 2.34`；换无回能属性的音擎、只加 6 号位 `60%` 时为 `1.56 × 1.6 = 2.496`。B/D/F 各 `+25` 基础攻击力（核心 F 为 `658`）。
- **普攻物理/火分段拆分**：Nanoka `3.4` 中 `普通攻击：淑女的球棍` 各行 `attribute_infliction` 明确区分属性：一段（`1151001`）、二段（`1151002`）、三段派生（`1151003`）均为 `0`（物理）；三段（`1151004` = `13401`）、四段（`1151005` = `18625`）均为火属性。因此按朱鸢先例拆为两条 `skillType: "basic"` 招式：
  - `basic_ladys_home_run_physical`（`damageElement: "physical"`）：含 `hit_1`、`hit_2`、`hit_3_derived` 及对应 `daze_1`、`daze_2`、`daze_3_derived`；`__generated_hit_total` 跳过派生行，仅累加一段 + 二段。
  - `basic_ladys_home_run_fire`（`damageElement: "fire"`）：连续行 ID `hit_1`（三段火）、`hit_2`（四段火）及 `daze_1`、`daze_2`，保留中文原段号标签。
- **跨来源比对（656 格）**：`607` 格精确一致，`11` 格疑似官方百科笔误/实质差异，`38` 格为官方百科分段乘法展示（如 `164.1%*3`）导致的一位小数截断/舍入差异。全部按 Nanoka 客户端精确线性参数录入，差异逐格登记在 [lucy-source-values.json](../../tests/fixtures/lucy-source-values.json)。典型实质差异：
  - `basic_ladys_home_run_physical.hit_1` L1：百科 `55.6%` vs Nanoka `56.6%`
  - `basic_ladys_home_run_physical.hit_3_derived` L16：百科 `504%` vs Nanoka `501%`
  - `dodge_fearless_boar_rush.damage` L12：百科 `159.6%` vs Nanoka `157.6%`
  - `dodge_counter_returning_fangs.damage` L10：百科 `586%` vs Nanoka `560%`
  - `ultimate_walk_off_home_run.daze` L16：百科 `159.3%*3 = 477.9%` vs Nanoka `477%`
- **`[加油！]` 数值**：Nanoka 原文为 `露西 {CAL:13+AvatarSkillLevel(1)*0.8,1,2}% 初始攻击力 + {CAL:40+AvatarSkillLevel(1)*4,1,2}` 点，最高 `600` 点；官方百科特殊技技能表「加油！」行逐级列出 1–16 级数值（1 级 `13.8% + 44`、12 级 `22.6% + 88`、16 级 `25.8% + 104`），与 Nanoka 通式一致。代表等级吃满 `600` 所需初始攻击力：
  - 1 级：`4030`
  - 12 级：`2266`（`2265` 得 `599.89`，`2266` 得 `600.116`）
  - 16 级：`1923`（`1922` 得 `599.876`，`1923` 得 `600.134`）
- **潜能影像**：Nanoka `3.4` 中 `potential` 为空数组，露西暂无潜能影像。

## 默认计算目标

- **单大招选择**：默认仅设置 1 次 `终结技：再见全垒打！`（`ultimate_walk_off_home_run`，`rowId: "damage"`，`stunned: true`，`critMode: "expected"`，`mode: "single"`，不编完整循环，不预设队友）。
  - **选择理由**：露西是支援角色，用户约定主控默认只放一个代表性大招。相比 `强化特殊技：全垒打！`（12 级高飞球 `1073.2%` / 平直球 `1017.7%`，存在两套倍率分支），终结技 12 级倍率 `3437.9%` 且只有唯一 `damage` 行，最能代表她单次爆发峰值。玩家可在工作台把事件改为 `ex_special_home_run`（`pop_fly` 或 `line_drive`）。
- **默认开关**：自身 `[加油！]`（`agent:lucy.skill.cheer_on`）默认勾选、覆盖率 `1`；它读取露西自己的局外攻击力，按 16 级参数自动计算，不需要手填。核心 F、专武精 1、无盘时局外攻击力 `658 + 624 = 1282`，`[加油！]` 为 `1282 × 25.8% + 104 = 434.756`，局内攻击力 `1716.756`。
- **推荐驱动盘**：
  - 推荐套装按支援取向配置：`moonlight_lullaby`（月光骑士颂）、`zzz_wiki_1001`（静听嘉音，注意 `astral_voice` 为「流光咏叹」，勿混淆）、`swing_jazz`（摇摆爵士）。
  - 主词条：4 号 `atkPct / critRate / critDmg`，5 号 `atkPct / fireDmg / penRatio`，6 号 `energyRegen / atkPct`；重要副词条 `atkPct / critRate / critDmg / atkFlat`；重要面板属性 `atk / energyRegen / critRate / critDmg`。
  - 由于自身 `[加油！]` 已随局外攻击力自动变化，优化器以露西自身伤害为目标时会自动计入攻击力对 `[加油！]` 的收益，不必为此设门槛；若想保证给队友的 `[加油！]` 吃满，可在“局外面板最低值”填攻击力 `1923`（按 16 级参数）。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 召唤三只亲卫队小猪并继承露西攻击力、冲击力、异常精通；`[加油！]` 对小猪增益放大至 `140%..200%` 并提升攻击频率 | 核心被动：赤鬣亲卫队 | 发动特殊技或强化特殊技 | 亲卫队小猪 | 无本体直接乘区 | 1–7 档：`140/150/160/170/180/190/200%` | 已登记 `corePassiveScaling.guardBoarCheerOnMultiplierPct`，`effects: []` | **未建模，且不得加到露西本体**：当前无召唤物独立面板与攻频模拟 |
| 队伍存在同属性/同阵营或命破角色时，亲卫队小猪继承露西暴击率与暴击伤害 | 额外能力：击「球」准备！ | 同属性/同阵营/命破队友 | 亲卫队小猪 | 无本体直接乘区 | — | `effects: []` | 未建模：仅作用于召唤物 |
| `[加油！]` 状态下友方单位攻击力提升 `(13% + 0.8% × 等级) × 初始攻击力 + (40 + 4 × 等级)`，上限 `600` | 强化特殊技：自身 `skillBuffs.cheer_on` / 队友 `lucy.ex_special_cheer_on` | 强化特殊技小猪爆炸 | 自身 / 队友（默认目标） | 自身：`formula`，`source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue" }`，`clamp(x * 0.258 + 104, 0, 600)` → `atkFlat`；队友：同一表达式，`x` 为手填露西初始攻击力（默认 `1923`） | 固定按 16 级参数；吃满需初始攻击力 `1923` | 自身默认勾选、覆盖率 `1`；队友默认 `x = 1923`（即 `+600`） | 自身随局外攻击力自动变化；不随所选特殊技等级变化（见“待核实”）；队友条目已加 `excludedAgentIds: ["lucy"]`，露西主控不会再叠加队友的 `+600` |
| 亲卫队小猪发动回旋挥击时回复露西 `2` 点能量（每只独立 `15s` 冷却） | 1 影：队形操练中 | 触发回旋挥击 | 露西能量 | 资源回复 | `2` 能量 / `15s` | `modeled: false` | 未建模 |
| 发动连携技或终结技时施加 `10s` `[加油！]` | 2 影：小猪大队长 | 连携技/终结技 | 全队/小猪 | 状态覆盖窗口 | `10s` | `modeled: false` | 未建模（`[加油！]` 默认覆盖率已为 `1`） |
| 全部常规技能等级 +2 | 3 影 / 5 影 | 影画解锁 | 技能等级 | 等级 +2 | +2 / +2 | `modeled: false` | 由工作台技能等级选择承接（`[加油！]` 数值不跟随，见“待核实”） |
| 处于 `[加油！]` 状态下的友方单位暴击伤害额外提升 `10%` | 4 影：无规则球赛 | 影画 4 且处于 `[加油！]` | 自身 / 队友 | `critDmg`（`flat: 10`） | 固定 `10%` | 自身 `cinemaBuffs` 不设 `defaultChecked: true`，按影画等级解锁 | 已支持；队友条目 `lucy.cinema_4.cheer_on_crit_dmg` 已加 `excludedAgentIds: ["lucy"]`，露西主控同时勾选两者只计一次，其他主控照常获得 |
| `[加油！]` 下队友强化特殊技命中触发小猪落地爆炸，造成 `300%` 小猪攻击力火伤 + 延长 `[加油！]` `5s`（最多 3 次至 `30s`）+ 触发一次回旋挥击 | 6 影：獠牙堪烈火 | 影画 6 且队友强化特殊技命中 | 独立 `cinema` 招式 | `skillMultiplier: 300%`（火伤） | 固定 `300%` | `minimumCinemaLevel: 6`，不在默认单大招内 | **部分建模**：仅录入独立招式 `cinema_6_fiery_tusks_explosion`，按露西本体面板结算（不含小猪 `140%–200%` `[加油！]` 放大）；延长与回旋挥击联动未建模 |
| 专武「好斗的阿炮」：全队攻击力提升（叠层） | 专武（`zzz_wiki_486`） | 友方命中敌人 | 全队 | 专武 `teamBuff`（已存在） | R1–R5 按仓库现有数据 | `selfBuff: null`；默认计算未勾选 `wEngine:zzz_wiki_486.team` | 沿用既有条目，未改动 |

## 验收边界

- **目录与校验**：`agents`、`agentSkills`、`w-engines` 条目通过 `validateMaintenanceItem` 及清洗往返；`images.portrait` 指向 `/assets/agents/lucy-473f19b2.webp`，不设 `images.icon`；队友分组头像等于主控头像，两条队友效果的 `excludedAgentIds` 均为 `["lucy"]`。
- **来源逐格核对**：全部 `14` 招式 / `43` 行 / `1–16` 级（6 影独立招式 `1` 级）与 fixture 一致；物理普攻 `__generated_hit_total` 只累加 `hit_1 + hit_2`，火普攻累加三段 + 四段。
- **核心 A–F**：`none..F` 局外攻击力 `583 + 624 → 658 + 624`；局内攻击力 = 局外 + `局外 × 25.8% + 104`（不误加小猪的 `140%..200%` 放大）；能量回复无百分比来源时 `1.2 → 1.56`，带专武时乘 `1.5`。
- **自身 `[加油！]` 阈值**：通过 2 号位固定攻击力调整局外攻击力——`1282 → +434.756`、`1922 → +599.876`（严格低于 `600`）、`1923 → +600`、`3000 → +600`。
- **队友 `[加油！]`**：柏妮思主控勾选 `lucy.ex_special_cheer_on` 默认得 `+600`，手填 `x = 1000` 得 `+362`；露西主控同时勾选自身与队友 `[加油！]` 时只加自身的 `+434.756`。
- **4 影**：露西主控同时勾选 `agent:lucy.cinema.4` 与 `lucy.cinema_4.cheer_on_crit_dmg` 时暴击伤害只加 `10%`（`50% → 60%`）；柏妮思勾选队友 4 影得 `+10%`。
- **6 影**：`cinema_6_fiery_tusks_explosion` 在 `cinemaLevel < 6` 时于普通计算、白盒、`prepared`、`compiled`、`indexed`、自定义面板均为 `0`；`cinemaLevel === 6` 时等于 `1716.756 × 3.0 × (1 + 0.05 × 0.6) × 794 / (794 + 952.8) × 1.5`。
- **默认大招独立手算**：核心 F、无盘、专武精 1、默认 `[加油！]`、失衡 `150%`、防御 `952.8`、等级系数 `794`、火抗 `-20%` 时，终结技 = `1716.756 × 34.379 × 1.025 × 794 / (794 + 952.8) × 1.2 × 1.5`。
- **评分路径与优化器**：普通计算、白盒、`prepared`、`legacy`、`compiled`、`indexed` 一致；自身 `[加油！]` 是“局外攻击力 → `atkFlat`”公式，但写法不在 dense 内核可编译的几种单调公式之列，`dense` 编译返回 `null`，优化器回退到 `compiled` 评分（正确性不变，用不到 dense 加速），测试断言这一回退；严格穷举 Top 10 与同步、浏览器运行时、Node Worker 并行结果一致。

## 交付核对

- 角色条目（`data/agents.json`）：完成。
- 技能表（`data/agent_skills.json`）：完成。
- 专武（`data/w_engines.json`）：完成，`zzz_wiki_486` 已设 `relatedAgentId: "lucy"`。
- 队友条目（`data/combat_buffs.json`）：完成，`lucy.ex_special_cheer_on` 改为公式（手填初始攻击力，默认 `1923`）；两条队友效果均加 `excludedAgentIds: ["lucy"]`；头像同步为主控头像。
- Enka 映射（`data/enka_zzz_mapping.json`）：完成，`1151 -> lucy`。
- 头像与缩略图：完成，`webapp/public/assets/agents/lucy-473f19b2.webp` 及缩略图已生成并登记，`images.source` 为官方频道头像 URL。
- 来源快照与 fixture：完成，角色与专武官方快照、角色 Nanoka 快照已归档到 `docs/sources/` 并登记[来源索引](../sources/README.md)；fixture 为 [lucy-source-values.json](../../tests/fixtures/lucy-source-values.json)。
- 专属测试：完成，`tests/lucy-damage.test.js` 以 `test:lucy-damage` 加入 `package.json`（含 `npm test`）与 `scripts/ci-test-groups.js`；队友公式测试在 `tests/teammate-team-effects.test.js`。
- 目录基线：完成，`tests/skill-targets.test.js` 计数已更新。
- 角色索引与变更日志：完成，见[角色索引](README.md)与[变更日志](../changelog.md)。

## 未建模与待核实

### 未建模

- 亲卫队小猪独立面板与召唤物伤害（含核心被动 `140%..200%` `[加油！]` 放大、额外能力暴击继承、攻击频率提升）。
- 1 影回旋挥击回能（`2` 点 / `15s` 每只独立冷却）；终结技全队回能 `10` 点 / 下一名入场额外 `20` 点。
- 2 影连携/终结技施加 `10s` `[加油！]` 的状态机与覆盖率推导。
- 6 影 `[加油！]` 延长（最多 3 次至 `30s`）、额外回旋挥击，以及小猪面板与露西本体的差异。
- `[加油！]` 跟随技能等级：计算核心没有“按所选技能等级取参数”的数据来源，自身与队友 `[加油！]` 都固定用 16 级参数（`25.8% + 104`），工作台选的特殊技等级不影响它。

### 待核实

1. **`[加油！]` 用 16 级参数是否符合玩家实际等级**：0–2 影、特殊技 12 级的露西，游戏内应为 `22.6% × 初始攻击力 + 88`（吃满需 `2266`），当前按 16 级计算会偏高。
   - 核对方法：实机看露西特殊技等级与 `[加油！]` 生效后队员面板攻击力增量。
   - 影响：以局外攻击力 `1282` 为例，16 级 `+434.8`、12 级 `+377.7`，相差约 `57` 点攻击力；局外攻击力达到 `2266` 以上时两者都封顶 `600`，没有差别；在 `1923–2266` 之间 16 级已封顶而 12 级未封顶。
2. **`[加油！]` 的“初始攻击力”取局外面板**：按项目惯例（与苍角核心被动一致）取局外取整后的攻击力，不含局内百分比加成。核对方法：实机在带局内攻击力百分比增益（如专武叠层）时观察 `[加油！]` 增量是否变化。若实际读取局内攻击力，攻击力百分比增益越多，`[加油！]` 会比当前略高（不超过上限 `600`）。
