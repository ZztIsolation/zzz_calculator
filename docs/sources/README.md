# 来源快照索引

状态：现行索引。核对日期：2026-11-19；基准提交：`9ebba2ca7c526b8f61a918de2502b124321d409f`。

本目录保存角色建模时抓取的**上游原始数据**，只用于核对录入值是否与来源一致。它们不是规范，也不是运行时输入：没有代码或测试读取这些文件，数据以 `data/` 为准。

## 读取规则

- **不要整体读取**：83 个文件共约 9.9 MB，单个最大约 380 KB，整目录读完会占满上下文。
- 改动涉及某个角色时，先读[对应角色文档](../characters/README.md)的“资料来源”，需要核对具体数值再用 `grep` 或 `node -e` 取字段，例如 `node -e "const j=require('./docs/sources/<文件>');console.log(j.<字段>)"`。
- 不要为了“补全”而手工编辑快照；来源更新时新增一份带新版本号的文件，旧文件在对应角色文档不再引用后删除。
- 抓取脚本和中间产物放在被忽略的 `tmp/`，不提交。

## 命名规则

`<角色ID简名>-<来源>-<版本>.json`：

| 来源 | 写法 | 版本取值 |
| --- | --- | --- |
| Nanoka 结构化角色资料 | `<角色>-nanoka-<版本含构建号>.json` | Nanoka 的 `版本+构建号`，如 `3.3.12+19520738` |
| 官方百科角色页 | `<角色>-official-<修订号>.json` | 词条修订号 |
| 官方百科专武页 | `<角色>-official-weapon-<修订号>.json` | 词条修订号 |

较大的来源数值表（供测试逐行比对）不放在这里，放 `tests/fixtures/<角色>-source-values.json`，见[建模手册第九节](../character-modeling-handbook.md#九来源与-verification)。

## 索引

新增、改名或删除快照时必须同步本表和对应角色文档的“资料来源”。“元数据”一列说明文件自身是否记录来源 URL 与抓取时间；没有的，来源见角色文档。

| 文件 | 角色 | 来源 | 版本/修订 | 抓取日期 | 元数据 | 角色文档 |
| --- | --- | --- | --- | --- | --- | --- |
| `aria-official-1797658045.json` | 爱芮 | 官方百科词条 1793 | 修订 `1797658045` | 2026-12-19 | 无（原始响应） | [aria](../characters/aria.md) |
| `banyue-nanoka-3.4.json` | 般岳 | Nanoka 角色 1471 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [banyue](../characters/banyue.md) |
| `banyue-official-1793886009.json` | 般岳 | 官方百科词条 1626 | 修订 `1793886009` | 2026-12-17 | 无（原始响应） | [banyue](../characters/banyue.md) |
| `banyue-official-weapon-1795614841.json` | 怒目金刚（般岳专武） | 官方百科词条 1721 | 修订 `1795614841` | 2026-12-17 | 无（原始响应） | [banyue](../characters/banyue.md) |
| `burnice-official-1797658330.json` | 柏妮思·怀特 | 官方百科词条 840 | 修订 `1797658330` | 2026-12-19 | 无（原始响应） | [burnice_white](../characters/burnice_white.md) |
| `ellen-nanoka-3.3.4+19304006.json` | 艾莲 | Nanoka 角色 1191 | `3.3.4+19304006` | 2026-10-10 | 无 | [ellen_joe](../characters/ellen_joe.md) |
| `evelyn-nanoka-3.3.12+19520738.json` | 伊芙琳 | Nanoka 角色 1321 | `3.3.12+19520738` | 2026-10-14 | `source` 字段 | [evelyn_chevalier](../characters/evelyn_chevalier.md) |
| `grace-nanoka-3.4.json` | 格莉丝 | Nanoka 角色 1181 | `3.4`（正式服） | 2026-12-20 | 无（原始响应） | [grace_howard](../characters/grace_howard.md) |
| `grace-official-1797594875.json` | 格莉丝 | 官方百科词条 150 | 修订 `1797594875` | 2026-12-20 | 无（原始响应） | [grace_howard](../characters/grace_howard.md) |
| `grace-official-weapon-1795706585.json` | 嵌合编译器（格莉丝专武） | 官方百科词条 214 | 修订 `1795706585` | 2026-12-20 | 无（原始响应） | [grace_howard](../characters/grace_howard.md) |
| `harumasa-nanoka-3.3.12+19520738.json` | 浅羽悠真 | Nanoka 角色 1201 | `3.3.12+19520738` | 2026-10-13 | `source` 字段 | [asaba_harumasa](../characters/asaba_harumasa.md) |
| `harumasa-nanoka-3.4.json` | 浅羽悠真 | Nanoka 角色 1201 | `3.4` | 2026-12-17 | 无 | [asaba_harumasa](../characters/asaba_harumasa.md) |
| `harumasa-official-1793886315.json` | 浅羽悠真 | 官方百科词条 997 | 修订 `1793886315` | 2026-12-17 | 无 | [asaba_harumasa](../characters/asaba_harumasa.md) |
| `harumasa-weapon-nanoka-3.4.json` | 残心青囊 | Nanoka 音擎 14120 | `3.4` | 2026-12-17 | 无 | [asaba_harumasa](../characters/asaba_harumasa.md) |
| `harumasa-official-weapon-1795607186.json` | 残心青囊 | 官方百科词条 991 | 修订 `1795607186` | 2026-12-17 | 无 | [asaba_harumasa](../characters/asaba_harumasa.md) |
| `nangongyu-nanoka-3.3.4+19304006.json` | 南宫羽 | Nanoka 角色 1511 | `3.3.4+19304006` | 2026-10-10 | 无 | [nangongyu](../characters/nangongyu.md) |
| `nangongyu-official-1797609880.json` | 南宫羽 | 官方百科词条 1852 | 修订 `1797609880` | 2026-12-19 | 无（原始响应） | [nangongyu](../characters/nangongyu.md) |
| `nekomata-nanoka-3.3.12+19520738.json` | 猫又 | Nanoka 角色 1021 | `3.3.12+19520738` | 2026-10-13 | `source` 字段 | [nekomata](../characters/nekomata.md) |
| `nekomata-official-1785926798.json` | 猫又 | 官方百科词条 378 | 修订 `1785926798` | 2026-12-13 | 无（原始响应） | [nekomata](../characters/nekomata.md) |
| `orphie-nanoka-3.4.json` | 奥菲丝&「鬼火」 | Nanoka 角色 1301 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [orphie_magusa](../characters/orphie_magusa.md) |
| `orphie-official-1793184340.json` | 奥菲丝&「鬼火」 | 官方百科词条 1501 | 修订 `1793184340` | 2026-12-19 | 无（原始响应） | [orphie_magusa](../characters/orphie_magusa.md) |
| `orphie-official-weapon-1795614277.json` | 嚣枪喧焰（奥菲丝专武） | 官方百科词条 1586 | 修订 `1795614277` | 2026-12-19 | 无（原始响应） | [orphie_magusa](../characters/orphie_magusa.md) |
| `promeia-official-1794576043.json` | 普罗米娅 | 官方百科词条 1926 | 修订 `1794576043` | 2026-12-12 | 无（原始响应） | [promeia](../characters/promeia.md) |
| `promeia-nanoka-3.4.json` | 普罗米娅 | Nanoka 角色 1541 | `3.4`（正式服） | 2026-12-12 | 无（原始响应） | [promeia](../characters/promeia.md) |
| `severian-nanoka-3.4.3+20291004.json` | 赛维里安·洛威尔 | Nanoka 角色 1631 | `3.4.3+20291004` | 2026-11-18 | 无 | [severian_lowell](../characters/severian_lowell.md) |
| `severian-official-1794906819.json` | 赛维里安·洛威尔 | 官方百科词条 2217 | 修订 `1794906819` | 2026-11-18 | 无（原始响应） | [severian_lowell](../characters/severian_lowell.md) |
| `severian-official-weapon-1794632419.json` | 禁罪囚笼（赛维里安专武） | 官方百科词条 2305 | 修订 `1794632419` | 2026-11-18 | 无（原始响应） | [severian_lowell](../characters/severian_lowell.md) |
| `sunbringer-official-1796207825.json` | 挽昼 | 官方百科词条 2290 | 修订 `1796207825` | 2026-12-03 | 无（原始响应） | [sunbringer](../characters/sunbringer.md) |
| `sunbringer-official-weapon-1796178443.json` | 蜃炎梦火（挽昼专武） | 官方百科词条 2330 | 修订 `1796178443` | 2026-12-03 | 无（原始响应） | [sunbringer](../characters/sunbringer.md) |
| `sunbringer-nanoka-3.4.json` | 挽昼 | Nanoka 角色 1601 | `3.4`（正式服） | 2026-12-03 | 无（原始响应） | [sunbringer](../characters/sunbringer.md) |
| `dragonfire-mirage-nanoka-3.4.json` | 蜃炎梦火 | Nanoka 音擎 14160 | `3.4`（正式服） | 2026-12-03 | 无（原始响应） | [sunbringer](../characters/sunbringer.md) |
| `juhufu-nanoka-3.4.json` | 橘福福 | Nanoka 角色 1391 | `3.4`（正式服） | 2026-12-05 | 无（原始响应） | [teammates](../characters/teammates.md) |
| `kafka-nanoka-3.4.json` | 卡芙卡 | Nanoka 角色 1651 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [kafka](../characters/kafka.md)、[teammates](../characters/teammates.md) |
| `kafka-official-1796535871.json` | 卡芙卡 | 官方百科词条 2296 | 修订 `1796535871` | 2026-12-19 | 无（原始响应） | [kafka](../characters/kafka.md)、[teammates](../characters/teammates.md) |
| `robin-nanoka-3.4.json` | 知更鸟 | Nanoka 角色 1661 | `3.4`（正式服） | 2026-12-05 | 无（原始响应） | [teammates](../characters/teammates.md) |
| `robin-official-1796356867.json` | 知更鸟 | 官方百科词条 2293 | 修订 `1796356867` | 2026-12-05 | 无（原始响应） | [teammates](../characters/teammates.md) |
| `robin-official-weapon-1796178526.json` | 星韵流彩（知更鸟专武） | 官方百科词条 2333 | 修订 `1796178526` | 2026-12-05 | 无（原始响应） | [teammates](../characters/teammates.md) |
| `starlight-billy-nanoka-3.4.json` | 星徽·比利 | Nanoka 角色 1531 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [starlight_billy](../characters/starlight_billy.md) |
| `starlight-billy-official-1794576032.json` | 星徽·比利 | 官方百科词条 1927 | 修订 `1794576032` | 2026-12-17 | 无（原始响应） | [starlight_billy](../characters/starlight_billy.md) |
| `starlight-billy-official-weapon-1795620066.json` | 辉骑面铠（星徽·比利专武） | 官方百科词条 2002 | 修订 `1795620066` | 2026-12-17 | 无（原始响应） | [starlight_billy](../characters/starlight_billy.md) |
| `starry-melody-nanoka-3.4.json` | 星韵流彩 | Nanoka 音擎 14166 | `3.4`（正式服） | 2026-12-05 | 无（原始响应） | [teammates](../characters/teammates.md) |
| `vivian-nanoka-3.4.json` | 薇薇安·班希 | Nanoka 角色 1331 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [vivian](../characters/vivian.md) |
| `vivian-official-1797609837.json` | 薇薇安·班希 | 官方百科词条 1276 | 修订 `1797609837` | 2026-12-19 | 无（原始响应） | [vivian](../characters/vivian.md) |
| `vivian-official-weapon-1795706518.json` | 飞鸟星梦（薇薇安专武） | 官方百科词条 1277 | 修订 `1795706518` | 2026-12-19 | 无（原始响应） | [vivian](../characters/vivian.md) |
| `xixifu-nanoka-3.4.json` | 希希芙 | Nanoka 角色 1521 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [xixifu](../characters/xixifu.md) |
| `xixifu-official-1793885928.json` | 希希芙 | 官方百科词条 1861 | 修订 `1793885928` | 2026-12-19 | 无（原始响应） | [xixifu](../characters/xixifu.md) |
| `xixifu-official-weapon-1795620040.json` | 鳞齿寻踪（希希芙专武） | 官方百科词条 1941 | 修订 `1795620040` | 2026-12-19 | 无（原始响应） | [xixifu](../characters/xixifu.md) |
| `yanagi-official-1793886390.json` | 月城柳 | 官方百科词条 916 | 修订 `1793886390` | 2026-12-12 | 无（原始响应） | [tsukishiro_yanagi](../characters/tsukishiro_yanagi.md) |
| `yanagi-nanoka-3.4.json` | 月城柳 | Nanoka 角色 1221 | `3.4`（正式服） | 2026-12-12 | 无（原始响应） | [tsukishiro_yanagi](../characters/tsukishiro_yanagi.md) |
| `seed-official-1793886074.json` | 「席德」 | 官方百科词条 1499 | 修订 `1793886074` | 2026-12-17 | 无（原始响应） | [seed](../characters/seed.md) |
| `seed-official-weapon-1795614223.json` | 机巧心种（「席德」专武） | 官方百科词条 1553 | 修订 `1795614223` | 2026-12-17 | 无（原始响应） | [seed](../characters/seed.md) |
| `seed-nanoka-3.4.json` | 「席德」 | Nanoka 角色 1461 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [seed](../characters/seed.md) |
| `soldier-0-anby-nanoka-3.4.json` | 零号·安比 | Nanoka 角色 1381 | `3.4`（正式服） | 2026-12-20 | 无（原始响应） | [soldier_0_anby](../characters/soldier_0_anby.md) |
| `soldier-0-anby-official-1793886257.json` | 零号·安比 | 官方百科词条 1190 | 修订 `1793886257` | 2026-12-20 | 无（原始响应） | [soldier_0_anby](../characters/soldier_0_anby.md) |
| `soldier-0-anby-official-weapon-1795607256.json` | 牺牲洁纯（零号·安比专武） | 官方百科词条 1197 | 修订 `1795607256` | 2026-12-20 | 无（原始响应） | [soldier_0_anby](../characters/soldier_0_anby.md) |
| `cordis-germina-nanoka-3.4.json` | 机巧心种 | Nanoka 音擎 14146 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [seed](../characters/seed.md) |
| `yidhari-nanoka-3.4.json` | 伊德海莉 | Nanoka 角色 1051 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [yidhari](../characters/yidhari.md) |
| `yidhari-official-1792244616.json` | 伊德海莉 | 官方百科词条 1538 | 修订 `1792244616` | 2026-12-17 | 无（原始响应） | [yidhari](../characters/yidhari.md) |
| `yidhari-official-weapon-1795614745.json` | 海妖摇篮（伊德海莉专武） | 官方百科词条 1664 | 修订 `1795614745` | 2026-12-17 | 无（原始响应） | [yidhari](../characters/yidhari.md) |
| `yixuan-nanoka-3.4.json` | 仪玄 | Nanoka 角色 1371 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [yixuan](../characters/yixuan.md) |
| `yixuan-official-1793886112.json` | 仪玄 | 官方百科词条 1299 | 修订 `1793886112` | 2026-12-17 | 无（原始响应） | [yixuan](../characters/yixuan.md) |
| `yixuan-official-weapon-1795614266.json` | 青溟笼舍（仪玄专武） | 官方百科词条 1342 | 修订 `1795614266` | 2026-12-17 | 无（原始响应） | [yixuan](../characters/yixuan.md) |
| `zhu-yuan-official-1792245766.json` | 朱鸢 | 官方百科词条 634 | 修订 `1792245766` | 2026-12-17 | 无（原始响应） | [zhu_yuan](../characters/zhu_yuan.md) |
| `zhu-yuan-official-weapon-1795580038.json` | 防暴者Ⅵ型（朱鸢专武） | 官方百科词条 211 | 修订 `1795580038` | 2026-12-17 | 无（原始响应） | [zhu_yuan](../characters/zhu_yuan.md) |
| `zhu-yuan-nanoka-3.4.json` | 朱鸢 | Nanoka 角色 1241 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [zhu_yuan](../characters/zhu_yuan.md) |
| `nicole-official-1792249175.json` | 妮可 | 官方百科词条 80 | 修订 `1792249175` | 2026-12-19 | 无（原始响应） | [nicole](../characters/nicole.md) |
| `nicole-official-weapon-1749174002.json` | 聚宝箱（妮可专武） | 官方百科词条 217 | 修订 `1749174002` | 2026-12-19 | 无（原始响应） | [nicole](../characters/nicole.md) |
| `nicole-nanoka-3.4.json` | 妮可 | Nanoka 角色 1031 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [nicole](../characters/nicole.md) |
| `soukaku-official-1793886502.json` | 苍角 | 官方百科词条 227 | 修订 `1793886502` | 2026-12-19 | 无（原始响应） | [soukaku](../characters/soukaku.md) |
| `soukaku-official-weapon-1749174226.json` | 含羞恶面（苍角专武） | 官方百科词条 215 | 修订 `1749174226` | 2026-12-19 | 无（原始响应） | [soukaku](../characters/soukaku.md) |
| `soukaku-nanoka-3.4.json` | 苍角 | Nanoka 角色 1131 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [soukaku](../characters/soukaku.md) |
| `lucy-official-1793770554.json` | 露西 | 官方百科词条 493 | 修订 `1793770554` | 2026-12-19 | 无（原始响应） | [lucy](../characters/lucy.md) |
| `lucy-official-weapon-1737351201.json` | 好斗的阿炮（露西专武） | 官方百科词条 486 | 修订 `1737351201` | 2026-12-19 | 无（原始响应） | [lucy](../characters/lucy.md) |
| `lucy-nanoka-3.4.json` | 露西 | Nanoka 角色 1151 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [lucy](../characters/lucy.md) |
| `pan-yinhu-official-1793199168.json` | 潘引壶 | 官方百科词条 1300 | 修订 `1793199168` | 2026-12-19 | 无（原始响应） | [pan_yinhu](../characters/pan_yinhu.md) |
| `pan-yinhu-official-weapon-1749220700.json` | 震元奇枢（潘引壶专武） | 官方百科词条 1345 | 修订 `1749220700` | 2026-12-19 | 无（原始响应） | [pan_yinhu](../characters/pan_yinhu.md) |
| `pan-yinhu-nanoka-3.4.json` | 潘引壶 | Nanoka 角色 1421 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [pan_yinhu](../characters/pan_yinhu.md) |
| `zhao-official-1792246619.json` | 照 | 官方百科词条 1686 | 修订 `1792246619` | 2026-12-19 | 无（原始响应） | [zhao](../characters/zhao.md) |
| `zhao-official-weapon-1795619991.json` | 半糖雪兔（照专武） | 官方百科词条 1753 | 修订 `1795619991` | 2026-12-19 | 无（原始响应） | [zhao](../characters/zhao.md) |
| `zhao-nanoka-3.4.json` | 照 | Nanoka 角色 1341 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [zhao](../characters/zhao.md) |
| `caesar-king-official-1796389329.json` | 凯撒 | 官方百科词条 801 | 修订 `1796389329` | 2026-12-19 | 无（原始响应） | [caesar_king](../characters/caesar_king.md) |
| `caesar-king-official-weapon-1797431800.json` | 奔袭獠牙（凯撒专武） | 官方百科词条 799 | 修订 `1797431800` | 2026-12-19 | 无（原始响应） | [caesar_king](../characters/caesar_king.md) |
| `caesar-king-nanoka-3.4.json` | 凯撒 | Nanoka 角色 1071 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [caesar_king](../characters/caesar_king.md) |
| `robin-official-1796703224.json` | 知更鸟 | 官方百科词条 2293 | 修订 `1796703224` | 2026-12-19 | 无（原始响应） | [robin](../characters/robin.md) |
| `lucia-elowen-official-1792244631.json` | 卢西娅 | 官方百科词条 1533 | 修订 `1792244631` | 2026-12-19 | 无（原始响应） | [lucia_elowen](../characters/lucia_elowen.md) |
| `lucia-elowen-official-weapon-1795614304.json` | 铸梦炉歌（卢西娅专武） | 官方百科词条 1611 | 修订 `1795614304` | 2026-12-19 | 无（原始响应） | [lucia_elowen](../characters/lucia_elowen.md) |
| `lucia-elowen-nanoka-3.4.json` | 卢西娅 | Nanoka 角色 1451 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [lucia_elowen](../characters/lucia_elowen.md) |
| `qianxia-official-1793885991.json` | 千夏 | 官方百科词条 1791 | 修订 `1793885991` | 2026-12-19 | 无（原始响应） | [qianxia](../characters/qianxia.md) |
| `qianxia-official-weapon-1795620000.json` | 思络成歌（千夏专武） | 官方百科词条 1826 | 修订 `1795620000` | 2026-12-19 | 无（原始响应） | [qianxia](../characters/qianxia.md) |
| `qianxia-nanoka-3.4.json` | 千夏 | Nanoka 角色 1491 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [qianxia](../characters/qianxia.md) |
| `yaojiayin-official-1793184239.json` | 耀嘉音 | 官方百科词条 1109 | 修订 `1793184239` | 2026-12-19 | 无（原始响应） | [yaojiayin](../characters/yaojiayin.md) |
| `yaojiayin-official-weapon-1795607231.json` | 玲珑妆匣（耀嘉音专武） | 官方百科词条 1107 | 修订 `1795607231` | 2026-12-19 | 无（原始响应） | [yaojiayin](../characters/yaojiayin.md) |
| `yaojiayin-nanoka-3.4.json` | 耀嘉音 | Nanoka 角色 1311 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [yaojiayin](../characters/yaojiayin.md) |
| `youye-official-1796214506.json` | 浮波柚叶 | 官方百科词条 1386 | 修订 `1796214506` | 2026-12-19 | 无（原始响应） | [youye](../characters/youye.md) |
| `youye-official-weapon-1795614250.json` | 狸法七变化（浮波柚叶专武） | 官方百科词条 1463 | 修订 `1795614250` | 2026-12-19 | 无（原始响应） | [youye](../characters/youye.md) |
| `youye-nanoka-3.4.json` | 浮波柚叶 | Nanoka 角色 1411 | `3.4`（正式服） | 2026-12-19 | 无（原始响应） | [youye](../characters/youye.md) |
| `rina-official-1785926836.json` | 丽娜 | 官方百科词条 316 | 修订 `1785926836` | 2026-12-20 | 无（原始响应） | [rina](../characters/rina.md) |
| `rina-official-weapon-1749173959.json` | 啜泣摇篮（丽娜专武） | 官方百科词条 218 | 修订 `1749173959` | 2026-12-20 | 无（原始响应） | [rina](../characters/rina.md) |
| `rina-nanoka-3.4.json` | 丽娜 | Nanoka 角色 1211 | `3.4`（正式服） | 2026-12-20 | 无（原始响应） | [rina](../characters/rina.md) |
| `riot-suppressor-mark-vi-nanoka-3.4.json` | 防暴者Ⅵ型 | Nanoka 音擎 14124 | `3.4`（正式服） | 2026-12-17 | 无（原始响应） | [zhu_yuan](../characters/zhu_yuan.md) |

其余角色（简、佩洛伊斯等）没有保存快照；它们的来源见各自角色文档。
