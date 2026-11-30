import re

print("Synchronizing Active Live Locations count between Link (live_tracking.js/index.html) and APK (officer.html)...")

# 1. Update live_tracking.js: Include STATIC in official forces and active counting
with open("live_tracking.js", "r", encoding="utf-8") as f:
    lt_content = f.read()

# getOfficialMobileUnitIds: include STATIC
old_forces_list = "if (['RM', 'SF', 'SSF', 'QRT', 'RESERVE'].includes(cat) && u.id) {"
new_forces_list = "if (['RM', 'SF', 'SSF', 'QRT', 'RESERVE', 'STATIC'].includes(cat) && u.id) {"

if old_forces_list in lt_content:
    lt_content = lt_content.replace(old_forces_list, new_forces_list, 1)

# updateLivePartyPillsCount: include staticCount in total
old_pills_total = """    // Total strictly counts Routes, SF, SSF, QRT, Reserve combined = 157
    const total = rm + sf + ssf + qrt + reserve;"""

new_pills_total = """    // Total counts all 6 forces categories (RM, SF, SSF, QRT, Reserve, Static) = 219
    const total = rm + sf + ssf + qrt + reserve + staticCount;"""

if old_pills_total in lt_content:
    lt_content = lt_content.replace(old_pills_total, new_pills_total, 1)

with open("live_tracking.js", "w", encoding="utf-8") as f:
    f.write(lt_content)

print("Updated live_tracking.js successfully!")

# 2. Update index.html: header active total to 219
with open("index.html", "r", encoding="utf-8") as f:
    idx_content = f.read()

idx_content = idx_content.replace('<span id="live-forces-active-total">191</span>', '<span id="live-forces-active-total">219</span>')
idx_content = idx_content.replace('live_tracking.js?v=20261130_p2_v25', 'live_tracking.js?v=20261130_p2_v26')
idx_content = idx_content.replace('route_mobiles_data.js?v=20261130_p2_v24', 'route_mobiles_data.js?v=20261130_p2_v26')

with open("index.html", "w", encoding="utf-8") as f:
    f.write(idx_content)

print("Updated index.html successfully!")

# 3. Update officer.html: Expiry window, packet filter, cleanup timer, and active counting logic
with open("officer.html", "r", encoding="utf-8") as f:
    off_content = f.read()

# Add LIVE_UNIT_EXPIRY_MS definition in officer.html if not present
sdpo_sub_def = "let sdpoSubordinateMarkers = {}; // key: unitKey -> { marker, lastUpdated, data }"
sdpo_sub_new = """let sdpoSubordinateMarkers = {}; // key: unitKey -> { marker, lastUpdated, data }
  const LIVE_UNIT_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes active threshold - strictly identical to Link / Control Room"""

if sdpo_sub_def in off_content:
    off_content = off_content.replace(sdpo_sub_def, sdpo_sub_new, 1)

# In handleSdpoSubordinateLocationUpdate: reject stale/offline packets older than LIVE_UNIT_EXPIRY_MS
old_sdpo_update_head = """    // STRICT PHASE-2 FILTER: Resolve official unit metadata (strictly 2. Force - GP Election Phase-2-2026 on 28-11-2026)
    const resolvedUnit = getPartyUnitMeta(rawKey, payload.phone);
    if (!resolvedUnit || !resolvedUnit.id) {
      if (sdpoSubordinateMarkers[rawKey]) {
        try { officerMap.removeLayer(sdpoSubordinateMarkers[rawKey].marker); } catch (e) {}
        delete sdpoSubordinateMarkers[rawKey];
      }
      return;
    }
    const unitKey = resolvedUnit.id;"""

new_sdpo_update_head = """    // STRICT PHASE-2 FILTER: Resolve official unit metadata (strictly 2. Force - GP Election Phase-2-2026 on 28-11-2026)
    const resolvedUnit = getPartyUnitMeta(rawKey, payload.phone);
    if (!resolvedUnit || !resolvedUnit.id) {
      if (sdpoSubordinateMarkers[rawKey]) {
        try { officerMap.removeLayer(sdpoSubordinateMarkers[rawKey].marker); } catch (e) {}
        delete sdpoSubordinateMarkers[rawKey];
      }
      return;
    }
    const unitKey = resolvedUnit.id;

    // STRICT 10-MINUTE FRESHNESS CHECK: Discard stale/offline packets (strictly identical to Link)
    const now = Date.now();
    let pktTime = Number(payload.lastUpdated || payload.timestamp || now);
    if (pktTime > 0 && pktTime < 1e11) pktTime *= 1000;
    if (pktTime > 0 && (now - pktTime) > LIVE_UNIT_EXPIRY_MS) {
      if (sdpoSubordinateMarkers[unitKey]) {
        try { officerMap.removeLayer(sdpoSubordinateMarkers[unitKey].marker); } catch (e) {}
        delete sdpoSubordinateMarkers[unitKey];
        updateSdpoActiveOfficerCountUI();
      }
      return;
    }"""

if old_sdpo_update_head in off_content:
    off_content = off_content.replace(old_sdpo_update_head, new_sdpo_update_head, 1)

# In restoreLiveUnitsFromCache in officer.html: change 24 hours to LIVE_UNIT_EXPIRY_MS
old_restore_cache = """      const LIVE_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours matches duty cycle
      for (const k in cached) {
        const u = cached[k];
        let lastTime = Number(u.lastUpdated || u.timestamp || 0);
        if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
        if (lastTime > 0 && (now - lastTime) > LIVE_EXPIRY_MS) continue;
        handleSdpoSubordinateLocationUpdate(u, false);
      }"""

new_restore_cache = """      const LIVE_EXPIRY_MS = LIVE_UNIT_EXPIRY_MS; // 10 minutes strictly matches Link / Dashboard
      for (const k in cached) {
        const u = cached[k];
        let lastTime = Number(u.lastUpdated || u.timestamp || 0);
        if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
        if (lastTime <= 0 || (now - lastTime) > LIVE_EXPIRY_MS) continue;
        handleSdpoSubordinateLocationUpdate(u, false);
      }"""

if old_restore_cache in off_content:
    off_content = off_content.replace(old_restore_cache, new_restore_cache, 1)

# In officer.html background cleanup timer: change 2 hours to LIVE_UNIT_EXPIRY_MS and run every 5s
old_clean_timer = """  // Cleanup stale markers older than 2 hours
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const key in sdpoSubordinateMarkers) {
      if (now - sdpoSubordinateMarkers[key].lastUpdated > 2 * 60 * 60 * 1000) {
        try { officerMap.removeLayer(sdpoSubordinateMarkers[key].marker); } catch (e) {}
        delete sdpoSubordinateMarkers[key];
        changed = true;
      }
    }
    if (changed) {
      updateSdpoActiveOfficerCountUI();
      saveLiveUnitsToCache();
    }
  }, 30000);"""

new_clean_timer = """  // Cleanup stale markers older than 10 minutes (strictly synchronized with Link)
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const key in sdpoSubordinateMarkers) {
      const item = sdpoSubordinateMarkers[key];
      let lastTime = Number(item.lastUpdated || (item.data && (item.data.lastUpdated || item.data.timestamp)) || 0);
      if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
      if (lastTime <= 0 || (now - lastTime) > LIVE_UNIT_EXPIRY_MS) {
        try { officerMap.removeLayer(item.marker); } catch (e) {}
        delete sdpoSubordinateMarkers[key];
        changed = true;
      }
    }
    if (changed) {
      updateSdpoActiveOfficerCountUI();
      saveLiveUnitsToCache();
    }
  }, 5000);"""

if old_clean_timer in off_content:
    off_content = off_content.replace(old_clean_timer, new_clean_timer, 1)

# In updateSdpoActiveOfficerCountUI in officer.html: count only units <= LIVE_UNIT_EXPIRY_MS and include self if tracking
old_count_loop = """    let count = 0;
    const catCounts = { 'RM': 0, 'SF': 0, 'SSF': 0, 'QRT': 0, 'RESERVE': 0, 'STATIC': 0 };
    for (const key in sdpoSubordinateMarkers) {
      const item = sdpoSubordinateMarkers[key];
      const rawCat = item.catKey || (item.data && (item.data.categoryKey || item.data.catKey || item.data.category)) || 'RM';
      const catKey = normalizePartyCategoryKey(rawCat);
      if (catCounts[catKey] !== undefined) catCounts[catKey]++;
      if (shouldShowSdpoPartyUnit(catKey)) count++;
    }"""

new_count_loop = """    let count = 0;
    const catCounts = { 'RM': 0, 'SF': 0, 'SSF': 0, 'QRT': 0, 'RESERVE': 0, 'STATIC': 0 };
    const now = Date.now();
    for (const key in sdpoSubordinateMarkers) {
      const item = sdpoSubordinateMarkers[key];
      let lastTime = Number(item.lastUpdated || (item.data && (item.data.lastUpdated || item.data.timestamp)) || 0);
      if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
      if (lastTime <= 0 || (now - lastTime) > LIVE_UNIT_EXPIRY_MS) continue;

      const rawCat = item.catKey || (item.data && (item.data.categoryKey || item.data.catKey || item.data.category)) || 'RM';
      const catKey = normalizePartyCategoryKey(rawCat);
      if (catCounts[catKey] !== undefined) catCounts[catKey]++;
      if (shouldShowSdpoPartyUnit(catKey)) count++;
    }

    // Include self in active count if actively tracking
    if (isTracking && currentSelectedUnit) {
      const myCat = normalizePartyCategoryKey(currentSelectedUnit.categoryKey || currentSelectedUnit.category || 'RM');
      if (catCounts[myCat] !== undefined) catCounts[myCat]++;
      if (shouldShowSdpoPartyUnit(myCat)) count++;
    }"""

if old_count_loop in off_content:
    off_content = off_content.replace(old_count_loop, new_count_loop, 1)

# In officer.html, bump route_mobiles_data cache-buster
off_content = off_content.replace('route_mobiles_data.js?v=20261129_p2_v23', 'route_mobiles_data.js?v=20261130_p2_v26')

with open("officer.html", "w", encoding="utf-8") as f:
    f.write(off_content)

print("Updated officer.html successfully!")
