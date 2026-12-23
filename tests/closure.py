#!/usr/bin/env python3
"""Field Officer completion photo & closure tests (F5). Run with tests/run.sh, after ward.py and before sign_in.py."""
import re

import sign_in
from sign_in import Browser, check, psql, redirects_to, refused
from filing import JPEG, ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion

PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 100


def unique_jpeg(tag):
    return JPEG + f'-{tag}'.encode()


def unique_png(tag):
    return PNG + f'-{tag}'.encode()
from routing import COLABA, act, card as co_card, case, forms, officer_id
from inspection import photo_hidden, photo_request, post_multipart
from ward import submit_inspection, ward_act


def file(phone_browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(phone_browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def main():
    sign_in.passed = 0
    c = citizen('9820000099')
    c_form = c.form('/report', 'name="photos"')

    overdue_case = file(c, c_form, 'MINOR cracked drain edge')
    high_case = file(c, c_form, 'DANGER collapsed kerb')
    low_case = file(c, c_form, 'MINOR loose paving block')
    streetlight_case = file(c, c_form, 'Streetlight off near lane')
    elsewhere = file(c, c_form, 'DANGER pit in A ward', place=COLABA)

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')
    fo2_id = officer_id('FO002')

    for number, sev in [(overdue_case, 'low'), (high_case, 'high'), (low_case, 'low')]:
        act(co, 'queue', number, 'name="officer"', type='pothole', department='roads_traffic', severity=sev, officer=fo1_id)
    act(co, 'queue', streetlight_case, 'name="officer"', type='light_not_working', department='ward_maintenance', severity='medium', officer=fo2_id)

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')

    for number, sev in [(overdue_case, 'low'), (high_case, 'high'), (low_case, 'low')]:
        submit_inspection(fo1, number, severity=sev)
    submit_inspection(fo2, streetlight_case, severity='medium', cost='0', report='Referred pole #9 to BEST.')

    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')

    overdue_id = case(overdue_case, 'id')
    high_id = case(high_case, 'id')
    low_id = case(low_case, 'id')
    light_id = case(streetlight_case, 'id')
    elsewhere_id = case(elsewhere, 'id')

    for cid, order in [
        (overdue_id, 'Repair cracked drain edge.'),
        (high_id, 'Rebuild collapsed kerb with concrete.'),
        (low_id, 'Reset paving block.'),
        (light_id, 'Coordinate with BEST and verify streetlight at night.'),
    ]:
        res = ward_act(wo1, cid, 'approve', orderText=order, reason='Inspection verified')
        assert redirects_to(res, '/ward-officer'), (cid, res[:2])

    # Make overdue_case past its deadline while approved (D47: SLA keeps running until closure).
    psql(f"UPDATE complaints SET deadline_at = now() - interval '4 hours' WHERE tracking_number = '{overdue_case}'")

    # D45 + D47: Field Officer sees 4 tabs; To complete shows approved cases overdue-first, then urgency.
    approved_page = fo1.get('/field-officer?tab=approved')[2]
    check('To inspect' in approved_page and 'To complete' in approved_page
          and 'Submitted' in approved_page and 'Closed' in approved_page,
          'FO sees all 4 workflow tabs')
    order = [approved_page.index(f'id="{n}"') for n in (overdue_case, high_case, low_case)]
    check(order == sorted(order), 'To complete lists overdue approved case first, then highest urgency')
    check('Overdue' in approved_page.split(f'id="{overdue_case}"')[1].split('</article>')[0],
          'approved overdue case retains Overdue badge')
    check(streetlight_case not in approved_page and elsewhere not in approved_page,
          'other officers and other wards excluded from To complete')

    light_queue = fo2.get('/field-officer?tab=approved')[2]
    check(streetlight_case in light_queue and 'Night photo required' in light_queue,
          'streetlight case shows Night photo required badge on To complete')

    # Role & isolation checks.
    check(redirects_to(co.get(f'/field-officer/{high_id}'), '/complaint-officer'), 'CO redirected from /field-officer/[id]')
    check(redirects_to(wo1.get(f'/field-officer/{high_id}'), '/ward-officer'), 'WO redirected from /field-officer/[id]')
    check(fo2.get(f'/field-officer/{high_id}')[0] == 404, 'other FO gets 404 on approved case')
    check(fo1.get(f'/field-officer/{light_id}')[0] == 404, 'FO1 gets 404 on FO2 approved case')
    check(fo1.get(f'/field-officer/{elsewhere_id}')[0] == 404, 'FO gets 404 on other ward case')

    # Detail page renders Ward order, completion form, T1 hook notice, and no inspection/return forms.
    high_detail = fo1.get(f'/field-officer/{high_id}')[2]
    check('Rebuild collapsed kerb with concrete.' in high_detail
          and 'Work completion &amp; closure' in high_detail
          and 'AI before/after improvement check' in high_detail,
          'approved detail shows Ward order, completion form, and AI9/AI14 hook notice')
    check('name="checklistCount"' not in high_detail and 'Return wrongly routed case' not in high_detail,
          'approved case cannot be re-inspected or returned to CO')
    check('Night-time photo required' not in high_detail, 'non-streetlight case does not show night-photo banner')

    light_detail = fo2.get(f'/field-officer/{light_id}')[2]
    check('Night-time photo required (streetlight)' in light_detail
          and 'night-time photos showing the working streetlight' in light_detail,
          'D46: streetlight case shows night_photo guidance banner')

    # Cross-officer POST to complete fails safely.
    high_fields, _ = forms(high_detail, 'name="note"')
    post_multipart(fo2, f'/field-officer/{high_id}', high_fields + [('id', high_id), ('note', 'Sneak')],
                   [('photos', 'done.jpg', 'image/jpeg', JPEG)])
    check(case(high_case, 'status') == 'approved', 'other FO cannot complete another officer case')

    # Validation checks on completion form.
    res_no_photo = post_multipart(fo1, f'/field-officer/{high_id}', high_fields + [('id', high_id), ('note', 'Done')])
    check(case(high_case, 'status') == 'approved' and 'Add at least 1 completion photo' in res_no_photo[2],
          'completion requires at least 1 photo')

    res_bad_file = post_multipart(fo1, f'/field-officer/{high_id}', high_fields + [('id', high_id), ('note', 'Done')],
                                  [('photos', 'bad.txt', 'text/plain', b'not an image')])
    check(case(high_case, 'status') == 'approved' and 'Add 1 to 3 photos' in res_bad_file[2],
          'invalid file rejected on completion upload')

    res_too_many = post_multipart(fo1, f'/field-officer/{high_id}', high_fields + [('id', high_id), ('note', 'Done')],
                                  [('photos', f'p{i}.jpg', 'image/jpeg', JPEG) for i in range(4)])
    check(case(high_case, 'status') == 'approved' and 'Add 1 to 3 photos' in res_too_many[2],
          'more than 3 completion photos rejected')

    # Record FO001 open workload while overdue_case, high_case, and low_case are all approved.
    psql("INSERT INTO users (role, name, staff_id, password_hash, designation, department) VALUES "
         "('field_officer', 'Second Roads', 'TESTWORKLOAD', 'x', 'sub_engineer', 'roads_traffic'); "
         "INSERT INTO user_wards SELECT id, 'K/W' FROM users WHERE staff_id = 'TESTWORKLOAD'")
    try:
        probe = file(c, c_form, 'MINOR probe case')
        co_queue = co.get('/complaint-officer')[2]
        _, sel_body = forms(co_card(co_queue, probe), 'name="officer"')
        chosen = re.search(r'<select name="officer".*?</select>', sel_body, re.S).group(0)
        fo1_open_before = int(re.search(rf'FO001[^<]*\((\d+) open', chosen).group(1))
    finally:
        psql("DELETE FROM users WHERE staff_id = 'TESTWORKLOAD'")

    # Successful completion & closure (2 unique photos + note).
    res_close_high = post_multipart(
        fo1, f'/field-officer/{high_id}',
        high_fields + [('id', high_id), ('note', 'Kerb rebuilt and cured cleanly.')],
        [('photos', 'after1.jpg', 'image/jpeg', unique_jpeg('high-1')),
         ('photos', 'after2.png', 'image/png', unique_png('high-2'))],
    )
    check(redirects_to(res_close_high, '/field-officer') and high_case in res_close_high[1],
          'completion redirects with closed tracking banner')
    check(case(high_case, 'status, closed_at IS NOT NULL') == 'closed|t', 'case status becomes closed with closed_at')
    check(psql(f"SELECT note FROM completions WHERE complaint_id = {high_id}") == 'Kerb rebuilt and cured cleanly.',
          'completions row stores optional note')
    check(psql(f"SELECT count(*) FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'completion' AND completion_id IS NOT NULL") == '2',
          'completion photos saved with kind=completion and completion_id')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{high_case}' ORDER BY id DESC LIMIT 1") == 'case_closed',
          'case_closed logged in audit_log')
    check(psql(f"SELECT count(*) FROM case_history WHERE target = '{high_case}' AND action = 'case_closed'") == '1',
          'case_history exposes case_closed')

    # DB trigger forbids deleting completion photos even by wardpravah_app.
    comp_photo_1 = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'completion' ORDER BY created_at, id LIMIT 1")
    check(refused('wardpravah_app', f"DELETE FROM complaint_photos WHERE id = '{comp_photo_1}'"),
          'DB trigger prevents deleting completion photos')

    # Close overdue_case without note (optional note check) and streetlight_case (night_photo proof).
    overdue_detail = fo1.get(f'/field-officer/{overdue_id}')[2]
    overdue_fields, _ = forms(overdue_detail, 'name="note"')
    res_close_overdue = post_multipart(
        fo1, f'/field-officer/{overdue_id}',
        overdue_fields + [('id', overdue_id), ('note', '')],
        [('photos', 'fixed.jpg', 'image/jpeg', unique_jpeg('overdue-1'))],
    )
    check(redirects_to(res_close_overdue, '/field-officer') and overdue_case in res_close_overdue[1],
          'completion succeeds with empty optional note')
    check(psql(f"SELECT note IS NULL FROM completions WHERE complaint_id = {overdue_id}") == 't',
          'empty completion note stored as NULL')

    light_fields, _ = forms(light_detail, 'name="note"')
    res_close_light = post_multipart(
        fo2, f'/field-officer/{light_id}',
        light_fields + [('id', light_id), ('note', 'Lamp glowing at 20:30.')],
        [('photos', 'night.jpg', 'image/jpeg', unique_jpeg('light-1'))],
    )
    check(redirects_to(res_close_light, '/field-officer') and streetlight_case in res_close_light[1],
          'streetlight case closes with night completion photo')

    # Closed tab, overdue hidden, and read-only detail view for Field Officer.
    fo1_closed_list = fo1.get('/field-officer?tab=closed')[2]
    check(high_case in fo1_closed_list and overdue_case in fo1_closed_list and low_case not in fo1_closed_list,
          'Closed tab lists completed cases only')
    check('Overdue' not in fo1_closed_list.split(f'id="{overdue_case}"')[1].split('</article>')[0],
          'D47: Overdue badge hidden on closed case')

    closed_detail = fo1.get(f'/field-officer/{high_id}')[2]
    check('Completion &amp; closure' in closed_detail and 'Kerb rebuilt and cured cleanly.' in closed_detail
          and 'Completed and closed by Field Officer' in closed_detail and 'name="note"' not in closed_detail,
          'FO closed detail renders read-only completion details and case_closed history')

    # Photo access rules for closed cases.
    check(photo_request(fo1, comp_photo_1).status == 200, 'assigned FO sees completion photo on closed case')
    check(photo_request(wo1, comp_photo_1).status == 200, 'ward officer sees completion photo in own ward')
    check(photo_request(co, comp_photo_1).status == 200, 'complaint officer sees completion photo in own ward')
    check(photo_hidden(fo2, comp_photo_1) and photo_hidden(wo2, comp_photo_1)
          and photo_hidden(c, comp_photo_1) and photo_hidden(Browser(), comp_photo_1),
          'other FO, cross-ward WO, citizen, and signed-out get 404 for completion photo')

    # Workload decrement check: closing 2 cases reduces FO001 open count by 2.
    psql("INSERT INTO users (role, name, staff_id, password_hash, designation, department) VALUES "
         "('field_officer', 'Second Roads', 'TESTWORKLOAD', 'x', 'sub_engineer', 'roads_traffic'); "
         "INSERT INTO user_wards SELECT id, 'K/W' FROM users WHERE staff_id = 'TESTWORKLOAD'")
    try:
        co_queue = co.get('/complaint-officer')[2]
        _, sel_body = forms(co_card(co_queue, probe), 'name="officer"')
        chosen = re.search(r'<select name="officer".*?</select>', sel_body, re.S).group(0)
        fo1_open_after = int(re.search(rf'FO001[^<]*\((\d+) open', chosen).group(1))
        check(fo1_open_after == fo1_open_before - 2,
              f'closed cases excluded from FO open workload ({fo1_open_before} -> {fo1_open_after})')
    finally:
        psql("DELETE FROM users WHERE staff_id = 'TESTWORKLOAD'")

    # Ward Officer Decided tab & detail page show completion photos & closure details (D47).
    wo_decided = wo1.get('/ward-officer?tab=decided')[2]
    check(high_case in wo_decided and low_case in wo_decided and streetlight_case in wo_decided,
          'WO Decided tab lists closed and approved cases')
    check(wo_decided.index(f'id="{streetlight_case}"') < wo_decided.index(f'id="{low_case}"'),
          'D47: newly closed cases sort ahead of older approved cases on Decided tab')

    wo_high_detail = wo1.get(f'/ward-officer/{high_id}')[2]
    check('Completion &amp; closure' in wo_high_detail and 'Kerb rebuilt and cured cleanly.' in wo_high_detail
          and comp_photo_1 in wo_high_detail and 'Completed and closed by Field Officer' in wo_high_detail,
          'WO detail shows completion photos, note, and case_closed history')

    wo_light_detail = wo1.get(f'/ward-officer/{light_id}')[2]
    check('Night-time streetlight photo proof' in wo_light_detail,
          'WO detail shows night_photo badge on closed streetlight case')

    print(f'ALL {sign_in.passed} CLOSURE CHECKS PASSED')


if __name__ == '__main__':
    main()
