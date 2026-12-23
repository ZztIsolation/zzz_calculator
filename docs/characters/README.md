# 角色文档索引

**优先级低：只有当前改动涉及某个角色时才读对应文件。** 通用规则在[建模说明](../modeling.md)和[回归契约](../regression-contract.md)，不要先通读本目录。

文件名使用 `data/agents.json` 中的角色 ID。新增或修订角色的流程见[角色制作指南](../character-authoring-guide.md)，文件格式见[模板](_template.md)。表中的游戏 ID、可见性以 `data/agents.json` 和 `data/enka_zzz_mapping.json` 为准，核对基线为 `9d51640c23697a849bdd3674b7f645a30c9f76b0`。

## 角色清单（`data/agents.json`，共 47 个）

| 角色 ID | 名称 | 游戏 ID | 首页与优化器 | 专属文档 | 测试入口 |
| --- | --- | --- | --- | --- | --- |
| `alice_thymefield` | 爱丽丝 | 1401 | 可见 | [alice_thymefield.md](alice_thymefield.md) | `test:alice-damage` |
| `anby_demara` | 安比 | 1011 | **隐藏** | 无专属规则，以数据为准 | — |
| `aria` | 爱芮 | 1501 | 可见 | [aria.md](aria.md) | `test:aria-damage` |
| `asaba_harumasa` | 浅羽悠真 | 1201 | 可见 | [asaba_harumasa.md](asaba_harumasa.md) | `test:harumasa-damage`、`test:pr81-characters` |
| `banyue` | 般岳 | 1471 | 可见 | [banyue.md](banyue.md) | `test:banyue-damage` |
| `burnice_white` | 柏妮思·怀特 | 1171 | 可见 | [burnice_white.md](burnice_white.md) | `test:burnice-damage` |
| `caesar_king` | 凯撒 | 1071 | 可见 | [caesar_king.md](caesar_king.md) | `test:caesar-king-damage` |
| `claret` | 克拉蕾·弗林特 | 1611 | 可见 | [claret.md](claret.md)（含锐化伤害域） | `test:sharp-damage`、`test:teammate-team-effects` |
| `ellen_joe` | 艾莲 | 1191 | 可见 | [ellen_joe.md](ellen_joe.md) | `test:ellen-integration` |
| `evelyn_chevalier` | 伊芙琳 | 1321 | 可见 | [evelyn_chevalier.md](evelyn_chevalier.md) | `test:pr81-characters` |
| `fioni` | 菲欧妮 | 1641 | 可见 | [fioni.md](fioni.md) | `test:fioni-damage`、`test:teammate-team-effects` |
| `grace_howard` | 格莉丝 | 1181 | 可见 | [grace_howard.md](grace_howard.md) | `test:grace-damage`、`test:teammate-team-effects` |
| `hoshimi_miyabi` | 星见雅 | 1091 | 可见 | 无专属规则，以数据为准 | — |
| `jane_doe` | 简·杜 | 1261 | 可见 | [jane_doe.md](jane_doe.md) | `test:jane-damage` |
| `kafka` | 卡芙卡 | 1651 | 可见 | [kafka.md](kafka.md) | `test:kafka-damage`、`test:teammate-team-effects` |
| `lucia_elowen` | 卢西娅 | 1451 | 可见 | [lucia_elowen.md](lucia_elowen.md) | `test:lucia-elowen-damage`、`test:teammate-team-effects` |
| `lucy` | 露西 | 1151 | 可见 | [lucy.md](lucy.md) | `test:lucy-damage`、`test:teammate-team-effects` |
| `nangongyu` | 南宫羽 | 1511 | 可见 | [nangongyu.md](nangongyu.md) | `test:nangongyu-damage` |
| `nekomata` | 猫又 | 1021 | 可见 | [nekomata.md](nekomata.md) | `test:pr81-characters` |
| `nicole` | 妮可 | 1031 | 可见 | [nicole.md](nicole.md) | `test:nicole-damage` |
| `orphie_magusa` | 奥菲丝&「鬼火」 | 1301 | 可见 | [orphie_magusa.md](orphie_magusa.md) | `test:orphie-damage` |
| `pan_yinhu` | 潘引壶 | 1421 | 可见 | [pan_yinhu.md](pan_yinhu.md) | `test:pan-yinhu-damage` |
| `promeia` | 普罗米娅 | 1541 | 可见 | [promeia.md](promeia.md) | `test:promeia-damage` |
| `pyrois` | 佩洛伊斯 | 1551 | 可见 | [pyrois.md](pyrois.md) | `test:pyrois-damage` |
| `qianxia` | 千夏 | 1491 | 可见 | [qianxia.md](qianxia.md) | `test:qianxia-damage`、`test:teammate-team-effects` |
| `remielle_dan` | 蕾米埃尔·丹 | 1581 | 可见 | [remielle_dan.md](remielle_dan.md)（队伍异常评分） | `test:luminescence`、`test:remielle-teammate-buffs` |
| `rina` | 丽娜 | 1211 | 可见 | [rina.md](rina.md) | `test:rina-damage`、`test:formula` |
| `robin` | 知更鸟 | 1661 | 可见 | [robin.md](robin.md) | `test:robin-damage`、`test:teammate-team-effects` |
| `seed` | 「席德」 | 1461 | 可见 | [seed.md](seed.md) | `test:seed-damage` |
| `severian_lowell` | 赛维里安·洛威尔 | 1631 | 可见 | [severian_lowell.md](severian_lowell.md) | `test:severian-damage` |
| `sigrid` | 希格莉德·德拉叙尔 | 1591 | 可见 | [sigrid.md](sigrid.md) | `test:sigrid-damage` |
| `soldier_0_anby` | 零号·安比 | 1381 | 可见 | [soldier_0_anby.md](soldier_0_anby.md) | `test:soldier-0-anby-damage`、`test:teammate-team-effects` |
| `soldier_11` | 11号 | 1041 | 可见 | [soldier_11.md](soldier_11.md) | `test:soldier-11-damage` |
| `soukaku` | 苍角 | 1131 | 可见 | [soukaku.md](soukaku.md) | `test:soukaku-damage` |
| `starlight_billy` | 星徽·比利 | 1531 | 可见 | [starlight_billy.md](starlight_billy.md) | `test:starlight-billy-damage` |
| `sunbringer` | 挽昼 | 1601 | 可见 | [sunbringer.md](sunbringer.md) | `test:sunbringer` |
| `tsukishiro_yanagi` | 月城柳 | 1221 | 可见 | [tsukishiro_yanagi.md](tsukishiro_yanagi.md) | `test:yanagi-damage` |
| `velina` | 维琳娜·艾嘉德 | 1561 | 可见 | [velina.md](velina.md)（含风属性异常结算） | `test:velina-damage`、`test:velina-c6-damage`、`test:velina-optimizer`、`test:turbulence-damage` |
| `vivian` | 薇薇安·班希 | 1331 | 可见 | [vivian.md](vivian.md) | `test:vivian-damage`、`test:teammate-team-effects` |
| `xixifu` | 希希芙 | 1521 | 可见 | [xixifu.md](xixifu.md) | `test:xixifu-damage`、`test:teammate-team-effects` |
| `yaojiayin` | 耀嘉音 | 1311 | 可见 | [yaojiayin.md](yaojiayin.md) | `test:yaojiayin-damage`、`test:teammate-team-effects` |
| `ye_shunguang` | 叶瞬光 | 1431 | 可见 | [ye_shunguang.md](ye_shunguang.md) | 无专属测试 |
| `yidhari` | 伊德海莉 | 1051 | 可见 | [yidhari.md](yidhari.md) | `test:yidhari-damage` |
| `yixuan` | 仪玄 | 1371 | 可见 | [yixuan.md](yixuan.md) | `test:yixuan-damage`、`test:damage-whitebox` |
| `youye` | 浮波柚叶 | 1411 | 可见 | [youye.md](youye.md) | `test:youye-damage`、`test:teammate-team-effects` |
| `zhao` | 照 | 1341 | 可见 | [zhao.md](zhao.md) | `test:zhao-damage` |
| `zhu_yuan` | 朱鸢 | 1241 | 可见 | [zhu_yuan.md](zhu_yuan.md) | `test:zhu-yuan-damage` |

## 仅作为队友的角色

`data/combat_buffs.json` 的 `teammates` 还收录了若干不在 `agents.json` 中的角色。橘福福、卡芙卡、卢西娅、耀嘉音、知更鸟和洛克茜的专属验收边界见[队友角色说明](teammates.md)，其余以数据和维护页为准。

## 维护约定

- 角色专属规则只写在对应文件里，不写进回归契约或建模说明；跨角色的通用规则才进通用文档。
- 默认计算配置、技能组等由维护页保存，以 `data/agents.json` 为准。角色文件只写设计意图和验收边界，不逐条复写数据。
- 隐藏状态以数据为准，修改时同步更新上表和对应角色文件头部。
