import { config } from "@vue/test-utils"
import { afterEach, expect } from "vitest"

// Keep the component trace visible, and attribute even asynchronous warnings
// to the case that mounted the component. Leave application logging untouched.
const warnings: string[] = []
config.global.config.warnHandler = (message, _instance, trace) => {
  warnings.push(message)
  console.warn("[Vue warn]:", message, trace)
}

afterEach(() => {
  expect(warnings.splice(0), "Unexpected Vue warnings").toEqual([])
})
