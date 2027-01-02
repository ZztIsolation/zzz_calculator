import type { Catalog, CatalogMeta } from "@/types/calculation"
import { defineStore } from "pinia"
import { markRaw } from "vue"
import { toWireCatalog } from "@core/calculator-core.js"
import { driveDiscImportFingerprint } from "@core/drive-disc-import/transaction-plan.js"
import { invalidateCatalogCache, loadCatalog, loadMeta } from "@runtime/catalog-loader.js"
import { auditIconCoverage } from "@/utils/assets"

export const useCatalogStore = defineStore("catalog", {
  state: () => ({
    catalog: null as Catalog | null,
    meta: null as CatalogMeta | null,
    loading: false,
    generation: 0,
    error: "",
  }),
  getters: {
    // Compute once per loaded catalog. UI metadata omits scoring inputs such as level60.
    optimizerFingerprint: state => state.catalog
      ? "catalog:" + driveDiscImportFingerprint(toWireCatalog(state.catalog))
      : "",
    agents: state => state.meta?.agents ?? [],
    teammates: state => state.meta?.displayTeammateCombatBuffGroups
      ?? state.meta?.teammateCombatBuffGroups
      ?? state.catalog?.displayTeammateCombatBuffGroups
      ?? state.catalog?.teammateCombatBuffGroups
      ?? [],
    knownAgents: state => {
      const agents = state.meta?.agents ?? []
      const byId = new Set(agents.map((item: any) => String(item?.id ?? "")))
      const teammates = (
        state.catalog?.teammateCombatBuffGroups
        ?? state.meta?.teammateCombatBuffGroups
        ?? state.meta?.displayTeammateCombatBuffGroups
        ?? state.catalog?.displayTeammateCombatBuffGroups
        ?? []
      )
        .filter((item: any) => item?.id && !byId.has(String(item.id)))
        .map((item: any) => ({
          ...item,
          teammateOnly: true,
        }))
      return [...agents, ...teammates]
    },
    displayKnownAgents: state => {
      const rawAgents = state.meta?.displayAgents
        ?? state.catalog?.displayAgents
        ?? (state.meta?.agents ?? []).filter((item: any) => item?.hidden !== true)
      const defaultAgentId = String(state.meta?.defaultAgentId ?? state.catalog?.defaultAgentId ?? "").trim()
      const defaultIndex = defaultAgentId
        ? rawAgents.findIndex((agent: any) => agent?.id === defaultAgentId)
        : -1
      const agents = defaultIndex > 0
        ? [rawAgents[defaultIndex], ...rawAgents.slice(0, defaultIndex), ...rawAgents.slice(defaultIndex + 1)]
        : rawAgents
      const byId = new Set(agents.map((item: any) => String(item?.id ?? "")))
      const teammates = (
        state.meta?.displayTeammateCombatBuffGroups
        ?? state.catalog?.displayTeammateCombatBuffGroups
        ?? (state.meta?.teammateCombatBuffGroups ?? state.catalog?.teammateCombatBuffGroups ?? [])
          .filter((item: any) => item?.hidden !== true)
      )
        .filter((item: any) => item?.id && item?.hidden !== true && !byId.has(String(item.id)))
        .map((item: any) => ({
          ...item,
          teammateOnly: true,
        }))
      return [...agents, ...teammates]
    },
    defaultAgentId: state => String(state.meta?.defaultAgentId ?? state.catalog?.defaultAgentId ?? "").trim() || null,
    displayAgents: state => {
      const agents = state.meta?.displayAgents ?? state.catalog?.displayAgents ?? state.meta?.agents ?? []
      const defaultAgentId = String(state.meta?.defaultAgentId ?? state.catalog?.defaultAgentId ?? "").trim()
      if (!defaultAgentId) return agents
      const defaultIndex = agents.findIndex((agent: any) => agent?.id === defaultAgentId)
      if (defaultIndex <= 0) return agents
      return [agents[defaultIndex], ...agents.slice(0, defaultIndex), ...agents.slice(defaultIndex + 1)]
    },
    displayAgentSkills: state => state.meta?.displayAgentSkills ?? state.meta?.agentSkills ?? [],
    wEngines: state => state.meta?.wEngines ?? [],
    displayWEngines: state => state.meta?.displayWEngines ?? state.catalog?.displayWEngines ?? state.meta?.wEngines ?? [],
    driveDiscSets: state => state.catalog?.driveDiscSets ?? [],
    displayDriveDiscSets: state => state.meta?.displayDriveDiscSets ?? state.catalog?.displayDriveDiscSets ?? state.catalog?.driveDiscSets ?? [],
    combatBuffs: state => state.meta?.combatBuffs ?? [],
    iconAudit: state => auditIconCoverage(state.meta),
  },
  actions: {
    invalidate() {
      this.generation++
      this.loading = false
      invalidateCatalogCache()
      this.catalog = null
      this.meta = null
      this.error = ""
    },
    async load() {
      if (this.catalog && this.meta) {
        return
      }
      const generation = this.generation
      this.loading = true
      this.error = ""
      try {
        const [catalog, meta] = await Promise.all([loadCatalog(), loadMeta()])
        if (generation !== this.generation) return
        this.catalog = markRaw(catalog)
        this.meta = markRaw(meta)
      } catch (error) {
        if (generation !== this.generation) return
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        if (generation === this.generation) this.loading = false
      }
    },
  },
})
