# ZZZ Calculator 项目工作入口

状态：现行协作规范。核对日期：2026-12-29；基准提交：`e8588bf25ef5e84208066379b07a7566fca96276`。

## 项目概览

绝区零面板与伤害计算器。Vue 3 工作台在浏览器本地计算和优化，账号、库存、配装与计算选择保存在 IndexedDB 和 localStorage。Node 提供目录、静态资源、维护接口、Enka 代理及受控服务。

`/` 工作台 · `/discs` 仓库 · `/accounts` 账号 · `/import` 导入 · `/settings` 设置。`/maintenance` 须开启维护功能，`/internal/scans` 为受保护的内部扫描记录页。

| 位置 | 职责 |
| --- | --- |
| `core/` | 计算、校验、规范化与优化器，不依赖 DOM、浏览器存储或 Node 文件系统 |
| `webapp/src/` | 组件、视图、样式、状态、运行时适配与浏览器 Worker |
| `backend/`、`data/` | 服务与业务目录。角色、技能、音擎、套装、增益、Boss、异常、Enka 映射及 `stat_rules.json` 属性规则 |
| `tests/`、`webapp/e2e/`、`benchmarks/` | Node 回归、真实浏览器场景与性能基准。前端单测与源码同目录 |
| `webapp/public/assets/`、`config/`、`scripts/`、`deploy/`、`.github/workflows/` | 资源、清单、构建校验和发布 |

## 全局规则

- 开工先核对工作树、分支、HEAD、已暂存和未暂存差异、新增文件与相关测试。保护用户改动和维护页保存的修改、删除，不用旧模板或测试覆盖现行目录。
- 先确定本轮范围、验收和停止条件，在授权内自主完成。讨论与只读审查不改文件。提交、推送、合并、部署分别按授权执行。连续执行到发布时，开工前一次性核对范围、依赖、权限和风险。
- 先核对用户决定、实现与来源。有冲突时记录证据和待核实项。仅影响结果的歧义或未定偏好才集中询问。文档任务不改代码或数据。
- 同一规则优先复用，行为不同只共享基础判断。删代码前核对调用方和兼容入口。行为修复、等价重构和性能实验分开验证。
- 角色交付核对机制、默认目标、技能组、Buff 归属和默认值、维护页、工作台、持久化、优化器及约定的头像、装备和 Enka 映射。
- 公式用独立算例验证生效和排除目标，覆盖受影响的普通计算、白盒、编译评分、固定套装、Worker 和优化器。界面检查真实尺寸、操作和保存回读，失败保留草稿，自动属性避免重复手输。

## 任务路由表

跨模块修改先查[架构与改动路径](docs/architecture.md)，确定规则归属、受影响的调用方和要保留的行为。

按实际影响选行，跨模块合并验证范围。只读相关章节，遇到重复问题先查[开发经验](docs/engineering-lessons.md)。测试名用 `npm run <脚本名>` 执行。

| 任务 | 先读 | 最低验证或记录 |
| --- | --- | --- |
| 按计划继续、验收或交接 | [当前台账](docs/refactoring-plan.md#queue)的目标卡、前置和最近日志 | 每小步按[记录格式](docs/refactoring-plan.md#format)更新，按实际改动补下列验证 |
| 角色、公式与共享计算 | [建模说明](docs/modeling.md)、[回归契约](docs/regression-contract.md)的计算、维护与优化器章节 | 相关聚焦测试，共享逻辑改动跑 `npm test`。新增或修订角色另读[手册](docs/character-modeling-handbook.md)、[制作指南](docs/character-authoring-guide.md)和[对应角色](docs/characters/README.md)，新角色用[模板](docs/characters/_template.md) |
| 优化器、Worker 与结果缓存 | [优化器契约](docs/regression-contract.md#优化器)、[账号隔离](docs/local-data.md#账号与优化任务隔离)、[结果缓存](docs/local-data.md#优化结果缓存) | `test:optimizer`、`test:optimizer-safety`、`test:optimizer-fuzz`、`test:browser-local-compute` 及构建后的真实 Worker。提速前后用相同输入比对完整前十和耗时 |
| 周期场地、Boss、音擎、套装 | [目录维护手册](docs/catalog-maintenance.md) | `test:field-buffs`、`test:boss-catalog`、`test:repository-integrity` 和手册列出的相关项 |
| 界面、维护、存储、仓库与导入 | 界面查[布局](docs/frontend-layout-contract.md)，数据查[本地数据](docs/local-data.md)，维护查[目录与维护](docs/regression-contract.md#目录与维护)。按需查[抓包](docs/packet-capture.md)、[导入格式](docs/import-format.md) | `test:webapp`、`build:webapp`，布局加 `test:layout`，维护写入加 `test:maintenance-browser` |
| CI/CD、部署或恢复 | [发布手册](docs/production-deployment-runbook.md)，按需查[控制面](deploy/production/README.md)和[恢复](deploy/production/RECOVERY.md) | `node scripts/validate-deployment-config.js`、`test:deployment-workflows`、`test:deployment-timeouts` |
| 纯文档 | [文档索引](docs/README.md) | 按[文档验收](docs/README.md#文档验收)检查，无需业务全测 |

## 审查与收尾

- 需要独立审查时，默认初审一次。修正后只复审原问题及直接影响，完成约定验证即收尾。仅有可复现的错误结果、数据损坏或串号、功能不可用、安全风险或验收失败才重开。其他建议留待后续。
- 并行前划分可写文件，主控核对合并后的差异和实测。交接写明分支与提交、改动、验证命令与结果、未覆盖项、禁区和下一步。
- 保留首次失败和复验条件。未运行、跳过或中断的检查不得记为通过。区分本地验证、PR 检查、主线 CI、生产晋级和线上核验。
- [任务进度](docs/refactoring-plan.md)、[可复用经验](docs/engineering-lessons.md)、[用户可见变化](docs/changelog.md)分开记录。业务规则只维护在对应主文档，变更行为或人工默认配置时同步。原始材料放 `tmp/` 或根目录 `.tmp_*`，不提交，不记录凭据或用户隐私。

## 文档地图

[文档分工及更新位置](docs/README.md#修改后更新哪里) · [来源快照](docs/sources/README.md)仅按字段核对 · [归档](docs/README.md#历史档案)仅追溯历史。
