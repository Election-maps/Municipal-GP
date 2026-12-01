import json
import re
import openpyxl

EXCEL_PATH = "1_Polling_Stations_Template.xlsx"
OUT_JSON = "data/stations.json"
OUT_JS = "data/stations.js"

wb = openpyxl.load_workbook(EXCEL_PATH)
ws = wb[wb.sheetnames[0]]

# 1. Apply exact user-requested coordinate fixes in 1_Polling_Stations_Template.xlsx
updated_rows = []
for r in range(2, ws.max_row + 1):
    gp = str(ws.cell(r, 3).value or "").strip()
    gp_low = gp.lower()

    if "tilar" in gp_low:
        ws.cell(r, 22).value = 18.472505
        ws.cell(r, 23).value = 84.076428
        updated_rows.append((r, gp, 18.472505, 84.076428))
    elif gp_low == "narasapuram":
        ws.cell(r, 22).value = 18.508931
        ws.cell(r, 23).value = 84.181
        updated_rows.append((r, gp, 18.508931, 84.181))
    elif gp_low == "gangivalasa":
        ws.cell(r, 22).value = 18.390301
        ws.cell(r, 23).value = 84.105016
        updated_rows.append((r, gp, 18.390301, 84.105016))
    elif gp_low == "rahimanpuram":
        ws.cell(r, 22).value = 18.45957
        ws.cell(r, 23).value = 84.16244
        updated_rows.append((r, gp, 18.45957, 84.16244))
    else:
        # Clean stray formatting typos like "84'032913" or "18. 607746"
        for col in (22, 23):
            v = ws.cell(r, col).value
            if isinstance(v, str) and v.strip():
                cleaned = v.strip().replace("'", ".").replace(" ", "")
                try:
                    ws.cell(r, col).value = float(cleaned)
                except ValueError:
                    pass

wb.save(EXCEL_PATH)
print(f"Saved updated coordinates to {EXCEL_PATH}:")
for item in updated_rows:
    print("  Row", item[0], item[1], "->", item[2], item[3])

# 2. Rebuild data/stations.json and data/stations.js from updated 1_Polling_Stations_Template.xlsx
wb_ro = openpyxl.load_workbook(EXCEL_PATH, data_only=True)
s = wb_ro[wb_ro.sheetnames[0]]

def cstr(v):
    if v is None:
        return ""
    return str(v).strip()

def fmt_coord(v):
    if v is None or str(v).strip() == "":
        return ""
    raw = str(v).strip().replace("'", ".").replace(" ", "")
    try:
        f = float(raw)
        if f == 0:
            return ""
        # Format cleanly without trailing scientific notation
        return f"{f:.6f}".rstrip("0").rstrip(".")
    except ValueError:
        return raw

stations = []
for r in range(2, s.max_row + 1):
    mandal = cstr(s.cell(r, 2).value)
    gp = cstr(s.cell(r, 3).value)
    loc = cstr(s.cell(r, 12).value)
    psname = cstr(s.cell(r, 11).value) or mandal
    if not mandal and not loc:
        continue

    seq = len(stations) + 1
    sno_raw = cstr(s.cell(r, 1).value)
    try:
        sno = int(float(sno_raw)) if sno_raw else seq
    except ValueError:
        sno = seq

    route_no = cstr(s.cell(r, 4).value)
    route_incharge = cstr(s.cell(r, 5).value)
    ph_m = re.search(r"(?<!\d)([6-9]\d{9})(?!\d)", route_incharge)
    route_incharge_phone = ph_m.group(1) if ph_m else ""

    supporting = cstr(s.cell(r, 6).value)
    hq = cstr(s.cell(r, 7).value)
    sf = cstr(s.cell(r, 8).value)
    ssf = cstr(s.cell(r, 9).value)
    qrt = cstr(s.cell(r, 10).value)
    ps_count = cstr(s.cell(r, 13).value) or "1"

    voters_raw = cstr(s.cell(r, 14).value).replace(",", "")
    try:
        voters = int(float(voters_raw)) if voters_raw else 0
    except ValueError:
        voters = 0

    blo = cstr(s.cell(r, 15).value)
    dist_raw = cstr(s.cell(r, 16).value)
    dist_clean = re.sub(r"\s*(kms?|km\.?)\s*$", "", dist_raw, flags=re.I).strip()

    cat_raw = cstr(s.cell(r, 17).value).upper()
    if "HYPER" in cat_raw:
        cat = "HYPER SENSITIVE"
    elif "CRITICAL" in cat_raw:
        cat = "CRITICAL"
    elif "SENSITIVE" in cat_raw:
        cat = "SENSITIVE"
    else:
        cat = "NORMAL"

    asi_hc = cstr(s.cell(r, 18).value)
    pc = cstr(s.cell(r, 19).value)
    hg = cstr(s.cell(r, 20).value)
    others = cstr(s.cell(r, 21).value)
    lat = fmt_coord(s.cell(r, 22).value)
    lng = fmt_coord(s.cell(r, 23).value)

    code = f"{route_no}-{seq}" if route_no else str(seq)

    stations.append({
        "id": seq,
        "sno": sno,
        "mandal_zptc_segment": mandal,
        "mptc_segment": gp,
        "route_no": route_no,
        "route_incharge": route_incharge,
        "supporting_staff": supporting,
        "staying_point": hq,
        "striking_force_incharge": sf,
        "special_striking_force_incharge": ssf,
        "qrt": qrt,
        "psname": psname,
        "code": code,
        "polling_station_location": loc or f"{mandal} Polling Station",
        "no_of_polling_stations": ps_count,
        "no_of_voters": voters,
        "blo_contact_no": blo,
        "distance_from_ps_kms": dist_clean,
        "categorization": cat,
        "asi_hc": asi_hc,
        "pc": pc,
        "hg": hg,
        "others": others,
        "latitude": lat,
        "longitude": lng,
        "route_incharge_phone": route_incharge_phone
    })

with open(OUT_JSON, "w", encoding="utf-8") as f:
    json.dump(stations, f, indent=4, ensure_ascii=False)

with open(OUT_JS, "w", encoding="utf-8") as f:
    f.write("window.INITIAL_STATIONS = ")
    json.dump(stations, f, indent=4, ensure_ascii=False)
    f.write(";\n")

print(f"Generated {OUT_JSON} and {OUT_JS} with {len(stations)} stations!")
