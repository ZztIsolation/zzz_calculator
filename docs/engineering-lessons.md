# 开发经验

状态：按需查阅。核对日期：2026-12-29；基准提交：`d249927dbd5e0a1a64469ab52f68ab0bb38e7076`。

只收录能改变下次做法的已验证经验。同类问题更新原条目，保留触发条件、做法和证据。业务规则以链接中的主文档为准。

| 遇到的问题 | 下次先做什么 | 证据 |
| --- | --- | --- |
| 相同输入偶尔慢几十倍 | 同时记录评分方式、选择原因和实际检查量。两种评分方式能跳过的组合数不同时，只测单次评分不足以做选择。分开验证数值一致性和测速，保留慢样本 | [混合搜索试验](refactoring-plan.md#log-0524) · [最低攻击力慢例](refactoring-plan.md#log-0546) |
| 小仓穷举全过，大仓仍漏掉第一名 | 先确认用例真的启用了新上界。让预热盘达不到增益门槛，但让另一组搭配刚好越过门槛，再与普通计算逐套对照 | [贯穿力反例](refactoring-plan.md#log-0509) · [固定套装回归](../tests/fixtures/optimizer-linear.js) |
| 固定评分编译成功，求值时才暴露漏参 | 用能触发目标属性读取的算例调用精算和上界。两次调用复用结果对象，须先取出数值，再与通用评分比较。故意漏掉加成应能让测试失败 | [异放回归](../tests/aria-damage.test.js) · [复验](refactoring-plan.md#log-0567) |
| 目录更新后，旧榜仍显示有效 | 用相同库存只改一项基础属性，验证第一名能互换、旧榜失效且自选配置保留。界面摘要可能漏掉计算输入 | [反例](archive/refactoring-plan-through-2026-12-29.md#log-0493) · [缓存规则](local-data.md#优化结果缓存) |
| 异常消息让进度归零或临时榜可保存 | 在进度数值和完成设置中分别注入异常值。核对坏进度被忽略、错误终态清空临时榜、上次成功缓存仍可恢复 | [消息回归](../webapp/src/workers/optimizerProtocol.test.ts) · [状态回归](../webapp/src/stores/optimizer.test.ts) |
| 临时榜、终榜和缓存有相似校验 | 复用盘号和槽位判断。用同一混合样本分别验证忽略坏进度、拒绝错误终榜、恢复缓存中可用的方案 | [分层用例](archive/refactoring-plan-through-2026-12-29.md#task-r20) |
| 搜索更快，但可能漏掉合法组合 | 小仓用普通计算独立穷举，核对每套的盘号、名次、得分和目标值。固定 12 个候选，只调下限，分别留下 9、10、11 套达标方案，覆盖同分场景 | [边界用例](../tests/optimizer-objectives.test.js) · [优化器契约](regression-contract.md#优化器) |
| 同样盘数，搜索耗时相差很大 | 先比各号位有效候选和计划数，再交替测首次可见前十、完成与取消。曾有换序实验缩短总耗时却推迟首榜，未启用 | [压力基准](../benchmarks/optimizer-branch-pressure.mjs) · [实测](archive/refactoring-plan-through-2026-12-29.md#log-0482) |
| 并行后计划数偏大 | 区分跨套装累加和同一计划分片去重。固定时钟，对比空值、取消及合并前后的输入和输出 | [指标对照](archive/refactoring-plan-through-2026-12-29.md#log-0486) · [双 Worker 用例](../tests/optimizer-leaf-bound-guard.test.js) |
| 两个工作树分别通过验证 | 用双方实际改动和新增文件合成副本，重建后复验交界处，尤其检查旧版升级与真实 Worker | [合并复验](archive/refactoring-plan-through-2026-12-29.md#log-0462) |
| 换工作树或并发后出现偶发失败 | 核对 Git 索引、未跟踪文件、Worker 构建和端口。用原断言、原时限降低并发复跑，保留两次结果 | [隔离误差](archive/refactoring-plan-through-2026-12-29.md#log-0472) · [复验](refactoring-plan.md#log-0494) |
| 维护页保存不合法的号位，或清空后又恢复推荐 | 分别测缺省、明确清空、旧字段和错位属性。失败时核对磁盘、历史与版本号，修正后回读其他草稿字段 | [写入回归](../tests/agent-maintenance-api.test.js) · [维护规则](regression-contract.md#目录与维护) |
| CI 通过，线上版本仍待确认 | 沿同一主线提交核对产物、晋级记录、生产提交和公网回读，再补记发布状态 | [证据模板](production-deployment-runbook.md#证据模板) · [发布实例](refactoring-plan.md#log-0494) |
