import re

print("Applying fix: remove offline units from live route map...")

with open("live_tracking.js", "r", encoding="utf-8") as f:
    content = f.read()

# 1. Update LIVE_UNIT_EXPIRY_MS to 10 minutes
old_expiry = "const LIVE_UNIT_EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours active threshold for live field units (rejects stale packets from yesterday)"
new_expiry = "const LIVE_UNIT_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes active threshold - offline units are strictly NOT shown on the live route map"

if old_expiry in content:
    content = content.replace(old_expiry, new_expiry, 1)
else:
    content = re.sub(r'const LIVE_UNIT_EXPIRY_MS = [^;]+;', new_expiry, content, count=1)

# 2. In updateLivePartyUnitOnMap: reject any packet older than LIVE_UNIT_EXPIRY_MS immediately and remove unit if offline
old_time_check = """    const now = Date.now();
    let rawTime = Number(data.lastUpdated || data.timestamp || now);
    if (isNaN(rawTime) || rawTime <= 0 || rawTime > now + 60000) {
        rawTime = now;
    }
    const lastUpdated = rawTime;"""

new_time_check = """    const now = Date.now();
    let rawTime = Number(data.lastUpdated || data.timestamp || now);
    if (rawTime > 0 && rawTime < 1e11) rawTime *= 1000;
    if (isNaN(rawTime) || rawTime <= 0 || rawTime > now + 60000) {
        rawTime = now;
    }

    // STRICT OFFLINE CHECK: If unit packet has expired (> 10 mins), it is OFFLINE!
    // Offline units are strictly excluded from the Live Route Map.
    if (rawTime > 0 && (now - rawTime) > LIVE_UNIT_EXPIRY_MS) {
        if (window.livePartyMarkers && (window.livePartyMarkers[effectiveKey] || window.livePartyMarkers[key])) {
            removeLivePartyUnit(effectiveKey);
            if (effectiveKey !== key) removeLivePartyUnit(key);
        }
        return;
    }
    const lastUpdated = rawTime;"""

if old_time_check in content:
    content = content.replace(old_time_check, new_time_check, 1)

# 3. In createLivePoliceMarkerIcon: remove (Offline) and isVeryOld logic
old_marker_age = """    const now = Date.now();
    const pktTime = Number(lastUpdated || now);
    const ageSec = Math.max(0, Math.round((now - pktTime) / 1000));
    const isStale = ageSec > 15 * 60; // older than 15 mins
    const isVeryOld = ageSec > 45 * 60; // older than 45 mins
    const dotColor = isVeryOld ? '#94a3b8' : (isStale ? '#f59e0b' : '#10b981');
    const statusText = isVeryOld ? '(Offline)' : (isStale ? (Math.round(ageSec / 60) + 'm ago') : (isMoving && speedKmh >= 2 ? speedKmh + 'k' : '(Stopped)'));"""

new_marker_age = """    const now = Date.now();
    const pktTime = Number(lastUpdated || now);
    const ageSec = Math.max(0, Math.round((now - pktTime) / 1000));
    const isStale = ageSec > 5 * 60; // older than 5 mins
    const dotColor = isStale ? '#f59e0b' : '#10b981';
    const statusText = isStale ? (Math.round(ageSec / 60) + 'm ago') : (isMoving && speedKmh >= 2 ? speedKmh + 'k' : '(Stopped)');"""

if old_marker_age in content:
    content = content.replace(old_marker_age, new_marker_age, 1)

# 4. In shouldShowLivePartyUnit: check unit.lastUpdated
old_should_show = """function shouldShowLivePartyUnit(catKey) {
    if (!catKey) return true;
    const k = normalizePartyCategoryKey(catKey);
    if (k === 'STATIC') {
        // Map లో మాత్రము కావాలి: Static units are always shown on the Map unless specifically unticked in the map legend
        const legCb = document.getElementById('legend-check-party-static');
        if (legCb) return legCb.checked;
        return true;
    }
    if (window.selectedLiveCategories && window.selectedLiveCategories[k] !== undefined) {
        return !!window.selectedLiveCategories[k];
    }
    return true;
}"""

new_should_show = """function shouldShowLivePartyUnit(catKey, unit) {
    // Exclude offline units: must have updated within LIVE_UNIT_EXPIRY_MS (10 mins)
    if (unit && unit.lastUpdated) {
        let lastTime = Number(unit.lastUpdated || 0);
        if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
        if (lastTime > 0 && (Date.now() - lastTime) > LIVE_UNIT_EXPIRY_MS) {
            return false;
        }
    }
    if (!catKey) return true;
    const k = normalizePartyCategoryKey(catKey);
    if (k === 'STATIC') {
        // Map లో మాత్రము కావాలి: Static units are shown on the Map unless specifically unticked in the map legend
        const legCb = document.getElementById('legend-check-party-static');
        if (legCb) return legCb.checked;
        return true;
    }
    if (window.selectedLiveCategories && window.selectedLiveCategories[k] !== undefined) {
        return !!window.selectedLiveCategories[k];
    }
    return true;
}"""

if old_should_show in content:
    content = content.replace(old_should_show, new_should_show, 1)

# 5. In updateLivePartyUnitOnMap, pass unit to shouldShowLivePartyUnit
content = content.replace("if (shouldShowLivePartyUnit(catKey)) {", "if (shouldShowLivePartyUnit(catKey, unit)) {")

# 6. In applyLivePartyCategoryFilter, ensure offline units are never added
old_cat_filter = """function applyLivePartyCategoryFilter() {
    if (!window.livePartyMarkersGroup) return;
    window.livePartyMarkersGroup.clearLayers();

    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        const normKey = normalizePartyCategoryKey(u.catKey);
        // On Map: All active units (Routes, SF, SSF, QRT, Reserve, Static, etc.) show on map if shouldShowLivePartyUnit
        if (shouldShowLivePartyUnit(normKey)) {
            if (u.marker) window.livePartyMarkersGroup.addLayer(u.marker);
            if (u.circle) window.livePartyMarkersGroup.addLayer(u.circle);
        }
    }
    updateLivePartyCounter();
}"""

new_cat_filter = """function applyLivePartyCategoryFilter() {
    if (!window.livePartyMarkersGroup) return;
    window.livePartyMarkersGroup.clearLayers();
    const now = Date.now();

    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        let lastTime = Number(u.lastUpdated || 0);
        if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
        // Strictly exclude offline units from live route map
        if (lastTime <= 0 || (now - lastTime) > LIVE_UNIT_EXPIRY_MS) {
            continue;
        }
        const normKey = normalizePartyCategoryKey(u.catKey);
        if (shouldShowLivePartyUnit(normKey, u)) {
            if (u.marker) window.livePartyMarkersGroup.addLayer(u.marker);
            if (u.circle) window.livePartyMarkersGroup.addLayer(u.circle);
        }
    }
    updateLivePartyCounter();
}"""

if old_cat_filter in content:
    content = content.replace(old_cat_filter, new_cat_filter, 1)

# 7. In pruneStaleLiveUnits, check every 5 seconds
content = content.replace("setInterval(pruneStaleLiveUnits, 10000);", "setInterval(pruneStaleLiveUnits, 5000);")

# 8. Clean up localStorage cache on startup
cache_cleanup = """
// Immediately clean up expired/offline units from cache
try {
    const cachedStr = localStorage.getItem('gp_live_units_cache');
    if (cachedStr) {
        const cached = JSON.parse(cachedStr);
        const now = Date.now();
        const cleaned = {};
        for (const k in cached) {
            let t = Number(cached[k].lastUpdated || cached[k].timestamp || 0);
            if (t > 0 && t < 1e11) t *= 1000;
            if (t > 0 && (now - t) <= LIVE_UNIT_EXPIRY_MS) {
                cleaned[k] = cached[k];
            }
        }
        localStorage.setItem('gp_live_units_cache', JSON.stringify(cleaned));
    }
} catch(e) {}
"""

if "gp_live_units_cache" in content and "Immediately clean up expired/offline units" not in content:
    content = content.replace("window.liveMqttClient = null;", "window.liveMqttClient = null;" + cache_cleanup, 1)

with open("live_tracking.js", "w", encoding="utf-8") as f:
    f.write(content)

print("live_tracking.js successfully updated!")
