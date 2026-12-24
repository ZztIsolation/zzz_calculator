import { describe, expect, it, vi } from "vitest"
import MatrixReporter from "../../e2e/matrix-reporter"

describe("Playwright case accounting", () => {
  it("separates intentional skips, interrupted and unstarted cases", () => {
    const reporter = new MatrixReporter()
    const sample = (expectedStatus: string, ...statuses: string[]) => ({
      expectedStatus, results: statuses.map(status => ({ status })),
      annotations: [{ type: "skip", description: "fixture disabled" }],
      titlePath: () => ["sample"], outcome: () => "skipped",
    })
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    try {
      reporter.onBegin(null, { allTests: () => [
        sample("skipped", "skipped"), sample("passed", "interrupted"),
        sample("passed", "skipped"), sample("passed"),
      ] } as any)
      reporter.onEnd()
      expect(log).toHaveBeenCalledWith("Playwright cases", expect.objectContaining({
        executed: 0, skipped: 1, interrupted: 1, notRun: 2,
      }))
    } finally {
      log.mockRestore()
    }
  })
})
