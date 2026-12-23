// Compact the two large catalogs with 1-space indentation and single-line
// primitive leaf objects, and keep level values on one line per row, so
// catalog files stay well below the production validation limit of 1 MiB.
const COMPACT_DATA_FILES = new Set(["agents.json", "agent_skills.json"])

export function serializeDataFile(fileName, payload) {
    if (!COMPACT_DATA_FILES.has(fileName)) return JSON.stringify(payload, null, 2) + "\n"
    const json = JSON.stringify(payload, null, 1).replace(
        /\{\n([ ]+)("[a-zA-Z0-9_]+": (?:"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null)(?:,\n\1"[a-zA-Z0-9_]+": (?:"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null))*)\n[ ]+\}/g,
        (_, _indent, body) => `{ ${body.replace(/,\n\s+/g, ", ")} }`,
    )
    if (fileName !== "agent_skills.json") return json + "\n"
    return json.replace(
        /^( *)"values": \[([\s\d.,+eE-]+)\]/gm,
        (_, indent, values) => `${indent}"values": [${values.trim().replace(/,\s+/g, ", ")}]`,
    ) + "\n"
}
