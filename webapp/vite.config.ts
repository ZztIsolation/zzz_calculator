import vue from "@vitejs/plugin-vue"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

import {
  assertBrowserCompatibilityBundle,
  assertBrowserCompatibilityOutputDirectory,
  assertBrowserCompatibilitySources,
} from "../scripts/browser-compatibility-guard.js"
import { compareReleaseVersions, validateCaptureManifest } from "../scripts/validate-capture-manifest.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, "..")
const coreDir = path.join(rootDir, "core")
const configDir = path.join(rootDir, "config")
const runtimeDir = path.join(__dirname, "src", "runtime")
const pagesDir = path.join(rootDir, "dist", "pages")
const scannerManifestMeta = JSON.parse(readFileSync(path.join(configDir, "scanner-manifest.json"), "utf8"))

function browserCompatibilityPlugin() {
  return {
    name: "zzz-browser-compatibility",
    buildStart() {
      assertBrowserCompatibilitySources(rootDir)
    },
    generateBundle(_options: unknown, bundle: Record<string, unknown>) {
      assertBrowserCompatibilityBundle(bundle)
    },
    writeBundle() {
      assertBrowserCompatibilityOutputDirectory(path.join(pagesDir, "static", "app"))
    },
  }
}

function scannerManifestPlugin() {
  return {
    name: "zzz-scanner-manifest",
    closeBundle() {
      const targetDir = path.join(pagesDir, "downloads", "zzz-scanner")
      mkdirSync(targetDir, { recursive: true })
      const scannerManifest = JSON.parse(readFileSync(path.join(configDir, "scanner-manifest.json"), "utf8"))
      const helperManifest = JSON.parse(readFileSync(path.join(configDir, "helper-manifest.json"), "utf8"))
      const captureManifest = JSON.parse(readFileSync(path.join(configDir, "capture-manifest.json"), "utf8"))
      if (helperManifest.schemaVersion !== 1) {
        throw new Error("Helper manifest must use schema 1.")
      }
      if (compareReleaseVersions(
        helperManifest.version,
        scannerManifest.launcherMinVersion,
        "Helper manifest version",
        "Scanner launcherMinVersion",
      ) < 0) {
        throw new Error(
          `Helper ${helperManifest.version} does not satisfy Scanner launcherMinVersion ${scannerManifest.launcherMinVersion}.`,
        )
      }
      validateCaptureManifest(captureManifest, { helperManifest })
      copyFileSync(path.join(configDir, "scanner-manifest.json"), path.join(targetDir, "manifest.json"))
      copyFileSync(path.join(configDir, "helper-manifest.json"), path.join(targetDir, "helper-manifest.json"))
      copyFileSync(path.join(configDir, "capture-manifest.json"), path.join(targetDir, "capture-manifest.json"))
    },
  }
}

export default defineConfig({
  define: {
    __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__: JSON.stringify(String(scannerManifestMeta.launcherMinVersion ?? "")),
    __ZZZ_SCANNER_VERSION__: JSON.stringify(String(scannerManifestMeta.scannerVersion ?? "")),
  },
  plugins: [browserCompatibilityPlugin(), vue(), scannerManifestPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@config": configDir,
      "@core": coreDir,
      "@runtime": runtimeDir,
    },
  },
  server: {
    fs: {
      allow: [rootDir],
    },
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/assets": "http://127.0.0.1:8787",
      "/static": "http://127.0.0.1:8787",
      "/downloads": "http://127.0.0.1:8787",
    },
  },
  build: {
    outDir: pagesDir,
    emptyOutDir: true,
    assetsDir: "static/app",
    rollupOptions: {
      input: {
        app: path.resolve(__dirname, "index.html"),
        optimizerBenchmark: path.resolve(__dirname, "optimizer-benchmark.html"),
      },
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, "/")
          // naive-ui 不整包打成一个 chunk：按组件实际被哪些页面使用来拆分，
          // 日期选择器、数据表等只有内部页或维护页使用的组件不进入首屏。
          if (
            /node_modules\/(vue|@vue\/runtime-core|@vue\/runtime-dom|@vue\/reactivity|pinia|vue-router)\//.test(normalizedId)
          ) {
            return "vue-vendor"
          }
          if (normalizedId.includes("node_modules/lucide-vue-next")) {
            return "icons"
          }
          if (normalizedId.includes("webapp/src/runtime/scanner-bridge")) {
            return "scanner"
          }
          if (normalizedId.includes("core/driveDiscOptimizer-core") || normalizedId.includes("optimizer.worker")) {
            return "optimizer-core"
          }
          if (normalizedId.includes("core/calculator-core") || normalizedId.includes("core/shared-combat")) {
            return "calculator-core"
          }
        },
      },
    },
  },
})
