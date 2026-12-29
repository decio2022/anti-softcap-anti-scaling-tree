// Sandbox layer: sits below Z in the side column (position 1).
// Lets you set the points of any layer (main points included) and
// grant/remove upgrades of any layer, for testing purposes.
var SANDBOX_POINT_TARGETS = ["points", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "Z"]
var SANDBOX_UPGRADE_LAYERS = ["A", "B", "C", "D", "E", "F", "G", "H"]
// Secondary resources worth setting directly (layer, player field).
var SANDBOX_RESOURCE_TARGETS = [
    ["E", "Em"], ["E", "Ek"],
    ["F", "F1"], ["F", "F2"],
    ["G", "Gs"], ["G", "Gc1p"], ["G", "Gc2p"], ["G", "Gc3p"], ["G", "Gc4p"],
    ["H", "harsh"], ["H", "hyper"],
    ["I", "qolpoints"],
    ["J", "bp"], ["J", "ss"],
]
var SANDBOX_MILESTONE_LAYERS = ["B", "C", "D", "E", "F", "G", "H", "I", "J", "Z"]
var SANDBOX_CHALLENGE_LAYERS = ["A", "C", "E", "F", "G", "I"]
var SANDBOX_BUYABLE_LAYERS = ["B", "E", "F", "G", "H", "I", "J"]
var SANDBOX_ALL_LAYERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "Z"]

function sandboxBlankInputs(keys) {
    var out = {}
    for (var i = 0; i < keys.length; i++) out[keys[i]] = ""
    return out
}

function sandboxParseAmount(str) {
    try {
        if (str === undefined || str === null || String(str).trim() === "") return null
        var v = n(String(str).trim())
        return v.eq(v) ? v : null // NaN Decimals are not equal to themselves
    } catch (e) { return null }
}

// mode "set": points := amount; mode "add": points += amount
function sandboxSetPoints(key, mode) {
    try {
        if (!player.sandbox || !player.sandbox.pointsInput) return
        var amt = sandboxParseAmount(player.sandbox.pointsInput[key])
        if (amt === null) return
        var isMain = key === "points"
        var data = isMain ? player : player[key]
        if (!data) return
        if (data.points === undefined || !(data.points instanceof Decimal)) data.points = n(data.points || 0)
        var nw = mode === "add" ? data.points.add(amt) : amt
        nw = nw.max(0)
        if (key === "Z") nw = nw.min(50) // Z's base array only goes up to 50 Z points
        data.points = nw
        if (!isMain) {
            if (data.best === undefined || !(data.best instanceof Decimal)) data.best = n(data.best || 0)
            if (data.total === undefined || !(data.total instanceof Decimal)) data.total = n(data.total || 0)
            data.best = data.best.max(nw)
            data.total = data.total.max(nw)
            data.unlocked = true
        }
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxParseUpgradeIds(str) {
    if (!str) return []
    var out = []
    var parts = String(str).split(/[\s,]+/)
    for (var i = 0; i < parts.length; i++) {
        if (/^\d+$/.test(parts[i])) out.push(Number(parts[i]))
    }
    return out
}

function sandboxApplyUpgrades(layer, ids, grant) {
    try {
        if (!player[layer] || !layers[layer] || !layers[layer].upgrades) return
        if (!Array.isArray(player[layer].upgrades)) player[layer].upgrades = []
        for (var i = 0; i < ids.length; i++) {
            var upgObj = layers[layer].upgrades[ids[i]]
            if (!upgObj || typeof upgObj !== "object" || Array.isArray(upgObj)) continue
            var idx = -1
            for (var j = 0; j < player[layer].upgrades.length; j++)
                if (String(player[layer].upgrades[j]) === String(ids[i])) { idx = j; break }
            if (grant && idx < 0) player[layer].upgrades.push(ids[i])
            if (!grant && idx >= 0) player[layer].upgrades.splice(idx, 1)
        }
        if (grant) player[layer].unlocked = true
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxGrantUpgrades(layer) {
    try {
        sandboxApplyUpgrades(layer, sandboxParseUpgradeIds(player.sandbox.upgradesInput[layer]), true)
    } catch (e) {}
}

function sandboxRemoveUpgrades(layer) {
    try {
        sandboxApplyUpgrades(layer, sandboxParseUpgradeIds(player.sandbox.upgradesInput[layer]), false)
    } catch (e) {}
}

function sandboxGrantAllUpgrades(layer) {
    try {
        var ids = []
        for (var id in layers[layer].upgrades)
            if (isPlainObject(layers[layer].upgrades[id])) ids.push(Number(id))
        sandboxApplyUpgrades(layer, ids, true)
    } catch (e) {}
}

// Generic grant/clear on a per-layer id-array field ("milestones").
// Membership helpers (hasMilestone etc.) accept string or numeric ids.
function sandboxApplyIds(layer, field, grant) {
    try {
        if (!player[layer] || !layers[layer] || !layers[layer][field]) return
        if (!Array.isArray(player[layer][field])) player[layer][field] = []
        if (!grant) {
            player[layer][field].splice(0, player[layer][field].length)
        } else {
            for (var id in layers[layer][field]) {
                if (!isPlainObject(layers[layer][field][id])) continue
                var owned = false
                for (var j = 0; j < player[layer][field].length; j++)
                    if (String(player[layer][field][j]) === String(id)) { owned = true; break }
                if (!owned) player[layer][field].push(id)
            }
            player[layer].unlocked = true
        }
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxGrantAllMilestones(layer) {
    try { sandboxApplyIds(layer, "milestones", true) } catch (e) {}
}

function sandboxClearMilestones(layer) {
    try { sandboxApplyIds(layer, "milestones", false) } catch (e) {}
}

// Achievements live in the global "ac" pseudo-layer.
function sandboxGrantAllAchievements() {
    try {
        if (!layers.ac || !layers.ac.achievements) return
        if (!player.ac || typeof player.ac !== "object") player.ac = {}
        if (!Array.isArray(player.ac.achievements)) player.ac.achievements = []
        for (var id in layers.ac.achievements) {
            if (!isPlainObject(layers.ac.achievements[id])) continue
            var owned = false
            for (var j = 0; j < player.ac.achievements.length; j++)
                if (String(player.ac.achievements[j]) === String(id)) { owned = true; break }
            if (!owned) player.ac.achievements.push(id)
        }
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxClearAchievements() {
    try {
        if (player.ac && Array.isArray(player.ac.achievements))
            player.ac.achievements.splice(0, player.ac.achievements.length)
        updateTemp()
        updateTemp()
    } catch (e) {}
}

// Set an amount on a secondary resource field (see SANDBOX_RESOURCE_TARGETS).
function sandboxSetResource(layer, field, mode) {
    try {
        if (!player.sandbox) return
        if (!player.sandbox.resourceInput) player.sandbox.resourceInput = {}
        var amt = sandboxParseAmount(player.sandbox.resourceInput[layer + "." + field])
        if (amt === null) return
        var data = player[layer]
        if (!data) return
        if (data[field] === undefined || !(data[field] instanceof Decimal)) data[field] = n(data[field] || 0)
        data[field] = (mode === "add" ? data[field].add(amt) : amt).max(0)
        data.unlocked = true
        updateTemp()
        updateTemp()
    } catch (e) {}
}

// Challenge completions: max them all to their live completion limit
// (challenges without a limit count as 1), or clear them all to 0.
function sandboxMaxChallenges(layer) {
    try {
        if (!player[layer] || !layers[layer] || !layers[layer].challenges) return
        if (!player[layer].challenges || typeof player[layer].challenges !== "object") player[layer].challenges = {}
        for (var id in layers[layer].challenges) {
            var item = layers[layer].challenges[id]
            if (!isPlainObject(item)) continue
            var lim = null
            try {
                if (tmp[layer] && tmp[layer].challenges && tmp[layer].challenges[id] && tmp[layer].challenges[id].completionLimit !== undefined)
                    lim = tmp[layer].challenges[id].completionLimit
                else if (item.completionLimit !== undefined)
                    lim = run(item.completionLimit, item)
                var d = n(lim)
                lim = (d.eq(d) && isFinite(d.toNumber())) ? d.toNumber() : null
            } catch (e) { lim = null }
            player[layer].challenges[id] = lim !== null ? lim : 1
        }
        player[layer].unlocked = true
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxClearChallenges(layer) {
    try {
        if (!player[layer] || !layers[layer] || !layers[layer].challenges) return
        if (!player[layer].challenges || typeof player[layer].challenges !== "object") player[layer].challenges = {}
        for (var id in layers[layer].challenges)
            if (isPlainObject(layers[layer].challenges[id])) player[layer].challenges[id] = 0
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxBuyableAmount(layer, id) {
    try {
        var v = n(getBuyableAmount(layer, id))
        return v.eq(v) ? v : n(0)
    } catch (e) { return n(0) }
}

function sandboxEachBuyable(layer, fn) {
    if (!player[layer] || !layers[layer] || !layers[layer].buyables) return
    if (!player[layer].buyables || typeof player[layer].buyables !== "object") player[layer].buyables = {}
    for (var id in layers[layer].buyables) {
        var item = layers[layer].buyables[id]
        if (!isPlainObject(item)) continue
        fn(id, item)
    }
}

// Set every buyable with a finite purchase limit to that limit.
function sandboxSetBuyablesToLimit(layer) {
    try {
        sandboxEachBuyable(layer, function (id, item) {
            var lim = null
            try {
                if (tmp[layer] && tmp[layer].buyables && tmp[layer].buyables[id] && tmp[layer].buyables[id].purchaseLimit !== undefined)
                    lim = tmp[layer].buyables[id].purchaseLimit
                else if (item.purchaseLimit !== undefined)
                    lim = isFunction(item.purchaseLimit) ? run(item.purchaseLimit, item) : item.purchaseLimit
                var d = n(lim)
                if (d.eq(d) && isFinite(d.toNumber())) setBuyableAmount(layer, id, d)
            } catch (e) {}
        })
        if (player[layer]) player[layer].unlocked = true
        updateTemp()
        updateTemp()
    } catch (e) {}
}

// Add 100 to every buyable amount in the layer.
function sandboxAddBuyables(layer) {
    try {
        sandboxEachBuyable(layer, function (id) {
            setBuyableAmount(layer, id, sandboxBuyableAmount(layer, id).add(100))
        })
        if (player[layer]) player[layer].unlocked = true
        updateTemp()
        updateTemp()
    } catch (e) {}
}

// Reset every buyable amount in the layer to 0.
function sandboxResetBuyables(layer) {
    try {
        sandboxEachBuyable(layer, function (id) {
            setBuyableAmount(layer, id, n(0))
        })
        updateTemp()
        updateTemp()
    } catch (e) {}
}

function sandboxUnlockAllLayers() {
    try {
        for (var i = 0; i < SANDBOX_ALL_LAYERS.length; i++) {
            var L = SANDBOX_ALL_LAYERS[i]
            if (player[L] && typeof player[L] === "object") player[L].unlocked = true
        }
        updateTemp()
        updateTemp()
    } catch (e) {}
}

// Game speed multiplier read by the main loop (player.devSpeed).
// 0 pauses ticking, 1 is normal speed. Persists in the save.
function sandboxSetSpeed(mult) {
    try { player.devSpeed = mult } catch (e) {}
}

addLayer("sandbox", {
    name: "Sandbox",
    symbol: "S",
    position: 1, // below Z (position 0) in the side column
    startData() { return {
        unlocked: true,
        points: n(0),
        pointsInput: sandboxBlankInputs(SANDBOX_POINT_TARGETS),
        upgradesInput: sandboxBlankInputs(SANDBOX_UPGRADE_LAYERS),
        resourceInput: sandboxBlankInputs(SANDBOX_RESOURCE_TARGETS.map(function (r) { return r[0] + "." + r[1] })),
    }},
    color: "#FF00FF",
    resource: "Sandbox points",
    type: "none",
    row: "side",
    layerShown() { return true },
    tabFormat: [
        ["display-text", function () { return "Sandbox: set points/resources and grant upgrades, milestones, achievements, challenge completions and buyables for testing. Amounts can use e-notation (e.g. 1e100). Changes apply immediately." }],
        "sandbox-panel",
    ],
})
