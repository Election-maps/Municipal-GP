import re

print("Fixing element IDs and MQTT parser resilience in live_tracking.js...")

with open("live_tracking.js", "r", encoding="utf-8") as f:
    content = f.read()

# 1. Resilient MQTT JSON parse around line 475
old_mqtt_parse = """        window.liveMqttClient.on('message', function(topic, message) {
            try {
                const str = message.toString().trim();
                if (!str) return;
                const payload = JSON.parse(str);"""

new_mqtt_parse = """        window.liveMqttClient.on('message', function(topic, message) {
            try {
                const str = message.toString().trim();
                if (!str) return;
                let payload;
                try {
                    payload = JSON.parse(str);
                } catch (parseErr) {
                    try {
                        const sanitized = str.replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, function(ch) {
                            if (ch === '\\n') return '\\\\n';
                            if (ch === '\\r') return '\\\\r';
                            if (ch === '\\t') return '\\\\t';
                            return ' ';
                        });
                        payload = JSON.parse(sanitized);
                    } catch (e2) {
                        return;
                    }
                }"""

if old_mqtt_parse in content:
    content = content.replace(old_mqtt_parse, new_mqtt_parse, 1)

# 2. Fix Excel Import Tab pane switching in switchExcelImportTab
old_switch_tab = """window.switchExcelImportTab = function(tab) {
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
};"""

new_switch_tab = """window.switchExcelImportTab = function(tab) {
    const btnSt = document.getElementById('tab-btn-imp-stations');
    const btnFo = document.getElementById('tab-btn-imp-forces');
    const paneSt = document.getElementById('tab-pane-imp-stations') || document.getElementById('tab-content-imp-stations');
    const paneFo = document.getElementById('tab-pane-imp-forces') || document.getElementById('tab-content-imp-forces');

    if (tab === 'stations') {
        if (btnSt) {
            btnSt.className = "flex-1 py-2 px-3 text-xs font-bold border-b-2 border-blue-600 text-blue-700 bg-blue-50/50 flex items-center justify-center gap-1.5 transition cursor-pointer";
        }
        if (btnFo) {
            btnFo.className = "flex-1 py-2 px-3 text-xs font-bold border-b-2 border-transparent text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 transition cursor-pointer";
        }
        if (paneSt) paneSt.classList.remove('hidden');
        if (paneFo) paneFo.classList.add('hidden');
    } else {
        if (btnFo) {
            btnFo.className = "flex-1 py-2 px-3 text-xs font-bold border-b-2 border-rose-600 text-rose-700 bg-rose-50/50 flex items-center justify-center gap-1.5 transition cursor-pointer";
        }
        if (btnSt) {
            btnSt.className = "flex-1 py-2 px-3 text-xs font-bold border-b-2 border-transparent text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 transition cursor-pointer";
        }
        if (paneFo) paneFo.classList.remove('hidden');
        if (paneSt) paneSt.classList.add('hidden');
    }
};"""

if old_switch_tab in content:
    content = content.replace(old_switch_tab, new_switch_tab, 1)

# 3. Fix Selective Officer Messaging Element IDs and Styling
old_sel_msg_block = """window.updateSelMsgCategoryPills = function() {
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
};"""

new_sel_msg_block = """window.updateSelMsgCategoryPills = function() {
    const cats = ['ALL', 'ONLINE', 'RM', 'SF', 'SSF', 'QRT', 'STATIC'];
    cats.forEach(function(c) {
        const btn = document.getElementById('sel-pill-cat-' + c.toLowerCase()) || document.getElementById('sel-msg-cat-' + c.toLowerCase());
        if (!btn) return;
        if (window.currentSelMsgCategory === c) {
            btn.className = "px-2 py-0.5 rounded-md font-bold bg-violet-600 text-white shadow-xs cursor-pointer";
        } else {
            btn.className = "px-2 py-0.5 rounded-md font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer";
        }
    });
};"""

if old_sel_msg_block in content:
    content = content.replace(old_sel_msg_block, new_sel_msg_block, 1)

# 4. Fix renderSelectiveOfficerList and updateSelectiveMessageTargetsSummary and sendSelectiveOfficerMessage
old_render_list = """window.renderSelectiveOfficerList = function() {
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
};"""

new_render_list = """window.renderSelectiveOfficerList = function() {
    const listEl = document.getElementById('sel-msg-officer-list') || document.getElementById('sel-msg-officers-list');
    if (!listEl) return;

    const q = (document.getElementById('sel-msg-search')?.value || '').toLowerCase().trim();
    const cat = window.currentSelMsgCategory || 'ALL';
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

    const totalEl = document.getElementById('sel-msg-visible-count') || document.getElementById('sel-msg-total-count');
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

        html += '<label class="flex items-center gap-2 p-2 hover:bg-slate-50 transition border-b border-slate-100 rounded-lg cursor-pointer select-none ' + (isSelected ? 'bg-violet-50/70' : '') + '">' +
            '<input type="checkbox" data-unit-id="' + uid + '" class="sel-msg-officer-cb rounded text-violet-600 cursor-pointer w-4 h-4 shrink-0" ' + (isSelected ? 'checked' : '') + ' onchange="window.toggleOfficerMessageSelection(\\'' + uid + '\\', this.checked)">' +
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
};"""

if old_render_list in content:
    content = content.replace(old_render_list, new_render_list, 1)

old_update_summary = """window.updateSelectiveMessageTargetsSummary = function() {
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
};"""

new_update_summary = """window.updateSelectiveMessageTargetsSummary = function() {
    const countEl = document.getElementById('sel-msg-selected-count');
    if (countEl) countEl.innerText = window.selectedMessageUnitIds.size;

    const badgeEl = document.getElementById('sel-msg-recipients-badge');
    if (badgeEl) badgeEl.innerText = window.selectedMessageUnitIds.size + ' Selected';

    const pillsEl = document.getElementById('sel-msg-recipients-preview') || document.getElementById('sel-msg-target-pills');
    if (!pillsEl) return;

    if (window.selectedMessageUnitIds.size === 0) {
        pillsEl.innerHTML = '<span class="text-slate-400 italic">ఎవరూ ఎంపిక కాలేదు (None selected)</span>';
        return;
    }

    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const arr = Array.from(window.selectedMessageUnitIds);
    const maxShow = 6;
    let html = '<div class="flex items-center gap-1 flex-wrap">';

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
    html += '</div>';

    pillsEl.innerHTML = html;
};"""

if old_update_summary in content:
    content = content.replace(old_update_summary, new_update_summary, 1)

# Also fix setSelMsgTemplate and sendSelectiveOfficerMessage to read sel-msg-textarea
old_template_fn = """window.setSelMsgTemplate = function(text) {
    const ta = document.getElementById('sel-msg-text');
    if (ta) {
        ta.value = text;
        ta.focus();
    }
};"""

new_template_fn = """window.setSelMsgTemplate = function(text) {
    const ta = document.getElementById('sel-msg-textarea') || document.getElementById('sel-msg-text');
    if (ta) {
        ta.value = text;
        ta.focus();
    }
};"""

if old_template_fn in content:
    content = content.replace(old_template_fn, new_template_fn, 1)

old_send_fn = """    const textEl = document.getElementById('sel-msg-text');"""
new_send_fn = """    const textEl = document.getElementById('sel-msg-textarea') || document.getElementById('sel-msg-text');"""

if old_send_fn in content:
    content = content.replace(old_send_fn, new_send_fn, 1)

with open("live_tracking.js", "w", encoding="utf-8") as f:
    f.write(content)

print("live_tracking.js updated successfully!")
