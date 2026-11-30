import os
import re

print("Applying advanced features to live_tracking.js and index.html...")

LIVE_TRACKING_PATH = "live_tracking.js"
INDEX_PATH = "index.html"

# 1. Update live_tracking.js
with open(LIVE_TRACKING_PATH, "r", encoding="utf-8") as f:
    lt_content = f.read()

# Add LocalStorage loading for ROUTE_MOBILES_DATA if not already present
top_marker = "window.liveMqttClient = null;"
local_storage_forces_code = """window.liveMqttClient = null;

// Load user-imported custom forces from LocalStorage if available
try {
    const savedForces = localStorage.getItem('POLICE_ELECTION_FORCES_DATA');
    if (savedForces) {
        const parsed = JSON.parse(savedForces);
        if (Array.isArray(parsed) && parsed.length > 0) {
            window.ROUTE_MOBILES_DATA = parsed;
            console.log('[LiveForces] Loaded custom forces from LocalStorage:', parsed.length);
        }
    }
} catch (e) {
    console.warn('[LiveForces] Could not load forces from LocalStorage', e);
}
"""

if "POLICE_ELECTION_FORCES_DATA" not in lt_content:
    lt_content = lt_content.replace(top_marker, local_storage_forces_code, 1)

# Check and update buildLivePartyPopupHtml
# We want to add msgBtn, nearest stations section, and connect line button
old_popup_buttons = """    // Control Room Clear button for single officer
    const clearBtn = '<button type="button" onclick="clearSingleOfficer(\\\'' + key + '\\\')" class="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer" title="కంట్రోల్ రూమ్ నుండి ఈ ట్రాకింగ్‌ను తొలగించండి"><i class="fa-solid fa-trash-can"></i> Clear</button>';"""

new_popup_buttons = """    // Control Room targeted message button for this single officer
    const msgBtn = '<button type="button" onclick="openSelectiveOfficerMessageModal(\\\'' + key + '\\\')" class="px-2.5 py-1 bg-violet-600 hover:bg-violet-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer" title="Send targeted instruction to this officer"><i class="fa-solid fa-paper-plane text-amber-300"></i> Msg</button>';

    // Control Room Clear button for single officer
    const clearBtn = '<button type="button" onclick="clearSingleOfficer(\\\'' + key + '\\\')" class="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer" title="కంట్రోల్ రూమ్ నుండి ఈ ట్రాకింగ్‌ను తొలగించండి"><i class="fa-solid fa-trash-can"></i> Clear</button>';"""

if "openSelectiveOfficerMessageModal(\\'" not in lt_content and old_popup_buttons in lt_content:
    lt_content = lt_content.replace(old_popup_buttons, new_popup_buttons, 1)

# Add msgBtn in popup buttons flex wrap
old_btn_wrap = """                '<div class="flex items-center gap-1.5 pt-1 border-t border-slate-100 flex-wrap">' +
                    callBtn +
                    waBtn +
                    navBtn +
                    clearBtn +
                '</div>' +"""

new_btn_wrap = """                '<div class="flex items-center gap-1.5 pt-1 border-t border-slate-100 flex-wrap">' +
                    callBtn +
                    waBtn +
                    msgBtn +
                    navBtn +
                    clearBtn +
                '</div>' +"""

if "msgBtn +" not in lt_content and old_btn_wrap in lt_content:
    lt_content = lt_content.replace(old_btn_wrap, new_btn_wrap, 1)

# Insert Nearest Polling Stations block in buildLivePartyPopupHtml right before the buttons wrap
old_popup_end = """                '<div class="grid grid-cols-2 gap-1.5 text-[11px] bg-blue-50 p-1.5 rounded border border-blue-200 text-blue-900">' +
                    '<div><strong>Speed:</strong> ' + unit.speedKmh + ' km/h ' + (unit.isMoving ? '🟢 Moving' : '🟠 Stopped') + '</div>' +
                    '<div><strong>GPS Acc:</strong> ±' + Math.round(unit.accuracy) + 'm</div>' +
                    '<div class="col-span-2 text-slate-500 text-[10px]"><strong>Last Update:</strong> ' + timeAgoText + '</div>' +
                '</div>' +"""

new_popup_end = """                '<div class="grid grid-cols-2 gap-1.5 text-[11px] bg-blue-50 p-1.5 rounded border border-blue-200 text-blue-900">' +
                    '<div><strong>Speed:</strong> ' + unit.speedKmh + ' km/h ' + (unit.isMoving ? '🟢 Moving' : '🟠 Stopped') + '</div>' +
                    '<div><strong>GPS Acc:</strong> ±' + Math.round(unit.accuracy) + 'm</div>' +
                    '<div class="col-span-2 text-slate-500 text-[10px]"><strong>Last Update:</strong> ' + timeAgoText + '</div>' +
                '</div>' +
                buildNearestStationsHtmlForOfficer(unit.lat, unit.lng, title, unit.catKey) +"""

if "buildNearestStationsHtmlForOfficer" not in lt_content and old_popup_end in lt_content:
    lt_content = lt_content.replace(old_popup_end, new_popup_end, 1)

# Append comprehensive engine code at the end of live_tracking.js
ADVANCED_ENGINE_JS = """

// =========================================================================================
// ADVANCED SUITE: DISTANCE MEASUREMENT & PROXIMITY, SELECTIVE MESSAGING, DIRECT EXCEL IMPORT
// =========================================================================================

// --- 1. SPATIAL GEOMETRY & PROXIMITY HELPERS ---
function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's mean radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

window.getNearestPollingStationsToPoint = function(lat, lng, limit) {
    limit = limit || 3;
    const stations = (typeof allStations !== 'undefined' && Array.isArray(allStations) && allStations.length > 0)
        ? allStations
        : ((window.INITIAL_STATIONS && Array.isArray(window.INITIAL_STATIONS)) ? window.INITIAL_STATIONS : []);
    if (!stations.length || isNaN(lat) || isNaN(lng)) return [];

    const list = [];
    for (let i = 0; i < stations.length; i++) {
        const s = stations[i];
        const sLat = parseFloat(s.latitude);
        const sLng = parseFloat(s.longitude);
        if (isNaN(sLat) || isNaN(sLng)) continue;
        const dist = calculateHaversineDistanceKm(lat, lng, sLat, sLng);
        list.push({
            station: s,
            distKm: dist,
            lat: sLat,
            lng: sLng
        });
    }
    list.sort(function(a, b) { return a.distKm - b.distKm; });
    return list.slice(0, limit);
};

window.getNearestLiveOfficersToPoint = function(lat, lng, limit) {
    limit = limit || 3;
    const markers = window.livePartyMarkers || {};
    const keys = Object.keys(markers);
    if (!keys.length || isNaN(lat) || isNaN(lng)) return [];

    const list = [];
    keys.forEach(function(k) {
        const u = markers[k];
        if (!u || isNaN(u.lat) || isNaN(u.lng)) return;
        if ((Date.now() - (u.lastUpdated || 0)) > LIVE_UNIT_EXPIRY_MS) return;
        const dist = calculateHaversineDistanceKm(lat, lng, u.lat, u.lng);
        list.push({
            unit: u,
            distKm: dist,
            key: k
        });
    });
    list.sort(function(a, b) { return a.distKm - b.distKm; });
    return list.slice(0, limit);
};

function buildNearestStationsHtmlForOfficer(lat, lng, officerTitle, officerCat) {
    const list = window.getNearestPollingStationsToPoint(lat, lng, 3);
    if (!list.length) return '';

    let html = '<div class="bg-amber-50/80 p-2 rounded border border-amber-200 text-xs space-y-1.5">' +
        '<div class="flex items-center justify-between text-[11px] font-bold text-amber-900 border-b border-amber-200 pb-1">' +
            '<span><i class="fa-solid fa-crosshairs text-amber-700 mr-1"></i> Nearest Polling Stations (Proximity)</span>' +
            '<span class="text-[10px] text-amber-800 font-mono">Distance</span>' +
        '</div>' +
        '<div class="space-y-1">';

    list.forEach(function(item) {
        const st = item.station;
        const cat = (st.categorization || 'NORMAL').trim().toUpperCase();
        let catBadge = 'bg-emerald-100 text-emerald-800 border-emerald-300';
        if (cat === 'SENSITIVE') catBadge = 'bg-amber-100 text-amber-800 border-amber-300';
        else if (cat === 'CRITICAL') catBadge = 'bg-orange-100 text-orange-800 border-orange-300';
        else if (cat.includes('HYPER')) catBadge = 'bg-rose-100 text-rose-800 border-rose-300';

        const escStName = (st.polling_station_location || 'Station').replace(/'/g, "\\\\'");
        const escOfficer = (officerTitle || 'Officer').replace(/'/g, "\\\\'");
        const escStCat = cat.replace(/'/g, "\\\\'");
        const escOffCat = (officerCat || 'POLICE').replace(/'/g, "\\\\'");

        html += '<div class="flex items-center justify-between gap-1 text-[11px] bg-white p-1 rounded border border-amber-100">' +
            '<div class="truncate flex-1">' +
                '<div class="font-bold text-slate-800 truncate" title="' + escStName + '">' + (st.polling_station_location || 'Station') + '</div>' +
                '<div class="text-[9.5px] text-slate-500">' + (st.psname || '') + ' PS • <span class="px-1 py-0.2 rounded font-bold border ' + catBadge + '">' + cat + '</span></div>' +
            '</div>' +
            '<div class="text-right shrink-0">' +
                '<div class="font-mono font-bold text-indigo-700 text-[11px]">' + item.distKm.toFixed(2) + ' KM</div>' +
                '<button type="button" onclick="drawDistanceBetween(' + lat + ', ' + lng + ', \\'' + escOfficer + '\\', ' + item.lat + ', ' + item.lng + ', \\'' + escStName + '\\', \\'' + escOffCat + '\\', \\'' + escStCat + '\\')" class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-900 border border-amber-600 shadow-2xs cursor-pointer flex items-center gap-0.5 mt-0.5" title="Draw line & measure distance on map">' +
                    '<i class="fa-solid fa-ruler-combined text-[9px]"></i> Connect' +
                '</button>' +
            '</div>' +
        '</div>';
    });

    html += '</div></div>';
    return html;
}

// --- 2. INTERACTIVE DISTANCE MEASUREMENT ENGINE ---
window.measureToolState = {
    active: false,
    point1: null,
    polyline: null,
    markerLabel: null
};

window.toggleDistanceMeasurementMode = function(force) {
    const state = window.measureToolState;
    state.active = (typeof force === 'boolean') ? force : !state.active;

    const btn = document.getElementById('btn-measure-tool');
    const txt = document.getElementById('txt-measure-tool');
    const banner = document.getElementById('map-measure-instructions-banner');

    if (state.active) {
        if (btn) {
            btn.classList.add('bg-rose-500', 'text-white', 'border-rose-600', 'animate-pulse');
            btn.classList.remove('bg-amber-500', 'text-slate-900', 'border-amber-600');
        }
        if (txt) txt.innerText = 'Exit Measure';
        if (banner) banner.classList.remove('hidden');
        state.point1 = null;
        setMeasureBannerStep(1);
        attachMapClickMeasure();
    } else {
        if (btn) {
            btn.classList.remove('bg-rose-500', 'text-white', 'border-rose-600', 'animate-pulse');
            btn.classList.add('bg-amber-500', 'text-slate-900', 'border-amber-600');
        }
        if (txt) txt.innerText = 'Measure Distance';
        if (banner) banner.classList.add('hidden');
        state.point1 = null;
        detachMapClickMeasure();
    }
};

function setMeasureBannerStep(step, p1Name) {
    const step1 = document.getElementById('measure-step-1');
    const step2 = document.getElementById('measure-step-2');
    if (step === 1) {
        if (step1) {
            step1.classList.add('bg-amber-100', 'text-amber-900', 'font-black');
            step1.innerHTML = '<i class="fa-solid fa-location-crosshairs text-amber-600 mr-1"></i> 1. Pick Point 1 (Officer or PS)';
        }
        if (step2) {
            step2.classList.remove('bg-amber-100', 'text-amber-900', 'font-black');
            step2.innerHTML = '2. Pick Point 2';
        }
    } else {
        if (step1) {
            step1.classList.remove('bg-amber-100', 'text-amber-900', 'font-black');
            step1.innerHTML = '✓ P1: ' + (p1Name || 'Selected');
        }
        if (step2) {
            step2.classList.add('bg-amber-100', 'text-amber-900', 'font-black');
            step2.innerHTML = '<i class="fa-solid fa-crosshairs text-amber-600 mr-1"></i> 2. Pick Point 2 to Draw Line';
        }
    }
}

window.handleMeasureMapClick = function(e) {
    if (!window.measureToolState.active) return;
    const lat = e.latlng.lat;
    const lng = e.latlng.lng;

    if (!window.measureToolState.point1) {
        window.measureToolState.point1 = {
            lat: lat,
            lng: lng,
            name: 'Map Point (' + lat.toFixed(4) + ', ' + lng.toFixed(4) + ')',
            cat: 'Point 1'
        };
        setMeasureBannerStep(2, 'Map Point');
    } else {
        const p1 = window.measureToolState.point1;
        const p2 = {
            lat: lat,
            lng: lng,
            name: 'Map Point (' + lat.toFixed(4) + ', ' + lng.toFixed(4) + ')',
            cat: 'Point 2'
        };
        window.drawDistanceBetween(p1.lat, p1.lng, p1.name, p2.lat, p2.lng, p2.name, p1.cat, p2.cat);
        window.measureToolState.point1 = null;
        setMeasureBannerStep(1);
    }
};

function attachMapClickMeasure() {
    const m = window.liveMap || window.mainMap;
    if (m) {
        m.off('click', window.handleMeasureMapClick);
        m.on('click', window.handleMeasureMapClick);
    }
}

function detachMapClickMeasure() {
    const m = window.liveMap || window.mainMap;
    if (m) {
        m.off('click', window.handleMeasureMapClick);
    }
}

window.drawDistanceBetween = function(lat1, lng1, name1, lat2, lng2, name2, cat1, cat2) {
    lat1 = parseFloat(lat1);
    lng1 = parseFloat(lng1);
    lat2 = parseFloat(lat2);
    lng2 = parseFloat(lng2);
    if (isNaN(lat1) || isNaN(lng1) || isNaN(lat2) || isNaN(lng2)) return;

    const map = window.liveMap || window.mainMap;
    if (!map) return;

    if (window.measureToolState.polyline) {
        try { map.removeLayer(window.measureToolState.polyline); } catch (e) {}
        window.measureToolState.polyline = null;
    }
    if (window.measureToolState.markerLabel) {
        try { map.removeLayer(window.measureToolState.markerLabel); } catch (e) {}
        window.measureToolState.markerLabel = null;
    }

    const distKm = calculateHaversineDistanceKm(lat1, lng1, lat2, lng2);
    const distKmStr = distKm.toFixed(2);
    const roadDistKmStr = (distKm * 1.32).toFixed(2);
    const etaMins = Math.max(1, Math.round((parseFloat(roadDistKmStr) / 40) * 60));

    window.measureToolState.polyline = L.polyline([[lat1, lng1], [lat2, lng2]], {
        color: '#f59e0b',
        weight: 5,
        dashArray: '10, 10',
        opacity: 0.95
    }).addTo(map);

    const midLat = (lat1 + lat2) / 2;
    const midLng = (lng1 + lng2) / 2;
    const badgeIcon = L.divIcon({
        className: 'map-measure-distance-badge',
        html: '<div style="transform: translate(-50%, -50%);" class="bg-slate-900 text-amber-300 border-2 border-amber-400 font-black text-xs px-2.5 py-1 rounded-full shadow-2xl flex items-center gap-1.5 whitespace-nowrap animate-pulse">' +
              '<i class="fa-solid fa-ruler-combined"></i> <span>' + distKmStr + ' KM (Direct)</span>' +
              '</div>',
        iconSize: [0, 0]
    });
    window.measureToolState.markerLabel = L.marker([midLat, midLng], { icon: badgeIcon }).addTo(map);

    map.fitBounds([[lat1, lng1], [lat2, lng2]], { padding: [60, 60], maxZoom: 15 });

    const card = document.getElementById('map-distance-result-card');
    if (card) {
        card.classList.remove('hidden');

        const elP1 = document.getElementById('dist-card-point1-name');
        if (elP1) elP1.innerText = name1 || 'Point 1';
        const elB1 = document.getElementById('dist-card-point1-badge');
        if (elB1) elB1.innerText = cat1 || 'Location';

        const elP2 = document.getElementById('dist-card-point2-name');
        if (elP2) elP2.innerText = name2 || 'Point 2';
        const elB2 = document.getElementById('dist-card-point2-badge');
        if (elB2) elB2.innerText = cat2 || 'Location';

        const elKm = document.getElementById('dist-card-km-direct');
        if (elKm) elKm.innerText = distKmStr + ' KM';

        const elRoad = document.getElementById('dist-card-km-road');
        if (elRoad) elRoad.innerText = '~' + roadDistKmStr + ' KM';

        const elEta = document.getElementById('dist-card-eta');
        if (elEta) elEta.innerText = '~' + etaMins + ' mins (Vehicle @ 40 km/h)';
    }
};

window.clearDistanceMeasurement = function() {
    const map = window.liveMap || window.mainMap;
    if (map) {
        if (window.measureToolState.polyline) {
            try { map.removeLayer(window.measureToolState.polyline); } catch (e) {}
            window.measureToolState.polyline = null;
        }
        if (window.measureToolState.markerLabel) {
            try { map.removeLayer(window.measureToolState.markerLabel); } catch (e) {}
            window.measureToolState.markerLabel = null;
        }
    }
    const card = document.getElementById('map-distance-result-card');
    if (card) card.classList.add('hidden');
    window.measureToolState.point1 = null;
    setMeasureBannerStep(1);
};


// --- 3. SELECTIVE OFFICER MESSAGING ENGINE ---
window.selectedMessageUnitIds = new Set();
window.currentSelMsgCategory = 'ALL';

window.openSelectiveOfficerMessageModal = function(preselectUnitId) {
    const modal = document.getElementById('selective-officer-message-modal');
    if (!modal) return;
    window.selectedMessageUnitIds.clear();
    if (preselectUnitId) {
        window.selectedMessageUnitIds.add(preselectUnitId);
    }
    const searchInput = document.getElementById('sel-msg-search');
    if (searchInput) searchInput.value = '';
    window.currentSelMsgCategory = 'ALL';
    window.updateSelMsgCategoryPills();
    window.renderSelectiveOfficerList();
    modal.classList.remove('hidden');
};

window.closeSelectiveOfficerMessageModal = function() {
    const modal = document.getElementById('selective-officer-message-modal');
    if (modal) modal.classList.add('hidden');
};

window.setSelMsgCategoryFilter = function(cat) {
    window.currentSelMsgCategory = cat || 'ALL';
    window.updateSelMsgCategoryPills();
    window.renderSelectiveOfficerList();
};

window.updateSelMsgCategoryPills = function() {
    const cats = ['ALL', 'ONLINE', 'RM', 'SF', 'SSF', 'QRT', 'STATIC'];
    cats.forEach(function(c) {
        const btn = document.getElementById('sel-msg-cat-' + c.toLowerCase());
        if (!btn) return;
        if (window.currentSelMsgCategory === c) {
            btn.classList.add('bg-blue-600', 'text-white');
            btn.classList.remove('bg-white', 'text-slate-700');
        } else {
            btn.classList.remove('bg-blue-600', 'text-white');
            btn.classList.add('bg-white', 'text-slate-700');
        }
    });
};

window.toggleSelectAllOfficersForMessage = function(checked) {
    const checkboxes = document.querySelectorAll('.sel-msg-officer-cb');
    checkboxes.forEach(function(cb) {
        cb.checked = checked;
        const uid = cb.getAttribute('data-unit-id');
        if (uid) {
            if (checked) window.selectedMessageUnitIds.add(uid);
            else window.selectedMessageUnitIds.delete(uid);
        }
    });
    window.updateSelectiveMessageTargetsSummary();
};

window.toggleOfficerMessageSelection = function(unitId, isChecked) {
    if (!unitId) return;
    if (isChecked) window.selectedMessageUnitIds.add(unitId);
    else window.selectedMessageUnitIds.delete(unitId);
    window.updateSelectiveMessageTargetsSummary();
};

window.setSelMsgTemplate = function(text) {
    const ta = document.getElementById('sel-msg-text');
    if (ta) {
        ta.value = text;
        ta.focus();
    }
};

window.renderSelectiveOfficerList = function() {
    const listEl = document.getElementById('sel-msg-officers-list');
    if (!listEl) return;

    const q = (document.getElementById('sel-msg-search')?.value || '').toLowerCase().trim();
    const cat = window.currentSelMsgCategory;
    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const liveMarkers = window.livePartyMarkers || {};

    const filtered = allForces.filter(function(u) {
        const uid = u.id || u.unitId || '';
        const cKey = normalizePartyCategoryKey(u.categoryKey || u.category || '');
        const liveUnit = liveMarkers[uid] || liveMarkers[uid.toLowerCase()] || liveMarkers[uid.toUpperCase()];
        const isOnline = !!liveUnit && ((Date.now() - (liveUnit.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS);

        if (cat === 'ONLINE') {
            if (!isOnline) return false;
        } else if (cat !== 'ALL') {
            if (cKey !== cat) return false;
        }

        if (q) {
            const hay = [
                u.unitName,
                u.officer,
                u.phone,
                u.mandal,
                u.route,
                u.category,
                u.hq
            ].filter(Boolean).join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const totalEl = document.getElementById('sel-msg-total-count');
    if (totalEl) totalEl.innerText = filtered.length;

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="p-6 text-center text-slate-400 text-xs font-semibold">నో ఆఫీసర్లు కనుగొనబడలేదు (No officers match criteria).</div>';
        window.updateSelectiveMessageTargetsSummary();
        return;
    }

    let html = '';
    filtered.forEach(function(u) {
        const uid = u.id || u.unitId;
        const isSelected = window.selectedMessageUnitIds.has(uid);
        const cKey = normalizePartyCategoryKey(u.categoryKey || u.category || '');
        const theme = getLivePartyCategoryTheme(cKey);
        const liveUnit = liveMarkers[uid] || liveMarkers[uid.toLowerCase()] || liveMarkers[uid.toUpperCase()];
        const isOnline = !!liveUnit && ((Date.now() - (liveUnit.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS);

        html += '<label class="flex items-center gap-2 p-2 hover:bg-slate-50 transition border-b border-slate-100 cursor-pointer select-none ' + (isSelected ? 'bg-violet-50/70' : '') + '">' +
            '<input type="checkbox" data-unit-id="' + uid + '" class="sel-msg-officer-cb rounded text-violet-600 cursor-pointer w-4 h-4" ' + (isSelected ? 'checked' : '') + ' onchange="window.toggleOfficerMessageSelection(\\'' + uid + '\\', this.checked)">' +
            '<div class="flex-1 min-w-0 text-xs">' +
                '<div class="flex items-center gap-1.5 flex-wrap">' +
                    '<span class="font-bold text-slate-900 truncate">' + (u.unitName || uid) + '</span>' +
                    '<span class="px-1.5 py-0.2 rounded font-bold text-[10px] text-white" style="background:' + theme.color + ';">' + theme.label + '</span>' +
                    (isOnline ? '<span class="px-1.5 py-0.2 rounded font-bold text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block"></span> LIVE</span>' : '<span class="px-1.5 py-0.2 rounded font-semibold text-[10px] bg-slate-100 text-slate-500">Offline</span>') +
                '</div>' +
                '<div class="text-slate-600 text-[11px] truncate">' +
                    '<span class="font-semibold text-slate-800">' + (u.officer || 'Officer') + '</span> ' +
                    (u.phone ? '<span class="text-blue-700 font-mono font-bold">(' + u.phone + ')</span>' : '') +
                    (u.mandal ? ' • ' + u.mandal + ' PS' : '') +
                '</div>' +
            '</div>' +
        '</label>';
    });

    listEl.innerHTML = html;
    window.updateSelectiveMessageTargetsSummary();
};

window.updateSelectiveMessageTargetsSummary = function() {
    const countEl = document.getElementById('sel-msg-selected-count');
    if (countEl) countEl.innerText = window.selectedMessageUnitIds.size;

    const pillsEl = document.getElementById('sel-msg-target-pills');
    if (!pillsEl) return;

    if (window.selectedMessageUnitIds.size === 0) {
        pillsEl.innerHTML = '<span class="text-slate-400 italic">ఎవరూ ఎంపిక కాలేదు (None selected)</span>';
        return;
    }

    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const arr = Array.from(window.selectedMessageUnitIds);
    const maxShow = 6;
    let html = '';

    arr.slice(0, maxShow).forEach(function(uid) {
        const u = allForces.find(function(x) { return (x.id || x.unitId) === uid; });
        const name = u ? (u.unitName || uid) : uid;
        html += '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 text-violet-800 border border-violet-200">' +
            name +
            '<button type="button" onclick="window.toggleOfficerMessageSelection(\\'' + uid + '\\', false); window.renderSelectiveOfficerList();" class="hover:text-rose-600 font-black ml-0.5">×</button>' +
        '</span>';
    });

    if (arr.length > maxShow) {
        html += '<span class="text-[10px] font-bold text-violet-700">+' + (arr.length - maxShow) + ' more</span>';
    }

    pillsEl.innerHTML = html;
};

window.sendSelectiveOfficerMessage = function() {
    if (window.selectedMessageUnitIds.size === 0) {
        alert("దయచేసి సందేశం పంపడానికి కనీసం ఒక ఆఫీసర్‌ను ఎంచుకోండి.\\n(Please select at least one officer).");
        return;
    }

    const textEl = document.getElementById('sel-msg-text');
    const text = (textEl ? textEl.value : '').trim();
    if (!text) {
        alert("దయచేసి సందేశాన్ని (Message) టైప్ చేయండి.\\n(Please type your message).");
        if (textEl) textEl.focus();
        return;
    }

    const isUrgent = !!(document.getElementById('sel-msg-urgent') && document.getElementById('sel-msg-urgent').checked);
    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const unitIds = Array.from(window.selectedMessageUnitIds);
    const phones = [];
    unitIds.forEach(function(uid) {
        const u = allForces.find(function(x) { return (x.id || x.unitId) === uid; });
        if (u && u.phone) {
            const p = String(u.phone).replace(/\\D/g, '').slice(-10);
            if (p && !phones.includes(p)) phones.push(p);
        }
    });

    const replyPacket = {
        type: 'control_reply',
        replyId: 'ctrl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        unitIds: unitIds,
        phones: phones,
        officer: unitIds.length === 1 ? unitIds[0] : (unitIds.length + ' Selected Officers'),
        replyMessage: text,
        sentBy: 'Police Control Room',
        isUrgent: isUrgent,
        timestamp: Date.now()
    };

    const generalTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/control_reply';

    try {
        if (window.liveMqttClient && window.liveMqttClient.connected) {
            window.liveMqttClient.publish(generalTopic, JSON.stringify(replyPacket), { qos: 1 });
            unitIds.forEach(function(uid) {
                const specTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/reply/' + uid;
                window.liveMqttClient.publish(specTopic, JSON.stringify(replyPacket), { qos: 1 });
            });
        }
    } catch (err) {
        console.error('Error publishing selective message:', err);
    }

    if (Array.isArray(window.liveOfficerMessages)) {
        unitIds.forEach(function(uid) {
            const found = window.liveOfficerMessages.find(function(m) {
                return m.unitId === uid || m.officer === uid;
            });
            if (found) {
                if (!found.replies) found.replies = [];
                found.replies.push(replyPacket);
            }
        });
        if (typeof saveOfficerMessagesStorage === 'function') saveOfficerMessagesStorage();
    }

    alert("సందేశం విజయవంతంగా " + unitIds.length + " మంది ఆఫీసర్లకు పంపబడింది!\\n(Message successfully sent to " + unitIds.length + " selected officers).");
    window.closeSelectiveOfficerMessageModal();
    if (textEl) textEl.value = '';
};


// --- 4. DIRECT EXCEL IMPORT & DATASET REFRESH ENGINE ---
window._pendingImportStations = null;
window._pendingImportForces = null;

window.openExcelImportModal = function() {
    const m = document.getElementById('excel-import-modal');
    if (m) m.classList.remove('hidden');
    window.switchExcelImportTab('stations');
};

window.closeExcelImportModal = function() {
    const m = document.getElementById('excel-import-modal');
    if (m) m.classList.add('hidden');
};

window.switchExcelImportTab = function(tab) {
    const btnSt = document.getElementById('tab-btn-imp-stations');
    const btnFo = document.getElementById('tab-btn-imp-forces');
    const contentSt = document.getElementById('tab-content-imp-stations');
    const contentFo = document.getElementById('tab-content-imp-forces');

    if (tab === 'stations') {
        if (btnSt) {
            btnSt.classList.add('border-blue-600', 'text-blue-700', 'bg-blue-50/50');
            btnSt.classList.remove('border-transparent', 'text-slate-600');
        }
        if (btnFo) {
            btnFo.classList.remove('border-rose-600', 'text-rose-700', 'bg-rose-50/50');
            btnFo.classList.add('border-transparent', 'text-slate-600');
        }
        if (contentSt) contentSt.classList.remove('hidden');
        if (contentFo) contentFo.classList.add('hidden');
    } else {
        if (btnFo) {
            btnFo.classList.add('border-rose-600', 'text-rose-700', 'bg-rose-50/50');
            btnFo.classList.remove('border-transparent', 'text-slate-600');
        }
        if (btnSt) {
            btnSt.classList.remove('border-blue-600', 'text-blue-700', 'bg-blue-50/50');
            btnSt.classList.add('border-transparent', 'text-slate-600');
        }
        if (contentFo) contentFo.classList.remove('hidden');
        if (contentSt) contentSt.classList.add('hidden');
    }
};

window.previewStationsExcelFile = function(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            if (typeof XLSX === 'undefined') {
                alert("XLSX లైబ్రరీ అందుబాటులో లేదు. దయచేసి పేజీని రీఫ్రెష్ చేయండి.");
                return;
            }
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });

            let targetSheetName = workbook.SheetNames.find(function(n) {
                const s = n.toLowerCase();
                return s.includes('2nd') || s.includes('phase-2') || s.includes('phase 2') || s.includes('station');
            }) || workbook.SheetNames[0];

            const sheet = workbook.Sheets[targetSheetName];
            const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            if (!rawRows || rawRows.length < 2) {
                alert("ఎంచుకున్న ఎక్సెల్ షీట్ లో డేటా లేదు (Sheet is empty).");
                return;
            }

            // Find header row
            let headerRowIdx = 0;
            for (let i = 0; i < Math.min(5, rawRows.length); i++) {
                const r = rawRows[i];
                if (r && r.some(function(cell) { return String(cell || '').toLowerCase().includes('mandal') || String(cell || '').toLowerCase().includes('polling'); })) {
                    headerRowIdx = i;
                    break;
                }
            }

            const headers = rawRows[headerRowIdx].map(function(h) { return String(h || '').trim().toLowerCase(); });
            const colMap = {};
            headers.forEach(function(h, idx) {
                if (h.includes('mandal')) colMap['mandal'] = idx;
                else if (h.includes('panchyat') || h.includes('panchayat') || h.includes('gp')) colMap['gp'] = idx;
                else if (h.includes('route no') || h.includes('route_no')) colMap['route_no'] = idx;
                else if (h.includes('inchage') || h.includes('incharge') || h.includes('si_mobile')) colMap['incharge'] = idx;
                else if (h.includes('supporting')) colMap['supporting'] = idx;
                else if (h.includes('head quarter') || h.includes('hq')) colMap['hq'] = idx;
                else if (h.includes('striking force') && !h.includes('special')) colMap['sf'] = idx;
                else if (h.includes('special')) colMap['ssf'] = idx;
                else if (h.includes('qrt')) colMap['qrt'] = idx;
                else if (h.includes('ps') || h.includes('police station')) {
                    if (h.includes('distance')) colMap['dist_ps'] = idx;
                    else colMap['psname'] = idx;
                }
                else if (h.includes('location') || h.includes('psl') || h.includes('polling station')) colMap['location'] = idx;
                else if (h.includes('voter')) colMap['voters'] = idx;
                else if (h.includes('blo')) colMap['blo'] = idx;
                else if (h.includes('categorization') || h.includes('sensitive') || h.includes('normal')) colMap['cat'] = idx;
                else if (h.includes('pc')) colMap['pc'] = idx;
                else if (h.includes('hg')) colMap['hg'] = idx;
                else if (h.includes('other')) colMap['others'] = idx;
                else if (h.includes('lat')) colMap['lat'] = idx;
                else if (h.includes('long') || h.includes('lng')) colMap['lng'] = idx;
            });

            const parsedStations = [];
            let cNormal = 0, cSensitive = 0, cCritical = 0, cHyper = 0;

            for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
                const row = rawRows[r];
                if (!row || row.length === 0) continue;
                const mandal = String(row[colMap['mandal']] || '').trim();
                const loc = String(row[colMap['location']] || '').trim();
                if (!mandal && !loc) continue;

                let cat = String(row[colMap['cat']] || 'NORMAL').trim().toUpperCase();
                if (cat.includes('HYPER')) { cat = 'HYPER SENSITIVE'; cHyper++; }
                else if (cat.includes('CRITICAL')) { cat = 'CRITICAL'; cCritical++; }
                else if (cat.includes('SENSITIVE')) { cat = 'SENSITIVE'; cSensitive++; }
                else { cat = 'NORMAL'; cNormal++; }

                const lat = parseFloat(row[colMap['lat']]) || 0;
                const lng = parseFloat(row[colMap['lng']]) || 0;

                parsedStations.push({
                    sno: r,
                    id: r,
                    district: 'Srikakulam',
                    division: 'Tekkali',
                    mandal_zptc_segment: mandal,
                    mptc_segment: String(row[colMap['gp']] || '').trim(),
                    psname: String(row[colMap['psname']] || mandal).trim(),
                    code: String(row[colMap['route_no']] || '').trim(),
                    polling_station_location: loc || (mandal + ' Polling Station'),
                    no_of_polling_stations: '1',
                    no_of_voters: String(row[colMap['voters']] || '0').trim(),
                    name_contact_blo: String(row[colMap['blo']] || '-').trim(),
                    distance_from_ps_kms: String(row[colMap['dist_ps']] || '0').trim(),
                    categorization: cat,
                    route_no: String(row[colMap['route_no']] || '-').trim(),
                    si_asi_hc: String(row[colMap['incharge']] || '-').trim(),
                    pc: String(row[colMap['pc']] || '0').trim(),
                    hg: String(row[colMap['hg']] || '0').trim(),
                    others: String(row[colMap['others']] || '-').trim(),
                    latitude: lat || 18.2949,
                    longitude: lng || 83.8938,
                    si_mobile: String(row[colMap['incharge']] || '').trim(),
                    striking_force: String(row[colMap['sf']] || '').trim(),
                    special_striking_force: String(row[colMap['ssf']] || '').trim(),
                    qrt: String(row[colMap['qrt']] || '').trim()
                });
            }

            window._pendingImportStations = parsedStations;

            const prevBox = document.getElementById('preview-imp-stations');
            if (prevBox) prevBox.classList.remove('hidden');

            const lblName = document.getElementById('lbl-stations-file-name');
            if (lblName) lblName.innerText = file.name;
            const lblSize = document.getElementById('lbl-stations-file-size');
            if (lblSize) lblSize.innerText = Math.round(file.size / 1024) + ' KB';
            const lblCount = document.getElementById('lbl-stations-count');
            if (lblCount) lblCount.innerText = parsedStations.length + ' Stations Loaded';

            const elNorm = document.getElementById('prev-st-normal');
            if (elNorm) elNorm.innerText = cNormal;
            const elSens = document.getElementById('prev-st-sensitive');
            if (elSens) elSens.innerText = cSensitive;
            const elCrit = document.getElementById('prev-st-critical');
            if (elCrit) elCrit.innerText = cCritical;
            const elHyp = document.getElementById('prev-st-hyper');
            if (elHyp) elHyp.innerText = cHyper;

        } catch (err) {
            console.error('Error previewing stations excel:', err);
            alert("ఎక్సెల్ ఫైల్ ప్రాసెస్ చేయడంలో లోపం: " + err.message);
        }
    };
    reader.readAsArrayBuffer(file);
};

window.confirmImportStationsData = function() {
    if (!window._pendingImportStations || window._pendingImportStations.length === 0) {
        alert("దయచేసి మొదట సరైన ఎక్సెల్ ఫైల్‌ను ఎంచుకోండి.");
        return;
    }
    try {
        if (typeof allStations !== 'undefined') {
            allStations = window._pendingImportStations;
        }
        localStorage.setItem('POLICE_ELECTION_STATIONS_DATA', JSON.stringify(window._pendingImportStations));
        localStorage.setItem('POLICE_ELECTION_DATASET_VERSION', 'custom_imported_' + Date.now());

        if (typeof renderDashboard === 'function') renderDashboard();
        if (typeof renderTable === 'function') renderTable();
        if (typeof populateDropdowns === 'function') populateDropdowns();
        if (typeof renderMainMap === 'function') renderMainMap();
        if (typeof renderLiveRouteMap === 'function') renderLiveRouteMap();

        alert("పోలింగ్ స్టేషన్ల డేటా విజయవంతంగా అప్‌డేట్ చేయబడింది (" + window._pendingImportStations.length + " స్టేషన్లు)!");
        window.closeExcelImportModal();
    } catch (err) {
        console.error('Error confirming stations import:', err);
        alert("డేటా సేవ్ చేయడంలో లోపం: " + err.message);
    }
};

window.previewForcesExcelFile = function(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            if (typeof XLSX === 'undefined') {
                alert("XLSX లైబ్రరీ అందుబాటులో లేదు. దయచేసి పేజీని రీఫ్రెష్ చేయండి.");
                return;
            }
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });

            const parsedForces = [];
            let cRm = 0, cSf = 0, cSsf = 0, cQrt = 0, cReserve = 0, cStatic = 0;

            workbook.SheetNames.forEach(function(sheetName) {
                const sNameLower = sheetName.toLowerCase();
                if (sNameLower.includes('instruction')) return;

                let category = 'Route Mobiles';
                let categoryKey = 'RM';

                if (sNameLower.includes('special')) {
                    category = 'Special Striking Forces';
                    categoryKey = 'SSF';
                } else if (sNameLower.includes('striking')) {
                    category = 'Striking Forces';
                    categoryKey = 'SF';
                } else if (sNameLower.includes('qrt')) {
                    category = 'Quick Response Teams (QRT)';
                    categoryKey = 'QRT';
                } else if (sNameLower.includes('reserve')) {
                    category = 'Reserve Parties';
                    categoryKey = 'RESERVE';
                } else if (sNameLower.includes('statck') || sNameLower.includes('static')) {
                    category = 'Static Parties';
                    categoryKey = 'STATIC';
                }

                const sheet = workbook.Sheets[sheetName];
                const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
                if (!rawRows || rawRows.length < 2) return;

                let headerIdx = 0;
                for (let i = 0; i < Math.min(5, rawRows.length); i++) {
                    const r = rawRows[i];
                    if (r && r.some(function(cell) { return String(cell || '').toLowerCase().includes('mandal') || String(cell || '').toLowerCase().includes('in-charge') || String(cell || '').toLowerCase().includes('incharge') || String(cell || '').toLowerCase().includes('route'); })) {
                        headerIdx = i;
                        break;
                    }
                }

                const headers = rawRows[headerIdx].map(function(h) { return String(h || '').trim().toLowerCase(); });
                const colMap = {};
                headers.forEach(function(h, idx) {
                    if (h.includes('mandal')) colMap['mandal'] = idx;
                    else if (h.includes('route') && !h.includes('incharge')) colMap['route'] = idx;
                    else if (h.includes('incharge') || h.includes('in-charge') || h.includes('officer') || h.includes('sub-inspector')) colMap['officer'] = idx;
                    else if (h.includes('supporting')) colMap['supporting'] = idx;
                    else if (h.includes('head quarter') || h.includes('hq') || h.includes('location')) colMap['hq'] = idx;
                    else if (h.includes('mobile') || h.includes('phone') || h.includes('contact')) colMap['phone'] = idx;
                    else if (h.includes('panchayat') || h.includes('gp')) colMap['gp'] = idx;
                });

                for (let r = headerIdx + 1; r < rawRows.length; r++) {
                    const row = rawRows[r];
                    if (!row || row.length === 0) continue;

                    const mandal = String(row[colMap['mandal']] || '').trim();
                    const officer = String(row[colMap['officer']] || '').trim();
                    let phone = String(row[colMap['phone']] || '').replace(/\\D/g, '').slice(-10);

                    if (!phone && officer) {
                        const m = officer.match(/\\b([6-9]\\d{9})\\b/);
                        if (m) phone = m[1];
                    }

                    if (!mandal && !officer && !phone) continue;

                    let routeName = String(row[colMap['route']] || '').trim();
                    if (!routeName) {
                        if (categoryKey === 'SF') routeName = 'SF-' + (cSf + 1);
                        else if (categoryKey === 'SSF') routeName = 'SSF-' + (cSsf + 1);
                        else if (categoryKey === 'QRT') routeName = 'QRT-' + (cQrt + 1);
                        else if (categoryKey === 'RESERVE') routeName = 'Reserve-' + (cReserve + 1);
                        else if (categoryKey === 'STATIC') routeName = 'Static-' + (cStatic + 1);
                        else routeName = 'Route-' + (cRm + 1);
                    }

                    const hq = String(row[colMap['hq']] || '').trim();
                    const supporting = String(row[colMap['supporting']] || '').trim();

                    const unitId = categoryKey + '_' + (mandal || 'Force').replace(/\\s+/g, '_') + '_' + (routeName || 'Unit').replace(/\\s+/g, '_') + '_' + (parsedForces.length + 1);

                    parsedForces.push({
                        id: unitId,
                        category: category,
                        categoryKey: categoryKey,
                        mandal: mandal,
                        route: routeName,
                        unitName: routeName + (hq ? ' (' + hq + ')' : ''),
                        hq: hq,
                        officer: officer,
                        phone: phone,
                        supporting: supporting,
                        pollingStations: 'Head Quarter: ' + (hq || mandal)
                    });

                    if (categoryKey === 'RM') cRm++;
                    else if (categoryKey === 'SF') cSf++;
                    else if (categoryKey === 'SSF') cSsf++;
                    else if (categoryKey === 'QRT') cQrt++;
                    else if (categoryKey === 'RESERVE') cReserve++;
                    else if (categoryKey === 'STATIC') cStatic++;
                }
            });

            window._pendingImportForces = parsedForces;

            const prevBox = document.getElementById('preview-imp-forces');
            if (prevBox) prevBox.classList.remove('hidden');

            const lblName = document.getElementById('lbl-forces-file-name');
            if (lblName) lblName.innerText = file.name;
            const lblSize = document.getElementById('lbl-forces-file-size');
            if (lblSize) lblSize.innerText = Math.round(file.size / 1024) + ' KB';
            const lblCount = document.getElementById('lbl-forces-count');
            if (lblCount) lblCount.innerText = parsedForces.length + ' Force Units Found';

            const elRm = document.getElementById('prev-force-rm');
            if (elRm) elRm.innerText = cRm;
            const elSf = document.getElementById('prev-force-sf');
            if (elSf) elSf.innerText = cSf;
            const elSsf = document.getElementById('prev-force-ssf');
            if (elSsf) elSsf.innerText = cSsf;
            const elQrt = document.getElementById('prev-force-qrt');
            if (elQrt) elQrt.innerText = cQrt;
            const elRes = document.getElementById('prev-force-reserve');
            if (elRes) elRes.innerText = cReserve;
            const elStat = document.getElementById('prev-force-static');
            if (elStat) elStat.innerText = cStatic;

        } catch (err) {
            console.error('Error previewing forces excel:', err);
            alert("ఫోర్సెస్ ఎక్సెల్ ఫైల్ ప్రాసెస్ చేయడంలో లోపం: " + err.message);
        }
    };
    reader.readAsArrayBuffer(file);
};

window.confirmImportForcesData = function() {
    if (!window._pendingImportForces || window._pendingImportForces.length === 0) {
        alert("దయచేసి మొదట సరైన ఫోర్సెస్ ఎక్సెల్ ఫైల్‌ను ఎంచుకోండి.");
        return;
    }
    try {
        window.ROUTE_MOBILES_DATA = window._pendingImportForces;
        localStorage.setItem('POLICE_ELECTION_FORCES_DATA', JSON.stringify(window._pendingImportForces));

        if (typeof window.updateLivePartyPillsCount === 'function') {
            window.updateLivePartyPillsCount();
        }
        if (typeof syncLivePartyCheckboxInputs === 'function') {
            syncLivePartyCheckboxInputs();
        }

        alert("లైవ్ పోలీస్ ఫోర్సెస్ డేటా విజయవంతంగా అప్‌డేట్ చేయబడింది (" + window._pendingImportForces.length + " ఫోర్స్ యూనిట్లు)!");
        window.closeExcelImportModal();
    } catch (err) {
        console.error('Error confirming forces import:', err);
        alert("ఫోర్సెస్ డేటా సేవ్ చేయడంలో లోపం: " + err.message);
    }
};

window.resetToOfficialDefaultDatasets = function() {
    if (!confirm("మీరు నిజంగా అఫీషియల్ ఫేజ్-2 డీఫాల్ట్ డేటాకు తిరిగి వెళ్లాలనుకుంటున్నారా?\\n(Are you sure you want to revert to official default datasets?)")) {
        return;
    }
    localStorage.removeItem('POLICE_ELECTION_STATIONS_DATA');
    localStorage.removeItem('POLICE_ELECTION_FORCES_DATA');
    localStorage.removeItem('POLICE_ELECTION_DATASET_VERSION');
    alert("అఫీషియల్ డిఫాల్ట్ డేటా పునరుద్ధరించబడింది. పేజీ ఇప్పుడు రీలోడ్ అవుతుంది.");
    window.location.reload();
};
"""

lt_content += ADVANCED_ENGINE_JS

with open(LIVE_TRACKING_PATH, "w", encoding="utf-8") as f:
    f.write(lt_content)

print(f"Updated {LIVE_TRACKING_PATH} successfully!")

# 2. Update index.html: Nearest Live Officers in buildStationPopupHtml
with open(INDEX_PATH, "r", encoding="utf-8") as f:
    idx_content = f.read()

# Update buildStationPopupHtml to show nearest live police officers
target_st_popup = """                    <!-- Details Toolbar with count & Hide/Show button -->"""

nearest_officers_block = """                    <!-- Nearest Live Police Forces Proximity & Connect Line -->
                    ${(function() {
                        if (typeof getNearestLiveOfficersToPoint !== 'function' || isNaN(lat) || isNaN(lng)) return '';
                        const nearestOfficers = getNearestLiveOfficersToPoint(lat, lng, 3);
                        if (!nearestOfficers.length) return '';
                        const stName = (station.polling_station_location || 'Station').replace(/'/g, "\\\\'");
                        const stCat = (station.categorization || 'NORMAL').replace(/'/g, "\\\\'");
                        return `
                        <div class="bg-indigo-50/80 border border-indigo-200 rounded p-2 mb-2 text-xs shadow-xs">
                            <div class="flex items-center justify-between text-[10px] font-bold text-indigo-900 border-b border-indigo-200 pb-1 mb-1">
                                <span><i class="fa-solid fa-shield-halved text-indigo-600 mr-1"></i> NEAREST LIVE POLICE FORCES</span>
                                <span class="text-emerald-700 font-bold"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block mr-1"></span>ONLINE</span>
                            </div>
                            <div class="space-y-1">
                                ${nearestOfficers.map(item => {
                                    const u = item.unit;
                                    const uTitle = (u.unitName || item.key || 'Police Force').replace(/'/g, "\\\\'");
                                    const uCat = (u.catKey || 'POLICE').replace(/'/g, "\\\\'");
                                    return `
                                    <div class="flex items-center justify-between gap-1 text-[11px] bg-white p-1.5 rounded border border-indigo-100">
                                        <div class="truncate flex-1">
                                            <div class="font-bold text-slate-900 truncate">${u.unitName || item.key}</div>
                                            <div class="text-[9.5px] text-slate-600">${u.officer || u.mandal || ''} ${u.phone ? `(${u.phone})` : ''}</div>
                                        </div>
                                        <div class="text-right shrink-0">
                                            <div class="font-mono font-bold text-purple-700 text-[11px]">${item.distKm.toFixed(2)} KM</div>
                                            <button type="button" onclick="drawDistanceBetween(${lat}, ${lng}, '${stName}', ${u.lat}, ${u.lng}, '${uTitle}', '${stCat}', '${uCat}')" class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-900 border border-amber-600 shadow-2xs cursor-pointer flex items-center gap-0.5 mt-0.5" title="Draw line & measure distance">
                                                <i class="fa-solid fa-ruler-combined text-[9px]"></i> Connect
                                            </button>
                                        </div>
                                    </div>`;
                                }).join('')}
                            </div>
                        </div>`;
                    })()}
                    <!-- Details Toolbar with count & Hide/Show button -->"""

if "NEAREST LIVE POLICE FORCES" not in idx_content and target_st_popup in idx_content:
    idx_content = idx_content.replace(target_st_popup, nearest_officers_block, 1)

# Bump cache-busters in index.html
idx_content = idx_content.replace("live_tracking.js?v=20261129_p2_v23", "live_tracking.js?v=20261130_p2_v24")
idx_content = idx_content.replace("route_mobiles_data.js?v=20261129_p2_v23", "route_mobiles_data.js?v=20261130_p2_v24")

with open(INDEX_PATH, "w", encoding="utf-8") as f:
    f.write(idx_content)

print(f"Updated {INDEX_PATH} successfully!")
