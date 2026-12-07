# 本地抓包导出器接入

独立进程 `zzz-drive-exporter.exe`，基于上游
<https://github.com/Treageer/zzz-drive-exporter/commit/b5da8ffa51e02b5c71ee97fd282ecf7ebe4c4de6>（上游 v0.2.1）。
原 CLI 参数保留；机器协议版本为 1，仅支持国服正式 Windows PC，当前协议适配到 `CNPRODWin3.4.0`（2026-12-07 本地补丁：驱动盘响应 0x0538；UID 传输混淆尚未跨版本校准，暂按原值输出）。

游戏每次版本更新都可能更换驱动盘列表的指令号。导出器认不出新指令号时，采集会一直停在“采集中”，直到 180 秒超时；
这时需要把 `build.ps1` 的固定提交升级到适配新版本的上游提交、重新应用补丁并构建。

## 构建

本目录不提交二进制、完整第三方仓库或采集数据。`build.ps1` 固定上游提交，下载并按上游 Cargo.lock 的
SHA256 校验 pktmon 0.6.2，应用两份补丁，再运行 Rust 测试和 release 构建。
需要 Git、Rust 工具链以及匹配的 Windows 链接工具（MSVC Build Tools 或 GNU/LLVM-MinGW）。
GNU 工具链编译 `windows-sys`、`parking_lot_core` 时要调用 `dlltool`，而 `dlltool` 还需要汇编器 `as.exe`（rustup 自带的 self-contained 目录里没有）；
项目路径含中文时 `dlltool` 也会失败，可经由纯英文路径的目录链接（例如 `C:\zzz-calc`）构建，并把 `CARGO_TARGET_DIR` 设在纯英文路径下。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File integrations/drive-exporter/build.ps1
```

可传 `-Cargo` 指定 cargo 路径、`-Proxy` 指定下载代理；`-PrepareOnly` 只准备可审查源码。
已有源码若不符合固定版本或补丁，不执行 reset/clean；停止并要求先保留本地内容。
构建结果位于 `.local-runtime/drive-exporter/bin/`，对应源码位于 `source-<固定提交前 7 位>/`，`build-info.json` 记录源码补丁与 EXE 哈希。

`exporter.patch` 仅修改 CLI 入口、采集阶段观察/清理、恢复失败分类和依赖路径；`machine.rs` 是新增机器模式。
`pktmon.patch` 添加安全构造函数：已有旧版 pktmon 会话运行时返回 busy，取消后只停止自己成功启动的会话，
不注册会重新打开并清理全局驱动的退出钩子，也不卸载全局驱动。原有人工构造 API 保留。

## 机器协议

Node 生成 UUID，创建独立 `tasks/<uuid>/`，通过 `launch.ps1` 仅对 EXE 请求 UAC；网页和 Node 不提权。
EXE 只接收 `--machine-task-dir` 和 `--task-id`。机器模式使用固定文件名，普通 CLI 的输出路径选项不参与机器模式。

- `task.json`：Node 保存冻结的计算器 ownerId、账号显示名、声明 UID/跳过状态。
- `lease`：Node 每 500 ms 续期；EXE 检查超过 15 秒未续期便停止，服务崩溃也适用。文件时间略晚于当前时间（FAT/exFAT 把写入时间向上取整到 2 秒、网络共享用服务器时钟）视为刚续期，不判为断联。
- `status.json`：EXE 临时文件写入、sync、同目录 rename 后发布；包含 protocolVersion、taskId、seq、phase、round。
- `cancel`：仅本任务的取消。
- 会话配对：单次登录握手不完整时 EXE 报 `RECOVERY_UNAVAILABLE`。Node 新建任务时把最近 2 小时内失败（`RECOVERY_UNAVAILABLE`）或成功任务的会话（最多 3 份）复制进本任务的 `captures/`，EXE 仍只在本任务目录内用上游自动 baseline 搜索配对并校验；网页提示用户再登录一次。
- `calculator.pending.json`、`zood.pending.json`：完整导出后改名为正式文件，最后才发布 succeeded（discCount、resultFile）。
- `captures/`：本次登录采集及复制进来的配对会话。原始信息不得上传或提交 Git；超过 3 天的任务目录在新建任务时清理（始终保留最近 5 个）。

成功条件是匹配任务的明确 succeeded、进程正常完成、预期正式路径及原生格式/字段/盘数全部校验通过。
读取成功结果时再次验证 SHA256；文件存在、mtime 或退出码 0 不能单独触发预览。
服务器只返回 ready；浏览器库存事务提交并回读成功后才显示“已导入”。

单轮采集 180 秒、解析 120 秒、总任务 600 秒。Node 另有授权 60 秒与稍宽的外层截止时间。
取消/服务丢失时中止拥有 stream 的任务，析构释放本次 pktmon 会话；计算线程随 EXE 退出。
若 UAC 窗口仍未处理，页面会显示等待进程退出；后续才授权时，EXE 会先看到 cancel 或过期 lease 并退出。

首轮若出现 `RECOVERY_UNAVAILABLE`，本次任务直接失败并由界面提供“重新开始抓包”；写盘、映射等失败也直接报错，不循环登录。
原有恢复算法需要至少 8192 字节；收到更小的目标响应会明确报告暂不支持，不降低完整性门槛，不解释成空库存。

## 许可

上游及修改后的导出器代码使用 AGPL-3.0-only，见本目录 LICENSE、THIRD_PARTY_NOTICES.md。
pktmon 使用 MIT，源码准备后其许可保存在 `source/vendor/pktmon/LICENSE`。
计算器原有许可证没有变更。此工作没有发布或分发二进制；将来分发时必须同时提供对应版本源码、机器模式、
两份补丁、构建说明及第三方许可，并核对组合分发义务。独立 EXE 不代表自动免除许可义务。
