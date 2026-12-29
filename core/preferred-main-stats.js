export function preferredMainStatSource(preferredDriveDiscs) {
    return preferredDriveDiscs?.mainStatLimits
        ?? preferredDriveDiscs?.mainStats
        ?? preferredDriveDiscs
        ?? {}
}

export function isMainStatSourceObject(source) {
    return source !== null && typeof source === "object" && !Array.isArray(source)
}

export function mainStatSlotValues(source, slot) {
    const raw = source?.[slot]
    return Array.isArray(raw) ? raw : raw ? [raw] : []
}

export function preferredMainStatSlotValue(preferredDriveDiscs, slot) {
    return preferredMainStatSource(preferredDriveDiscs)?.[slot]
}
