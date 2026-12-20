// Keep level values on one line per row in agent_skills.json, and compact
// agents.json with 1-space indentation + single-line primitive leaf objects
// so catalog files stay well below the production validation limit of 1 MiB.
export function serializeDataFile(fileName, payload) {
    if (fileName === "agents.json") {
        const json = JSON.stringify(payload, null, 1)
        return json.replace(
            /\{\n([ ]+)("[a-zA-Z0-9_]+": (?:"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null)(?:,\n\1"[a-zA-Z0-9_]+": (?:"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null))*)\n[ ]+\}/g,
            (_, _indent, body) => `{ ${body.replace(/,\n\s+/g, ", ")} }`,
        ) + "\n"
    }
    const json = JSON.stringify(payload, null, 2)
    if (fileName !== "agent_skills.json") return json + "\n"
    return json.replace(
        /^( *)"values": \[([\s\d.,+eE-]+)\]/gm,
        (_, indent, values) => `${indent}"values": [${values.trim().replace(/,\s+/g, ", ")}]`,
    ) + "\n"
}
