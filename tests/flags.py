#!/usr/bin/env python3
"""AI3/AI4/K3 duplicate, emergency, and other-agency flag tests. Run with tests/run.sh."""
import re, time

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import ANDHERI, citizen, filed_number, send_complaint
from routing import COLABA, act, card, case, forms

# Points in K/W relative to ANDHERI = ('72.8270', '19.1360')
NEAR_100M = ('72.8270', '19.13690')   # ~100m north (inside vector<=150m, outside spatial_type<=50m)
FAR_330M = ('72.8270', '19.1390')     # ~333m north (outside 150m)
EMPTY_BASE = ('72.8285', '19.1360')   # separate cluster for empty-description fallback
EMPTY_17M = ('72.8285', '19.13615')   # ~17m north
FAIL_BASE = ('72.8295', '19.1360')    # separate cluster for OpenRouter failure fallback
FAIL_22M = ('72.8295', '19.13620')    # ~22m north


def wait_for_flags(number):
    for _ in range(50):
        row = psql(f"SELECT suggestion, ai_flag_status FROM complaints WHERE tracking_number = '{number}'")
        sugg, flag = row.split('|')
        if sugg != 'pending' and flag != 'pending':
            return row
        time.sleep(0.2)
    return row


def file_and_wait(browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(browser, form, description, place=place))
    wait_for_flags(number)
    return number


def main():
    sign_in.passed = 0
    c = citizen('9820000031')
    form = c.form('/report', 'name="photos"')
    c2 = citizen('9820000032')
    form2 = c2.form('/report', 'name="photos"')

    # 1. AI3 vector + spatial duplicate detection (<=150m, cosine >=0.72), beyond the 50m spatial-only radius.
    pothole_orig = file_and_wait(c, form, 'Large deep pothole outside Andheri station', place=ANDHERI)
    check(psql(f"SELECT embedding IS NOT NULL FROM complaints WHERE tracking_number = '{pothole_orig}'") == 't',
          'text embedding stored in pgvector column')

    pothole_dup = file_and_wait(c, form, 'Big road crater near Andheri station', place=NEAR_100M)
    dup_row = psql(
        f"SELECT cdc.match_method, cdc.similarity >= 0.72, cdc.distance_m BETWEEN 80 AND 130 "
        f"FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{pothole_dup}' AND b.tracking_number = '{pothole_orig}'"
    )
    check(dup_row == 'vector_spatial|t|t', 'AI3 matches semantic duplicate at ~100m via pgvector + PostGIS')

    # Different topic at ~100m must NOT match (>50m and cosine <0.72).
    water_100m = file_and_wait(c, form, 'Water leak pipe burst near market', place=NEAR_100M)
    check(psql(
        f"SELECT count(*) FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{water_100m}' AND b.tracking_number = '{pothole_orig}'"
    ) == '0', 'unrelated complaint at ~100m is not matched as duplicate')

    # Same topic far away (>150m) or in another ward must NOT match.
    pothole_far = file_and_wait(c, form, 'Large deep pothole outside station', place=FAR_330M)
    check(psql(
        f"SELECT count(*) FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{pothole_far}' AND b.tracking_number = '{pothole_orig}'"
    ) == '0', 'same topic beyond 150m is not matched as duplicate')

    pothole_colaba = file_and_wait(c, form, 'Large deep pothole outside station', place=COLABA)
    check(psql(
        f"SELECT count(*) FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{pothole_colaba}' AND b.ward <> a.ward"
    ) == '0', 'cross-ward complaints are not matched')

    # 2. AI3 spatial+type fallback when description is empty (no embedding).
    empty1 = file_and_wait(c, form, '', place=EMPTY_BASE)
    empty2 = file_and_wait(c, form, '', place=EMPTY_17M)
    empty_row = psql(
        f"SELECT cdc.match_method, cdc.similarity IS NULL, cdc.distance_m <= 25 "
        f"FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{empty2}' AND b.tracking_number = '{empty1}'"
    )
    check(empty_row == 'spatial_type|t|t', 'AI3 falls back to spatial+type when description is empty')

    # 3. T1 resilience: OpenRouter embedding/flag failures still keep complaint & run spatial+type fallback.
    fail1 = file_and_wait(c, form, 'FAIL_EMB FAIL_FLAGS broken manhole', place=FAIL_BASE)
    fail2 = file_and_wait(c, form, 'FAIL_EMB FAIL_FLAGS broken manhole', place=FAIL_22M)
    check(case(fail1, 'status, ai_flag_status, embedding IS NULL') == 'filed|failed|t',
          'OpenRouter flag/embedding failure does not block complaint filing (T1)')
    fail_dup = psql(
        f"SELECT cdc.match_method, cdc.distance_m <= 30 "
        f"FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{fail2}' AND b.tracking_number = '{fail1}'"
    )
    check(fail_dup == 'spatial_type|t', 'spatial+type fallback still runs when OpenRouter fails')

    # 4. AI3 spatial+type fallback when both effective_type is NULL ('UNSURE') and embedding fails ('FAIL_EMB').
    unk1 = file_and_wait(c2, form2, 'UNSURE FAIL_EMB', place=EMPTY_BASE)
    unk2 = file_and_wait(c2, form2, 'UNSURE FAIL_EMB', place=EMPTY_17M)
    unk_row = psql(
        f"SELECT cdc.match_method, cdc.similarity IS NULL, cdc.distance_m <= 25 "
        f"FROM complaint_duplicate_candidates cdc "
        f"JOIN complaints a ON a.id = cdc.complaint_id "
        f"JOIN complaints b ON b.id = cdc.candidate_id "
        f"WHERE a.tracking_number = '{unk2}' AND b.tracking_number = '{unk1}'"
    )
    check(unk_row == 'spatial_type|t|t', 'AI3 falls back to <=25m spatial match when type and embedding are unavailable')

    # 5. AI4 emergency & other-agency detection + K3 UI + referral logging (D54, D56).
    emerg = file_and_wait(c2, form2, 'EMERGENCY LIVE WIRE sparking near school gate', place=ANDHERI)
    emerg_row = case(emerg, "ai_flag_status, ai_emergency, ai_other_agency, ai_emergency_reason IS NOT NULL")
    check(emerg_row == 'done|t|f|t', 'AI4 flags immediate emergency with reason')

    agency = file_and_wait(c2, form2, 'RAILWAY foot overbridge steps broken', place=ANDHERI)
    agency_row = case(agency, "ai_flag_status, ai_emergency, ai_other_agency, ai_other_agency_name")
    check(agency_row == 'done|f|t|Indian Railways', 'AI4 flags non-BMC agency complaint with agency name')

    # Check Complaint Officer UI displays AI badges & panels cleanly.
    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    queue_page = co.get('/complaint-officer?tab=queue')[2]

    dup_card = card(queue_page, pothole_dup)
    check('Possible duplicate (' in dup_card and pothole_orig in dup_card and 'match' in dup_card,
          'CO card shows AI3 duplicate badge, candidate tracking number, and match %')

    emerg_card = card(queue_page, emerg)
    check('AI: Emergency' in emerg_card and 'AI Emergency Alert' in emerg_card and '1916' in emerg_card,
          'CO card shows AI4 emergency badge, alert, and 1916 referral form')

    agency_card = card(queue_page, agency)
    check('AI: Other agency: Indian Railways' in agency_card and 'AI Other-Agency Alert' in agency_card,
          'CO card shows AI4 other-agency badge and alert')

    # Emergency referral authorization & validation checks.
    fo = Browser()
    fo.sign_in('FO001', 'Demo@12345')
    emerg_id = case(emerg, 'id')
    ref_fields, _ = forms(emerg_card, 'name="emergencyNote"')
    fo.post('/complaint-officer', ref_fields + [('id', emerg_id), ('service', '1916'), ('emergencyNote', 'Unauthorized')])
    check(case(emerg, 'emergency_referred_at IS NULL') == 't', 'field officer cannot log emergency referral')

    act(co, 'queue', emerg, 'name="emergencyNote"', service='1916', emergencyNote='')
    check(case(emerg, 'emergency_referred_at IS NULL') == 't', 'emergency referral requires a note')

    act(co, 'queue', emerg, 'name="emergencyNote"', service='1916', emergencyNote='Referred to 1916 disaster control; team alerted')
    check(case(emerg, "status, emergency_service, emergency_referred_at IS NOT NULL") == 'filed|1916|t',
          'D54: emergency referral logs service and timestamp without closing or changing status')
    check(psql(f"SELECT new_value->>'service', (new_value->>'ai_flagged')::boolean FROM audit_log WHERE action='emergency_referred' AND target='{emerg}'")
          == '1916|t', 'D56: emergency_referred logged with ai_flagged=true in audit_log')

    emerg_card_after = card(co.get('/complaint-officer?tab=queue')[2], emerg)
    check('Referred to 1916' in emerg_card_after and 'Emergency referred' in emerg_card_after,
          'referred badge, banner, and history appear on CO card')

    # D54: emergency case can still be assigned for BMC follow-up after referral.
    fo1_id = psql("SELECT id FROM users WHERE staff_id = 'FO001'")
    act(co, 'queue', emerg, 'name="officer"', type='pothole', department='roads_traffic', severity='high', officer=fo1_id)
    check(case(emerg, 'status') == 'assigned', 'referred emergency case can still be assigned to a Field Officer')

    # K3 Flagging with AI-flag agreement + Ward Officer AI-ranked duplicate linking.
    act(co, 'queue', pothole_dup, 'name="note"', reason='duplicate', note=f'Possible duplicate of {pothole_orig}')
    check(psql(f"SELECT (new_value->>'ai_flagged')::boolean FROM audit_log WHERE action='case_flagged' AND target='{pothole_dup}'") == 't',
          'D56: case_flagged records ai_flagged=true when matching AI3 duplicate')

    act(co, 'queue', agency, 'name="note"', reason='other_agency', note='Indian Railways jurisdiction')
    check(psql(f"SELECT (new_value->>'ai_flagged')::boolean FROM audit_log WHERE action='case_flagged' AND target='{agency}'") == 't',
          'D56: case_flagged records ai_flagged=true when matching AI4 other_agency')

    wo = Browser()
    wo.sign_in('WO001', 'Demo@12345')
    pothole_dup_id = case(pothole_dup, 'id')
    pothole_orig_id = case(pothole_orig, 'id')
    wo_dup_page = wo.get(f'/ward-officer/{pothole_dup_id}')[2]
    select_block = re.search(r'<select name="duplicateOf".*?</select>', wo_dup_page, re.S).group(0)
    first_real_opt = re.findall(r'<option value="(\d+)"[^>]*>(.*?)</option>', select_block)[0]
    check(first_real_opt[0] == pothole_orig_id and 'AI match' in first_real_opt[1],
          'Ward Officer duplicateOf dropdown ranks AI3-matched candidate first with AI match label')

    print(f'ALL {sign_in.passed} FLAGS CHECKS PASSED')


if __name__ == '__main__':
    main()
