import { execFileSync } from "node:child_process"
import { cp } from "node:fs/promises"
import path from "node:path"
import { availablePort, isolatedTestEnv, withIsolatedWebapp } from "./isolated-webapp.js"

await withIsolatedWebapp(async root => {
    const cwd = path.join(root, "webapp")
    const data = path.join(root, "zzz-agent-browser-data")
    await cp(path.join(root, "data"), data, { recursive: true })
    const run = (entry, args, env = {}) => execFileSync(process.execPath, [
        path.join(cwd, "node_modules", entry), ...args,
    ], { cwd, stdio: "inherit", env: { ...isolatedTestEnv(root), ...env } })
    run("vite/bin/vite.js", ["build"], { VITE_INCLUDE_MAINTENANCE: "true" })
    const port = await availablePort()
    run("@playwright/test/cli.js", [
        "test", "--workers=1", "--project=desktop-1920", "--retries=0", "--reporter=line",
        "--output", path.resolve("output/playwright/maintenance", path.basename(root)),
        "--grep", "agent-maintenance[.]e2e|maintenance|disposable catalog",
        ...["agent-maintenance", "layout", "ellen-integration", "jane-modeling", "fioni-modeling",
            "nangongyu-release", "severian", "seed-zhu-yuan", "vivian-phase2"].map(name => `e2e/${name}.e2e.ts`),
    ], {
        ZZZ_MAINTENANCE_BROWSER: "1", HOST: "127.0.0.1", PLAYWRIGHT_PORT: String(port),
        MAINTENANCE_ENABLED: "true", ZZZ_CALCULATOR_DATA_DIR: data,
    })
}, "zzz-agent-browser-")
