#!/usr/bin/env python3
"""D13 Marathi translation, AI15 priority scoring & override, and AI16 urgent deadline tests. Run with tests/run.sh."""
import re

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import ANDHERI, citizen, filed_number, send_complaint, wait_for_suggestion
from routing import COLABA, act, card as co_card, case, forms, officer_id
from ward import submit_inspection

# Two isolated spots inside K/W (>300m apart and >300m from ANDHERI) so spot-repeat & duplicate counts are controlled.
SPOT_HOTSPOT = ('72.8325', '19.1390')
SPOT_HOTSPOT_NEAR = ('72.8325', '19.13908')  # ~9m north of SPOT_HOTSPOT
SPOT_ISOLATED = ('72.8365', '19.1420')


def file(browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def main():
    sign_in.passed = 0
    c = citizen('9820000021')
    c_form = c.form('/report', 'name="photos"')

    # 1. D13 (D59): Marathi description is translated to English for Jev while original Marathi is preserved.
    mr_text = 'रस्त्यावर मोठा धोकादायक खड्डा पडला आहे'
    mr_case = file(c, c_form, mr_text, place=SPOT_ISOLATED)
    check(
        case(mr_case, 'description, description_en, translation_model, suggested_type, suggested_severity, suggested_deadline_urgent')
        == f'{mr_text}|DANGER Large pothole on the road|mock/translate-model|pothole|high|t',
        'D59: Marathi complaint translated to description_en while preserving original description and driving Jev AI2/AI16',
    )

    # T1: Translation failure falls back gracefully to original text without failing suggestion.
    mr_fail = file(c, c_form, 'किरकोळ खड्डा TRANS_ERR', place=SPOT_ISOLATED)
    check(
        case(mr_fail, 'description, description_en IS NULL, suggestion')
        == 'किरकोळ खड्डा TRANS_ERR|t|done',
        'T1: translation failure preserves original text and falls back to raw description for Jev',
    )

    # 2. AI16 (D63): Urgent vs normal deadline suggestion, CO AssignForm toggle, and X5 CaseHistory.
    urgent_ai = file(c, c_form, 'DANGER URGENT collapsed drain cover', place=SPOT_ISOLATED)
    normal_ai = file(c, c_form, 'MINOR faded zebra crossing', place=SPOT_ISOLATED)
    co_keep_normal = file(c, c_form, 'DANGER open wire hazard', place=SPOT_ISOLATED)

    check(case(urgent_ai, 'suggested_deadline_urgent') == 't', 'AI16: Jev sets suggested_deadline_urgent=true for urgent complaint')
    check(case(normal_ai, 'suggested_deadline_urgent') == 'f', 'AI16: Jev sets suggested_deadline_urgent=false for normal complaint')

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')

    co_page = co.get('/complaint-officer?tab=queue')[2]
    mr_card = co_card(co_page, mr_case)
    check('English translation for model' in mr_card and 'DANGER Large pothole on the road' in mr_card,
          'CO card details show English translation alongside original Marathi text')

    urgent_card = co_card(co_page, urgent_ai)
    check(re.search(r'<input[^>]*name="deadlineUrgent"[^>]*checked', urgent_card) is not None
          and 'Half-deadline: 24h (normal: 48h)' in urgent_card
          and 'AI suggests urgent half-deadline' in urgent_card,
          'AI16: CO AssignForm prefills urgent half-deadline checkbox, shows 24h vs 48h preview, and shows AI hint')

    normal_card = co_card(co_page, normal_ai)
    check(re.search(r'<input[^>]*name="deadlineUrgent"[^>]*checked', normal_card) is None
          and 'AI suggests normal deadline' in normal_card,
          'AI16: CO AssignForm leaves urgent checkbox unchecked when AI suggests normal')

    # Assign urgent_ai confirming half-deadline (48h -> 24h).
    act(co, 'queue', urgent_ai, 'name="officer"', type='pothole', department='roads_traffic', severity='high',
        officer=fo1_id, deadlineUrgent='1')
    check(
        case(urgent_ai, 'deadline_urgent, deadline_hours, round(extract(epoch FROM deadline_at - created_at)/3600)')
        == 't|24|24',
        'AI16: confirming urgent half-deadline halves SLA from 48h to 24h counted from filing',
    )
    check('Urgent half-deadline' in co_card(co.get('/complaint-officer?tab=assigned')[2], urgent_ai)
          and 'AI suggestion kept' in co_card(co.get('/complaint-officer?tab=assigned')[2], urgent_ai),
          'X5: CaseHistory logs urgent half-deadline with AI suggestion kept')

    # Assign normal_ai overriding to urgent half-deadline.
    act(co, 'queue', normal_ai, 'name="officer"', type='pothole', department='roads_traffic', severity='medium',
        officer=fo1_id, deadlineUrgent='1')
    check(case(normal_ai, 'deadline_urgent, deadline_hours') == 't|24',
          'AI16: CO can choose urgent half-deadline even when AI suggested normal')
    check('changed from AI: Normal deadline' in co_card(co.get('/complaint-officer?tab=assigned')[2], normal_ai),
          'X5: CaseHistory records deadline override from AI normal suggestion')

    # Assign co_keep_normal leaving urgent unchecked despite AI urgent suggestion.
    act(co, 'queue', co_keep_normal, 'name="officer"', type='pothole', department='roads_traffic', severity='medium',
        officer=fo1_id)
    check(case(co_keep_normal, 'deadline_urgent, deadline_hours') == 'f|48',
          'AI16: CO keeps normal 48h deadline when urgent checkbox is unchecked')
    check('changed from AI: Urgent half-deadline' in co_card(co.get('/complaint-officer?tab=assigned')[2], co_keep_normal),
          'X5: CaseHistory records normal deadline chosen over AI urgent suggestion')

    # 3. AI15 (D60, D61): Combined priority score + DB facts (repeat_count, duplicate_count, time_left) across CO/FO/WO.
    hotspot_1 = file(c, c_form, 'broken road surface near gate', place=SPOT_HOTSPOT)
    hotspot_2 = file(c, c_form, 'broken road crater near gate', place=SPOT_HOTSPOT_NEAR)
    hotspot_3 = file(c, c_form, 'broken road patch outside gate', place=SPOT_HOTSPOT_NEAR)
    isolated_med = file(c, c_form, 'broken road single spot', place=('72.8380', '19.1430'))

    h1_id = case(hotspot_1, 'id')
    i1_id = case(isolated_med, 'id')
    counts_hot = psql(f"SELECT case_spot_repeat_count(id, ward, location, created_at), case_duplicate_count(id) FROM complaints WHERE id = {h1_id}")
    counts_iso = psql(f"SELECT case_spot_repeat_count(id, ward, location, created_at), case_duplicate_count(id) FROM complaints WHERE id = {i1_id}")
    hot_rep, hot_dup = [int(x) for x in counts_hot.split('|')]
    iso_rep, iso_dup = [int(x) for x in counts_iso.split('|')]
    check(hot_rep >= 2 and hot_dup >= 2 and iso_rep == 0 and iso_dup == 0,
          f'D61: DB counts spot repeats ({hot_rep} vs {iso_rep}) and bidirectional duplicates ({hot_dup} vs {iso_dup})')

    co_queue = co.get('/complaint-officer?tab=queue')[2]
    check(co_queue.index(f'id="{hotspot_1}"') < co_queue.index(f'id="{isolated_med}"'),
          'D60: CO queue ranks same-risk hotspot case above isolated case using DB repeat/duplicate facts')
    h1_card = co_card(co_queue, hotspot_1)
    check(f'Repeat complaints at spot: {hot_rep}' in h1_card and f'Duplicate reports: {hot_dup}' in h1_card
          and 'Priority:' in h1_card,
          'AI15: CO card displays priority score, repeat spot count, and duplicate count')

    # T1: Unrated cases (urgency IS NULL) sort among themselves by DB-counted facts.
    c2 = citizen('9820000022')
    c2_form = c2.form('/report', 'name="photos"')
    unrated_hot = file(c2, c2_form, 'FAIL', place=SPOT_HOTSPOT)
    unrated_iso = file(c2, c2_form, 'FAIL', place=('72.8395', '19.1440'))
    co_queue_unrated = co.get('/complaint-officer?tab=queue')[2]
    check(co_queue_unrated.index(f'id="{isolated_med}"') < co_queue_unrated.index(f'id="{unrated_hot}"')
          < co_queue_unrated.index(f'id="{unrated_iso}"'),
          'T1/D60: rated cases precede unrated cases, and unrated cases sort by DB repeat/duplicate facts')

    # 4. D62: Priority override across CO, FO, and WO + authorization + audit log + case_history.
    low_case = file(c2, c2_form, 'MINOR loose kerb stone', place=('72.8395', '19.1440'))
    high_case = file(c2, c2_form, 'DANGER collapsed slab', place=('72.8395', '19.1440'))

    # CO overrides low_case -> high with reason; low_case moves ahead of high_case!
    act(co, 'queue', low_case, 'name="priority"', priority='high', priorityReason='School gate safety hazard')
    check(case(low_case, 'priority_override, priority_override_reason') == 'high|School gate safety hazard',
          'D62: CO overrides priority to high with reason')
    check(psql(f"SELECT new_value->>'priority', new_value->>'reason' FROM audit_log WHERE action = 'priority_overridden' AND target = '{low_case}'")
          == 'high|School gate safety hazard',
          'D62: priority_overridden logged in audit_log')
    co_after_up = co.get('/complaint-officer?tab=queue')[2]
    check(co_after_up.index(f'id="{low_case}"') < co_after_up.index(f'id="{high_case}"'),
          'D60/D62: high priority override moves case above non-overridden high-urgency case')
    check('Priority (overridden): High' in co_card(co_after_up, low_case) and 'Priority changed' in co_card(co_after_up, low_case),
          'CO card shows overridden priority badge and CaseHistory entry')

    # CO overrides high_case -> low; moves below non-overridden cases.
    act(co, 'queue', high_case, 'name="priority"', priority='low', priorityReason='Duplicate follow-up only')
    co_after_down = co.get('/complaint-officer?tab=queue')[2]
    check(co_after_down.index(f'id="{isolated_med}"') < co_after_down.index(f'id="{high_case}"')
          and co_after_down.index(f'id="{unrated_hot}"') < co_after_down.index(f'id="{high_case}"'),
          'D60: low priority override ranks below non-overridden cases')

    # CO clears override on high_case back to calculated priority.
    act(co, 'queue', high_case, 'name="priority"', priority='', priorityReason='')
    check(case(high_case, 'priority_override IS NULL, priority_override_reason IS NULL') == 't|t',
          'D62: CO can clear priority override back to calculated priority')

    # Assign hotspot_1 and isolated_med to FO001 and verify FO queue, DB facts, and FO priority override.
    act(co, 'queue', hotspot_1, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    act(co, 'queue', isolated_med, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')

    fo_list = fo1.get('/field-officer')[2]
    check(fo_list.index(f'id="{hotspot_1}"') < fo_list.index(f'id="{isolated_med}"'),
          'AI15: FO queue ranks hotspot case before isolated case')
    hot_rep_now, hot_dup_now = [
        int(x) for x in psql(
            f"SELECT case_spot_repeat_count(id, ward, location, created_at), case_duplicate_count(id) FROM complaints WHERE id = {h1_id}"
        ).split('|')
    ]
    fo_h1_card = fo_list.split(f'id="{hotspot_1}"')[1].split('</article>')[0]
    check(f'Repeat complaints at spot: {hot_rep_now}' in fo_h1_card and f'Duplicate reports: {hot_dup_now}' in fo_h1_card,
          'AI15: FO list card displays DB repeat and duplicate counts')

    iso_id = case(isolated_med, 'id')
    fo_iso_detail = fo1.get(f'/field-officer/{iso_id}')[2]
    check('Repeat complaints at spot: 0' in fo_iso_detail and 'Duplicate reports: 0' in fo_iso_detail,
          'AI15: FO detail displays DB repeat and duplicate counts')

    # Authorization: FO002 cannot override FO001's case, and FO001 cannot override CO's filed case.
    fo_ov_fields, _ = forms(fo_iso_detail, 'name="priority"')
    fo2.post(f'/field-officer/{iso_id}', fo_ov_fields + [('id', iso_id), ('priority', 'high'), ('priorityReason', 'Hijack')])
    check(case(isolated_med, 'priority_override IS NULL') == 't', 'other FO cannot override unassigned case priority')
    co_ov_fields, _ = forms(co_card(co.get('/complaint-officer?tab=queue')[2], hotspot_2), 'name="priority"')
    fo1.post('/complaint-officer', co_ov_fields + [('id', case(hotspot_2, 'id')), ('priority', 'high'), ('priorityReason', 'Sneak')])
    check(case(hotspot_2, 'priority_override IS NULL') == 't', 'FO cannot call CO priority override action')

    # FO001 overrides isolated_med -> high; it jumps ahead of hotspot_1 on FO list.
    res_fo_ov = fo1.post(f'/field-officer/{iso_id}', fo_ov_fields + [('id', iso_id), ('priority', 'high'), ('priorityReason', 'Pipe exposed')])
    check(res_fo_ov[0] == 200 and 'Priority updated.' in res_fo_ov[2], 'D62: FO overrides priority on assigned case')
    fo_list_after = fo1.get('/field-officer')[2]
    check(fo_list_after.index(f'id="{isolated_med}"') < fo_list_after.index(f'id="{hotspot_1}"'),
          'D62: FO priority override immediately reorders FO queue')

    # Submit inspections for hotspot_1 and isolated_med, clear override first to verify WO priority ordering & override.
    fo1.post(f'/field-officer/{iso_id}', fo_ov_fields + [('id', iso_id), ('priority', ''), ('priorityReason', '')])
    submit_inspection(fo1, hotspot_1, severity='medium')
    submit_inspection(fo1, isolated_med, severity='medium')

    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')

    wo_list = wo1.get('/ward-officer')[2]
    check(wo_list.index(f'id="{hotspot_1}"') < wo_list.index(f'id="{isolated_med}"'),
          'AI15: WO To review queue ranks hotspot case before isolated case')
    wo_h1_card = wo_list.split(f'id="{hotspot_1}"')[1].split('</article>')[0]
    check(f'Repeat complaints at spot: {hot_rep_now}' in wo_h1_card and f'Duplicate reports: {hot_dup_now}' in wo_h1_card,
          'AI15: WO list card displays DB repeat and duplicate counts')

    wo_iso_detail = wo1.get(f'/ward-officer/{iso_id}')[2]
    wo_ov_fields, _ = forms(wo_iso_detail, 'name="priority"')
    # Cross-ward WO002 cannot override K/W case.
    wo2.post(f'/ward-officer/{iso_id}', wo_ov_fields + [('id', iso_id), ('priority', 'high'), ('priorityReason', 'Cross ward')])
    check(case(isolated_med, 'priority_override IS NULL') == 't', 'cross-ward WO cannot override priority')

    res_wo_ov = wo1.post(f'/ward-officer/{iso_id}', wo_ov_fields + [('id', iso_id), ('priority', 'high'), ('priorityReason', 'Ward escalation')])
    check(res_wo_ov[0] == 200 and 'Priority updated.' in res_wo_ov[2], 'D62: WO overrides priority on inspected case')
    wo_list_after = wo1.get('/ward-officer')[2]
    check(wo_list_after.index(f'id="{isolated_med}"') < wo_list_after.index(f'id="{hotspot_1}"'),
          'D62: WO priority override immediately reorders WO queue')

    # 5. Marathi i18n check across priority & deadline UI.
    co.cookies['lang'] = 'mr'
    co_mr = co.get('/complaint-officer?tab=queue')[2]
    check('प्राधान्य' in co_mr and 'याच ठिकाणी मागील तक्रारी' in co_mr
          and 'पुनरावृत्ती तक्रारी' in co_mr and 'तातडीची निम्मी मुदत' in co_mr and 'प्राधान्य बदला' in co_mr,
          'Marathi i18n renders priority score, DB facts, urgent half-deadline toggle, and override form')
    co.cookies['lang'] = 'en'

    print(f'ALL {sign_in.passed} PRIORITY CHECKS PASSED')


if __name__ == '__main__':
    main()
