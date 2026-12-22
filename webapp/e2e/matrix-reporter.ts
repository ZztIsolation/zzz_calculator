import type { Reporter, Suite } from "@playwright/test/reporter"

export default class MatrixReporter implements Reporter {
  private suite!: Suite

  onBegin(_: unknown, suite: Suite) {
    this.suite = suite
  }

  onEnd() {
    const counts = { executed: 0, skipped: 0, notRun: 0, interrupted: 0, failed: 0, retried: 0, flaky: 0 }
    for (const test of this.suite.allTests()) {
      const last = test.results.at(-1)
      if (!last || (last.status === "skipped" && test.expectedStatus !== "skipped")) {
        counts.notRun++
        continue
      }
      if (last.status === "interrupted") {
        counts.interrupted++
        continue
      }
      if (last.status === "skipped") {
        counts.skipped++
        const reason = test.annotations.find(a => a.type === "skip" || a.type === "fixme")?.description
        console.log("Skipped", test.titlePath().join(" / "), reason ?? "No reason recorded")
        continue
      }
      counts.executed++
      if (test.results.length > 1) counts.retried++
      if (test.outcome() === "unexpected") counts.failed++
      if (test.outcome() === "flaky") counts.flaky++
    }
    console.log("Playwright cases", counts)
  }
}
