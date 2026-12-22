import path from "node:path"
import { fileURLToPath } from "node:url"
import { tmpdir } from "node:os"

const root = fileURLToPath(new URL("../../", import.meta.url))
const data = process.env.ZZZ_CALCULATOR_DATA_DIR
const port = Number(process.env.PLAYWRIGHT_PORT)

// Require the disposable checkout itself, not just a matching directory name.
export const maintenanceSandbox = process.env.ZZZ_MAINTENANCE_BROWSER === "1"
  && path.dirname(path.resolve(root)) === path.resolve(tmpdir())
  && path.basename(root).startsWith("zzz-agent-browser-")
  && data === path.join(root, "zzz-agent-browser-data")
  && process.env.MAINTENANCE_ENABLED === "true"
  && Number.isInteger(port) && port >= 12000 && port <= 65535

if (process.env.ZZZ_MAINTENANCE_BROWSER === "1" && !maintenanceSandbox) {
  throw new Error("Missing isolated maintenance checkout, catalog or test port")
}
