import { AgentMaintenanceError, agentRevisions } from "../agentMaintenance.js"
import { buildMeta } from "../calculator.js"

export function routeCatalog(req, res, pathname, catalogs, sendJson, sendCatalog) {
    if (req.method === "GET" && pathname === "/api/meta") {
        sendJson(res, 200, buildMeta(catalogs.catalog))
        return true
    }

    if (req.method === "GET" && pathname === "/api/catalog") {
        sendCatalog(req, res)
        return true
    }

    return false
}

export function createMaintenanceRouter({
    catalogs, needsRefresh, sendJson, readDataFile, readBody, queueMaintenance, publishCatalog,
    saveTeammateBuff, saveBossEncounter, saveMaintenanceItem,
    deleteTeammateBuff, deleteTeammate, deleteBossMaintenanceItem,
    deleteAnomalyMaintenanceItem, deleteMaintenanceItem,
}) {
    return async function routeMaintenance(req, res, pathname) {
        if (req.method === "GET" && pathname === "/api/maintenance/catalog") {
            const [agents, agentSkills, wEngines, driveDiscSets, combatBuffs, bosses, anomalyEffects] = await Promise.all([
                readDataFile("agents.json"),
                readDataFile("agent_skills.json"),
                readDataFile("w_engines.json"),
                readDataFile("drive_disc_sets.json"),
                readDataFile("combat_buffs.json"),
                readDataFile("bosses.json"),
                readDataFile("anomaly_effects.json"),
            ])
            sendJson(res, 200, {
                ok: true,
                catalogRefreshRequired: needsRefresh(),
                data: {
                    agents,
                    agentRevisions: agentRevisions(agents.agents ?? []),
                    agentSkills,
                    wEngines,
                    driveDiscSets,
                    combatBuffs,
                    bosses,
                    anomalyEffects,
                    meta: buildMeta(catalogs.catalog),
                },
            })
            return true
        }

        if (req.method === "POST" && pathname === "/api/maintenance/refresh-catalog") {
            try {
                await queueMaintenance(publishCatalog)
                sendJson(res, 200, { ok: true })
            } catch {
                sendJson(res, 503, { ok: false, error: "运行目录仍无法刷新，请检查目录文件后重试。" })
            }
            return true
        }

        if (pathname.startsWith("/api/maintenance/")) {
            try {
                const parts = pathname.slice("/api/maintenance/".length).split("/")
                const resource = parts[0]

                if (req.method === "POST" || req.method === "PUT") {
                    const body = JSON.parse(await readBody(req) || "{}")
                    const result = resource === "teammate-buffs"
                        ? await saveTeammateBuff(body)
                        : resource === "boss-buffs" && body?.boss && body?.encounter
                            ? await saveBossEncounter(body)
                            : await saveMaintenanceItem(resource, body, req.headers)
                    sendJson(res, 200, {
                        ok: true,
                        data: result.payload,
                        savedItem: result.savedItem,
                        ...(result.agentRevision ? { agentRevision: result.agentRevision } : {}),
                        ...(result.catalogRefreshRequired ? { catalogRefreshRequired: true } : {}),
                        ...(result.maintenanceWarning ? { maintenanceWarning: result.maintenanceWarning } : {}),
                        ...(result.savedBoss ? { savedBoss: result.savedBoss } : {}),
                        ...(result.savedEncounter ? { savedEncounter: result.savedEncounter } : {}),
                        ...(result.compatibilityRepairs?.length ? { compatibilityRepairs: result.compatibilityRepairs } : {}),
                        meta: buildMeta(catalogs.catalog),
                    })
                    return true
                }

                if (req.method === "DELETE") {
                    let deleteResult
                    if (resource === "teammate-buffs") {
                        if (parts[2]) {
                            deleteResult = await deleteTeammateBuff(parts[1] ?? "", parts[2])
                        } else {
                            deleteResult = await deleteTeammate(parts[1] ?? "")
                        }
                    } else if (resource === "boss-buffs") {
                        deleteResult = await deleteBossMaintenanceItem(parts[1] ?? "", parts[2] ?? "")
                    } else if (resource === "anomaly-effects") {
                        deleteResult = await deleteAnomalyMaintenanceItem(parts[1] ?? "anomaly", parts[2] ?? "")
                    } else {
                        deleteResult = await deleteMaintenanceItem(resource, parts[1] ?? "", req.headers)
                    }
                    sendJson(res, 200, {
                        ok: true,
                        ...(deleteResult?.catalogRefreshRequired ? { catalogRefreshRequired: true } : {}),
                        ...(deleteResult?.maintenanceWarning ? { maintenanceWarning: deleteResult.maintenanceWarning } : {}),
                        meta: buildMeta(catalogs.catalog),
                    })
                    return true
                }
            } catch (error) {
                if (error instanceof AgentMaintenanceError) {
                    sendJson(res, error.status, { ok: false, code: error.code, error: error.message, ...error.details })
                    return true
                }
                sendJson(res, 400, {
                    ok: false,
                    error: error instanceof Error ? error.message : String(error),
                })
                return true
            }
        }

        return false
    }
}
