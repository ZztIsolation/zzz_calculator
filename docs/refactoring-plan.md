# ZZZ Calculator 重构台账

状态：现行任务与交接。核对日期：2026-12-29；基准提交：`e8588bf25ef5e84208066379b07a7566fca96276`。

[当前任务](#queue) · [接手与交付](#workflow) · [记录格式](#format) · [最近交付](#log-0494) · [历史台账](archive/refactoring-plan-through-2026-12-29.md)

<a id="queue"></a>

## 执行总表

[#185 已发布](#log-0494)。归档时 115 项中有 114 项已验收，M08 暂缓。原任务和 LOG-0001 至 LOG-0493 保留在[历史快照](archive/refactoring-plan-through-2026-12-29.md#queue)，不重复计数。

| 任务 | 类型 | 优先级 | 风险 | 前置 | 状态 | 负责人 | 最近记录 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [R22 收口 R2 文档](#task-r22) | 文档 | P1 | 低 | R21、C12 | 已验收 | Codex | [LOG-0496](#log-0496) |
| [M08 容量确有压力时验证按角色拆分的可行性](#task-m08) | 调研 | P3 | 高 | M04、M07 | 暂缓 | Codex-复核 | [LOG-0197](archive/refactoring-plan-through-2026-12-29.md#log-0197) |

<a id="workflow"></a>

## 接手与交付

1. 先核对工作树、分支、完整提交、差异和前置。说“继续”时接续本轮未结步骤，候选建议不自动开工。
2. 改前确定允许变化、保护对象和回退点。修复先留失败与正常对照，重构先固定输入和输出。实际操作用隔离副本或合成数据。
3. 按[任务路由](../AGENTS.md#任务路由表)和[回归契约](regression-contract.md)验证。目录写入还需核对 `test:maintenance-validation`、`test:maintenance-api`、`test:catalog-loader` 和 `test:repository-integrity`。失败时保留草稿和原始证据，不清库或放宽断言。
4. 每小步追加记录并更新总表，按[审查与收尾](../AGENTS.md#审查与收尾)控制复验范围。新证据推翻已验收结论时重开对应项，并核对受影响的下游。

<a id="states"></a>

**状态**　待开始 → 进行中 → 待验证 → 已验收。受阻写解锁条件，暂缓写复查时机，已回退写实际恢复范围。只有证据充分才标已验收。远端 CI 和生产状态分别记录。

<a id="cards"></a>

## 任务详情

<a id="task-r22"></a>

### R22 收口 R2 文档

- **依据**　#185 的交付记录和开发经验待迁入，#186 已更新扫描器。
- **实施**　精简项目入口和现行台账，归档至 LOG-0493，衔接 LOG-0494，合并双语近况及变更日志。
- **保护**　保留历史编号、未结任务、Scanner 2.0.2 和 Helper 1.4.0。保留原工作树供核对。
- **验收**　核对归档、任务、日志、双语近况与链接，执行[文档验收](README.md#文档验收)。
- **回退**　只回退本次文档差异，保留原稿与后续实验记录。

<a id="task-m08"></a>

### M08 容量确有压力时验证按角色拆分的可行性

- **依据**　已完成[写入隔离](archive/refactoring-plan-through-2026-12-29.md#task-m04)和[容量监测](archive/refactoring-plan-through-2026-12-29.md#task-m07)。仅当余量不足、保存或发布受限、多人反复冲突时复查。
- **实施**　在副本对照现行单文件、只拆构建产物、按角色拆源文件三种方案。若发布种子仍超限，拆源文件不能解决交付问题。
- **保护**　不改正式格式、写入路径和发布限制，不长期双写。
- **验收**　逐项核对顺序、隐藏与默认角色、删除、精度、版本和引用。跑目录写入测试、`test:production-deploy-manager` 并比对打包结构。
- **回退**　丢弃试验副本，保留结论和否决依据。实际迁移另行决策。见[原卡](archive/refactoring-plan-through-2026-12-29.md#task-m08)。

<a id="format"></a>

## 记录格式

- 新任务沿用分类前缀，从该类现行与归档最大编号递增，含 `ST` 等多字母前缀。表格登记状态、负责人和最近记录，任务卡只写依据、实施、保护、验收、回退。
- 按现行与归档中的最大日志号连续追加，标题格式如 `### LOG-0494`。写明时间、负责人、任务号、状态变化、基线、改动、验证及下一步。失败与复验分列，纠错引用旧编号。首行写“任务号 · 动作 · 原状态 → 新状态”，格式见[示例](archive/refactoring-plan-through-2026-12-29.md#log-0492)。跨任务事项用 `PLAN`。
- 并行任务由主控合并记录。归档时保留编号与顺序，迁移入链，未结项留在本表。可复用的方法写入[开发经验](engineering-lessons.md)，用户可见变化写入[变更日志](changelog.md)。

<details>
<summary>在仓库根目录用 Node 核对编号、依赖与当前状态</summary>

```powershell
@'
import fs from "node:fs"
import assert from "node:assert/strict"
const read = f => fs.readFileSync("docs/" + f, "utf8").replace(/\r/g, "").replace(/^```[^\n]*\n[\s\S]*?^```$/gm, "")
const old = read("archive/refactoring-plan-through-2026-12-29.md")
const now = read("refactoring-plan.md")
const rows = s => s.split("\n").filter(x => /^\| \[?[A-Z]+\d{2,} /.test(x)).map(x => x.split("|").slice(1,-1).map(c => c.trim()))
const id = row => row[0].match(/[A-Z]+\d+/)[0]
const done = new Set(rows(old).filter(r => r.at(-3) === "已验收").map(id))
const logs = [...(old + "\n" + now).matchAll(/^### LOG-(\d{4,})\n+([^\n]+)/gm)]
logs.forEach(([_, n], i) => assert.equal(Number(n), i + 1))
const seen = new Set()
for (const r of rows(now)) {
  const k = id(r)
  assert.equal(r.length, 8, k)
  const anchor = "task-" + k.toLowerCase()
  assert.ok(!seen.has(k) && r[0].endsWith("(#" + anchor + ")") && now.includes('id="' + anchor + '"'), k)
  const card = now.split('id="' + anchor + '"')[1].split("<a id=")[0]
  assert.ok(card.includes("### " + r[0].split("]")[0].slice(1) + "\n"), k)
  assert.deepEqual([...card.matchAll(/^- \*\*([^*]+)\*\*/gm)].map(m => m[1]), ["依据","实施","保护","验收","回退"], k)
  for (const d of r[4].split("、")) assert.ok(d === "—" || done.has(d) || seen.has(d), d)
  seen.add(k)
  const latest = logs.findLast(m => m[2].match(/([A-Z]+\d+) · /)?.[1] === k)
  if (latest) assert.ok(r[7].includes("#log-" + latest[1]) && latest[2].includes("→ " + r[5]), k)
  else assert.equal(r[5], "待开始", k)
}
console.log("台账条目", seen.size, "日志", logs.length)
'@ | node --input-type=module
```

</details>

<a id="history"></a>

## 执行日志

### LOG-0494

- **任务**　PLAN · [PR #185](https://github.com/ZztIsolation/zzz_calculator/pull/185) 网站发布核验 · 2026-12-29 +08:00 · Kimi / Codex
- **基线**　承接 [LOG-0493](archive/refactoring-plan-through-2026-12-29.md#log-0493)。PR 提交 `ee4395a` 与主线合并提交 `d249927dbd5e0a1a64469ab52f68ab0bb38e7076` 的文件树一致。
- **本地**　`build:server` 通过。补跑 `npm test` 时露西亚维护回读超出 5 秒，其余 1,885 项通过。用 `npm --prefix webapp run test -- --maxWorkers=3 --minWorkers=1` 复跑，保留原断言和超时，129 个文件、1,886 项前端测试全部通过。
- **交付**　[主线 CI](https://github.com/ZztIsolation/zzz_calculator/actions/runs/52456609570) 成功，使用同一提交的发布包 `18116424428`。[生产晋级](https://github.com/ZztIsolation/zzz_calculator/actions/runs/52456961744) 首次成功，`deploy` 从 `aff2359` 前进到 `d249927`。生产提交、首页摘要、健康和存储回读均已核对。
- **边界**　只发布网站，未发布 Helper 或 Scanner，未启用搜索换序实验。回退按[恢复手册](../deploy/production/RECOVERY.md)执行。

### LOG-0495

- **任务**　R22 · 迁移 · 待开始 → 待验证
- **时间与负责人**　2026-12-29 19:46 +08:00 · Codex
- **范围**　以 `e8588bf` 为基线，从 `refactor/pr173-r2` 的 `ee4395a` 工作树迁入 8 份文档。两份 README 和变更日志保留 #186，再接入 #185 及之前的交付记录。原工作树不变。
- **下一步**　核对归档及入链，验证通过后再开始 C13。原先的详情延迟、准备复用和换序只作为备选思路。

### LOG-0496

- **任务**　R22 · 本地验收 · 待验证 → 已验收
- **时间与负责人**　2026-12-29 19:47 +08:00 · Codex
- **核验**　首次统计误计示例 X00，按台账规则排除代码块后确认 115 项、114 项已验收，M08 暂缓。还原相对路径后归档正文与基线一致，历史 LOG-0001 至 LOG-0493 连续。现行台账自检、8 份文档的 1,347 处本地链接和锚点、双语最近五条与 #186 扫描器条目检查通过。
- **验证**　比较 8 份文件，运行 `git diff --check`、`npm run test:repository-integrity`（219 项资源）、`node scripts/validate-deployment-config.js` 通过。文档未提交，原稿留存。接续 C13 独立实验。
