import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const APPLIED_DEFAULT_AGENT_STORAGE_KEY = "zzz-calculator.webapp.defaultAgentApplied.v1"

const agentsFilePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/agents.json")

export function currentDefaultAgentId(): string {
  const payload = JSON.parse(readFileSync(agentsFilePath, "utf8"))
  return typeof payload?.defaultAgentId === "string" ? payload.defaultAgentId.trim() : ""
}

export function appliedDefaultAgentDocument(ownerIds: string[] = ["default"]): string | null {
  const defaultAgentId = currentDefaultAgentId()
  if (!defaultAgentId) return null
  return JSON.stringify({
    version: 1,
    byOwner: Object.fromEntries(ownerIds.map(ownerId => [ownerId, defaultAgentId])),
  })
}
