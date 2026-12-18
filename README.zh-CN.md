# ZZZ 计算器

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

ZZZ 计算器是一个基于 Vue 3 和共享核心的绝区零工具，覆盖角色面板、伤害快照、驱动盘优化、本地仓库和扫描器导入。计算与优化在浏览器本地运行；Node 服务负责目录、静态资源、本地维护和受限集成。

语言： [English](README.md)

## 上传更新摘要

- **2026-12-18 — 开放并校准 3.4 第二期危局强袭战场地与 Boss Buff，同步局外面板取整与照额外能力拆分**：解禁 3.4 第二期危局强袭战（`2026-12-18 ~ 2027-01-01`）三条场地 Buff（「攻砭」「墟湮」「逆涌」）及全部四只 Boss 敌情（含火/电双弱点新版「异构·基塔布鲁·滞变畸兽」），按官方百科第 52 期与 Nanoka `3.5.2` 将「攻砭」火伤/锐化上调为 `25%/25%` 并重构「新生之结」第 52 期 Boss Buff（完美反制控制技失衡易伤 `+35%`、全队锐暴 `+30%`，失衡期额外锐暴 `+15%`，异常伤害 `-40%`）；同时包含局外生命上取整/攻击下取整、命破局外/局内贯穿力拆分、照额外能力独立拆分与 `/discs` 隐藏角色下拉过滤。
- **2026-12-17 — 驱动盘仓库与「从游戏导入」双模式弹窗体验精简、新老用户引导分流与文案纠偏**：去重双模式弹窗顶栏重复状态条与多余向导步骤，修复助手重启闪回断连、抓包超时切 OCR 死循环与预览重算提示遗漏；未连接助手按本机历史分流首次下载优先引导（下载即轮询装完自动连）与老用户自动唤起，确定性故障直出紧凑错误卡并折叠错误代码与诊断编号；修正存储配额、删除范围等误导性文案并统一「扫描助手 / 扫描器」中文表达；驱动盘页空仓收敛无双主按钮竞争，盘库升级副词条 `2×2` 对齐网格、组合副词条筛选、排序、动态槽位计数、跳页保页及拖拽 JSON 文件导入。
- **2026-12-17 — 助手版本单一事实源治理、双模式升级阻塞与误报修复、抓包设为默认首选项**：前端助手版本与下载地址统一由三份清单驱动并在弹窗/设置页动态刷新，修复旧版 `1.3.1` 升级阻塞、OCR 误报与重启确认缺失，抓包设为双模式默认首选项。
- **2026-12-16 — 全站 v3.1 界面与交互统一、工作台三栏与四步弹窗重构、双模式抓包默认开启及跨账号安全加固**：工作台升级为 `1580px` 零跳动三栏架构与视口纵向自适应布局（含纯耀变第 4 步原地紧凑编辑与非自选槽位换盘对比微标），重构左栏四步接力弹窗（居中头像网格选人、官方特性图标音擎浮层、宽屏三列同屏配队、三卡主从环境 Buff、内嵌中文招式库与全宽自定义循环表），将全站 Buff 与四件套界面覆盖率统一为 `0%–100%`（底层保持 `0–1`），建立明暗双主题语义令牌与全站 `tabular-nums` 数值对齐；校准怪物 1 位小数精确防御（`952.8 / 476.4 / 1588`）与 Boss 目标自动联动，升级 `1–12` 项无空缺伤害白盒、左侧推导浮窗、角色 `1:1` 头像与 32 套圆形驱动盘图标；全环境默认开启 `packetCaptureUiEnabled` 双模式游戏导入弹窗，升级顶栏快捷切号菜单与 `/discs`、`/import`、`/accounts` 及 `/settings`，加固跨标签页账号/优化结果隔离与空盘快照防清库，并将重型弹窗深度解耦懒加载及优化 `build:pages` CDN 优先下载与 SHA-256 本地缓存复用。
- **2026-12-11 — 原生抓包导入全链路接入、队友局内 Buff 联动、套装预设重构与边界加固**：暗发布接入 Windows 原生 PktMon 抓包导入双模式弹窗与 Helper 1.4.0 协议 v5（默认保持关闭与 OCR 主推），补齐丢包/超时完整度锁定安全合并、`datamine` + `nap` 统一协议热更、多标签页任务隔离、卸光驱动盘清脏状态与 `localStorage` 降级配额保护；全量 34 位可见队友接入游戏 ID 映射守护、工作台 Buff 自动联动与 A 类队友往返导出；驱动盘页「套装预设」升级为默认折叠摘要行 + 职业/属性筛选搜索，精简 `/import` 账号快照面板，并修复 `webapp/package-lock.json` 跨平台可选依赖以兼容 npm 11 `npm ci`。

更早的发布和实现过程见[归档摘要](docs/archive)与[当前变更日志](docs/changelog.md)。

## 架构

- `core/`：跨平台计算、规范化、校验和优化器逻辑。
- `webapp/`：Vue 界面、浏览器存储、Worker 适配和本地导入/维护流程。
- `backend/`：目录/API/静态服务、本地维护、Enka 代理和运维接口。
- `data/`：正式目录和来源fixture。账号、驱动盘、配装和计算选择保存在浏览器 IndexedDB `zzz-calculator-user-store` 及现有 localStorage fallback。
- `webapp/public/`：提交到仓库的图片和缩略图，生产环境不实时处理图片。

通用规则以[建模说明](docs/modeling.md)为准；新角色遵循[角色制作与维护指南](docs/character-authoring-guide.md)；长期行为以[回归契约](docs/regression-contract.md)验收。

## 环境与安装

- Node.js 20 或更高版本。
- 按锁文件安装根依赖和 WebApp 依赖：

```bash
npm install
npm --prefix webapp ci
```

## 本地运行

```bash
npm run build:webapp
PORT=8787 npm run serve
```

Windows PowerShell 使用 `$env:PORT='8787'; npm run serve`。准备完成的标准是监听器存在，并且 `/` 与 `/api/health` 返回 HTTP 200，健康结果为 `ok: true`、服务名为 `zzz_calculator`。

## 路由与数据边界

- `/` 是工作台；`/discs`、`/accounts`、`/import`、`/settings` 是 Vue 路由。
- `/maintenance` 只在维护开关开启时提供；`/internal/scans` 是受保护的运维路由。
- `/api/health`、`/api/meta`、`/api/catalog`、`/api/app-config` 是正常目录/服务接口。
- `/api/calculate/*`、`/api/analysis/*`、`/api/optimize/*` 是开发/验证接口，生产返回403；计算在浏览器执行。
- 已退役的 `/api/accounts*`、`/api/user-drive-discs*` 返回410；用户数据属于浏览器本地。Enka展柜导入另有运行配置门禁。

部署保持公开域名 `https://zzzcaculator.top`、浏览器存储键和对象仓库不变。本地维护只写入作者目录，不自动提交或部署。

## 测试与构建

```bash
npm test
npm run test:webapp
npm run test:layout
npm run build:webapp
npm run build:server
npm run build:pages
```

只改一个角色、公式、维护或优化行为时，优先运行 `package.json` 中的聚焦脚本。`npm run test:layout`会构建应用，并用 Chromium 检查桌面、缩放桌面和移动端容器。

## 生产发布

`main` CI负责验证并生成同一完整 SHA 的不可变产物。生产只由仓库所有者显式运行 **Promote deploy**，使用 `force=false` 晋级；普通推送 `main` 永远不会直接部署。请使用[生产发布手册](docs/production-deployment-runbook.md)、[部署控制面说明](deploy/production/README.md)和[恢复手册](deploy/production/RECOVERY.md)。GitHub Pages 是手动备用，通过 `npm run build:pages` 和 `.github/workflows/pages.yml` 发布。

## 扫描器集成

当前正式线为 ZZZ Scanner Next `1.0.53`、Helper `1.4.0`（协议 v5，支持原生 PktMon 抓包引擎 `1.0.3` 与屏幕扫描 OCR，OCR 最低兼容 Helper `1.3.1`），使用 schema-v3 扫描器清单与 schema-v1 助手/抓包清单。Scanner 1.0.53 在 1.0.52 滚轮前选中框基准确认的基础上新增 3.4 版本两套驱动盘（星之碑、赤翼夜曲）名称目录。网页数据保持本地；Helper负责 `zzz-scanner://` 桥接和包生命周期。当前支持、哈希、下载地址和兼容范围以 `config/scanner-manifest.json`、`config/helper-manifest.json`、`config/capture-manifest.json` 以及 [ZZZ-Scanner.Next 仓库](https://github.com/ZztIsolation/ZZZ-Scanner.Next)为准。[1.0.43验收证据](docs/archive/scanner-integration-1.0.43.md)只用于历史追溯。

## 第三方服务与致谢

“展柜数据导入”使用 [Enka.Network](https://enka.network/) 提供的绝区零公开角色展柜 API。感谢其[绝区零 API 文档](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md)及[上游仓库](https://github.com/EnkaNetwork/API-docs)；生成后的本地映射在 `data/enka_zzz_mapping.json` 记录来源修订。

ZZZ 计算器是独立项目，与 Enka.Network 及 HoYoverse 没有官方隶属、合作或背书关系。使用上游映射前仍需确认再分发边界。

## 文档

- [文档索引](docs/README.md)：按任务列出全部现行规范、角色专题、部署手册和历史档案。

计算器模型、公开数据、前后端代码、示例、测试和发布脚本均在本仓库维护。Coding assistant 的项目入口见 [AGENTS.md](AGENTS.md)。

## 许可证

本仓库的自研源代码采用 [MIT 许可证](LICENSE)开源。

仓库中包含的游戏相关美术素材（如 `webapp/public/assets/` 下的图标与图片）、角色/道具名称及原始游戏数据版权仍归 HoYoverse / 米哈游所有，不包含在上述 MIT 授权范围内；Enka.Network 上游映射与第三方服务的再分发边界见上方[第三方服务与致谢](#第三方服务与致谢)。
