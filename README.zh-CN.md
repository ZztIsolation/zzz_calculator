# ZZZ 计算器

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![在线使用](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%BF%E7%94%A8-zzzcaculator.top-2563eb.svg)](https://zzzcaculator.top)
[![配套扫描器](https://img.shields.io/badge/%E6%89%AB%E6%8F%8F%E5%99%A8-2.0.2%20%7C%20Helper%201.4.0-059669.svg)](https://github.com/ZztIsolation/ZZZ-Scanner.Next)

开源的《绝区零》角色面板、伤害白盒拆解与驱动盘配装优化工具。全部计算与优化都在你的浏览器本地运行，不上传账号或驱动盘库存数据。

**[在线直用：zzzcaculator.top](https://zzzcaculator.top)** · **[English](README.md)** · **[配套驱动盘扫描器 ZZZ-Scanner.Next](https://github.com/ZztIsolation/ZZZ-Scanner.Next)**

## 核心特点

- **纯浏览器本地算力，数据留在本机**：面板计算与多线程（Web Worker）驱动盘配装优化全部在浏览器端完成；账号、驱动盘与配装方案保存在本机 IndexedDB（`zzz-calculator-user-store`）及 localStorage 回退存储中，不上传服务器。
- **贴合实战的深度建模与伤害白盒**：已覆盖 46 位主控，细化到技能循环、影画、潜能觉醒、局内属性转换与队友增益，支持逐项查看伤害乘区，并由自动化回归持续校验数值。
- **三条游戏数据导入通道全打通**：支持 **Enka 公开展柜 UID 导入**、**原生 PktMon 抓包读取**（Helper `1.4.0` + 抓包引擎 `1.0.3`，不修改游戏内存）以及 **高速本地 OCR 扫盘**（Scanner `2.0.2`，1080p DXGI 实测约 5 盘/秒）。
- **多账号隔离与防误删保护**：支持多账号独立管理仓库，部分扫描或中途取消不会误删未扫到的旧盘，导入支持撤销与异常恢复。

## 界面预览

### 计算工作台、最优配装结果与伤害白盒

![ZZZ 计算器工作台与优化结果预览](docs/assets/workbench-preview.png)

### 统一驱动盘优化条件（主词条、局外下限与四件套效果）

![ZZZ 计算器优化条件设置预览](docs/assets/optimizer-conditions-preview.png)

## 玩家快速上手

1. 在电脑或手机浏览器打开 **[zzzcaculator.top](https://zzzcaculator.top)**，免注册直接使用。
2. 前往 **展柜（`/import`）** 输入 UID 拉取公开配装，或在 **驱动盘（`/discs`）** 通过 **[ZZZ-Scanner.Next](https://github.com/ZztIsolation/ZZZ-Scanner.Next)** 使用抓包 / OCR 扫盘或 JSON 导入完整仓库。
3. 回到 **计算工作台（`/`）** 选择角色、音擎、队友与技能循环，按需配置优化条件后点击 **开始优化** 即可对比并应用最优方案。

## 最近更新

- **2026-12-30 — 工作台模式切换条与自定义面板优化**　工作台顶部新增「驱动盘配装 / 自定义面板」快捷切换（与设置页同步，保持一屏零滚动）；自定义面板区分展示精度与精确原值，防止无修改失焦误改；套装选择升级为大图标双列可搜索面板并置顶带局内效果的 2 件套；「填入当前配装」同步带入 4 件套触发设置，新增一步「撤销重置」，并修复切换套装与恢复榜单时的陈旧状态。
- **2026-12-29 — 扫描器 2.0.2**　结合选中框、卡片网格与滚动过程判断实际翻行，避免滚动条微动时误停；迟到滚动与重复行先复核再推进，并要求完整覆盖后才允许清理未见盘。Helper 维持 `1.4.0`（协议 v5）。
- **2026-12-27 — 辅助默认输出轴、生命附伤与放宽默认主词条（待发布）**　更新 13 位辅助/副 C 的实战默认输出轴，补齐知更鸟、照与卢西娅的生命附加伤害及卡芙卡「掣电」定向加成，并将 12 位辅助的 4/5/6 号位默认主词条大幅放宽（仅保留柚叶 6 号位异常掌控、丽娜 5 号位穿透率，卡芙卡保持输出限制）。
- **2026-12-26 — 扫描器 2.0.1**　缩短驱动盘详情等待时间，减少仓库滚动次数。提速适用于本地游戏客户端，需使用 1920×1080 分辨率、100% 显示缩放和 DXGI 截图。
- **2026-12-26 — 多级优先级优化器、方案对比与浏览器白名单安全剪枝（待发布）**　优化器支持切换「伤害优先 / 属性优先」，动态门槛随技能等级、影画与潜能自动更新；新增方案对比弹窗与目标达标徽标，修正局外派生与覆盖率排名边界，并在浏览器 Worker 恢复严格白名单安全上界剪枝（约束版本 v4）。
- **2026-12-25 — 辅助共享增益与技能等级联动（待发布）**　统一 13 位辅助的主控与队友共享机制定义，支持技能等级联动与覆盖率跟随、千夏六影定向必暴期望、丽娜潜能同覆盖率以及队友卡芙卡感电施加者选择。
- **2026-12-23 — 新增妮可、丽娜、卡芙卡等十三位可选主控（待发布）**　开放妮可、苍角、露西、潘引壶、照、凯撒、知更鸟、卢西娅、千夏、耀嘉音、浮波柚叶、丽娜、卡芙卡作为可选主控（可见主控增至 46 位），主控时不再重复计入自身队友增益，并同步新增卡芙卡队友及其紊乱失衡易伤机制。

更早的发布和实现过程见[归档摘要](docs/archive)与[当前变更日志](docs/changelog.md)。

## 架构

- `core/`：跨平台计算、规范化、校验和优化器逻辑。
- `webapp/`：Vue 3 界面、浏览器存储、Worker 适配和本地导入/维护流程。
- `backend/`：目录/API/静态服务、本地维护、Enka 代理和运维接口。
- `data/`：正式目录和来源 fixture。账号、驱动盘、配装和计算选择保存在浏览器 IndexedDB `zzz-calculator-user-store` 及现有 localStorage fallback。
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
- `/api/calculate/*`、`/api/analysis/*`、`/api/optimize/*` 是开发/验证接口，生产返回 403；计算在浏览器执行。
- 已退役的 `/api/accounts*`、`/api/user-drive-discs*` 返回 410；用户数据属于浏览器本地。Enka 展柜导入另有运行配置门禁。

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

只改一个角色、公式、维护或优化行为时，优先运行 `package.json` 中的聚焦脚本。`npm run test:layout` 会构建应用，并用 Chromium 检查桌面、缩放桌面和移动端容器。

## 生产发布

`main` CI 负责验证并生成同一完整 SHA 的不可变产物。生产只由仓库所有者显式运行 **Promote deploy**，使用 `force=false` 晋级；普通推送 `main` 永远不会直接部署。请使用[生产发布手册](docs/production-deployment-runbook.md)、[部署控制面说明](deploy/production/README.md)和[恢复手册](deploy/production/RECOVERY.md)。GitHub Pages 是手动备用，通过 `npm run build:pages` 和 `.github/workflows/pages.yml` 发布。

## 扫描器集成

当前正式线为 ZZZ Scanner Next `2.0.2`、Helper `1.4.0`（协议 v5，支持原生 PktMon 抓包引擎 `1.0.3` 与屏幕扫描 OCR；OCR 与抓包均要求 Helper `1.4.0` 及以上，旧版 Helper `1.3.1` 保留协议 v4 升级路径），使用 schema-v3 扫描器清单与 schema-v1 助手/抓包清单。其他显示或截图环境沿用 1.0.54 的扫描方式。网页数据保持本地；Helper 负责 `zzz-scanner://` 桥接和包生命周期。当前支持、哈希、下载地址和兼容范围以 `config/scanner-manifest.json`、`config/helper-manifest.json`、`config/capture-manifest.json` 以及 [ZZZ-Scanner.Next 仓库](https://github.com/ZztIsolation/ZZZ-Scanner.Next)为准。[1.0.43 验收证据](docs/archive/scanner-integration-1.0.43.md)只用于历史追溯。

## 第三方服务与致谢

“展柜数据导入”使用 [Enka.Network](https://enka.network/) 提供的绝区零公开角色展柜 API。感谢其[绝区零 API 文档](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md)及[上游仓库](https://github.com/EnkaNetwork/API-docs)；生成后的本地映射在 `data/enka_zzz_mapping.json` 记录来源修订。

ZZZ 计算器是独立项目，与 Enka.Network 及 HoYoverse 没有官方隶属、合作或背书关系。使用上游映射前仍需确认再分发边界。

## 文档

- [文档索引](docs/README.md)：按任务列出全部现行规范、角色专题、部署手册和历史档案。

计算器模型、公开数据、前后端代码、示例、测试和发布脚本均在本仓库维护。Coding assistant 的项目入口见 [AGENTS.md](AGENTS.md)。

## 许可证

本仓库的自研源代码采用 [MIT 许可证](LICENSE)开源。

仓库中包含的游戏相关美术素材（如 `webapp/public/assets/` 下的图标与图片）、角色/道具名称及原始游戏数据版权仍归 HoYoverse / 米哈游所有，不包含在上述 MIT 授权范围内；Enka.Network 上游映射与第三方服务的再分发边界见上方[第三方服务与致谢](#第三方服务与致谢)。
