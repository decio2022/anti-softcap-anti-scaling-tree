// ============================================================
// AI Guide
// ------------------------------------------------------------
// A floating in-game guide that always tells the player, step
// by step, what to get/do next to progress. The steps are
// computed live from the actual game state (owned upgrades,
// affordable purchases, available resets/challenges/milestones,
// layer requirements), so the guidance updates automatically
// as the player progresses - no fixed walkthrough text.
// ============================================================

var GUIDE_LAYER_ORDER = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]

function guideStripText(s) {
    try {
        return String(s === undefined || s === null ? "" : s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
    } catch (e) { return "" }
}

function guideItemName(layer, item, id) {
    try {
        var t = item && (item.title || item.name)
        if (isFunction(t)) t = run(t, item)
        if (t) return guideStripText(t)
    } catch (e) {}
    return layer + id
}

function guideLayerReached(layer) {
    try {
        var p = player[layer]
        if (!p) return false
        if (p.points && p.points.gt && p.points.gt(0)) return true
        if (p.upgrades && p.upgrades.length) return true
        if (p.milestones && p.milestones.length) return true
        return false
    } catch (e) { return false }
}

function guideCurrencyName(layer, item) {
    try {
        if (item && item.currencyDisplayName) {
            var c = run(item.currencyDisplayName, item)
            if (c) return guideStripText(c)
        }
    } catch (e) {}
    try { return tmp[layer].resource } catch (e) { return layer }
}

function guideAffordableUpgrades(layer, max) {
    var out = []
    try {
        var ups = layers[layer] && layers[layer].upgrades
        if (!ups || !tmp[layer] || !tmp[layer].upgrades) return out
        for (var id in ups) {
            var item = ups[id]
            if (!item || typeof item !== "object" || Array.isArray(item)) continue
            if (!tmp[layer].upgrades[id] || !tmp[layer].upgrades[id].unlocked) continue
            if (hasUpgrade(layer, id)) continue
            if (!canAffordUpgrade(layer, id)) continue
            var name = guideItemName(layer, item, id)
            out.push("Buy " + name + " (" + layer + " upgrade) — " + formatWhole(tmp[layer].upgrades[id].cost) + " " + guideCurrencyName(layer, item))
            if (out.length >= max) break
        }
    } catch (e) {}
    return out
}

function guideAffordableBuyable(layer) {
    try {
        var buys = layers[layer] && layers[layer].buyables
        if (!buys || !tmp[layer] || !tmp[layer].buyables) return null
        for (var id in buys) {
            var item = buys[id]
            if (!item || typeof item !== "object" || Array.isArray(item)) continue
            if (!tmp[layer].buyables[id] || !tmp[layer].buyables[id].unlocked) continue
            if (!canBuyBuyable(layer, id)) continue
            var name = guideItemName(layer, item, id)
            var amt = 0
            try { amt = formatWhole(getBuyableAmount(layer, id)) } catch (e) {}
            return "Buy " + name + " (" + layer + " buyable, amount x" + amt + ") — " + formatWhole(tmp[layer].buyables[id].cost) + " " + guideCurrencyName(layer, item)
        }
    } catch (e) {}
    return null
}

function guideAvailableChallenge(layer) {
    try {
        var chs = layers[layer] && layers[layer].challenges
        if (!chs || !tmp[layer] || !tmp[layer].challenges) return null
        for (var id in chs) {
            var item = chs[id]
            if (!item || typeof item !== "object" || Array.isArray(item)) continue
            if (!tmp[layer].challenges[id] || !tmp[layer].challenges[id].unlocked) continue
            if (player[layer].activeChallenge !== undefined && player[layer].activeChallenge !== null
                && String(player[layer].activeChallenge) === String(id)) continue
            try { if (maxedChallenge(layer, id)) continue } catch (e) {}
            var name = guideItemName(layer, item, id)
            var reward = ""
            try { reward = guideStripText(run(item.rewardDescription, item)) } catch (e) {}
            return "Try challenge " + name + " (" + layer + ")" + (reward ? ": reward — " + reward : "")
        }
    } catch (e) {}
    return null
}

function guideNextMilestone(layer) {
    try {
        var ms = layers[layer] && layers[layer].milestones
        if (!ms || !tmp[layer] || !tmp[layer].milestones) return null
        for (var id in ms) {
            var item = ms[id]
            if (!item || typeof item !== "object" || Array.isArray(item)) continue
            if (hasMilestone(layer, id)) continue
            if (tmp[layer].milestones[id] && tmp[layer].milestones[id].unlocked === false) continue
            try { if (!milestoneShown(layer, id)) continue } catch (e) {}
            var req = "", eff = ""
            try { req = guideStripText(run(item.requirementDescription, item)) } catch (e) {}
            try { eff = guideStripText(run(item.effectDescription, item)) } catch (e) {}
            return "Unlock the next " + layer + " milestone" + (req ? ": " + req : "") + (eff ? " — " + eff : "")
        }
    } catch (e) {}
    return null
}

// Count plain-object entries in a layer sub-collection
// (skips rows/cols numbers and other non-object properties).
function guideCountSection(coll) {
    var n = 0
    try {
        if (!coll) return 0
        for (var id in coll) {
            var item = coll[id]
            if (item && typeof item === "object" && !Array.isArray(item)) n++
        }
    } catch (e) {}
    return n
}

// Completion track: every progression step in the game counts
// once - reaching each layer, each upgrade, each milestone,
// each challenge completion, and each achievement ("ac").
// Returns { done, total, remaining, percent, breakdown }.
function guideCompletion() {
    var done = 0, total = 0
    var parts = []
    try {
        var layerList = GUIDE_LAYER_ORDER.concat(["Z"])
        var layersDone = 0, layersTotal = 0
        var upgDone = 0, upgTotal = 0
        var msDone = 0, msTotal = 0
        var chDone = 0, chTotal = 0
        for (var i = 0; i < layerList.length; i++) {
            var L = layerList[i]
            try { if (!layers[L] || !player[L]) continue } catch (e) { continue }
            layersTotal++
            if (guideLayerReached(L)) layersDone++
            var uTotal = guideCountSection(layers[L].upgrades)
            upgTotal += uTotal
            upgDone += Math.min(uTotal, (player[L].upgrades || []).length)
            var mTotal = guideCountSection(layers[L].milestones)
            msTotal += mTotal
            msDone += Math.min(mTotal, (player[L].milestones || []).length)
            var chs = layers[L].challenges
            if (chs) {
                for (var cid in chs) {
                    var item = chs[cid]
                    if (!item || typeof item !== "object" || Array.isArray(item)) continue
                    var limit = 1
                    try {
                        var lv = tmp[L] && tmp[L].challenges && tmp[L].challenges[cid] && tmp[L].challenges[cid].completionLimit
                        var ln = Number(lv && lv.toNumber ? lv.toNumber() : lv)
                        if (isFinite(ln) && ln > 0 && ln <= 1000) limit = Math.floor(ln)
                    } catch (e) {}
                    chTotal += limit
                    var comp = Number(player[L].challenges && player[L].challenges[cid])
                    if (isNaN(comp) || comp < 0) comp = 0
                    chDone += Math.min(limit, comp)
                }
            }
        }
        var acTotal = 0, acDone = 0
        try {
            acTotal = guideCountSection(layers.ac && layers.ac.achievements)
            acDone = Math.min(acTotal, (player.ac && player.ac.achievements || []).length)
        } catch (e) {}
        done = layersDone + upgDone + msDone + chDone + acDone
        total = layersTotal + upgTotal + msTotal + chTotal + acTotal
        parts.push("Layers " + layersDone + "/" + layersTotal)
        parts.push("Upgrades " + upgDone + "/" + upgTotal)
        parts.push("Milestones " + msDone + "/" + msTotal)
        parts.push("Challenges " + chDone + "/" + chTotal)
        parts.push("Achievements " + acDone + "/" + acTotal)
    } catch (e) {}
    var percent = total > 0 ? Math.round(1000 * done / total) / 10 : 0
    return { done: done, total: total, remaining: Math.max(0, total - done), percent: percent, breakdown: parts.join(" • ") }
}

function guideNextSteps() {
    var steps = []
    var seen = {}
    var focus = "A"
    var furthest = "none yet"
    var tip = ""
    var completion = { done: 0, total: 0, remaining: 0, percent: 0, breakdown: "" }
    function addStep(s) {
        if (!s || seen[s]) return
        seen[s] = 1
        steps.push(s)
    }
    try {
        var order = GUIDE_LAYER_ORDER
        var focusIdx = -1
        for (var i = 0; i < order.length; i++)
            if (guideLayerReached(order[i])) { focusIdx = i; furthest = order[i] }
        if (guideLayerReached("Z")) furthest = "Z"
        if (focusIdx < 0) focusIdx = 0
        focus = order[focusIdx]
        var nextLayer = focusIdx + 1 < order.length ? order[focusIdx + 1] : "Z"

        // 1) A challenge the player is currently inside.
        for (var li = 0; li < order.length; li++) {
            var L = order[li]
            try {
                var active = player[L].activeChallenge
                if (active !== undefined && active !== null && active !== "" && layers[L].challenges && layers[L].challenges[active]) {
                    var cName = guideItemName(L, layers[L].challenges[active], active)
                    var goal = ""
                    try { goal = guideStripText(run(layers[L].challenges[active].goalDescription, layers[L].challenges[active])) } catch (e) {}
                    if (!goal && tmp[L].challenges && tmp[L].challenges[active])
                        goal = formatWhole(tmp[L].challenges[active].goal) + " " + tmp[L].resource
                    addStep("Complete the challenge you are in: " + cName + " (goal: " + goal + ")")
                }
            } catch (e) {}
        }

        // 2) Resetting into a brand-new layer is available right now.
        try {
            if (tmp[nextLayer] && tmp[nextLayer].canReset && !guideLayerReached(nextLayer))
                addStep("RESET NOW for " + formatWhole(tmp[nextLayer].resetGain) + " " + tmp[nextLayer].resource + " — this unlocks the " + nextLayer + " layer!")
        } catch (e) {}

        // 3) Affordable upgrades in the current layer.
        var focusUps = guideAffordableUpgrades(focus, 2)
        for (var u = 0; u < focusUps.length; u++) addStep(focusUps[u])

        // 4) Resetting the current layer itself (the repeat loop).
        try {
            if (typeof isResetAutoGenerated === "function" && isResetAutoGenerated(focus)) {
                tip = focus + " is auto-generating " + tmp[focus].resource + " (passive generation is on), so no manual reset is needed there. Focus on upgrades, buyables, challenges and milestones."
            } else if (tmp[focus].canReset) {
                addStep("Reset for " + formatWhole(tmp[focus].resetGain) + " " + tmp[focus].resource + " (" + focus + ") to multiply your " + tmp[focus].baseResource + ", then rebuy " + focus + " upgrades")
            }
        } catch (e) {}

        // 5) An affordable buyable in the current layer.
        addStep(guideAffordableBuyable(focus))

        // 6) An available (not maxed) challenge, current layer first.
        addStep(guideAvailableChallenge(focus))
        for (var ci = focusIdx - 1; ci >= 0; ci--) addStep(guideAvailableChallenge(order[ci]))

        // 7) Affordable upgrades in earlier layers (rebuying after a reset).
        for (var ei = focusIdx - 1; ei >= 0; ei--) {
            var earlier = guideAffordableUpgrades(order[ei], 1)
            for (var eu = 0; eu < earlier.length; eu++) addStep(earlier[eu])
        }

        // 8) The next milestone to unlock, current layer first.
        addStep(guideNextMilestone(focus))
        for (var mi = focusIdx - 1; mi >= 0; mi--) addStep(guideNextMilestone(order[mi]))

        // 9) Grind towards the next layer's reset requirement.
        try {
            if (tmp[nextLayer] && tmp[nextLayer].type !== "none" && !guideLayerReached(nextLayer)) {
                addStep("Reach " + formatWhole(tmp[nextLayer].requires) + " " + tmp[nextLayer].baseResource + " (you have " + formatWhole(tmp[nextLayer].baseAmount) + ") to reset for " + nextLayer)
            } else if (guideLayerReached("Z")) {
                addStep(guideNextMilestone("Z"))
                addStep("Keep pushing your Z points higher to unlock more Z milestones and boosts")
            }
        } catch (e) {}

        if (!steps.length)
            addStep("Keep gaining " + (tmp[focus] ? tmp[focus].baseResource : "points") + ", buy upgrades when you can afford them, and reset when a layer's requirement is met")

        // Progress summary.
        var upCount = 0, msCount = 0, chCount = 0
        for (var pi = 0; pi < order.length; pi++) {
            var ll = order[pi]
            try { upCount += (player[ll].upgrades || []).length } catch (e) {}
            try { msCount += (player[ll].milestones || []).length } catch (e) {}
            try {
                for (var cid in (player[ll].challenges || {})) {
                    var cv = Number(player[ll].challenges[cid])
                    if (!isNaN(cv)) chCount += cv
                }
            } catch (e) {}
        }
        try { completion = guideCompletion() } catch (e) {}
        var progress = "Furthest layer reached: " + furthest + " • Upgrades owned: " + upCount + " • Milestones: " + msCount + " • Challenge completions: " + chCount
        return { focus: focus, current: steps[0], steps: steps.slice(0, 8), progress: progress, tip: tip, completion: completion }
    } catch (e) {
        try { completion = guideCompletion() } catch (e2) {}
        return {
            focus: focus,
            current: steps.length ? steps[0] : "Keep gaining points, buy upgrades when you can afford them, and reset when a layer's requirement is met",
            steps: steps.slice(0, 8),
            progress: "Furthest layer reached: " + furthest,
            tip: tip,
            completion: completion,
        }
    }
}
