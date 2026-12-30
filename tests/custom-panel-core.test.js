import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    calculateOutOfCombatPanel,
    loadCalculatorContext,
} from "../backend/calculator.js"
import {
    analyzeCustomPanel,
    buildCustomCombatInput,
    buildCustomSetCounts,
    calculateCustomPanelInCombat,
    createCustomPanelCalculator,
    customPanelValuesFromOutOfCombatPanel,
    defaultCustomPanelValues,
    validateCustomPanelValues,
} from "../core/customPanel-core.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

function approx(actual, expected, message, tolerance = 1e-6) {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) <= tolerance,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function firstWEngineFor(agentId) {
    const agent = catalog.agentsMap.get(agentId)
    const match = catalog.wEngines.find(item => item.specialty === agent?.specialty)
    return match?.id ?? catalog.wEngines[0].id
}

function baseDirectDamage(element = "physical", extra = {}) {
    return {
        mode: "single",
        agentLevel: 60,
        target: {
            defense: 952.8,
            levelCoefficient: 794,
            stunMultiplierPercent: 150,
            resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
        },
        events: [
            {
                id: "direct-1",
                kind: "direct",
                damageElement: element,
                skillMultiplier: 1000,
                count: 1,
                stunned: true,
                critMode: "expected",
                ...extra,
            },
        ],
    }
}

// 1. Real build vs custom panel parity (with matching 4pc activeBuffIds, no rounding residual discrepancy)
{
    const baseExample = catalog.examples.yeShunguang.input
    const realSetCounts = new Map()
    for (const disc of baseExample.driveDiscs ?? []) {
        if (disc?.setId) realSetCounts.set(disc.setId, (realSetCounts.get(disc.setId) ?? 0) + 1)
    }
    const fourPieceSetId = [...realSetCounts.entries()].find(([, count]) => count >= 4)?.[0] ?? ""
    const twoPieceSetId = [...realSetCounts.entries()].find(([id, count]) => id !== fourPieceSetId && count >= 2)?.[0] ?? ""
    const example = {
        ...baseExample,
        combatBuffs: {
            ...(baseExample.combatBuffs ?? {}),
            activeBuffIds: fourPieceSetId ? [`driveDisc4pc:${fourPieceSetId}.self`] : [],
        },
    }
    const realResult = calculateInCombatPanel(catalog, example)

    // Pass exact unrounded panel values from real out-of-combat panel (converted to user percent units)
    const realOut = realResult.outOfCombat.panel
    const exactCustomPanel = {
        hp: realOut.hp,
        atk: realOut.atk,
        def: realOut.def,
        impact: realOut.impact,
        critRate: realOut.critRate * 100,
        critDmg: realOut.critDmg * 100,
        lacerationDmg: (realOut.lacerationDmg ?? 0) * 100,
        penRatio: realOut.penRatio * 100,
        penFlat: realOut.penFlat,
        anomalyProficiency: realOut.anomalyProficiency,
        anomalyMastery: realOut.anomalyMastery,
        energyRegen: realOut.energyRegen,
        dmgBonus: realOut.dmgBonus * 100,
        physicalDmg: (realOut.physicalDmg ?? 0) * 100,
        fireDmg: (realOut.fireDmg ?? 0) * 100,
        iceDmg: (realOut.iceDmg ?? 0) * 100,
        electricDmg: (realOut.electricDmg ?? 0) * 100,
        etherDmg: (realOut.etherDmg ?? 0) * 100,
        windDmg: (realOut.windDmg ?? 0) * 100,
        sheerForceFlat: realOut.sheerForceFlat ?? 0,
    }
    const customResult = calculateCustomPanelInCombat(catalog, {
        ...example,
        customPanelConfig: {
            panel: exactCustomPanel,
            fourPieceSetId,
            twoPieceSetId,
            mainStats: {},
            fourPieceRuntimeInputs: example.combatBuffs?.runtimeInputs ?? {},
        },
    })

    approx(customResult.outOfCombat.panel.atk, realResult.outOfCombat.panel.atk, "custom baseline atk matches real")
    approx(customResult.outOfCombat.panel.critRate, realResult.outOfCombat.panel.critRate, "custom baseline critRate matches real")
    approx(customResult.inCombat.panel.atk, realResult.inCombat.panel.atk, "custom inCombat atk matches real", 1e-4)
    approx(customResult.damage.finalDamage, realResult.damage.finalDamage, "custom total damage matches real", 1e-2)

    // WhiteBox: local out-of-combat source should be "自定义面板", without fabricated drive disc or wEngine advancedStat
    const firstEvent = customResult.damage.events[0]
    const atkRow = firstEvent.whiteBoxRows.find(row => row.key === "basis.atk")
    assert.ok(atkRow, "basis.atk row exists")
    assert.ok(atkRow.sources.some(source => source.sourceKey === "customPanel:atk"), "basis.atk uses customPanel source")
    assert.ok(!atkRow.sources.some(source => String(source.sourceKey).startsWith("base:")), "no baseBreakdown source in custom mode")
    assert.ok(!atkRow.sources.some(source => String(source.sourceKey).includes("advancedStat")), "no wEngine advancedStat source in custom mode")
    assert.ok(!atkRow.sources.some(source => source.sourceKey === "panel"), "no unexplained residual panel source")
}

// 2. Claret (armorer): critDmg -> critRate delta only, >100% critRate, 4pc slot replacement, sharp whitebox
{
    const claretWEngine = firstWEngineFor("claret")
    const claretInput = {
        agentId: "claret",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: claretWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: {
            mode: "single",
            agentLevel: 60,
            target: {
                defense: 952.8,
                levelCoefficient: 794,
                stunMultiplierPercent: 150,
                resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
            },
            events: [
                {
                    id: "sharp-1",
                    kind: "sharp",
                    damageElement: "fire",
                    skillMultiplier: 1000,
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                },
            ],
        },
        customPanelConfig: {
            panel: {
                hp: 12000,
                atk: 1800,
                def: 2400,
                critRate: 100,
                critDmg: 160,
                lacerationDmg: 150,
                fireDmg: 30,
            },
            fourPieceSetId: "",
            twoPieceSetId: "",
            mainStats: { "4": "critDmg", "5": "fireDmg", "6": "defPct" },
            fourPieceRuntimeInputs: {},
        },
    }

    const calc = createCustomPanelCalculator(catalog, claretInput)
    const baseRes = calc.calculate()
    // Zero delta keeps user critRate exactly at 100% (no double counting!)
    approx(baseRes.outOfCombat.panel.critRate, 1.0, "Claret baseline critRate not double counted")
    approx(baseRes.outOfCombat.panel.critDmg, 1.6, "Claret baseline critDmg preserved")

    // +1 roll critDmg (+4.8%) -> +4.8% * 0.35 = +1.68% critRate -> 101.68%
    const plusCritDmg = calc.buildOutOfCombat([{ stat: "critDmg", value: 4.8 }])
    approx(plusCritDmg.panel.critDmg, 1.648, "Claret +4.8% critDmg")
    approx(plusCritDmg.panel.critRate, 1.0168, "Claret +4.8% critDmg yields +1.68% critRate")

    // +1 roll critRate (+2.4%) -> 102.4% (not clamped at 100%)
    const plusCritRate = calc.buildOutOfCombat([{ stat: "critRate", value: 2.4 }])
    approx(plusCritRate.panel.critRate, 1.024, "Claret critRate > 100% allowed")

    // Slot 4 replace critDmg (48%) -> critRate (24%): 100% - 48%*0.35 + 24% = 107.2%
    const swapSlot4 = calc.buildOutOfCombat([
        { stat: "critDmg", value: -48 },
        { stat: "critRate", value: 24 },
    ])
    approx(swapSlot4.panel.critDmg, 1.12, "Claret slot4 critDmg after swap")
    approx(swapSlot4.panel.critRate, 1.072, "Claret slot4 swap net critRate = 107.2%")

    // Sharp WhiteBox: sharp crit row should show customPanel:critRate and customPanel:lacerationDmg cleanly
    const sharpRow = baseRes.damage.events[0].whiteBoxRows.find(row => row.key === "crit.sharp")
    assert.ok(sharpRow, "crit.sharp row exists")
    assert.ok(sharpRow.sources.some(s => s.sourceKey === "customPanel:critRate"), "crit.sharp has customPanel:critRate")
    assert.ok(sharpRow.sources.some(s => s.sourceKey === "customPanel:lacerationDmg"), "crit.sharp has customPanel:lacerationDmg")
    assert.ok(!sharpRow.sources.some(s => String(s.sourceKey).includes("corePassive")), "no duplicate corePassive critRate conversion in custom mode")
}

// 3. Rupture (Yixuan): Sheer Force auto-derivation & rounding per candidate + WhiteBox breakdown
{
    const yixuanWEngine = firstWEngineFor("yixuan")
    const yixuanInput = {
        agentId: "yixuan",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: yixuanWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: {
            mode: "single",
            agentLevel: 60,
            target: {
                defense: 952.8,
                levelCoefficient: 794,
                stunMultiplierPercent: 150,
                resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
            },
            events: [
                {
                    id: "sheer-1",
                    kind: "sheer",
                    damageElement: "ether",
                    skillMultiplier: 1000,
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                },
            ],
        },
        customPanelConfig: {
            panel: {
                hp: 18500,
                atk: 2450,
                def: 900,
                critRate: 70,
                critDmg: 150,
                etherDmg: 30,
                sheerForceFlat: 100,
            },
            fourPieceSetId: "",
            twoPieceSetId: "",
            mainStats: {},
            fourPieceRuntimeInputs: {},
        },
    }

    const calc = createCustomPanelCalculator(catalog, yixuanInput)
    const res = calc.calculate()
    // floor(18500 * 0.1) + floor(2450 * 0.3) + 100 = 1850 + 735 + 100 = 2685
    assert.equal(res.outOfCombat.panel.sheerForce, 2685, "Rupture outOfCombat sheerForce derived accurately")

    // Add 10 rolls of hpPct (+30%) -> re-ceil HP then re-floor sheerForce
    const expectedHp = Math.ceil(18500 + calc.baseContext.base.hp * 0.30 - 1e-9)
    const expectedSheer = Math.floor(expectedHp * 0.1 + 1e-9) + Math.floor(2450 * 0.3 + 1e-9) + 100
    const plusHp = calc.buildOutOfCombat([{ stat: "hpPct", value: 30 }])
    assert.equal(plusHp.panel.hp, expectedHp, "Rupture +30% hpPct ceil integer")
    assert.equal(plusHp.panel.sheerForce, expectedSheer, "Rupture sheerForce re-derived after hpPct delta")

    // WhiteBox sheerForceBreakdown carries customPanel hp/atk/sheerForceFlat without residual
    const breakdownRow = res.damage.events[0].whiteBoxRows.find(row => row.key === "basis.sheerForceBreakdown")
    assert.ok(breakdownRow, "sheerForceBreakdown row exists")
    assert.ok(breakdownRow.sources.some(s => s.sourceKey === "customPanel:hp"), "sheerForceBreakdown has customPanel:hp")
    assert.ok(breakdownRow.sources.some(s => s.sourceKey === "customPanel:atk"), "sheerForceBreakdown has customPanel:atk")
    assert.ok(breakdownRow.sources.some(s => s.sourceKey === "customPanel:sheerForceFlat"), "sheerForceBreakdown has customPanel:sheerForceFlat")
    assert.ok(!breakdownRow.sources.some(s => s.sourceKey === "panel"), "sheerForceBreakdown has no residual")
}

// 4. Thorn Rose (zzz_wiki_2121) crossing 1800 DEF threshold on 2nd defFlat roll (1770 -> 1785 -> 1800)
{
    const claretWEngine = firstWEngineFor("claret")
    const thornRoseInput = {
        agentId: "claret",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: claretWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        // Use ATK-based direct damage so DEF itself gives 0 damage gain until 1800 DEF triggers Thorn Rose 4pc critRate!
        damage: baseDirectDamage("fire"),
        customPanelConfig: {
            panel: {
                hp: 10000,
                atk: 2500,
                def: 1770,
                critRate: 50,
                critDmg: 150,
                lacerationDmg: 150,
            },
            fourPieceSetId: "zzz_wiki_2121",
            twoPieceSetId: "",
            mainStats: {},
            fourPieceRuntimeInputs: {},
        },
    }

    const analysis = analyzeCustomPanel(catalog, thornRoseInput, { maxRolls: 4 })
    const defFlatDiff = analysis.substatDiffs.find(item => item.stat === "defFlat")
    assert.ok(defFlatDiff, "defFlat included in substatDiffs")
    assert.equal(defFlatDiff.absoluteDiff, 0, "1st defFlat roll (1785) still below 1800 threshold -> 0 gain")
    assert.equal(defFlatDiff.hasAnyCurveGain, true, "defFlat flagged as having multi-roll threshold gain")

    const defFlatCurve = analysis.gains.stats.find(item => item.stat === "defFlat")
    assert.ok(defFlatCurve, "defFlat NOT filtered out of gain curve despite 0 gain on roll 1")
    assert.equal(defFlatCurve.points[0].absoluteGain, 0, "roll 1 gain = 0")
    assert.ok(defFlatCurve.points[1].absoluteGain > 0, "roll 2 (1800 DEF) crosses Thorn Rose threshold -> positive gain")
}

// 5. Normal 2pc does NOT double count; Dawn's Bloom 4pc activates its own 2pc basic DMG +15%; Shadow Harmony 2pc hits only followUp/dashAttack
{
    const ellenWEngine = firstWEngineFor("ellen_joe")
    const ellenBasicEvent = {
        skillRef: { agentSkillId: "ellen_joe", categoryId: "basic", moveId: "basic_trimming", rowId: "hit_1" },
    }
    const baseEllen = {
        agentId: "ellen_joe",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: ellenWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: baseDirectDamage("ice", ellenBasicEvent),
    }
    const basePanel = {
        hp: 10000,
        atk: 3000,
        def: 800,
        critRate: 70,
        critDmg: 150,
        iceDmg: 30,
    }

    // 5a. Normal 2pc (Branch & Blade Song: +16% critDmg) must NOT double-count into out-of-combat panel
    const noSetRes = calculateCustomPanelInCombat(catalog, {
        ...baseEllen,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "", twoPieceSetId: "" },
    })
    const normal2pcRes = calculateCustomPanelInCombat(catalog, {
        ...baseEllen,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "", twoPieceSetId: "scanner-set-48ee0a14625f" },
    })
    approx(normal2pcRes.outOfCombat.panel.critDmg, noSetRes.outOfCombat.panel.critDmg, "normal 2pc does not double-count critDmg")
    approx(normal2pcRes.damage.finalDamage, noSetRes.damage.finalDamage, "normal 2pc alone does not alter damage")

    // 5b. Dawn's Bloom 4pc (zzz_wiki_1552) also triggers its own 2pc basic DMG +15%
    const dawnsBloom4pc = calculateCustomPanelInCombat(catalog, {
        ...baseEllen,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "zzz_wiki_1552", twoPieceSetId: "" },
    })
    assert.ok(
        dawnsBloom4pc.inCombat.activeEffects.some(e => e.key === "driveDisc2pc:zzz_wiki_1552"),
        "4pc Dawn's Bloom activates its own combat 2pc effect",
    )
    assert.ok(
        dawnsBloom4pc.inCombat.activeEffects.some(e => e.key === "driveDisc4pc:zzz_wiki_1552.self"),
        "4pc Dawn's Bloom activates its 4pc self effect",
    )
    assert.ok(dawnsBloom4pc.damage.finalDamage > noSetRes.damage.finalDamage, "Dawn's Bloom 4pc increases basic damage")

    // 5c. Shadow Harmony 2pc (shadow_harmony) only hits followUp / dashAttack
    const shadowNonDash = calculateCustomPanelInCombat(catalog, {
        ...baseEllen,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "", twoPieceSetId: "shadow_harmony" },
    })
    approx(shadowNonDash.damage.finalDamage, noSetRes.damage.finalDamage, "Shadow Harmony 2pc ignores non-dashAttack basic")

    const yeWEngine = firstWEngineFor("ye_shunguang")
    const yeDashInput = {
        agentId: "ye_shunguang",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: yeWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: baseDirectDamage("physical", {
            skillRef: { agentSkillId: "ye_shunguang", categoryId: "dodge", moveId: "dash_shadow_rush", rowId: "damage" },
        }),
    }
    const yeNoSet = calculateCustomPanelInCombat(catalog, {
        ...yeDashInput,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "", twoPieceSetId: "" },
    })
    const yeShadow = calculateCustomPanelInCombat(catalog, {
        ...yeDashInput,
        customPanelConfig: { panel: basePanel, fourPieceSetId: "", twoPieceSetId: "shadow_harmony" },
    })
    assert.ok(yeShadow.damage.finalDamage > yeNoSet.damage.finalDamage, "Shadow Harmony 2pc boosts dashAttack")

    // 5d. Same set selected for both 4pc and 2pc accumulates to 6 without overwriting
    const sameSetCounts = buildCustomSetCounts({ fourPieceSetId: "zzz_wiki_1552", twoPieceSetId: "zzz_wiki_1552" })
    assert.equal(sameSetCounts.get("zzz_wiki_1552"), 6, "same 4pc+2pc set count accumulates to 6")
}

// 6. Teammate 4pc preserved while stale self driveDisc4pc IDs are replaced
{
    const built = buildCustomCombatInput(catalog, {
        agentId: "ellen_joe",
        combatBuffs: {
            activeBuffIds: [
                "driveDisc4pc:woodpecker_electro.self",
                "teammateDriveDisc4pc:moonlight_lullaby",
                "astral_voice_test",
            ],
            teammateDriveDiscSetIds: ["moonlight_lullaby"],
            runtimeInputs: {
                "driveDisc4pc:woodpecker_electro.self": { stacks: 3 },
                "teammateDriveDisc4pc:moonlight_lullaby": { coverage: 1 },
            },
        },
    }, {
        fourPieceSetId: "zzz_wiki_1552",
        fourPieceRuntimeInputs: {
            "driveDisc4pc:zzz_wiki_1552.self": { effects: { "effect-1": { enabled: false } } },
        },
    })
    assert.ok(!built.combatBuffs.activeBuffIds.includes("driveDisc4pc:woodpecker_electro.self"), "stale self 4pc removed")
    assert.ok(built.combatBuffs.activeBuffIds.includes("driveDisc4pc:zzz_wiki_1552.self"), "custom 4pc injected")
    assert.ok(built.combatBuffs.activeBuffIds.includes("teammateDriveDisc4pc:moonlight_lullaby"), "teammate 4pc preserved")
    assert.ok(!Object.prototype.hasOwnProperty.call(built.combatBuffs.runtimeInputs, "driveDisc4pc:woodpecker_electro.self"), "stale 4pc runtime removed")
    assert.deepEqual(
        built.combatBuffs.runtimeInputs["driveDisc4pc:zzz_wiki_1552.self"],
        { effects: { "effect-1": { enabled: false } } },
        "custom 4pc runtime preserved",
    )
}

// 7. Slot 5 element isolation, Slot 6 anomalyMastery/energyRegen base scaling, unset & invalidBaseline handling
{
    const ellenWEngine = firstWEngineFor("ellen_joe")
    const ellenInput = {
        agentId: "ellen_joe",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: ellenWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: baseDirectDamage("fire"),
        customPanelConfig: {
            panel: {
                hp: 10000,
                atk: 3000,
                def: 800,
                critRate: 70,
                critDmg: 150,
                anomalyMastery: 180,
                energyRegen: 1.92,
                iceDmg: 30,
                fireDmg: 0,
            },
            fourPieceSetId: "",
            twoPieceSetId: "",
            mainStats: { "4": "", "5": "iceDmg", "6": "anomalyMastery" },
            fourPieceRuntimeInputs: {},
        },
    }

    const calc = createCustomPanelCalculator(catalog, ellenInput)
    // Slot 6 anomalyMastery (-30%) uses basePanelStats.anomalyMastery, NOT 180 * 30%!
    const removedAm = calc.buildOutOfCombat([{ stat: "anomalyMastery", value: -30 }])
    const expectedAm = 180 - calc.baseContext.basePanelStats.anomalyMastery * 0.30
    approx(removedAm.panel.anomalyMastery, expectedAm, "anomalyMastery % delta uses base mastery, not display value")

    // Slot 6 energyRegen (-60%) uses basePanelStats.energyRegen, NOT 1.92 * 60%!
    const removedEr = calc.buildOutOfCombat([{ stat: "energyRegen", value: -60 }])
    const expectedEr = 1.92 - calc.baseContext.basePanelStats.energyRegen * 0.60
    approx(removedEr.panel.energyRegen, expectedEr, "energyRegen % delta uses base energyRegen, not display value")

    const analysis = analyzeCustomPanel(catalog, ellenInput, { includeGains: false })
    // Slot 4 is unset -> status = "unset", empty candidates (never pretends empty slot adds a full main stat!)
    assert.equal(analysis.mainStatDiffsBySlot["4"].status, "unset", "unset slot 4 returns unset status")
    assert.equal(analysis.mainStatDiffsBySlot["4"].candidates.length, 0, "unset slot 4 has no fabricated candidates")
    // Slot 5 swapping iceDmg -> fireDmg boosts fire event; swapping iceDmg -> physicalDmg gives 0 diff (does not touch fire event)
    assert.equal(analysis.mainStatDiffsBySlot["5"].status, "ready", "slot 5 ready")
    const toFire = analysis.mainStatDiffsBySlot["5"].candidates.find(c => c.stat === "fireDmg")
    const toPhys = analysis.mainStatDiffsBySlot["5"].candidates.find(c => c.stat === "physicalDmg")
    assert.ok(toFire && toFire.absoluteDiff > 0, "swapping iceDmg -> fireDmg boosts fire damage")
    approx(toPhys.absoluteDiff, 0, "swapping iceDmg -> physicalDmg does not leak into fire damage")

    // Invalid baseline when Slot 5 is marked fireDmg (30%) while panel fireDmg is 0%
    const invalidAnalysis = analyzeCustomPanel(catalog, {
        ...ellenInput,
        customPanelConfig: {
            ...ellenInput.customPanelConfig,
            mainStats: { "4": "", "5": "fireDmg", "6": "" },
        },
    }, { includeGains: false })
    assert.equal(invalidAnalysis.mainStatDiffsBySlot["5"].status, "invalidBaseline", "deducting 30% fireDmg from 0% marked invalidBaseline")
    assert.equal(invalidAnalysis.mainStatDiffsBySlot["5"].invalidReason, "fireDmg", "invalidReason identifies fireDmg")

    const recommendedFlags = preferredDriveDiscs => {
        const agent = catalog.agentsMap.get(ellenInput.agentId)
        const nextAgent = { ...agent, preferredDriveDiscs }
        const agentsMap = new Map(catalog.agentsMap)
        agentsMap.set(agent.id, nextAgent)
        return analyzeCustomPanel({ ...catalog, agentsMap }, ellenInput, { includeGains: false }).mainStatDiffsBySlot["5"]
    }
    const trimmedDup = recommendedFlags({ mainStatLimits: { 5: [" fireDmg ", "fireDmg"] } })
    assert.equal(trimmedDup.candidates.find(c => c.stat === "fireDmg").recommended, true, "recommended flag trims and dedups preferred entries")
    assert.equal(trimmedDup.candidates.find(c => c.stat === "physicalDmg").recommended, false, "non-preferred candidate stays unflagged")
    assert.ok(trimmedDup.candidates.some(c => c.stat === "physicalDmg"), "preferred recommendations do not filter out alternative candidates")
    assert.equal(recommendedFlags({ mainStats: { 5: ["physicalDmg"] } }).candidates.find(c => c.stat === "physicalDmg").recommended, true, "legacy mainStats fallback flags recommendation")
    assert.ok(recommendedFlags({ mainStatLimits: { 5: [] } }).candidates.every(c => !c.recommended), "explicit empty recommendation leaves candidates unrestricted and unflagged")
}

// 8. Luminescence agent (Remielle Dan): score objective, WhiteBox danOutOfCombatAtk vs danAnomalyProficiency
{
    const danWEngine = firstWEngineFor("remielle_dan")
    const danInput = {
        agentId: "remielle_dan",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: danWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [],
            manualStats: [
                { stat: "atkFlat", value: 500, mode: "flat" },
                { stat: "anomalyProficiency", value: 50, mode: "flat" },
            ],
            runtimeInputs: {},
        },
        damage: {
            mode: "custom",
            agentLevel: 60,
            target: {
                defense: 952.8,
                levelCoefficient: 794,
                stunMultiplierPercent: 150,
                resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
            },
            events: [
                {
                    id: "lum-1",
                    kind: "anomaly",
                    settlementType: "luminescence",
                    teammateAttack: 3000,
                    luminescenceDamageSharePct: 30,
                    count: 1,
                    stunned: true,
                },
            ],
        },
        customPanelConfig: {
            panel: {
                hp: 10000,
                atk: 3200,
                def: 800,
                critRate: 5,
                critDmg: 50,
                anomalyProficiency: 400,
                anomalyMastery: 150,
            },
            fourPieceSetId: "",
            twoPieceSetId: "",
            mainStats: {},
            fourPieceRuntimeInputs: {},
        },
    }

    const danRes = calculateCustomPanelInCombat(catalog, danInput)
    assert.equal(danRes.damage.objectiveKind, "luminescenceTeamScore", "Dan keeps luminescenceTeamScore objective")
    const danEvent = danRes.damage.events[0]
    const outAtkRow = danEvent.whiteBoxRows.find(r => r.key === "basis.danOutOfCombatAtk")
    const inApRow = danEvent.whiteBoxRows.find(r => r.key === "basis.danAnomalyProficiency")
    assert.ok(outAtkRow, "danOutOfCombatAtk row exists")
    assert.equal(outAtkRow.sources.length, 1, "danOutOfCombatAtk has only customPanel out-of-combat atk source (not in-combat atk buff)")
    assert.equal(outAtkRow.sources[0].sourceKey, "customPanel:danOutOfCombatAtk")
    approx(outAtkRow.sources[0].value, 3200, "danOutOfCombatAtk value = 3200")
    assert.ok(inApRow, "danAnomalyProficiency row exists")
    assert.ok(inApRow.sources.some(s => s.sourceKey === "customPanel:anomalyProficiency"), "danAnomalyProficiency has customPanel AP")
    assert.ok(inApRow.sources.some(s => s.sourceKey !== "customPanel:anomalyProficiency"), "danAnomalyProficiency includes in-combat AP buff")

    const danAnalysis = analyzeCustomPanel(catalog, danInput, { maxRolls: 3 })
    assert.equal(danAnalysis.objectiveKind, "luminescenceTeamScore", "Dan analysis reports luminescenceTeamScore")
    const atkPctDiff = danAnalysis.substatDiffs.find(item => item.stat === "atkPct")
    const apDiff = danAnalysis.substatDiffs.find(item => item.stat === "anomalyProficiency")
    assert.ok(atkPctDiff && atkPctDiff.absoluteDiff > 0, "Dan gains score from atkPct")
    assert.ok(apDiff && apDiff.absoluteDiff > 0, "Dan gains score from anomalyProficiency")
}

// 9. Zero baseline damage event returns null relativeDiff/relativeGain (never fake 0%)
{
    const ellenWEngine = firstWEngineFor("ellen_joe")
    const zeroInput = {
        agentId: "ellen_joe",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: ellenWEngine,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: baseDirectDamage("ice", { skillMultiplier: 0 }),
        customPanelConfig: {
            panel: defaultCustomPanelValues(catalog, {
                agentId: "ellen_joe",
                coreSkillLevel: "F",
                wEngineId: ellenWEngine,
                wEngineModificationLevel: 1,
            }),
            fourPieceSetId: "",
            twoPieceSetId: "",
            mainStats: {},
            fourPieceRuntimeInputs: {},
        },
    }
    const zeroAnalysis = analyzeCustomPanel(catalog, zeroInput, { maxRolls: 2 })
    assert.equal(zeroAnalysis.baseline.isZeroBaseline, true, "zero baseline flagged")
    assert.equal(zeroAnalysis.baseline.finalDamage, 0, "zero baseline damage is 0")
    for (const row of zeroAnalysis.substatDiffs) {
        assert.equal(row.relativeDiff, null, `zero baseline ${row.stat} relativeDiff is null`)
    }
}

// 10. Validation: rejects non-positive HP / negative values, warns below naked baseline without blocking
{
    const ellenWEngine = firstWEngineFor("ellen_joe")
    const metaInput = {
        agentId: "ellen_joe",
        coreSkillLevel: "F",
        wEngineId: ellenWEngine,
        wEngineModificationLevel: 1,
    }
    const naked = defaultCustomPanelValues(catalog, metaInput)
    const okCheck = validateCustomPanelValues(catalog, metaInput, naked)
    assert.equal(okCheck.valid, true)
    assert.equal(okCheck.warnings.length, 0)

    const lowAtkCheck = validateCustomPanelValues(catalog, metaInput, { ...naked, atk: Math.max(100, naked.atk - 200) })
    assert.equal(lowAtkCheck.valid, true, "below-naked atk is allowed")
    assert.ok(lowAtkCheck.warnings.some(w => w.stat === "atk"), "below-naked atk produces warning")

    const badHpCheck = validateCustomPanelValues(catalog, metaInput, { ...naked, hp: 0 })
    assert.equal(badHpCheck.valid, false, "non-positive HP blocked")
    assert.ok(badHpCheck.errors.some(e => e.stat === "hp" && e.reason === "nonPositiveHp"))

    const negCritCheck = validateCustomPanelValues(catalog, metaInput, { ...naked, critRate: -5 })
    assert.equal(negCritCheck.valid, false, "negative critRate blocked")

    // Helper round-trip test: hp ceils, atk floors, while def & anomalyMastery preserve fractional settlement precision
    const out = calculateOutOfCombatPanel(catalog, { ...metaInput, driveDiscs: [] })
    const converted = customPanelValuesFromOutOfCombatPanel(out.panel)
    approx(converted.hp, naked.hp, "converted hp matches default")
    const precisionSample = customPanelValuesFromOutOfCombatPanel({
        hp: 12000.1,
        atk: 3000.9,
        def: 2412.64321,
        impact: 150.125,
        critDmg: 1.1234567,
        anomalyMastery: 148.48,
        energyRegen: 2.496,
        critRate: 0.784,
    })
    assert.equal(precisionSample.hp, 12001, "hp ceils to integer")
    assert.equal(precisionSample.atk, 3000, "atk floors to integer")
    assert.equal(precisionSample.impact, 150.125)
    assert.equal(precisionSample.critDmg, 112.34567, "percentage precision preserved without float noise")
    assert.equal(precisionSample.def, 2412.64321, "def preserves decimal settlement precision")
    assert.equal(precisionSample.anomalyMastery, 148.48, "anomalyMastery preserves decimal settlement precision")
    assert.equal(precisionSample.energyRegen, 2.496, "energyRegen preserves full decimal precision without threshold rounding")
    assert.equal(precisionSample.critRate, 78.4, "critRate converts to percentage points")

    // Floating-point noise stripped on percent scaling and computed decimals while keeping precision
    const noiseSample = customPanelValuesFromOutOfCombatPanel({
        critRate: 0.194,
        penRatio: 0.29,
        critDmg: 2.196,
        energyRegen: 1.56 * 1.6,
        dmgBonus: -0,
    })
    assert.equal(noiseSample.critRate, 19.4, "0.194 * 100 strips binary float noise to 19.4")
    assert.equal(noiseSample.penRatio, 29, "0.29 * 100 strips binary float noise to 29")
    assert.equal(noiseSample.critDmg, 219.6, "2.196 * 100 strips binary float noise to 219.6")
    assert.equal(noiseSample.energyRegen, 2.496, "energyRegen strips binary float noise to 2.496")
    assert.ok(Object.is(noiseSample.dmgBonus, 0), "negative zero normalized to positive 0")
}

console.log("custom-panel-core.test.js: ALL 10 TEST SUITES PASSED")
