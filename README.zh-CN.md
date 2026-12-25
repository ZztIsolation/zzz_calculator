# ZZZ 计算器

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

ZZZ 计算器是一个基于 Vue 3 和共享核心的绝区零工具，覆盖角色面板、伤害快照、驱动盘优化、本地仓库和扫描器导入。计算与优化在浏览器本地运行；Node 服务负责目录、静态资源、本地维护和受限集成。

在线使用：[zzzcaculator.top](https://zzzcaculator.top) · 语言：[English](README.md)

## 最近更新

- **2026-12-25 — 丽娜、卡芙卡与妮可的共享辅助机制（待发布）**　8 条队友增益引用主控共享定义，另 3 条因规则范围不同保持独立。丽娜潜能穿透与攻防换算使用相同覆盖率；卡芙卡队友感电延长新选默认关闭，可声明来源并保留旧存档选择。
- **2026-12-25 — 千夏与柚叶的共享辅助机制（待发布）**　两位角色的 11 条队友 Buff 现引用主控共享定义。千夏六影必暴保持招式定向，不增加全局暴击面板；柚叶的异常掌控增伤继续按现有局外口径计算。
- **2026-12-25 — 千夏和柚叶的共享辅助机制（待发布）**　11 条队友增益现引用主控共享定义。千夏六影必暴为招式定向加成，不再增加全局面板暴击率；柚叶攻击增益按核心等级取上限，异常掌控增伤仍按已建模的局外面板口径计算。
- **2026-12-25 — 继续统一辅助机制（待发布）**　苍角、潘引壶和凯撒的主控与队友条目共用机制定义。潘引壶一影随气绝状态与覆盖率联动；苍角冰伤仍独立于涡流攻击加成。
- **2026-12-24 — 辅助增益（待发布）**　知更鸟和耀嘉音作主控时，增益随所选特殊技等级变化。耀嘉音二影与核心共用初始攻击力和覆盖率。照二影给本人增加 20% 攻击力，给其他角色增加 15%。
- **2026-12-23 — 丽娜、卡芙卡等十三位角色可作主控（待发布）**　妮可、苍角、露西、潘引壶、照、凯撒、知更鸟、卢西娅、千夏、耀嘉音、浮波柚叶、丽娜、卡芙卡可用于伤害计算和驱动盘优化，默认各算一次失衡终结技。作为队友时的增益照旧，本人作主控时不会重复吃自己的队友增益。露西队友的[加油！]可按她的初始攻击力计算（默认仍为 +600）。潘引壶专武「震元奇枢」改为只加成强化特殊技和终结技。卡芙卡同时新增为队友，含紊乱特殊失衡易伤；她作主控时，默认伤害包含终结技触发的极性紊乱。
- **2026-12-23 — 账号切换、扫描导入与优化结果**　切换账号后，工作台会清除上一账号的伤害和面板。扫描不完整时保留未扫到的驱动盘。导入已保存但页面刷新失败时，点击「重新加载」即可，无需重复导入。修复了同一套最优配装保存后偶尔显示为 99.9% 的问题。
- **2026-12-20 至 2026-12-21 — 驱动盘优化条件**　现在可以在同一窗口调整主词条、局外面板最低值和四件套效果。刚好达到面板下限的方案不再被误排除。四件套效果切换到手动设置后，不再沿用旧参数。零号·安比和格莉丝默认不再限定额外二件套。
- **2026-12-20 — 新增零号·安比与格莉丝主控、3.4 潜能觉醒与脉冲固定异放**　工作台与驱动盘优化器现已开放零号·安比（电强攻，支持局内暴伤转追击暴伤、潜能 P1–P6 与牺牲洁纯联动）与格莉丝（电异常，支持潜能 P1–P6、感电增伤与脉冲手雷固定 357% 异放），可见主控增至 33 名，同步补齐两位队友增益与 Enka 导入映射。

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

当前正式线为 ZZZ Scanner Next `1.0.54`、Helper `1.4.0`（协议 v5，支持原生 PktMon 抓包引擎 `1.0.3` 与屏幕扫描 OCR；OCR 与抓包均要求 Helper `1.4.0` 及以上，旧版 Helper `1.3.1` 保留协议 v4 升级路径），使用 schema-v3 扫描器清单与 schema-v1 助手/抓包清单。Scanner 1.0.54 强化了 OCR 数值/槽位/副属性校验、视口连续性、回顶与延迟详情确认、跨进程输入互斥保护，以及与计算器接收端配合的仓库覆盖与防误删校验。网页数据保持本地；Helper 负责 `zzz-scanner://` 桥接和包生命周期。当前支持、哈希、下载地址和兼容范围以 `config/scanner-manifest.json`、`config/helper-manifest.json`、`config/capture-manifest.json` 以及 [ZZZ-Scanner.Next 仓库](https://github.com/ZztIsolation/ZZZ-Scanner.Next)为准。[1.0.43验收证据](docs/archive/scanner-integration-1.0.43.md)只用于历史追溯。

## 第三方服务与致谢

“展柜数据导入”使用 [Enka.Network](https://enka.network/) 提供的绝区零公开角色展柜 API。感谢其[绝区零 API 文档](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md)及[上游仓库](https://github.com/EnkaNetwork/API-docs)；生成后的本地映射在 `data/enka_zzz_mapping.json` 记录来源修订。

ZZZ 计算器是独立项目，与 Enka.Network 及 HoYoverse 没有官方隶属、合作或背书关系。使用上游映射前仍需确认再分发边界。

## 文档

- [文档索引](docs/README.md)：按任务列出全部现行规范、角色专题、部署手册和历史档案。

计算器模型、公开数据、前后端代码、示例、测试和发布脚本均在本仓库维护。Coding assistant 的项目入口见 [AGENTS.md](AGENTS.md)。

## 许可证

本仓库的自研源代码采用 [MIT 许可证](LICENSE)开源。

仓库中包含的游戏相关美术素材（如 `webapp/public/assets/` 下的图标与图片）、角色/道具名称及原始游戏数据版权仍归 HoYoverse / 米哈游所有，不包含在上述 MIT 授权范围内；Enka.Network 上游映射与第三方服务的再分发边界见上方[第三方服务与致谢](#第三方服务与致谢)。
