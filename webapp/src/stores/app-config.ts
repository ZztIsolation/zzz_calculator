import { defineStore } from "pinia"
import { loadAppConfig, type AppConfig } from "@/runtime/app-config"

const DEFAULT_CONFIG: AppConfig = {
  maintenanceEnabled: false,
  scanTelemetryEnabled: false,
  scanTelemetryRetentionDays: 30,
  enkaImportEnabled: false,
  driveDiscReservationsUiEnabled: false,
  driveDiscExclusionsUiEnabled: false,
  packetCaptureUiEnabled: false,
}

let configPromise: ReturnType<typeof loadAppConfig> | null = null

export const useAppConfigStore = defineStore("app-config", {
  state: () => ({
    loaded: false,
    config: { ...DEFAULT_CONFIG },
  }),
  getters: {
    driveDiscReservationsUiEnabled: state => state.config.driveDiscReservationsUiEnabled,
    driveDiscExclusionsUiEnabled: state => state.config.driveDiscExclusionsUiEnabled,
    enkaImportEnabled: state => state.config.enkaImportEnabled,
    packetCaptureUiEnabled: state => state.config.packetCaptureUiEnabled,
  },
  actions: {
    async load() {
      if (this.loaded) return this.config
      configPromise ??= loadAppConfig()
      try {
        this.config = await configPromise
        this.loaded = true
        return this.config
      } finally {
        configPromise = null
      }
    },
  },
})
