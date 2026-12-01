/**
 * Live Forces Real-time Tracking (Routes, SF, SSF, QRTs, Reserve Parties)
 * Exclusively active on "Live Route Map" tab (liveMap)
 * Srikakulam District Police
 */

window.livePartyMarkers = {};
window.livePartyMarkersGroup = null;
window.currentLivePartyCategory = 'ALL';
window.selectedLiveCategories = {
    'RM': true,
    'SF': true,
    'SSF': true,
    'QRT': true,
    'RESERVE': true,
    'STATIC': true
};
window.liveMqttClient = null;
const LIVE_MQTT_BROKER = 'wss://broker.emqx.io:8084/mqtt';
const LIVE_ROOM_CODE = 'SrikakulamPolice';
const liveUserId = 'control_room_gp_' + Math.random().toString(36).substring(2, 9);
const LIVE_UNIT_EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours active threshold - keeps duty officers steadily visible on map (excludes yesterday/offline units)
const FORCES_DATASET_VERSION = '2026-12-01_p3_v31_197units';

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

// Load user-imported custom forces from LocalStorage ONLY if imported for current dataset version
try {
    const savedVer = localStorage.getItem('POLICE_ELECTION_FORCES_VERSION');
    if (savedVer && savedVer.startsWith('custom_imported_' + FORCES_DATASET_VERSION)) {
        const savedForces = localStorage.getItem('POLICE_ELECTION_FORCES_DATA');
        if (savedForces) {
            const parsed = JSON.parse(savedForces);
            if (Array.isArray(parsed) && parsed.length > 0) {
                window.ROUTE_MOBILES_DATA = parsed;
                console.log('[LiveForces] Loaded custom forces from LocalStorage:', parsed.length);
            }
        }
    } else if (savedVer !== FORCES_DATASET_VERSION) {
        localStorage.removeItem('POLICE_ELECTION_FORCES_DATA');
        localStorage.setItem('POLICE_ELECTION_FORCES_VERSION', FORCES_DATASET_VERSION);
    }
} catch (e) {
    console.warn('[LiveForces] Could not load forces from LocalStorage', e);
}

// Supervisory officers authorized in NETRA APK (SP / Special Teams) who may not be listed in ROUTE_MOBILES_DATA
const SUPERVISORY_FALLBACK_UNITS = {
    '9704452107': { id: 'SUPV_9704452107', category: 'Reserve Parties', categoryKey: 'RESERVE', mandal: 'District HQ', route: 'District Head', unitName: 'SP, Srikakulam', officer: 'SP, Srikakulam', phone: '9704452107', isSupervisory: true },
    '9494694956': { id: 'SUPV_9494694956', category: 'QRTs', categoryKey: 'QRT', mandal: 'District HQ', route: 'SWAT Team-1', unitName: 'VAJRA/GAS/SWAT TEAM - 1', officer: 'M. Sudhakar, Traffic PS', phone: '9494694956', isSupervisory: true },
    '9182312965': { id: 'SUPV_9182312965', category: 'QRTs', categoryKey: 'QRT', mandal: 'District HQ', route: 'SWAT Team-2', unitName: 'VAJRA/GAS/SWAT TEAM - 2', officer: 'P. Appalareddy', phone: '9182312965', isSupervisory: true },
    '6309990886': { id: 'SUPV_6309990886', category: 'Reserve Parties', categoryKey: 'RESERVE', mandal: 'District HQ', route: 'SB Team', unitName: 'CIs SB TEAM', officer: 'CI, SB Team', phone: '6309990886', isSupervisory: true },
    '8919647544': { id: 'SUPV_8919647544', category: 'Reserve Parties', categoryKey: 'RESERVE', mandal: 'District HQ', route: 'Task Force CI', unitName: 'Task Force CI Team', officer: 'CI, Task Force', phone: '8919647544', isSupervisory: true },
    '9704789489': { id: 'SUPV_9704789489', category: 'Reserve Parties', categoryKey: 'RESERVE', mandal: 'District HQ', route: 'RI Admin', unitName: 'RI Admin Team', officer: 'RI Admin, DAR', phone: '9704789489', isSupervisory: true },
    '8978681391': { id: 'SUPV_8978681391', category: 'Special Striking Forces', categoryKey: 'SSF', mandal: 'Nandigam', route: 'SSF-1', unitName: 'SSF-1 (Nandigam)', hq: 'Nandigam PS, Nandigam', officer: 'Inspector, SPF, VSP, 8978681391', phone: '8978681391', supporting: '', pollingStations: 'Nandigam PS, Nandigam', isSupervisory: true }
};

// Forces metadata lookup from route_mobiles_data.js (Official Forces Dataset + Supervisory Heads)
function getPartyUnitMeta(unitId, phone) {
    if (!window.ROUTE_MOBILES_DATA || !Array.isArray(window.ROUTE_MOBILES_DATA)) return null;
    let cleanId = String(unitId || '').trim().toLowerCase();
    let cleanPh = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!cleanPh && (cleanId.includes('phone_') || cleanId.startsWith('supv_'))) {
        cleanPh = cleanId.replace(/\D/g, '').slice(-10);
    }
    // 1. Prioritize Direct Unit ID match
    if (cleanId) {
        const byId = window.ROUTE_MOBILES_DATA.find(function(u) {
            return u && (String(u.id || '').trim().toLowerCase() === cleanId || String(u.unitId || '').trim().toLowerCase() === cleanId);
        });
        if (byId) return byId;
    }
    // 2. Prioritize Direct Phone match
    if (cleanPh) {
        const byPhone = window.ROUTE_MOBILES_DATA.find(function(u) {
            if (!u) return false;
            const uPh = String(u.phone || '').replace(/\D/g, '').slice(-10);
            return uPh && uPh === cleanPh;
        });
        if (byPhone) return byPhone;

        const byOfficer = window.ROUTE_MOBILES_DATA.find(function(u) {
            return u && String(u.officer || '').replace(/\D/g, '').includes(cleanPh);
        });
        if (byOfficer) return byOfficer;

        const bySupporting = window.ROUTE_MOBILES_DATA.find(function(u) {
            return u && String(u.supporting || '').replace(/\D/g, '').includes(cleanPh);
        });
        if (bySupporting) return bySupporting;

        // 3. Supervisory fallback (SP / Special Teams logged in via NETRA APK)
        if (SUPERVISORY_FALLBACK_UNITS[cleanPh]) {
            return SUPERVISORY_FALLBACK_UNITS[cleanPh];
        }
    }
    return null;
}

function normalizePartyCategoryKey(rawKey) {
    if (!rawKey) return 'RM';
    const s = String(rawKey).trim().toUpperCase();
    if (s === 'RM' || s === 'ROUTE_MOBILE' || s.includes('ROUTE')) return 'RM';
    if (s === 'SF' || (s.includes('STRIKING') && !s.includes('SPECIAL'))) return 'SF';
    if (s === 'SSF' || s.includes('SPECIAL STRIKING')) return 'SSF';
    if (s === 'QRT') return 'QRT';
    if (s === 'RESERVE' || s.includes('RESERVE')) return 'RESERVE';
    if (s === 'STATIC' || s.includes('STATIC')) return 'STATIC';
    return s;
}

function isMobileForcesCategory(catKey) {
    const k = normalizePartyCategoryKey(catKey);
    return ['RM', 'SF', 'SSF', 'QRT', 'RESERVE'].includes(k);
}

function getOfficialMobileUnitIds() {
    if (!window.ROUTE_MOBILES_DATA || !Array.isArray(window.ROUTE_MOBILES_DATA)) return new Set();
    const set = new Set();
    window.ROUTE_MOBILES_DATA.forEach(function(u) {
        if (!u) return;
        const cat = normalizePartyCategoryKey(u.categoryKey);
        if (['RM', 'SF', 'SSF', 'QRT', 'RESERVE', 'STATIC'].includes(cat) && u.id) {
            set.add(u.id);
        }
    });
    return set;
}

function getActiveMobileUnitsSet(ignoreCategoryFilter = true) {
    const activeOfficialIds = new Set();
    const now = Date.now();
    const officialMobileIds = getOfficialMobileUnitIds();

    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        if (!u) continue;

        // Freshness check: must have transmitted within active threshold (LIVE_UNIT_EXPIRY_MS)
        const lastTime = Number(u.lastUpdated || 0);
        if (lastTime <= 0 || (now - lastTime) > LIVE_UNIT_EXPIRY_MS) continue;

        // Valid coordinates check (not 0, 0 or NaN)
        const lat = Number(u.lat || (u.marker && u.marker.getLatLng && u.marker.getLatLng().lat) || 0);
        const lng = Number(u.lng || (u.marker && u.marker.getLatLng && u.marker.getLatLng().lng) || 0);
        if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)) continue;

        // Resolve official meta
        const meta = u.meta || getPartyUnitMeta(u.key || k, u.phone);
        if (!meta || !meta.id) continue;

        // Must be one of the official mobile/static units or authorized supervisory heads
        if (!officialMobileIds.has(meta.id) && !meta.isSupervisory) continue;

        // Category filter check (only if category filtering is requested, e.g. for filtered map layer views)
        if (!ignoreCategoryFilter) {
            const cat = normalizePartyCategoryKey(meta.categoryKey);
            if (!shouldShowLivePartyUnit(cat)) continue;
        }

        // Add to active set (strictly deduplicated by official ID)
        activeOfficialIds.add(meta.id);
    }
    return activeOfficialIds;
}

function getLivePartyCategoryTheme(catKey) {
    switch (normalizePartyCategoryKey(catKey)) {
        case 'SF':
            return { color: '#ef4444', icon: 'fa-shield-halved', label: 'Striking Force', badgeClass: 'bg-rose-100 text-rose-800 border-rose-300' };
        case 'SSF':
            return { color: '#a855f7', icon: 'fa-user-shield', label: 'Special Striking Force', badgeClass: 'bg-purple-100 text-purple-800 border-purple-300' };
        case 'QRT':
            return { color: '#f59e0b', icon: 'fa-bolt', label: 'QRT', badgeClass: 'bg-amber-100 text-amber-800 border-amber-300' };
        case 'RESERVE':
            return { color: '#10b981', icon: 'fa-building-columns', label: 'Reserve Party', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
        case 'STATIC':
            return { color: '#06b6d4', icon: 'fa-tower-observation', label: 'Static Party', badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-300' };
        default:
            return { color: '#3b82f6', icon: 'fa-car-side', label: 'Route Mobile', badgeClass: 'bg-blue-100 text-blue-800 border-blue-300' };
    }
}

// Format Officer: No Person Names; display Rank and Police Station (Rank, PS Name)
function formatOfficerRankAndPs(rawOfficer, mandal, unitName, route, phone, id) {
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    const cleanId = String(id || '').trim();

    // 1. Explicit District & Division Heads / DSPs / QRTs (Aligned with 2_Live_Forces_Template.xlsx)
    if (cleanPhone === '9704452107' || cleanId === 'SP_Srikakulam') return 'SP, Srikakulam';
    if (cleanPhone === '6309990804' || cleanId === 'QRT_1') return 'SDPO, Srikakulam';
    if (cleanId === 'QRT_2') return 'DSP (AR), DAR';
    if (cleanPhone === '6309990805' || cleanId === 'QRT_3') return 'SDPO, Kasibugga';
    if (cleanPhone === '6309990811' || cleanId === 'QRT_4') return 'SDPO, Tekkali';
    if (cleanPhone === '6309990810' || cleanId === 'QRT_5') return 'DSP, Women PS';
    if (cleanPhone === '6309990813') {
        if (cleanId.startsWith('SF_')) return 'SI, Etcherla PS';
        return 'DSP (AR), DAR';
    }
    if (cleanPhone === '7036228899') return 'DSP, CID VSP';

    // 2. Addl. SP & Reserve Parties (Strictly as per 2_Live_Forces_Template.xlsx)
    if (cleanPhone === '6309990801') return 'Addl. SP (Admin), Srikakulam';
    if (cleanPhone === '8008203236') return 'Addl. SP (V&E), Srikakulam';
    if (cleanPhone === '9392663604') return 'CI, Control Room';
    if (cleanPhone === '6309990838') return 'RI Admin, DAR Srikakulam';
    if (cleanPhone === '6309990939') return 'CI, Task Force';
    if (cleanPhone === '6309990836') return 'CI, Mahila UPS';
    if (cleanPhone === '6309990834') return 'CI, DPTC';
    if (cleanPhone === '9989513203') return 'SI, CCS';
    if (cleanPhone === '9493279328') return 'RI, DAR Srikakulam';
    if (cleanPhone === '9948597720') return 'CI, VR Srikakulam';

    // 3. Circle Inspectors & Specific Officers (Phone-based strictly; no stale Phase-2 ID overrides)
    if (cleanPhone === '6309990853') return 'SI, Etcherla PS';
    if (cleanPhone === '6309990935') {
        if (cleanId.startsWith('SF_')) return 'WSI, SKL II Town PS';
        return 'SI, SKL II Town PS';
    }
    if (cleanPhone === '6309990879') return 'SI, Saravakota PS';
    if (cleanPhone === '6309990868') return 'SI, Ichapuram Town PS';
    if (cleanPhone === '6309990946') return 'SI, SKL I Town PS';
    if (cleanPhone === '9496507990') return 'SI, DPTC';
    if (cleanPhone === '8978681539') return 'SI, SPF';
    if (cleanPhone === '8978681391') return 'Inspector, SPF, VSP';
    if (cleanPhone === '9441120377') return 'SI, CCS';
    if (cleanPhone === '9440149534') return 'SI, Control Room';
    if (cleanPhone === '8074824063') return 'SI, Marine';
    if (cleanPhone === '8978681492') return 'RI, DAR Srikakulam';
    if (cleanPhone === '9381183025') return 'SI-2, Etcherla PS';
    if (cleanPhone === '6309990945') return 'SI, Tekkali';
    if (cleanPhone === '8074843430') return 'WSI, K MAHALAKSHMI';
    if (cleanPhone === '6309990864') return 'SI, Sompeta PS';
    if (cleanPhone === '9440639158') return 'SI, Bhavanapadu CSPS';
    if (cleanPhone === '6309990843') return 'SI, SKL II Town PS';
    if (cleanPhone === '7036383969') return 'SI, Traffic PS';
    if (cleanPhone === '9491391739') return 'CI, VR Srikakulam';
    if (cleanPhone === '9440740864') return 'CI, VR Srikakulam';
    if (cleanPhone === '6309990866') return 'SI, Kanchili PS';
    if (cleanPhone === '8978079866') return 'SI, Traffic PS';
    if (cleanPhone === '9441750122') return 'SI, DCRB';
    if (cleanPhone === '9392914712') return 'CI, Marine';
    if (cleanPhone === '7013269612') return 'CI, VR Srikakulam';
    if (cleanPhone === '6309990831') return 'CI, SBX';
    if (cleanPhone === '8639521714') return 'HC, BRV PS';
    if (cleanPhone === '6309990814') return 'CI, Srikakulam Rural';
    if (cleanPhone === '6309990823') return 'CI, Amadalavalasa';
    if (cleanPhone === '6309990816') return 'CI, JR Puram';
    if (cleanPhone === '6309990850') return 'SI, J.R. Puram';
    if (cleanPhone === '6309990860') return 'CI, Tekkali UPS';
    if (cleanPhone === '6309990817') return 'CI, Tekkali Rural';
    if (cleanPhone === '6309990828') return 'CI, Kothuru';
    if (cleanPhone === '6309990822') return 'CI, Pathapatnam';
    if (cleanPhone === '6309990815') return 'CI, Narasannapeta';
    if (cleanPhone === '6309990825') return 'CI, Kasibugga PS';
    if (cleanPhone === '6309990827') return 'CI, Ichapuram';
    if (cleanPhone === '6309990819') return 'CI, Sompeta';
    if (cleanPhone === '6309990818') return 'CI, Kasibugga Rural';
    if (cleanPhone === '6309990824') return 'CI, SKL II Town PS';
    if (cleanPhone === '6309990835') return 'CI, CCS Srikakulam';
    if (cleanPhone === '6309990947') return 'CI, Cyber Cell';
    if (cleanPhone === '6309990833') return 'CI, DCRB Srikakulam';
    if (cleanPhone === '6309990809') return 'CI, Traffic PS';
    if (cleanPhone === '6309990880') return 'SI, Hiramandalam PS';

    const defaultPs = mandal ? (mandal.endsWith('PS') ? mandal : (mandal + ' PS')) : '';

    let officerStr = rawOfficer || '';
    if ((!officerStr || officerStr === 'Police Officer' || officerStr === 'Duty Force' || officerStr === 'Officer') && window.ROUTE_MOBILES_DATA) {
        const match = window.ROUTE_MOBILES_DATA.find(function(u) {
            if (!u) return false;
            if (cleanId && (u.id === cleanId || u.unitId === cleanId)) return true;
            if (cleanPhone && String(u.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone) return true;
            return false;
        });
        if (match && match.officer) officerStr = match.officer;
    }

    if (!cleanPhone && officerStr) {
        const matchPh = String(officerStr).match(/\b\d{10}\b/);
        if (matchPh) {
            if (matchPh[0] === '6309990810') return 'DSP, Women PS';
            if (matchPh[0] === '6309990811') return 'SDPO, Tekkali';
            if (matchPh[0] === '6309990804') return 'SDPO, Srikakulam';
            if (matchPh[0] === '6309990813') return 'DSP (AR), DAR';
            if (matchPh[0] === '6309990805') return 'SDPO, Kasibugga';
            if (matchPh[0] === '6309990853') return 'SI, Etcherla PS';
            if (matchPh[0] === '9392663604') return 'CI, Control Room';
            if (matchPh[0] === '9392914712') return 'CI, Marine';
            if (matchPh[0] === '6309990935') return 'SI-2, II Town';
            if (matchPh[0] === '6309990879') return 'SI, Saravakota PS';
            if (matchPh[0] === '6309990868') return 'SI, Ichapuram Town PS';
            if (matchPh[0] === '6309990946') return 'SI, SKL I Town PS';
            if (matchPh[0] === '9496507990') return 'SI, DPTC';
            if (matchPh[0] === '8978681539') return 'SI, SPF';
            if (matchPh[0] === '9441120377') return 'SI, CCS';
            if (matchPh[0] === '9440149534') return 'SI, Control Room';
            if (matchPh[0] === '8074824063') return 'SI, Marine';
            if (matchPh[0] === '8978681492') return 'RI, DAR Srikakulam';
            if (matchPh[0] === '9381183025') return 'SI-2, Etcherla PS';
            if (matchPh[0] === '6309990945') return 'SI, Tekkali';
            if (matchPh[0] === '8074843430') return 'WSI, K MAHALAKSHMI';
            if (matchPh[0] === '6309990864') return 'SI, Sompeta PS';
            if (matchPh[0] === '9440639158') return 'SI, Bhavanapadu CSPS';
        }
    }

    if (officerStr) {
        // Normalize slash or dash attached to rank e.g. "SI/Hiramandalam" -> "SI, Hiramandalam"
        // Also separate ranks immediately followed by special wings: "CI Marine" -> "CI, Marine", "SI TKL UPS" -> "SI, TKL UPS"
        const normalizedOfficer = officerStr
            .replace(/\b(SDPO|Addl\.?\s*SP|DSP|CI|Inspector|IOP|WCI|SI|WSI|Sub Inspector|ARSI|ASI|WASI|HC|WHC|PC|WPC)\s*[\/–-]\s*/gi, '$1, ')
            .replace(/\b(SDPO|Addl\.?\s*SP|DSP|CI|Inspector|IOP|WCI|SI|WSI|Sub Inspector|ARSI|ASI|WASI|HC|WHC|PC|WPC)\s+(2\s*Town|1\s*Town|II\s*Town|I\s*Town|TKL|Tekkali|SKLM|Srikakulam|Marine|Control Room|Task Force|Cyber Cell|Traffic|DCRB|DAR|VR|PCR|SB|SBX|CCS|UPS|Town|Rural|CID|Women PS)\b/gi, '$1, $2');

        const rawParts = normalizedOfficer.replace(/[\r\n]+/g, ' ').split(/[,;]/).map(function(p) { return p.trim(); }).filter(function(p) {
            return p && !/^\d{10}$/.test(p) && !/^\+?91/.test(p) && !/^\d{5,}$/.test(p);
        });

        const rankOrder = ['SDPO', 'Addl SP', 'DSP', 'CI', 'Inspector', 'IOP', 'WCI', 'SI', 'WSI', 'Sub Inspector', 'ARSI', 'ASI', 'WASI', 'HC', 'WHC', 'PC', 'WPC'];
        let rankIdx = -1;
        let rankName = '';

        for (let i = 0; i < rawParts.length; i++) {
            const p = rawParts[i];
            for (let r = 0; r < rankOrder.length; r++) {
                const targetRank = rankOrder[r];
                const re = new RegExp('\\b' + targetRank.replace('.', '\\.') + '\\b', 'i');
                if (re.test(p)) {
                    rankIdx = i;
                    if (targetRank === 'IOP') rankName = 'CI';
                    else if (/Sub Inspector/i.test(targetRank)) rankName = 'SI';
                    else rankName = targetRank;
                    break;
                }
            }
            if (rankIdx !== -1) break;
        }

        if (rankIdx !== -1) {
            let psName = '';
            const nameRegex = /(^[A-Z]{1,3}\.?\s+[A-Z]|\b[A-Z]\.|\b(Rao|Naidu|Kumar|Reddy|Prasad|Murthy|Murty|Swamy|Swami|Kalyan|Demullu|Sekhar|Chandrasekhar|Venkateswarlu|Appalanaidu|Govindarao|Anand|Asirinaidu|Simhachalam|Santhosh|Ganesh|Srinivas|Srinivasarao|Sanyasi|Giridhar|Saradi|Kantha|Sankara|Chandra\s*Kala|Pari\s*Naidu|Ramesh|Ramana|Srirammurthy|Krishnarao|Balakrishna|Ramanarao|Lakshmanarao|Satyannarayana|Kanakaraju|Mohini|Hymavathi|Chittibabu|Mahalakshm)\b)/i;
            const knownWings = {
                'TKL': 'Tekkali', 'TKL UPS': 'Tekkali', 'SKLM': 'Srikakulam',
                'SKLM I TOWN': 'SKL I Town PS', 'SKLM II TOWN': 'SKL II Town PS',
                'SKLM  I-TOWN': 'SKL I Town PS', 'SKLM I-TOWN': 'SKL I Town PS',
                'SKL-II TWN': 'SKL II Town PS', 'SKL-II TOWN': 'SKL II Town PS',
                'SKL II TWN': 'SKL II Town PS', 'SKL II TOWN': 'SKL II Town PS',
                'SKL I TOWN': 'SKL I Town PS', 'SKL-I TOWN': 'SKL I Town PS',
                'II TOWN': 'II Town PS', 'I TOWN': 'I Town PS',
                '2 TOWN': 'II Town PS', '1 TOWN': 'I Town PS',
                'CMS-SKLM': 'CMS-SKLM', 'CMS': 'CMS-SKLM',
                'VR': 'VR Srikakulam', 'VR SRIKAKULAM': 'VR Srikakulam',
                'DCRB': 'DCRB', 'DAR': 'DAR Srikakulam',
                'TRAFFIC': 'Traffic PS', 'TRAFFIC PS': 'Traffic PS', 'MARINE': 'Marine',
                'SARAVAKOTA': 'Saravakota PS', 'SARAVAKOTA PS': 'Saravakota PS',
                'ICP TOWN': 'Ichapuram Town PS', 'ICPURAM TOWN': 'Ichapuram Town PS',
                'DPTC': 'DPTC', 'SPF': 'SPF', 'CCS': 'CCS', 'PCR': 'Control Room',
                'MERINA': 'Marine', 'BHAVANAPASU CSPS': 'Bhavanapadu CSPS',
                'J.R PURAM': 'J.R. Puram', 'J.R. PURAM': 'J.R. Puram', 'J.R.PURAM': 'J.R. Puram', 'JR PURAM': 'J.R. Puram',
                'G.SIGADAM': 'G.Sigadam PS', 'G. SIGADAM': 'G.Sigadam PS',
                'L.N.PETA': 'L.N.Peta PS', 'L.N. PETA': 'L.N.Peta PS'
            };

            // First check if any part contains a known police station/wing
            for (let k = 0; k < rawParts.length; k++) {
                const cUp = rawParts[k].trim().toUpperCase();
                if (knownWings[cUp]) {
                    psName = knownWings[cUp];
                    break;
                }
            }

            if (!psName) {
                for (let j = rankIdx + 1; j < rawParts.length; j++) {
                    const cand = rawParts[j].trim();
                    if (!cand || /^\d+$/.test(cand) || /^(SPF|HG|APSP)$/i.test(cand)) continue;
                    const cUp = cand.toUpperCase();
                    if (knownWings[cUp]) { psName = knownWings[cUp]; break; }
                    if (nameRegex.test(cand) && !/(PS|Rural|Town|Traffic|DCRB|DAR|VR|PCR|SB|UPS|Marine|Tekkali)/i.test(cand)) continue;
                    psName = cand;
                    break;
                }
            }

            if (!psName) {
                for (let j = 0; j < rankIdx; j++) {
                    const cand = rawParts[j].trim();
                    const cUp = cand.toUpperCase();
                    if (knownWings[cUp]) { psName = knownWings[cUp]; break; }
                    if (/(PS|Rural|Town|Traffic|DCRB|DAR|VR|PCR|SB|UPS|Marine|Tekkali)/i.test(cand)) {
                        psName = cand;
                        break;
                    }
                }
            }

            if (!psName) {
                psName = defaultPs;
            } else {
                const pUp = psName.toUpperCase();
                if (knownWings[pUp]) {
                    psName = knownWings[pUp];
                } else if (/^Hiramandalam$/i.test(psName.trim())) {
                    return rankName + '-Hiramandalam';
                } else if (!/(PS|Rural|Town|Traffic|CID|DCRB|DAR|VR|PCR|SB|UPS|Cell|Marine|Room|Force|Tekkali|CMS-SKLM)$/i.test(psName)) {
                    psName = psName + ' PS';
                }
            }
            return rankName + ', ' + psName;
        }
    }

    if (unitName && /\b(CI|SI|DSP|Inspector|ASI|HC|PC)\b/i.test(unitName)) return unitName;
    if (route && /\b(CI|SI|DSP|Inspector|ASI|HC|PC)\b/i.test(route)) return route;

    return defaultPs || 'Police';
}

window.initLivePartyTracking = function() {
    if (typeof liveMap === 'undefined' || !liveMap) {
        setTimeout(window.initLivePartyTracking, 200);
        return;
    }

    if (!window.livePartyMarkersGroup) {
        window.livePartyMarkersGroup = L.layerGroup().addTo(liveMap);
    }

    // Immediately purge obsolete units from local cache
    try {
        const cachedStr = localStorage.getItem('gp_live_units_cache');
        if (cachedStr) {
            const cached = JSON.parse(cachedStr);
            const cleaned = {};
            for (const k in cached) {
                const u = cached[k];
                const meta = getPartyUnitMeta(k, u && u.phone);
                if (meta && meta.id) {
                    cleaned[meta.id] = u;
                }
            }
            localStorage.setItem('gp_live_units_cache', JSON.stringify(cleaned));
        }
    } catch(e) {}

    restoreLiveUnitsFromCache();
    initOfficerMessagesStorage();
    initLiveMQTT();
};

function initLiveMQTT() {
    if (window.liveMqttClient && window.liveMqttClient.connected) return;
    if (typeof mqtt === 'undefined') {
        setTimeout(initLiveMQTT, 300);
        return;
    }

    try {
        window.liveMqttClient = mqtt.connect(LIVE_MQTT_BROKER, {
            clientId: 'gp_cr_' + liveUserId + '_' + Math.random().toString(16).substring(2, 8),
            clean: true,
            connectTimeout: 7000,
            reconnectPeriod: 3000,
            keepalive: 25
        });

        window.liveMqttClient.on('connect', function() {
            console.log('Connected to Srikakulam Police Real-time Broker (Live Route Map)!');
            if (typeof window.updateLivePartyPillsCount === 'function') {
                window.updateLivePartyPillsCount();
            }
            const dot = document.getElementById('live-mqtt-indicator-dot');
            const txt = document.getElementById('live-mqtt-status-text');
            if (dot) dot.className = 'w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block';
            if (txt) {
                txt.innerText = 'Online';
                txt.className = 'text-emerald-400 font-bold';
            }

            // Subscribe to general locations topic and retained officer topics
            const generalTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/locations';
            const retainedTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/+';
            const controlTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/control_command';
            const officerMsgTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer_messages';
            const sosAlertTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/sos_alert';
            const deleteTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/messages_delete';
            window.liveMqttClient.subscribe(officerMsgTopic, { qos: 1 });
            window.liveMqttClient.subscribe(sosAlertTopic, { qos: 1 });
            const historyTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/messages_history';
            window.liveMqttClient.subscribe(historyTopic, { qos: 1 });
            window.liveMqttClient.subscribe(deleteTopic, { qos: 1 });
            window.liveMqttClient.subscribe(generalTopic, { qos: 0 });
            window.liveMqttClient.subscribe(controlTopic, { qos: 1 });
            const unitsSyncTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/units_sync';
            window.liveMqttClient.subscribe(unitsSyncTopic, { qos: 1 });
            window.liveMqttClient.subscribe(retainedTopic, { qos: 0 }, function(err) {
                if (!err) {
                    const syncTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/sync_request';
                    window.liveMqttClient.publish(syncTopic, JSON.stringify({ type: 'sync_request', from: liveUserId }), { qos: 0 });
                }
            });

            if (window._pendingHistoryBroadcast) {
                window._pendingHistoryBroadcast = false;
                broadcastMessagesHistory();
            }
        });

        window.liveMqttClient.on('message', function(topic, message, packet) {
            const isRetained = !!(packet && packet.retain);
            try {
                const str = message.toString().trim();
                if (!str) return;
                let payload;
                try {
                    payload = JSON.parse(str);
                } catch (parseErr) {
                    try {
                        const sanitized = str.replace(/[\x00-\x1F\x7F-\x9F]/g, function(ch) {
                            if (ch === '\n') return '\\n';
                            if (ch === '\r') return '\\r';
                            if (ch === '\t') return '\\t';
                            return ' ';
                        });
                        payload = JSON.parse(sanitized);
                    } catch (e2) {
                        return;
                    }
                }

                // Handle remote selective delete commands
                if (topic.indexOf('/messages_delete') !== -1 || payload.action === 'delete_messages') {
                    const delIds = new Set(payload.ids || []);
                    if (delIds.size > 0) {
                        const localDeleted = getDeletedMessageIds();
                        delIds.forEach(id => localDeleted.add(String(id)));
                        saveDeletedMessageIds(localDeleted);

                        if (Array.isArray(window.liveOfficerMessages)) {
                            window.liveOfficerMessages = window.liveOfficerMessages.filter(function(m) {
                                return !isMessageDeleted(m, localDeleted);
                            });
                            try {
                                localStorage.setItem('gp_messages_seeded', 'true');
                                localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
                            } catch (e) {}
                            updateOfficerMessageBadge();
                            const modal = document.getElementById('officer-messages-modal');
                            if (modal && !modal.classList.contains('hidden')) {
                                renderOfficerMessagesList();
                            }
                        }
                    }
                    return;
                }

                // Handle remote clear commands
                if (topic.indexOf('/messages_history') !== -1) {
                    handleIncomingMessagesHistory(payload);
                    return;
                }

                // Handle Control Room active units synchronization across multiple devices/browsers
                if (topic.indexOf('/units_sync') !== -1 || payload.type === 'units_snapshot') {
                    if (payload.action === 'clear_all' || payload.type === 'clear_all') {
                        clearAllLiveTrackingLocally();
                        return;
                    }
                    if (payload.action === 'clear_unit' || payload.type === 'delete_unit') {
                        if (payload.unitId) removeLivePartyUnit(payload.unitId);
                        if (payload.phone) removeLivePartyUnit('phone_' + String(payload.phone).replace(/\D/g, '').slice(-10));
                        return;
                    }
                    if (payload.from !== liveUserId && payload.units && typeof payload.units === 'object') {
                        const now = Date.now();
                        const uMap = payload.units;
                        const uList = Array.isArray(uMap) ? uMap : Object.keys(uMap).map(k => ({ ...uMap[k], _mapKey: k }));
                        uList.forEach(u => {
                            let t = Number(u.lastUpdated || u.timestamp || 0);
                            if (t > 0 && t < 1e11) t *= 1000;
                            if (t <= 0 || (now - t) <= LIVE_UNIT_EXPIRY_MS) {
                                const k = u.unitId || u.id || (u.phone ? ('phone_' + String(u.phone).replace(/\D/g, '').slice(-10)) : u._mapKey);
                                const meta = getPartyUnitMeta(k, u.phone);
                                if (!meta || !meta.id) return; // Strict Phase-2 filter
                                const effId = meta.id;
                                const lastClr = window.clearedUnitsMap ? (window.clearedUnitsMap[effId] || 0) : 0;
                                if (lastClr > 0 && t <= lastClr + 5000) return;
                                if (effId && (!window.livePartyMarkers[effId] || Number(window.livePartyMarkers[effId].lastUpdated || 0) < t)) {
                                    updateLivePartyUnitOnMap(effId, u);
                                }
                            }
                        });
                    }
                    return;
                }

                if (payload.type === 'sync_request' && payload.from !== liveUserId) {
                    if (Array.isArray(window.liveOfficerMessages) && window.liveOfficerMessages.length > 0) {
                        broadcastMessagesHistory();
                    }
                    broadcastActiveUnitsSnapshot();
                }

                if (payload.action === 'clear_all') {
                    clearAllLiveTrackingLocally();
                    return;
                }

                // Handle incoming officer messages / SOS alerts
                if (topic.indexOf('/officer_messages') !== -1 || topic.indexOf('/sos_alert') !== -1 || payload.type === 'officer_message' || payload.type === 'sos_alert' || (payload.message && typeof payload.message === 'string' && payload.message.trim())) {
                    handleIncomingOfficerMessage(payload);
                    if (!payload.latitude && !payload.lat) return;
                }

                const rawTopicLast = topic.split('/').pop();
                const unitKey = payload.unitId || payload.id || (payload.phone ? ('phone_' + String(payload.phone).replace(/\D/g, '').slice(-10)) : (rawTopicLast !== 'locations' ? rawTopicLast : null));
                if (!unitKey) return;

                // Strict filter: Ensure unit belongs to official dataset or authorized supervisory heads
                const unitMeta = getPartyUnitMeta(unitKey, payload.phone);
                if (!unitMeta || !unitMeta.id) {
                    // Simply ignore unmatched/obsolete topics locally (do NOT flood EMQX broker with QoS-1 retained purges)
                    if (window.livePartyMarkers && window.livePartyMarkers[unitKey]) {
                        removeLivePartyUnit(unitKey);
                    }
                    return;
                }

                if (payload.status === 'stopped' || payload.action === 'clear_unit') {
                    // Do NOT let an old Phase-2 alias topic or older stopped packet wipe a newer live Phase-3 unit!
                    const existingStopCheck = window.livePartyMarkers && window.livePartyMarkers[unitMeta.id];
                    let stopTime = Number(payload.lastUpdated || payload.timestamp || 0);
                    if (stopTime > 0 && stopTime < 1e11) stopTime *= 1000;
                    const isAliasTopic = (String(unitKey).toLowerCase() !== String(unitMeta.id).toLowerCase());
                    if (isAliasTopic && existingStopCheck && (Date.now() - Number(existingStopCheck.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS) {
                        return;
                    }
                    if (existingStopCheck && stopTime > 0 && Number(existingStopCheck.lastUpdated || 0) > stopTime + 2000) {
                        return;
                    }
                    removeLivePartyUnit(unitMeta.id);
                    if (unitKey !== unitMeta.id) removeLivePartyUnit(unitKey);
                } else if (payload.latitude || payload.lat) {
                    let pktTime = Number(payload.lastUpdated || payload.timestamp || 0);
                    if (pktTime > 0 && pktTime < 1e11) {
                        pktTime *= 1000;
                    }
                    const now = Date.now();
                    // Only enforce timestamp staleness on RETAINED broker messages.
                    // Live real-time messages (!isRetained) just arrived right now, so normalize
                    // clock skew between the officer's phone and the Control Room PC!
                    if (isRetained && pktTime > 0 && (now - pktTime) > LIVE_UNIT_EXPIRY_MS) {
                        const isAliasTopic = (String(unitKey).toLowerCase() !== String(unitMeta.id).toLowerCase());
                        const existingLive = window.livePartyMarkers && window.livePartyMarkers[unitMeta.id];
                        // CRITICAL: NEVER delete an active live unit just because an older duplicate retained topic expired!
                        if (existingLive && (now - Number(existingLive.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS) {
                            return;
                        }
                        if (!isAliasTopic && existingLive) {
                            removeLivePartyUnit(unitMeta.id);
                        }
                        if (unitKey !== unitMeta.id && window.livePartyMarkers && window.livePartyMarkers[unitKey]) {
                            removeLivePartyUnit(unitKey);
                        }
                        return;
                    }

                    const effectivePktTime = isRetained ? (pktTime > 0 ? pktTime : now) : now;

                    // Check if unit was recently cleared by Control Room
                    const cleanPh = payload.phone ? String(payload.phone).replace(/\D/g, '').slice(-10) : '';
                    const lastClrTime = window.clearedUnitsMap ? (window.clearedUnitsMap[unitMeta.id] || (cleanPh ? window.clearedUnitsMap['phone_' + cleanPh] : 0) || 0) : 0;
                    if (lastClrTime > 0 && effectivePktTime <= lastClrTime + 5000) {
                        // Drop retransmitted packet for cleared unit
                        return;
                    }

                    if (!isRetained) {
                        payload._isLiveRealtime = true;
                        payload.lastUpdated = now;
                    }
                    updateLivePartyUnitOnMap(unitMeta.id, payload);
                }
            } catch (e) {
                console.error('Failed to parse live tracking packet:', e);
            }
        });

        window.liveMqttClient.on('error', function(err) {
            console.warn('MQTT Connection Error:', err);
            const txt = document.getElementById('live-mqtt-status-text');
            if (txt) {
                txt.innerText = 'Reconnecting...';
                txt.className = 'text-amber-400 font-bold';
            }
        });

        window.liveMqttClient.on('offline', function() {
            const txt = document.getElementById('live-mqtt-status-text');
            if (txt) {
                txt.innerText = 'Offline';
                txt.className = 'text-rose-400 font-bold';
            }
        });
    } catch (err) {
        console.error('MQTT Init failed:', err);
    }
}

function updateLivePartyUnitOnMap(key, data) {
    if (typeof liveMap === 'undefined' || !liveMap || !window.livePartyMarkersGroup) return;

    const lat = parseFloat(data.latitude || data.lat);
    const lng = parseFloat(data.longitude || data.lng);
    if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return;

    // Resolve official unit metadata FIRST so accuracy & duplicate checks use canonical ID
    const meta = getPartyUnitMeta(key, data.phone);
    if (!meta || !meta.id) {
        if (window.livePartyMarkers && window.livePartyMarkers[key]) {
            removeLivePartyUnit(key);
        }
        return;
    }
    const effectiveKey = meta.id;

    // SMART ACCURACY FILTER:
    // If this unit is NOT on the map yet, accept initial indoor/office network fixes up to 2500m
    // so officers immediately appear on Live Route Map right after tapping Start.
    // Once a sharp GPS fix (<= 60m) is active, ignore coarser (> 120m) jumps while keeping heartbeat alive.
    const rawAcc = parseFloat(data.accuracy || 10);
    const existingForAcc = window.livePartyMarkers && window.livePartyMarkers[effectiveKey];
    if (!isNaN(rawAcc) && rawAcc > 2500) return;
    if (existingForAcc && !isNaN(rawAcc) && rawAcc > 120 &&
        existingForAcc.accuracy <= 60 &&
        (Date.now() - Number(existingForAcc.lastUpdated || 0)) < 60000) {
        existingForAcc.lastUpdated = Date.now();
        saveLiveUnitsToCache();
        return;
    }

    // Clean up older duplicate alias marker if key differs (e.g. phone_... vs unit ID)
    if (effectiveKey !== key && window.livePartyMarkers && window.livePartyMarkers[key]) {
        removeLivePartyUnit(key);
    }

    const catKey = meta.categoryKey ? normalizePartyCategoryKey(meta.categoryKey) : 'RM';
    const mandal = meta.mandal || '';
    const unitName = meta.unitName || effectiveKey;
    const officer = meta.officer || 'Police Officer';
    const phone = meta.phone || data.phone || '';
    const speed = parseFloat(data.speed || 0);
    const speedKmh = Math.round(speed * 3.6);
    const isMoving = speedKmh >= 2 || !!data.isMoving;
    const bearing = parseFloat(data.bearing || 0);
    const accuracy = parseFloat(data.accuracy || 10);
    const now = Date.now();
    let rawTime = data._isLiveRealtime ? now : Number(data.lastUpdated || data.timestamp || now);
    if (rawTime > 0 && rawTime < 1e11) rawTime *= 1000;
    if (isNaN(rawTime) || rawTime <= 0 || rawTime > now + 60000) {
        rawTime = now;
    }

    // Never allow an older delayed/retained packet to overwrite or delete a fresher live marker!
    if (existingForAcc && Number(existingForAcc.lastUpdated || 0) > rawTime + 2000 && (now - Number(existingForAcc.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS) {
        return;
    }

    // STRICT OFFLINE CHECK: If unit packet has expired (> 10 mins), it is OFFLINE!
    // Offline units are strictly excluded from the Live Route Map.
    if (rawTime > 0 && (now - rawTime) > LIVE_UNIT_EXPIRY_MS) {
        if (window.livePartyMarkers && (window.livePartyMarkers[effectiveKey] || window.livePartyMarkers[key])) {
            const cur = window.livePartyMarkers[effectiveKey];
            if (!cur || (now - Number(cur.lastUpdated || 0)) > LIVE_UNIT_EXPIRY_MS) {
                removeLivePartyUnit(effectiveKey);
            }
            if (effectiveKey !== key) removeLivePartyUnit(key);
        }
        return;
    }
    const lastUpdated = rawTime;

    let unit = window.livePartyMarkers[effectiveKey];
    if (!unit) {
        // Create new marker with compact sizing
        const icon = createLivePoliceMarkerIcon(catKey, mandal, unitName, true, isMoving, bearing, speedKmh, officer, phone, effectiveKey, lastUpdated);
        const marker = L.marker([lat, lng], { icon: icon, zIndexOffset: 1000 });
        
        const circle = L.circle([lat, lng], {
            radius: Math.max(8, accuracy),
            color: getLivePartyCategoryTheme(catKey).color,
            fillColor: getLivePartyCategoryTheme(catKey).color,
            fillOpacity: 0.1,
            weight: 1,
            interactive: false
        });

        unit = {
            key: effectiveKey,
            marker: marker,
            circle: circle,
            lat: lat,
            lng: lng,
            catKey: catKey,
            mandal: mandal,
            unitName: unitName,
            officer: officer,
            phone: phone,
            speedKmh: speedKmh,
            isMoving: isMoving,
            bearing: bearing,
            accuracy: accuracy,
            lastUpdated: lastUpdated,
            meta: meta
        };

        // Bind hover tooltip for instant officer details on mouseover
        marker.bindTooltip(function() { return buildLivePartyTooltipHtml(effectiveKey, unit, meta); }, {
            direction: 'top',
            className: 'ps-tooltip-badge',
            offset: [0, -16],
            sticky: true
        });

        // Bind popup for complete details & call/whatsapp/navigation
        marker.bindPopup(function() { return buildLivePartyPopupHtml(effectiveKey, unit, meta); }, { maxWidth: 350, minWidth: 260 });
        window.livePartyMarkers[effectiveKey] = unit;

        if (shouldShowLivePartyUnit(catKey, unit)) {
            window.livePartyMarkersGroup.addLayer(marker);
            window.livePartyMarkersGroup.addLayer(circle);
        }
    } else {
        // Update existing unit
        unit.lat = lat;
        unit.lng = lng;
        unit.speedKmh = speedKmh;
        unit.isMoving = isMoving;
        unit.bearing = bearing;
        unit.accuracy = accuracy;
        unit.lastUpdated = lastUpdated;
        if (officer) unit.officer = officer;
        if (phone) unit.phone = phone;
        if (unitName) unit.unitName = unitName;
        if (mandal) unit.mandal = mandal;
        if (meta) unit.meta = meta;

        // Position update
        unit.marker.setLatLng([lat, lng]);
        unit.circle.setLatLng([lat, lng]);
        unit.circle.setRadius(Math.max(8, accuracy));

        // Icon update
        unit.marker.setIcon(createLivePoliceMarkerIcon(catKey, mandal, unitName, true, isMoving, bearing, speedKmh, officer, phone, effectiveKey, lastUpdated));

        // Update popup if open
        if (unit.marker.getPopup() && unit.marker.isPopupOpen()) {
            unit.marker.setPopupContent(buildLivePartyPopupHtml(effectiveKey, unit, meta));
        }

        // Ensure layer is displayed on map if active
        if (shouldShowLivePartyUnit(catKey, unit)) {
            if (!window.livePartyMarkersGroup.hasLayer(unit.marker)) window.livePartyMarkersGroup.addLayer(unit.marker);
            if (!window.livePartyMarkersGroup.hasLayer(unit.circle)) window.livePartyMarkersGroup.addLayer(unit.circle);
        } else {
            if (window.livePartyMarkersGroup.hasLayer(unit.marker)) window.livePartyMarkersGroup.removeLayer(unit.marker);
            if (window.livePartyMarkersGroup.hasLayer(unit.circle)) window.livePartyMarkersGroup.removeLayer(unit.circle);
        }
    }

    scheduleLiveMapPostUpdate();
}

let _liveMapPostUpdateTimer = null;
function scheduleLiveMapPostUpdate() {
    if (_liveMapPostUpdateTimer) return;
    _liveMapPostUpdateTimer = setTimeout(function() {
        _liveMapPostUpdateTimer = null;
        applyOverlappingMarkerOffsets();
        updateLivePartyCounter();
        saveLiveUnitsToCache();
    }, 150);
}

function removeLivePartyUnit(key) {
    if (window.livePartyMarkers[key]) {
        const u = window.livePartyMarkers[key];
        if (window.livePartyMarkersGroup) {
            window.livePartyMarkersGroup.removeLayer(u.marker);
            window.livePartyMarkersGroup.removeLayer(u.circle);
        }
        delete window.livePartyMarkers[key];
        applyOverlappingMarkerOffsets();
        updateLivePartyCounter();
        saveLiveUnitsToCache();
    }
}

// Automatically spreads markers that are within 18m of each other so every officer is clearly visible
function applyOverlappingMarkerOffsets() {
    if (!window.livePartyMarkers || !window.livePartyMarkersGroup) return;
    const units = Object.values(window.livePartyMarkers);
    if (units.length <= 1) return;

    const threshold = 0.00018; // approx 18 meters
    const clusters = [];
    const visited = new Set();

    for (let i = 0; i < units.length; i++) {
        const u1 = units[i];
        if (visited.has(u1.key)) continue;
        const group = [u1];
        visited.add(u1.key);

        for (let j = i + 1; j < units.length; j++) {
            const u2 = units[j];
            if (visited.has(u2.key)) continue;
            const dLat = Math.abs(u1.lat - u2.lat);
            const dLng = Math.abs(u1.lng - u2.lng);
            if (dLat < threshold && dLng < threshold) {
                group.push(u2);
                visited.add(u2.key);
            }
        }
        if (group.length > 1) {
            clusters.push(group);
        } else {
            if (u1.marker) u1.marker.setLatLng([u1.lat, u1.lng]);
        }
    }

    clusters.forEach(function(group) {
        const count = group.length;
        const centerLat = group.reduce(function(sum, u) { return sum + u.lat; }, 0) / count;
        const centerLng = group.reduce(function(sum, u) { return sum + u.lng; }, 0) / count;
        const radius = 0.00014; // ~14m visual circular spread

        group.forEach(function(u, idx) {
            const angle = (2 * Math.PI * idx) / count;
            const dispLat = centerLat + Math.sin(angle) * radius;
            const dispLng = centerLng + Math.cos(angle) * (radius / Math.cos(centerLat * Math.PI / 180));
            if (u.marker) {
                u.marker.setLatLng([dispLat, dispLng]);
                u.marker.setZIndexOffset(1000 + idx * 10);
            }
        });
    });
}

// Compact police icon creator with fresh live status check
function createLivePoliceMarkerIcon(catKey, mandal, unitName, isLive, isMoving, bearing, speedKmh, rawOfficer, phone, key, lastUpdated) {
    const theme = getLivePartyCategoryTheme(catKey);

    // Clean badgeText: ensure NO duplicate "SF: SF" or "SSF: SSF"
    let badgeText = (unitName || mandal || catKey).trim();
    if (!badgeText.toUpperCase().startsWith(catKey.toUpperCase()) && 
        !/\b(SSF|SF|RM|QRT|CI|SI|DSP|SDPO|SP|Inspector)\b/i.test(badgeText)) {
        badgeText = catKey + ': ' + badgeText;
    }
    badgeText = badgeText.replace(/^(SSF|SF|RM|QRT)\s*:\s*\1\b/i, '$1');
    badgeText = badgeText.replace(/^(SSF|SF|RM|QRT)\s*:\s*(\1-)/i, '$2');
    badgeText = badgeText.replace(/^Static-\d+\b/i, 'Static');

    // Officer Display: NO person names; format as "Rank, PS Name"
    const officerDisp = formatOfficerRankAndPs(rawOfficer, mandal, unitName, '', phone, key);
    const officerHtml = officerDisp 
        ? '<div class="officer-incharge-badge"><i class="fa-solid fa-user-shield text-[8px] text-yellow-300"></i><span>' + officerDisp + '</span></div>' 
        : '';

    const now = Date.now();
    const pktTime = Number(lastUpdated || now);
    const ageSec = Math.max(0, Math.round((now - pktTime) / 1000));
    const isStale = ageSec > 15 * 60; // older than 15 mins
    const dotColor = isStale ? '#f59e0b' : '#10b981';
    const ageMin = Math.round(ageSec / 60);
    const ageLabel = ageMin >= 60 ? (Math.floor(ageMin / 60) + 'h ' + (ageMin % 60) + 'm ago') : (ageMin + 'm ago');
    const statusText = isStale ? ageLabel : (isMoving && speedKmh >= 2 ? speedKmh + 'k' : '(Stopped)');

    if (isLive && !isStale && isMoving && speedKmh >= 2) {
        // Directional top-down police cruiser SVG (Compact 28x28)
        return L.divIcon({
            className: 'custom-police-marker',
            html: '<div class="police-marker-container">' +
                    '<div class="police-marker-label" style="border-color:' + theme.color + '; bottom: 32px; padding: 2px 6px; font-size: 9px;">' +
                        '<div class="marker-title-row">' +
                            '<span style="color:' + dotColor + ';">● </span>' +
                            '<span>' + badgeText + '</span>' +
                            '<span class="speed-pill" style="font-size: 8.5px; padding: 1px 3px;">' + speedKmh + 'k</span>' +
                        '</div>' +
                        officerHtml +
                    '</div>' +
                    '<div class="vehicle-pointer-wrapper" style="width: 28px; height: 28px; transform:rotate(' + Math.round(bearing) + 'deg);">' +
                        '<svg width="28" height="28" viewBox="0 0 40 40" fill="none" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.5));">' +
                            '<circle cx="20" cy="20" r="18" fill="rgba(15, 23, 42, 0.95)" stroke="#ffffff" stroke-width="2"/>' +
                            '<path d="M20 5L30 28L20 23L10 28L20 5Z" fill="' + theme.color + '" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>' +
                            '<rect x="15" y="17" width="4" height="3" rx="1" fill="#ef4444" class="police-strobe-l"/>' +
                            '<rect x="21" y="17" width="4" height="3" rx="1" fill="#3b82f6" class="police-strobe-r"/>' +
                        '</svg>' +
                    '</div>' +
                  '</div>',
            iconSize: [28, 28],
            iconAnchor: [14, 14]
        });
    }

    // Stationary Police Badge Pin (Compact 26x26)
    return L.divIcon({
        className: 'custom-police-marker',
        html: '<div class="police-marker-container">' +
                '<div class="police-marker-label" style="border-color:' + theme.color + '; bottom: 30px; padding: 2px 6px; font-size: 9px;">' +
                    '<div class="marker-title-row">' +
                        '<span style="color:' + dotColor + ';">● </span>' +
                        '<span>' + badgeText + '</span>' +
                        '<span style="color:' + (isStale ? '#f59e0b' : '#94a3b8') + '; font-size:8px;">' + statusText + '</span>' +
                    '</div>' +
                    officerHtml +
                '</div>' +
                (!isStale ? '<div class="police-marker-pulse" style="width: 34px; height: 34px; top: -4px; left: -4px;"></div>' : '') +
                '<div class="police-marker-pin" style="width: 26px; height: 26px; font-size: 11px; background:' + theme.color + ';">' +
                    '<i class="fa-solid ' + theme.icon + '"></i>' +
                '</div>' +
              '</div>',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
    });
}

function formatOfficerDisplay(rawOfficer, mandal, unitName, route, phone, id) {
    return formatOfficerRankAndPs(rawOfficer, mandal, unitName, route, phone, id);
}

// Hover Tooltip: Displays officer details immediately on hover
function buildLivePartyTooltipHtml(key, unit, meta) {
    const theme = getLivePartyCategoryTheme(unit.catKey);
    const speedText = unit.speedKmh > 0 ? (unit.speedKmh + ' km/h (Moving)') : '(Stopped)';
    const rankPs = formatOfficerRankAndPs(unit.officer, unit.mandal, unit.unitName, meta && meta.route, unit.phone, key);
    let title = (unit.unitName || key);
    title = title.replace(/^(SSF|SF|RM|QRT)\s*:\s*\1\b/i, '$1').replace(/^Static-\d+\b/i, 'Static');
    return '<div style="font-family:sans-serif; font-size:11px; line-height:1.35; color:#0f172a; min-width:180px;">' +
                '<div style="font-weight:bold; color:' + theme.color + '; border-bottom:1px solid #cbd5e1; padding-bottom:3px; margin-bottom:3px; display:flex; justify-content:space-between; align-items:center;">' +
                    '<span>' + title + '</span>' +
                    '<span style="color:#10b981; font-size:9px;">● LIVE</span>' +
                '</div>' +
                '<div><strong>Designation:</strong> <span style="font-weight:700; color:#1e3a8a;">' + rankPs + '</span></div>' +
                (unit.phone ? '<div><strong>Phone:</strong> <span style="color:#2563eb; font-weight:bold;">' + unit.phone + '</span></div>' : '') +
                (unit.mandal ? '<div><strong>PS:</strong> ' + unit.mandal + ' PS</div>' : '') +
                '<div><strong>Status:</strong> <span style="font-weight:600; color:' + (unit.speedKmh > 0 ? '#16a34a' : '#d97706') + ';">' + speedText + '</span></div>' +
            '</div>';
}

function buildLivePartyPopupHtml(key, unit, meta) {
    const theme = getLivePartyCategoryTheme(unit.catKey);
    const phone = unit.phone || meta.phone || '';
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const rankPs = formatOfficerRankAndPs(unit.officer, unit.mandal, unit.unitName, meta && meta.route, unit.phone, key);
    let title = (unit.unitName || key);
    title = title.replace(/^(SSF|SF|RM|QRT)\s*:\s*\1\b/i, '$1').replace(/^Static-\d+\b/i, 'Static');
    
    const callBtn = cleanPhone ? '<a href="tel:' + cleanPhone + '" class="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm"><i class="fa-solid fa-phone"></i> Call</a>' : '';
    const waBtn = cleanPhone ? '<a href="https://wa.me/91' + cleanPhone + '" target="_blank" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>' : '';
    const navBtn = '<a href="https://www.google.com/maps/dir/?api=1&destination=' + unit.lat + ',' + unit.lng + '&travelmode=driving" target="_blank" class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm"><i class="fa-solid fa-diamond-turn-right text-emerald-400"></i> Navigate</a>';
    
    // Control Room targeted message button for this single officer
    const msgBtn = '<button type="button" onclick="openSelectiveOfficerMessageModal(\'' + key + '\')" class="px-2.5 py-1 bg-violet-600 hover:bg-violet-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer" title="Send targeted instruction to this officer"><i class="fa-solid fa-paper-plane text-amber-300"></i> Msg</button>';

    // Control Room Clear button for single officer
    const clearBtn = '<button type="button" onclick="clearSingleOfficer(\'' + key + '\')" class="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer" title="కంట్రోల్ రూమ్ నుండి ఈ ట్రాకింగ్‌ను తొలగించండి"><i class="fa-solid fa-trash-can"></i> Clear</button>';

    const timeDiff = Math.max(0, Math.round((Date.now() - (unit.lastUpdated || Date.now())) / 1000));
    const timeAgoText = timeDiff < 60 ? (timeDiff + 's ago') : (Math.round(timeDiff / 60) + 'm ago');

    return '<div class="p-2 space-y-2 text-slate-800 font-sans" style="min-width: 260px;">' +
                '<div class="flex items-center justify-between border-b pb-1.5" style="border-color:' + theme.color + ';">' +
                    '<span class="px-2 py-0.5 rounded font-bold text-xs text-white" style="background:' + theme.color + ';">' +
                        '<i class="fa-solid ' + theme.icon + ' mr-1"></i> ' + theme.label +
                    '</span>' +
                    '<span class="text-[11px] font-bold text-emerald-600 flex items-center gap-1">' +
                        '<span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block"></span> LIVE' +
                    '</span>' +
                '</div>' +

                '<div>' +
                    '<div class="text-sm font-black text-slate-900">' + title + '</div>' +
                    '<div class="text-xs text-slate-600 font-semibold">' + (unit.mandal ? unit.mandal + ' PS' : '') + '</div>' +
                '</div>' +

                '<div class="bg-slate-50 p-2 rounded border border-slate-200 text-xs space-y-1">' +
                    '<div><strong class="text-slate-700">Rank & PS:</strong> <span class="text-slate-900 font-bold">' + rankPs + '</span></div>' +
                    (unit.phone ? '<div><strong class="text-slate-700">Phone:</strong> <span class="text-blue-700 font-bold">' + unit.phone + '</span></div>' : '') +
                    (meta && meta.supporting ? '<div><strong class="text-slate-700">Supporting:</strong> <span class="text-slate-600">' + meta.supporting + '</span></div>' : '') +
                    (meta && meta.hq ? '<div><strong class="text-slate-700">HQ Staying Point:</strong> <span class="text-slate-800 font-semibold">' + meta.hq + '</span></div>' : '') +
                    (meta && meta.pollingStations ? '<div><strong class="text-slate-700">Stations Covered:</strong> <span class="text-purple-700 font-bold">' + meta.pollingStations + '</span></div>' : '') +
                '</div>' +

                '<div class="grid grid-cols-2 gap-1.5 text-[11px] bg-blue-50 p-1.5 rounded border border-blue-200 text-blue-900">' +
                    '<div><strong>Speed:</strong> ' + unit.speedKmh + ' km/h ' + (unit.isMoving ? '🟢 Moving' : '🟠 Stopped') + '</div>' +
                    '<div><strong>GPS Acc:</strong> ±' + Math.round(unit.accuracy) + 'm</div>' +
                    '<div class="col-span-2 text-slate-500 text-[10px]"><strong>Last Update:</strong> ' + timeAgoText + '</div>' +
                '</div>' +
                buildNearestStationsHtmlForOfficer(unit.lat, unit.lng, title, unit.catKey) +

                '<div class="flex items-center gap-1.5 pt-1 border-t border-slate-100 flex-wrap">' +
                    callBtn +
                    waBtn +
                    msgBtn +
                    navBtn +
                    clearBtn +
                '</div>' +
            '</div>';
}

function shouldShowLivePartyUnit(catKey, unit) {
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
}

// Checkbox change handler for individual category (Routes, SF, SSF, QRT, Reserve, Static)
window.onLivePartyCategoryCheckChange = function(catKey, isChecked) {
    const k = String(catKey || '').toUpperCase();
    if (!window.selectedLiveCategories) {
        window.selectedLiveCategories = { 'RM': true, 'SF': true, 'SSF': true, 'QRT': true, 'RESERVE': true, 'STATIC': true };
    }
    window.selectedLiveCategories[k] = !!isChecked;
    syncLivePartyCheckboxInputs();
    applyLivePartyCategoryFilter();
};

// Checkbox change handler for "All" (Controls the 157 Mobile Forces: RM, SF, SSF, QRT, Reserve)
window.toggleAllLivePartyCategories = function(isChecked) {
    const state = !!isChecked;
    window.selectedLiveCategories = {
        'RM': state,
        'SF': state,
        'SSF': state,
        'QRT': state,
        'RESERVE': state,
        'STATIC': true // Static remains on Map as requested
    };
    syncLivePartyCheckboxInputs();
    applyLivePartyCategoryFilter();
};

function syncLivePartyCheckboxInputs() {
    if (!window.selectedLiveCategories) return;
    const mobileCats = ['RM', 'SF', 'SSF', 'QRT', 'RESERVE'];
    let allChecked = true;
    let anyChecked = false;

    mobileCats.forEach(function(c) {
        const val = !!window.selectedLiveCategories[c];
        if (val) anyChecked = true;
        else allChecked = false;

        const kLower = c.toLowerCase();
        // Top bar checkbox
        const topCb = document.getElementById('live-check-party-' + kLower);
        if (topCb) topCb.checked = val;

        // Top bar label styling (highlight when checked)
        const topLbl = document.getElementById('live-label-party-' + kLower);
        if (topLbl) {
            if (val) {
                topLbl.classList.add('bg-slate-700', 'ring-1', 'ring-white/30');
            } else {
                topLbl.classList.remove('bg-slate-700', 'ring-1', 'ring-white/30');
            }
        }

        // Legend checkbox
        const legCb = document.getElementById('legend-check-party-' + kLower);
        if (legCb) legCb.checked = val;
    });

    // Legend static checkbox if present
    const legStatic = document.getElementById('legend-check-party-static');
    if (legStatic && window.selectedLiveCategories['STATIC'] !== undefined) {
        legStatic.checked = !!window.selectedLiveCategories['STATIC'];
    }

    const allCb = document.getElementById('live-check-party-all');
    if (allCb) {
        allCb.checked = allChecked;
        allCb.indeterminate = (!allChecked && anyChecked);
    }
}

function applyLivePartyCategoryFilter() {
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
}

window.setLivePartyCategory = function(catKey) {
    if (String(catKey).toUpperCase() === 'ALL') {
        window.toggleAllLivePartyCategories(true);
    } else {
        const target = String(catKey).toUpperCase();
        window.selectedLiveCategories = {
            'RM': target === 'RM',
            'SF': target === 'SF',
            'SSF': target === 'SSF',
            'QRT': target === 'QRT',
            'RESERVE': target === 'RESERVE',
            'STATIC': target === 'STATIC' || true
        };
        syncLivePartyCheckboxInputs();
        applyLivePartyCategoryFilter();
    }
};

window.fitAllActiveLiveUnits = function() {
    if (typeof liveMap === 'undefined' || !liveMap) return;
    const bounds = [];
    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        if (shouldShowLivePartyUnit(u.catKey) && u.lat && u.lng) {
            bounds.push([u.lat, u.lng]);
        }
    }
    if (bounds.length > 0) {
        liveMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
    } else {
        alert('ప్రస్తుతం ఎంచుకున్న కేటగిరీలో లైవ్ యూనిట్లు లేవు (No active live units transmitting).');
    }
};

// Clear Single Officer tracking from Control Room with Password Verification
window.clearSingleOfficer = function(key) {
    const enteredPassword = prompt('Control Room: Enter Password to clear Live Tracking for unit (' + key + '):');
    if (enteredPassword === null) {
        return; // User canceled
    }
    if (enteredPassword.trim().toLowerCase() !== 'police') {
        alert('Incorrect Password! Clear tracking canceled.');
        return;
    }

    const u = window.livePartyMarkers[key];
    const uPhone = (u && u.phone) || '';
    const cleanPh = String(uPhone).replace(/\D/g, '').slice(-10);
    const meta = (u && u.meta) ? u.meta : getPartyUnitMeta(key, cleanPh);
    const effId = (meta && meta.id) ? meta.id : key;
    const now = Date.now();

    // Record clear timestamp locally so retransmitted packets are dropped
    if (!window.clearedUnitsMap) window.clearedUnitsMap = {};
    window.clearedUnitsMap[effId] = now;
    if (key !== effId) window.clearedUnitsMap[key] = now;
    if (cleanPh) window.clearedUnitsMap['phone_' + cleanPh] = now;
    try {
        sessionStorage.setItem('gp_cleared_units', JSON.stringify(window.clearedUnitsMap));
    } catch(e) {}

    if (window.liveMqttClient && window.liveMqttClient.connected) {
        const controlTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/control_command';
        const generalTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/locations';
        const unitsSyncTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/units_sync';

        // 1. Send stop command to officer's phone (both unitId and phone)
        window.liveMqttClient.publish(controlTopic, JSON.stringify({
            action: 'clear_unit',
            unitId: effId,
            phone: cleanPh,
            timestamp: now
        }), { qos: 1 });

        // 2. Broadcast unit deletion to all peers/monitors
        window.liveMqttClient.publish(unitsSyncTopic, JSON.stringify({
            type: 'delete_unit',
            action: 'clear_unit',
            unitId: effId,
            phone: cleanPh,
            from: liveUserId,
            timestamp: now
        }), { qos: 1 });

        // 3. Purge all possible retained officer topics on broker
        const topicsToPurge = [
            'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/' + effId,
            'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/' + key
        ];
        if (cleanPh) {
            topicsToPurge.push('srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/phone_' + cleanPh);
            topicsToPurge.push('srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/' + cleanPh);
        }
        topicsToPurge.forEach(function(t) {
            window.liveMqttClient.publish(t, '', { qos: 1, retain: true });
        });

        // 4. Broadcast stopped state
        window.liveMqttClient.publish(generalTopic, JSON.stringify({
            type: 'location',
            unitId: effId,
            phone: cleanPh,
            status: 'stopped',
            lastUpdated: now
        }), { qos: 0 });
    }

    removeLivePartyUnit(effId);
    if (key !== effId) removeLivePartyUnit(key);
    if (cleanPh) removeLivePartyUnit('phone_' + cleanPh);
};

// Clear ALL Live Tracking from Control Room with Password Verification
window.clearAllLiveTracking = function() {
    const keys = Object.keys(window.livePartyMarkers);
    if (keys.length === 0) {
        alert('No active live units currently transmitting.');
        return;
    }
    const enteredPassword = prompt('Control Room: Enter Password to clear ALL Live Tracking units:');
    if (enteredPassword === null) {
        return; // User canceled
    }
    if (enteredPassword.trim().toLowerCase() !== 'police') {
        alert('Incorrect Password! Clear tracking canceled.');
        return;
    }

    const now = Date.now();
    if (!window.clearedUnitsMap) window.clearedUnitsMap = {};
    for (const k in window.livePartyMarkers) {
        window.clearedUnitsMap[k] = now;
    }
    try {
        sessionStorage.setItem('gp_cleared_units', JSON.stringify(window.clearedUnitsMap));
    } catch(e) {}

    if (window.liveMqttClient && window.liveMqttClient.connected) {
        const controlTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/control_command';
        const generalTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/locations';
        const unitsSyncTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/units_sync';

        window.liveMqttClient.publish(controlTopic, JSON.stringify({ action: 'clear_all', timestamp: now }), { qos: 1 });
        window.liveMqttClient.publish(unitsSyncTopic, JSON.stringify({ type: 'clear_all', action: 'clear_all', from: liveUserId, timestamp: now }), { qos: 1 });

        // Collect all keys from live markers and metadata to ensure broker retained messages are fully wiped
        const allKeysToClear = new Set(Object.keys(window.livePartyMarkers));
        if (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) {
            window.ROUTE_MOBILES_DATA.forEach(function(u) {
                if (u && (u.id || u.unitId)) allKeysToClear.add(u.id || u.unitId);
                if (u && u.phone) {
                    const clean = String(u.phone).replace(/\D/g, '').slice(-10);
                    if (clean) {
                        allKeysToClear.add('phone_' + clean);
                        allKeysToClear.add(clean);
                    }
                }
            });
        }

        allKeysToClear.forEach(function(k) {
            const officerTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/officer/' + k;
            window.liveMqttClient.publish(officerTopic, '', { qos: 1, retain: true });
            window.liveMqttClient.publish(generalTopic, JSON.stringify({ type: 'location', unitId: k, status: 'stopped', lastUpdated: now }), { qos: 0 });
        });
    }

    clearAllLiveTrackingLocally();
};

function clearAllLiveTrackingLocally() {
    if (window.livePartyMarkersGroup) {
        window.livePartyMarkersGroup.clearLayers();
    }
    window.livePartyMarkers = {};
    updateLivePartyCounter();
    try {
        localStorage.removeItem('gp_live_units_cache');
    } catch(e) {}
}

function updateLivePartyCounter() {
    const activeMobileSet = getActiveMobileUnitsSet();
    const el = document.getElementById('live-party-active-count');
    if (el) el.innerText = activeMobileSet.size;
}

function saveLiveUnitsToCache() {
    try {
        const cache = {};
        const now = Date.now();
        for (const k in window.livePartyMarkers) {
            const u = window.livePartyMarkers[k];
            const lastTime = Number(u.lastUpdated || 0);
            if (lastTime > 0 && (now - lastTime) <= LIVE_UNIT_EXPIRY_MS) {
                cache[k] = {
                    unitId: k,
                    latitude: u.lat,
                    longitude: u.lng,
                    speed: (u.speedKmh || 0) / 3.6,
                    bearing: u.bearing,
                    accuracy: u.accuracy,
                    isMoving: u.isMoving,
                    categoryKey: u.catKey,
                    mandal: u.mandal,
                    unitName: u.unitName,
                    officer: u.officer,
                    phone: u.phone,
                    lastUpdated: u.lastUpdated
                };
            }
        }
        localStorage.setItem('gp_live_units_cache', JSON.stringify(cache));
    } catch(e) {}
}

function restoreLiveUnitsFromCache() {
    try {
        const cachedStr = localStorage.getItem('gp_live_units_cache');
        if (!cachedStr) return;
        const cached = JSON.parse(cachedStr);
        const now = Date.now();
        const seenOfficialIds = new Set();
        const cleanedCache = {};

        for (const k in cached) {
            const u = cached[k];
            let lastTime = Number(u.lastUpdated || u.timestamp || 0);
            if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
            // Purge expired units
            if (lastTime <= 0 || (now - lastTime) > LIVE_UNIT_EXPIRY_MS) {
                continue;
            }

            const meta = getPartyUnitMeta(k, u.phone);
            if (!meta || !meta.id) {
                // Strictly Phase-2 only: purge units not in current 2. Force - GP Election Phase-2-2026 on 28-11-2026 Excel sheet
                continue;
            }
            const effId = meta.id;

            // Deduplicate by official unit ID
            if (seenOfficialIds.has(effId)) {
                continue;
            }
            seenOfficialIds.add(effId);
            cleanedCache[effId] = u;
            updateLivePartyUnitOnMap(effId, u);
        }
        localStorage.setItem('gp_live_units_cache', JSON.stringify(cleanedCache));
    } catch(e) {
        console.warn('Error restoring live units cache:', e);
    }
}

// Background cleanup: continuously prunes inactive units that have not transmitted in >24 hours
function pruneStaleLiveUnits() {
    if (!window.livePartyMarkers) return;
    const now = Date.now();
    let changed = false;
    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        let lastTime = Number(u.lastUpdated || 0);
        if (lastTime > 0 && lastTime < 1e11) lastTime *= 1000;
        if (lastTime > 0 && (now - lastTime) > LIVE_UNIT_EXPIRY_MS) {
            if (window.livePartyMarkersGroup) {
                if (u.marker) window.livePartyMarkersGroup.removeLayer(u.marker);
                if (u.circle) window.livePartyMarkersGroup.removeLayer(u.circle);
            }
            delete window.livePartyMarkers[k];
            changed = true;
        }
    }
    if (changed) {
        updateLivePartyCounter();
        saveLiveUnitsToCache();
    }
}

if (window._liveUnitsPruneInterval) clearInterval(window._liveUnitsPruneInterval);
window._liveUnitsPruneInterval = setInterval(pruneStaleLiveUnits, 5000);

// Broadcast active units snapshot to newly connected Control Room clients
function broadcastActiveUnitsSnapshot() {
    if (!window.liveMqttClient || !window.liveMqttClient.connected) return;
    const now = Date.now();
    const activeUnits = {};
    let count = 0;
    for (const k in window.livePartyMarkers) {
        const u = window.livePartyMarkers[k];
        const lastTime = Number(u.lastUpdated || 0);
        if (lastTime > 0 && (now - lastTime) <= LIVE_UNIT_EXPIRY_MS) {
            activeUnits[k] = {
                unitId: k,
                latitude: u.lat,
                longitude: u.lng,
                speed: (u.speedKmh || 0) / 3.6,
                bearing: u.bearing,
                accuracy: u.accuracy,
                isMoving: u.isMoving,
                categoryKey: u.catKey,
                mandal: u.mandal,
                unitName: u.unitName,
                officer: u.officer,
                phone: u.phone,
                lastUpdated: u.lastUpdated
            };
            count++;
        }
    }
    if (count > 0) {
        const syncUnitsTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/units_sync';
        window.liveMqttClient.publish(syncUnitsTopic, JSON.stringify({
            type: 'units_snapshot',
            from: liveUserId,
            timestamp: now,
            units: activeUnits
        }), { qos: 0 });
    }
}


// ================= EXPORT LIVE & OFFLINE OFFICERS REPORT TO EXCEL =================
window.exportLiveOfficersToExcel = async function() {
    const btn = document.getElementById('btn-export-live-officers');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Generating Excel...';

    try {
        if (typeof XLSX === 'undefined') {
            await new Promise(function(resolve, reject) {
                const script = document.createElement('script');
                script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
                script.onload = resolve;
                script.onerror = function() { reject(new Error('Network error loading XLSX')); };
                document.head.appendChild(script);
            });
        }

        const dataList = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
        const liveMarkers = window.livePartyMarkers || {};

        const processedKeys = {};
        const allRecords = [];

        dataList.forEach(function(u) {
            const key = u.id || u.unitId;
            processedKeys[String(key || '').trim().toLowerCase()] = true;

            const liveUnit = liveMarkers[key] || 
                             liveMarkers[String(key).toLowerCase()] || 
                             liveMarkers[String(key).toUpperCase()] || 
                             null;

            const isOnline = !!liveUnit && ((Date.now() - (liveUnit.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS);
            let speedText = '-';
            let moveStatus = isOnline ? 'STATIONARY' : 'OFFLINE';
            let latText = '-';
            let lngText = '-';
            let lastSeenText = 'Offline / Not Connected';
            let mapsLink = '-';

            if (isOnline) {
                const speedKmh = typeof liveUnit.speedKmh !== 'undefined' ? liveUnit.speedKmh : 0;
                speedText = speedKmh + ' KM/H';
                moveStatus = liveUnit.isMoving || speedKmh >= 2 ? 'MOVING' : 'STATIONARY';
                latText = liveUnit.lat ? Number(liveUnit.lat).toFixed(6) : '-';
                lngText = liveUnit.lng ? Number(liveUnit.lng).toFixed(6) : '-';

                if (liveUnit.lastUpdated) {
                    const diffSec = Math.max(0, Math.round((Date.now() - liveUnit.lastUpdated) / 1000));
                    lastSeenText = diffSec < 60 ? (diffSec + ' sec ago') : (Math.round(diffSec / 60) + ' min ago');
                } else {
                    lastSeenText = 'Online (Live)';
                }

                if (liveUnit.lat && liveUnit.lng) {
                    mapsLink = 'https://www.google.com/maps?q=' + liveUnit.lat + ',' + liveUnit.lng;
                }
            }

            allRecords.push({
                isOnline: isOnline,
                record: {
                    'Status': isOnline ? 'ONLINE' : 'OFFLINE',
                    'Party Category': u.category || u.categoryKey || 'Route Mobiles',
                    'Unit Name / Route': u.unitName || u.route || '-',
                    'Police Station / Mandal': u.mandal || '-',
                    'Headquarters': u.hq || u.route || '-',
                    'Officer Name & Rank': u.officer || '-',
                    'Officer Mobile No': u.phone || '-',
                    'Supporting Staff': u.supporting || '-',
                    'Assigned Polling Stations': u.pollingStations || '-',
                    'Movement Status': moveStatus,
                    'Speed (KM/H)': speedText,
                    'Latitude': latText,
                    'Longitude': lngText,
                    'Last Update Time': lastSeenText,
                    'Live Location Link': mapsLink
                }
            });
        });

        // Add any active live units transmitting ad-hoc not found in the initial data
        for (const k in liveMarkers) {
            const cleanK = String(k || '').trim().toLowerCase();
            if (!processedKeys[cleanK]) {
                const liveUnit = liveMarkers[k];
                const isOnline = (Date.now() - (liveUnit.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS;
                if (!isOnline) continue;
                const speedKmh = liveUnit.speedKmh || 0;
                allRecords.push({
                    isOnline: true,
                    record: {
                        'Status': 'ONLINE',
                        'Party Category': liveUnit.catKey || 'Live Party',
                        'Unit Name / Route': liveUnit.unitName || k,
                        'Police Station / Mandal': liveUnit.mandal || '-',
                        'Headquarters': '-',
                        'Officer Name & Rank': liveUnit.officer || 'Officer',
                        'Officer Mobile No': liveUnit.phone || '-',
                        'Supporting Staff': '-',
                        'Assigned Polling Stations': '-',
                        'Movement Status': liveUnit.isMoving || speedKmh >= 2 ? 'MOVING' : 'STATIONARY',
                        'Speed (KM/H)': speedKmh + ' KM/H',
                        'Latitude': liveUnit.lat ? Number(liveUnit.lat).toFixed(6) : '-',
                        'Longitude': liveUnit.lng ? Number(liveUnit.lng).toFixed(6) : '-',
                        'Last Update Time': 'Online (Live)',
                        'Live Location Link': liveUnit.lat && liveUnit.lng ? ('https://www.google.com/maps?q=' + liveUnit.lat + ',' + liveUnit.lng) : '-'
                    }
                });
            }
        }

        // Sort so ONLINE units are at the top
        allRecords.sort(function(a, b) {
            if (a.isOnline === b.isOnline) return 0;
            return a.isOnline ? -1 : 1;
        });

        const allRows = allRecords.map(function(r, idx) {
            const item = { 'S.No': idx + 1 };
            for (const key in r.record) item[key] = r.record[key];
            return item;
        });

        const onlineRows = allRecords.filter(function(r) { return r.isOnline; }).map(function(r, idx) {
            const item = { 'S.No': idx + 1 };
            for (const key in r.record) item[key] = r.record[key];
            return item;
        });

        const offlineRows = allRecords.filter(function(r) { return !r.isOnline; }).map(function(r, idx) {
            const item = { 'S.No': idx + 1 };
            for (const key in r.record) item[key] = r.record[key];
            return item;
        });

        const wb = XLSX.utils.book_new();

        const wsAll = XLSX.utils.json_to_sheet(allRows);
        XLSX.utils.book_append_sheet(wb, wsAll, 'All Officers (' + allRows.length + ')');

        const wsOnline = XLSX.utils.json_to_sheet(onlineRows.length > 0 ? onlineRows : [{ 'Message': 'No officers currently transmitting live.' }]);
        XLSX.utils.book_append_sheet(wb, wsOnline, 'Online (' + onlineRows.length + ')');

        const wsOffline = XLSX.utils.json_to_sheet(offlineRows);
        XLSX.utils.book_append_sheet(wb, wsOffline, 'Offline (' + offlineRows.length + ')');

        // Auto-fit column widths
        [wsAll, wsOnline, wsOffline].forEach(function(ws) {
            if (!ws['!ref']) return;
            const range = XLSX.utils.decode_range(ws['!ref']);
            const colWidths = [];
            for (let C = range.s.c; C <= range.e.c; ++C) {
                let maxLen = 12;
                for (let R = range.s.r; R <= range.e.r; ++R) {
                    const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                    if (cell && cell.v) {
                        const len = String(cell.v).length;
                        if (len > maxLen) maxLen = Math.min(len, 40);
                    }
                }
                colWidths.push({ wch: maxLen + 2 });
            }
            ws['!cols'] = colWidths;
        });

        const now = new Date();
        const pad = function(n) { return (n < 10 ? '0' : '') + n; };
        const fileDate = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + '_' + pad(now.getHours()) + '-' + pad(now.getMinutes());
        const fileName = 'Srikakulam_Police_Officers_Status_' + fileDate + '.xlsx';

        XLSX.writeFile(wb, fileName);

        alert('Excel Exported Successfully!\n\nTotal Officers: ' + allRows.length + '\nOnline: ' + onlineRows.length + '\nOffline: ' + offlineRows.length + '\n\nFile: ' + fileName);
    } catch (err) {
        console.error('Error exporting officers excel:', err);
        alert('Failed to export Excel report: ' + err.message);
    } finally {
        if (btn) btn.innerHTML = origHtml;
    }
};

// =============================================================
// Live Officer Messages & SOS Alert System for Control Room
// =============================================================

window.liveOfficerMessages = [];
window.currentOfficerMsgFilter = 'ALL';
let liveOfficerToastTimer = null;

let broadcastHistoryTimer = null;
function queueBroadcastMessagesHistory() {
    if (broadcastHistoryTimer) clearTimeout(broadcastHistoryTimer);
    broadcastHistoryTimer = setTimeout(broadcastMessagesHistory, 400);
}

function broadcastMessagesHistory() {
    if (!window.liveMqttClient || !window.liveMqttClient.connected) return;
    try {
        const historyTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/messages_history';
        const packet = JSON.stringify(window.liveOfficerMessages || []);
        window.liveMqttClient.publish(historyTopic, packet, { qos: 1, retain: true });
    } catch (e) {
        console.warn('Failed to broadcast messages history:', e);
    }
}

function getDeletedMessageIds() {
    try {
        const raw = localStorage.getItem('gp_deleted_msg_ids');
        if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
                // Only keep explicit unique message IDs (e.g. msg_...)
                return new Set(list.filter(id => typeof id === 'string' && id.startsWith('msg_')));
            }
        }
    } catch (e) {}
    return new Set();
}

function saveDeletedMessageIds(delSet) {
    try {
        const arr = Array.from(delSet || []).filter(id => typeof id === 'string' && id.startsWith('msg_'));
        localStorage.setItem('gp_deleted_msg_ids', JSON.stringify(arr));
    } catch (e) {}
}

function isMessageDeleted(m, delSet) {
    if (!m) return false;
    const mId = String(m.id || m.msgId || '');
    if (mId === 'msg_seed_1' || mId === 'msg_seed_2' || mId.indexOf('msg_seed') !== -1) return true;
    if (!delSet || delSet.size === 0) return false;
    return delSet.has(mId);
}

function handleIncomingMessagesHistory(payload) {
    if (!payload) return;
    const incomingList = Array.isArray(payload) ? payload : (payload.messages && Array.isArray(payload.messages) ? payload.messages : null);
    if (!Array.isArray(incomingList)) return;

    if (!Array.isArray(window.liveOfficerMessages)) window.liveOfficerMessages = [];

    const deletedIds = getDeletedMessageIds();
    const existingMap = new Map();
    window.liveOfficerMessages.forEach(m => {
        const key = m.id || m.msgId || (m.unitId + '_' + m.timestamp + '_' + m.message);
        existingMap.set(key, m);
    });

    let hasChange = false;
    incomingList.forEach(m => {
        if (isMessageDeleted(m, deletedIds)) {
            return; // Never re-add deleted or mock seed messages
        }
        const key = m.id || m.msgId || (m.unitId + '_' + m.timestamp + '_' + m.message);
        if (!existingMap.has(key)) {
            window.liveOfficerMessages.push(m);
            existingMap.set(key, m);
            hasChange = true;
        } else {
            const local = existingMap.get(key);
            if (m.replies && Array.isArray(m.replies) && (!local.replies || m.replies.length > local.replies.length)) {
                local.replies = m.replies;
                hasChange = true;
            }
        }
    });

    window.liveOfficerMessages = window.liveOfficerMessages.filter(function(m) {
        return !isMessageDeleted(m, deletedIds);
    });
    window.liveOfficerMessages.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (window.liveOfficerMessages.length > 150) {
        window.liveOfficerMessages = window.liveOfficerMessages.slice(0, 150);
    }

    try {
        localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
    } catch (e) {}

    updateOfficerMessageBadge();
    const modal = document.getElementById('officer-messages-modal');
    if (modal && !modal.classList.contains('hidden')) {
        renderOfficerMessagesList();
    }
}

function initOfficerMessagesStorage() {
    const deletedIds = getDeletedMessageIds();
    // Mark seeded as true so mock seed data is NEVER re-created
    try {
        localStorage.setItem('gp_messages_seeded', 'true');
    } catch (e) {}

    try {
        const raw = localStorage.getItem('gp_officer_messages');
        if (raw !== null) {
            const parsed = JSON.parse(raw);
            window.liveOfficerMessages = Array.isArray(parsed) ? parsed : [];
        } else {
            window.liveOfficerMessages = [];
        }
    } catch (e) {
        window.liveOfficerMessages = [];
    }

    // Filter out any messages that were deleted or mock messages
    if (Array.isArray(window.liveOfficerMessages)) {
        window.liveOfficerMessages = window.liveOfficerMessages.filter(function(m) {
            return !isMessageDeleted(m, deletedIds);
        });
    }

    try {
        localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
    } catch (e) {}

    updateOfficerMessageBadge();
}

function updateOfficerMessageBadge() {
    const badge = document.getElementById('live-msg-badge');
    const headerBadge = document.getElementById('header-live-msg-badge');
    const headerBell = document.getElementById('header-icon-msg-bell');
    const bellIcon = document.getElementById('icon-msg-bell');

    const msgs = Array.isArray(window.liveOfficerMessages) ? window.liveOfficerMessages : [];
    const unreadCount = msgs.filter(function(m) { return !m.read; }).length;
    const totalCount = msgs.length;

    if (badge) {
        if (unreadCount > 0) {
            badge.innerText = unreadCount + ' NEW';
            badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-600 text-white shadow-md animate-pulse border border-rose-300';
            if (bellIcon) bellIcon.className = 'fa-solid fa-bell text-amber-300 animate-bounce';
        } else if (totalCount > 0) {
            badge.innerText = totalCount;
            badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-900 text-indigo-200 border border-indigo-400/40 shadow-xs';
            if (bellIcon) bellIcon.className = 'fa-solid fa-bell text-slate-300';
        } else {
            badge.innerText = '0';
            badge.className = 'px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-700 text-slate-300 shadow-xs';
            if (bellIcon) bellIcon.className = 'fa-solid fa-bell text-slate-400';
        }
    }

    if (headerBadge) {
        if (unreadCount > 0) {
            headerBadge.innerText = unreadCount;
            headerBadge.className = 'px-1.5 py-0.2 rounded-full text-[10px] font-black bg-rose-500 text-white shadow-xs animate-pulse';
            if (headerBell) headerBell.className = 'fa-solid fa-bell text-amber-300 animate-bounce';
        } else {
            headerBadge.innerText = totalCount;
            headerBadge.className = 'px-1.5 py-0.2 rounded-full text-[10px] font-black bg-slate-700 text-slate-200 shadow-xs';
            if (headerBell) headerBell.className = 'fa-solid fa-bell text-slate-300';
        }
    }
}

function playOfficerAudioAlert(isUrgent) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;

        if (isUrgent) {
            // High-pitched 3-cycle emergency police siren sound
            for (let i = 0; i < 3; i++) {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sawtooth';
                const startTime = now + (i * 0.45);
                osc.frequency.setValueAtTime(750, startTime);
                osc.frequency.exponentialRampToValueAtTime(1400, startTime + 0.22);
                osc.frequency.exponentialRampToValueAtTime(750, startTime + 0.44);

                gain.gain.setValueAtTime(0.35, startTime);
                gain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.44);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startTime);
                osc.stop(startTime + 0.45);
            }
        } else {
            // Pleasant high-two-tone notification chime
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(587.33, now);
            osc.frequency.setValueAtTime(880, now + 0.16);

            gain.gain.setValueAtTime(0.28, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.55);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.55);
        }
    } catch (e) {
        console.log('Audio notification prevented by browser policy:', e);
    }
}

function handleIncomingOfficerMessage(payload) {
    if (!payload || !payload.message) return;
    const msgText = String(payload.message).trim();
    if (!msgText) return;

    // Filter obsolete mock seed test messages only
    const testId = String(payload.id || payload.msgId || '');
    if (testId === 'msg_seed_1' || testId === 'msg_seed_2') return;

    const unitKey = payload.unitId || payload.id || '';
    const meta = getPartyUnitMeta(unitKey) || {};
    const officer = payload.officer || payload.name || meta.officer || 'Police Officer';
    const phone = payload.phone || meta.phone || '';
    const unitName = payload.unitName || meta.unitName || unitKey || 'Duty Unit';
    const mandal = payload.mandal || meta.mandal || '';
    const categoryKey = (payload.categoryKey || meta.categoryKey || 'RM').toUpperCase();
    const lat = parseFloat(payload.latitude || payload.lat || 0);
    const lng = parseFloat(payload.longitude || payload.lng || 0);
    const priority = (payload.priority || (msgText.toLowerCase().includes('emergency') || msgText.toLowerCase().includes('sos') ? 'URGENT' : 'NORMAL')).toUpperCase();
    const timestamp = payload.timestamp || Date.now();

    const incomingId = payload.msgId || payload.id || ('msg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));

    // Prevent duplicate spam packets within 4 seconds or same msgId
    const isDuplicate = (window.liveOfficerMessages || []).some(function(m) {
        if (incomingId && (m.id === incomingId || m.msgId === incomingId)) return true;
        return m.unitId === unitKey && m.message === msgText && Math.abs((m.timestamp || 0) - timestamp) < 4000;
    });
    if (isDuplicate) return;

    const msgObj = {
        id: incomingId,
        msgId: incomingId,
        unitId: unitKey,
        unitName: unitName,
        categoryKey: categoryKey,
        mandal: mandal,
        officer: officer,
        phone: phone,
        message: msgText,
        priority: priority,
        lat: isNaN(lat) ? 0 : lat,
        lng: isNaN(lng) ? 0 : lng,
        timestamp: timestamp,
        read: false
    };

    if (!Array.isArray(window.liveOfficerMessages)) window.liveOfficerMessages = [];
    window.liveOfficerMessages.unshift(msgObj);
    if (window.liveOfficerMessages.length > 150) {
        window.liveOfficerMessages = window.liveOfficerMessages.slice(0, 150);
    }

    try {
        localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
    } catch (e) {}

    // Audio & Badge immediately updated without delay
    playOfficerAudioAlert(priority === 'URGENT');
    updateOfficerMessageBadge();

    // Show floating banner toast on Live Route Map
    showLiveOfficerToast(msgObj);
    queueBroadcastMessagesHistory();

    // Auto-locate on Live Route Map if URGENT / SOS
    if (priority === 'URGENT' && msgObj.lat && msgObj.lng && typeof locateOfficerOnLiveMap === 'function') {
        try {
            locateOfficerOnLiveMap(msgObj.lat, msgObj.lng, msgObj.unitName, msgObj.officer, msgObj.phone, msgObj.message);
        } catch(e) {}
    }

    const modal = document.getElementById('officer-messages-modal');
    if (modal && !modal.classList.contains('hidden')) {
        renderOfficerMessagesList();
    }
}

window.showLiveOfficerToast = function(msg) {
    const toast = document.getElementById('live-officer-alert-toast');
    if (!toast) return;

    if (liveOfficerToastTimer) {
        clearTimeout(liveOfficerToastTimer);
        liveOfficerToastTimer = null;
    }

    const isUrgent = msg.priority === 'URGENT';
    const badgeColor = isUrgent ? 'bg-rose-600 text-white animate-pulse' : 'bg-amber-500 text-slate-950';
    const borderColor = isUrgent ? 'border-rose-500 ring-2 ring-rose-500/50' : 'border-amber-400';
    const tagText = isUrgent ? '<i class="fa-solid fa-triangle-exclamation mr-1 text-rose-400"></i> EMERGENCY SOS ALERT' : '<i class="fa-solid fa-bell mr-1 text-amber-300"></i> OFFICER LIVE MESSAGE';

    let actionsHtml = '';
    if (msg.lat && msg.lng) {
        actionsHtml += `<button type="button" onclick="locateOfficerOnLiveMap(${msg.lat}, ${msg.lng}, '${escapeHtml(msg.unitName)}', '${escapeHtml(msg.officer)}', '${escapeHtml(msg.phone)}', '${escapeHtml(msg.message)}')" class="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1 shadow cursor-pointer transition">
            <i class="fa-solid fa-location-crosshairs text-blue-200"></i> Locate on Map
        </button>`;
    }

    if (msg.phone) {
        actionsHtml += `<a href="tel:${msg.phone}" class="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 shadow transition">
            <i class="fa-solid fa-phone"></i> Call
        </a>`;
        actionsHtml += `<a href="https://wa.me/91${msg.phone}" target="_blank" class="px-2.5 py-1 rounded bg-green-700 hover:bg-green-600 text-white font-bold text-xs flex items-center gap-1 shadow transition">
            <i class="fa-brands fa-whatsapp"></i> WhatsApp
        </a>`;
    }

    actionsHtml += `<button type="button" onclick="openControlReplyModal('${escapeHtml(msg.unitId)}', '${escapeHtml(msg.officer)}', '${escapeHtml(msg.unitName)}', '${escapeHtml(msg.phone)}', '${escapeHtml(msg.message)}')" class="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1 shadow cursor-pointer transition">
        <i class="fa-solid fa-reply"></i> Reply
    </button>`;

    toast.className = `absolute top-4 left-1/2 -translate-x-1/2 z-[2000] max-w-lg w-[94%] sm:w-auto min-w-[340px] bg-slate-950/95 text-white p-3.5 rounded-xl shadow-2xl border-2 ${borderColor} backdrop-blur-md transition-all duration-300 block`;

    toast.innerHTML = `
        <div class="flex items-start justify-between gap-2 border-b border-slate-800 pb-2 mb-2">
            <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-black tracking-wide uppercase ${badgeColor}">
                    ${tagText}
                </span>
                <span class="text-[11px] text-slate-400 font-semibold">Just now</span>
            </div>
            <button type="button" onclick="closeLiveOfficerToast()" class="text-slate-400 hover:text-white text-base leading-none p-1 cursor-pointer">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
        <div class="mb-2">
            <div class="font-bold text-white text-sm flex items-center gap-1.5">
                <i class="fa-solid fa-user-shield text-blue-400"></i>
                <span>${escapeHtml(msg.officer)}</span>
                ${msg.phone ? `<span class="text-xs text-amber-300 font-normal">(${escapeHtml(msg.phone)})</span>` : ''}
            </div>
            <div class="text-xs text-slate-300 mt-0.5 font-medium">
                ${escapeHtml(msg.unitName)} ${msg.mandal ? '| ' + escapeHtml(msg.mandal) : ''}
            </div>
            <div class="mt-2 p-2 bg-slate-900 border border-slate-700 rounded-lg text-xs font-semibold text-amber-200 leading-relaxed">
                "${escapeHtml(msg.message)}"
            </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1">
            <div class="flex items-center gap-1.5">
                ${actionsHtml}
            </div>
            <button type="button" onclick="openOfficerMessagesModal(); closeLiveOfficerToast();" class="text-xs text-slate-400 hover:text-slate-200 underline decoration-dotted font-medium">
                View All (${(window.liveOfficerMessages || []).length})
            </button>
        </div>
    `;

    liveOfficerToastTimer = setTimeout(function() {
        closeLiveOfficerToast();
    }, isUrgent ? 22000 : 15000);
};

window.closeLiveOfficerToast = function() {
    const toast = document.getElementById('live-officer-alert-toast');
    if (toast) toast.classList.add('hidden');
    if (liveOfficerToastTimer) {
        clearTimeout(liveOfficerToastTimer);
        liveOfficerToastTimer = null;
    }
};

window.locateOfficerOnLiveMap = function(lat, lng, unitName, officer, phone, message) {
    if (typeof liveMap === 'undefined' || !liveMap) {
        alert('Live Route Map is not ready yet.');
        return;
    }

    const nLat = parseFloat(lat);
    const nLng = parseFloat(lng);
    if (isNaN(nLat) || isNaN(nLng) || nLat === 0 || nLng === 0) {
        alert('GPS coordinates are not available for this officer message yet.');
        return;
    }

    if (typeof switchTab === 'function') {
        switchTab('livemap');
    }

    closeOfficerMessagesModal();
    closeLiveOfficerToast();

    liveMap.flyTo([nLat, nLng], 16, {
        animate: true,
        duration: 1.2
    });

    if (window._officerSosPulseLayer) {
        try { liveMap.removeLayer(window._officerSosPulseLayer); } catch (e) {}
    }

    const pulseIcon = L.divIcon({
        className: 'officer-sos-pulse-container',
        html: `
            <div style="position:relative; width:44px; height:44px; display:flex; align-items:center; justify-content:center;">
                <div style="position:absolute; width:100%; height:100%; border-radius:50%; background:rgba(239, 68, 68, 0.4); animation: ping 1.2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
                <div style="position:absolute; width:34px; height:34px; border-radius:50%; background:#ef4444; border:2.5px solid #ffffff; box-shadow: 0 4px 14px rgba(0,0,0,0.5); display:flex; align-items:center; justify-content:center; color:white; font-size:15px;">
                    <i class="fa-solid fa-bullhorn"></i>
                </div>
            </div>
        `,
        iconSize: [44, 44],
        iconAnchor: [22, 22]
    });

    window._officerSosPulseLayer = L.marker([nLat, nLng], { icon: pulseIcon, zIndexOffset: 2500 }).addTo(liveMap);

    const safeOfficer = escapeHtml(officer || 'Police Officer');
    const safeUnit = escapeHtml(unitName || 'Duty Force');
    const safeMsg = escapeHtml(message || '');
    const safePhone = escapeHtml(phone || '');

    const popupHtml = `
        <div style="font-family: inherit; font-size: 12px; line-height: 1.4; min-width: 210px; max-width: 280px; padding: 2px;">
            <div style="background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%); color: white; padding: 5px 8px; border-radius: 6px; font-weight: bold; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between;">
                <span style="display:flex; align-items:center; gap:5px;"><i class="fa-solid fa-triangle-exclamation"></i> Officer Alert</span>
                <span style="font-size:10px; opacity:0.9;">Live GPS</span>
            </div>
            <div style="font-weight: 800; color: #0f172a; font-size: 13px;">${safeOfficer}</div>
            <div style="color: #64748b; font-size: 11px; margin-bottom: 4px;">${safeUnit}</div>
            <div style="background: #f8fafc; border: 1.5px solid #cbd5e1; padding: 6px 8px; border-radius: 6px; margin: 6px 0; color: #1e293b; font-weight: 600;">
                "${safeMsg}"
            </div>
            <div style="display: flex; gap: 6px; margin-top: 6px;">
                ${safePhone ? `<a href="tel:${safePhone}" style="flex:1; text-align:center; background:#2563eb; color:white; padding:5px 8px; border-radius:5px; text-decoration:none; font-size:11px; font-weight:bold;"><i class="fa-solid fa-phone"></i> Call</a>` : ''}
                ${safePhone ? `<a href="https://wa.me/91${safePhone}" target="_blank" style="flex:1; text-align:center; background:#16a34a; color:white; padding:5px 8px; border-radius:5px; text-decoration:none; font-size:11px; font-weight:bold;"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}
            </div>
        </div>
    `;

    window._officerSosPulseLayer.bindPopup(popupHtml, { autoPan: true, closeButton: true }).openPopup();

    setTimeout(function() {
        if (window._officerSosPulseLayer) {
            try { liveMap.removeLayer(window._officerSosPulseLayer); } catch (e) {}
            window._officerSosPulseLayer = null;
        }
    }, 25000);
};

window.openOfficerMessagesModal = function() {
    const modal = document.getElementById('officer-messages-modal');
    if (!modal) return;
    modal.classList.remove('hidden');

    if (Array.isArray(window.liveOfficerMessages)) {
        window.liveOfficerMessages.forEach(function(m) { m.read = true; });
        try {
            localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
        } catch (e) {}
    }
    updateOfficerMessageBadge();
    renderOfficerMessagesList();
};

window.closeOfficerMessagesModal = function() {
    const modal = document.getElementById('officer-messages-modal');
    if (modal) modal.classList.add('hidden');
};

function verifyPolicePassword() {
    const pwd = prompt("Enter Password to delete message(s):");
    if (pwd === null) return false;
    if (pwd.trim().toLowerCase() !== 'police') {
        alert("Incorrect Password! Access Denied.");
        return false;
    }
    return true;
}

window.toggleSelectAllOfficerMessages = function(checked) {
    const cbs = document.querySelectorAll('.officer-msg-cb');
    cbs.forEach(function(cb) { cb.checked = !!checked; });
};

function syncMessagesAfterDeletion(delSet) {
    if (!delSet) delSet = getDeletedMessageIds();
    saveDeletedMessageIds(delSet);

    try {
        localStorage.setItem('gp_messages_seeded', 'true');
        localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages || []));
    } catch (e) {}

    const remaining = window.liveOfficerMessages || [];
    if (window.liveMqttClient && window.liveMqttClient.connected) {
        try {
            const delTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/messages_delete';
            window.liveMqttClient.publish(delTopic, JSON.stringify({ action: 'delete_messages', ids: Array.from(delSet), remaining: remaining }), { qos: 1 });
            window.liveMqttClient.publish('srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/messages_history', JSON.stringify(remaining), { qos: 1, retain: true });
        } catch (e) {}
    } else {
        window._pendingHistoryBroadcast = true;
    }
    updateOfficerMessageBadge();
    renderOfficerMessagesList();
    const selectAll = document.getElementById('officer-msg-select-all');
    if (selectAll) selectAll.checked = false;
}

window.deleteSingleOfficerMessage = function(msgId) {
    if (!msgId) return;
    if (!verifyPolicePassword()) return;

    const delSet = getDeletedMessageIds();
    const targetIdStr = String(msgId);
    delSet.add(targetIdStr);

    window.liveOfficerMessages = (window.liveOfficerMessages || []).filter(function(m) {
        const id = String(m.id || m.msgId || '');
        return id !== targetIdStr;
    });

    syncMessagesAfterDeletion(delSet);
    alert("Message deleted successfully.");
};

window.deleteSelectedOfficerMessages = function() {
    const cbs = document.querySelectorAll('.officer-msg-cb:checked');
    if (!cbs || cbs.length === 0) {
        alert("Please select at least one message checkbox to delete, or click the Delete button on the specific message.");
        return;
    }
    if (!verifyPolicePassword()) return;

    const selectedIds = new Set(Array.from(cbs).map(function(cb) { return String(cb.value); }));
    const count = selectedIds.size;
    const delSet = getDeletedMessageIds();
    selectedIds.forEach(function(id) { delSet.add(String(id)); });

    window.liveOfficerMessages = (window.liveOfficerMessages || []).filter(function(m) {
        const id = String(m.id || m.msgId || '');
        return !selectedIds.has(id);
    });

    syncMessagesAfterDeletion(delSet);
    alert(count + " message(s) deleted successfully.");
};

window.clearOfficerMessages = function() {
    window.deleteSelectedOfficerMessages();
};

window.setOfficerMessageFilter = function(filter) {
    window.currentOfficerMsgFilter = filter || 'ALL';
    ['all', 'urgent', 'normal'].forEach(function(f) {
        const btn = document.getElementById('btn-msg-tab-' + f);
        if (btn) {
            if (f.toUpperCase() === window.currentOfficerMsgFilter) {
                btn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white shadow transition';
            } else {
                btn.className = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition';
            }
        }
    });
    renderOfficerMessagesList();
};

window.renderOfficerMessagesList = function() {
    const container = document.getElementById('officer-messages-list');
    const searchInput = document.getElementById('search-officer-messages');
    if (!container) return;

    const searchTerm = (searchInput ? searchInput.value : '').trim().toLowerCase();
    const filter = window.currentOfficerMsgFilter || 'ALL';

    const allMsgs = Array.isArray(window.liveOfficerMessages) ? window.liveOfficerMessages : [];

    allMsgs.forEach(function(m, idx) {
        if (!m.id) {
            m.id = 'msg_' + (m.timestamp || Date.now()) + '_' + idx;
        }
    });

    const filtered = allMsgs.filter(function(m) {
        if (filter === 'URGENT' && m.priority !== 'URGENT') return false;
        if (filter === 'NORMAL' && m.priority === 'URGENT') return false;

        if (searchTerm) {
            const haystack = (m.officer + ' ' + m.unitName + ' ' + m.mandal + ' ' + m.phone + ' ' + m.message).toLowerCase();
            if (haystack.indexOf(searchTerm) === -1) return false;
        }
        return true;
    });

    const totalUrgent = allMsgs.filter(function(m) { return m.priority === 'URGENT'; }).length;
    const countBadgeAll = document.getElementById('msg-count-all');
    const countBadgeUrgent = document.getElementById('msg-count-urgent');
    const countBadgeNormal = document.getElementById('msg-count-normal');
    if (countBadgeAll) countBadgeAll.innerText = allMsgs.length;
    if (countBadgeUrgent) countBadgeUrgent.innerText = totalUrgent;
    if (countBadgeNormal) countBadgeNormal.innerText = allMsgs.length - totalUrgent;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="text-center py-12 text-slate-400">
                <i class="fa-regular fa-message text-4xl mb-3 text-slate-300"></i>
                <div class="font-bold text-sm text-slate-600">No Messages Found</div>
                <div class="text-xs text-slate-400 mt-1">Messages sent by field officers via mobile app will appear here in real-time.</div>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(function(m) {
        const isUrgent = m.priority === 'URGENT';
        const cardBorder = isUrgent ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200 bg-white';
        const badgeTag = isUrgent
            ? '<span class="px-2 py-0.5 rounded text-[10px] font-black bg-rose-600 text-white tracking-wide uppercase shadow-xs animate-pulse"><i class="fa-solid fa-triangle-exclamation mr-1"></i> URGENT SOS</span>'
            : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300"><i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i> ROUTINE UPDATE</span>';

        const timeStr = formatMessageTime(m.timestamp);

        let locateBtn = '';
        if (m.lat && m.lng) {
            locateBtn = `
                <button type="button" onclick="locateOfficerOnLiveMap(${m.lat}, ${m.lng}, '${escapeHtml(m.unitName)}', '${escapeHtml(m.officer)}', '${escapeHtml(m.phone)}', '${escapeHtml(m.message)}')" class="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1 shadow-xs cursor-pointer transition">
                    <i class="fa-solid fa-location-crosshairs text-blue-200"></i> Locate on Map
                </button>
            `;
        }

        let contactBtns = '';
        if (m.phone) {
            contactBtns = `
                <a href="tel:${m.phone}" class="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1 shadow-xs transition">
                    <i class="fa-solid fa-phone"></i> Call
                </a>
                <a href="https://wa.me/91${m.phone}" target="_blank" class="px-2.5 py-1 rounded bg-green-700 hover:bg-green-600 text-white font-bold text-xs flex items-center gap-1 shadow-xs transition">
                    <i class="fa-brands fa-whatsapp"></i> WhatsApp
                </a>
            `;
        }

        return `
            <div class="rounded-xl border ${cardBorder} p-3.5 shadow-sm hover:shadow-md transition">
                <div class="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 mb-2">
                    <div class="flex flex-wrap items-center gap-2">
                        <input type="checkbox" class="officer-msg-cb w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer shrink-0" value="${escapeHtml(m.id)}" title="Select message to delete" />
                        ${badgeTag}
                        <span class="font-black text-slate-800 text-sm">${escapeHtml(m.officer)}</span>
                        ${m.phone ? `<span class="text-xs text-blue-600 font-semibold">(${escapeHtml(m.phone)})</span>` : ''}
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="text-[11px] text-slate-400 font-medium flex items-center gap-1">
                            <i class="fa-regular fa-clock"></i> ${timeStr}
                        </span>
                        <button type="button" onclick="deleteSingleOfficerMessage('${escapeHtml(m.id)}')" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] flex items-center gap-1 border border-rose-200 cursor-pointer transition shadow-2xs" title="Delete this message (Police Password required)">
                            <i class="fa-solid fa-trash-can text-rose-500"></i> Delete
                        </button>
                    </div>
                </div>
                <div class="text-xs text-slate-500 mb-2 flex items-center gap-1.5">
                    <i class="fa-solid fa-building-shield text-slate-400"></i>
                    <strong>${escapeHtml(m.unitName)}</strong>
                    ${m.mandal ? `<span>| Mandal: ${escapeHtml(m.mandal)}</span>` : ''}
                </div>
                <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold leading-relaxed mb-2.5">
                    ${escapeHtml(m.message)}
                </div>
                ${(function() {
                    if (!m.replies || !m.replies.length) return '';
                    return m.replies.map(function(r) {
                        return `
                            <div class="mb-2 pl-3 border-l-2 border-indigo-500 bg-indigo-50/80 p-2 rounded-r-lg text-xs text-indigo-950 font-medium">
                                <div class="flex items-center justify-between text-[10px] text-indigo-600 font-bold mb-0.5">
                                    <span><i class="fa-solid fa-reply mr-1"></i> Control Room Reply:</span>
                                    <span class="text-slate-400 font-normal">${formatMessageTime(r.timestamp)}</span>
                                </div>
                                <div class="font-semibold text-slate-800">"${escapeHtml(r.message)}"</div>
                            </div>
                        `;
                    }).join('');
                })()}
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                        ${locateBtn}
                        ${contactBtns}
                        <button type="button" onclick="openControlReplyModal('${escapeHtml(m.unitId)}', '${escapeHtml(m.officer)}', '${escapeHtml(m.unitName)}', '${escapeHtml(m.phone)}', '${escapeHtml(m.message)}')" class="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1 shadow-xs cursor-pointer transition">
                            <i class="fa-solid fa-reply"></i> Reply
                        </button>
                    </div>
                    ${m.lat && m.lng ? `<span class="text-[10px] text-slate-400 font-mono">GPS: ${Number(m.lat).toFixed(5)}, ${Number(m.lng).toFixed(5)}</span>` : '<span class="text-[10px] text-slate-400">No GPS coords</span>'}
                </div>
            </div>
        `;
    }).join('');
};

function formatMessageTime(ts) {
    if (!ts) return '';
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ', ' + d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// =============================================================
// Control Room to Officer Reply Handlers
// =============================================================
let activeReplyTarget = null;

window.openControlReplyModal = function(unitId, officer, unitName, phone, originalMsg) {
    activeReplyTarget = {
        unitId: unitId || '',
        officer: officer || 'Police Officer',
        unitName: unitName || 'Duty Force',
        phone: phone || '',
        originalMsg: originalMsg || ''
    };

    const modal = document.getElementById('control-reply-modal');
    const infoEl = document.getElementById('reply-modal-officer-info');
    const origEl = document.getElementById('reply-modal-original-msg');
    const inputEl = document.getElementById('control-reply-input');

    if (infoEl) infoEl.innerText = `${activeReplyTarget.officer} ${activeReplyTarget.phone ? '(' + activeReplyTarget.phone + ')' : ''} | ${activeReplyTarget.unitName}`;
    if (origEl) origEl.innerText = `"${activeReplyTarget.originalMsg}"`;
    if (inputEl) inputEl.value = '';

    if (modal) modal.classList.remove('hidden');
    if (inputEl) setTimeout(() => inputEl.focus(), 150);
};

window.closeControlReplyModal = function() {
    const modal = document.getElementById('control-reply-modal');
    if (modal) modal.classList.add('hidden');
    activeReplyTarget = null;
};

window.setControlQuickReply = function(text) {
    const inputEl = document.getElementById('control-reply-input');
    if (inputEl) inputEl.value = text;
};

window.submitControlReply = function() {
    if (!activeReplyTarget) return;

    const inputEl = document.getElementById('control-reply-input');
    const replyText = (inputEl ? inputEl.value : '').trim();
    if (!replyText) {
        alert('Please enter or select a reply message to send.');
        return;
    }

    if (!window.liveMqttClient || !window.liveMqttClient.connected) {
        alert('Control Room MQTT is currently offline. Please wait for reconnection.');
        return;
    }

    const btn = document.getElementById('btn-submit-control-reply');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';
        btn.disabled = true;
    }

    const replyPacket = {
        type: 'control_reply',
        replyId: 'rep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        unitId: activeReplyTarget.unitId,
        officer: activeReplyTarget.officer,
        replyMessage: replyText,
        sentBy: 'Police Control Room',
        timestamp: Date.now()
    };

    const generalReplyTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/control_reply';
    const specificReplyTopic = 'srikakulam_police_tracker/' + LIVE_ROOM_CODE + '/reply/' + activeReplyTarget.unitId;

    try {
        window.liveMqttClient.publish(generalReplyTopic, JSON.stringify(replyPacket), { qos: 1 });
        if (activeReplyTarget.unitId) {
            window.liveMqttClient.publish(specificReplyTopic, JSON.stringify(replyPacket), { qos: 1 });
        }

        // Store reply inside the matching officer message thread
        if (Array.isArray(window.liveOfficerMessages)) {
            const found = window.liveOfficerMessages.find(function(m) {
                return (m.unitId && m.unitId === activeReplyTarget.unitId) || (m.officer === activeReplyTarget.officer);
            });
            if (found) {
                if (!found.replies) found.replies = [];
                found.replies.push({
                    message: replyText,
                    timestamp: Date.now()
                });
                try {
                    localStorage.setItem('gp_officer_messages', JSON.stringify(window.liveOfficerMessages));
                } catch (e) {}
            }
        }

        broadcastMessagesHistory();
        alert('Reply sent successfully to ' + activeReplyTarget.officer + '!\n\nMessage: "' + replyText + '"');
        closeControlReplyModal();
        renderOfficerMessagesList();
    } catch (e) {
        alert('Failed to send reply: ' + e.message);
    } finally {
        if (btn) {
            btn.innerHTML = origHtml;
            btn.disabled = false;
        }
    }
};

// ================= SEARCH ONLINE OFFICERS BY NAME & MOBILE (LIVE ROUTE MAP) =================
window.onLiveOfficerSearchInput = function(query) {
    const clearBtn = document.getElementById('btn-clear-live-officer-search');
    if (clearBtn) {
        if (query && query.trim().length > 0) {
            clearBtn.classList.remove('hidden');
        } else {
            clearBtn.classList.add('hidden');
        }
    }
    renderOnlineOfficerSuggestions(query);
};

window.onLiveOfficerSearchFocus = function() {
    const input = document.getElementById('live-officer-search-text');
    const q = input ? input.value : '';
    renderOnlineOfficerSuggestions(q);
};

window.clearLiveOfficerSearch = function() {
    const input = document.getElementById('live-officer-search-text');
    if (input) input.value = '';
    const clearBtn = document.getElementById('btn-clear-live-officer-search');
    if (clearBtn) clearBtn.classList.add('hidden');
    hideOnlineOfficerSuggestions();
};

window.hideOnlineOfficerSuggestions = function() {
    const box = document.getElementById('live-officer-suggestions');
    if (box) box.classList.add('hidden');
};

window.focusLiveOfficerSearch = function() {
    const row = document.getElementById('live-filter-row-inputs');
    if (row && row.classList.contains('hidden')) {
        if (typeof toggleLiveMapFilterBar === 'function') {
            toggleLiveMapFilterBar();
        }
    }
    const input = document.getElementById('live-officer-search-text');
    if (input) {
        input.focus();
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        renderOnlineOfficerSuggestions(input.value);
    }
};

window.triggerOnlineOfficerSearch = function() {
    const input = document.getElementById('live-officer-search-text');
    const query = input ? input.value.trim().toLowerCase() : '';

    // Always render and display the online officers suggestions list
    renderOnlineOfficerSuggestions(query);

    // If query was typed, see if there is an exact or single match to fly to on map
    if (query) {
        const now = Date.now();
        const onlineList = [];
        for (const k in window.livePartyMarkers) {
            const u = window.livePartyMarkers[k];
            if ((now - (u.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS) {
                onlineList.push(u);
            }
        }
        const cleanDigits = query.replace(/\D/g, '');
        const matches = onlineList.filter(function(u) {
            const meta = u.meta || (typeof getPartyUnitMeta === 'function' ? getPartyUnitMeta(u.key) : {}) || {};
            const nameMatch = String(u.officer || meta.officer || '').toLowerCase().includes(query);
            const phone = String(u.phone || meta.phone || '');
            const phoneMatch = cleanDigits ? phone.replace(/\D/g, '').includes(cleanDigits) : phone.toLowerCase().includes(query);
            const unitMatch = String(u.unitName || meta.unitName || '').toLowerCase().includes(query);
            const mandalMatch = String(u.mandal || meta.mandal || '').toLowerCase().includes(query);
            const catMatch = String(u.catKey || meta.categoryKey || '').toLowerCase().includes(query);
            return nameMatch || phoneMatch || unitMatch || mandalMatch || catMatch;
        });

        if (matches.length === 1) {
            const u = matches[0];
            if (typeof liveMap !== 'undefined' && liveMap && u.lat && u.lng) {
                if (typeof shouldShowLivePartyUnit === 'function' && !shouldShowLivePartyUnit(u.catKey)) {
                    if (typeof window.setLivePartyCategory === 'function') {
                        window.setLivePartyCategory('ALL');
                    }
                }
                liveMap.setView([u.lat, u.lng], 16, { animate: true });
                setTimeout(function() {
                    if (u.marker) u.marker.openPopup();
                }, 300);
            }
        }
    }
};

function positionOnlineOfficerSuggestions() {
    const input = document.getElementById('live-officer-search-text');
    const box = document.getElementById('live-officer-suggestions');
    if (!input || !box) return;

    if (box.parentElement !== document.body) {
        document.body.appendChild(box);
    }

    const rect = input.getBoundingClientRect();
    const boxWidth = Math.min(390, Math.max(300, window.innerWidth - 20));
    let left = rect.left;
    if (left + boxWidth > window.innerWidth - 10) {
        left = window.innerWidth - boxWidth - 10;
    }
    if (left < 10) left = 10;

    box.style.position = 'fixed';
    box.style.top = (rect.bottom + 6) + 'px';
    box.style.left = left + 'px';
    box.style.width = boxWidth + 'px';
    box.style.zIndex = '999999';
    box.style.whiteSpace = 'normal';
}

function renderOnlineUnitItemHtml(u) {
    const meta = u.meta || (typeof getPartyUnitMeta === 'function' ? getPartyUnitMeta(u.key) : {}) || {};
    const theme = getLivePartyCategoryTheme(u.catKey);
    const now = Date.now();
    const timeDiff = Math.max(0, Math.round((now - (u.lastUpdated || now)) / 1000));
    const timeAgoText = timeDiff < 60 ? (timeDiff + 's ago') : (Math.round(timeDiff / 60) + 'm ago');
    const officerName = meta.officer || u.officer || 'Officer';
    const phoneDisplay = meta.phone || u.phone || '';
    const speedText = u.speedKmh ? (u.speedKmh + ' km/h') : (u.isMoving ? 'Moving' : 'Stationary');
    const unitTitle = meta.unitName || u.unitName || u.key;
    const mandal = meta.mandal || u.mandal || '';

    return `
        <div onclick="selectOnlineOfficerSearchResult('${escapeHtml(u.key)}')" class="p-2.5 hover:bg-emerald-50/80 cursor-pointer transition flex items-center justify-between gap-2 group">
            <div class="flex items-start gap-2 min-w-0">
                <div class="w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0 text-xs shadow-xs mt-0.5" style="background:${theme.color};">
                    <i class="fa-solid ${theme.icon}"></i>
                </div>
                <div class="min-w-0">
                    <div class="font-bold text-xs text-slate-900 group-hover:text-emerald-700 truncate flex items-center gap-1.5">
                        <span class="truncate">${escapeHtml(officerName)}</span>
                        <span class="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-100 text-emerald-800 shrink-0">ONLINE</span>
                    </div>
                    <div class="text-[11px] text-slate-600 truncate mt-0.5">
                        <span class="font-medium text-slate-800">${escapeHtml(unitTitle)}</span>
                        ${mandal ? `<span class="text-slate-400 text-[9px] mx-1">•</span><span class="text-slate-500">${escapeHtml(mandal)}</span>` : ''}
                    </div>
                    ${phoneDisplay ? `
                    <div class="text-[10px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                        <i class="fa-solid fa-phone text-[9px] text-emerald-600"></i> ${escapeHtml(phoneDisplay)}
                    </div>` : ''}
                </div>
            </div>
            <div class="text-right shrink-0">
                <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${u.isMoving ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">
                    <span class="w-1.5 h-1.5 rounded-full ${u.isMoving ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}"></span>
                    ${speedText}
                </span>
                <div class="text-[9px] text-slate-400 mt-0.5">${timeAgoText}</div>
            </div>
        </div>
    `;
}

function renderOfflineUnitItemHtml(item) {
    const theme = getLivePartyCategoryTheme(item.categoryKey);
    const officerName = item.officer || 'Officer';
    const phoneDisplay = item.phone || '';
    const unitTitle = item.unitName || item.route || item.id;
    const mandal = item.mandal || '';

    return `
        <div onclick="selectOfflineOfficerSearchResult('${escapeHtml(item.id)}')" class="p-2 hover:bg-slate-50 cursor-pointer transition flex items-center justify-between gap-2 group opacity-90 hover:opacity-100">
            <div class="flex items-start gap-2 min-w-0">
                <div class="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 bg-slate-200 shrink-0 text-[10px] shadow-2xs mt-0.5">
                    <i class="fa-solid ${theme.icon}"></i>
                </div>
                <div class="min-w-0">
                    <div class="font-semibold text-xs text-slate-700 group-hover:text-blue-700 truncate flex items-center gap-1.5">
                        <span class="truncate">${escapeHtml(officerName)}</span>
                        <span class="px-1 py-0.2 rounded text-[8px] font-bold bg-slate-200 text-slate-600 shrink-0">OFFLINE</span>
                    </div>
                    <div class="text-[10px] text-slate-500 truncate">
                        <span>${escapeHtml(unitTitle)}</span>
                        ${mandal ? `<span class="text-slate-400 text-[8px] mx-1">•</span><span>${escapeHtml(mandal)}</span>` : ''}
                    </div>
                    ${phoneDisplay ? `
                    <div class="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                        <i class="fa-solid fa-phone text-[8px]"></i> ${escapeHtml(phoneDisplay)}
                    </div>` : ''}
                </div>
            </div>
            <div class="text-right shrink-0">
                <span class="text-[10px] text-slate-400">GPS Signal లేదు</span>
            </div>
        </div>
    `;
}

function renderOnlineOfficerSuggestions(rawQuery) {
    const box = document.getElementById('live-officer-suggestions');
    if (!box) return;

    positionOnlineOfficerSuggestions();

    const query = String(rawQuery || '').trim().toLowerCase();
    const cleanDigits = query.replace(/\D/g, '');

    const now = Date.now();
    const onlineList = [];
    const onlineKeys = new Set();
    const onlinePhones = new Set();

    if (window.livePartyMarkers) {
        for (const k in window.livePartyMarkers) {
            const u = window.livePartyMarkers[k];
            const lastUpdated = Number(u.lastUpdated || 0);
            if (lastUpdated > 0 && (now - lastUpdated) <= LIVE_UNIT_EXPIRY_MS) {
                onlineList.push(u);
                onlineKeys.add(k);
                if (u.id) onlineKeys.add(u.id);
                if (u.phone) {
                    onlinePhones.add(String(u.phone).trim());
                    const digits = String(u.phone).replace(/\D/g, '');
                    if (digits) onlinePhones.add(digits);
                }
            }
        }
    }

    let onlineMatches = [];
    if (!query) {
        onlineMatches = onlineList.slice();
    } else {
        onlineMatches = onlineList.filter(function(u) {
            const meta = u.meta || (typeof getPartyUnitMeta === 'function' ? getPartyUnitMeta(u.key) : {}) || {};
            const nameMatch = String(u.officer || meta.officer || '').toLowerCase().includes(query);
            const phone = String(u.phone || meta.phone || '');
            const phoneDigits = phone.replace(/\D/g, '');
            const phoneMatch = cleanDigits.length >= 2 ? phoneDigits.includes(cleanDigits) : phone.toLowerCase().includes(query);
            const unitMatch = String(u.unitName || meta.unitName || '').toLowerCase().includes(query);
            const mandalMatch = String(u.mandal || meta.mandal || '').toLowerCase().includes(query);
            const catMatch = String(u.catKey || meta.categoryKey || '').toLowerCase().includes(query);
            const hqMatch = String(meta.hq || '').toLowerCase().includes(query);
            const routeMatch = String(meta.route || '').toLowerCase().includes(query);
            return nameMatch || phoneMatch || unitMatch || mandalMatch || catMatch || hqMatch || routeMatch;
        });
    }

    let offlineMatches = [];
    if (query && Array.isArray(window.ROUTE_MOBILES_DATA)) {
        offlineMatches = window.ROUTE_MOBILES_DATA.filter(function(item) {
            if (onlineKeys.has(item.id)) return false;
            const pDigits = String(item.phone || '').replace(/\D/g, '');
            if (pDigits && onlinePhones.has(pDigits)) return false;

            const nameMatch = String(item.officer || '').toLowerCase().includes(query);
            const phoneMatch = cleanDigits.length >= 2 ? pDigits.includes(cleanDigits) : String(item.phone || '').toLowerCase().includes(query);
            const unitMatch = String(item.unitName || '').toLowerCase().includes(query);
            const mandalMatch = String(item.mandal || '').toLowerCase().includes(query);
            const catMatch = String(item.categoryKey || item.category || '').toLowerCase().includes(query);
            const hqMatch = String(item.hq || '').toLowerCase().includes(query);
            const routeMatch = String(item.route || '').toLowerCase().includes(query);
            return nameMatch || phoneMatch || unitMatch || mandalMatch || catMatch || hqMatch || routeMatch;
        }).slice(0, 15);
    }

    if (onlineMatches.length === 0 && offlineMatches.length === 0) {
        if (onlineList.length === 0) {
            box.innerHTML = `
                <div class="px-3 py-2 bg-slate-900 text-white text-[11px] font-bold flex items-center justify-between rounded-t-lg border-b border-slate-800">
                    <span class="flex items-center gap-1.5"><i class="fa-solid fa-satellite-dish text-emerald-400"></i> ఆన్‌లైన్ ఆఫీసర్లు (0 Active)</span>
                    <button type="button" onclick="hideOnlineOfficerSuggestions()" class="text-slate-400 hover:text-white text-xs cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="p-3 text-xs text-slate-700 text-center font-medium bg-white rounded-b-lg shadow-xl">
                    <i class="fa-solid fa-circle-exclamation text-amber-500 mr-1 text-sm"></i>
                    ప్రస్తుతం ఆన్‌లైన్‌లో ఏ ఫీల్డ్ ఆఫీసర్ కూడా లేరు (0 Online).
                    <div class="text-[10px] text-slate-500 mt-1">మొబైల్ ట్రాకర్ ద్వారా ఆఫీసర్లు లైవ్ లొకేషన్ పంపినప్పుడు ఇక్కడ కనిపిస్తారు.</div>
                </div>
            `;
        } else {
            box.innerHTML = `
                <div class="px-3 py-2 bg-slate-900 text-white text-[11px] font-bold flex items-center justify-between rounded-t-lg border-b border-slate-800">
                    <span class="flex items-center gap-1.5"><i class="fa-solid fa-satellite-dish text-emerald-400"></i> సెర్చ్ ఫలితాలు</span>
                    <button type="button" onclick="hideOnlineOfficerSuggestions()" class="text-slate-400 hover:text-white text-xs cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="p-2.5 text-xs text-rose-700 text-center font-semibold bg-rose-50 border-b border-rose-100">
                    <i class="fa-solid fa-triangle-exclamation text-rose-500 mr-1 text-sm"></i>
                    "${escapeHtml(rawQuery)}" తో ఆఫీసర్ కనుగొనబడలేదు.
                </div>
                <div class="px-2.5 py-1.5 bg-slate-100 text-[10px] font-bold text-slate-600 uppercase">
                    ప్రస్తుతం ఆన్‌లైన్‌లో ఉన్న ఆఫీసర్లు (${onlineList.length}):
                </div>
                <div class="divide-y divide-slate-100 max-h-60 overflow-y-auto bg-white rounded-b-lg">
                    ${onlineList.map(renderOnlineUnitItemHtml).join('')}
                </div>
            `;
        }
        box.classList.remove('hidden');
        return;
    }

    const activeMobileCount = typeof getActiveMobileUnitsSet === 'function' ? getActiveMobileUnitsSet().size : onlineList.filter(function(u) { return isMobileForcesCategory(u.catKey); }).length;
    let html = `
        <div class="px-3 py-2 bg-slate-900 text-white text-[11px] font-bold flex items-center justify-between rounded-t-lg border-b border-slate-800">
            <span class="flex items-center gap-1.5">
                <i class="fa-solid fa-satellite-dish text-emerald-400 ${onlineMatches.length > 0 ? 'animate-pulse' : ''}"></i>
                <span>ఆన్‌లైన్ ఆఫీసర్లు (${onlineMatches.length} / ${activeMobileCount} Active)</span>
            </span>
            <div class="flex items-center gap-2">
                <span class="text-slate-400 font-normal text-[10px] hidden sm:inline">క్లిక్ చేస్తే మ్యాప్‌పైకి వెళ్తుంది</span>
                <button type="button" onclick="hideOnlineOfficerSuggestions()" class="text-slate-400 hover:text-white text-xs cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
            </div>
        </div>
        <div class="divide-y divide-slate-100 max-h-80 overflow-y-auto bg-white rounded-b-lg shadow-2xl">
    `;

    if (onlineMatches.length > 0) {
        html += onlineMatches.map(renderOnlineUnitItemHtml).join('');
    } else {
        html += `
            <div class="p-2 text-xs text-amber-700 bg-amber-50 text-center font-medium">
                ఈ పేరు లేదా నంబర్‌తో ఆన్‌లైన్‌లో ఎవరూ లేరు.
            </div>
        `;
    }

    if (offlineMatches.length > 0) {
        html += `
            <div class="px-2.5 py-1.5 bg-slate-100 text-slate-600 text-[10px] font-bold uppercase border-t border-b border-slate-200 flex items-center justify-between">
                <span><i class="fa-solid fa-user-slash text-slate-400 mr-1"></i> నమోదిత ఆఫీసర్లు (${offlineMatches.length} Offline)</span>
                <span class="text-[9px] text-slate-400 font-normal">GPS Offline</span>
            </div>
        `;
        html += offlineMatches.map(renderOfflineUnitItemHtml).join('');
    }

    html += `</div>`;
    box.innerHTML = html;
    box.classList.remove('hidden');
}

window.selectOfflineOfficerSearchResult = function(id) {
    const item = Array.isArray(window.ROUTE_MOBILES_DATA) ? window.ROUTE_MOBILES_DATA.find(x => x.id === id) : null;
    if (!item) return;
    const input = document.getElementById('live-officer-search-text');
    if (input) {
        input.value = `${item.officer || ''} (${item.phone || item.unitName || ''})`.trim();
        const clearBtn = document.getElementById('btn-clear-live-officer-search');
        if (clearBtn) clearBtn.classList.remove('hidden');
    }
    alert(`ఈ ఆఫీసర్ (${item.officer || item.unitName}) ప్రస్తుతం ఆఫ్‌లైన్‌లో ఉన్నారు.\n\nపోలీస్ స్టేషన్ / మండల్: ${item.mandal || '-'}\nరూట్: ${item.unitName || item.route || '-'}\nమొబైల్ నం: ${item.phone || '-'}\n\n(GPS Tracker Not Transmitting Currently)`);
};

window.selectOnlineOfficerSearchResult = function(key) {
    hideOnlineOfficerSuggestions();
    let unit = window.livePartyMarkers && window.livePartyMarkers[key];
    if (!unit && window.livePartyMarkers) {
        for (const k in window.livePartyMarkers) {
            const u = window.livePartyMarkers[k];
            if (u.id === key || u.phone === key || (u.meta && (u.meta.id === key || u.meta.phone === key))) {
                unit = u;
                break;
            }
        }
    }
    if (!unit) {
        alert('ఈ ఆఫీసర్ ప్రస్తుతం ఆన్‌లైన్‌లో లేరు (Officer is no longer online).');
        return;
    }

    const input = document.getElementById('live-officer-search-text');
    if (input) {
        input.value = `${unit.officer || ''} (${unit.phone || unit.unitName || ''})`.trim();
        const clearBtn = document.getElementById('btn-clear-live-officer-search');
        if (clearBtn) clearBtn.classList.remove('hidden');
    }

    // If active category hides this unit, switch to ALL so user sees the marker on map
    if (typeof shouldShowLivePartyUnit === 'function' && !shouldShowLivePartyUnit(unit.catKey)) {
        if (typeof window.setLivePartyCategory === 'function') {
            window.setLivePartyCategory('ALL');
        }
    }

    if (typeof liveMap !== 'undefined' && liveMap && unit.lat && unit.lng) {
        liveMap.setView([unit.lat, unit.lng], 16, { animate: true });
        setTimeout(function() {
            if (unit.marker) {
                unit.marker.openPopup();
            }
        }, 350);
    }
};

document.addEventListener('click', function(e) {
    const container = document.getElementById('live-officer-search-container');
    const box = document.getElementById('live-officer-suggestions');
    if (box && box.contains(e.target)) return;
    if (container && !container.contains(e.target)) {
        hideOnlineOfficerSuggestions();
    }
});

window.addEventListener('resize', function() {
    const box = document.getElementById('live-officer-suggestions');
    if (box && !box.classList.contains('hidden')) {
        positionOnlineOfficerSuggestions();
    }
});
window.addEventListener('scroll', function() {
    const box = document.getElementById('live-officer-suggestions');
    if (box && !box.classList.contains('hidden')) {
        positionOnlineOfficerSuggestions();
    }
}, true);

// Automatically update Live Forces pill counts & badges from ROUTE_MOBILES_DATA
window.updateLivePartyPillsCount = function() {
    if (!window.ROUTE_MOBILES_DATA || !Array.isArray(window.ROUTE_MOBILES_DATA)) return;
    let rm = 0, sf = 0, ssf = 0, qrt = 0, reserve = 0, staticCount = 0;
    window.ROUTE_MOBILES_DATA.forEach(function(u) {
        if (!u) return;
        const k = String(u.categoryKey || '').toUpperCase();
        if (k === 'RM') rm++;
        else if (k === 'SF') sf++;
        else if (k === 'SSF') ssf++;
        else if (k === 'QRT') qrt++;
        else if (k === 'RESERVE') reserve++;
        else if (k === 'STATIC') staticCount++;
    });

    // Total counts all 6 forces categories (RM, SF, SSF, QRT, Reserve, Static) = 219
    const total = rm + sf + ssf + qrt + reserve + staticCount;

    const elBadge = document.getElementById('live-forces-total-badge');
    if (elBadge) elBadge.innerText = total;

    const elAll = document.getElementById('live-forces-all-count');
    if (elAll) elAll.innerText = total;

    const elRm = document.getElementById('live-forces-rm-count');
    if (elRm) elRm.innerText = rm;

    const elSf = document.getElementById('live-forces-sf-count');
    if (elSf) elSf.innerText = sf;

    const elSsf = document.getElementById('live-forces-ssf-count');
    if (elSsf) elSsf.innerText = ssf;

    const elQrt = document.getElementById('live-forces-qrt-count');
    if (elQrt) elQrt.innerText = qrt;

    const elRes = document.getElementById('live-forces-reserve-count');
    if (elRes) elRes.innerText = reserve;

    const elActiveTotal = document.getElementById('live-forces-active-total');
    if (elActiveTotal) elActiveTotal.innerText = total;

    document.querySelectorAll('.legend-rm-count').forEach(function(el) { el.innerText = rm; });
    document.querySelectorAll('.legend-sf-count').forEach(function(el) { el.innerText = sf; });
    document.querySelectorAll('.legend-ssf-count').forEach(function(el) { el.innerText = ssf; });
    document.querySelectorAll('.legend-qrt-count').forEach(function(el) { el.innerText = qrt; });
    document.querySelectorAll('.legend-reserve-count').forEach(function(el) { el.innerText = reserve; });
    document.querySelectorAll('.legend-static-count').forEach(function(el) { el.innerText = staticCount; });

    if (typeof syncLivePartyCheckboxInputs === 'function') {
        syncLivePartyCheckboxInputs();
    }
};

// Automatically start Real-time MQTT connection and message storage on page load
if (typeof window.updateLivePartyPillsCount === 'function') {
    window.updateLivePartyPillsCount();
}
document.addEventListener('DOMContentLoaded', function() {
    if (typeof window.updateLivePartyPillsCount === 'function') {
        window.updateLivePartyPillsCount();
    }
});
if (typeof initOfficerMessagesStorage === 'function') {
    initOfficerMessagesStorage();
}
if (typeof initLiveMQTT === 'function') {
    setTimeout(initLiveMQTT, 300);
}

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

        const escStName = (st.polling_station_location || 'Station').replace(/'/g, "\\'");
        const escOfficer = (officerTitle || 'Officer').replace(/'/g, "\\'");
        const escStCat = cat.replace(/'/g, "\\'");
        const escOffCat = (officerCat || 'POLICE').replace(/'/g, "\\'");

        html += '<div class="flex items-center justify-between gap-1 text-[11px] bg-white p-1 rounded border border-amber-100">' +
            '<div class="truncate flex-1">' +
                '<div class="font-bold text-slate-800 truncate" title="' + escStName + '">' + (st.polling_station_location || 'Station') + '</div>' +
                '<div class="text-[9.5px] text-slate-500">' + (st.psname || '') + ' PS • <span class="px-1 py-0.2 rounded font-bold border ' + catBadge + '">' + cat + '</span></div>' +
            '</div>' +
            '<div class="text-right shrink-0">' +
                '<div class="font-mono font-bold text-indigo-700 text-[11px]">' + item.distKm.toFixed(2) + ' KM</div>' +
                '<button type="button" onclick="drawDistanceBetween(' + lat + ', ' + lng + ', \'' + escOfficer + '\', ' + item.lat + ', ' + item.lng + ', \'' + escStName + '\', \'' + escOffCat + '\', \'' + escStCat + '\')" class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-900 border border-amber-600 shadow-2xs cursor-pointer flex items-center gap-0.5 mt-0.5" title="Draw line & measure distance on map">' +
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
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    window.selectedMessageUnitIds.clear();
    if (preselectUnitId) {
        window.selectedMessageUnitIds.add(preselectUnitId);
    }
    const searchInput = document.getElementById('sel-msg-search');
    if (searchInput) searchInput.value = '';
    const checkAll = document.getElementById('sel-msg-check-all');
    if (checkAll) checkAll.checked = false;
    window.currentSelMsgCategory = 'ALL';
    try { window.updateSelMsgCategoryPills(); } catch (e) { console.error('updateSelMsgCategoryPills error:', e); }
    try { window.renderSelectiveOfficerList(); } catch (e) { console.error('renderSelectiveOfficerList error:', e); }
};

window.closeSelectiveOfficerMessageModal = function() {
    const modal = document.getElementById('selective-officer-message-modal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.display = '';
    }
};

window.setSelMsgCategoryFilter = function(cat) {
    window.currentSelMsgCategory = cat || 'ALL';
    const checkAll = document.getElementById('sel-msg-check-all');
    if (checkAll) checkAll.checked = false;
    window.updateSelMsgCategoryPills();
    window.renderSelectiveOfficerList();
};

window.updateSelMsgCategoryPills = function() {
    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const liveMarkers = window.livePartyMarkers || {};
    const counts = { ALL: allForces.length, ONLINE: 0, OFFLINE: 0, RM: 0, SF: 0, SSF: 0, QRT: 0, RESERVE: 0, STATIC: 0 };
    const now = Date.now();
    allForces.forEach(function(u) {
        if (!u) return;
        const uid = u.id || u.unitId || '';
        const cKey = normalizePartyCategoryKey(u.categoryKey || u.category || '');
        if (counts[cKey] !== undefined) counts[cKey]++;
        const liveUnit = liveMarkers[uid] || liveMarkers[uid.toLowerCase()] || liveMarkers[uid.toUpperCase()];
        if (liveUnit && (now - (liveUnit.lastUpdated || 0)) <= LIVE_UNIT_EXPIRY_MS) {
            counts.ONLINE++;
        } else {
            counts.OFFLINE++;
        }
    });

    const labels = {
        ALL: 'All (' + counts.ALL + ')',
        ONLINE: '<span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block mr-0.5"></span> Online (' + counts.ONLINE + ')',
        OFFLINE: '<span class="w-2 h-2 rounded-full bg-rose-500 inline-block mr-0.5"></span> Offline (' + counts.OFFLINE + ')',
        RM: 'RM (' + counts.RM + ')',
        SF: 'SF (' + counts.SF + ')',
        SSF: 'SSF (' + counts.SSF + ')',
        QRT: 'QRT (' + counts.QRT + ')',
        RESERVE: 'Reserve (' + counts.RESERVE + ')',
        STATIC: 'Static (' + counts.STATIC + ')'
    };

    const cats = ['ALL', 'ONLINE', 'OFFLINE', 'RM', 'SF', 'SSF', 'QRT', 'RESERVE', 'STATIC'];
    cats.forEach(function(c) {
        const btn = document.getElementById('sel-pill-cat-' + c.toLowerCase()) || document.getElementById('sel-msg-cat-' + c.toLowerCase());
        if (!btn) return;
        btn.innerHTML = labels[c];
        if (window.currentSelMsgCategory === c) {
            btn.className = c === 'OFFLINE'
                ? "px-2 py-0.5 rounded-md font-bold bg-rose-600 text-white shadow-xs cursor-pointer"
                : "px-2 py-0.5 rounded-md font-bold bg-violet-600 text-white shadow-xs cursor-pointer";
        } else {
            btn.className = c === 'OFFLINE'
                ? "px-2 py-0.5 rounded-md font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                : "px-2 py-0.5 rounded-md font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer";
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
    const ta = document.getElementById('sel-msg-textarea') || document.getElementById('sel-msg-text');
    if (ta) {
        ta.value = text;
        ta.focus();
    }
};

window.renderSelectiveOfficerList = function() {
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
        } else if (cat === 'OFFLINE') {
            if (isOnline) return false;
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
            '<input type="checkbox" data-unit-id="' + uid + '" class="sel-msg-officer-cb rounded text-violet-600 cursor-pointer w-4 h-4 shrink-0" ' + (isSelected ? 'checked' : '') + ' onchange="window.toggleOfficerMessageSelection(\'' + uid + '\', this.checked)">' +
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
            '<button type="button" onclick="window.toggleOfficerMessageSelection(\'' + uid + '\', false); window.renderSelectiveOfficerList();" class="hover:text-rose-600 font-black ml-0.5">×</button>' +
        '</span>';
    });

    if (arr.length > maxShow) {
        html += '<span class="text-[10px] font-bold text-violet-700">+' + (arr.length - maxShow) + ' more</span>';
    }
    html += '</div>';

    pillsEl.innerHTML = html;
};

window.sendSelectiveOfficerMessage = function() {
    if (window.selectedMessageUnitIds.size === 0) {
        alert("దయచేసి సందేశం పంపడానికి కనీసం ఒక ఆఫీసర్‌ను ఎంచుకోండి.\n(Please select at least one officer).");
        return;
    }

    const textEl = document.getElementById('sel-msg-textarea') || document.getElementById('sel-msg-text');
    const text = (textEl ? textEl.value : '').trim();
    if (!text) {
        alert("దయచేసి సందేశాన్ని (Message) టైప్ చేయండి.\n(Please type your message).");
        if (textEl) textEl.focus();
        return;
    }

    const priorityRadio = document.querySelector('input[name="sel_msg_priority"]:checked');
    const isUrgent = (priorityRadio && priorityRadio.value === 'URGENT') || !!(document.getElementById('sel-msg-urgent') && document.getElementById('sel-msg-urgent').checked);
    const allForces = (window.ROUTE_MOBILES_DATA && Array.isArray(window.ROUTE_MOBILES_DATA)) ? window.ROUTE_MOBILES_DATA : [];
    const unitIds = Array.from(window.selectedMessageUnitIds);
    const phones = [];
    unitIds.forEach(function(uid) {
        const u = allForces.find(function(x) { return (x.id || x.unitId) === uid; });
        if (u && u.phone) {
            const p = String(u.phone).replace(/\D/g, '').slice(-10);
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

    alert("సందేశం విజయవంతంగా " + unitIds.length + " మంది ఆఫీసర్లకు పంపబడింది!\n(Message successfully sent to " + unitIds.length + " selected officers).");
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
                return !s.includes('instruction') && (s.includes('2nd') || s.includes('phase-2') || s.includes('phase 2') || s.includes('station'));
            }) || workbook.SheetNames.find(function(n) {
                return !n.toLowerCase().includes('instruction');
            }) || workbook.SheetNames[0];

            const sheet = workbook.Sheets[targetSheetName];
            const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
            if (!rawRows || rawRows.length < 2) {
                alert("ఎంచుకున్న ఎక్సెల్ షీట్ లో డేటా లేదు (Sheet is empty).");
                return;
            }

            // Find header row (scan first 10 rows)
            let headerRowIdx = 0;
            for (let i = 0; i < Math.min(10, rawRows.length); i++) {
                const r = rawRows[i];
                if (r && r.some(function(cell) {
                    const c = String(cell || '').replace(/\s+/g, ' ').trim().toLowerCase();
                    return c.includes('mandal') || c.includes('polling station');
                })) {
                    headerRowIdx = i;
                    break;
                }
            }

            const headers = rawRows[headerRowIdx].map(function(h) {
                return String(h || '').replace(/\s+/g, ' ').trim().toLowerCase();
            });
            const colMap = {};
            headers.forEach(function(h, idx) {
                if (!h) return;
                if (h === 's.no' || h === 'sno' || h === 'sl. no.' || h === 'sl no' || h === 's no') {
                    colMap['sno'] = idx;
                } else if (h.includes('mandal')) {
                    colMap['mandal'] = idx;
                } else if (h.includes('panchyat') || h.includes('panchayat') || h.includes('mptc') || h === 'gp') {
                    colMap['gp'] = idx;
                } else if (h.includes('head quarter') || h.includes('headquarter') || h.includes('staying') || h === 'hq') {
                    colMap['hq'] = idx;
                } else if ((h.includes('route') && (h.includes('inchage') || h.includes('incharge'))) || h.includes('si_mobile')) {
                    colMap['incharge'] = idx;
                } else if (h.includes('route no') || h.includes('route_no') || h === 'route') {
                    colMap['route_no'] = idx;
                } else if (h.includes('supporting')) {
                    colMap['supporting'] = idx;
                } else if (h.includes('special') && (h.includes('striking') || h.includes('stricking') || h.includes('ssf'))) {
                    colMap['ssf'] = idx;
                } else if ((h.includes('striking') || h.includes('stricking')) && !h.includes('special')) {
                    colMap['sf'] = idx;
                } else if (h.includes('qrt')) {
                    colMap['qrt'] = idx;
                } else if (h.includes('distance')) {
                    colMap['dist_ps'] = idx;
                } else if (h.includes('location') || h.includes('polling station location') || (h.includes('name') && h.includes('psl'))) {
                    colMap['location'] = idx;
                } else if ((h.includes('no.') || h.includes('no ')) && (h.includes('poling') || h.includes('polling'))) {
                    colMap['ps_count'] = idx;
                } else if (h.includes('voter')) {
                    colMap['voters'] = idx;
                } else if (h.includes('blo')) {
                    colMap['blo'] = idx;
                } else if (h.includes('categorization') || h.includes('category') || h.includes('sensitivity') || h.includes('hyper sensitive')) {
                    colMap['cat'] = idx;
                } else if (h.includes('si/asi/hc') || h.includes('asi/hc') || h.includes('asi_hc')) {
                    colMap['asi_hc'] = idx;
                } else if (h === 'pc' || h.includes('static party pc') || h.endsWith(' pc')) {
                    colMap['pc'] = idx;
                } else if (h === 'hg' || h.includes('static party hg') || h.endsWith(' hg')) {
                    colMap['hg'] = idx;
                } else if (h.includes('other')) {
                    colMap['others'] = idx;
                } else if (h.includes('lat')) {
                    colMap['lat'] = idx;
                } else if (h.includes('long') || h.includes('lng')) {
                    colMap['lng'] = idx;
                } else if (h === 'code' || h.includes('ps code')) {
                    colMap['code'] = idx;
                } else if (h.includes('name of the ps') || h === 'ps' || h === 'psname' || h === 'police station') {
                    colMap['psname'] = idx;
                }
            });

            const getCell = function(row, key) {
                const idx = colMap[key];
                if (idx === undefined || row[idx] === undefined || row[idx] === null) return '';
                return String(row[idx]).trim();
            };

            const parsedStations = [];
            let cNormal = 0, cSensitive = 0, cCritical = 0, cHyper = 0;

            for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
                const row = rawRows[r];
                if (!row || row.length === 0) continue;
                const mandal = getCell(row, 'mandal');
                const loc = getCell(row, 'location');
                const psRaw = getCell(row, 'psname');
                if (!mandal && !loc && !psRaw) continue;

                // Skip summary / total footer rows
                if (/^(total|grand total)$/i.test(mandal) || /^(total|grand total)$/i.test(loc)) continue;

                let cat = (getCell(row, 'cat') || 'NORMAL').toUpperCase();
                if (cat.includes('HYPER')) { cat = 'HYPER SENSITIVE'; cHyper++; }
                else if (cat.includes('CRITICAL')) { cat = 'CRITICAL'; cCritical++; }
                else if (cat.includes('SENSITIVE')) { cat = 'SENSITIVE'; cSensitive++; }
                else { cat = 'NORMAL'; cNormal++; }

                const latRaw = parseFloat(getCell(row, 'lat'));
                const lngRaw = parseFloat(getCell(row, 'lng'));
                const latStr = !isNaN(latRaw) && latRaw !== 0 ? String(latRaw) : '';
                const lngStr = !isNaN(lngRaw) && lngRaw !== 0 ? String(lngRaw) : '';

                const routeNo = getCell(row, 'route_no');
                const routeIncharge = getCell(row, 'incharge');
                const phoneMatch = routeIncharge.match(/\b([6-9]\d{9})\b/);
                const routeInchargePhone = phoneMatch ? phoneMatch[1] : '';

                const votersClean = parseInt(getCell(row, 'voters').replace(/,/g, ''), 10) || 0;
                const distClean = getCell(row, 'dist_ps').replace(/\s*(kms?|km\.?)\s*$/i, '').trim();
                const seqNum = parsedStations.length + 1;
                const snoVal = parseInt(getCell(row, 'sno'), 10) || seqNum;
                const codeVal = getCell(row, 'code') || (routeNo ? (routeNo + '-' + seqNum) : String(seqNum));

                parsedStations.push({
                    id: seqNum,
                    sno: snoVal,
                    mandal_zptc_segment: mandal || psRaw,
                    mptc_segment: getCell(row, 'gp'),
                    route_no: routeNo,
                    route_incharge: routeIncharge,
                    route_incharge_phone: routeInchargePhone,
                    supporting_staff: getCell(row, 'supporting'),
                    staying_point: getCell(row, 'hq'),
                    striking_force_incharge: getCell(row, 'sf'),
                    special_striking_force_incharge: getCell(row, 'ssf'),
                    qrt: getCell(row, 'qrt'),
                    psname: psRaw || mandal,
                    code: codeVal,
                    polling_station_location: loc || ((mandal || psRaw) + ' Polling Station'),
                    no_of_polling_stations: getCell(row, 'ps_count') || '1',
                    no_of_voters: votersClean,
                    blo_contact_no: getCell(row, 'blo'),
                    distance_from_ps_kms: distClean,
                    categorization: cat,
                    asi_hc: getCell(row, 'asi_hc'),
                    pc: getCell(row, 'pc'),
                    hg: getCell(row, 'hg'),
                    others: getCell(row, 'others'),
                    latitude: latStr,
                    longitude: lngStr
                });
            }

            if (parsedStations.length === 0) {
                alert("ఎంచుకున్న ఎక్సెల్ ఫైల్‌లో సరైన పోలింగ్ స్టేషన్ వివరాలు కనుగొనబడలేదు.\n(No valid polling station rows found in the selected Excel file).");
                return;
            }

            window._pendingImportStations = parsedStations;

            const prevBox = document.getElementById('preview-imp-stations');
            if (prevBox) prevBox.classList.remove('hidden');

            const lblName = document.getElementById('lbl-stations-file-name');
            if (lblName) lblName.innerText = file.name;
            const lblSize = document.getElementById('lbl-stations-file-size');
            if (lblSize) lblSize.innerText = Math.max(1, Math.round(file.size / 1024)) + ' KB';
            const lblCount = document.getElementById('lbl-stations-count');
            if (lblCount) lblCount.innerText = parsedStations.length + ' Stations Found';

            const elNorm = document.getElementById('prev-stat-normal') || document.getElementById('prev-st-normal');
            if (elNorm) elNorm.innerText = cNormal;
            const elSens = document.getElementById('prev-stat-sensitive') || document.getElementById('prev-st-sensitive');
            if (elSens) elSens.innerText = cSensitive;
            const elCrit = document.getElementById('prev-stat-critical') || document.getElementById('prev-st-critical');
            if (elCrit) elCrit.innerText = cCritical;
            const elHyp = document.getElementById('prev-stat-hyper') || document.getElementById('prev-st-hyper');
            if (elHyp) elHyp.innerText = cHyper;

        } catch (err) {
            console.error('Error previewing stations excel:', err);
            alert("ఎక్సెల్ ఫైల్ ప్రాసెస్ చేయడంలో లోపం: " + err.message);
        } finally {
            try { input.value = ''; } catch (e) {}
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
        const count = window._pendingImportStations.length;
        if (typeof window.applyImportedStationsDataset === 'function') {
            window.applyImportedStationsDataset(window._pendingImportStations);
        } else {
            if (typeof allStations !== 'undefined') {
                allStations = window._pendingImportStations;
            }
            localStorage.setItem('POLICE_ELECTION_STATIONS_DATA', JSON.stringify(window._pendingImportStations));
            localStorage.setItem('POLICE_ELECTION_DATASET_VERSION', 'custom_imported_' + Date.now());
            if (typeof populateDropdowns === 'function') populateDropdowns();
            if (typeof renderDashboard === 'function') renderDashboard();
            if (typeof renderTable === 'function') renderTable();
            if (typeof applyMapFilters === 'function') applyMapFilters();
            if (typeof applyLiveMapFilters === 'function') applyLiveMapFilters();
        }

        const prevBox = document.getElementById('preview-imp-stations');
        if (prevBox) prevBox.classList.add('hidden');
        window._pendingImportStations = null;

        alert("పోలింగ్ స్టేషన్ల డేటా విజయవంతంగా అప్‌డేట్ చేయబడింది (" + count + " స్టేషన్లు)!\nDashboard, Polling Stations Report మరియు Maps కొత్త డేటాతో అప్‌డేట్ అయ్యాయి.");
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

                const headers = rawRows[headerIdx].map(function(h) { return String(h || '').replace(/\s+/g, ' ').trim().toLowerCase(); });
                const colMap = {};
                headers.forEach(function(h, idx) {
                    if (!h) return;
                    if (h.includes('head quarter') || h.includes('headquarter') || h === 'hq' || h.includes('location')) {
                        colMap['hq'] = idx;
                    } else if (h.includes('supporting')) {
                        colMap['supporting'] = idx;
                    } else if (h.includes('mobile') || h.includes('phone') || h.includes('contact')) {
                        colMap['phone'] = idx;
                    } else if (h.includes('inchage') || h.includes('incharge') || h.includes('in-charge') || h.includes('officer') || h.includes('sub-inspector')) {
                        colMap['officer'] = idx;
                    } else if (h.includes('mandal') || h.includes('area')) {
                        colMap['mandal'] = idx;
                    } else if (h.includes('route no') || h.includes('route_no') || h === 'route' || h.includes('foce no') || h.includes('force no') || h.includes('stricking force') || h.includes('striking force') || h.includes('remarks')) {
                        colMap['route'] = idx;
                    } else if (h.includes('panchayath') || h.includes('panchayat') || h.includes('panchyat') || h === 'gp') {
                        colMap['gp'] = idx;
                    } else if (h.includes('psl')) {
                        colMap['psl'] = idx;
                    }
                });

                for (let r = headerIdx + 1; r < rawRows.length; r++) {
                    const row = rawRows[r];
                    if (!row || row.length === 0) continue;

                    const mandal = String(row[colMap['mandal']] || '').replace(/\s+/g, ' ').trim();
                    const gp = String(row[colMap['gp']] || '').replace(/\s+/g, ' ').trim();
                    const officer = String(row[colMap['officer']] || '').replace(/\s+/g, ' ').trim();
                    let phone = String(row[colMap['phone']] || '').replace(/\D/g, '').slice(-10);

                    if (!phone && officer) {
                        if (officer.replace(/\s+/g, '').includes('630990879')) {
                            phone = '6309990879';
                        } else {
                            const m = officer.match(/(?:^|\D)([6-9]\d{9})(?:\D|$)/);
                            if (m) phone = m[1];
                        }
                    }

                    if (!mandal && !officer && !phone && !gp) continue;

                    let routeName = String(row[colMap['route']] || '').replace(/\s+/g, ' ').trim();
                    if (categoryKey === 'QRT' && !routeName && gp) routeName = gp;
                    if (!routeName) {
                        if (categoryKey === 'SF') routeName = 'SF-' + (cSf + 1);
                        else if (categoryKey === 'SSF') routeName = 'SSF-' + (cSsf + 1);
                        else if (categoryKey === 'QRT') routeName = 'QRT-' + (cQrt + 1);
                        else if (categoryKey === 'RESERVE') routeName = 'Reserve-' + (cReserve + 1);
                        else if (categoryKey === 'STATIC') routeName = 'Static';
                        else routeName = 'Route-' + (cRm + 1);
                    } else if (/^\d+$/.test(routeName)) {
                        if (categoryKey === 'RM') routeName = 'Route-' + routeName;
                        else if (categoryKey === 'SF') routeName = 'SF-' + routeName;
                        else if (categoryKey === 'SSF') routeName = 'SSF-' + routeName;
                    }

                    const hq = String(row[colMap['hq']] || '').replace(/\s+/g, ' ').trim() || gp;
                    const psl = String(row[colMap['psl']] || '').replace(/\s+/g, ' ').trim();
                    const supporting = String(row[colMap['supporting']] || '').replace(/\s+/g, ' ').trim();

                    const unitId = categoryKey + '_' + (mandal || hq || 'Force').replace(/\s+/g, '_') + '_' + (routeName || 'Unit').replace(/\s+/g, '_') + '_' + (parsedForces.length + 1);

                    parsedForces.push({
                        id: unitId,
                        category: category,
                        categoryKey: categoryKey,
                        mandal: mandal || hq || 'District HQ',
                        route: routeName,
                        unitName: routeName + (hq ? ' (' + hq + ')' : ''),
                        hq: hq,
                        officer: officer,
                        phone: phone,
                        supporting: supporting,
                        pollingStations: psl || ('Head Quarter: ' + (hq || mandal))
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
        localStorage.setItem('POLICE_ELECTION_FORCES_VERSION', 'custom_imported_' + FORCES_DATASET_VERSION + '_' + Date.now());

        if (typeof window.updateLivePartyPillsCount === 'function') {
            window.updateLivePartyPillsCount();
        }
        if (typeof syncLivePartyCheckboxInputs === 'function') {
            syncLivePartyCheckboxInputs();
        }
        if (typeof window.updateSelMsgCategoryPills === 'function') {
            window.updateSelMsgCategoryPills();
        }
        if (typeof window.renderSelectiveOfficerList === 'function') {
            window.renderSelectiveOfficerList();
        }

        alert("లైవ్ పోలీస్ ఫోర్సెస్ డేటా విజయవంతంగా అప్‌డేట్ చేయబడింది (" + window._pendingImportForces.length + " ఫోర్స్ యూనిట్లు)!");
        window.closeExcelImportModal();
    } catch (err) {
        console.error('Error confirming forces import:', err);
        alert("ఫోర్సెస్ డేటా సేవ్ చేయడంలో లోపం: " + err.message);
    }
};

window.resetToOfficialDefaultDatasets = function() {
    if (!confirm("మీరు నిజంగా అఫీషియల్ ఫేజ్-2 డీఫాల్ట్ డేటాకు తిరిగి వెళ్లాలనుకుంటున్నారా?\n(Are you sure you want to revert to official default datasets?)")) {
        return;
    }
    localStorage.removeItem('POLICE_ELECTION_STATIONS_DATA');
    localStorage.removeItem('POLICE_ELECTION_FORCES_DATA');
    localStorage.removeItem('POLICE_ELECTION_DATASET_VERSION');
    alert("అఫీషియల్ డిఫాల్ట్ డేటా పునరుద్ధరించబడింది. పేజీ ఇప్పుడు రీలోడ్ అవుతుంది.");
    window.location.reload();
};
