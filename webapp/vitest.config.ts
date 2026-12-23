import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import vue from "@vitejs/plugin-vue"
import { defineConfig } from "vitest/config"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const configDir = path.resolve(__dirname, "../config")
const scannerManifestMeta = JSON.parse(readFileSync(path.join(configDir, "scanner-manifest.json"), "utf8"))

export default defineConfig({
  define: {
    __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__: JSON.stringify(String(scannerManifestMeta.launcherMinVersion ?? "")),
    __ZZZ_SCANNER_VERSION__: JSON.stringify(String(scannerManifestMeta.scannerVersion ?? "")),
  },
  plugins: [vue()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@config": configDir,
      "@core": path.resolve(__dirname, "../core"),
      "@runtime": path.resolve(__dirname, "src/runtime"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
})
