# 仅作为队友的角色

只出现在队友 Buff 目录（`data/combat_buffs.json` 的 `teammates`）、不在 `data/agents.json` 中的角色，没有独立的角色文件。本文件只记录其中有专属验收边界的角色；其余角色的目录内容以数据和维护页为准，通用队友规则见[回归契约](../regression-contract.md)。

既是主控又是队友的角色（简、南宫羽、蕾米埃尔·丹、维琳娜）的队友 Buff 写在各自的角色文件中。

## 橘福福（`juhufu`）

- 资料来源：Nanoka `3.4` 正式服 [juhufu-nanoka-3.4.json](../sources/juhufu-nanoka-3.4.json)（角色 `1391`）。
- 核心被动的全队暴击伤害由 `clamp(20 + floor((x - 2800) / 2) / 10, 20, 50)%` 换算，其中 `x` 为“橘福福初始攻击力”，运行时保存在 `combatBuffs.runtimeInputs["juhufu.core_tiger_roar_crit_dmg"].effects["juhufu_core_tiger_roar_crit_dmg"].sourceValue`。
- 输入最小值为 0、加减按钮步长为 50，不设置输入上限，仍允许手动填写 2851 等任意有效数值。
- 缺失运行时输入时必须回退默认值 `3400`，从而兼容旧方案的 `+50%`。
- 独立算例：2799/2800 得到 20%；2850/2851 得到 22.5%；2852 得到 22.6%；3399 得到 49.9%；3400/3401 得到 50%。
- 额外爆伤必须向下截断到小数点后一位，不得四舍五入。
- 核心被动内连携技伤害 `+20%`、终结技伤害 `+40%` 及各效果覆盖率语义保持不变；3.4 潜能一新增的初始攻击力转自身冲击力、入战回能与威风/威势回复仅作用于橘福福自身，不进入队友条目。
- 3.4 潜能觉醒独立建为 `juhufu.potential.fierce_tiger`（`潜能觉醒`，`runtimeParameters.potentialLevel` 取 `P1`–`P6`，默认 `P6`，选中橘福福时默认勾选满档）：
  - `P1` 起（额外能力增强）：`[虎啸]` 状态下角色攻击命中敌人使失衡易伤倍率 `+20%`（`stunDmgMultiplierBonus`）。
  - `P2`–`P6`（侠肝义胆）：`[虎啸]` 状态下角色 `[连携技]` / `[终结技]` 造成的**最终伤害**独立提升 `3%/8%`、`4.7%/12%`、`6.4%/16%`、`8.1%/20%`、`10%/25%`（使用独立乘区 `finalDmgBonus`，不与普通 `dmgBonus` 混算）。
- 影画一（失衡易伤 `+35%`）与影画二（全队暴击伤害 `+22%`）保持原口径，不混入潜能效果。
- 历史修正：PR #51 `fix: scale Juhufu crit damage from initial attack`，改为按初始攻击力换算。

## 卢西娅·艾洛温（`lucia_elowen`）

- 主控条目见 [lucia_elowen.md](lucia_elowen.md)；本节只描述队友效果，每条设 `excludedAgentIds: ["lucia_elowen"]`，本人作主控时不重复计入。
- [官方百科 1533](https://baike.mihoyo.com/zzz/wiki/content/1533/detail)（修订 `1792244631`）和 [Nanoka 3.4 角色 1451](https://static.nanoka.cc/zzz/3.4/zh/character/1451.json) 的强化特殊技「死神协奏曲·破晓」一致。
- 「破暗」按[队友技能成长](../modeling.md#效果来源与目标)取档。先加 12 点贯穿力，初始最大生命值每满 200 点再加 7.4 / 7.8 / 8.2 点。合计上限依次为 900 / 948 / 996 点，均在 24000 生命时达到。默认生命值 24000，可独立调整生命值和覆盖率。

## 耀嘉音（`yaojiayin`）

- 主控条目见 [yaojiayin.md](yaojiayin.md)；本节只描述队友效果，每条设 `excludedAgentIds: ["yaojiayin"]`，本人作主控时不重复计入。
- 「咏叹华彩」按[队友技能成长](../modeling.md#效果来源与目标)提供 20% / 22% / 24% 全队增伤和 25% / 28% / 31% 暴击伤害。两条覆盖率独立，核心和二影共用一份耀嘉音初始攻击力与核心覆盖率，关闭核心后二影无独立加攻。详见[角色专题](yaojiayin.md)。
- **待实机核对**　[官方百科 1109](https://baike.mihoyo.com/zzz/wiki/content/1109/detail)（修订 `1793184239`）的 16 级增伤为 25%，与 [Nanoka 3.4 角色 1311](https://static.nanoka.cc/zzz/3.4/zh/character/1311.json) 的每级增加 1 个百分点不一致。按已确认方案保留 24%，与 [BWIKI 技能表](https://wiki.biligame.com/zzz/耀嘉音) 一致。

## 知更鸟（`robin`）

- 主控条目见 [robin.md](robin.md)（2026-12-19 起可选主控，来源为官方百科修订 `1796703224`）；本节只描述她作为队友提供的效果，每条效果设 `excludedAgentIds: ["robin"]`，她自己作主控时不重复计入。
- 资料来源：官方百科词条 `2293`（修订 `1796356867`，[robin-official-1796356867.json](../sources/robin-official-1796356867.json)）、Nanoka `3.4` 正式服 [robin-nanoka-3.4.json](../sources/robin-nanoka-3.4.json)（角色 `1661`）；专武「星韵流彩」（`zzz_wiki_2333`，游戏 ID `14166`）核对官方百科词条 `2333`（修订 `1796178526`，[robin-official-weapon-1796178526.json](../sources/robin-official-weapon-1796178526.json)）与 [starry-melody-nanoka-3.4.json](../sources/starry-melody-nanoka-3.4.json)。
- 核心被动 `robin.core_polyphonic_resonance` 按满核心 F 级建模：全队获得 `[和鸣护盾]` 时进入 `[激昂咏叹]`，造成的伤害提升 20%，持续 20 秒。
- 特殊技 `robin.special.guardian_aria` 与 `[重音节拍]` `robin.core_guardian_aria_beat` 已改为通过 `mechanismRef` 引用主控 `sharedMechanisms` 中的 `guardian_aria` / `guardian_aria_beat`（公式与成长表只存一份），队友投影自动生成 `teammateSkillScaling` 参数来源：0～2、3～4、5～6 影分别按特殊技 12、14、16 级练满计算。影画三、五提升 2 级随知更鸟的队友槽位影画自动生效，不单列开关。导入配置沿用这一假设，不模拟未练满的特殊技。
- `[守护咏叹]` 只计算知更鸟初始最大生命值超过 16000 点的部分，每满 1000 点计一档，上限 `cap = 10×rate`（26000 点吃满）。队友侧生命值默认 26000 点、步长 500，为独立手填/导入输入（不读主控生命值，也不受主控特殊技等级影响）。开启 `[重音节拍]`（`robin.core_guardian_aria_beat`）将解析后的增益乘以 1.25（含覆盖率缩放一次后乘算），关闭特殊技时没有独立加成。主控侧的等级成长与覆盖率独立语义见 [robin.md](robin.md)。

  | 知更鸟影画 | 特殊技等级 | 每档防御力 | 防御力上限 | 重音节拍下的上限 |
  | --- | --- | --- | --- | --- |
  | 0～2 影 | 12 | 80 | 800 | 1000 |
  | 3～4 影 | 14 | 86 | 860 | 1075 |
  | 5～6 影 | 16 | 92 | 920 | 1150 |

- 额外能力 `robin.additional_accent_resonance` 为全队 `[击破]` 角色攻击力提升 800 点（60 级满额，`requirement.specialty: "stun"`）。
- 影画一、二、六分别录入 20% 防御无视（`enemyDefIgnore`）、15% 全属性伤害抗性无视（`allResIgnore`）和 15% 锐化伤害提升（`sharpDmgBonus`）。
- 专武「星韵流彩」（`zzz_wiki_2333`）满级基础攻击力 713、生命值 +30%，团队效果录入：施加护盾时全队锐暴伤害提升 `15%/17.3%/19.5%/21.8%/24%`（`lacerationDmg`），发动追加攻击时全队伤害提升 `8.5%/9.8%/11%/12.3%/13.6%`（`dmgBonus`，最多 2 层）。
- 护盾值提升、护盾叠加时长、幕后协奏、星耀值、能量/锐能回复与后台追加攻击频率不模拟。

## 洛克茜（`roxy`）

验收见 `npm run test:roxy-teammate-buffs`。

## 卡芙卡（`kafka`）

- 资料来源：官方百科词条 `2296`（修订 `1796535871`，[kafka-official-1796535871.json](../sources/kafka-official-1796535871.json)）、Nanoka `3.4` 正式服 [kafka-nanoka-3.4.json](../sources/kafka-nanoka-3.4.json)（角色 `1651`）。专武「蛛蜕遗歌」（`zzz_wiki_14165`，游戏 ID `14165`）已收录于 `data/w_engines.json` 且仅对装备者生效（`teamBuff: null`），不改动；官方百科暂未上线该音擎词条。
- 核心被动 `kafka.core.finale_sonata`（`核心被动：终焉奏鸣（F级）`）按 Nanoka 第 7 级（F 级：`35% / 135%`）建模，使用新字段 `stunDmgMultiplierBonusFloorAlways: 35`（异常目标 `settlementType: "disorder"`，不设 `requirement.eventStunned`）：
  - 未失衡紊乱：额外加算 `+35%` 特殊失衡易伤倍率（与其他 `stunDmgMultiplierBonusAlways` 来源相加）。
  - 已失衡紊乱：若此时失衡易伤倍率不高于 `135%`，按 `135%` 保底（多来源取最大值；若同时存在上限则先保底再封顶；默认 `150%` 目标失衡倍率下不变）。
- 额外能力 `kafka.additional.forgiveness_not_mercy`（`额外能力：宽恕无关慈悲`）：触发条件（队内存在 `[支援]` 或其他 `[异常]` 角色）由选中该 Buff 表示已满足；按普罗米娅 `[霜寒]` 先例，两条 `anomalyDurationBonusSeconds: 3` 规则分别作用于以 `[感电]` 为前置异常的紊乱（`disorder`）与乱流（`turbulence`），并在 `condition` 标注“被结算的[感电]由卡芙卡施加”。
- 影画一 `kafka.cinema_1.disorder_damage`（`影画一：绮梦华服的狂想`）：`disorderDamageBonus: 25`（目标 `anomaly` + `disorder`），不写 `defaultChecked`，由 `source` 文本与 ID 识别影画档位。
- 作为主控的规则见[卡芙卡](kafka.md)。不进入队友条目的自身效果：核心 `[掣电]` 与弹射、`+90` 异常精通、即兴宣奏、`[极性紊乱]`、`[普通攻击：失序回响]` 延长电异常上限至 13 秒、能量回复转异常掌控、影画一 `[掣电]` 无视 15% 全属性抗性与终结技回 10 能量、影画二/四/六（含四影连携触发的 `[掣电]`）及专武「蛛蜕遗歌」自身效果。
- 验收入口：`npm run test:teammate-team-effects`（同时由 `test:formula`、`test:game-id-mapping`、`test:repository-integrity` 覆盖）。

### 未建模与待核实

1. **与扳机等“未失衡也生效”失衡易伤加成是否相加**：未失衡时卡芙卡 `+35%` 与扳机 `+35%` 当前按相加处理（`1.70`），待实测确认。
2. **“此时失衡易伤倍率”口径**：已失衡判断是否包含其他失衡易伤加成，当前按包含处理（先加算再与 `135%` 取较大值），待实测确认。
3. **额外能力 `+3` 秒归属与叠加**：紊乱结算的 `[感电]` 不一定是卡芙卡施加（主控自己挂 `[感电]` 时可能高估，可手动取消勾选）；与丽娜 `+3` 秒是否叠加（当前按相加 `T=16`），待实测确认。
4. **等级标签差异**：官方百科将该段核心被动数据标为“E级数据”，与 Nanoka 第 7 档（F 级）不一致；两边数值相同（`35% / 135%`），当前按 F 级标注，待实机核对。


## 4B 共享机制对照

- 苍角的加攻、额外冰伤和四影减冰抗复用主控中的三个共享机制定义。队友加攻按核心 F 比例从苍角独立的攻击输入计算，默认 2500；不耗涡流时仍沿用半覆盖近似。冰伤和减抗保持独立选择，专武不并入角色定义。
- 潘引壶的开脉贯穿力及六影增强只在队友侧消费。开脉按攻击输入和影画档位计算，3000 攻击基础为 540，六影可达 720；气绝额外易伤与一影额外伤害共用气绝启用和覆盖状态。一影手填 0 保留，模型没有其他来源的气绝独立开关。
- 凯撒核心加攻、二影放大、额外能力增伤和一影减抗引用共享机制。二影仅放大同侧核心，减抗独立于加攻；护盾值、抗打断和护盾触发计时仍未建模。