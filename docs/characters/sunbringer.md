# 挽昼（`sunbringer`）

| 项目 | 内容 |
| --- | --- |
| 游戏 ID | `1601`（燎源属性 / 按火属性结算、锋御） |
| 首页与优化器 | **可见**（`hidden: false`，开发维护分支试算状态；合并正式服前需核对官方百科与 Enka 上游映射） |
| 专武 | 蜃炎梦火（`dragonfire_mirage`，游戏 ID `14160`） |
| 资料来源 | Nanoka 测试服 `3.4.12+20749856`（2026-11-24）：[角色快照](../sources/sunbringer-nanoka-3.4.12+20749856.json) · [专武快照](../sources/dragonfire-mirage-nanoka-3.4.12+20749856.json) |
| 实现核对 | 2026-11-30；分支 `feat/sunbringer-alignment` |
| 验证入口 | `npm run test:sunbringer` |

本文件记录挽昼的测试服来源口径、烬痕/烬灭专属机制、默认目标与交付核对。通用锋御与计算规则见[建模说明](../modeling.md)与[角色建模手册](../character-modeling-handbook.md)。

## 来源与取值边界

- 招式、核心、影画、专武五档数值与新套装「星之碑」（`monument_of_the_star`，ID `34300`）、「赤翼夜曲」（`bloodwing_nocturne`，ID `34400`）均取自 Nanoka 测试服 `3.4.12+20749856`。
- 数值调整时对照新旧版本，按游戏招式 ID 和参数行 ID 匹配；更新测试服倍率时，保存新版 Nanoka 快照到 `docs/sources/`，同步 [agent_skills.json](../../data/agent_skills.json) 与来源版本后运行 `npm run test:sunbringer` 逐招逐级核对。
- 燎源属性按火属性结算伤害与增益；核心 A–F 每级提供 +4.8% 暴击率，初始暴击率 5%，局外初始暴伤按 35% 转化为初始暴击率。

## 默认计算目标

工作台默认计算挽昼在一次失衡窗口内的个人伤害（`0影失衡内双投` / `6影失衡内双投`），共九行目标事件，连携后的一行计三次毁伤，额外能力单人默认关闭：

| 顺序 | 0–5 影 | 6 影 |
| --- | --- | --- |
| 1–2 | 长按普攻「执旌·聚锋」→「焚夜·长暗终焉」 | 同左 |
| 3 | 强化特殊技「燃灯·永昼之炬」，命中终结一击后触发烬灭 | 换为二段终结技「此愿，重塑万象」，触发烬灭和 6 影追加烬灭 |
| 4–5 | 连携 → 挽昼触发三次毁伤 | 同左 |
| 6–7 | 第二次长按普攻「执旌·聚锋」→「焚夜·长暗终焉」 | 同左 |
| 8–9 | 一段终结技「此行，共赴前路」→ 二段终结技「此愿，重塑万象」，触发烬灭 | 同左，二段终结技额外触发 6 影追加烬灭 |

默认配置与保留的技能组均以 [data/agents.json](../../data/agents.json) 为准。推荐驱动盘通过 `preferredDriveDiscs` 配置（默认 4 件套 `monument_of_the_star`，2 件套候选 `inferno_metal`、`soul_rock`、`woodpecker_electro`、`zzz_wiki_2121`），不在工作台引入角色专属硬编码参考盘。

## 专属机制与建模假设

| 原文效果 | 来源归属 | 触发条件 | 作用目标 | 乘区/字段 | 成长/上限 | 默认状态 | 建模边界 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 招式造成锐化伤害，防御力倍率，最高二次锐暴判定（上限 200%），每 1% 初始暴伤转 0.35% 初始暴击率 | 核心被动 | 常驻 | 面板与锐化事件 | `sharpProfile` + `derived`（`outOfCombatStat: critDmg` → `critRate`） | 固定比例 0.35，基础锐暴伤害 150% | 默认启用 | 已支持；战斗中获得的普通暴伤不参与转换 |
| 极昼：暴击率 +22%–40%、无视防御 11%–20% | 核心被动 | 接战/强化特殊技/执旌·聚锋 | 默认全局 | `critRate`、`enemyDefIgnore` | 核心 1–7 级查表 | 默认启用 | 已支持 |
| 艾尔妲与林德薇恩发动的支援突击伤害 +20% | 核心被动 | 对应支援突击招式 | `move_1601025`、`move_1601026` | 技能目标 `dmgBonus` | 固定 20% | 默认启用 | 已支持；残痕积蓄效率 +15% 未建模 |
| 主招式积攒实际伤害 60% 烬痕、毁伤积攒 40%，永昼之炬/此愿终结一击结算烬灭直接扣血 | 核心被动 | 命中顺序与结算招式 | 锐化事件序列 | `sharpProfile.ember`（[emberSettlement.js](../../core/emberSettlement.js)） | 0/1 影 60%/40% | 自动按事件顺序结算 | 已支持；按整招命中、终结一击完成为单位，不重复乘失衡倍率 |
| 众愿一心：全队锋御代理人锐暴伤害 +25% | 额外能力 / 队友条目 | 队内有击破/防护/其他锋御 | 默认全局（队友条目限 `specialty: armorer`） | `lacerationDmg` | 固定 25%，持续 45 秒 | 自身默认关闭；队友条目勾选即生效 | 已支持，并同步建立 `combat_buffs.json` 队友条目 `sunbringer.additional.shared_will` |
| 1 影：无视敌人 15% 火属性伤害抗性 | 影画 1 | 影画 ≥ 1 | 默认全局 | `fireResIgnore` | 固定 15% | 随影画启用 | 已支持；开场/击败回愿火、残痕积蓄效率 +10% 未建模 |
| 2 影：其余锐化招式积攒 30% 烬痕，全部烬痕积攒量 +35% | 影画 2 | 影画 ≥ 2 | 烬痕结算 | `sharpProfile.ember` | 主招式 81%、其余 40.5%、毁伤 54% | 随影画启用 | 已支持；喧响值回复与上限未建模 |
| 3 / 5 影：五项技能等级 +2 | 影画 3 / 5 | 影画 ≥ 3 / 5 | 技能等级 | 写入 `cinemaDescriptions` | 各 +2 | 手动输入最终等级 | 按仓库约定不自动叠加 |
| 4 影：伤害 +10%；首轮投枪后下次结算招式积攒加成额外 +65% | 影画 4 | 影画 ≥ 4 | 默认全局 + 首个结算招式 | `dmgBonus` + `sharpProfile.ember` | 10%；积攒乘数 1.35 → 2.00 | 随影画启用 | 已支持；开场 1000 喧响值未建模 |
| 6 影：无视 15% 防御；此愿结算后追加特殊永昼之炬复制本次此愿新增烬痕的 80% 并引爆 | 影画 6 | 影画 ≥ 6 | 默认全局 + 此愿结算 | `enemyDefIgnore` + `emberSettlement` 追加事件 | 15%；80% 追加结算 | 随影画启用 | 已支持；入场额外整备未建模 |
| 专武「蜃炎梦火」：暴击率 20%–28%；强化特殊技或接战后火伤 20%–32%、火属性锐化增伤 10%–16% | 专武 | 锋御装备者 | 默认全局 | `critRate`、`fireDmg`、`fireSharpDmg` | 精 1–5 五档，持续 25 秒 | 覆盖率默认 100% | 已支持 |

## 验收边界

- 无锐暴增益时，暴击率取 0%、50%、100%、150%、200%，单次锐化期望乘数依次为 `1`、`1.75`、`2.5`、`4.375`、`6.25`。
- 默认轴含两次长按普攻、两次焚夜、一次连携、三次毁伤：0–5 影结算两次烬灭，6 影另有两次追加烬灭；普通计算、白盒、`prepared`、`compiled`、`dense` 与固定套装路径同值。
- 队友条目 `sunbringer.additional.shared_will` 仅对 `armorer` 定位生效（如克拉蕾 +25% 锐暴伤害），对非锋御角色不生效。
- 维护页与维护校验覆盖 `sharpProfile.ember`、`skillGroups[].orderSensitive` 及 `requirement.eventDamageKind`。

## 交付核对

- 角色条目：完成（`data/agents.json`，当前 `hidden: true`）
- 技能表：完成（`data/agent_skills.json`，28 个招式 75 行倍率）
- 专武：完成（`data/w_engines.json` 的 `dragonfire_mirage`，当前 `hidden: true`）
- 队友条目：完成（`data/combat_buffs.json` 的 `sunbringer.additional.shared_will`）
- Enka 映射：暂不适用（测试服角色/专武/套装保持 `hidden: true`，不注入 preview 映射，待 Enka 上游收录后升级固定提交重新生成）
- 头像与缩略图：完成（`sunbringer.webp`、`dragonfire_mirage.webp`、`monument_of_the_star.webp` 及缩略图）
- 来源快照：完成（`docs/sources/sunbringer-nanoka-3.4.12+20749856.json`、`dragonfire-mirage-nanoka-3.4.12+20749856.json`，已登记索引）
- 专属测试：完成（`npm run test:sunbringer`，已接入 `npm test` 与 `scripts/ci-test-groups.js`）
- 目录基线：完成（`tests/skill-targets.test.js`）
- 角色索引与变更日志：完成（`docs/characters/README.md`、`docs/changelog.md`）

## 未建模与待核实

- **未建模**：愿火、旗令、链齿、愿核、锐能、喧响值、整备次数、残痕积蓄效率与队友触发时序，以及烬痕覆盖目标全部剩余生命时的直接击溃效果。
- **待正式服核实**：正式服上线后需核对官方百科词条 ID/修订号、升级 Enka 固定提交重新生成映射、视需要迁移 ID（保留 `legacyIds`），再将 `hidden` 改为 `false` 公开。
