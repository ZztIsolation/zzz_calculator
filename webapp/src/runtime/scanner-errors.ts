import {
  CAPTURE_MIN_HELPER_VERSION,
  OCR_MIN_HELPER_VERSION,
  compareReleaseVersions,
} from "@runtime/helper-manifest"

export function canFallbackToOcrDuringHelperUpgrade(
  helperVersion?: unknown,
  ocrMinVersion: string = OCR_MIN_HELPER_VERSION,
  captureMinVersion: string = CAPTURE_MIN_HELPER_VERSION,
): boolean {
  const actual = String(helperVersion ?? "").trim()
  if (actual) {
    return compareReleaseVersions(actual, ocrMinVersion) >= 0
  }
  return compareReleaseVersions(ocrMinVersion, captureMinVersion) < 0
}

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
  unknown_error: failure("scan", "扫描遇到问题", "扫描器返回了未知错误。", "请重试；如果持续出现，可复制诊断信息反馈。", retryScan),
  connect_failed: failure("connect", "无法连接扫描助手", "网页未能连接到本机扫描助手。", "请确认扫描助手已运行，并检查浏览器本地访问权限后重试。", retryConnect),
  loopback_permission_denied: failure("connect", "浏览器已阻止连接扫描助手", "当前网站没有访问本机扫描助手的权限。", "请在地址栏左侧的网站设置中允许“本地网络”或“本机应用”访问，然后重新连接。", [{ kind: "retry_connect", label: "重新连接" }]),
  helper_unreachable: failure("connect", "未检测到扫描助手", "未能连接到本机扫描助手。", "请先运行扫描助手；如果尚未安装，请下载安装后再重新连接。", [
    { kind: "download_helper", label: "下载扫描助手" },
    { kind: "retry_connect", label: "重新连接" },
  ]),
  helper_launch_timeout: failure("connect", "扫描助手启动超时", "60 秒内未检测到扫描助手启动。", "请确认扫描助手未被安全软件拦截，手动启动后再重新连接。", [
    { kind: "download_helper", label: "下载扫描助手" },
    { kind: "retry_connect", label: "重新检测" },
  ]),
  helper_origin_rejected: failure("connect", "扫描助手拒绝了当前网页", "当前扫描助手无法连接这个网站。", "请更新扫描助手，并确认访问的是正式网址。", [
    { kind: "download_helper", label: "下载新版扫描助手" },
    { kind: "retry_connect", label: "重新检测" },
  ]),
  helper_websocket_blocked: failure("connect", "无法建立扫描连接", "已找到扫描助手，但网页连接失败。", "请检查拦截本机请求的浏览器插件或安全软件，然后重试。", retryConnect),
  helper_connection_timeout: failure("connect", "连接扫描助手超时", "扫描助手已响应，但连接超时。", "请重启扫描助手后重试；如仍失败可打开日志查看。", retryConnect),
  helper_disconnected: failure("helper", "扫描助手连接已断开", "网页与扫描助手的连接意外中断。", "请确认扫描助手仍在运行，然后重新连接。", retryConnect),
  helper_outdated: failure("helper", "扫描助手版本过低", "当前扫描助手版本过旧，请更新后再使用。", "更新完成后网页会自动重新连接。", [
    { kind: "update_helper", label: "更新扫描助手" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  helper_update_failed: failure("helper", "扫描助手更新失败", "自动更新未能完成。", "请检查网络后重试，或手动下载新版安装器。", [
    { kind: "update_helper", label: "重试更新" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  helper_update_confirmation_failed: failure("helper", "扫描助手更新未生效", "新版扫描助手未能完成连接确认。", "旧版助手会自动恢复，请稍候重试更新。", [
    { kind: "update_helper", label: "重试更新" },
    { kind: "download_helper", label: "手动下载" },
  ]),
  protocol_registration_failed: failure("helper", "无法自动打开扫描助手", "系统限制了网页自动启动扫描助手。", "直接手动打开扫描助手即可正常使用。", retryConnect),
  unsupported_os: failure("prepare", "Windows 版本不受支持", "当前 Windows 版本低于扫描器要求。", "请升级到 Windows 10 1809 或更高版本。", [{ kind: "open_logs", label: "打开日志" }], { retryable: false }),
  unsupported_arch: failure("prepare", "系统架构不受支持", "当前系统不是受支持的 Windows x64。", "请在 64 位 Windows 10 或 Windows 11 上使用。", [{ kind: "open_logs", label: "打开日志" }], { retryable: false }),
  cache_unwritable: failure("prepare", "无法写入扫描器目录", "扫描助手无法写入本地缓存目录。", "请检查目录权限或安全软件拦截后重试。", [
    { kind: "retry", label: "重试" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  disk_insufficient: failure("prepare", "磁盘空间不足", "系统盘可用空间不足，无法准备扫描器。", "请释放部分系统盘空间后重试。", retryPrepare),
  manifest_unreachable: failure("prepare", "无法获取版本信息", "扫描助手暂时无法连接下载源。", "请检查网络或代理设置后重试。", retryPrepare),
  manifest_invalid: failure("prepare", "版本信息校验失败", "获取到的版本清单无效。", "请更新扫描助手后重试；如仍失败请查看日志。", retryPrepare),
  download_failed: failure("prepare", "扫描器下载失败", "暂时无法下载扫描组件。", "请检查网络后重试。", retryPrepare),
  package_corrupt: failure("prepare", "扫描器文件校验失败", "下载的扫描器文件不完整或已损坏。", "请点击重新下载并修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  install_access_denied: failure("prepare", "没有权限安装扫描器", "系统或安全软件拒绝写入扫描器目录。", "请检查安全软件拦截记录后重新修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  install_failed: failure("prepare", "扫描器安装失败", "无法完成扫描器解压或安装。", "请点击重新下载并修复；仍失败时可查看日志。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  native_dependency_missing: failure("prepare", "扫描器缺少运行文件", "启动时缺少必要的运行组件。", "请点击重新下载并修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  child_start_failed: failure("prepare", "扫描器启动失败", "扫描器未能启动，设置已保留。", "可按当前设置重试启动；仍然失败时，请展开详情复制问题信息。", startupDiagnostics),
  child_exited: failure("prepare", "扫描器启动后意外退出", "扫描器尚未就绪就已退出。", "请点击重新下载并修复；仍失败时可打开日志查看。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  child_handshake_timeout: failure("prepare", "扫描器启动超时", "扫描器已启动但未能完成连接。", "请重试；如持续出现请打开日志查看。", retryPrepare),
  scanner_elevation_unsupported: failure("prepare", "当前连接不支持管理员启动", "需要通过扫描助手发起管理员启动。", "请重新连接扫描助手，或关闭「以管理员身份运行」。", retryConnect),
  port_in_use: failure("helper", "扫描助手端口被占用", "扫描助手所需的本地端口已被占用。", "请关闭其他正在运行的扫描助手后重试。", retryConnect),
  uac_cancelled: failure("prepare", "已取消管理员启动", "你取消了 Windows 授权，扫描尚未开始，设置已保留。", "可以重新请求管理员授权，或取消“以管理员身份运行”后重试。", startupDiagnostics, { severity: "warning" }),
  scanner_prepare_stalled: failure("prepare", "扫描器准备无进展", "连续 90 秒没有收到下载或启动进展。", "请检查网络后重试。", retryPrepare),
  scanner_prepare_timeout: failure("prepare", "扫描器准备超时", "扫描器长时间未完成准备。", "请重启扫描助手后重试，或重新下载修复。", [
    { kind: "repair", label: "重新下载并修复" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  prepare_failed: failure("prepare", "扫描组件准备失败", "准备扫描组件时出错。", "请重试；如持续失败请打开日志或复制诊断信息。", retryPrepare),
  scan_busy: failure("scan", "扫描正在进行中", "已有另一项扫描任务正在运行。", "请等待当前任务结束或关闭其他扫描页面。", retryScan),
  scan_request_invalid: failure("scan", "扫描参数无效", "网页发送的扫描选项无法识别。", "请刷新网页后重试，或更新扫描助手。", retryScan),
  scan_cancelled: failure("scan", "扫描已停止", "扫描已按请求停止。", "可调整设置后重新开始扫描。", [{ kind: "retry_scan", label: "重新扫描" }], { severity: "warning" }),
  scan_stop_timeout: failure("scan", "停止扫描超时", "15 秒内未收到扫描器停止回应。", "请重新连接扫描助手，或在系统托盘重启助手。", retryConnect),
  game_not_found: failure("scan", "未找到绝区零窗口", "未检测到对应客户端的游戏窗口。", "请先启动游戏并打开驱动盘仓库；云游戏请切换客户端选项。", retryScan),
  elevation_required: failure("scan", "扫描器权限不足", "扫描器报告权限不足，可能是游戏权限较高，也可能是权限检测失败。", "扫描设置已保留。可请求以管理员权限重启；重启完成后请确认设置，再点击开始扫描。", [
    { kind: "restart_elevated", label: "以管理员权限重启" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  capture_failed: failure("scan", "无法读取游戏画面", "暂时无法截取游戏窗口。", "请保持游戏可见且未最小化，关闭遮挡窗口与 HDR 后重试。", retryScan),
  unsupported_display_layout: failure("scan", "当前分辨率不支持扫描", "游戏画面不是扫描器支持的 16:9 显示模式。", "请切换到页面列出的 16:9 分辨率后重试。", retryScan),
  inventory_screen_not_detected: failure("scan", "未识别到驱动盘页面", "当前游戏画面不是驱动盘仓库。", "请使用简体中文并打开背包中的「驱动盘」界面，然后重试。", retryScan),
  inventory_screen_unreadable: failure("scan", "没看清驱动盘界面", "无法完整识别驱动盘页面标题和布局。", "请关闭遮挡窗口与 HDR，保持游戏窗口完整可见并使用简体中文后重试。", retryScan),
  color_profile_unsupported: failure("scan", "当前屏幕滤镜或 HDR 影响识别", "HDR 或较强的色彩滤镜导致无法准确识别。", "请关闭 HDR、反色或强色彩滤镜后重试。", retryScan),
  panel_capture_timeout: failure("scan", "驱动盘详情读取超时", "选中驱动盘后，右侧详情长时间未刷新稳定。", "请保持游戏在前台、无遮挡，关闭 HDR 并将帧率设为 60 帧以上或无限制后重试。", retryScan),
  inventory_count_ocr_failed: failure("scan", "未能识别驱动盘总数", "无法读取仓库顶部的驱动盘数量。", "请确保数量区域完整可见、没有被遮挡后重试。", retryScan),
  scan_navigation_failed: failure("scan", "列表翻页失败", "无法确认驱动盘列表是否正常翻页，已停止以避免漏扫。", "请保持游戏在前台且不要滚动鼠标，然后重新扫描。", retryScan),
  warehouse_context_lost: failure("scan", "无法确认驱动盘仓库界面", "扫描中途离开了驱动盘页面或画面被遮挡，已自动停止。", "请保持游戏停留在背包中的驱动盘界面且无遮挡，然后重新扫描。", retryScan),
  ocr_worker_failed: failure("scan", "画面识别中断", "文字识别组件遇到异常。", "请重新扫描；如持续出现请打开日志查看。", retryScan),
  scanner_process_exited: failure("scan", "扫描器意外关闭", "扫描过程中扫描器提前退出了。", "请重新连接后再扫描；持续出现请查看日志。", retryConnect),
  scanner_message_too_large: failure("scan", "扫描结果过大", "单条扫描数据超过大小限制。", "已识别结果已保留，请更新扫描助手后重试。", retryScan),
  scanner_transport_failed: failure("scan", "扫描结果传输失败", "扫描结果回传网页时出错。", "已识别结果已保留，请重试；持续出现请查看日志。", retryScan),
  scan_result_stream_incomplete: failure("scan", "部分扫描结果未收到", "网页收到的数量与扫描完成数不一致。", "已收到的驱动盘会正常导入且不会删除旧盘，可重新扫描补全。", retryScan, { severity: "warning" }),
  scan_no_progress_timeout: failure("scan", "扫描长时间无进展", "连续 3 分钟没有新的扫描进度，已自动停止。", "请确认游戏仍停留在驱动盘界面且未被遮挡，然后重新扫描。", retryScan),
  scanner_heartbeat_lost: failure("scan", "扫描器失去响应", "连续 30 秒未收到扫描器回应。", "请确认扫描助手仍在运行，然后重新连接。", retryConnect),
  scan_partial_failure: failure("scan", "部分驱动盘未识别", "扫描已完成，但有少量驱动盘识别失败。", "已识别的驱动盘均已导入，原有旧盘全部保留。", [
    { kind: "retry_scan", label: "重新扫描" },
    { kind: "open_logs", label: "打开日志" },
  ], { severity: "warning" }),
  scan_result_invalid: failure("scan", "扫描结果格式异常", "返回的数据缺少有效的驱动盘列表。", "请更新扫描助手后重试。", retryScan),
  scan_failed: failure("scan", "扫描中断", "扫描过程中出现错误。", "请重试；如持续失败可打开日志或复制诊断信息。", retryScan),
  import_failed: failure("import", "导入仓库失败", "扫描已完成，但写入仓库时出错。", "请重试导入，无需重新扫描。", [
    { kind: "retry_import", label: "重试导入" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ]),
  uac_rejected: failure("capture", "已取消管理员授权", "你取消了系统授权，抓包尚未开始。", "重新点击开始抓包并在系统弹窗中点「是」，或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  pktmon_busy: failure("capture", "系统网络监听被占用", "其他抓包工具或上次未退出的进程正在占用监听。", "请先关闭其他抓包工具或重启扫描助手后再试，也可改用屏幕扫描（OCR）。", retryCapture),
  permission_denied: failure("capture", "缺少管理员权限", "未能获得抓取本机数据所需的管理员权限。", "请在系统授权窗口中点「是」，或改用屏幕扫描（OCR）。", retryCapture),
  unsupported_version: failure("capture", "新版本暂不支持抓包", "游戏刚更新版本，抓包规则尚未适配完成。", "等待适配期间，可直接使用屏幕扫描（OCR）。", switchToOcr),
  seed_not_found: failure("capture", "未捕获到登录数据", "检测到了游戏通信，但没有拿到进入街区时的初始数据。", "请退回游戏登录页重新进入，或重启游戏后再试。", retryCapture),
  lease_expired: failure("capture", "抓包等待超时", "后台等待已超时，已自动停止。", "如需继续读取，请重新开始抓包。", retryCapture, { severity: "warning" }),
  capture_busy: failure("capture", "正在抓包", "当前已有正在进行的抓包任务。", "请等待完成，或先取消抓包后再试。", [{ kind: "open_logs", label: "打开日志" }], { severity: "warning" }),
  scanner_busy: failure("capture", "屏幕扫描正在运行", "屏幕扫描期间不能同时启动抓包。", "请先停止或等待屏幕扫描完成。", switchToOcr, { severity: "warning" }),
  capture_unsupported: failure(
    "helper",
    "需要更新扫描助手",
    "当前扫描助手版本不支持抓包读取。",
    canFallbackToOcrDuringHelperUpgrade()
      ? `请更新到 v${CAPTURE_MIN_HELPER_VERSION} 或更高版本；更新前可先用屏幕扫描（OCR）。`
      : `请更新到 v${CAPTURE_MIN_HELPER_VERSION} 或更高版本后再继续导入。`,
    canFallbackToOcrDuringHelperUpgrade()
      ? [
          { kind: "update_helper", label: "更新助手" },
          { kind: "switch_to_ocr", label: "暂用屏幕扫描（OCR）" },
        ]
      : [{ kind: "update_helper", label: "更新助手" }],
    { severity: "warning" },
  ),
  capture_not_ready: failure("prepare", "抓包还没准备好", "抓包组件尚未完成检查。", "请重试抓包，或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_prepare_timeout: failure("prepare", "抓包组件准备超时", "长时间未能完成下载或安装。", "请检查网络后重试，或先用屏幕扫描（OCR）。", repairCapture),
  capture_prepare_stalled: failure("prepare", "抓包组件下载无进展", "连续 90 秒没有下载进展。", "请检查网络后重试修复，或先用屏幕扫描（OCR）。", repairCapture),
  capture_start_timeout: failure("capture", "启动抓包超时", "等待启动超时，可能是系统授权弹窗被遮挡在后台。", "请看看任务栏是否有闪烁的盾牌图标并点允许，或重启扫描助手后重试。", retryCapture),
  capture_stop_timeout: failure("capture", "停止抓包超时", "15 秒内未收到扫描助手回复。", "请重新连接助手，或在系统托盘中重启助手。", retryConnect),
  capture_client_timeout: failure("capture", "抓包等待超时", "超过 3 分钟未收到背包数据，已自动停止。", "请重新开始后进入游戏（已在街区需退回登录页重进）；若开启了加速器或代理，可暂时关闭后再试，或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_timeout: failure("capture", "抓包等待超时", "超过 3 分钟未检测到进入游戏，已自动停止。", "请先点开始抓包，再进入游戏；若开启了加速器或代理，可暂时关闭后再试，或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  in_town_timeout: failure("capture", "未检测到重新登录", "游戏一直停留在街区，等待期间未退回登录页重进。", "请重试抓包，并在游戏里按 ESC 菜单 → 返回登录页 → 重新进入。", retryCapture, { severity: "warning" }),
  capture_manifest_unreachable: failure("prepare", "无法获取抓包组件信息", "扫描助手暂时无法连接下载源。", "请检查网络或代理设置后重试，也可先用屏幕扫描（OCR）。", retryCapture),
  capture_manifest_invalid: failure("prepare", "抓包组件信息无效", "下载到的组件清单格式有误。", "请稍后重试或更新扫描助手，也可先用屏幕扫描（OCR）。", retryCapture),
  capture_manifest_not_ready: failure("prepare", "抓包暂未开放", "当前抓包组件正在维护或暂未开放。", "请稍后再试，期间可直接用屏幕扫描（OCR）。", switchToOcr, { severity: "warning" }),
  capture_download_failed: failure("prepare", "抓包组件下载失败", "暂时无法下载抓包组件。", "请检查网络后重试，或先用屏幕扫描（OCR）。", repairCapture),
  capture_package_corrupt: failure("prepare", "抓包组件文件损坏", "下载的组件不完整或校验未通过。", "请重新下载并修复组件，或改用屏幕扫描（OCR）。", repairCapture),
  capture_datamine_corrupt: failure("prepare", "抓包规则文件损坏", "下载的协议规则文件校验未通过。", "请重新下载并修复组件，或改用屏幕扫描（OCR）。", repairCapture),
  capture_install_failed: failure("prepare", "抓包组件安装失败", "无法解压或安装抓包组件。", "请重新下载并修复组件；如仍失败请改用屏幕扫描（OCR）。", repairCapture),
  capture_install_access_denied: failure("prepare", "没有权限安装抓包组件", "系统或安全软件拒绝写入组件目录。", "请检查安全软件拦截记录后重试修复，或改用屏幕扫描（OCR）。", repairCapture),
  capture_not_installed: failure("prepare", "抓包组件未安装", "本地缺少抓包组件文件。", "请重新下载并修复组件，或改用屏幕扫描（OCR）。", repairCapture),
  capture_manifest_updating: failure("prepare", "抓包正在适配新版本", "正在适配游戏新版本协议，暂时不可用。", "适配期间可直接使用屏幕扫描（OCR）或展柜/文件导入。", switchToOcr, { severity: "warning" }),
  capture_engine_start_failed: failure("capture", "抓包程序启动失败", "未能启动抓包程序。", "请重试并在系统授权弹窗点「是」；仍失败可检查安全软件或改用屏幕扫描（OCR）。", retryCapture),
  capture_engine_stopping: failure("capture", "上次抓包正在结束", "系统网络监听尚未完全释放，请稍等几秒再试。", "通常几秒内会自动结束；如一直未释放，可重启助手或改用屏幕扫描（OCR）。", retryCapture, { severity: "warning" }),
  capture_engine_blocked_by_av: failure("capture", "抓包程序可能被安全软件拦截", "系统安全中心或杀毒软件阻止了抓包程序运行。", "请查看安全软件的拦截记录，或改用无需管理员权限的屏幕扫描（OCR）。", [
    { kind: "switch_to_ocr", label: "改用屏幕扫描（OCR）" },
    { kind: "retry_capture", label: "重试抓包" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  capture_engine_failed: failure("capture", "抓包读取失败", "未能成功读取游戏数据。", "请重试抓包，或复制诊断信息反馈，也可改用屏幕扫描（OCR）。", retryCapture),
  capture_engine_exited: failure("capture", "抓包程序意外退出", "读取完成前抓包程序提前退出了。", "请检查安全软件是否有拦截提示并重试，或改用屏幕扫描（OCR）。", retryCapture),
  helper_update_required: failure(
    "helper",
    "需要更新扫描助手",
    "抓包组件需要更新版本的扫描助手。",
    canFallbackToOcrDuringHelperUpgrade()
      ? "请更新到最新版扫描助手，更新前可先用屏幕扫描（OCR）。"
      : "请更新到最新版扫描助手后再继续导入。",
    canFallbackToOcrDuringHelperUpgrade()
      ? [
          { kind: "update_helper", label: "更新扫描助手" },
          { kind: "switch_to_ocr", label: "暂用屏幕扫描（OCR）" },
        ]
      : [{ kind: "update_helper", label: "更新扫描助手" }],
    { retryable: false, severity: "warning" },
  ),
  capture_import_failed: failure("import", "保存数据失败", "游戏数据已读取，但写入当前账号时出错。", "请确认目标账号正确后重试导入。", [
    { kind: "retry_import", label: "重试导入" },
    { kind: "open_logs", label: "打开日志" },
  ]),
  drive_disc_storage_quota_exceeded: failure("import", "浏览器存储空间不足", "浏览器本地存储已满，本次未导入。", "请先前往「设置」导出完整备份，再删除不需要的旧账号后重试（不要直接清空浏览器站点数据，以免丢失本地仓库）。", [
    { kind: "copy_diagnostics", label: "复制诊断信息" },
    { kind: "open_logs", label: "打开日志" },
  ], { retryable: false }),
  packet_capture_stale_snapshot: failure("import", "这份抓包数据较旧", "这份数据的生成时间早于账号里已导入的记录，已停止覆盖。", "请重新进入游戏抓最新数据，或切换为「保留旧盘」导入。", retryCapture, { severity: "warning" }),
  packet_capture_empty_overwrite_rejected: failure("import", "没有读到驱动盘", "本次抓包结果为空，已保留现有仓库以防清空。", "请退回登录页重新抓包，或切换为「保留旧盘」。", retryCapture, { severity: "warning" }),
  capture_receipt_digest_mismatch: failure("import", "本次数据不一致", "同一任务收到了内容不一致的结果，已停止写入。", "请重新抓包后再导入。", [
    { kind: "retry_capture", label: "重新抓包" },
    { kind: "copy_diagnostics", label: "复制诊断信息" },
  ]),
  target_owner_missing: failure("import", "目标账号不存在", "选中的导入账号已被删除。", "请重新选择目标账号后再导入。", [
    { kind: "retry_capture", label: "重新抓包" },
  ]),
  current_owner_mismatch: failure("import", "当前账号已切换", "当前激活的账号与抓包目标不一致，已暂停写入。", "请切回原账号，或在预览顶部重新选择导入账号后重试。", [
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
  fallback: { phase?: ScannerFailurePhase; code?: string; helperVersion?: string; ocrMinVersion?: string } = {},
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

  const helperUpgradeCode = code === "capture_unsupported" || code === "helper_update_required"
  const effectiveHelperVersion = fallback.helperVersion ?? input.helperVersion ?? sourceDetails.helperVersion
  const ocrFallbackBlocked = helperUpgradeCode && !canFallbackToOcrDuringHelperUpgrade(
    effectiveHelperVersion,
    fallback.ocrMinVersion ?? OCR_MIN_HELPER_VERSION,
  )
  const resolvedActions = (!browserRecovery && actions.length ? actions : catalog.actions.map(action => ({ ...action })))
    .filter(action => !(ocrFallbackBlocked && action.kind === "switch_to_ocr"))
  const resolvedRemedy = ocrFallbackBlocked
    ? (code === "capture_unsupported"
      ? `请更新到 v${CAPTURE_MIN_HELPER_VERSION} 或更高版本后再继续导入。`
      : "请更新到最新版扫描助手后再继续导入。")
    : (!browserRecovery && hasChinese(input.remedy) ? String(input.remedy) : catalog.remedy)

  return {
    code,
    phase,
    severity: startupRecovery ? catalog.severity : input.severity === "warning" ? "warning" : catalog.severity,
    title: !browserRecovery && hasChinese(input.title) ? String(input.title) : catalog.title,
    message: !browserRecovery && hasChinese(rawMessage) ? String(rawMessage) : catalog.message,
    remedy: resolvedRemedy,
    retryable: input.retryable === undefined ? catalog.retryable : input.retryable !== false,
    actions: resolvedActions.length ? resolvedActions : [{ kind: "update_helper", label: "更新扫描助手" }],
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
