print("Applying timestamp and All (219) fix to officer.html...")

with open("officer.html", "r", encoding="utf-8") as f:
    content = f.read()

# 1. Update sdpo-lbl-all in HTML
content = content.replace('<span id="sdpo-lbl-all">All (191)</span>', '<span id="sdpo-lbl-all">All (219)</span>')

# 2. Update lblAll calculation in updateSdpoActiveOfficerCountUI
old_lbl_all = "if (lblAll) lblAll.innerText = `All (${totalCats.RM + totalCats.SF + totalCats.SSF + totalCats.QRT + totalCats.RESERVE})`;"
new_lbl_all = "if (lblAll) lblAll.innerText = `All (${totalCats.RM + totalCats.SF + totalCats.SSF + totalCats.QRT + totalCats.RESERVE + totalCats.STATIC})`;"

if old_lbl_all in content:
    content = content.replace(old_lbl_all, new_lbl_all, 1)

# 3. Fix lastUpdated assignment in handleSdpoSubordinateLocationUpdate
# Replace existing.lastUpdated = Date.now(); with existing.lastUpdated = pktTime;
# Replace lastUpdated: Date.now(), with lastUpdated: pktTime,
old_existing_assign = """      existing.marker.setLatLng([lat, lng]);
      existing.marker.setPopupContent(popupHtml);
      existing.marker.setIcon(customIcon);
      existing.lastUpdated = Date.now();"""

new_existing_assign = """      existing.marker.setLatLng([lat, lng]);
      existing.marker.setPopupContent(popupHtml);
      existing.marker.setIcon(customIcon);
      existing.lastUpdated = pktTime;"""

if old_existing_assign in content:
    content = content.replace(old_existing_assign, new_existing_assign, 1)

old_new_assign = """      sdpoSubordinateMarkers[unitKey] = {
        marker: marker,
        lastUpdated: Date.now(),"""

new_new_assign = """      sdpoSubordinateMarkers[unitKey] = {
        marker: marker,
        lastUpdated: pktTime,"""

if old_new_assign in content:
    content = content.replace(old_new_assign, new_new_assign, 1)

with open("officer.html", "w", encoding="utf-8") as f:
    f.write(content)

print("officer.html successfully updated!")
