#!/usr/bin/env python3
"""Ward Officer review and decision tests. Run with tests/run.sh, after inspection.py and before sign_in.py."""
import re

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import JPEG, ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion
from routing import COLABA, act, case, forms, officer_id
from inspection import photo_hidden, photo_request, post_multipart


def file(phone_browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(phone_browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def submit_inspection(fo_browser, number, severity='medium', cost='1000', report='Site inspected and verified.'):
    cid = case(number, 'id')
    page = fo_browser.get(f'/field-officer/{cid}')[2]
    fields, _ = forms(page, 'name="checklistCount"')
    res = post_multipart(
        fo_browser,
        f'/field-officer/{cid}',
        fields + [
            ('id', cid), ('checklistCount', '3'), ('check_0', 'on'),
            ('remarks', 'Initial site check'), ('severity', severity),
            ('estimatedCost', cost), ('report', report), ('intent', 'submit'),
        ],
        [('photos', 'inspect.jpg', 'image/jpeg', JPEG)],
    )
    assert redirects_to(res, '/field-officer'), (number, res[:2])


def ward_act(wo_browser, case_id, kind, **values):
    page = wo_browser.get(f'/ward-officer/{case_id}')[2]
    fields, _ = forms(page, f'value="{kind}"')
    return wo_browser.post(
        f'/ward-officer/{case_id}',
        fields + [('id', values.pop('id', case_id)), ('kind', kind)] + list(values.items()),
    )


def main():
    sign_in.passed = 0
    c = citizen('9820000088')
    c_form = c.form('/report', 'name="photos"')

    overdue_inspected = file(c, c_form, 'MINOR kerb crack')
    high_inspected = file(c, c_form, 'DANGER open pit')
    low_inspected = file(c, c_form, 'MINOR chipped slab')
    flagged_dup = file(c, c_form, 'broken road')
    flagged_agency = file(c, c_form, 'MINOR loose cable')
    flagged_wrong = file(c, c_form, 'water leak near gate')
    elsewhere = file(c, c_form, 'DANGER pit in A ward', place=COLABA)

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')

    for number, sev in [(overdue_inspected, 'low'), (high_inspected, 'high'), (low_inspected, 'low')]:
        act(co, 'queue', number, 'name="officer"', type='pothole', department='roads_traffic', severity=sev, officer=fo1_id)
    psql(f"UPDATE complaints SET deadline_at = now() - interval '3 hours' WHERE tracking_number = '{overdue_inspected}'")

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    for number, sev in [(overdue_inspected, 'low'), (high_inspected, 'high'), (low_inspected, 'low')]:
        submit_inspection(fo1, number, severity=sev)

    act(co, 'queue', flagged_dup, 'name="note"', reason='duplicate', note='Same pit reported earlier')
    act(co, 'queue', flagged_agency, 'name="note"', reason='other_agency', note='Adani electricity pole')
    act(co, 'queue', flagged_wrong, 'name="note"', reason='other', note='Unclear if valid')

    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')  # K/W only
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')  # G/N only

    high_id = case(high_inspected, 'id')
    low_id = case(low_inspected, 'id')
    dup_id = case(flagged_dup, 'id')
    agency_id = case(flagged_agency, 'id')
    wrong_id = case(flagged_wrong, 'id')
    elsewhere_id = case(elsewhere, 'id')

    # Role & ward isolation.
    check(redirects_to(co.get('/ward-officer'), '/complaint-officer'), 'CO redirected from /ward-officer')
    check(redirects_to(fo1.get(f'/ward-officer/{high_id}'), '/field-officer'), 'FO redirected from /ward-officer/[id]')
    check(wo2.get(f'/ward-officer/{high_id}')[0] == 404, 'ward officer in G/N gets 404 for K/W case')

    review_page = wo1.get('/ward-officer')[2]
    check('K/West Ward' in review_page, 'ward officer sees own ward')
    order = [review_page.index(f'id="{n}"') for n in (overdue_inspected, high_inspected, low_inspected)]
    check(order == sorted(order), 'To review queue shows overdue first, then highest urgency')
    check(elsewhere not in review_page and flagged_dup not in review_page, 'other wards and flagged cases excluded from To review')

    # Photo access rules for ward_officer.
    high_cit_photo = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'complaint'")
    high_insp_photo = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'inspection'")
    elsewhere_photo = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {elsewhere_id} AND kind = 'complaint'")
    check(photo_request(wo1, high_cit_photo).status == 200 and photo_request(wo1, high_insp_photo).status == 200,
          'ward officer views citizen and inspection photos in own ward')
    check(photo_hidden(wo2, high_cit_photo) and photo_hidden(wo1, elsewhere_photo),
          'ward officer cannot view photos outside own ward')

    # Detail page renders inspection, T1 AI hook notice, and X5 case history.
    high_detail = wo1.get(f'/ward-officer/{high_id}')[2]
    check('Site inspected and verified.' in high_detail and 'Case summary &amp; contradictions' in high_detail and 'Case history' in high_detail,
          'ward detail page renders inspection, AI7/AI8 hook notice, and case history')

    # Validation & authorization checks on inspected case.
    res_empty_order = ward_act(wo1, high_id, 'approve', orderText='', reason='')
    check(case(high_inspected, 'status') == 'inspected' and 'Write or confirm the order text' in res_empty_order[2],
          'approve requires order text')
    res_empty_ret = ward_act(wo1, high_id, 'return_fo', reason='')
    check(case(high_inspected, 'status') == 'inspected' and 'Write a reason' in res_empty_ret[2],
          'return to FO requires a reason')
    res_empty_rej = ward_act(wo1, high_id, 'reject', reason='Not valid', orderText='')
    check(case(high_inspected, 'status') == 'inspected' and 'Write or confirm the order text' in res_empty_rej[2],
          'reject requires order text')

    # Cross-ward & wrong-role action attempts fail silently/safely.
    approve_fields, _ = forms(high_detail, 'value="approve"')
    wo2.post(f'/ward-officer/{high_id}', approve_fields + [('id', high_id), ('kind', 'approve'), ('orderText', 'Sneak')])
    fo1.post(f'/ward-officer/{high_id}', approve_fields + [('id', high_id), ('kind', 'approve'), ('orderText', 'Sneak')])
    check(case(high_inspected, 'status') == 'inspected', 'other ward officer and FO cannot approve case')

    # W2 Approve: inspected -> approved.
    res_app = ward_act(wo1, high_id, 'approve', orderText='Proceed with hot-mix patch repair.', reason='Photo confirms pothole')
    check(redirects_to(res_app, '/ward-officer') and high_inspected in res_app[1], 'approve redirects with tracking banner')
    check(case(high_inspected, 'status') == 'approved', 'approved status saved')
    check(psql(f"SELECT decision FROM ward_reviews WHERE complaint_id = {high_id}") == 'approved', 'ward_reviews records approval')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{high_inspected}' ORDER BY id DESC LIMIT 1") == 'case_approved',
          'case_approved audit logged')
    check(photo_request(fo1, high_cit_photo).status == 200, 'FO keeps photo access on approved case for F5')

    # Verify approved case still counts in officersFor open workload.
    psql("INSERT INTO users (role, name, staff_id, password_hash, designation, department) VALUES "
         "('field_officer', 'Second Roads', 'TESTWARD', 'x', 'sub_engineer', 'roads_traffic'); "
         "INSERT INTO user_wards SELECT id, 'K/W' FROM users WHERE staff_id = 'TESTWARD'")
    try:
        test_open = file(c, c_form, 'MINOR open check')
        co_queue = co.get('/complaint-officer')[2]
        from routing import card as co_card
        _, sel_body = forms(co_card(co_queue, test_open), 'name="officer"')
        chosen = re.search(r'<select name="officer".*?</select>', sel_body, re.S).group(0)
        fo1_open = re.search(rf'FO001[^<]*\((\d+) open', chosen).group(1)
        check(int(fo1_open) >= 2, 'approved case still counted in FO open workload')
    finally:
        psql("DELETE FROM users WHERE staff_id = 'TESTWARD'")

    # W2 Return to Field Officer (D39): inspected -> assigned, preserving officer_id, no redundant photo required on resubmit.
    res_ret = ward_act(wo1, low_id, 'return_fo', reason='Verify exact cost estimate and clarify dimensions')
    check(redirects_to(res_ret, '/ward-officer') and low_inspected in res_ret[1], 'return to FO redirects with banner')
    check(case(low_inspected, f"status, officer_id = {fo1_id}, ward_return_reason")
          == 'assigned|t|Verify exact cost estimate and clarify dimensions',
          'D39: status returns to assigned keeping officer_id and setting ward_return_reason')
    fo_queue = fo1.get('/field-officer')[2]
    check(low_inspected in fo_queue and 'Returned by Ward Officer' in fo_queue and 'Verify exact cost estimate' in fo_queue,
          'FO queue highlights Ward-returned case and reason')

    fo_low_page = fo1.get(f'/field-officer/{low_id}')[2]
    check('Previous inspection' in fo_low_page and 'Verify exact cost estimate' in fo_low_page,
          'FO detail page shows previous submitted inspection and Ward note')
    resub_fields, _ = forms(fo_low_page, 'name="checklistCount"')
    res_resub = post_multipart(fo1, f'/field-officer/{low_id}', resub_fields + [
        ('id', low_id), ('checklistCount', '3'), ('check_0', 'on'),
        ('remarks', 'Updated dimensions'), ('severity', 'low'), ('estimatedCost', '450'),
        ('report', 'Re-checked site: minor chipped slab 0.4m, cost ₹450.'), ('intent', 'submit'),
    ])
    check(redirects_to(res_resub, '/field-officer') and low_inspected in res_resub[1],
          'FO can resubmit after Ward return without uploading a redundant photo')
    check(case(low_inspected, 'status, ward_return_reason IS NULL') == 'inspected|t',
          'resubmit clears ward_return_reason and returns status to inspected')

    # W2 Reject: inspected -> rejected with reason & order.
    low_detail_again = wo1.get(f'/ward-officer/{low_id}')[2]
    check('Earlier Ward Officer reviews' in low_detail_again and 'minor chipped slab 0.4m' in low_detail_again,
          'WO sees updated inspection and earlier review round')
    res_rej = ward_act(wo1, low_id, 'reject', reason='Private property slab, not municipal road', orderText='Reject complaint; outside municipal road asset.')
    check(redirects_to(res_rej, '/ward-officer') and low_inspected in res_rej[1], 'reject redirects with banner')
    check(case(low_inspected, 'status, closed_at IS NOT NULL') == 'rejected|t',
          'rejected status and closed_at recorded')

    # K3 Flagged cases: duplicate link, non-BMC close, and return to CO.
    flagged_list = wo1.get('/ward-officer?tab=flagged')[2]
    check(flagged_dup in flagged_list and flagged_agency in flagged_list and flagged_wrong in flagged_list,
          'Flagged tab lists all K/W flagged cases')

    res_no_dup = ward_act(wo1, dup_id, 'flag_close', duplicateOf='', reason='Dup', orderText='Close dup')
    check(case(flagged_dup, 'status') == 'flagged' and 'Select the existing case' in res_no_dup[2],
          'duplicate flag close requires selecting existing case')
    res_cross_dup = ward_act(wo1, dup_id, 'flag_close', duplicateOf=elsewhere_id, reason='Dup', orderText='Close dup')
    check(case(flagged_dup, 'status') == 'flagged' and 'same ward' in res_cross_dup[2],
          'cross-ward duplicate link refused')
    res_dup_ok = ward_act(wo1, dup_id, 'flag_close', duplicateOf=high_id, reason='Same pit on same lane', orderText='Close as duplicate of open pit.')
    check(redirects_to(res_dup_ok, '/ward-officer') and flagged_dup in res_dup_ok[1], 'duplicate close redirects')
    check(case(flagged_dup, f"status, duplicate_of_id = {high_id}, closed_at IS NOT NULL") == 'closed|t|t',
          'duplicate close sets closed status, duplicate_of_id, and closed_at')

    res_agency_ok = ward_act(wo1, agency_id, 'flag_close', duplicateOf='', reason='Adani utility asset', orderText='Close; refer to Adani Electricity.')
    check(redirects_to(res_agency_ok, '/ward-officer') and flagged_agency in res_agency_ok[1], 'other_agency close redirects')
    check(case(flagged_agency, 'status, duplicate_of_id IS NULL, closed_at IS NOT NULL') == 'closed|t|t',
          'other_agency closes without duplicate_of_id')

    res_empty_co = ward_act(wo1, wrong_id, 'flag_return', reason='')
    check(case(flagged_wrong, 'status') == 'flagged' and 'Write a reason' in res_empty_co[2],
          'returning flagged case to CO requires a reason')
    res_ret_co = ward_act(wo1, wrong_id, 'flag_return', reason='Valid municipal water leak; route to Water Supply')
    check(redirects_to(res_ret_co, '/ward-officer') and flagged_wrong in res_ret_co[1], 'flag return to CO redirects')
    check(case(flagged_wrong, 'status, return_reason, flag_reason IS NULL, flag_note IS NULL')
          == 'returned|Valid municipal water leak; route to Water Supply|t|t',
          'D39: flag_return sets status=returned, return_reason, and clears flag fields')

    co_queue_after = co.get('/complaint-officer?tab=queue')[2]
    check(flagged_wrong in co_queue_after and 'Returned by Ward Officer' in co_queue_after
          and 'Valid municipal water leak; route to Water Supply' in co_queue_after,
          'returned flagged case appears in CO queue with Ward Officer note')
    water_fo_id = psql("SELECT id FROM users WHERE role = 'field_officer' AND department = 'water_supply' LIMIT 1")
    act(co, 'queue', flagged_wrong, 'name="officer"', type='water_leak', department='water_supply', severity='medium',
        officer=water_fo_id)
    check(case(flagged_wrong, 'status, return_reason IS NULL') == 'assigned|t', 'CO can route Ward-returned case')

    # Decided tab & case_history view checks.
    decided_page = wo1.get('/ward-officer?tab=decided')[2]
    for n in (high_inspected, low_inspected, flagged_dup, flagged_agency):
        check(n in decided_page, f'{n} appears in Decided tab')
    check(psql(f"SELECT count(*) FROM case_history WHERE target = '{low_inspected}' AND action IN ('ward_returned','case_rejected')") == '2',
          'case_history exposes ward_returned and case_rejected')

    print(f'ALL {sign_in.passed} WARD REVIEW CHECKS PASSED')


if __name__ == '__main__':
    main()
