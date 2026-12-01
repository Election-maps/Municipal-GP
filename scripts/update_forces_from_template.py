import json
import re
import openpyxl

EXCEL_PATH = "2_Live_Forces_Template.xlsx"
OUTPUT_JS = "route_mobiles_data.js"

def clean_str(val):
    if val is None:
        return ""
    s = str(val).replace("\r\n", "\n").replace("\r", "\n")
    # Collapse multiple spaces on each line, preserve commas/newlines cleanly
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in s.split("\n")]
    lines = [ln for ln in lines if ln]
    return ", ".join(lines)

def extract_phone(text, explicit_phone=""):
    # Check explicit phone column first (e.g., Statck sheet Mobile Number)
    if explicit_phone:
        digits = re.sub(r"\D", "", str(explicit_phone))
        if len(digits) >= 10 and digits[-10] in "6789":
            return digits[-10:]
    s = str(text or "")
    # Known 9-digit CUG typo fix: SI Saravakota B. Anil Kumar 630990879 -> 6309990879
    if "630990879" in re.sub(r"\s+", "", s):
        return "6309990879"
    # Match 10-digit Indian mobile numbers starting with 6-9
    matches = re.findall(r"(?<!\d)([6-9]\d{9})(?!\d)", s)
    if matches:
        return matches[0]
    # Fallback: 10+ digit sequence
    any_nums = re.findall(r"\d{9,12}", s)
    for num in any_nums:
        if len(num) >= 10 and num[-10] in "6789":
            return num[-10:]
    # Last resort: 9-digit number (e.g. HC-467 M. Krishna Rao 948228169)
    if any_nums:
        return any_nums[0]
    return ""

def slugify(s):
    return re.sub(r"[^A-Za-z0-9._-]+", "_", str(s or "").strip()).strip("_") or "Unit"

wb = openpyxl.load_workbook(EXCEL_PATH, data_only=True)
units = []
counts = {"RM": 0, "SF": 0, "SSF": 0, "QRT": 0, "RESERVE": 0, "STATIC": 0}

# 1. Routes
ws_rm = wb["Routes"]
rm_idx = 0
for r in range(2, ws_rm.max_row + 1):
    vals = [ws_rm.cell(r, c).value for c in range(1, ws_rm.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    mandal = clean_str(vals[1])
    route_raw = clean_str(vals[2])
    officer = clean_str(vals[3])
    supporting = clean_str(vals[4])
    hq = clean_str(vals[5])
    if not mandal and not officer:
        continue
    rm_idx += 1
    route_label = route_raw if route_raw.lower().startswith("route") else f"Route-{route_raw}"
    phone = extract_phone(officer)
    uid = f"RM_{slugify(mandal)}_{slugify(route_label)}_{rm_idx}"
    units.append({
        "id": uid,
        "category": "Route Mobiles",
        "categoryKey": "RM",
        "mandal": mandal,
        "route": route_label,
        "unitName": f"{route_label} ({hq})" if hq else route_label,
        "hq": hq,
        "officer": officer,
        "phone": phone,
        "supporting": supporting,
        "pollingStations": f"Head Quarter: {hq}" if hq else f"Mandal: {mandal}"
    })
    counts["RM"] += 1

# 2. Striking Forces
ws_sf = wb["Striking Forces"]
sf_idx = 0
for r in range(2, ws_sf.max_row + 1):
    vals = [ws_sf.cell(r, c).value for c in range(1, ws_sf.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    gp = clean_str(vals[1])
    mandal = clean_str(vals[2])
    sf_no = clean_str(vals[3])
    hq = clean_str(vals[4]) or gp
    officer = clean_str(vals[5])
    supporting = clean_str(vals[6])
    if not mandal and not officer:
        continue
    sf_idx += 1
    sf_label = sf_no if sf_no.upper().startswith("SF") else f"SF-{sf_no}"
    phone = extract_phone(officer)
    # Fix typo in display text for B. Anil Kumar too so tel links work
    if "630990879" in officer and "6309990879" not in officer:
        officer = officer.replace("630990879", "6309990879")
    uid = f"SF_{slugify(mandal)}_{slugify(sf_no)}_{sf_idx}"
    units.append({
        "id": uid,
        "category": "Striking Forces",
        "categoryKey": "SF",
        "mandal": mandal,
        "route": sf_label,
        "unitName": f"{sf_label} ({hq})" if hq else sf_label,
        "hq": hq,
        "officer": officer,
        "phone": phone,
        "supporting": supporting,
        "pollingStations": f"GP: {gp}" if gp else f"Head Quarter: {hq}"
    })
    counts["SF"] += 1

# 3. Special Striking Forces
ws_ssf = wb["Special Striking Forces"]
ssf_idx = 0
for r in range(2, ws_ssf.max_row + 1):
    vals = [ws_ssf.cell(r, c).value for c in range(1, ws_ssf.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    gp = clean_str(vals[1])
    mandal = clean_str(vals[2])
    ssf_no = clean_str(vals[3])
    hq = clean_str(vals[4]) or gp
    officer = clean_str(vals[5])
    supporting = clean_str(vals[6])
    if not mandal and not officer:
        continue
    ssf_idx += 1
    ssf_label = ssf_no if ssf_no.upper().startswith("SSF") else f"SSF-{ssf_no}"
    phone = extract_phone(officer)
    uid = f"SSF_{slugify(mandal)}_{slugify(ssf_no)}_{ssf_idx}"
    units.append({
        "id": uid,
        "category": "Special Striking Forces",
        "categoryKey": "SSF",
        "mandal": mandal,
        "route": ssf_label,
        "unitName": f"{ssf_label} ({hq})" if hq else ssf_label,
        "hq": hq,
        "officer": officer,
        "phone": phone,
        "supporting": supporting,
        "pollingStations": f"GP: {gp}" if gp else f"Head Quarter: {hq}"
    })
    counts["SSF"] += 1

# 4. QRT
ws_qrt = wb["QRT"]
qrt_idx = 0
for r in range(2, ws_qrt.max_row + 1):
    vals = [ws_qrt.cell(r, c).value for c in range(1, ws_qrt.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    qrt_name = clean_str(vals[1])
    location = clean_str(vals[2])
    officer = clean_str(vals[3])
    if not qrt_name and not officer:
        continue
    qrt_idx += 1
    qrt_label = qrt_name or f"QRT-{qrt_idx}"
    phone = extract_phone(officer)
    uid = f"QRT_{qrt_idx}"
    units.append({
        "id": uid,
        "category": "QRTs",
        "categoryKey": "QRT",
        "mandal": location or "District HQ",
        "route": qrt_label,
        "unitName": f"{qrt_label} ({location})" if location else qrt_label,
        "hq": location,
        "officer": officer,
        "phone": phone,
        "supporting": "",
        "pollingStations": f"Jurisdiction: {location}" if location else "District QRT"
    })
    counts["QRT"] += 1

# 5. Reserve
ws_res = wb["Reserve"]
res_idx = 0
for r in range(2, ws_res.max_row + 1):
    vals = [ws_res.cell(r, c).value for c in range(1, ws_res.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    force_type = clean_str(vals[1]) or "RESERVE PARTY"
    area = clean_str(vals[2]) or "District Reserve"
    officer = clean_str(vals[3])
    remarks = clean_str(vals[4]) or f"Reserve-{res_idx + 1}"
    if not officer and not remarks:
        continue
    res_idx += 1
    phone = extract_phone(officer)
    uid = f"Reserve_{res_idx}"
    units.append({
        "id": uid,
        "category": "Reserve Parties",
        "categoryKey": "RESERVE",
        "mandal": area,
        "route": remarks,
        "unitName": f"{remarks} ({area})" if area else remarks,
        "hq": area,
        "officer": officer,
        "phone": phone,
        "supporting": force_type,
        "pollingStations": f"Area: {area}"
    })
    counts["RESERVE"] += 1

# 6. Statck (Static Parties)
ws_stk = wb["Statck"]
stk_idx = 0
for r in range(2, ws_stk.max_row + 1):
    vals = [ws_stk.cell(r, c).value for c in range(1, ws_stk.max_column + 1)]
    if not any(v is not None and str(v).strip() != "" for v in vals):
        continue
    mandal = clean_str(vals[1])
    gp = clean_str(vals[2])
    psl = clean_str(vals[3])
    officer = clean_str(vals[4])
    mob = vals[5] if len(vals) > 5 else ""
    if not mandal and not officer and not mob:
        continue
    stk_idx += 1
    phone = extract_phone(officer, mob)
    # Fix truncated phone inside officer string if explicit mobile is 10 digits
    if phone and len(phone) == 10 and phone not in officer:
        officer = re.sub(r"\b\d{8,9}\b", phone, officer)
    uid = f"Static_{stk_idx}"
    units.append({
        "id": uid,
        "category": "Static Parties",
        "categoryKey": "STATIC",
        "mandal": mandal,
        "route": f"Static-{stk_idx}",
        "unitName": f"Static-{stk_idx} ({gp or mandal})",
        "hq": gp or mandal,
        "officer": officer,
        "phone": phone,
        "supporting": "",
        "pollingStations": psl or f"GP: {gp}"
    })
    counts["STATIC"] += 1

with open(OUTPUT_JS, "w", encoding="utf-8") as f:
    f.write("window.ROUTE_MOBILES_DATA = ")
    json.dump(units, f, indent=2, ensure_ascii=False)
    f.write(";\n")

print(f"Generated {OUTPUT_JS} successfully!")
print("Counts:", counts)
print("Total units:", len(units))
