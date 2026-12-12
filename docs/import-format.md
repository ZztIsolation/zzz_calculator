# 账号快照开放导入导出格式（游戏数字 ID）

状态：现行规范。核对日期：2026-12-06；基准提交：`6ca4bf9`。

本文档定义计算器对外公开的 `zzz-calculator-account-snapshot` v1 JSON 交换格式。所有代理人、音擎、驱动盘套装/装备与词条均使用游戏官方数字 ID，外部导出工具与本地抓包无需维护计算器私有字符串 ID，也不必因新版本驱动盘或角色更新而阻塞导出。

## 1. 顶层结构

```json
{
  "format": "zzz-calculator-account-snapshot",
  "version": 1,
  "exportedAt": "2026-12-06T12:00:00.000Z",
  "source": {
    "name": "your-exporter",
    "version": "1.0.0",
    "kind": "packet-capture"
  },
  "account": {
    "uid": "1302309616"
  },
  "skillLevelMode": "base",
  "driveDiscs": [],
  "wEngines": [],
  "agents": []
}
```

- `format`（必填）：固定 `"zzz-calculator-account-snapshot"`。
- `version`（必填）：固定整数 `1`。
- `exportedAt`（可选）：ISO-8601 时间字符串。
- `source`（可选）：字符串或 `{ name, version?, kind? }`，用于记录来源工具名称与类型。
- `account`（可选）：`{ uid?, server?, label? }`，其中 `uid` 用于同账号实例匹配与来源追踪，不会改写既有 Enka UID 绑定。
- `skillLevelMode`（可选）：`"base"`（默认）或 `"effective"`。
  - `"base"`：传入不含 3/5 影画 `+2/+4` 加成的原始技能等级（1–12，与游戏网络数据包及 Enka 一致），导入时按影画等级自动补加并上限夹紧为 16。
  - `"effective"`：传入已含影画加成的最终显示等级（1–16），导入时直接使用不再重复加成。
- `driveDiscs` / `wEngines` / `agents`：均按域分桶且为可选数组（至少提供 `driveDiscs` 或 `agents` 之一）。**省略某键表示不涉及该类数据**；解析器忽略未知扩展字段以保持前向兼容。

## 2. 驱动盘 `driveDiscs[]`

```json
{
  "id": "disc_10023456",
  "uid": "10023456",
  "equipmentId": 34241,
  "level": 15,
  "locked": true,
  "trash": false,
  "mainStat": { "propertyId": 11103, "value": 2200 },
  "subStats": [
    { "propertyId": 20103, "value": 4.8, "rolls": 2 },
    { "propertyId": 21103, "value": 14.4, "rolls": 3 }
  ]
}
```

- `id`（必填）：本文件内唯一引用键。
- `uid`（可选）：游戏内真实装备实例 UID；提供后支持跨次导入精准识别同一张盘（例如 `+0 → +15` 强化追踪），不提供则按内容指纹去重。
- 套装与规格（以下二选一即可；同时提供时交叉校验一致性）：
  - `equipmentId`：5 位官方驱动盘装备数字 ID（例如 `34241` = 套装 `34200`、稀有度位 `4→S` / `3→A` / `2→B`、槽位 `1`）；
  - `setId`（官方套装数字 ID，如 `34200` 荆棘玫瑰、`34400` 赤翼夜曲）+ `slot`（1–6）+ `rarity`（`"S" | "A" | "B"`）。
  - 若数字套装 ID 尚未被当前目录收录，系统会以 `game-set-<setId>` 暂存并保留 `gameSetId`，待目录更新后自动对齐为正式套装。
- `level`（必填）：整数 `0..maxLevel`（`S=15 / A=12 / B=9`）。
- `locked` / `trash`（可选）：布尔值；省略 `locked` 时合并已有盘会保留原锁定状态。
- `mainStat` / `subStats[]`（`subStats` 最多 4 条）：
  - `propertyId`：官方词条数字 ID（`11102`–`32303`，与 [data/enka_zzz_mapping.json](../data/enka_zzz_mapping.json) 一致）；也兼容直接传 `stat` 键名。
  - `value`：游戏面板直观数值（百分比直接写百分比数，例如暴击率 `4.8` 表示 `4.8%`，大攻击 `30` 表示 `30%`，固定生命 `2200` 表示 `+2200`）。
  - `rolls`（可选，副词条总条数 `1..6`，即初始 1 + 强化次数）：对于 S 级驱动盘已知副词条，省略 `value` 时可仅凭 `rolls` 自动反算精确值。

## 3. 音擎 `wEngines[]`（可选）

```json
{
  "id": "we_2001",
  "uid": "2001",
  "wEngineId": 14143,
  "level": 60,
  "modification": 5,
  "phase": 1,
  "locked": true
}
```

- `id`（必填）：本文件内唯一引用键。
- `wEngineId`（必填）：官方音擎数字 ID（例如 `14143` 云霓孤光）。
- `level`（可选，`0..60`）、`modification`（可选，突破 `0..5`）、`phase`（可选，精炼/升星 `1..5`）、`locked`（可选）。

## 4. 代理人 `agents[]`

```json
{
  "agentId": 1041,
  "level": 60,
  "promotion": 5,
  "mindscape": 3,
  "coreSkill": "F",
  "potential": 3,
  "skillLevelMode": "base",
  "skills": {
    "basic": 11,
    "dodge": 10,
    "assist": 10,
    "special": 12,
    "chain": 12
  },
  "equipped": {
    "wEngineRef": "we_2001",
    "driveDiscRefs": {
      "1": "disc_10023456"
    }
  }
}
```

- `agentId`（必填）：官方代理人数字 ID（例如 `1041` 11号、`1091` 星见雅、`1311` 耀嘉音）。支持主 C 目录角色与仅收录在队友 Buff 目录的角色（后者记入队友历史与驱动盘配装，供工作台 Buff 自动同步影画/团队音擎/四件套，不写入主 C 配置）；既未建模也未进队友目录的角色会自动跳过并在预览中提示，不阻断整包导入。
- `level`（可选，`1..60`）、`promotion`（可选，`0..5`）、`mindscape`（可选，影画 `0..6`）。
- `coreSkill`（可选）：`"none" | "A".."F"` 或整数 `0..6`。
- `potential`（可选）：潜能等级非负整数；无潜能系统角色传入正数时忽略并提示，超过角色上限时自动夹紧并提示，省略时保留原值。
- `skills`（可选）：`{ basic?, dodge?, assist?, special?, chain? }`，缺项保留原值。
- `equipped`（可选）：
  - 音擎支持通过 `wEngineRef` 引用顶层 `wEngines[].id`（或 `uid`），也支持直接内联 `wEngine: { wEngineId, level?, modification?, phase? }`；未收录的音擎跳过并保留原音擎。
  - `driveDiscRefs`：按槽位 `"1".."6"` 引用顶层 `driveDiscs[].id`（或 `uid`）；同一张盘不得同时分配给多个角色，槽位必须与盘体一致。

## 5. 覆盖与保留边界

- **会更新**：角色等级、影画、核心技、潜能、技能等级、成功映射的音擎，以及有穿戴引用时的驱动盘配装预设与自选槽位；同时按账号记录队友历史供局内 Buff 弹窗自动联动（与 Enka 历史按最新导入时间合并，无需绑定 Enka UID）。
- **会保留**：用户手动改过的队友与局内 Buff 覆盖、自定义伤害事件列表、敌人/Boss 配置、优化器设置、其他账号数据、既有驱动盘专属/排除锁以及 Enka UID 绑定与来源记录。
- **导出范围**：导出账号快照包含当前账号的全部驱动盘、已配置的主 C 角色，以及已入库的完整队友联动角色（合并账号快照与 Enka 历史并去重冲突盘位，实现跨设备往返）；既未建主 C 模型也未入队友目录的角色不落库、不透传导出。
- **可撤销**：导入通过账号级锁与两阶段事务落盘，失败自动回滚，支持在驱动盘仓库或导入面板一键撤销最近一次导入。

## 6. 相关文件与验证入口

- 核心实现：[core/game-id-mapping.js](../core/game-id-mapping.js)、[core/account-import/](../core/account-import/index.js)
- 事务与前端：[webapp/src/runtime/account-snapshot-import-transaction.ts](../webapp/src/runtime/account-snapshot-import-transaction.ts)、[webapp/src/components/AccountSnapshotImportPanel.vue](../webapp/src/components/AccountSnapshotImportPanel.vue)
- 验证入口：`npm run test:game-id-mapping`、`npm run test:account-snapshot-import`、[account-snapshot-import-transaction.test.ts](../webapp/src/runtime/account-snapshot-import-transaction.test.ts)、[account-snapshot-import.e2e.ts](../webapp/e2e/account-snapshot-import.e2e.ts)
