// ============================================================
// Formula tooltips (live / auto-updating)
// ------------------------------------------------------------
// Every reset (prestige) button, every upgrade that has a
// formula (effect), every buyable and every challenge gets a
// tooltip showing its *current* formula with live numbers.
//
// If another upgrade / milestone / buyable / challenge makes
// that formula better, the tooltip updates automatically and
// ends with "(Upgraded x times)".
//
// How the auto-update works:
//  * The formula text is a function, re-evaluated every tick
//    (via tmp), so live values (baseAmount, exponent, effect,
//    cost, ...) are always current.
//  * The "Upgraded x times" count is NOT hand-maintained per
//    item. It is derived by scanning the source of the
//    functions that compute the formula (effect / cost /
//    base / rewardEffect / gainMult / gainExp / exponent /
//    requires / baseAmount / ...) for references such as
//    upg("A",11), mil("Z",16), buyableEffect("B",11),
//    challengeEffect("E",21), gcs("I",124), ...
//    Every referenced thing that is currently owned counts
//    once. Add a new upgrade that improves a formula and it
//    is picked up automatically - no registry edit needed.
//  * Hand-written registry entries (below) give the exact
//    symbolic formula for the core A-E upgrades / challenges.
//    Everything else falls back to a generated formula built
//    from its description + live effect/cost/base/reward
//    values, still with the auto-scanned Upgraded count.
// ============================================================

var FORMULA_REGISTRY = {}

function registerFormulaTooltip(layer, kind, id, entry) {
    FORMULA_REGISTRY[layer + ":" + kind + ":" + id] = entry
}

// ---------- improver scanning ----------

// Map the function name used in code -> what kind of thing it refers to.
var FORMULA_REF_KINDS = {
    upg: "upgrades", hasUpgrade: "upgrades", upgradeEffect: "upgrades",
    mil: "milestones", hasMilestone: "milestones",
    ch: "challenges", hasChallenge: "challenges",
    ccomp: "challenges", challengeCompletions: "challenges", challengeEffect: "challenges",
    buyableEffect: "buyables", gba: "buyables", getBuyableAmount: "buyables",
    gcs: "clickables", getClickableState: "clickables",
}

var FORMULA_SCAN_CACHE = {}

// Boolean predicates (upg/mil/ch/...) are (almost) always improver
// conditions. Numeric effect lookups (buyableEffect/upgradeEffect/
// challengeEffect/gba/gcs) are often just the *input* a formula is
// based on - those only count when used conditionally, e.g.
//   if (upg("X",1)) ef.mul(buyableEffect("Y",2))
//   ef.mul(hasUpgrade("X",1) ? buyableEffect("Y",2) : 1)
var FORMULA_BOOL_FUNCS = {
    upg: 1, hasUpgrade: 1, mil: 1, hasMilestone: 1,
    ch: 1, hasChallenge: 1, ccomp: 1, challengeCompletions: 1,
}

function isConditionalFormulaRef(src, idx, end) {
    // Look at the current statement only. Statements in this mod
    // are usually separated by ';' or a newline (many effect()
    // bodies omit semicolons), so both bound the segment.
    var beforeStart = Math.max(
        src.lastIndexOf(';', idx - 1), src.lastIndexOf('{', idx - 1),
        src.lastIndexOf('}', idx - 1), src.lastIndexOf('\n', idx - 1))
    var before = src.slice(beforeStart + 1, idx)
    if (/(^|\W)(if|while)\s*\(/.test(before) || before.indexOf('?') >= 0 || before.indexOf('&&') >= 0 || before.indexOf('||') >= 0)
        return true
    var afterEnd = src.length
    var bounds = [src.indexOf(';', end), src.indexOf('\n', end), src.indexOf('}', end)]
    for (var i = 0; i < bounds.length; i++)
        if (bounds[i] >= 0) afterEnd = Math.min(afterEnd, bounds[i])
    var after = src.slice(end, afterEnd)
    if (after.indexOf('?') >= 0 || after.indexOf('&&') >= 0 || after.indexOf('||') >= 0)
        return true
    return false
}

function scanFormulaImprovers(sources, targetLayer, targetKind, targetId) {
    // Function sources never change at runtime, so scan once per
    // target and reuse - tooltips are re-evaluated every tick.
    var cacheKey = targetLayer + ":" + targetKind + ":" + targetId
    if (targetId !== undefined && FORMULA_SCAN_CACHE[cacheKey] !== undefined)
        return FORMULA_SCAN_CACHE[cacheKey]
    var found = {}
    var list = []
    if (!sources) { if (targetId !== undefined) FORMULA_SCAN_CACHE[cacheKey] = list; return list }
    if (!Array.isArray(sources)) sources = [sources]
    var re = /(upg|hasUpgrade|upgradeEffect|mil|hasMilestone|ch|hasChallenge|ccomp|challengeCompletions|challengeEffect|buyableEffect|gba|getBuyableAmount|gcs|getClickableState)\s*\(\s*(?:"([^"]+)"|'([^']+)'|this\.layer|this\[.layer.\])\s*,\s*(\d+)/g
    for (var s = 0; s < sources.length; s++) {
        var fn = sources[s]
        if (!fn) continue
        var src = ""
        try { src = isFunction(fn) ? fn.toString() : String(fn) } catch (e) { continue }
        var m
        re.lastIndex = 0
        while ((m = re.exec(src)) !== null) {
            var kind = FORMULA_REF_KINDS[m[1]]
            if (!kind) continue
            // Numeric effect inputs only count as "upgrades" of the
            // formula when they are applied conditionally (see above).
            if (!FORMULA_BOOL_FUNCS[m[1]] && !isConditionalFormulaRef(src, m.index, m.index + m[0].length)) continue
            var layer = m[2] || m[3] || targetLayer
            var id = m[4]
            // skip self-reference (e.g. A11's effect checks upg("A",11))
            if (layer === targetLayer && String(id) === String(targetId) && kind === targetKind) continue
            var key = kind + ":" + layer + ":" + id
            if (found[key]) continue
            found[key] = true
            list.push({ kind: kind, layer: layer, id: id, label: formulaImproverLabel(kind, layer, id) })
        }
    }
    if (targetId !== undefined) FORMULA_SCAN_CACHE[cacheKey] = list
    return list
}

function formulaImproverLabel(kind, layer, id) {
    try {
        var coll = layers[layer] && layers[layer][kind]
        var item = coll && coll[id]
        if (item) {
            var t = item.title || item.name
            if (t) return typeof t === "function" ? String(run(t, item)) : String(t)
        }
    } catch (e) {}
    if (kind === "milestones") return layer + " milestone " + id
    if (kind === "clickables") return layer + " clickable " + id
    return layer + id
}

function isFormulaImproverOwned(imp) {
    try {
        if (!player || !player[imp.layer]) return false
        switch (imp.kind) {
            case "upgrades": return hasUpgrade(imp.layer, imp.id)
            case "milestones": return hasMilestone(imp.layer, imp.id)
            case "challenges": return hasChallenge(imp.layer, imp.id)
            case "buyables": {
                var amt = getBuyableAmount(imp.layer, imp.id)
                return amt !== undefined && amt !== null && !(amt instanceof Decimal && amt.eq(0)) && amt != 0 && amt !== ""
            }
            case "clickables": {
                var v = getClickableState(imp.layer, imp.id)
                if (v === undefined || v === null || v === "" || v === false) return false
                if (v instanceof Decimal) return !v.eq(0)
                return !!v
            }
        }
    } catch (e) { return false }
    return false
}

function countFormulaImprovers(improvers) {
    var owned = []
    for (var i = 0; i < improvers.length; i++)
        if (isFormulaImproverOwned(improvers[i])) owned.push(improvers[i])
    return { count: owned.length, owned: owned }
}

function upgradedSuffix(count) {
    if (!count || count <= 0) return ""
    return " (Upgraded " + count + " time" + (count === 1 ? "" : "s") + ")"
}

// Build the trailing part of a formula tooltip:
//   [Improved by: X, Y, Z]<br>(Upgraded n times)
// The suffix is always last, right after the formula.
function improverSuffix(improvers) {
    var res = countFormulaImprovers(improvers)
    var out = ""
    if (res.count > 0) {
        out += "<br>Improved by: " + res.owned.map(function (i) { return i.label }).join(", ")
    }
    out += upgradedSuffix(res.count)
    return out
}

// ---------- helpers for formula text ----------

function ftFmt(x) {
    try { return format(x) } catch (e) { return String(x) }
}
function ftFmtWhole(x) {
    try { return formatWhole(x) } catch (e) { return String(x) }
}
// "×2" if owned, "" otherwise - for building conditional formula text.
function ftIf(cond, text) { return cond ? text : "" }

// ---------- reset gain formula ----------

function resetGainFormulaTooltip(layer) {
    try {
        if (!layers[layer] || !tmp[layer] || tmp[layer].type === "none") return ""
        var L = layers[layer], T = tmp[layer]
        var res = T.resource, baseAmt = T.baseAmount
        // tmp normally evaluates these, but be defensive if a layer
        // defines them as functions that setupTemp has not run yet.
        try { if (isFunction(res)) res = run(res, L) } catch (e) {}
        try { if (isFunction(baseAmt)) baseAmt = run(baseAmt, L) } catch (e) {}
        var neOne = function (v) { try { return v !== undefined && v !== null && !n(v).eq(1) } catch (e) { return false } }
        var sources = [L.gainMult, L.gainExp, L.exponent, L.requires, L.baseAmount, L.base, L.softcap, L.directMult, L.getResetGain]
        var improvers = scanFormulaImprovers(sources, layer, "reset", 0)
        var formula = ""
        // No "Currently:" summary line: the formula above already
        // shows the live base/req/exp/mult/gainExp numbers, and the
        // Gain line below shows the resulting gain.
        var gainLine = "Gain: <b>" + ftFmtWhole(T.resetGain) + "</b> " + res
        if (T.type === "static") {
            // mirrors getResetGain: (log_base(max(baseAmt/req/mult,1)) * gainExp)^(1/exp) * directMult, floored, -current + 1
            formula = "Reset gain (static):<br>"
                + "gain = floor( (log<sub>" + ftFmt(T.base) + "</sub>(max(" + ftFmtWhole(baseAmt) + " / " + ftFmtWhole(T.requires) + " / " + ftFmt(T.gainMult) + ", 1))"
                + " × " + ftFmt(T.gainExp) + ")<sup>1/" + ftFmt(T.exponent) + "</sup>"
                + (neOne(T.directMult) ? " × " + ftFmt(T.directMult) : "")
                + " ) − " + res + " + 1<br>" + gainLine
        } else if (T.type === "custom" || isFunction(L.getResetGain)) {
            formula = "Reset gain (custom formula):<br>"
                + "gain = getResetGain() for " + res + " (defined by this layer)<br>" + gainLine
        } else {
            // normal (default TMT formula, mirrors getResetGain in game.js)
            var soft = ""
            try {
                if (T.softcap !== undefined && T.softcap !== null && isFinite(n(T.softcap).toNumber()) && n(T.softcap).lt("1e308"))
                    soft = "<br>Softcap: gain ≥ " + ftFmt(T.softcap) + " → gain<sup>" + ftFmt(T.softcapPower) + "</sup> × softcap<sup>1−" + ftFmt(T.softcapPower) + "</sup>"
            } catch (e) {}
            formula = "Reset gain (normal):<br>"
                + "gain = floor( (" + ftFmtWhole(baseAmt) + " / " + ftFmtWhole(T.requires) + ")<sup>" + ftFmt(T.exponent) + "</sup>"
                + " × " + ftFmt(T.gainMult) + "<sup>" + ftFmt(T.gainExp) + "</sup>"
                + (neOne(T.directMult) ? " × " + ftFmt(T.directMult) : "") + " )" + soft + "<br>" + gainLine
        }
        return formula + improverSuffix(improvers)
    } catch (e) { return "" }
}

// True when this layer's gain is currently auto-generated
// (passiveGeneration > 0, e.g. from an upgrade/milestone).
// Note the layers return Decimal(0) when inactive, which is a
// truthy object, so a plain truthiness check is not enough.
function isResetAutoGenerated(layer) {
    try {
        var p = tmp[layer] && tmp[layer].passiveGeneration
        if (p === undefined || p === null || p === false) return false
        if (p === true) return true
        return n(p).gt(0)
    } catch (e) { return false }
}

// ---------- per-kind fallback formulas ----------

function fallbackUpgradeTooltip(layer, id) {
    var item = layers[layer].upgrades[id]
    var desc = ""
    try { desc = run(item.description, item) || "" } catch (e) {}
    var parts = []
    if (item.effect) {
        var eff = ""
        try { eff = ftFmt(upgradeEffect(layer, id)) } catch (e) {}
        parts.push("Formula: effect = " + eff + "x")
        if (desc) parts.push(desc)
    } else if (desc) {
        parts.push("Formula: " + desc)
    } else {
        parts.push("Formula: (see description)")
    }
    var improvers = scanFormulaImprovers([item.effect], layer, "upgrades", id)
    return parts.join("<br>") + improverSuffix(improvers)
}

function ftBuyableNum(v) {
    try {
        if (v === undefined || v === null) return null
        var d = n(v)
        return d.eq(d) ? d : null
    } catch (e) { return null }
}

// Call a buyable cost/effect function as a method (so wrappers that
// use this.layer/this.id work) at a specific amount, safely.
function ftBuyableEval(item, prop, arg) {
    try {
        if (!item || !isFunction(item[prop])) return null
        return ftBuyableNum(item[prop](arg))
    } catch (e) { return null }
}

// Distinct cost exponents used with x in the live cost function,
// e.g. Decimal.pow(4, x.pow(1.1)) -> ["1.1"] (comments stripped).
// A cost function with several conditional branches can contain more
// than one; ftBuyableLive disambiguates using live costs.
function ftBuyableCostExponent(item) {
    try {
        var fn = item.actualCostFunction || item.cost
        if (!isFunction(fn)) return null
        var src = fn.toString().replace(/\/\*[\s\S]*?\*\//g, "")
        var found = []
        var res = [src.match(/x\.pow\(\s*([\d.]+)\s*\)/g), src.match(/pow\(\s*x\s*,\s*([\d.]+)\s*\)/g), src.match(/x\s*\^\s*\(?\s*([\d.]+)/g)]
        for (var i = 0; i < res.length; i++) {
            if (!res[i]) continue
            for (var j = 0; j < res[i].length; j++) {
                var m = res[i][j].match(/([\d.]+)\s*\)?$/) || res[i][j].match(/([\d.]+)$/)
                if (m && found.indexOf(m[1]) === -1) found.push(m[1])
            }
        }
        return found.length ? found : null
    } catch (e) { return null }
}

// Live amount/cost/effect lines for a buyable, including what the
// *next* purchase costs and does. Shared by the generic fallback
// and the hand-written B/E buyable formulas.
function ftBuyableLive(layer, id) {
    var item = layers[layer].buyables[id]
    var tmpB = (tmp[layer] && tmp[layer].buyables && tmp[layer].buyables[id]) || {}
    var amt = ftBuyableNum(getBuyableAmount(layer, id)) || n(0)
    // Compute cost/effect/base live at the current amount rather than
    // trusting tmp, whose buyable values can go stale between purchases.
    var costD = ftBuyableEval(item, "cost", amt)
    if (!costD) costD = ftBuyableNum(tmpB.cost)
    var effD = ftBuyableEval(item, "effect", amt)
    if (!effD) effD = ftBuyableNum(tmpB.effect)
    var baseD = null
    if (item.base !== undefined && item.base !== null) {
        baseD = isFunction(item.base) ? ftBuyableEval(item, "base") : ftBuyableNum(item.base)
        if (!baseD) baseD = ftBuyableNum(tmpB.base)
    }
    var nextAmt = amt.add(1)
    var nextCost = ftBuyableEval(item, "cost", nextAmt)
    var nextEff = ftBuyableEval(item, "effect", nextAmt)
    var curr = ""
    try {
        if (item.currencyDisplayName) curr = guideStripText(run(item.currencyDisplayName, item))
        if (!curr && layer === "F" && !(item.currencyDisplayName)) curr = upg("F", 55) ? "F" : "F1"
        if (!curr) curr = tmp[layer].resource
    } catch (e) { curr = tmp[layer] ? tmp[layer].resource : layer }

    var parts = []
    var limitD = null
    if (item.purchaseLimit !== undefined && item.purchaseLimit !== null) {
        limitD = isFunction(item.purchaseLimit) ? ftBuyableEval(item, "purchaseLimit") : ftBuyableNum(item.purchaseLimit)
    }
    if (!limitD) limitD = ftBuyableNum(tmpB.purchaseLimit)
    if (limitD && !isFinite(limitD.toNumber())) limitD = null
    parts.push("Amount: x = " + ftFmt(amt) + (limitD ? " / " + ftFmt(limitD) + " max" : ""))
    if (costD) {
        var costLine = "Cost (next purchase): " + ftFmt(costD) + " " + curr
        if (nextCost && costD.gt(0)) costLine += "<br>Cost after that (x+1): " + ftFmt(nextCost) + " " + curr + " (×" + ftFmt(nextCost.div(costD)) + " per purchase here)"
        parts.push(costLine)
    }
    if (baseD) parts.push("Base: " + ftFmt(baseD))
    if (effD) {
        var effLine = "Effect now: " + ftFmt(effD)
        if (nextEff) {
            effLine += "<br>Effect after next purchase (x+1): " + ftFmt(nextEff)
            if (effD.gt(0) && !nextEff.eq(effD)) effLine += " (×" + ftFmt(nextEff.div(effD)) + ")"
        }
        parts.push(effLine)
    }
    // Scaling summary: detect effect = base^x from the live ratio,
    // and the cost exponent pattern from the cost function source.
    var scaling = []
    try {
        if (baseD && effD && nextEff && effD.gt(0) && !baseD.eq(1)) {
            var ratio = nextEff.div(effD)
            if (ratio.sub(baseD).abs().lt("1e-9")) scaling.push("effect = base<sup>x</sup>")
        }
    } catch (e) {}
    try {
        var pexps = ftBuyableCostExponent(item)
        var pexp = null
        if (pexps && pexps.length === 1) pexp = pexps[0]
        else if (pexps && pexps.length > 1 && costD && nextCost && costD.gt(0) && nextCost.gt(0)) {
            // Several branches exist: pick the exponent whose predicted
            // cost-growth ratio matches the live costs at x, x+1, x+2.
            var cost2 = ftBuyableEval(item, "cost", amt.add(2))
            var xn = amt.toNumber()
            if (cost2 && cost2.gt(0) && isFinite(xn) && xn < 1e15) {
                var r1 = nextCost.log10().sub(costD.log10())
                var r2 = cost2.log10().sub(nextCost.log10())
                if (r1.gt(0) && r2.gt(0)) {
                    var actualR = r2.div(r1).toNumber()
                    var bestErr = null
                    for (var ci = 0; ci < pexps.length; ci++) {
                        var cp = parseFloat(pexps[ci])
                        var den = Math.pow(xn + 1, cp) - Math.pow(xn, cp)
                        if (!den) continue
                        var predR = (Math.pow(xn + 2, cp) - Math.pow(xn + 1, cp)) / den
                        var err = Math.abs(predR - actualR) / Math.max(1, Math.abs(actualR))
                        if (bestErr === null || err < bestErr) { bestErr = err; pexp = pexps[ci] }
                    }
                    if (bestErr !== null && bestErr > 0.05) pexp = null
                }
            }
        }
        if (pexp) scaling.push("cost grows as c<sup>x^" + pexp + "</sup>")
    } catch (e) {}
    if (scaling.length) parts.push("Scaling: " + scaling.join(" • "))
    return parts.join("<br>")
}

function fallbackBuyableTooltip(layer, id) {
    var item = layers[layer].buyables[id]
    var improvers = scanFormulaImprovers(
        [item.actualCostFunction || item.cost, item.actualEffectFunction || item.effect, item.base],
        layer, "buyables", id)
    return ftBuyableLive(layer, id) + improverSuffix(improvers)
}

function fallbackChallengeTooltip(layer, id) {
    var item = layers[layer].challenges[id]
    var desc = "", goal = "", reward = "", eff = ""
    try { desc = run(item.challengeDescription, item) || "" } catch (e) {}
    try { goal = item.goalDescription ? run(item.goalDescription, item) : ftFmt(tmp[layer].challenges[id].goal) } catch (e) {}
    try { reward = run(item.rewardDescription, item) || "" } catch (e) {}
    try { if (item.rewardEffect) eff = ftFmt(tmp[layer].challenges[id].rewardEffect) } catch (e) {}
    var parts = []
    if (desc) parts.push("Penalty: " + desc)
    if (goal) parts.push("Goal: " + goal)
    if (reward) parts.push("Reward: " + reward)
    if (eff !== "") parts.push("Reward effect: " + eff + "x")
    if (!parts.length) parts.push("Formula: (see description)")
    var improvers = scanFormulaImprovers(
        [item.rewardEffect, item.eff, item.challengeDescription, item.goal, item.nerf],
        layer, "challenges", id)
    return parts.join("<br>") + improverSuffix(improvers)
}

// ---------- main entry point (used by components) ----------

function getFormulaTooltip(layer, kind, id) {
    try {
        var key = layer + ":" + kind + ":" + id
        var entry = FORMULA_REGISTRY[key]
        if (entry && entry.formula) {
            var text = entry.formula(layer, id)
            var sources = entry.sources || defaultSources(layer, kind, id)
            var improvers = entry.improvers || scanFormulaImprovers(sources, layer, kind, id)
            return text + improverSuffix(improvers)
        }
        if (kind === "upgrades") return fallbackUpgradeTooltip(layer, id)
        if (kind === "buyables") return fallbackBuyableTooltip(layer, id)
        if (kind === "challenges") return fallbackChallengeTooltip(layer, id)
    } catch (e) {}
    return ""
}

function defaultSources(layer, kind, id) {
    try {
        var item = layers[layer][kind][id]
        if (kind === "upgrades") return [item.effect]
        if (kind === "buyables") return [item.actualCostFunction || item.cost, item.actualEffectFunction || item.effect, item.base]
        if (kind === "challenges") return [item.rewardEffect, item.eff, item.challengeDescription, item.goal, item.nerf]
    } catch (e) {}
    return []
}

// ---------- install: give every button a tooltip ----------

function installFormulaTooltips() {
    for (var layer in layers) {
        if (!layers[layer] || layers[layer].isLayer === false) continue
        // upgrades
        if (layers[layer].upgrades) {
            for (var uid in layers[layer].upgrades) {
                var u = layers[layer].upgrades[uid]
                if (!u || typeof u !== "object" || Array.isArray(u)) continue
                installOneTooltip(u, layer, "upgrades", uid)
            }
        }
        // buyables
        if (layers[layer].buyables) {
            for (var bid in layers[layer].buyables) {
                var b = layers[layer].buyables[bid]
                if (!b || typeof b !== "object" || Array.isArray(b)) continue
                installOneTooltip(b, layer, "buyables", bid)
            }
        }
        // challenges
        if (layers[layer].challenges) {
            for (var cid in layers[layer].challenges) {
                var c = layers[layer].challenges[cid]
                if (!c || typeof c !== "object" || Array.isArray(c)) continue
                installOneTooltip(c, layer, "challenges", cid)
            }
        }
    }
}

function installOneTooltip(item, layer, kind, id) {
    var original = item.tooltip
    // Already installed (e.g. load() called twice) - don't wrap again.
    if (item._formulaTooltipInstalled) return
    item._formulaTooltipInstalled = true
    item.tooltip = function () {
        var formula = getFormulaTooltip(layer, kind, id)
        if (original !== undefined && original !== null && original !== "") {
            var origText = ""
            try { origText = run(original, item) || "" } catch (e) {}
            if (origText) return origText + "<br>" + formula
        }
        return formula
    }
}

// ============================================================
// Hand-written symbolic formulas (core A-E).
// Each formula() is live: it rebuilds the text from owned
// upgrades / live values every tick, so buying an improver
// rewrites the formula. Improvers are still auto-scanned
// from the real effect/reward functions.
// ============================================================

function reg(layer, kind, id, formula) { registerFormulaTooltip(layer, kind, id, { formula: formula }) }

// ----- A upgrades -----
reg("A", "upgrades", 11, function () {
    var s = "A1 total = 1"
    s += ftIf(upg("A", 11), " ×2 (A1)") + ftIf(upg("A", 12), " ×2 (A2)") + ftIf(upg("A", 13), " ×2 (A3)") + ftIf(upg("A", 14), " ×2 (A4)")
    s += ftIf(upg("A", 21), " ×3 (A6)") + ftIf(upg("A", 23), " ×3 (A8)") + ftIf(upg("A", 25), " ×5 (A10)")
    s += ftIf(upg("A", 41), " ×300 (A16)") + ftIf(upg("A", 43), " ×500 (A18)") + ftIf(upg("A", 45), " ×1000 (A20)")
    s += ftIf(upg("A", 51), " ×4000 (A21)") + ftIf(upg("A", 54), " ×3e4 (A24)")
    s += "<br>^ Bb4 effect (" + ftFmt(buyableEffect("B", 22)) + ")"
    s += ftIf(mil("Z", 16), "<br>^10 (Z17)") + ftIf(mil("Z", 17), "<br>^10 (Z18)") + ftIf(mil("Z", 21), "<br>^1.308 (Z22)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("A", 11)) + "x"
})
reg("A", "upgrades", 15, function () {
    var ef = n(0.1)
    if (upg("B", 32)) ef = ef.add(0.05)
    if (upg("B", 35)) ef = ef.add(0.05)
    if (inChallenge("A", 12)) ef = ef.mul(0.25)
    if (player.Z.points.gte(27)) ef = ef.mul(5)
    if (inChallenge("A", 22) || inChallenge("A", 31)) ef = n(0)
    var base = player.Z.points.gte(25) ? "Zp" : "points"
    return "A5: " + base + "<sup>" + ftFmt(ef) + "</sup> + 1<br>Currently: " + ftFmt(upgradeEffect("A", 15)) + "x"
})
reg("A", "upgrades", 24, function () {
    var s = "A9 = log<sub>10</sub>(points+10)"
    s += ftIf(upg("A", 31), " ×5 (A11)") + ftIf(upg("A", 32), " ×5 (A12)") + ftIf(upg("A", 33), "<sup>1.3</sup> (A13)")
    s += ftIf(upg("A", 34), "<sup>1.03</sup> (A14)") + ftIf(upg("B", 33), "<sup>1.5</sup> (B13)") + ftIf(upg("B", 34), "<sup>1.5</sup> (B14)")
    s += ftIf(upg("A", 44), "<sup>1.25</sup> (A19)") + ftIf(upg("A", 52), "<sup>1.15</sup> (A22)") + ftIf(mil("Z", 5), "<sup>15</sup> (Z6)")
    s += ftIf(inChallenge("A", 12), "<sup>0.25</sup> (Ac2)") + ftIf(inChallenge("A", 22) || inChallenge("A", 31), " → 1 (Ac4/Ac5)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("A", 24)) + "x"
})
reg("A", "upgrades", 35, function () {
    var ef = n(0.2); if (upg("A", 42)) ef = ef.mul(1.5)
    var base = player.Z.points.gte(42) ? "Ap" : "(A+1)"
    return "A15: " + base + "<sup>" + ftFmt(ef) + "</sup><br>Currently: " + ftFmt(upgradeEffect("A", 35)) + "x"
})
reg("A", "upgrades", 61, function () {
    return "A26: Bb1 eff<sup>0.02</sup> × (log<sub>10</sub>(Bb1 eff+10))<sup>1.5</sup><br>Currently: " + ftFmt(upgradeEffect("A", 61)) + "x"
})
reg("A", "upgrades", 62, function () {
    return "A27: (log<sub>10</sub>(Bb1 eff+10))<sup>1.2</sup><br>Currently: " + ftFmt(upgradeEffect("A", 62)) + "x"
})
reg("A", "upgrades", 64, function () {
    return "A29: Bb1 eff<sup>0.006</sup> × (log<sub>10</sub>(Bb1 eff+10))<sup>1.25</sup><br>Currently: " + ftFmt(upgradeEffect("A", 64)) + "x"
})

// ----- B upgrades -----
reg("B", "upgrades", 11, function () {
    var s = "B1 total = 5"
    s += ftIf(upg("B", 12), " ×5 (B2)") + ftIf(upg("B", 13), " ×5 (B3)") + ftIf(upg("B", 15), " ×5 (B5)")
    s += ftIf(upg("B", 24), " ×10 (B9)") + ftIf(upg("B", 25), " ×10 (B10)") + ftIf(upg("B", 31), " ×20 (B11)")
    s += ftIf(upg("B", 42), " ×2e4 (B17)") + ftIf(upg("B", 64), " ×5e4 (B29)") + ftIf(upg("B", 72), " ×5e4 (B32)") + ftIf(upg("B", 81), " ×1e5 (B36)")
    s += "<br>^ Bb3 effect (" + ftFmt(buyableEffect("B", 21)) + ")"
    s += ftIf(mil("Z", 16), "<br>^10 (Z17)") + ftIf(mil("Z", 17), "<br>^10 (Z18)") + ftIf(mil("Z", 21), "<br>^1.008 (Z22)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("B", 11)) + "x"
})
reg("B", "upgrades", 21, function () {
    var ef = n(0.3)
    if (upg("B", 32)) ef = ef.mul(1.5)
    if (upg("C", 22)) ef = ef.mul(1.3)
    if (upg("D", 54)) ef = n(1)
    return "B6: B<sup>" + ftFmt(ef) + "</sup><br>Currently: " + ftFmt(upgradeEffect("B", 21)) + "x"
})
reg("B", "upgrades", 61, function () {
    var base = player.Z.points.gte(42) ? "log<sub>10</sub>(Ap+10)" : player.Z.points.gte(35) ? "(Zp+10)" : "log<sub>10</sub>(points+10)"
    var s = "B26: " + base
    s += ftIf(upg("A", 53), " ×10 (A23)") + ftIf(upg("A", 62), " × A27 eff (A27)") + ftIf(mil("Z", 2), "<sup>2</sup> (Z3)")
    s += ftIf(upg("B", 63), "<sup>1.15</sup> (B28)") + ftIf(upg("B", 64), "<sup>1.15</sup> (B29)") + ftIf(upg("B", 74), "<sup>1.3</sup> (B34)")
    s += ftIf(upg("E", 31), "<sup>1.1</sup> (E11)") + ftIf(mil("E", 8), "<sup>1.05</sup> (Em9)") + ftIf(mil("E", 10), "<sup>1.05</sup> (Em11)")
    s += ftIf(upg("E", 105), "<sup>1.05</sup> (E50)") + ftIf(mil("F", 2), "<sup>1.1</sup> (F3)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("B", 61)) + "x"
})
reg("B", "upgrades", 44, function () {
    return "B19: Bb1 eff<sup>0.2</sup> × (log<sub>10</sub>(Bb1 eff+1))<sup>2</sup>" + ftIf(upg("B", 55), "<sup>1.25</sup> (B25)") + "<br>Currently: " + ftFmt(upgradeEffect("B", 44)) + "x"
})
reg("B", "upgrades", 52, function () {
    return "B22: Bb2 eff<sup>0.25</sup> × (log<sub>10</sub>(Bb1 eff+1))<sup>2</sup>" + ftIf(upg("B", 55), "<sup>1.25</sup> (B25)") + "<br>Currently: " + ftFmt(upgradeEffect("B", 52)) + "x"
})

// ----- C upgrades -----
reg("C", "upgrades", 11, function () {
    var s = "C1 total = 20"
    s += ftIf(upg("C", 12), " ×20 (C2)") + ftIf(upg("C", 15), " ×200 (C5)") + ftIf(upg("C", 25), " ×1500 (C10)")
    s += ftIf(mil("C", 3), " ×1000 (Cm4)") + ftIf(upg("C", 31), " ×1e7 (C11)") + ftIf(upg("C", 41), " ×8.3e81 (C16)") + ftIf(upg("C", 42), " ×1e200 (C17)")
    s += ftIf(inChallenge("C", 11), "<br>→ 1 (Cc1)")
    if (upg("E", 61)) s += "<br>^ ((Eb4 eff−1) × " + ftFmt(n(0.4).add(upg("E", 64) ? 0.1 : 0).add(upg("E", 72) ? 0.1 : 0).add(upg("F", 21) ? 0.4 : 0)) + " + 1) (E26)"
    s += ftIf(mil("Z", 16), "<br>^10 (Z17)") + ftIf(mil("Z", 17), "<br>^10 (Z18)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("C", 11)) + "x"
})
reg("C", "upgrades", 13, function () {
    var ef = n(0.5)
    if (upg("C", 23)) ef = ef.mul(1.3)
    if (upg("C", 24)) ef = ef.mul(1.2)
    if (upg("D", 54) && player.Z.points.gte(25)) ef = n(1)
    if (inChallenge("C", 11) || inChallenge("E", 11)) ef = n(0)
    return "C3: (C+1)<sup>" + ftFmt(ef) + "</sup><br>Currently: " + ftFmt(upgradeEffect("C", 13)) + "x"
})
reg("C", "upgrades", 32, function () {
    var b = n(1.3); if (upg("E", 75)) b = b.add(0.1)
    return "C12: " + ftFmt(b) + "<sup>(C upgrades: " + player.C.upgrades.length + ")</sup><br>Currently: " + ftFmt(upgradeEffect("C", 32)) + "x"
})
reg("C", "upgrades", 33, function () {
    return "C13: 1.5<sup>(Eb1 amount: " + ftFmt(getBuyableAmount("E", 11)) + ")</sup><br>Currently: " + ftFmt(upgradeEffect("C", 33)) + "x"
})
reg("C", "upgrades", 43, function () {
    return "C18: C<sup>exp</sup> + 1 (exp depends on Z / C20-C24, capped at ee100 at Z≥25)<br>Currently: " + ftFmt(upgradeEffect("C", 43)) + "x"
})
reg("C", "upgrades", 44, function () {
    return "C19: E + 1<br>Currently: " + ftFmt(upgradeEffect("C", 44)) + "x"
})
reg("C", "upgrades", 55, function () {
    return "C25: F + 1<br>Currently: " + ftFmt(upgradeEffect("C", 55)) + "x"
})

// ----- D upgrades -----
reg("D", "upgrades", 11, function () {
    var s = "D1 total = 1000"
    s += ftIf(upg("D", 14), " ×1000 (D4)") + ftIf(upg("D", 25), " ×10000 (D10)") + ftIf(upg("D", 33), " ×10000 (D13)")
    s += ftIf(upg("D", 41), " ×1e7 (D16)") + ftIf(upg("D", 51), " ×1e79 (D21)") + ftIf(upg("D", 52), " ×1e200 (D22)")
    s += ftIf(upg("D", 22), "<sup>1.2</sup> (D7)") + ftIf(inChallenge("C", 12), "<br>→ 1 (Cc2)")
    if (upg("E", 61)) s += "<br>^ ((Eb4 eff−1) × exp + 1) (E26)"
    s += ftIf(mil("Z", 16), "<br>^10 (Z17)") + ftIf(mil("Z", 17), "<br>^10 (Z18)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("D", 11)) + "x"
})
reg("D", "upgrades", 15, function () {
    var ef = n(0.8)
    if (upg("D", 54) && player.Z.points.gte(25)) ef = n(1)
    if (inChallenge("E", 11)) ef = n(0)
    return "D5: (D+1)<sup>" + ftFmt(ef) + "</sup><br>Currently: " + ftFmt(upgradeEffect("D", 15)) + "x"
})
reg("D", "upgrades", 21, function () {
    return "D6: e<sup>(D upgrades: " + player.D.upgrades.length + ")</sup>" + ftIf(upg("D", 23), "<sup>2</sup> (D8)") + "<br>Currently: " + ftFmt(upgradeEffect("D", 21)) + "x"
})
reg("D", "upgrades", 24, function () {
    return "D9: 1 + log<sub>10</sub>(max(C,1))" + ftIf(upg("D", 34), "<sup>2</sup> (D14)") + "<br>Currently: " + ftFmt(upgradeEffect("D", 24)) + "x"
})
reg("D", "upgrades", 32, function () {
    return "D12: 1 + log<sub>10</sub>(B+1)" + ftIf(upg("D", 35), "<sup>2</sup> (D15)") + "<br>Currently: " + ftFmt(upgradeEffect("D", 32)) + "x"
})
reg("D", "upgrades", 42, function () {
    var b = n(1.25); if (mil("D", 4)) b = b.add(0.05); if (upg("E", 75)) b = b.add(0.1)
    return "D17: " + ftFmt(b) + "<sup>(D upgrades: " + player.D.upgrades.length + ")</sup><br>Currently: " + ftFmt(upgradeEffect("D", 42)) + "x"
})
reg("D", "upgrades", 43, function () {
    return "D18: 1.75<sup>(Eb2 amount: " + ftFmt(getBuyableAmount("E", 12)) + ")</sup><br>Currently: " + ftFmt(upgradeEffect("D", 43)) + "x"
})
reg("D", "upgrades", 53, function () {
    return "D23: D + 1<br>Currently: " + ftFmt(upgradeEffect("D", 53)) + "x"
})
reg("D", "upgrades", 55, function () {
    return "D25: B + 1<br>Currently: " + ftFmt(upgradeEffect("D", 55)) + "x"
})

// ----- E upgrades -----
reg("E", "upgrades", 11, function () {
    var s = "E1 total = 1e5"
    s += ftIf(upg("E", 15), " ×1e5 (E5)") + ftIf(upg("E", 33), " ×3e5 (E13)") + ftIf(upg("E", 51), " ×1e6 (E21)")
    s += ftIf(upg("E", 53), " ×1e6 (E23)") + ftIf(upg("E", 55), " ×1e7 (E25)") + ftIf(upg("E", 65), " ×1e8 (E30)")
    s += "<br>^ Eb4 effect (" + ftFmt(buyableEffect("E", 21)) + ")"
    s += ftIf(mil("Z", 16), "<br>^100 (Z17)") + ftIf(mil("Z", 17), "<br>^10 (Z18)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 11)) + "x"
})
reg("E", "upgrades", 12, function () {
    var ef = n(1); if (upg("E", 15)) ef = ef.add(0.5); if (mil("E", 1)) ef = ef.add(0.5); if (upg("E", 44)) ef = ef.mul(1.5)
    if (inChallenge("E", 11)) ef = n(0)
    return "E2: (E+1)<sup>" + ftFmt(ef) + "</sup><br>Currently: " + ftFmt(upgradeEffect("E", 12)) + "x"
})
reg("E", "upgrades", 13, function () {
    var s = "E3: log<sub>10</sub>(D+10)/50 + 1"
    s += ftIf(upg("E", 24), "<sup>1.5</sup> (E9)") + ftIf(upg("E", 63), "<sup>1.2</sup> (E28)") + ftIf(upg("C", 35), "<sup>1.2</sup> (C15)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 13)) + "x"
})
reg("E", "upgrades", 14, function () {
    var s = "E4: log<sub>10</sub>(C+10)/200 + 1"
    s += ftIf(upg("E", 25), "<sup>1.5</sup> (E10)") + ftIf(upg("E", 63), "<sup>1.2</sup> (E28)") + ftIf(upg("C", 35), "<sup>1.2</sup> (C15)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 14)) + "x"
})
reg("E", "upgrades", 22, function () {
    var s = "E7: e<sup>" + (upg("E", 25) ? 4 : 3) + " × (E upgrades: " + player.E.upgrades.length + ")</sup>"
    s += ftIf(upg("E", 33), "<sup>1.5</sup> (E13)") + ftIf(upg("E", 84), "<sup>1.5</sup> (E39)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 22)) + "x"
})
reg("E", "upgrades", 23, function () {
    var b = n(1.2); if (upg("E", 83)) b = b.add(0.15); if (upg("E", 91)) b = b.add(0.15); if (upg("E", 94)) b = b.add(0.1)
    return "E8: " + ftFmt(b) + "<sup>(E upgrades: " + player.E.upgrades.length + ")</sup><br>Currently: " + ftFmt(upgradeEffect("E", 23)) + "x"
})
reg("E", "upgrades", 32, function () {
    var s = "E12: log<sub>10</sub>(B+10)/300 + 1"
    s += ftIf(mil("E", 3), "<sup>1.5</sup> (Em4)") + ftIf(upg("E", 63), "<sup>1.2</sup> (E28)") + ftIf(upg("D", 45), "<sup>1.2</sup> (D20)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 32)) + "x"
})
reg("E", "upgrades", 35, function () {
    var s = "E15: log<sub>10</sub>(" + (player.Z.points.gte(42) ? "Ap" : "A") + "+10)/500 + 1"
    s += ftIf(upg("E", 41), "<sup>1.5</sup> (E16)") + ftIf(upg("E", 63), "<sup>1.2</sup> (E28)") + ftIf(upg("D", 45), "<sup>1.2</sup> (D20)")
    return s + "<br>Currently: " + ftFmt(upgradeEffect("E", 35)) + "x"
})
reg("E", "upgrades", 52, function () {
    return "E22: log<sub>10</sub>(E+10)<sup>exp</sup>/div + 1 (exp/div change at Z12/Z21, ×1.1 at E34)<br>Currently: ^" + ftFmt(upgradeEffect("E", 52))
})
reg("E", "upgrades", 55, function () {
    return "E25: log<sub>10</sub>(E+10)<sup>0.8</sup>/" + (player.Z.points.gte(9) ? 40 : 50) + "<br>Currently: +" + ftFmt(upgradeEffect("E", 55))
})
reg("E", "upgrades", 71, function () {
    return "E31: log<sub>10</sub>(Em+10)" + ftIf(upg("E", 81), "<sup>1.5</sup> (E36)") + "<br>Currently: " + ftFmt(upgradeEffect("E", 71)) + "x"
})
reg("E", "upgrades", 82, function () {
    return "E37: (Em+1)<sup>" + (player.Z.points.gte(12) ? "0.2" : "0.1") + "</sup><br>Currently: " + ftFmt(upgradeEffect("E", 82)) + "x"
})
reg("E", "upgrades", 85, function () {
    var a = getBuyableAmount("E", 31).add(getBuyableAmount("E", 32)).add(getBuyableAmount("E", 33))
    return "E40: 1.7<sup>(Eb5+Eb6+Eb7: " + ftFmt(a) + ")</sup><br>Currently: " + ftFmt(upgradeEffect("E", 85)) + "x"
})
reg("E", "upgrades", 92, function () {
    var a = getBuyableAmount("E", 31).add(getBuyableAmount("E", 32)).add(getBuyableAmount("E", 33))
    return "E42: " + (upg("E", 93) ? "1.4" : "1.3") + "<sup>(Eb5+Eb6+Eb7: " + ftFmt(a) + ")</sup><br>Currently: " + ftFmt(upgradeEffect("E", 92)) + "x"
})
reg("E", "upgrades", 95, function () {
    var a = getBuyableAmount("E", 31).add(getBuyableAmount("E", 32)).add(getBuyableAmount("E", 33))
    return "E45: 1.15<sup>(Eb5+Eb6+Eb7: " + ftFmt(a) + ")</sup><br>Currently: " + ftFmt(upgradeEffect("E", 95)) + "x"
})
reg("E", "upgrades", 102, function () {
    return "E47: log<sub>10</sub>(Ek+10)<sup>2</sup>" + ftIf(mil("E", 19), "<sup>1.6</sup> (Em20)") + "<br>Currently: " + ftFmt(upgradeEffect("E", 102)) + "x"
})
reg("E", "upgrades", 104, function () {
    return "E49: max(Ek,1)<sup>1.5</sup><br>Currently: " + ftFmt(upgradeEffect("E", 104)) + "x"
})

// ----- B/E buyables: symbolic formulas (live values appended) -----
function bbCostDivisors() {
    var s = ""
    if (mil("B", 1)) s += " ÷ B26 eff"
    if (mil("Z", 2)) s += " ÷10"
    if (hasChallenge("E", 31)) s += " ÷ Ec5 reward eff"
    if (player.Z.points.gte(11)) s += " ÷ ekf"
    return s
}
function bbCostText(C, P, M) {
    return C + "<sup>(x^" + P + ")</sup>" + (String(M) !== "1" ? " × " + M : "") + bbCostDivisors() + " B"
}
reg("B", "buyables", 11, function (l, id) {
    var C = "4", M = "1e38"
    if (upg("B", 43)) M = "1e30"
    if (upg("B", 53)) M = "1e20"
    if (upg("B", 65)) M = "1e10"
    if (upg("A", 65)) { C = "3.5"; M = "1e5" }
    if (upg("B", 82)) { C = "3"; M = "1" }
    if (mil("Z", 6)) { C = "2.8"; M = "1" }
    if (upg("E", 43)) { C = "2.7"; M = "1" }
    if (upg("E", 73)) { C = "2.6"; M = "1" }
    if (mil("Z", 23)) { C = "2.5"; M = "1" }
    return "Bb1: cost = " + bbCostText(C, "1.1", M) + "<br>effect(A) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("B", "buyables", 12, function (l, id) {
    var C = "10", M = "1e40"
    if (upg("B", 43)) M = "1e30"
    if (upg("B", 65)) M = "1e20"
    if (upg("A", 65)) M = "1e10"
    if (upg("B", 82)) { C = "9"; M = "1" }
    if (mil("Z", 6)) { C = "8"; M = "1" }
    if (upg("E", 43)) { C = "7.5"; M = "1" }
    if (upg("E", 73)) { C = "7"; M = "1" }
    if (mil("Z", 23)) { C = "2.5"; M = "1" }
    return "Bb2: cost = " + bbCostText(C, "1.1", M) + "<br>effect(B) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("B", "buyables", 21, function (l, id) {
    var C = "10", M = "1e41"
    if (upg("B", 65)) M = "1e30"
    if (upg("A", 65)) M = "1e20"
    if (mil("Z", 6)) { C = "10"; M = "1" }
    if (mil("Z", 8)) { C = "9"; M = "1" }
    if (upg("F", 35)) { C = "3.6"; M = "1" }
    if (mil("Z", 21)) { C = "2.6"; M = "1" }
    if (mil("Z", 23)) { C = "2.5"; M = "1" }
    var ef = "((x/1.3+1)<sup>0.6</sup>+5)/6"
    if (upg("B", 51)) ef = "((x/1.25+1)<sup>0.6</sup>+3.5)/4.5"
    if (upg("A", 55)) ef = "((x/1.23+1)<sup>0.6</sup>)/4+0.75"
    if (mil("Z", 21)) ef = "(x+1)<sup>0.7</sup>/5+0.8"
    if (mil("Z", 23)) ef = "(x+1)<sup>0.7</sup>"
    var mods = ftIf(hasChallenge("F", 11), " × (1+Fc1 eff/100)") + ftIf(upg("F", 35), ", then (eff−1)×1.05+1")
        + ((inChallenge("A", 41) || inChallenge("E", 31) || inChallenge("E", 42)) ? " — currently nerfed to 1" : "")
    return "Bb3: cost = " + bbCostText(C, "1.1", M) + "<br>effect (exponent) = " + ef + mods + "<br>" + ftBuyableLive(l, id)
})
reg("B", "buyables", 22, function (l, id) {
    var C = "20", M = "1e49"
    if (upg("B", 65)) { C = "10"; M = "1e40" }
    if (upg("A", 65)) { C = "10"; M = "1e30" }
    if (mil("Z", 6)) { C = "10"; M = "1" }
    if (upg("F", 35)) { C = "4.9"; M = "1" }
    if (mil("Z", 21)) { C = "2.6"; M = "1" }
    if (mil("Z", 23)) { C = "2.5"; M = "1" }
    var ef = "((x/1.3+1)<sup>0.7</sup>+5)/6"
    if (upg("A", 55)) ef = "((x/1.26+1)<sup>0.7</sup>)/5+0.8"
    if (mil("Z", 21)) ef = "(x+1)<sup>0.7</sup>/5+0.8"
    if (mil("Z", 23)) ef = "(x+1)<sup>0.7</sup>"
    var mods = ftIf(hasChallenge("F", 11), " × (1+Fc1 eff/100)") + ftIf(upg("F", 35), ", then (eff−1)×1.05+1")
        + ((inChallenge("A", 41) || inChallenge("E", 31) || inChallenge("E", 42)) ? " — currently nerfed to 1" : "")
    return "Bb4: cost = " + bbCostText(C, "1.1", M) + "<br>effect (exponent) = " + ef + mods + "<br>" + ftBuyableLive(l, id)
})
reg("B", "buyables", 23, function (l, id) {
    var C = "1234", P = "1.2", M = "1e115"
    if (upg("B", 75)) { C = mil("Z", 3) ? "1000" : "1111"; M = mil("Z", 3) ? "1e50" : "1e100" }
    if (upg("A", 65)) { C = mil("Z", 3) ? "1000" : "1111"; M = mil("Z", 3) ? "1e25" : "1e50" }
    if (mil("Z", 6)) { C = "1000"; M = "1" }
    if (upg("E", 62)) { C = "900"; M = "1" }
    if (upg("D", 44)) { C = "800"; M = "1" }
    if (upg("F", 35)) { C = "700"; M = "1" }
    if (mil("Z", 23)) { C = "2.5"; P = "1.1"; M = "1" }
    var ef = "((x/40+1)<sup>0.7</sup>−1)"
    if (player.Z.points.gte(9)) ef = "((x/20+1)<sup>0.5</sup>−1)"
    if (player.Z.points.gte(10)) ef = "((x/5+1)<sup>1/3</sup>−1)"
    if (player.Z.points.gte(12)) ef = "((x/2+1)<sup>0.25</sup>−1)"
    if (player.Z.points.gte(24)) ef = "x<sup>0.2</sup>/1000 (+1 at the end)"
    var mods = " × Gb3 eff"
    if (upg("A", 63)) mods += " ×2 (A28)"
    if (upg("E", 34)) mods += " ×1.2 (E14)"
    if (upg("E", 45)) mods += " ×1.1 (E20)"
    if (upg("E", 53)) mods += " ×1.1 (E23)"
    if (mil("F", 7)) mods += " ×1.025 (Fm8)"
    if (hasChallenge("F", 11)) mods += " × (1+Fc1 eff/100)"
    if (upg("F", 33)) mods += " × (1+F18 eff/100)"
    if (upg("F", 41)) mods += " ×1.03 (F21)"
    if (inChallenge("E", 41)) mods += " ×0.4 (in Ec7)"
    if (inChallenge("A", 41) || inChallenge("E", 42)) mods += " — currently nerfed to 0"
    if (player.Z.points.gte(24) && upg("G", 25)) mods += ", then ^G10 eff"
    return "Bb5: cost = " + bbCostText(C, P, M) + "<br>effect (boosts Bb1-2 base) = " + ef + mods + "<br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 11, function (l, id) {
    return "Eb1: cost = 2<sup>(x^1.1)</sup>" + (upg("E", 54) ? "" : " ×1000") + ftIf(hasChallenge("E", 41), " ÷ Ec7 eff") + " E<br>effect(A) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 12, function (l, id) {
    return "Eb2: cost = 3<sup>(x^1.1)</sup>" + (upg("E", 54) ? "" : " ×1000") + ftIf(hasChallenge("E", 41), " ÷ Ec7 eff") + " E<br>effect(B) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 13, function (l, id) {
    return "Eb3: cost = 5<sup>(x^1.1)</sup>" + (upg("E", 54) ? "" : " ×40000") + ftIf(hasChallenge("E", 41), " ÷ Ec7 eff") + " E<br>effect(C/D) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 21, function (l, id) {
    var divs = ""
    if (mil("Z", 9)) divs += " ÷100"
    if (mil("Z", 13)) divs += " ÷1e10"
    if (upg("C", 34)) divs += " ÷1e11 (C14)"
    if (upg("E", 94)) divs += " ÷1e10 (E44)"
    if (hasChallenge("E", 41)) divs += " ÷ Ec7 eff"
    var mods = ftIf(upg("F", 22), ", then (eff−1)×1.1+1 (F11)") + ftIf(upg("F", 23), ", then (eff−1)×1.1+1 (F12)") + ftIf(upg("F", 35), ", then (eff−1)×1.08+1 (F15)")
        + ((inChallenge("E", 31) || inChallenge("E", 42)) ? " — currently nerfed to 1" : inChallenge("E", 41) ? " — currently (eff−1)×0.4+1 (in Ec7)" : "")
    return "Eb4: cost = 25<sup>(x^1.1)</sup> ×1e33" + divs + " E<br>effect (exponent) = ((x/1.6+1)<sup>0.6</sup>)/5+0.8" + mods + "<br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 31, function (l, id) {
    var M = player.Z.points.gte(14) ? "1" : player.Z.points.gte(11) ? "1e20" : "1e30"
    return "Eb5: cost = 2<sup>(x^1.2)</sup>" + (M !== "1" ? " ×" + M : "") + " E<br>effect(Em) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 32, function (l, id) {
    var M = player.Z.points.gte(14) ? "1" : player.Z.points.gte(11) ? "1e21" : "1e34"
    return "Eb6: cost = 5<sup>(x^1.2)</sup>" + (M !== "1" ? " ×" + M : "") + " E<br>effect(Em) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 33, function (l, id) {
    var M = player.Z.points.gte(14) ? "1" : player.Z.points.gte(11) ? "1e22" : "1e38"
    return "Eb7: cost = " + (upg("E", 93) ? "9" : "10") + "<sup>(x^1.2)</sup>" + (M !== "1" ? " ×" + M : "") + " E<br>effect(Em) = base<sup>x</sup><br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 41, function (l, id) {
    return "Eb8: cost = 10<sup>(x^1.2)</sup> ×1e24 E<br>effect(Ek) = base<sup>x</sup> (base 2, further multiplied by Ekeffect)<br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 42, function (l, id) {
    return "Eb9: cost = 10<sup>(x^1.2)</sup> ×1e40 E<br>effect(Ek) = base<sup>x</sup> (further multiplied by Ekeffect)<br>" + ftBuyableLive(l, id)
})
reg("E", "buyables", 22, function (l, id) {
    return "Eb10: cost = (1e6)<sup>(x^1.5)</sup> ×1e330 E<br>effect = ((x/6+1)<sup>0.7</sup>−1)" + ftIf(upg("G", 22), "<sup>G7 eff</sup> (G7)") + " × Gb3 eff<br>" + ftBuyableLive(l, id)
})

// ----- Challenges: reward formulas (penalty/goal come from fallback text) -----
function chalFormula(layer, id, rewardFormula) {
    registerFormulaTooltip(layer, "challenges", id, {
        formula: function () {
            var item = layers[layer].challenges[id]
            var desc = "", goal = "", reward = "", eff = ""
            try { desc = run(item.challengeDescription, item) || "" } catch (e) {}
            try { goal = item.goalDescription ? run(item.goalDescription, item) : ftFmt(tmp[layer].challenges[id].goal) } catch (e) {}
            try { reward = run(item.rewardDescription, item) || "" } catch (e) {}
            try { if (item.rewardEffect) eff = ftFmt(tmp[layer].challenges[id].rewardEffect) } catch (e) {}
            var parts = []
            if (desc) parts.push("Penalty: " + desc)
            if (goal) parts.push("Goal: " + goal)
            if (reward) parts.push("Reward: " + reward)
            parts.push("Reward formula: " + rewardFormula())
            if (eff !== "") parts.push("Currently: " + eff + "x")
            return parts.join("<br>")
        }
    })
}
chalFormula("A", 41, function () {
    return "Bb1<sup>0.12+b/40</sup> × Bb2<sup>0.12+b/40</sup> (b = completions<sup>1.25</sup>), ^ E22 eff if owned; Z branches change base/exp"
})
chalFormula("A", 42, function () {
    return "slog adder = (1e-4)<sup>...</sup> (see challenge text), max 3.5; outside Ac8 applied at completions/1000 rate"
})
chalFormula("E", 11, function () {
    return "Eb1<sup>0.04+bas/100</sup> × Eb2<sup>0.04+bas/75</sup> (bas = completions<sup>1.3</sup>)"
})
chalFormula("E", 12, function () {
    return "Eb3<sup>0.05+bas/100</sup> (bas = completions<sup>1.35</sup>)"
})
chalFormula("E", 21, function () {
    return "A1<sup>0.06+b/60</sup> × B1<sup>0.06+b/60</sup> (b = completions<sup>1.35</sup>)"
})
chalFormula("E", 22, function () {
    return "C1<sup>0.08+b/40</sup> × D1<sup>0.08+b/40</sup> (b = completions<sup>1.35</sup>); penalty: points<sup>log<sub>10</sub>(points+10)<sup>−0.06</sup></sup>"
})
chalFormula("E", 31, function () {
    return "(1e10)<sup>completions</sup> (Ek-based at 9+ completions)"
})
chalFormula("E", 32, function () {
    return "completions × 0.2" + ftIf(upg("F", 24), " ×1.5 (F24)") + "; penalty: points<sup>log<sub>10</sub>(Em+10)<sup>−0.2</sup></sup>"
})
chalFormula("E", 41, function () {
    return "(10)<sup>completions</sup> (Ek-based at 9+ completions)"
})
chalFormula("E", 42, function () {
    return "completions" + ftIf(upg("E", 104), " ×1.2 (E49)") + ftIf(upg("F", 24), " ×1.1 (F24)") + "; penalty: points<sup>log<sub>10</sub>(points+10)<sup>−0.12</sup></sup>"
})
chalFormula("F", 11, function () {
    return "completions × 0.8" + ftIf(upg("F", 35), " ×1.25 (F35)") + ftIf(mil("F", 12), " ×1.2 (Fm13)") + " (% to Bb3-5)"
})
chalFormula("F", 12, function () {
    return "(log<sub>10</sub>(B+10)+1)<sup>completions×0.06+0.08</sup>"
})
chalFormula("G", 11, function () {
    return "Fd8<sup>completions×0.3+0.7</sup> (Z≥19: (Fd8+1)<sup>completions</sup>)"
})
chalFormula("G", 12, function () {
    return "completions × " + (player.Z.points.gte(25) ? "0.04" : "0.025") + " + 1" + ftIf(upg("G", 45), "<sup>2</sup> (G20)")
})
chalFormula("G", 21, function () {
    return "completions × " + (upg("G", 45) ? "0.1" : "0.06")
})
chalFormula("G", 22, function () {
    return "tickboost × completions / " + (player.Z.points.gte(22) ? "5000" : "50000") + " + 1"
})
