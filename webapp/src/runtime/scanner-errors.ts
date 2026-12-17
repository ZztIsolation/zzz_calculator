import { CAPTURE_MIN_HELPER_VERSION } from "@runtime/helper-manifest"

export type ScannerFailurePhase = "connect" | "helper" | "prepare" | "scan" | "capture" | "import"
export type ScannerFailureSeverity = "error" | "warning"

export type ScannerFailureAction = {
  kind: string
  label: string
}

export type ScannerFailure = {
  code: string
  phase: ScannerFailurePhase
  severity: ScannerFailureSeverity
  title: string
  message: string
  remedy: string
  retryable: boolean
  actions: ScannerFailureAction[]
  diagnosticId: string
  details: Record<string, unknown>
}

type FailureCatalogEntry = Omit<ScannerFailure, "code" | "diagnosticId" | "details">

const retryConnect = [{ kind: "retry_connect", label: "重新连接" }]
const retryPrepare = [
  { kind: "retry", label: "重试" },
  { kind: "open_logs", label: "打开日志" },
]
const retryScan = [
  { kind: "retry_scan", label: "重新扫描" },
  { kind: "open_logs", label: "打开日志" },
]
const retryCapture = [
  { kind: "retry_capture", label: "重试抓包" },
  { kind: "switch_to_ocr", label: "切换到屏幕扫描（OCR）" },
]
const repairCapture = [
  { kind: "repair_capture", label: "重新下载并修复组件" },
  { kind: "switch_to_ocr", label: "切换到屏幕扫描（OCR）" },
  { kind: "open_logs", label: "打开日志" },
]
const switchToOcr = [
  { kind: "switch_to_ocr", label: "切换到屏幕扫描（OCR）" },
  { kind: "retry_capture", label: "重试抓包" },
]
const startupDiagnostics = [
  { kind: "copy_diagnostics", label: "复制问题信息" },
  { kind: "open_logs", label: "打开日志" },
]

export function isScannerStartupRecovery(code: unknown): boolean {
  return code === "uac_cancelled" || code === "child_start_failed"
}

function failure(
  phase: ScannerFailurePhase,
  title: string,
  message: string,
  remedy: string,
  actions: ScannerFailureAction[],
  options: { retryable?: boolean; severity?: ScannerFailureSeverity } = {},
): FailureCatalogEntry {
  return {
    phase,
    severity: options.severity ?? "error",
    title,
    message,
    remedy,
    retryable: options.retryable !== false,
    actions,
  }
}

export const SCANNER_ERROR_CATALOG: Record<string, FailureCatalogEntry> = {
  unknown_error: failure("scan", "扫描器发生未知错误", "扫描器返回了无法识别的错误。", "请重试；如果问题持续，请复制诊断信息并联系维护人员。", retryScan),
  connect_failed: failure("connect", "无法连接扫描助手", "网页未能连接本机扫描助手。", "请确认 Helper 已运行，并检查浏览器、本地网络权限和安全软件设置。", retryConnect),
  loopback_permission_denied: failure("connect", "浏览器已阻止连接本机扫描助手", "当前网站没有访问本机扫描助手的权限。", "请在地址栏左侧的网站设置中允许“本地网络”或“本机应用”访问，然后重新连接。", [{ kind: "retry_connect", label: "我已允许，重新连接" }]),
  helper_unreachable: failure("connect", "未检测到扫描助手", "网页无法访问本机扫描助手。", "请运行或重新下载 Helper；同时检查 Windows SmartScreen、安全软件和企业策略。", [
    { kind: "download_helper", label: "下载扫描助手" },
    { kind: "retry_connect", label: "我已运行，重新连接" },
  ]),
  helper_launch_timeout: failure("connect", "扫描助手启动超时", "网页发出启动请求后 60 秒内仍未检测到 Helper。", "请检查 Helper 是否被下载拦截、SmartScreen 或安全软件阻止；手动运行后再重新连接。", [
    { kind: "download_helper", label: "下载扫描助手" },
    { kind: "retry_connect", label: "重新检测" },
  ]),
  helper_origin_rejected: failure("connect", "扫描助手拒绝了当前网页", "当前 Helper 不允许此网页建立扫描连接。", "请安装最新版 Helper；若仍失败，请确认访问的是正式网站或受支持的本地地址。", [
    { kind: "download_helper", label: "下载最新版 Helper" },
    { kind: "retry_connect", label: "重新检测" },
  ]),
  helper_websocket_blocked: failure("connect", "浏览器未能建立扫描连接", "Helper 已响应，但 WebSocket 连接失败。", "请暂时停用拦截本机连接的浏览器扩展，并检查安全软件或企业浏览器策略。", retryConnect),
  helper_connection_timeout: failure("connect", "连接扫描助手超时", "Helper 已响应，但没有在规定时间内完成连接。", "请重启 Helper 和浏览器后重试；如果持续发生，请打开日志。", retryConnect),
  helper_disconnected: failure("helper", "扫描助手连接已断开", "网页与 Helper 的连接意外中断。", "请确认 Helper 仍在运行，然后重新连接。", retryConnect),
  helper_outdated: failure("helper", "扫描助手版本过低", "当前 Helper 不支持完整的扫描错误诊断协议。", "请下载并运行最新版 Helper，网页会在升级后重新连接。", [
    { kind: "update_helper", label: "更新 Helper" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  helper_update_failed: failure("helper", "扫描助手更新失败", "Helper 未能完成自动更新。", "请检查网络后重试；仍然失败时请手动下载最新版 Helper。", [
    { kind: "update_helper", label: "重试自动更新" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  helper_update_confirmation_failed: failure("helper", "扫描助手更新确认失败", "新版 Helper 未通过网页连接确认。", "旧版 Helper 会自动恢复；请等待片刻后重试自动更新。", [
    { kind: "update_helper", label: "重试自动更新" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  protocol_registration_failed: failure("helper", "无法注册自动启动协议", "Windows 不允许 Helper 注册网页自动启动协议。", "可以手动运行 Helper；如需自动唤起，请检查当前用户的注册表策略。", retryConnect),
  unsupported_os: failure("prepare", "Windows 版本不受支持", "当前 Windows 版本低于扫描器要求。", "请升级到 Windows 10 1809 或更高版本。", [{ kind: "open_logs", label: "打开日志" }], { retryable: false }),
  unsupported_arch: failure("prepare", "系统架构不受支持", "当前系统不是受支持的 Windows x64。", "请在 x64 Windows 10 或 Windows 11 上使用扫描器。", [{ kind: "open_logs", label: "打开日志" }], { retryable: false }),
  cache_unwritable: failure("prepare", "无法写入扫描器目录", "Helper 无法写入扫描器缓存或运行目录。", "请检查目录权限、安全软件和受控文件夹访问设置。", [
    { kind: "retry", label: "重试" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  disk_insufficient: failure("prepare", "磁盘空间不足", "系统盘可用空间不足，无法准备扫描器。", "请释放系统盘空间后重试。", retryPrepare),
  manifest_unreachable: failure("prepare", "无法获取扫描器版本信息", "Helper 无法下载扫描器版本清单。", "请检查网络、代理或防火墙后重试。", retryPrepare),
  manifest_invalid: failure("prepare", "扫描器版本信息无效", "下载到的扫描器清单格式或签名不符合要求。", "请更新 Helper；如果问题持续，请打开日志。", retryPrepare),
  download_failed: failure("prepare", "扫描器下载失败", "所有扫描器下载地址均不可用。", "请检查网络后重试，Helper 会再次尝试备用地址。", retryPrepare),
  package_corrupt: failure("prepare", "扫描器安装包校验失败", "扫描器文件大小、哈希或内容校验不通过。", "请选择重新下载并修复，Helper 会清除损坏缓存。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  install_access_denied: failure("prepare", "没有权限安装扫描器", "Windows 或安全软件拒绝写入扫描器运行目录。", "请检查安全软件和受控文件夹访问设置，然后重新修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  install_failed: failure("prepare", "扫描器安装失败", "Helper 无法完成扫描器解压或安装。", "请选择重新下载并修复；仍然失败时请打开日志。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  native_dependency_missing: failure("prepare", "扫描器缺少运行组件", "扫描器启动时找不到所需的原生组件。", "请选择重新下载并修复，所需组件应包含在扫描器包中。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  child_start_failed: failure("prepare", "扫描器启动失败", "扫描器未能启动，设置已保留。", "可按当前设置重试启动；仍然失败时，请展开详情复制问题信息。", startupDiagnostics),
  child_exited: failure("prepare", "扫描器启动后立即退出", "Scanner 尚未连接就已退出。", "请选择重新下载并修复，并提供诊断编号。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  child_handshake_timeout: failure("prepare", "扫描器启动超时", "Scanner 已启动，但没有完成本地连接。", "请重试；如果持续发生，请打开 Helper 日志。", retryPrepare),
  scanner_elevation_unsupported: failure("prepare", "当前连接不支持管理员启动", "请通过扫描助手申请管理员启动。", "请运行扫描助手后重新连接，或关闭管理员启动选项。", retryConnect),
  port_in_use: failure("helper", "扫描助手端口被占用", "Helper 使用的本机端口已被其他程序占用。", "请关闭其他 Helper 实例；仍然失败时请重启电脑。", retryConnect),
  uac_cancelled: failure("prepare", "已取消管理员启动", "你取消了 Windows 授权，扫描尚未开始，设置已保留。", "可以重新请求管理员授权，或取消“以管理员权限启动”后按当前设置重试。", startupDiagnostics, { severity: "warning" }),
  scanner_prepare_stalled: failure("prepare", "扫描器准备没有进展", "扫描器准备过程连续 90 秒没有收到下载或启动进展。", "请检查网络和安全软件后重试；仍然失败时请打开日志。", retryPrepare),
  scanner_prepare_timeout: failure("prepare", "扫描器准备超时", "扫描器在 15 分钟内没有完成准备。", "请重启 Helper 后重试；如果持续发生，请重新下载并修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  prepare_failed: failure("prepare", "OCR 扫描器准备失败", "扫描器准备过程中发生未分类错误。", "请重试；如果问题持续，请打开日志并复制诊断信息。", retryPrepare),
  scan_busy: failure("scan", "扫描器正被占用", "已有扫描任务正在运行。", "请关闭其他扫描页面或等待当前任务完成。", retryScan),
  scan_request_invalid: failure("scan", "扫描请求无效", "网页发送的扫描参数无法被 Scanner 解析。", "请刷新网页并重试；仍然失败时请更新 Helper。", retryScan),
  scan_cancelled: failure("scan", "扫描已停止", "扫描任务已按请求停止。", "可以调整选项后重新开始扫描。", [{ kind: "retry_scan", label: "重新扫描" }], { severity: "warning" }),
  scan_stop_timeout: failure("scan", "停止扫描超时", "发出停止请求后 15 秒内没有收到 Scanner 回执。", "请重新连接 Helper；若 Scanner 仍在操作游戏，请关闭 Helper 后重试。", retryConnect),
  game_not_found: failure("scan", "未找到绝区零窗口", "Scanner 没有找到所选客户端的游戏窗口。", "请启动游戏并打开驱动盘仓库；云游戏用户请切换客户端选项。", retryScan),
  elevation_required: failure("scan", "需要处理扫描权限", "扫描器报告权限不足，可能是游戏权限较高，也可能是权限检测失败。", "扫描设置已保留。可请求以管理员权限重启；重启完成后请确认设置，再点击开始扫描。", [
    { kind: "restart_elevated", label: "以管理员权限重启" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  capture_failed: failure("scan", "无法读取游戏画面", "Scanner 无法稳定截取游戏窗口。", "请保持游戏可见且未最小化，并关闭遮挡窗口后重试。", retryScan),
  unsupported_display_layout: failure("scan", "当前显示布局不受支持", "游戏客户区不是扫描器支持的 16:9 布局。", "请切换到页面列出的 16:9 分辨率后重试。", retryScan),
  inventory_screen_not_detected: failure("scan", "未识别到驱动盘仓库", "Scanner 无法安全确认当前页面是驱动盘仓库。", "请使用简体中文并打开背包中的驱动盘页面，然后重试。", retryScan),
  inventory_screen_unreadable: failure("scan", "驱动盘仓库画面无法确认", "Scanner 已检测到部分仓库证据，但标题和布局无法同时确认。", "请关闭遮挡窗口，保持仓库界面完整可见，并确认游戏使用简体中文后重试。", retryScan),
  color_profile_unsupported: failure("scan", "当前显示色彩无法安全识别", "过强的反色、单色或自定义色彩滤镜影响了识别。", "请关闭相关滤镜后重试；普通 HDR 和夜间模式会自动兼容。", retryScan),
  panel_capture_timeout: failure("scan", "驱动盘详情读取超时", "选中驱动盘后，详情面板没有在规定时间内稳定。", "请保持游戏前台且无遮挡后重试；持续发生时请打开日志。", retryScan),
  inventory_count_ocr_failed: failure("scan", "仓库数量识别失败", "Scanner 无法识别仓库数量，因此不能安全判断扫描范围。", "请确认仓库数量区域完整可见，并关闭遮挡或缩放后重试。", retryScan),
  scan_navigation_failed: failure("scan", "驱动盘列表滚动失败", "Scanner 无法确认列表滚动位置，已停止以避免重复或漏扫。", "请保持游戏前台且不要操作鼠标滚轮，然后重新扫描。", retryScan),
  warehouse_context_lost: failure("scan", "无法确认驱动盘仓库界面", "扫描期间 Scanner 无法继续确认驱动盘仓库界面，已在下一次输入前停止。", "请确保游戏可见、未被遮挡并停留在背包中的驱动盘页面，然后重新扫描。", retryScan),
  ocr_worker_failed: failure("scan", "OCR 识别进程失败", "后台 OCR 工作线程发生异常。", "请重新扫描；如果持续发生，请打开日志并提供诊断信息。", retryScan),
  scanner_process_exited: failure("scan", "Scanner 进程意外退出", "扫描过程中 Scanner 子进程已退出。", "请重新连接并扫描；持续发生时请打开日志并提供退出码。", retryConnect),
  scanner_message_too_large: failure("scan", "扫描结果消息过大", "Scanner 返回的单条消息超过 Helper 的安全上限。", "已识别结果会安全保留；请更新 Scanner 后重新扫描。", retryScan),
  scanner_transport_failed: failure("scan", "Scanner 结果传输失败", "Helper 读取或转发 Scanner 结果时发生异常。", "已识别结果会安全保留；请重试并在持续发生时打开日志。", retryScan),
  scan_result_stream_incomplete: failure("scan", "扫描结果传输不完整", "网页收到的逐条结果数量与 Scanner 完成摘要不一致。", "已收到的结果会安全导入且不会删除缺失，请重新扫描缺少的部分。", retryScan, { severity: "warning" }),
  scan_no_progress_timeout: failure("scan", "扫描长时间没有进展", "Scanner 连续 180 秒没有产生新的扫描进展，任务已停止。", "请确认游戏仍在驱动盘仓库且未被遮挡，然后重新扫描。", retryScan),
  scanner_heartbeat_lost: failure("scan", "扫描器心跳中断", "网页连续 30 秒没有收到 Scanner 心跳。", "请确认 Helper 和 Scanner 仍在运行，然后重新连接。", retryConnect),
  scan_partial_failure: failure("scan", "部分驱动盘识别失败", "扫描已结束，但有部分驱动盘未能识别。", "已识别结果会自动安全导入且不会同步删除缺失。", [
    { kind: "retry_scan", label: "重新扫描" },
    { kind: "open_logs", label: "打开日志" },
  ], { severity: "warning" }),
  scan_result_invalid: failure("scan", "扫描结果格式无效", "Scanner 返回的完成数据缺少有效的驱动盘列表。", "请更新 Helper 和 Scanner 后重试；持续发生时请复制诊断信息。", retryScan),
  scan_failed: failure("scan", "扫描失败", "扫描过程中发生未分类错误。", "请重试；如果问题持续，请打开日志并复制诊断信息。", retryScan),
  import_failed: failure("import", "扫描结果导入失败", "扫描已完成，但网页无法把结果写入当前仓库。", "请重试导入；无需重新扫描。", [
    { kind: "retry_import", label: "重试导入" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ]),
  uac_rejected: failure("capture", "已取消管理员授权", "抓包读取需要 Windows 管理员权限来读取登录数据包，你取消了系统授权。", "请重新点击开始抓包并在弹出的系统窗口中点「是」，或改用无需权限的屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  pktmon_busy: failure("capture", "系统网络监听正被占用", "另一个抓包工具或上次未正常退出的进程正在占用系统监听通道。", "请先关闭其他抓包工具或重启本机助手后再试；也可以直接使用屏幕扫描（OCR）。", retryCapture),
  permission_denied: failure("capture", "缺少管理员权限", "未能获得读取本机网络数据所需的管理员权限。", "请在弹出的系统授权窗口中点「是」，或检查安全软件拦截；也可以改用屏幕扫描（OCR）。", retryCapture),
  unsupported_version: failure("capture", "当前游戏版本暂未适配抓包", "游戏刚更新了版本，抓包规则尚未同步适配。", "请等待适配更新，期间可直接使用屏幕扫描（OCR）读取驱动盘。", switchToOcr),
  seed_not_found: failure("capture", "未检测到登录数据", "已监听到游戏网络通信，但没有捕获到登录时的初始数据。", "请退回游戏登录页重新点击进入游戏，或重启游戏客户端后再试。", retryCapture),
  lease_expired: failure("capture", "抓包已自动停止", "后台监听已超过有效时间，系统已自动停止并释放监听。", "如需继续读取，请重新点击开始抓包。", retryCapture, { severity: "warning" }),
  capture_busy: failure("capture", "抓包任务正在运行", "当前已有正在进行中的抓包任务。", "请等待当前任务完成，或先点击「取消抓包」后再试。", [{ kind: "open_logs", label: "打开日志" }], { severity: "warning" }),
  scanner_busy: failure("capture", "屏幕扫描（OCR）正在运行", "屏幕扫描进行期间无法同时启动抓包。", "请等待当前扫描完成，或先停止扫描后再启动抓包。", switchToOcr, { severity: "warning" }),
  capture_unsupported: failure("helper", "当前本机助手版本过低", "当前助手版本暂不支持抓包读取。", `请将助手升级到 ${CAPTURE_MIN_HELPER_VERSION} 或更高版本；升级前可继续使用屏幕扫描（OCR）。`, [
    { kind: "update_helper", label: `升级到助手 ${CAPTURE_MIN_HELPER_VERSION}` },
    { kind: "switch_to_ocr", label: "先用屏幕扫描（OCR）" },
  ], { severity: "warning" }),
  capture_not_ready: failure("prepare", "抓包组件尚未准备就绪", "本机助手尚未完成抓包组件校验或初始化。", "请重试抓包以自动检查并准备组件，或切换到屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_prepare_timeout: failure("prepare", "抓包组件准备超时", "抓包组件在 15 分钟内未能完成下载或安装。", "请检查网络或安全软件后重试，也可以先切换到屏幕扫描（OCR）。", repairCapture),
  capture_prepare_stalled: failure("prepare", "抓包组件准备无进展", "抓包组件下载过程连续 90 秒没有进展。", "请检查网络连接后重试或修复组件，也可以先切换到屏幕扫描（OCR）。", repairCapture),
  capture_start_timeout: failure("capture", "启动抓包超时", "等待启动抓包超过规定时间，可能是系统管理员授权窗口被遮挡在后台。", "请查看电脑底部任务栏是否有闪烁的盾牌图标，点击允许后重试；若持续无响应请重启本机助手。", retryCapture),
  capture_stop_timeout: failure("capture", "停止抓包超时", "发送停止请求后 15 秒内未收到本机助手回复。", "请重新连接助手，或在系统托盘中重启助手以确保监听已停止。", retryConnect),
  capture_client_timeout: failure("capture", "抓包等待超时", "监听超过 3 分钟仍未收到游戏背包数据，已自动停止。", "请确认进入游戏时已完成登录（若已在街区需退回登录页重进）；如开启了网易 UU / 雷神 / 奇游等加速器（进程代理模式）或 VPN/TUN，请临时关闭后重试，也可以直接使用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_timeout: failure("capture", "抓包等待超时", "监听超过 3 分钟仍未检测到游戏进入街区，已自动停止。", "请先点击开始抓包，再打开游戏并点击进入街区；如开启了网易 UU / 雷神 / 奇游等加速器（进程代理模式）或 VPN/TUN，部分模式会遮蔽游戏端口流量，可临时关闭加速后重试，或直接使用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  in_town_timeout: failure("capture", "未检测到重新登录", "检测到游戏一直在街区内，等待期间未退回登录页重新进入，已自动停止。", "请点击重试抓包，并在游戏内按 ESC 菜单 → 返回登录页 → 重新点击进入游戏。", retryCapture, { severity: "warning" }),
  capture_manifest_unreachable: failure("prepare", "无法获取抓包组件信息", "本机助手无法下载抓包组件清单。", "请检查网络或代理设置后重试，也可以先使用屏幕扫描（OCR）。", retryCapture),
  capture_manifest_invalid: failure("prepare", "抓包组件信息无效", "下载到的抓包组件清单格式或版本字段不合法。", "请稍后重试或升级本机助手；也可以先使用屏幕扫描（OCR）。", retryCapture),
  capture_manifest_not_ready: failure("prepare", "抓包功能暂未开放", "当前抓包组件清单尚未开放下载或正在维护。", "请稍后再试，期间可直接切换到屏幕扫描（OCR）。", switchToOcr, { severity: "warning" }),
  capture_download_failed: failure("prepare", "抓包组件下载失败", "无法下载抓包组件安装包。", "请检查网络连接后重试，也可以先使用屏幕扫描（OCR）。", repairCapture),
  capture_package_corrupt: failure("prepare", "抓包组件校验失败", "下载的抓包组件不完整或已损坏。", "请点击重新下载并修复组件；如果问题持续，请切换到屏幕扫描（OCR）。", repairCapture),
  capture_datamine_corrupt: failure("prepare", "抓包规则文件校验失败", "下载的游戏协议规则文件校验未通过。", "请点击重新下载并修复组件；如果问题持续，请切换到屏幕扫描（OCR）。", repairCapture),
  capture_install_failed: failure("prepare", "抓包组件安装失败", "本机助手无法完成抓包组件的解压或安装。", "请点击重新下载并修复组件；若仍失败请检查安全软件拦截或切换屏幕扫描（OCR）。", repairCapture),
  capture_install_access_denied: failure("prepare", "没有权限安装抓包组件", "系统或安全软件拒绝写入抓包组件目录。", "请检查安全软件与受控文件夹访问设置后重试修复，或切换屏幕扫描（OCR）。", repairCapture),
  capture_not_installed: failure("prepare", "抓包组件尚未安装", "未找到已安装的抓包组件文件。", "请点击重新下载并修复组件以完成安装，或切换屏幕扫描（OCR）。", repairCapture),
  capture_manifest_updating: failure("prepare", "抓包功能正在适配新版本", "当前正在适配游戏最新协议，抓包读取暂时不可用。", "请稍后再试，期间可直接切换到屏幕扫描（OCR）或使用 Enka / JSON 导入。", switchToOcr, { severity: "warning" }),
  capture_engine_start_failed: failure("capture", "抓包程序启动失败", "本机助手未能成功启动抓包程序。", "请重试并在弹出的管理员授权窗口中点「是」；若仍失败请检查安全软件或切换屏幕扫描（OCR）。", retryCapture),
  capture_engine_stopping: failure("capture", "上一个抓包引擎正在退出", "上一个抓包进程仍在释放 Windows 系统网络监听，请稍候几秒后再试。", "通常 3~15 秒内会自动完成释放；如长时间未释放，可重启本机助手或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_engine_blocked_by_av: failure("capture", "抓包程序可能被安全软件拦截", "Windows Defender 或第三方安全软件（如 360、火绒等）阻止了未签名的提权抓包程序运行。", "可在安全软件中查看拦截记录并将抓包组件加入白名单后重试，或直接改用无需管理员权限的屏幕扫描（OCR）。", [
    { kind: "switch_to_ocr", label: "切换到屏幕扫描（OCR）" },
    { kind: "retry_capture", label: "放行后重试抓包" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  capture_engine_failed: failure("capture", "抓包读取失败", "抓包程序未能成功读取游戏数据。", "请重试抓包；如果问题持续，请复制诊断信息反馈或改用屏幕扫描（OCR）。", retryCapture),
  capture_engine_exited: failure("capture", "抓包进程意外退出", "抓包程序在读取完成前意外退出了。", "请检查安全软件是否有拦截提示并重试；持续发生时可改用屏幕扫描（OCR）。", retryCapture),
  helper_update_required: failure("helper", "需要升级本机助手", "当前抓包组件要求更新版本的本机助手。", "请升级到最新版助手后再使用抓包；升级前可先使用屏幕扫描（OCR）。", [
    { kind: "update_helper", label: "升级本机助手" },
    { kind: "switch_to_ocr", label: "先用屏幕扫描（OCR）" },
  ], { retryable: false, severity: "warning" }),
  capture_import_failed: failure("import", "保存抓包数据失败", "游戏数据已读取成功，但保存到当前账号时发生错误。", "请确认未切换目标账号后重试导入，或复制诊断信息反馈。", [
    { kind: "retry_import", label: "重试导入" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  drive_disc_storage_quota_exceeded: failure("import", "浏览器本地存储空间不足", "浏览器本地存储配额已满，无法保存本次导入的数据。", "请清理浏览器站点数据或导出备份后删除部分历史账号，再重试导入。", [
    { kind: "open_logs", label: "打开日志" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ], { retryable: false }),
  packet_capture_stale_snapshot: failure("import", "抓包数据已过期", "这份抓包快照的生成时间早于当前账号已导入的记录，已阻止覆盖写入。", "请重新进游戏抓取最新数据，或切换为「保留旧盘，只补新盘」模式导入。", retryCapture, { severity: "warning" }),
  packet_capture_empty_overwrite_rejected: failure("import", "已阻止空背包覆盖清空", "本次抓包未读取到任何驱动盘，已拦截「与游戏背包保持一致」覆盖模式以保护现有仓库。", "请重新退回登录页抓包，或改用「保留旧盘，只补新盘」安全导入。", retryCapture, { severity: "warning" }),
  capture_receipt_digest_mismatch: failure("import", "抓包收据校验不一致", "同一抓包序号收到内容摘要不一致的快照，已停止写入以防数据错乱。", "请重新抓包后再确认导入；如持续出现请复制诊断信息反馈。", [
    { kind: "retry_capture", label: "重新抓包" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ]),
  target_owner_missing: failure("import", "目标账号不存在", "选定的导入目标账号已被删除或不再可用。", "请重新选择有效的目标账号后再导入。", [
    { kind: "retry_capture", label: "重新抓包" },
  ]),
  current_owner_mismatch: failure("import", "当前账号已切换", "当前激活的计算器账号与本次抓包锁定的目标账号不一致，已暂停写入。", "请切回原目标账号，或在预览顶部重新选择目标账号后再重试导入。", [
    { kind: "retry_import", label: "重试导入" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ], { severity: "warning" }),
}

const allowedActionKinds = new Set([
  "retry_connect", "download_helper", "update_helper", "retry", "repair", "restart_elevated",
  "retry_scan", "open_logs", "copy_diagnostics", "retry_import", "import_partial",
  "retry_capture", "repair_capture", "switch_to_ocr",
])

function hasChinese(value: unknown) {
  return /[\u3400-\u9fff]/.test(String(value ?? ""))
}

function phaseFallbackCode(phase: ScannerFailurePhase) {
  if (phase === "connect") return "connect_failed"
  if (phase === "import") return "import_failed"
  if (phase === "capture") return "capture_engine_exited"
  if (phase === "scan") return "scan_failed"
  return "prepare_failed"
}

function asPhase(value: unknown, fallback: ScannerFailurePhase): ScannerFailurePhase {
  return ["connect", "helper", "prepare", "scan", "capture", "import"].includes(String(value))
    ? value as ScannerFailurePhase
    : fallback
}

export function normalizeScannerFailure(
  value: unknown,
  fallback: { phase?: ScannerFailurePhase; code?: string } = {},
): ScannerFailure {
  const input = value && typeof value === "object" ? value as Record<string, any> : {}
  const fallbackPhase = fallback.phase ?? "scan"
  const rawCode = String(input.code ?? fallback.code ?? "").trim()
  const code = rawCode || phaseFallbackCode(fallbackPhase)
  const lowerCode = code.toLowerCase()
  const fallbackCode = String(fallback.code ?? "").trim()
  const catalog = SCANNER_ERROR_CATALOG[code]
    ?? SCANNER_ERROR_CATALOG[lowerCode]
    ?? SCANNER_ERROR_CATALOG[fallbackCode]
    ?? SCANNER_ERROR_CATALOG[fallbackCode.toLowerCase()]
    ?? SCANNER_ERROR_CATALOG[phaseFallbackCode(fallbackPhase)]
    ?? SCANNER_ERROR_CATALOG.unknown_error
  const phase = asPhase(input.phase, catalog.phase)
  const rawMessage = input.message ?? (value instanceof Error ? value.message : typeof value === "string" ? value : "")
  const sourceDetails = input.details && typeof input.details === "object" && !Array.isArray(input.details)
    ? input.details
    : {}
  const actions = Array.isArray(input.actions)
    ? input.actions
      .filter((action: any) => allowedActionKinds.has(String(action?.kind)) && String(action?.label ?? "").trim())
      .map((action: any) => ({ kind: String(action.kind), label: String(action.label) }))
    : []
  // These recovery steps belong to the webpage. Older native releases send
  // Chinese copy and actions that describe the previous automatic-retry flow.
  const startupRecovery = isScannerStartupRecovery(code)
  const browserRecovery = code === "elevation_required" || startupRecovery
  const nativeFailure = startupRecovery
    ? sourceDetails.nativeFailure && typeof sourceDetails.nativeFailure === "object" && !Array.isArray(sourceDetails.nativeFailure)
      ? sourceDetails.nativeFailure as Record<string, unknown>
      : {
          code,
          phase: input.phase ?? phase,
          title: input.title ?? "",
          message: rawMessage ?? "",
          remedy: input.remedy ?? "",
          actions: Array.isArray(input.actions)
            ? input.actions.map((action: any) => action && typeof action === "object" ? { ...action } : action)
            : [],
          diagnosticId: input.diagnosticId ?? "",
        }
    : null

  return {
    code,
    phase,
    severity: startupRecovery ? catalog.severity : input.severity === "warning" ? "warning" : catalog.severity,
    title: !browserRecovery && hasChinese(input.title) ? String(input.title) : catalog.title,
    message: !browserRecovery && hasChinese(rawMessage) ? String(rawMessage) : catalog.message,
    remedy: !browserRecovery && hasChinese(input.remedy) ? String(input.remedy) : catalog.remedy,
    retryable: input.retryable === undefined ? catalog.retryable : input.retryable !== false,
    actions: !browserRecovery && actions.length ? actions : catalog.actions.map(action => ({ ...action })),
    diagnosticId: String(input.diagnosticId ?? ""),
    details: {
      ...sourceDetails,
      ...(nativeFailure ? { nativeFailure } : {}),
      ...(!hasChinese(rawMessage) && rawMessage ? { rawMessage: String(rawMessage).slice(0, 500) } : {}),
    },
  }
}

export function scannerFailureCatalogEntries() {
  return Object.entries(SCANNER_ERROR_CATALOG).map(([code, entry]) => ({ code, ...entry }))
}
