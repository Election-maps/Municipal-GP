import os
from selenium import webdriver
from selenium.webdriver.chrome.options import Options

opts = Options()
opts.add_argument('--headless')
opts.add_argument('--disable-gpu')
opts.add_argument('--no-sandbox')
driver = webdriver.Chrome(options=opts)

cwd = os.getcwd().replace('\\', '/')
file_url = 'file:///' + cwd + '/officer.html'
driver.get(file_url)

tests = [
    ('6309990810', 'QRT_2_QRT_2', 'DSP, Women PS'),
    ('6309990811', 'QRT_5_QRT_5', 'SDPO, Tekkali'),
    ('6309990804', 'QRT_4_QRT_4', 'SDPO, Srikakulam'),
    ('6309990813', 'QRT_3_QRT_3', 'DSP (AR), DAR'),
    ('6309990805', 'QRT_1_QRT_1', 'SDPO, Kasibugga'),
    ('6309990853', 'SF_Etcherla_3_12', 'SI, Etcherla PS'),
    ('9392663604', 'SSF_Meliaputti_2_22', 'CI, Control Room'),
    ('6309990833', 'SSF_Laveru_1_11', 'CI, DCRB Srikakulam'),
    ('9392914712', 'SSF_L.N.Peta_1_19', 'CI, Marine'),
    ('6309990945', 'SF_Sarubujjili_2_26', 'SI, Tekkali'),
    ('6309990935', 'SF_Etcherla_2_11', 'SI-2, II Town'),
    ('8074843430', 'Static_16', 'WSI, Ranasthalam PS'),
    ('6309990864', 'Static_23', 'SI, Sompeta PS'),
    ('9440639158', 'Static_28', 'SI, Bhavanapadu CSPS')
]

print("=== TESTING officer.html ===")
all_pass = True
for ph, uid, expected in tests:
    res = driver.execute_script(f'return formatOfficerRankAndPs("", "", "", "", "{ph}", "{uid}");')
    pill = driver.execute_script(f'return getOfficerRankPillLabel({{ phone: "{ph}", unitId: "{uid}" }});')
    ok = (res == expected and pill == expected)
    if not ok:
        all_pass = False
    print(f'{ph} ({uid}): format={res} | pill={pill} | expected={expected} -> {"PASS" if ok else "FAIL"}')

print("\n=== TESTING index.html ===")
file_url_idx = 'file:///' + cwd + '/index.html'
driver.get(file_url_idx)
for ph, uid, expected in tests:
    res = driver.execute_script(f'return formatOfficerRankAndPs("", "", "", "", "{ph}", "{uid}");')
    ok = (res == expected)
    if not ok:
        all_pass = False
    print(f'{ph} ({uid}): format={res} | expected={expected} -> {"PASS" if ok else "FAIL"}')

driver.quit()
print("\nOVERALL STATUS:", "ALL TESTS PASSED!" if all_pass else "SOME TESTS FAILED!")
