import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
    SKILL_TAG_VALUES,
    SKILL_TYPE_VALUES,
    legacySkillTypeForMove,
    normalizeSkillTarget,
    normalizeSkillTargetsInValue,
    skillMultiplierTargetId,
    skillTargetMatches,
    skillTagsForMove,
    skillTypeForMove,
    unknownLegacySkillTargetPrefixes,
} from "../core/skillTargets.js"

assert.equal(skillMultiplierTargetId({ agentSkillId: "claret", categoryId: "special", moveId: "special_slash_gold" }), "skill:claret:special:special_slash_gold")
assert.equal(skillMultiplierTargetId({ agentSkillId: "claret", categoryId: "special" }), "")

assert.equal(skillTypeForMove({ id: "chain" }, { id: "chain_test" }), "")
assert.equal(skillTypeForMove({ id: "chain" }, { id: "ultimate_test" }), "")
assert.equal(legacySkillTypeForMove({ id: "chain" }, { id: "chain_test" }), "chain")
assert.equal(legacySkillTypeForMove({ id: "chain" }, { id: "ultimate_test" }), "ultimate")
assert.equal(skillTypeForMove({ id: "special" }, { id: "ex_test", skillType: "special" }), "special")
assert.equal(skillTypeForMove({ id: "chain" }, { id: "ultimate_misleading", skillType: "chain" }), "chain")

assert.deepEqual(normalizeSkillTarget({ categoryId: "chain", moveIdPrefixes: ["chain_"] }), [
    { kind: "skillType", skillType: "chain" },
])
assert.deepEqual(normalizeSkillTarget({ categoryId: "chain", moveIdPrefixes: ["ultimate_"] }), [
    { kind: "skillType", skillType: "ultimate" },
])
assert.deepEqual(normalizeSkillTarget({ agentSkillId: "agent_a", categoryId: "chain" }), [
    { kind: "specific", agentSkillId: "agent_a", categoryId: "chain", skillType: "chain" },
    { kind: "specific", agentSkillId: "agent_a", categoryId: "chain", skillType: "ultimate" },
])

const unknownLegacy = { categoryId: "chain", moveIdPrefixes: ["future_"] }
assert.deepEqual(normalizeSkillTarget(unknownLegacy), [unknownLegacy])
assert.deepEqual(unknownLegacySkillTargetPrefixes(unknownLegacy), ["future_"])
assert.equal(skillTargetMatches(
    unknownLegacy,
    { agentSkillId: "agent_a", categoryId: "chain", moveId: "future_finisher", rowId: "damage", skillType: "ultimate" },
), true)

const migrated = normalizeSkillTargetsInValue({
    effects: [{
        target: {
            kind: "skill",
            skillTargets: [
                { categoryId: "chain", moveIdPrefixes: ["chain_"] },
                { categoryId: "chain", moveIdPrefixes: ["ultimate_"] },
            ],
        },
    }],
})
assert.deepEqual(migrated.effects[0].target.skillTargets, [
    { kind: "skillType", skillType: "chain" },
    { kind: "skillType", skillType: "ultimate" },
])
assert.equal(JSON.stringify(migrated).includes("moveIdPrefixes"), false)

const chainSource = { agentSkillId: "agent_a", categoryId: "chain", moveId: "chain_test", rowId: "damage", skillType: "chain" }
const ultimateSource = { agentSkillId: "agent_a", categoryId: "chain", moveId: "ultimate_test", rowId: "damage", skillType: "ultimate" }
assert.equal(skillTargetMatches({ kind: "skillType", skillType: "chain" }, chainSource), true)
assert.equal(skillTargetMatches({ kind: "skillType", skillType: "chain" }, ultimateSource), false)
assert.equal(skillTargetMatches({ kind: "skillType", skillType: "ultimate" }, ultimateSource), true)
const dashSource = { agentSkillId: "agent_a", categoryId: "dodge", moveId: "dash_test", rowId: "damage", skillType: "dodge", skillTags: ["dashAttack"] }
const dodgeCounterSource = { ...dashSource, moveId: "dodge_counter_test", skillTags: [] }
const exSpecialSource = { agentSkillId: "agent_a", categoryId: "special", moveId: "ex_test", rowId: "damage", skillType: "special", skillTags: ["exSpecial"] }
const normalSpecialSource = { ...exSpecialSource, moveId: "normal_special_test", skillTags: [] }
const assistAttackSource = { agentSkillId: "agent_a", categoryId: "assist", moveId: "quick_assist_test", rowId: "damage", skillType: "assist", skillTags: ["assistAttack"] }
const supportActionSource = { ...assistAttackSource, moveId: "defensive_assist_test", skillTags: [] }
const fireSuppressionSource = { ...dashSource, moveId: "fire_suppression", skillTags: ["fireSuppression"] }
const taggedDodgeCounterSource = { ...dashSource, moveId: "dodge_counter", skillTags: ["dodgeCounter"] }
assert.deepEqual(normalizeSkillTarget({ kind: "skillTag", skillTag: "dashAttack" }), [{ kind: "skillTag", skillTag: "dashAttack" }])
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "dashAttack" }, dashSource), true)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "dashAttack" }, dodgeCounterSource), false)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "exSpecial" }, exSpecialSource), true)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "exSpecial" }, normalSpecialSource), false)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "assistAttack" }, assistAttackSource), true)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "assistAttack" }, supportActionSource), false)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "fireSuppression" }, fireSuppressionSource), true)
assert.equal(skillTargetMatches({ kind: "skillTag", skillTag: "dodgeCounter" }, taggedDodgeCounterSource), true)
assert.deepEqual(skillTagsForMove({ skillTags: ["dashAttack", "dashAttack", "unknown"] }), ["dashAttack"])
assert.equal(skillTargetMatches({ categoryId: "chain", moveIdPrefixes: ["ultimate_"] }, ultimateSource), true)
assert.equal(skillTargetMatches({ categoryId: "chain", moveIdPrefixes: ["ultimate_"] }, chainSource), false)
assert.equal(skillTargetMatches(
    { categoryId: "chain", moveIdPrefixes: ["ultimate_"] },
    { ...ultimateSource, moveId: "finisher_without_prefix" },
), true)

const wholeSpecificType = { kind: "specific", agentSkillId: "agent_a", categoryId: "chain", skillType: "ultimate" }
assert.equal(skillTargetMatches(wholeSpecificType, ultimateSource), true)
assert.equal(skillTargetMatches(wholeSpecificType, { ...ultimateSource, agentSkillId: "agent_b" }), false)
assert.equal(skillTargetMatches({ ...wholeSpecificType, moveId: "ultimate_test", rowId: "damage" }, ultimateSource), true)
assert.equal(skillTargetMatches({ ...wholeSpecificType, moveId: "ultimate_test", rowId: "other" }, ultimateSource), false)

const skillCatalog = JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills
const combatBuffCatalog = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
const dataRoots = [
    { source: "data/agents.json", data: JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")) },
    { source: "data/combat_buffs.json", data: combatBuffCatalog },
]
const skillsById = new Map(skillCatalog.map(skill => [skill.id, skill]))
const baseline = JSON.parse(readFileSync(new URL("./fixtures/skill-target-baseline.json", import.meta.url), "utf8"))
const skills = {}
for (const skill of skillCatalog) {
    const typeOwners = new Map()
    for (const category of skill.categories ?? []) {
        for (const move of category.moves ?? []) {
            const agentMoves = skills[skill.id] ??= {}
            const key = `${category.id}/${move.id}`
            assert.ok(!Object.hasOwn(agentMoves, key), `Duplicate skill ${skill.id}/${key}`)
            agentMoves[key] = { rows: move.rows?.length ?? 0, tags: [...(move.skillTags ?? [])].sort() }
            assert.ok(SKILL_TYPE_VALUES.has(move.skillType), `${skill.id}.${category.id}.${move.id} must have an explicit skillType`)
            for (const tag of move.skillTags ?? []) {
                assert.ok(SKILL_TAG_VALUES.has(tag), `${skill.id}.${category.id}.${move.id} has an invalid skill tag`)
            }
            assert.equal(new Set(move.skillTags ?? []).size, (move.skillTags ?? []).length, `${skill.id}.${category.id}.${move.id} must not repeat skill tags`)
            const owner = typeOwners.get(move.skillType)
            assert.ok(!owner || owner === category.id, `${skill.id}.${move.skillType} must belong to one category`)
            typeOwners.set(move.skillType, category.id)
            for (const row of move.rows ?? []) {
                assert.ok(row.id, `${skill.id}.${category.id}.${move.id} must not contain an empty row id`)
            }
        }
    }
}

const storedTargets = []
function collectSkillTargets(value, path, source, ownerId = null, output = storedTargets, location = "") {
    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            const key = item?.id ?? (item?.cinemaLevel != null ? `c${item.cinemaLevel}` : index)
            collectSkillTargets(item, `${path}[${index}]`, source, ownerId, output, `${location}[${key}]`)
        })
        return
    }
    if (!value || typeof value !== "object") {
        return
    }
    if (ownerId == null && value.id != null) {
        ownerId = value.id
        location = ""
    }
    if (Array.isArray(value.skillTargets)) {
        value.skillTargets.forEach((target, index) => output.push({ target, location, path: `${path}.skillTargets[${index}]`, source, ownerId }))
    }
    for (const [key, child] of Object.entries(value)) {
        collectSkillTargets(child, `${path}.${key}`, source, ownerId, output, location ? `${location}.${key}` : key)
    }
}
dataRoots.forEach(({ source, data }) => collectSkillTargets(data, source, source))

// Preserve the binding between a target and its effect, independent of list order.
function groupedTargets(items) {
    const groups = {}
    for (const { source, ownerId, location, target } of items) {
        const owners = groups[source] ??= {}
        const targets = owners[ownerId] ??= []
        targets.push(location + " -> " + Object.keys(target).sort().map(key => `${key}=${target[key]}`).join("/"))
    }
    for (const owners of Object.values(groups)) {
        for (const list of Object.values(owners)) list.sort()
    }
    return groups
}

function checkGroups(label, actual, expected) {
    for (const group of new Set([...Object.keys(actual), ...Object.keys(expected)])) {
        for (const key of new Set([...Object.keys(actual[group] ?? {}), ...Object.keys(expected[group] ?? {})])) {
            const value = actual[group]?.[key]
            const prior = expected[group]?.[key]
            assert.deepEqual(value, prior, `${label} ${group}/${key}: expected ${JSON.stringify(prior)}, actual ${JSON.stringify(value)}`)
        }
    }
}

const equipment = []
for (const [file, key] of [["w_engines", "wEngines"], ["drive_disc_sets", "sets"]]) {
    const source = `data/${file}.json`
    for (const record of JSON.parse(readFileSync(new URL(`../${source}`, import.meta.url), "utf8"))[key]) {
        collectSkillTargets(record, source, source, record.id, equipment)
    }
}

for (const { target, path } of [...storedTargets, ...equipment]) {
    assert.ok(["specific", "skillType", "skillTag"].includes(target.kind), `${path} must use the canonical target discriminator`)
    assert.equal(Object.hasOwn(target, "moveIdPrefixes"), false, `${path} must not contain legacy prefixes`)
    if (target.kind === "skillTag") {
        assert.ok(SKILL_TAG_VALUES.has(target.skillTag), `${path} must have a valid skill tag`)
        continue
    }
    assert.ok(SKILL_TYPE_VALUES.has(target.skillType), `${path} must have a valid skillType`)
    if (target.kind !== "specific") {
        continue
    }
    const skill = skillsById.get(target.agentSkillId)
    assert.ok(skill, `${path} references a missing skill catalog`)
    const category = skill.categories.find(item => item.id === target.categoryId)
    assert.ok(category, `${path} references a missing category`)
    const matchingMoves = category.moves.filter(move => move.skillType === target.skillType)
    assert.ok(matchingMoves.length, `${path} references a type outside its category`)
    if (target.moveId) {
        const move = matchingMoves.find(item => item.id === target.moveId)
        assert.ok(move, `${path} references a missing move`)
        if (target.rowId) {
            assert.ok(move.rows.some(row => row.id === target.rowId), `${path} references a missing row`)
        }
    }
}
checkGroups("data/agent_skills.json", skills, baseline.skills)
checkGroups("skillTargets", groupedTargets(storedTargets), baseline.targets)
checkGroups("equipment skillTargets", groupedTargets(equipment), baseline.equipment)

// Exchanging targets within a single buff must not pass just because the total stayed constant.
for (const id of ["juhufu", "hoshimi_miyabi"]) {
    const swapped = structuredClone(storedTargets)
    const owned = swapped.filter(item => item.ownerId === id && item.location.includes("effects["))
    const first = owned.find(item => id === "juhufu" ? item.target.skillType === "chain"
        : item.location.includes("cinemaBuffs[c1]"))
    const second = owned.find(item => item.location.split("effects[")[0] === first.location.split("effects[")[0]
        && item.location !== first.location && JSON.stringify(first.target) !== JSON.stringify(item.target))
    assert.ok(second, id)
    const originalTarget = first.target
    first.target = second.target
    second.target = originalTarget
    assert.throws(() => checkGroups("targets", groupedTargets(swapped), baseline.targets),
        error => error.code === "ERR_ASSERTION" && error.message.includes(id))
}

// A count-neutral change must still identify the affected owner and move.
const changed = structuredClone(skills)
const agent = Object.keys(changed)[0]
const move = Object.keys(changed[agent])[0]
changed[agent][move].tags.push("unexpected")
assert.throws(() => checkGroups("skills", changed, baseline.skills),
    error => error.code === "ERR_ASSERTION" && error.message.includes(`${agent}/${move}`))
for (const [items, expected] of [[storedTargets, baseline.targets], [equipment, baseline.equipment]]) {
    const { source, ownerId } = items[0]
    assert.throws(() => checkGroups("targets", groupedTargets(items.slice(1)), expected),
        error => error.code === "ERR_ASSERTION" && error.message.includes(`${source}/${ownerId}`))
}

const jifengTargets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.critical_assault.v3_2.p2.jifeng")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.deepEqual(jifengTargets, [])
assert.deepEqual(
    combatBuffCatalog.fieldBuffs.find(buff => buff.id === "field.critical_assault.v3_2.p2.jifeng")
        .effects.find(effect => effect.stat === "electricResIgnore")?.target,
    { kind: "default" },
)
const zhishuangTargets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.critical_assault.v3_1.p2.zhishuang")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.equal(zhishuangTargets.length, 6)
assert.equal(zhishuangTargets.filter(target => skillTargetMatches(target, chainSource)).length, 2)
assert.equal(zhishuangTargets.filter(target => skillTargetMatches(target, exSpecialSource)).length, 2)
assert.equal(zhishuangTargets.filter(target => skillTargetMatches(target, normalSpecialSource)).length, 0)
const bingxiTargets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.critical_assault.v3_1.p3.bingxi")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.deepEqual([...bingxiTargets].sort((a, b) => a.skillType.localeCompare(b.skillType)), [
    { kind: "skillType", skillType: "basic" },
    { kind: "skillType", skillType: "ultimate" },
])
const lanjie33Targets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.critical_assault.v3_3.p2.lanjie")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.deepEqual(lanjie33Targets, [{ kind: "skillType", skillType: "basic" }])
const fengshi33Targets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.critical_assault.v3_3.p2.fengshi")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.deepEqual(fengshi33Targets, [
    { kind: "skillType", skillType: "special" },
    { kind: "skillType", skillType: "special" },
])
const guancheTargets = combatBuffCatalog.fieldBuffs
    .find(buff => buff.id === "field.defense_v5.v3_1.p2.guanche_shuanghan")
    .effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.deepEqual(guancheTargets, [{ kind: "skillType", skillType: "basic" }])
const yeShunguangTargetMoveIds = new Set(storedTargets
    .map(item => item.target)
    .filter(target => target.kind === "specific" && target.agentSkillId === "ye_shunguang")
    .map(target => target.moveId))
for (const moveId of [
    "clarity_parting_water",
    "ex_clarity_return_dust",
    "chain_clarity_pull_thunder",
    "ultimate_cut_delusion_open_heaven",
]) {
    assert.ok(yeShunguangTargetMoveIds.has(moveId), `Ye Shunguang should retain the modeled target ${moveId}`)
}

// Move-name convention: 终结技 moves carry skillType "ultimate" (category stays "chain").
// A mislabeled type silently drops generic Ultimate buffs and wrongly admits generic Chain buffs.
for (const entry of skillCatalog) {
    for (const category of entry.categories) {
        for (const move of category.moves) {
            const name = String(move.name?.zhCN ?? "")
            if (name.startsWith("终结技：")) {
                assert.equal(move.skillType, "ultimate", `${entry.agentId}/${move.id} is named 终结技 but has skillType ${move.skillType}`)
            }
        }
    }
}
// Move-name prefix -> skill tag (docs/character-modeling-handbook.md, "招式分类"). Tags are stored explicitly; this only checks catalog consistency.
const PREFIX_TAGS = [["冲刺攻击：", "dashAttack"], ["强化特殊技：", "exSpecial"], ["快速支援：", "assistAttack"], ["支援突击：", "assistAttack"], ["闪避反击：", "dodgeCounter"]]
for (const entry of skillCatalog) {
    for (const category of entry.categories) {
        for (const move of category.moves) {
            const name = String(move.name?.zhCN ?? "")
            for (const [prefix, tag] of PREFIX_TAGS) {
                if (name.startsWith(prefix)) {
                    assert.ok((move.skillTags ?? []).includes(tag), `${entry.agentId}/${move.id} is named ${prefix} but lacks the ${tag} tag`)
                }
            }
        }
    }
}
const claretUltimateSource = { agentSkillId: "claret", categoryId: "chain", moveId: "ultimate_hundred_hammers", rowId: "damage", skillType: "ultimate" }
assert.equal(skillTargetMatches({ kind: "skillType", skillType: "ultimate" }, claretUltimateSource), true)
assert.equal(skillTargetMatches({ kind: "skillType", skillType: "chain" }, claretUltimateSource), false)
const claretCinema4Targets = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")).agents
    .find(agent => agent.id === "claret").combatBuffs.cinemaBuffs
    .find(buff => buff.cinemaLevel === 4).effects.flatMap(effect => effect.target?.skillTargets ?? [])
assert.ok(claretCinema4Targets.some(target => skillTargetMatches(target, claretUltimateSource)), "Claret Cinema 4 must keep targeting the Ultimate")

console.log("skill target tests passed")
