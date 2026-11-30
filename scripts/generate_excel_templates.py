import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

def style_header(ws, row=1, fill_color="1E3A8A", font_color="FFFFFF"):
    header_fill = PatternFill(start_color=fill_color, end_color=fill_color, fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color=font_color)
    thin = Side(border_style="thin", color="CCCCCC")
    border = Border(top=thin, left=thin, right=thin, bottom=thin)
    
    for col in range(1, ws.max_column + 1):
        cell = ws.cell(row, col)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    ws.row_dimensions[row].height = 28

def auto_fit_columns(ws, max_cols=30):
    for col in range(1, min(ws.max_column + 1, max_cols)):
        col_letter = get_column_letter(col)
        max_len = 0
        for row in range(1, min(ws.max_row + 1, 50)):
            val = str(ws.cell(row, col).value or '')
            max_len = max(max_len, len(val))
        ws.column_dimensions[col_letter].width = max(max_len + 4, 14)

# ==========================================
# 1. POLING STATIONS TEMPLATE
# ==========================================
wb_ps = openpyxl.Workbook()
ws_ps = wb_ps.active
ws_ps.title = "2nd phase"

headers_ps = [
    "S.No",
    "Name of the Mandal",
    "Name of the Gram Panchyat",
    "Route No",
    "Route Inchage Details",
    "Supporting staff",
    "Route incharge Head Quarter",
    "Striking force",
    "Special Stricking force",
    "QRT",
    "Name of the PS",
    "Name of the Polling Station Location (PSL)",
    "No. of Poling Stations (PSL)",
    "No. of Voters",
    "Name & Contact No. of BLO",
    "Distance from Police Station in KMs",
    "Categorization Hyper sensitive/Sensitive/Normal",
    "Static Party/SI/ASI/HC",
    "Static Party PC",
    "Static Party HG",
    "Static Party Others",
    "Latitude",
    "Longitude"
]

ws_ps.append(headers_ps)

# Add sample rows
samples_ps = [
    [1, "Amadalavalasa", "Akkulapeta", "1", "ASI 773, DPO, P Narayanarao, 9440080877", "HG 86, K.Satyamanarayana, 9441262762", "Srinivasacharyupeta", "SI, NDM Sk.Mohammad Ali, 6309990859", "CI, NPT M Srinivasa Rao, 6309990815", "Ch. Dhanujayanaidu, SDPO, Srikakulam, 6309990804", "Amadalavalasa", "ZPH School 8th class room (Old Block)", "6", 474, "V.Sumabindu, PS-8106935482", "6", "NORMAL", "", "WPC 758, 8333056399", "", "", "18.44838", "83.87510"],
    [2, "Amadalavalasa", "Akkulapeta", "1", "ASI 773, DPO, P Narayanarao, 9440080877", "HG 86, K.Satyamanarayana, 9441262762", "Srinivasacharyupeta", "SI, NDM Sk.Mohammad Ali, 6309990859", "CI, NPT M Srinivasa Rao, 6309990815", "Ch. Dhanujayanaidu, SDPO, Srikakulam, 6309990804", "Amadalavalasa", "MPE School double room building", "2", 164, "V.Sumabindu, PS-8106935482", "6", "SENSITIVE", "", "WPC 758, 8333056399", "", "", "18.45210", "83.87920"],
    [3, "Meliaputti", "Karajada", "2", "HC 322, BV RAMANA, 9550363349", "HG 192 P.Praveen 7989853364", "Karajada", "Md. Ahmed Amir Ali, SI, 6309990881", "R.E.Ch. Prasad, CI, Control Room, 9392663604", "SDPO, Tekkali, 6309990811", "Meliaputti", "MPUP School, Karajada Main Building", "4", 620, "K.Ramesh, 9848123456", "11", "HYPER SENSITIVE", "", "PC 151, 9550102752", "", "", "18.75412", "84.21450"]
]

for row in samples_ps:
    ws_ps.append(row)

style_header(ws_ps, 1, "1E3A8A", "FFFFFF")
auto_fit_columns(ws_ps)

# Add Instructions Sheet
ws_ins = wb_ps.create_sheet(title="Instructions_సూచనలు")
ws_ins.append(["Field Name / కాలమ్ పేరు", "Format / రూపం", "Allowed Values / అనుమతించిన విలువలు", "Description / వివరణ"])
instructions = [
    ["Name of the Mandal", "Text", "Amadalavalasa, Burja, Etcherla, Laveru, etc.", "మండలం పేరు"],
    ["Route No", "Number/Text", "1, 2, 3, etc.", "పోలీస్ పెట్రోలింగ్ రూట్ నంబర్"],
    ["Categorization", "Text", "NORMAL, SENSITIVE, CRITICAL, HYPER SENSITIVE", "కేటగిరీ: NORMAL / SENSITIVE / CRITICAL / HYPER SENSITIVE"],
    ["Latitude", "Decimal Degrees", "ఉదా: 18.44838", "GPS అక్షాంశం (డెసిమల్ డిగ్రీలు)"],
    ["Longitude", "Decimal Degrees", "ఉదా: 83.87510", "GPS రేఖాంశం (డెసిమల్ డిగ్రీలు)"],
    ["No. of Voters", "Number", "ఉదా: 500", "మొత్తం ఓటర్ల సంఖ్య"]
]
for ins in instructions:
    ws_ins.append(ins)
style_header(ws_ins, 1, "047857", "FFFFFF")
auto_fit_columns(ws_ins)

wb_ps.save("templates/1_Polling_Stations_Template.xlsx")
print("Generated templates/1_Polling_Stations_Template.xlsx")

# ==========================================
# 2. LIVE FORCES TEMPLATE
# ==========================================
wb_force = openpyxl.Workbook()

# Sheet 1: Routes
ws_rt = wb_force.active
ws_rt.title = "Routes"
ws_rt.append(["S.No", "Name of the Mandal", "Route No", "Route Inchage Details", "Supporting staff", "Route incharge Head Quarter"])
ws_rt.append([1, "Amadalavalasa", "1", "ASI 773, DPO, P Narayanarao, 9440080877", "HG 86, K.Satyamanarayana, 9441262762", "Srinivasacharyupeta"])
ws_rt.append([2, "Amadalavalasa", "2", "HC 744-DCRB, V Venu Gopalrao, 8333932744", "HG 632, S Nara Simhadri, 9642877371", "Nelliparthi"])
style_header(ws_rt, 1, "1E40AF", "FFFFFF")
auto_fit_columns(ws_rt)

# Sheet 2: Striking Forces
ws_sf = wb_force.create_sheet(title="Striking Forces")
ws_sf.append(["Sl. No.", "GP", "Name of the Mandal", "Stracking foce No", "SF Head Quarter", "In-Charge SI", "Supporting PCs/HGs"])
ws_sf.append([1, "Vanjangi", "Amadalavalasa", "1", "Vanjangi", "SI-Amadalavalasa, S Balaraju, 6309990854", "SPF PC 4498, 998265707"])
ws_sf.append([12, "Ponnada", "Etcherla", "3", "Ponnada", "SI, Etcherla PS, G. Laxmana Rao, 6309990853", "1. HC 1977, Marine, 9494695145"])
style_header(ws_sf, 1, "DC2626", "FFFFFF")
auto_fit_columns(ws_sf)

# Sheet 3: Special Striking Forces
ws_ssf = wb_force.create_sheet(title="Special Striking Forces")
ws_ssf.append(["Sl. No.", "GP", "Name of the Mandal", "No of Special Stricking force", "SSF Head Quarter", "In-Charge", "Supporting PCs / HGs"])
ws_ssf.append([1, "Kanugulavalasa", "Amadalavalasa", "1", "Kanugulavalasa", "CI, Narasannapeta, M Srinivasa Rao, 6309990815", "APSP PC 2, 8309695432"])
ws_ssf.append([22, "Karajada", "Meliaputti", "2", "Karajada", "CI, Control Room, R.E.Ch. Prasad, 9392663604", "1. PC 151, 9550102752"])
style_header(ws_ssf, 1, "7C3AED", "FFFFFF")
auto_fit_columns(ws_ssf)

# Sheet 4: QRT
ws_qrt = wb_force.create_sheet(title="QRT")
ws_qrt.append(["S.No", "Name of Panchayathi", "Name of Location", "Deployed Sub-Inspector of Police"])
ws_qrt.append([1, "QRT-1", "J.R.Puram, Laveru & G.Sigadam", "SDPO, Kasibugga, G.V.Ramana, 6309990805"])
ws_qrt.append([2, "QRT-2", "Pathapatnam, Kothuru, Meliaputti", "DSP, Women PS, 6309990810"])
style_header(ws_qrt, 1, "D97706", "FFFFFF")
auto_fit_columns(ws_qrt)

# Sheet 5: Reserve
ws_res = wb_force.create_sheet(title="Reserve")
ws_res.append(["Sl. No.", "Type of Force", "Area/ Mandal", "In-Charge Officer", "Remarks"])
ws_res.append([1, "Addl.SP Reserve", "Pathapatnam & Kottturu Circles", "Sri P. Srinivasarao, Addl.SP, Admin, Srikakulam, 6309990801", "Reserve 1"])
ws_res.append([2, "Addl.SP Reserve", "J.R.Puram & Amadalavalasa Circles", "Sri Ch.Vivekananda, Addl.SP, V&E, Srikakulam, 8008203236", "Reserve 2"])
style_header(ws_res, 1, "059669", "FFFFFF")
auto_fit_columns(ws_res)

# Sheet 6: Statck (Static Parties)
ws_stk = wb_force.create_sheet(title="Statck")
ws_stk.append(["S.No", "Name of the Mandal", "Name of the Gram Panchyat", "Name of the PS", "Name of the Polling Station Location (PSL)", "Static Party Incharge Details", "Mobile Number"])
ws_stk.append([1, "Ranstalam", "RANASTHALAM", "Ranasthalam", "RANASTHALAM", "WSI, K MAHALAKSHMI, 8074843430", "8074843430"])
ws_stk.append([2, "Sarubujjili", "Kotha Kota", "Sarubujjili", "M.P UP School, Kotha Kota", "SI, Someta, B. Mohini, 6309990864", "6309990864"])
ws_stk.append([3, "Burja", "Neelamdevi Peta", "Burja", "MPUP school, Neelamdevi Peta", "SI, Bhavanapasu CSPS, Ch. Chittibabu, 9440639158", "9440639158"])
style_header(ws_stk, 1, "0891B2", "FFFFFF")
auto_fit_columns(ws_stk)

wb_force.save("templates/2_Live_Forces_Template.xlsx")
print("Generated templates/2_Live_Forces_Template.xlsx")
