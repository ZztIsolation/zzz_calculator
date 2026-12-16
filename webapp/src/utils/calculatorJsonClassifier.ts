export type CalculatorJsonEntrySurface = "account-snapshot" | "personal-backup" | "drive-discs"

export type CalculatorJsonClassification =
  | { kind: "empty" }
  | { kind: "invalid-json"; message: string }
  | { kind: "personal-backup"; version: number; parsed: any }
  | { kind: "recovery-copy"; version: number | null; parsed: any }
  | { kind: "unreadable-data"; parsed: any }
  | { kind: "account-snapshot"; version: number; parsed: any }
  | { kind: "drive-disc-export"; version: number; parsed: any }
  | { kind: "scanner-or-disc-raw"; parsed: any }
  | { kind: "unsupported-version"; format: string; version: unknown }
  | { kind: "unknown-format"; format: string }
  | { kind: "unrecognized"; parsed: any }

export type WrongEntryGuidance = {
  blocked: boolean
  title?: string
  message?: string
  actionLabel?: string
  targetRoute?: string
  targetFocusSelector?: string
}

export function classifyCalculatorJson(rawText: string): CalculatorJsonClassification {
  const trimmed = String(rawText ?? "").trim()
  if (!trimmed) return { kind: "empty" }

  let parsed: any
  try {
    parsed = JSON.parse(trimmed)
  } catch (error) {
    return {
      kind: "invalid-json",
      message: error instanceof Error ? error.message : String(error),
    }
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const format = typeof parsed.format === "string" ? parsed.format.trim() : ""
    if (format) {
      const version = parsed.version
      if (format === "zzz-calculator-personal-backup") {
        return version === 1
          ? { kind: "personal-backup", version: 1, parsed }
          : { kind: "unsupported-version", format, version }
      }
      if (format === "zzz-calculator-recovery-copy") {
        return { kind: "recovery-copy", version: typeof version === "number" ? version : null, parsed }
      }
      if (format === "zzz-calculator-unreadable-data") {
        return { kind: "unreadable-data", parsed }
      }
      if (format === "zzz-calculator-account-snapshot") {
        return version === 1
          ? { kind: "account-snapshot", version: 1, parsed }
          : { kind: "unsupported-version", format, version }
      }
      if (format === "zzz-calculator-drive-disc-export") {
        return version === 1
          ? { kind: "drive-disc-export", version: 1, parsed }
          : { kind: "unsupported-version", format, version }
      }
      return { kind: "unknown-format", format }
    }

    if (
      Array.isArray(parsed.driveDiscs)
      || Array.isArray(parsed.drive_discs)
      || Array.isArray(parsed.discs)
      || Array.isArray(parsed.items)
      || Array.isArray(parsed.data)
      || Array.isArray(parsed.export)
      || ("序号" in parsed && "名称" in parsed)
    ) {
      return { kind: "scanner-or-disc-raw", parsed }
    }
    return { kind: "unrecognized", parsed }
  }

  if (Array.isArray(parsed)) {
    return { kind: "scanner-or-disc-raw", parsed }
  }

  return { kind: "unrecognized", parsed }
}

export function wrongEntryGuidanceFor(
  classification: CalculatorJsonClassification,
  surface: CalculatorJsonEntrySurface,
): WrongEntryGuidance {
  if (classification.kind === "recovery-copy") {
    return {
      blocked: true,
      title: "这是损坏数据的恢复前抢救副本",
      message: "该文件保留了损坏存储的原始内容供人工修复，不能直接作为常规备份或导入文件读取。",
    }
  }
  if (classification.kind === "unreadable-data") {
    return {
      blocked: true,
      title: "这是无法解析的原始本地数据导出文件",
      message: "该文件仅用于故障排查与人工抢救，不能直接导入页面。",
    }
  }
  if (classification.kind === "unsupported-version") {
    return {
      blocked: true,
      title: "文件格式版本不受当前页面支持",
      message: `文件格式为 ${classification.format}（版本 ${String(classification.version ?? "未知")}），请刷新升级网页后再试。`,
    }
  }
  if (classification.kind === "unknown-format") {
    return {
      blocked: true,
      title: "无法识别该 JSON 文件格式",
      message: `未知的文件标识「${classification.format}」，请确认选择了正确的导出文件。`,
    }
  }

  if (surface === "account-snapshot") {
    if (classification.kind === "personal-backup") {
      return {
        blocked: true,
        title: "你选的是「完整个人备份」文件",
        message: "完整备份会整站替换全部账号、预设与计算配置，请前往设置页恢复。",
        actionLabel: "前往完整备份恢复",
        targetRoute: "/settings#personal-backup",
      }
    }
    if (classification.kind === "drive-disc-export" || classification.kind === "scanner-or-disc-raw") {
      return {
        blocked: true,
        title: "你选的是纯「驱动盘列表」文件",
        message: "该文件仅包含驱动盘词条，不包含角色资料，请前往驱动盘仓库进行批量导入。",
        actionLabel: "前往驱动盘仓库",
        targetRoute: "/discs",
      }
    }
  }

  if (surface === "personal-backup") {
    if (classification.kind === "account-snapshot") {
      return {
        blocked: true,
        title: "你选的是「单账号数据文件」",
        message: "该文件仅包含单个账号的驱动盘与角色练度，不能用于整站备份恢复，请前往展柜页导入。",
        actionLabel: "前往展柜页导入",
        targetRoute: "/import#account-snapshot",
      }
    }
    if (classification.kind === "drive-disc-export" || classification.kind === "scanner-or-disc-raw") {
      return {
        blocked: true,
        title: "你选的是纯「驱动盘列表」文件",
        message: "该文件仅包含驱动盘词条，请前往驱动盘仓库使用「批量导入」。",
        actionLabel: "前往驱动盘仓库",
        targetRoute: "/discs",
      }
    }
  }

  if (surface === "drive-discs") {
    if (classification.kind === "personal-backup") {
      return {
        blocked: true,
        title: "你选的是「完整个人备份」文件",
        message: "完整备份包含全站所有账号与计算设置，请前往设置页执行完整恢复。",
        actionLabel: "前往完整备份恢复",
        targetRoute: "/settings#personal-backup",
      }
    }
  }

  return { blocked: false }
}
