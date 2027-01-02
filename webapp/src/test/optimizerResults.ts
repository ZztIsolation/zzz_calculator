// 当前可恢复的最小榜单。旧版、非法算法和损坏格式用例仍直接构造原始输入。
export const RESULTS_KEY = "zzz-calculator.webapp.optimizer-results.v1"

export function cachedRanking(resultSchemes: readonly unknown[], catalogFingerprint?: string) {
  const completedSettings = { algorithm: "exact-super-bound", enableUpperBoundPruning: true }
  return {
    calculationSemanticsVersion: 9,
    catalogFingerprint,
    completedSettings,
    completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, ...completedSettings }),
    resultSchemes,
  }
}

export function storeRankings(entries: Record<string, unknown>) {
  localStorage.setItem(RESULTS_KEY, JSON.stringify({ version: 2, entries }))
}
