# 卢西娅（`lucia_elowen`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1451`（以太属性、支援） |
| 首页与优化器 | 可见（`hidden: false`） |
| 专武 | 铸梦炉歌（`zzz_wiki_1611`，游戏 ID `14145`；沿用既有条目效果，已设 `relatedAgentId: "lucia_elowen"`） |
| 资料来源 | 官方百科词条 `1533`（修订 `1792244631`，2026-12-19）：[角色官方快照](../sources/lucia-elowen-official-1792244631.json) · 专武词条 `1611`（修订 `1795614304`）：[专武官方快照](../sources/lucia-elowen-official-weapon-1795614304.json) · Nanoka `3.4` 正式服（角色 `1451`，2026-12-19）：[角色快照](../sources/lucia-elowen-nanoka-3.4.json) · 16 级逐行核对表 [lucia-elowen-source-values.json](../../tests/fixtures/lucia-elowen-source-values.json)（其中 `weaponNanokaSha256` 来自核对期抓取的专武原始响应，未随仓库归档） |
| 实现核对 | 2026-12-19 |
| 验证入口 | `npm run test:lucia-elowen-damage`（已加入 `package.json` 与 `scripts/ci-test-groups.js`）；目录、映射与队友一致性由 `test:skill-targets`、`test:enka-import`、`test:game-id-mapping`、`test:teammate-team-effects`、`test:maintenance-validation`、`test:repository-integrity` 覆盖 |

本文件记录卢西娅从仅队友升级为可选主控后的来源取值边界、默认组合计算目标、支援配装推荐与优化器生命值门槛、效果清单、与既有队友条目的共存约束及验收边界。通用直伤与优化器规则见[建模说明](../modeling.md)与[长期回归契约](../regression-contract.md)。

## 来源与取值边界

- **60 级基础面板（不含核心节点）**：按 Nanoka `3.4`（`1451`）向下取整公式计算——生命 `8477`、攻击 `683`、防御 `594`（与官方百科词条 `1533` 一致；防御力按向下取整得 `594`，四舍五入为 `595`）；冲击 `83`、异常精通 `95`、异常掌控 `96`、暴击率 `5%`、暴击伤害 `50%`、穿透率 `0%`、基础能量自动回复 `1.2` 点/秒（数据存 `120`）。Nanoka `3.4` 确认 `potential: []`，无潜能觉醒。阵营采用 `怪啖屋`，攻击类型 `blunt`（打击）。
- **核心节点 A–F 增量**：`extra_level["1".."6"]` 为累计值，差分后录入：
  - A/C/E 各 **`+0.12` 点/秒基础能量自动回复**（Nanoka 属性 `30501`，累计 `0.12 / 0.24 / 0.36`；数据写法 `{ "stat": "energyRegenBase", "value": 0.12, "mode": "flat", "target": "base" }`），核心 F 裸基础回复为 `1.56` 点/秒；所有回能百分比来源均乘以完整基础值。例如核心 F 装月光骑士颂 2 件（`+20%`）为 `1.56 × 1.2 = 1.872`，再加 6 号位回能（`+60%`）为 `1.56 × 1.8 = 2.808`；装聚宝箱（`+50%`）无盘为 `1.56 × 1.5 = 2.34`。
  - B/D/F 各 `+25` 基础攻击力（累计 `+75`，核心 F 基础攻击力 `758`；装铸梦炉歌 `713` 时局外攻击力 `1471`）。
- **核心被动 1–7 级成长（迷途夜颂）**：Nanoka 客户端与官方百科一致——`[巡梦童谣]` 全队造成伤害提升 `10% / 11.7% / 13.3% / 15% / 16.7% / 18.3% / 20%`（字段 `dreamSongDmgBonusPct`）。
- **局外生命值手算参考**：无生命%音擎与驱动盘时为 `8477`；装铸梦炉歌（`+30%`）无盘为 `ceil(8477 × 1.30) = 11021`；再加云岿如我 2 件（`+10%`）与 4/5/6 号位生命%（`+90%`）为 `ceil(8477 × 2.30) = 19498`。
- **追加攻击独立拆招**：原技能表中 `普通攻击：星轨连击`、`快速支援：迷雾重击`、`特殊技：死神协奏曲·风暴` 三招内各自内嵌了同一条 `追加攻击` 倍率行（1–16 级 `550%..1300%`，12 级 `1100%`，失衡倍率 `0%`）。为精确标记 `skillTags: ["followUp"]` 而不污染普攻/`[随想]`/`[合唱]` 本身，将其拆分为 3 条独立招式（全表共 **13 个招式 / 46 行**，与原始数据行数完全一致）：
  - `basic_starlight_combo_follow_up`（`追加攻击：星轨连击`，`skillType: "basic"`，`skillTags: ["followUp"]`）；
  - `assist_quick_mist_heavy_strike_follow_up`（`追加攻击：迷雾重击`，`skillType: "assist"`，`skillTags: ["followUp"]`）；
  - `special_reaper_concerto_storm_follow_up`（`追加攻击：死神协奏曲·风暴`，`skillType: "special"`，`skillTags: ["followUp"]`）。
  - 同时，原招式内的 `随想`/`合唱` 行分别重命名为语义化 ID `capriccio` / `chorus` / `daze_capriccio` / `daze_chorus`，确保 `basic_starlight_combo` 的自动汇总行 `__generated_hit_total` 仅汇总 `hit_1..hit_4`（12 级 `466.6%`）。
- **占位符清理**：客户端原文中 `{CAL:...}` 公式占位符已改写为可读范围文本——`强化特殊技：死神协奏曲·破晓` 改为 `5.2~8.2（12级为7.4）`、`636~996（12级为900）`、`37%~82%（12级为70%）`；`终结技：进击，大铠甲！` 改为 `1.05%~1.8%（12级为1.6%）`。
- **跨来源 448 格差异校准**：对比官方百科词条 `1533`（修订 `1792244631`）与 Nanoka `3.4` 客户端线性参数，共比对 `448` 格，`445` 格精确一致，`0` 格舍入截断差异，技能表与 fixture 均采用客户端精确值，校准以下 `3` 格官方百科实质差异/笔误：
  - `强化特殊技：死神协奏曲·破晓 / 伤害倍率`（`ex_special_reaper_concerto_daybreak` / `damage`）L4：百科 `812.3%` → 客户端 `812.4%`；
  - `连携技：璀色剧场 / 失衡倍率`（`chain_iridescent_theater` / `daze`）L4：百科 `202%` → 客户端 `202.1%`；
  - `终结技：进击，大铠甲！ / 突进单次撞击失衡倍率`（`ultimate_advance_big_armor` / `daze_dash_hit`）L10：百科 `101.1%` → 客户端 `101.2%`。
  - **招式标题差异**：Nanoka「闪避反击：星尘回响」「快速支援：迷雾重击」「特殊技：死神协奏曲·风暴」对应官方百科带「随想」后缀标题（且百科将“星尘回响”排印为“星辰回响”），采用客户端标题。仅 Nanoka 存在 `普通攻击：星轨连击 / 追加攻击失衡倍率`（全 `0`）。
- **推荐驱动盘与主词条**：Nanoka `fairy_recommend` 推荐 4 件套 `moonlight_lullaby`（月光骑士颂，`33400`，2 件回能 `+20%`、4 件支援全队增伤 `18%`）+ 2 件套 `yunkui_tales`（云岿如我，`33100`，生命 `+10%`），备选 `swing_jazz`（摇摆爵士，`31600`，2 件回能 `+20%`、4 件全队增伤 `15%`）。`preferredDriveDiscs.defaultSetIds` 录入 `["moonlight_lullaby"]`（仅月光骑士颂），不强行限定额外 2 件套。4、5、6 号位主词条默认不限；重要副词条 `hpPct / hpFlat / critRate / critDmg / atkPct`；重要面板属性 `hp / energyRegen / critRate / critDmg`。
- **专武核对（铸梦炉歌 `zzz_wiki_1611`）**：与 Nanoka `14145` 及官方百科 `1611`（修订 `1795614304`）逐项核对一致：60 级基础攻击 `713`、高级属性生命值 `+30%`；`teamBuff` 为全队增伤 `25%/28.8%/32.5%/36.3%/40%` 与局外生命值上限提升 `15%/17.3%/19.5%/21.8%/24%`（`basis: "outOfCombatHp"`，45 秒，开启或延长以太帷幕触发），作用目标无误。固定能量回复 `+0.4/0.46/0.52/0.58/0.64` 点/秒未建模。

## 默认计算目标

**0影三次破晓＋失衡终结技**。0–6 影共用。失衡前发动三次「死神协奏曲·破晓」，失衡后发动一次「进击，大铠甲！」。12 级破晓每次 1277.2%，突进撞击按一次 186.5% 计，终结打击为 3805.7%。终结技两段各自使用敌人的失衡易伤，破晓不享受该加成。

默认开启「合唱末击生命附伤」。每次破晓和终结打击各算一次，合计四次。12 级每次附加局内最大生命值的 70%，倍率跟随特殊技等级。突进撞击仍可受二影和六影加成，生命附伤只给终结打击。采用[直伤附加公式](../modeling.md#直伤的生命附加伤害)，乘区仍需游戏内对照。

- **默认开关与前提假设**：
  - 核心被动（`[以太帷幕·涌泉]` `+5%` 局外生命 + `[巡梦童谣]` 核心 F `+20%` 增伤）、额外能力（`长夜诗篇`，假设队内存在命破或击破角色且已施加 `[破暗]`，`+30%` 暴伤）、技能 Buff `破暗（12级）`、生命附伤 Buff `agent:lucia_elowen.skill.chorus_hp_final_hit`（`defaultChecked: true`，独立开关）与专武铸梦炉歌 `teamBuff` 默认启用、覆盖率 `100%`。
  - 影画 Buff（1/2/6 影）均不设置 `defaultChecked: true`，仅在对应影画生效；2 影与 6 影的 `[合唱]` 增益对破晓与终结技两段（含 `dash_hit`）均为已建模的定向命中。

### 优化器用法

- **默认优化模式为 `属性优先`**：局外生命 `≥ 24,000`（关联 `darkbreaker`）→ 局外能量自动回复最高 → 自身伤害最高；`importantPanelStats` 高亮 `["hp", "energyRegen", "critRate", "critDmg"]`。
- **卡满团队 `[破暗]` 贯穿力增益的门槛**：默认规则会在吃满 12 级 `[破暗]` **`+900`** 点贯穿力的前提下，先拉高局外能量自动回复，再最大化卢西娅自身伤害（注意装铸梦炉歌 + 云岿 2 件 + 4/5/6 号位生命% 主词条时局外生命为 `19498`，加 1 号位 `2200` 固定生命后为 `21698`，仍需副词条补足约 `2302` 点生命值才能达到 `24000`）。如需纯按输出排序，可手动切回 `伤害优先` 模式，或配合“局外面板最低值”填生命值 **`24000`**（`minimums.hp: 24000`）。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `[以太帷幕·涌泉]` 生效期间全队最大生命值 `+5%`（40 秒） | 核心被动：迷途夜颂 | 进入 `[梦境]` 开启帷幕 | 自身全局面板 | `fixed` `hpPct = 5`（`basis: "outOfCombatHp"`） | 固定 `5%`，支持覆盖率 | 默认启用，覆盖率 `100%` | 已支持；梦境值与帷幕时间轴未建模 |
| 发动招式升级或 `[追加攻击]` 时全队造成伤害 `+10%..20%`（12 秒） | 核心被动：迷途夜颂 | `[巡梦童谣]` 生效期间 | 自身全局面板 | `fixed` `dmgBonus`（`valueSource: corePassiveScaling`, `dreamSongDmgBonusPct`） | 核心 1–7 级 `10%..20%`，支持覆盖率 | 默认启用，覆盖率 `100%` | 已支持；队友部分由 `lucia_elowen.core_dream_song` 承接 |
| 队伍存在 `[命破]` 或 `[击破]` 角色且施加 `[破暗]` 时，暴伤 `+30%` | 额外能力：长夜诗篇 | 命破/击破队友 + `[破暗]` | 自身全局面板 | `fixed` `critDmg = 30` | 固定 `30%`，支持覆盖率 | 默认启用，覆盖率 `100%` | 已支持；队友部分由 `lucia_elowen.additional_long_night_crit_dmg` 承接 |
| `[合唱]` 施加 `[破暗]`，持续 20 秒 | 强化特殊技：死神协奏曲·破晓 | 发动任意 `[合唱]` | 命破角色的贯穿力 | `clamp(12 + floor(初始最大生命值 / 200) × rate, 12, cap)` | 12/14/16 级每档 `7.4/7.8/8.2`，上限 `900/948/996`，均在 `24000` 生命时达到 | 默认勾选，覆盖率 `100%` | 主控按实际特殊技等级解析，结果记录在 `resolvedStats`，不改变卢西娅自身的贯穿力面板或直伤。队友按影画取档 |
| `[巡梦童谣]` 额外无视敌人 `18%` 全属性伤害抗性与喧响值获取效率 `+5%`；招式升级获 `[回音]`（上限 4 层）延续 `[巡梦童谣]` | 影画一：秘密朋友 | 影画 ≥ 1 且 `[巡梦童谣]` 生效 | 自身全局面板 | `fixed` `allResIgnore = 18` | 固定 `18%`，支持覆盖率 | 随影画启用，覆盖率 `100%` | 全抗无视已支持；喧响值效率 `+5%` 与 `[回音]` 续杯未建模；队友部分由 `lucia_elowen.cinema_1_dream_song_res_ignore` 承接 |
| 处于 `[以太帷幕·涌泉]` 内时 `[合唱]` 造成伤害 `+15%` | 影画二：魔术大师 | 影画 ≥ 2 且处于涌泉帷幕 | 精确指定 11 个 `[合唱]` 目标 | `fixed` `dmgBonus = 15` | 固定 `15%`，支持覆盖率 | 随影画启用，覆盖率 `100%` | 已支持，严格排除非 `[合唱]` 普攻/`[随想]`/冲刺/招架 |
| 拥有 `[破暗]` 且处于 `[以太帷幕·涌泉]` 内时，贯穿伤害 `+15%` | 影画二：魔术大师 | 影画 ≥ 2 且 `[破暗]` + 涌泉帷幕 | 自身事件修饰（`sheerDmgBonus`） | `fixed` `sheerDmgBonus = 15` | 固定 `15%`，支持覆盖率 | 随影画启用，覆盖率 `100%` | 仅作用于贯穿伤害事件；队友部分由 `lucia_elowen.cinema_2_darkbreaker_sheer_dmg` 承接 |
| 五大类技能等级 `+2` | 影画三 / 五 | 影画 ≥ 3 / 5 | 技能等级输入 | `cinemaDescriptions`（`modeled: false`） | 各 `+2` | 工作台输入最终等级 | 按项目规范不自动重复加级 |
| 场上 `[以太帷幕]` 开启或延长时全队获 `100` 点喧响值（15 秒冷却） | 影画四：深夜时间 | 影画 ≥ 4 | — | `cinemaDescriptions`（`modeled: false`） | — | 未建模 | 喧响循环未建模 |
| 处于任意 `[以太帷幕]` 内时按初始最大生命值 `2%` 提升攻击力 | 影画六：永不结束的旅途 | 影画 ≥ 6 且处于任意帷幕 | 自身全局面板 | `formula`：`source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue" }`，`stat: "atkFlat"`，`expression: "x * 0.02"` | 无上限，支持覆盖率 | 随影画启用，覆盖率 `100%` | 已支持（只读局外取整后生命值，不被局内生命%反哺） |
| `[合唱]` 必定暴击，暴击时暴击伤害 `+30%` | 影画六：永不结束的旅途 | 影画 ≥ 6 | 精确指定 11 个 `[合唱]` 目标 | `fixed` `critRate = 100` + `critDmg = 30` | 固定值 | 随影画启用 | 已支持（不污染面板暴击率/暴伤，严格排除非 `[合唱]` 招式） |
| `[合唱]` 末段按最大生命值 `37%–82%`（`34+3L`%，12 级 `70%`）额外提升伤害 | 共享机制 `chorus_hp_final_hit`（`skillScaling.categoryId: "special"`、`skillScalingField: "rate"`）+ 技能 Buff `chorus_hp_final_hit` | `[合唱]` 造成伤害的真正末击行 | 11 个 `specific` 目标且全部显式带 `rowId`（4 个 `chorus` 行 + 7 个 `damage` 行；终结技仅 `damage`，**排除 `dash_hit`**） | `fixed` `hpDamageMultiplier`（存百分点 `70` → 小数 `0.7`）；基础附伤 `局内最大生命 × 生命倍率` 加在 `ATK × 有效技能倍率` 后共用暴击/增伤/防抗/失衡/次数 | 特殊技 1–16 级 `37%..82%`（与连携/普攻等级解耦） | `defaultChecked: true`，覆盖率 `100%` | **乘区为参考假设，待实机实测**；6 影不放大该生命倍率（6 影只通过既有必暴/暴伤与局外生命转攻作用于整段伤害）；关闭本 Buff 即移除附伤，不影响 `[破暗]` 与二、六影 |
| 能量回复 `+0.4–0.64`/秒；开启/延长帷幕全队增伤 `+25%–40%`、生命上限 `+15%–24%`（45 秒） | 专武「铸梦炉歌」（`zzz_wiki_1611`） | 支援装备者 | 沿用 `teamBuff` | 沿用 `data/w_engines.json` 既有条目 | 精 1–5 五档 | 默认启用 | 增伤/局外生命%已支持（局内生命%不反哺局外公式）；回能 `+0.4–0.64`/秒未建模 |

- **11 个 `[合唱]` 精确目标**：`basic_starlight_combo`（`rowId: "chorus"`）、`basic_starlight_combo_follow_up`、`dodge_counter_stardust_echo`（`rowId: "chorus"`）、`assist_quick_mist_heavy_strike`（`rowId: "chorus"`）、`assist_quick_mist_heavy_strike_follow_up`、`assist_followup_dreamweaving_harmony`、`special_reaper_concerto_storm`（`rowId: "chorus"`）、`special_reaper_concerto_storm_follow_up`、`ex_special_reaper_concerto_daybreak`、`chain_iridescent_theater`、`ultimate_advance_big_armor`（含 `dash_hit` 与 `damage` 两行）。排除：`basic_starlight_combo`（`hit_1..4`、`capriccio`）、`dodge_refraction`、`dodge_counter_stardust_echo`（`capriccio`）、`assist_quick_mist_heavy_strike`（`capriccio`）、`assist_defensive_dreamy_voice`、`special_reaper_concerto_storm`（`capriccio`）。
- **生命附伤 11 个精确行 vs 二/六影 11 个招式目标**：二影与六影沿用既有目标（部分只带 `moveId` 不带 `rowId`，因此覆盖 `ultimate_advance_big_armor` 的 `dash_hit` 和 `damage` 共 12 行），完全未改；生命附伤则逐行核对描述后**全部显式锁定 `rowId`**：4 个有独立 `chorus` 行的招式只绑 `chorus`（排除同招 `hit_1..4` 与 `capriccio`），3 个拆分的合唱追加攻击及绘梦和声、破晓、连携绑 `damage`，终结技只绑 `damage`（不绑 `dash_hit`）。不新增任何队友 Buff，主控附伤不会外溢给队友。
- **既有队友条目与防双吃**：严格保留 `data/combat_buffs.json` 中 `lucia_elowen` 队友分组及 5 个稳定 Buff ID（`lucia_elowen.core_dream_song`、`lucia_elowen.ex_special_darkbreaker_sheer_force`、`lucia_elowen.additional_long_night_crit_dmg`、`lucia_elowen.cinema_1_dream_song_res_ignore`、`lucia_elowen.cinema_2_darkbreaker_sheer_dmg`）。梦歌、破暗、长夜诗篇和一影共用定义。二影的主控效果包含仅对自身 `[合唱]` 招式生效的增伤，队友只获得贯穿增伤，因此分别维护。队友投影及独立效果均含 `requirement: { excludedAgentIds: ["lucia_elowen"] }`，队友头像等于主控头像 `/assets/agents/lucia_elowen-fdcb15bd.webp`；卢西娅作主控时即使叠加自身全部队友 Buff ID 面板与总伤也不变，仪玄等命破主控仍完整吃到 `+5%` 生命、`+20%` 增伤、`+900` 贯穿力、`+30%` 暴伤、`+18%` 全抗无视与 `+15%` 贯穿增伤。

## 验收边界

- **技能表与来源差异**：13 个招式 / 46 行 / 1–16 级与 [lucia-elowen-source-values.json](../../tests/fixtures/lucia-elowen-source-values.json) 逐格一致；3 处官方百科差异均按 Nanoka 客户端值校准；无残留 `{CAL:...}` 占位符；`basic_starlight_combo` 的 `__generated_hit_total` 仅汇总 `hit_1..hit_4`（12 级 `466.6%`）。
- **核心技 none–F 七档、基础回能与局外 HP%**：基础回能 `1.2..1.56`/秒，聚宝箱 `+50%`、月光骑士颂 2 件 `+20%`、6 号位回能 `+60%` 均乘完整基础值（`1.56 × 1.2 = 1.872`、`1.56 × 1.8 = 2.808`、`1.56 × 1.5 = 2.34`）；核心 F 基础攻击 `758`（装专武 `1471`）；无盘装专武局外生命 `11021`，加云岿 2 件与 4/5/6 号位生命% 为 `19498`。
- **`[破暗]` 边界与非反哺**：卢西娅自身（无盘装专武 `11021`）解析值为 `419`（非局内生命 `13225.2` 对应的 `500.4`），面板 `sheerForceFlat` 保持 `0`；`23800 / 23999 / 24000 / 25000` 分别解析为 `892.6 / 892.6 / 900 / 900`；队友版在仪玄上覆盖 `0 / 199 / 200 / 23800 / 23999 / 24000 / 25000 → 12 / 12 / 19.4 / 892.6 / 892.6 / 900 / 900`。
- **独立算例、目标隔离与队友验证**：
  - 0 影核心 F、空盘、精 1 铸梦炉歌默认组合在**生命附伤关闭对照**下保留原独立手算：破晓单次 `1471 × 12.772 × 1.45 × 1.04 × 794/(794+952.8) × 0.80 × 1.0`（`finalDamage` 为单次 ×3），突进 `1471 × 1.865 × … × 1.5` 与终结打击 `1471 × 38.057 × … × 1.5` 各 ×1，三者 `hpDamageMultiplier` 均为 `0`；**附伤开启默认**下，局内生命 `13225.2 = 11021 × 1.20` 的 `70%` 附伤计入每次破晓单次与终结打击（`(ATK×倍率 + 局内生命×0.7)` 共用原乘区），突进撞击手算值完全不变；白盒包含 `bonus.damage = 1.45`、`防御乘区` 与对应 `失衡乘区`（`1.0` / `1.5`）且总伤一致；
  - 1 影 `allResIgnore = 0.18` 计入抗性无视（`enemyResReduction = 0`）；
  - 2 影 `[合唱]` `+15%` 增伤与 6 影 `[合唱]` 必暴 + `+30%` 暴伤严格命中 11 个 `[合唱]` 目标（含终结技 `dash_hit` 与 `damage` 共 12 条事件），排除其余 6 条非 `[合唱]` 事件且不污染面板；生命附伤开启后，这 12 条事件中 11 行（除 `dash_hit`）额外获得 `0.70` 生命倍率并共用 C2 增伤（`1.60`）与 C6 暴击（`2.10`），`dash_hit` 维持纯 ATK 基础但继续吃 C2/C6 原增益，其余非合唱行附伤为 `0`；`sheerDmgBonus: 15` 位于 `activeEffects` 事件修饰中；
  - 6 影 `atkFlat = outOfCombatHp × 0.02 = 220.42`，不被局内生命% 反哺（精 5 专武亦不反哺）；
  - 如影相随 2 件套（`+15%` `followUp` / `dashAttack`）仅命中 3 条拆分的追加攻击招式与 `冲刺攻击：折光`；
  - 防双吃与仪玄跨角色校验全部通过；
  - **全伤害行正反例、多等级多影画与保存回读**：遍历全部 13 招中全部 21 个 `damageMultiplier` 行，断言恰好 11 个目标行 `hpDamageMultiplier = 0.7`、其余 10 行均为 `0`（C0 与 C6 均核对，C6 下附伤不翻倍）；特殊技 `L=1/4/9/12/15/16` 配合连携固定 12 级验证生命倍率只读特殊技等级；`+2200 / +6000` 固定生命盘对照验证局内生命按 `×1.20` 进入附伤、C6 转攻只读局外生命不反哺；附伤开关关闭、覆盖率 `0` 或规则 `enabled: false` 在 C0/C2/C6 均严格回到原无附伤总伤，`normalizeRuntimeForBuff` + JSON 保存回读一致。
- **评分路径与优化器**：覆盖普通计算、白盒、`prepared`、`calculateFromPreparedPanel`、`scoreFromPreparedPanel`（compiled 与 legacy）、`scoreFromSummary`、`legacy`、`compiled`、`indexed`、`dense`（含 `fixed.scoreScalar` / `scoreObjectiveScalar` / `scoreCombinedScalar`）一致性；单调局外生命值公式（`darkbreaker` 与 6 影 `atkFlat`）当前均已支持 `dense` 编译，启用或关闭时均可编译并与真值一致。小规模穷举 Top 10 与同步、浏览器运行时、Node Worker 并行结果一致；`minimums.hp: 24000` 精确筛选出测试盘库 64 套中 8 套达标组合且 `[破暗]` 均达上限 `900`。

## 交付核对

- 角色条目（`data/agents.json`）：完成。
- 技能表（`data/agent_skills.json`）：完成（13 招式 / 46 行）。
- 专武（`data/w_engines.json`）：完成（`zzz_wiki_1611` 设 `relatedAgentId: "lucia_elowen"`）。
- 队友条目（`data/combat_buffs.json`）：完成（保留 5 个稳定 ID，全部效果加 `excludedAgentIds: ["lucia_elowen"]`，头像同步为主控头像）。
- Enka 映射（`data/enka_zzz_mapping.json`）：完成，`1451 -> lucia_elowen`。
- 头像与缩略图：完成，`webapp/public/assets/agents/lucia_elowen-fdcb15bd.webp` 及缩略图已登记。
- 来源快照与 fixture：完成，角色/专武官方快照与角色 Nanoka 快照归档至 `docs/sources/` 并登记[来源索引](../sources/README.md)；fixture 为 [lucia-elowen-source-values.json](../../tests/fixtures/lucia-elowen-source-values.json)。
- 专属测试：完成，`tests/lucia-elowen-damage.test.js` 以 `test:lucia-elowen-damage` 加入 `package.json`（含 `npm test`）与 `scripts/ci-test-groups.js`。
- 目录基线：完成，`tests/skill-targets.test.js` 计数已更新。
- 角色索引与变更日志：完成，见[角色索引](README.md)与[变更日志](../changelog.md)。

## 未建模与待核实

### 未建模

- `[梦境值]` 状态机（进战 `+60`、触发阈值 `100`、招式升级/`[追加攻击]` 消耗 `25`、追加攻击 `8` 秒冷却、退出条件）及 `[以太帷幕·涌泉]` 持续与延长时序（基础 `40` 秒、上限 `300` 秒、强特延长 `16` 秒、终结技延长 `32` 秒）。
- 终结技突进期抗打断提升、受击减伤 `40%`、保命锁血 `1` 及 `[星光汇聚之地]` 回复效果（每秒回复 `1% + 0.05% × 连携技等级` 最大生命值，1–16 级 `1.05%..1.8%`、12 级 `1.6%`，持续 `8` 秒、离开后保留 `4` 秒）。
- 1 影喧响值获取效率 `+5%` 及 `[回音]` 叠层续杯（上限 `4` 层）；4 影开启或延长以太帷幕全队获 `100` 点喧响值（`15` 秒冷却）。
- 专武铸梦炉歌固定能量自动回复 `+0.4 / 0.46 / 0.52 / 0.58 / 0.64` 点/秒。

### 待核实

1. **`追加攻击：迷雾重击` 是否同时属于 `assistAttack` 标签**：该独立拆招目前仅标 `skillTags: ["followUp"]`，未保守叠加 `assistAttack`。
   - 核对方法：实机装备「混沌爵士」4 件套（后场或换入 5 秒内提升 `exSpecial` / `assistAttack` 伤害 `+20%`），对比触发快速支援派生追加攻击时的伤害跳字。
   - 影响：若实机吃 `assistAttack` 增伤，则该追加攻击会漏算此类定向增伤；默认组合不含该追加攻击，不影响默认组合目标与常规选盘。
2. **默认前提假设（`[以太帷幕·涌泉]`、`[巡梦童谣]`、`[破暗]` 与额外能力同时生效）在默认组合各段命中时的实际覆盖**：当前默认 4 项 Buff 覆盖率均为 `100%`。
   - 核对方法：实机对比未进梦境/未开帷幕直接打出破晓与终结技，与常规流程进入梦境并施加 `[破暗]` 后整套组合的伤害与面板。
   - 影响：若无前置触发，0 影默认组合各段会少 `+5%` 局内生命、`+20%` 增伤与 `+30%` 暴伤（1 影少 `+18%` 全抗无视，2 影少 `+15%` `[合唱]` 增伤，6 影少初始生命 `2%` 转攻击与必暴/暴伤加成）。玩家可在 Buff 面板逐条下调对应覆盖率。
3. **`[合唱]` 末击生命附伤（12 级 `70%` 最大生命值）的实际结算乘区（当前已按参考假设建模，待实机验收）**：原文写“根据最大生命值的 37%~82%（12级为70%）额外提升最后一段攻击的伤害”。当前按 `(ATK×有效技能倍率 + 局内最大生命×生命倍率)` 共用暴击、增伤、防抗、失衡与次数建模，并按目录单行/末击行粒度结算；**乘区归属、是否读取局内最大生命（含帷幕 `+5%` 与专武局内生命%）以及单行建模招式的末段占比均为待实测假设**。
   - 核对方法：实机固定攻击力与双暴、改变卢西娅局内最大生命值（含/不含帷幕与专武生命%各测一组），对比终结技 `damage`、突进 `dash_hit` 与破晓末段跳字增量，并在不同增伤/减防/抗性条件下确认附伤所乘乘区。
   - 影响：若实机乘区或生命口径不同，只需调整核心 `hpDamageMultiplier` 结算口径，11 行目标绑定与 16 级成长表无需改动；若乘区完全偏离参考假设，当前默认组合自身伤害会高估或低估，团队 `minimums.hp: 24000` 门槛与 `[破暗]` 增益不受影响。
4. **`60` 级基础防御力向下取整结果**：按向下取整公式得 `594`（四舍五入为 `595`）。
   - 核对方法：与 Enka `avatars.json` 或游戏内 60 级裸面板核对。
   - 影响：仅影响角色防御力面板 `1` 点差异，不影响卢西娅任何伤害与团队 Buff 换算。
