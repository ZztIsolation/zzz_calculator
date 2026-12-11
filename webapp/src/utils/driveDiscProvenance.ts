export type DriveDiscSourceKey = "enkaZzz" | "packetCapture" | "accountSnapshot" | "scanner" | "calculatorJson" | "manual"

export type DriveDiscSourceDescriptor = {
  key: DriveDiscSourceKey
  label: string
  tagType: "default" | "info" | "success" | "warning"
}

const SOURCE_DESCRIPTORS: DriveDiscSourceDescriptor[] = [
  { key: "enkaZzz", label: "Enka", tagType: "info" },
  { key: "packetCapture", label: "抓包", tagType: "info" },
  { key: "accountSnapshot", label: "快照", tagType: "default" },
  { key: "scanner", label: "扫描器", tagType: "success" },
  { key: "calculatorJson", label: "JSON", tagType: "default" },
  { key: "manual", label: "手动", tagType: "warning" },
]

const INTERNAL_DISC_ID_PREFIXES = [
  "snapshot-disc:",
  "snapshot-disc-pending-",
  "enka-disc:",
  "enka-",
  "scanner-disc-",
  "disc-",
]

function legacySourceKey(source: any): DriveDiscSourceKey | null {
  const type = String(source?.type ?? "").trim().toLowerCase()
  if (!type) {
    return source?.sequence !== null
      && source?.sequence !== undefined
      && String(source.sequence).trim() !== ""
      ? "scanner"
      : null
  }
  if (type.startsWith("enka")) return "enkaZzz"
  if (type === "packet-capture" || type === "zzz-packet-capture") return "packetCapture"
  if (type === "zzz-calculator-account-snapshot" || type === "account-snapshot") {
    const kind = String(source?.sourceKind ?? "").trim().toLowerCase()
    return kind === "packet-capture" ? "packetCapture" : "accountSnapshot"
  }
  if (type === "zzz-scanner" || type === "scanner") return "scanner"
  if (type === "calculator-json" || type === "zzz-calculator-drive-disc-export" || type === "json") {
    return "calculatorJson"
  }
  if (type === "manual") return "manual"
  return null
}

export function driveDiscSourceDescriptors(disc: any): DriveDiscSourceDescriptor[] {
  const present = new Set<DriveDiscSourceKey>()
  const provenance = disc?.provenance
  if (provenance && typeof provenance === "object") {
    for (const descriptor of SOURCE_DESCRIPTORS) {
      if (descriptor.key === "packetCapture" || descriptor.key === "accountSnapshot") continue
      if (provenance[descriptor.key]) present.add(descriptor.key)
    }
    const snapshot = provenance.accountSnapshot
    if (snapshot && typeof snapshot === "object") {
      const kind = String(snapshot.sourceKind ?? "").trim().toLowerCase()
      if (kind === "packet-capture") present.add("packetCapture")
      else present.add("accountSnapshot")
    }
  }
  const legacyKey = legacySourceKey(disc?.source)
  if (legacyKey) present.add(legacyKey)
  return SOURCE_DESCRIPTORS.filter(descriptor => present.has(descriptor.key))
}

export function driveDiscScannerSequence(disc: any): string | null {
  const scannerProvenance = disc?.provenance?.scanner
  const legacyScanner = legacySourceKey(disc?.source) === "scanner"
  if (!scannerProvenance && !legacyScanner) return null
  const value = scannerProvenance?.lastSequence ?? disc?.source?.sequence
  if (value === null || value === undefined || String(value).trim() === "") return null
  return String(value)
}

export function driveDiscGameInstanceUid(disc: any): string | null {
  const raw = disc?.provenance?.accountSnapshot?.instanceUid
    ?? disc?.provenance?.enkaZzz?.equipmentUid
    ?? disc?.source?.instanceUid
    ?? disc?.source?.equipmentUid
    ?? null
  const text = raw === null || raw === undefined ? "" : String(raw).trim()
  if (text) return text
  const id = String(disc?.id ?? "").trim()
  const snapshotMatch = id.match(/^snapshot-disc:[^:]+:(\d+)$/i)
  if (snapshotMatch) return snapshotMatch[1]
  return null
}

export function driveDiscDisplayId(disc: any): string {
  const sequence = driveDiscScannerSequence(disc)
  if (sequence !== null) return `#${sequence}`
  const instanceUid = driveDiscGameInstanceUid(disc)
  if (instanceUid) return `#${instanceUid}`
  const id = String(disc?.id ?? "").trim()
  if (!id) return ""
  const lower = id.toLowerCase()
  if (INTERNAL_DISC_ID_PREFIXES.some(prefix => lower.startsWith(prefix))) {
    return ""
  }
  return id
}

export function driveDiscSourceText(disc: any, { includeScannerSequence = false } = {}): string {
  const sequence = includeScannerSequence ? driveDiscScannerSequence(disc) : null
  return driveDiscSourceDescriptors(disc)
    .map(descriptor => descriptor.key === "scanner" && sequence !== null
      ? `${descriptor.label} #${sequence}`
      : descriptor.label)
    .join("、")
}
