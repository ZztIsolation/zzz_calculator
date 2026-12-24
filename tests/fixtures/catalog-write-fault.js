// Loaded only by catalog-api.test.js in its disposable child process.
import fs from "node:fs/promises"
import path from "node:path"
import { syncBuiltinESMExports } from "node:module"

const data = process.env.ZZZ_CALCULATOR_DATA_DIR
if (!path.basename(path.dirname(data)).startsWith("zzz-catalog-cache-")) throw new Error("Expected test catalog")
const rename = fs.rename
fs.rename = async (from, to) => {
    if (to !== path.join(data, "w_engines.json")) return rename(from, to)
    const fault = await fs.readFile(path.join(data, "..", "rename-fault"), "utf8").catch(() => "")
    if (fault === "before") throw new Error("Simulated replacement failure")
    await rename(from, to)
    if (fault === "after") {
        const payload = JSON.parse(await fs.readFile(to, "utf8"))
        payload.wEngines.at(-1).name.zhCN = "外部修改"
        await fs.writeFile(to, JSON.stringify(payload))
    }
}
syncBuiltinESMExports()
