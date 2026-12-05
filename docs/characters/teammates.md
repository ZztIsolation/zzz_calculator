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

## 知更鸟（`robin`）

- 资料来源：官方百科词条 `2293`（修订 `1796356867`，[robin-official-1796356867.json](../sources/robin-official-1796356867.json)）、Nanoka `3.4` 正式服 [robin-nanoka-3.4.json](../sources/robin-nanoka-3.4.json)（角色 `1661`）；专武「星韵流彩」（`zzz_wiki_2333`，游戏 ID `14166`）核对官方百科词条 `2333`（修订 `1796178526`，[robin-official-weapon-1796178526.json](../sources/robin-official-weapon-1796178526.json)）与 [starry-melody-nanoka-3.4.json](../sources/starry-melody-nanoka-3.4.json)。
- 核心被动 `robin.core_polyphonic_resonance` 按满核心 F 级建模：全队获得 `[和鸣护盾]` 时进入 `[激昂咏叹]`，造成的伤害提升 20%，持续 20 秒。
- 特殊技 `robin.special.guardian_aria`（`特殊技（12级）`）：`[守护咏叹]` 的防御力按知更鸟初始最大生命值超过 16000 点的部分，每 1000 点提升 80 点、最多 800 点（初始最大生命值运行时输入默认 26000 点，步长 500；同卢西娅口径，不单建三/五影画条目）。
- 重音节拍 `robin.core_guardian_aria_beat` 通过 `buffModifiers`（`multiplyResolvedValue: 1.25`）把 `[守护咏叹]` 的防御力及上限乘以 1.25（满额 800 → 1000）。
- 额外能力 `robin.additional_accent_resonance` 为全队 `[击破]` 角色攻击力提升 800 点（60 级满额，`requirement.specialty: "stun"`）。
- 影画一、二、六分别录入 20% 防御无视（`enemyDefIgnore`）、15% 全属性伤害抗性无视（`allResIgnore`）和 15% 锐化伤害提升（`sharpDmgBonus`）。
- 专武「星韵流彩」（`zzz_wiki_2333`）满级基础攻击力 713、生命值 +30%，团队效果录入：施加护盾时全队锐暴伤害提升 `15%/17.3%/19.5%/21.8%/24%`（`lacerationDmg`），发动追加攻击时全队伤害提升 `8.5%/9.8%/11%/12.3%/13.6%`（`dmgBonus`，最多 2 层）。
- 护盾值提升、护盾叠加时长、幕后协奏、星耀值、能量/锐能回复与后台追加攻击频率不模拟。

## 洛克茜（`roxy`）

验收见 `npm run test:roxy-teammate-buffs`。
