// Sandbox layer: sits below Z in the side column (position 1).
// Lets you set the points of any layer (main points included) and
// grant/remove upgrades of any layer, for testing purposes.
var SANDBOX_POINT_TARGETS = ["points", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "Z"]
var SANDBOX_UPGRADE_LAYERS = ["A", "B", "C", "D", "E", "F", "G", "H"]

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

addLayer("sandbox", {
    name: "Sandbox",
    symbol: "S",
    position: 1, // below Z (position 0) in the side column
    startData() { return {
        unlocked: true,
        points: n(0),
        pointsInput: sandboxBlankInputs(SANDBOX_POINT_TARGETS),
        upgradesInput: sandboxBlankInputs(SANDBOX_UPGRADE_LAYERS),
    }},
    color: "#FF00FF",
    resource: "Sandbox points",
    type: "none",
    row: "side",
    layerShown() { return true },
    tabFormat: [
        ["display-text", function () { return "Sandbox: set any layer's points and grant upgrades for testing. Amounts can use e-notation (e.g. 1e100). Changes apply immediately." }],
        "sandbox-panel",
    ],
})
