#!/usr/bin/env python3
"""Field Officer inspection tests. Run with tests/run.sh, after routing.py and before sign_in.py."""
import re, uuid

import sign_in
from sign_in import Browser, check, psql, redirects_to, refused
from filing import JPEG, ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion
from routing import COLABA, act, case, forms, officer_id


def file(phone_browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(phone_browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def post_multipart(browser, path, fields, files=()):
    boundary = uuid.uuid4().hex
    body = b''
    for name, value in fields:
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
    for field_name, filename, content_type, data in files:
        body += (
            f'--{boundary}\r\nContent-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
            f'Content-Type: {content_type}\r\n\r\n'
        ).encode() + data + b'\r\n'
    return browser.request(path, body + f'--{boundary}--\r\n'.encode(), f'multipart/form-data; boundary={boundary}')


def photo_request(browser, photo_id):
    return browser.opener.open(sign_in.urllib.request.Request(
        f'{sign_in.BASE}/photos/{photo_id}',
        headers={'Cookie': '; '.join(f'{k}={v}' for k, v in browser.cookies.items())},
    ))


def photo_hidden(browser, photo_id):
    try:
        photo_request(browser, photo_id)
    except sign_in.urllib.error.HTTPError as error:
        return error.code == 404
    return False


def main():
    sign_in.passed = 0
    c = citizen('9820000066')
    c_form = c.form('/report', 'name="photos"')
    high = file(c, c_form, 'DANGER open pit')
    low = file(c, c_form, 'MINOR bump')
    overdue = file(c, c_form, 'MINOR faded sign')
    other_fo = file(c, c_form, 'broken pavement')
    elsewhere = file(c, c_form, 'DANGER in A ward', place=COLABA)

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')
    fo2_id = officer_id('FO002')

    # Assign high with medium severity initially so we can test Field Officer severity update (D36).
    for number in (high, low, overdue):
        act(co, 'queue', number, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    act(co, 'queue', other_fo, 'name="officer"', type='road_footpath_repair', department='ward_maintenance', severity='low', officer=fo2_id)
    psql(f"UPDATE complaints SET deadline_at = now() - interval '2 hours' WHERE tracking_number = '{overdue}'")

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')

    # F1 + X4: Overdue first, then high urgency, then low urgency; no other officer's or other ward's cases.
    queue_page = fo1.get('/field-officer')[2]
    order = [queue_page.index(f'id="{n}"') for n in (overdue, high, low)]
    check(order == sorted(order), 'field officer queue shows overdue first, then highest urgency')
    check('Overdue' in queue_page.split(f'id="{overdue}"')[1].split('</article>')[0], 'overdue badge shown')
    check(other_fo not in queue_page and elsewhere not in queue_page, 'other officers and other wards are hidden')

    # Photo access rules: assigned FO sees citizen photo; unassigned FO / other FO / citizen / anon get 404.
    high_citizen_photo = psql(f"SELECT p.id FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id WHERE tracking_number = '{high}'")
    elsewhere_photo = psql(f"SELECT p.id FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id WHERE tracking_number = '{elsewhere}'")
    check(photo_request(fo1, high_citizen_photo).headers['Content-Type'] == 'image/jpeg', 'assigned field officer sees citizen photo')
    check(photo_hidden(fo2, high_citizen_photo), 'another field officer in the same ward cannot see the photo')
    check(photo_hidden(fo1, elsewhere_photo), 'field officer cannot see unassigned case photo')
    check(photo_hidden(c, high_citizen_photo) and photo_hidden(Browser(), high_citizen_photo), 'citizen and signed out cannot see photo')

    # Role guard: Complaint Officer cannot open Field Officer pages.
    check(redirects_to(co.get('/field-officer'), '/complaint-officer'), 'complaint officer redirected from /field-officer')
    high_id = case(high, 'id')
    low_id = case(low, 'id')
    check(redirects_to(co.get(f'/field-officer/{high_id}'), '/complaint-officer'), 'complaint officer redirected from inspection page')

    # F2: Save draft inspection with 1 photo, partial checklist, remarks, cost.
    _, _, detail_page = fo1.get(f'/field-officer/{high_id}')
    check('Case history' in detail_page, 'case history visible on field inspection page')
    inspect_fields, _ = forms(detail_page, 'name="checklistCount"')
    draft_values = inspect_fields + [
        ('id', high_id), ('checklistCount', '3'), ('check_0', 'on'), ('note_0', 'Measured 1.2m wide'),
        ('remarks', 'Near bus stop'), ('severity', 'medium'), ('estimatedCost', '1500'), ('report', ''), ('intent', 'draft'),
    ]
    res = post_multipart(fo1, f'/field-officer/{high_id}', draft_values, [('photos', 'site1.jpg', 'image/jpeg', JPEG)])
    check(res[0] == 200 and 'Draft saved.' in res[2], 'draft inspection saves without changing case status')
    check(case(high, 'status') == 'assigned', 'status stays assigned after draft save')
    check(psql(f"SELECT count(*) FROM audit_log WHERE target = '{high}' AND action NOT IN ('complaint_filed','type_suggested','case_assigned')") == '0',
          'D37: draft save does not write to audit_log')
    draft_photo_1 = psql(f"SELECT p.id FROM complaint_photos p WHERE p.complaint_id = {high_id} AND p.kind = 'inspection'")
    check(bool(draft_photo_1), 'inspection photo stored with kind=inspection')
    check(photo_request(fo1, draft_photo_1).status == 200 and photo_request(co, draft_photo_1).status == 200,
          'assigned FO and CO can view inspection photo')
    check(photo_hidden(fo2, draft_photo_1), 'another FO cannot view draft inspection photo')

    # D35: Upload second draft photo, then delete it (allowed while unsubmitted, and disk file removed).
    _, _, detail_after_draft = fo1.get(f'/field-officer/{high_id}')
    inspect_fields2, _ = forms(detail_after_draft, 'name="checklistCount"')
    post_multipart(fo1, f'/field-officer/{high_id}', inspect_fields2 + [
        ('id', high_id), ('checklistCount', '3'), ('check_0', 'on'), ('remarks', 'Near bus stop'),
        ('severity', 'medium'), ('estimatedCost', '1500'), ('report', ''), ('intent', 'draft'),
    ], [('photos', 'site2.jpg', 'image/jpeg', JPEG)])
    check(psql(f"SELECT count(*) FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'inspection'") == '2', 'second draft photo uploaded')
    draft_photo_2 = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {high_id} AND kind = 'inspection' AND id <> '{draft_photo_1}'")
    _, _, with_two = fo1.get(f'/field-officer/{high_id}')
    del_fields, _ = forms(with_two, f'value="{draft_photo_2}"')
    fo1.post(f'/field-officer/{high_id}', del_fields + [('caseId', high_id), ('photoId', draft_photo_2)])
    check(psql(f"SELECT count(*) FROM complaint_photos WHERE id = '{draft_photo_2}'") == '0', 'unsubmitted draft photo deleted from DB')
    disk_gone = sign_in.subprocess.run(
        ['docker', 'compose', 'exec', '-T', 'web', 'test', '!', '-e', f'/data/uploads/{draft_photo_2}']
    ).returncode == 0
    check(disk_gone, 'deleted draft photo also removed from disk')

    # DB trigger refuses deleting citizen photo.
    check(refused('wardpravah_app', f"DELETE FROM complaint_photos WHERE id = '{high_citizen_photo}'"),
          'D35: DB trigger refuses deleting citizen complaint photo')

    # Validation & authorization checks before submit.
    fo2.post(f'/field-officer/{high_id}', inspect_fields + [
        ('id', high_id), ('checklistCount', '3'), ('severity', 'high'), ('estimatedCost', '100'), ('report', 'Hijack'), ('intent', 'submit'),
    ])
    check(case(high, 'status') == 'assigned', 'another field officer cannot submit someone else’s inspection')

    _, _, low_page = fo1.get(f'/field-officer/{low_id}')
    low_fields, _ = forms(low_page, 'name="checklistCount"')
    res_no_photo = post_multipart(fo1, f'/field-officer/{low_id}', low_fields + [
        ('id', low_id), ('checklistCount', '3'), ('severity', 'low'), ('estimatedCost', '0'), ('report', 'No photo'), ('intent', 'submit'),
    ])
    check(case(low, 'status') == 'assigned' and 'at least 1 inspection photo' in res_no_photo[2], 'submit refused without an inspection photo')

    res_bad_cost = post_multipart(fo1, f'/field-officer/{high_id}', inspect_fields + [
        ('id', high_id), ('checklistCount', '3'), ('severity', 'high'), ('estimatedCost', '-10'), ('report', 'Valid'), ('intent', 'submit'),
    ])
    check(case(high, 'status') == 'assigned' and 'non-negative' in res_bad_cost[2], 'negative estimated cost refused')

    res_bad_file = post_multipart(fo1, f'/field-officer/{high_id}', inspect_fields + [
        ('id', high_id), ('checklistCount', '3'), ('severity', 'high'), ('estimatedCost', '200'), ('report', 'Valid'), ('intent', 'draft'),
    ], [('photos', 'bad.jpg', 'image/jpeg', b'not-an-image')])
    check('JPEG or PNG' in res_bad_file[2], 'non-image file refused')

    # F3 (manual submit without AI) + D36 (severity update).
    _, _, latest_high_page = fo1.get(f'/field-officer/{high_id}')
    sub_fields, _ = forms(latest_high_page, 'name="checklistCount"')
    sub_res = post_multipart(fo1, f'/field-officer/{high_id}', sub_fields + [
        ('id', high_id), ('checklistCount', '3'), ('check_0', 'on'), ('note_0', 'Measured 1.2m wide'),
        ('remarks', 'Hot-mix patch needed'), ('severity', 'high'), ('estimatedCost', '2450.50'),
        ('report', 'Inspected pothole outside station; needs urgent patch repair.'), ('intent', 'submit'),
    ])
    check(redirects_to(sub_res, '/field-officer') and high in sub_res[1], 'submit redirects to field officer queue with tracking banner')
    check(case(high, 'status, severity') == 'inspected|high', 'D36: status becomes inspected and severity updates on submit')
    check(psql(f"SELECT new_value->>'severity', old_value->>'severity' FROM audit_log WHERE action = 'inspection_submitted' AND target = '{high}'") == 'high|medium',
          'inspection_submitted logs old and new severity')
    check(refused('wardpravah_app', f"DELETE FROM complaint_photos WHERE id = '{draft_photo_1}'"),
          'D35: DB trigger refuses deleting submitted inspection photo')

    # Submitted tab + X5 Case History view.
    submitted_list = fo1.get('/field-officer?tab=submitted')[2]
    check(high in submitted_list, 'submitted case appears under Submitted tab')
    submitted_detail = fo1.get(f'/field-officer/{high_id}')[2]
    check('Submitted inspection' in submitted_detail and 'Hot-mix patch needed' in submitted_detail and 'Inspection submitted' in submitted_detail,
          'submitted inspection and X5 case history render on read-only view')
    check(psql(f"SELECT count(*) FROM case_history WHERE target = '{high}'") == '4', 'case_history view returns the 4 case actions')
    check(psql("SELECT count(*) FROM case_history WHERE action::text IN ('signed_in','wrong_password')") == '0',
          'D34: case_history view exposes no auth/staff events')
    check('Case history' in co.get('/complaint-officer?tab=queue')[2], 'complaint officer cards include Case history (X5)')

    # F4: Return wrongly routed case.
    ret_fields, _ = forms(low_page, 'name="reason"')
    res_empty_ret = fo1.post(f'/field-officer/{low_id}', ret_fields + [('id', low_id), ('reason', '')])
    check(case(low, 'status') == 'assigned' and 'Write a reason' in res_empty_ret[2], 'returning requires a reason')

    res_ret = fo1.post(f'/field-officer/{low_id}', ret_fields + [('id', low_id), ('reason', 'Footpath drain belongs to Ward Maintenance')])
    check(redirects_to(res_ret, '/field-officer') and low in res_ret[1], 'returning redirects with tracking banner')
    check(case(low, 'status, officer_id IS NULL, return_reason') == 'returned|t|Footpath drain belongs to Ward Maintenance',
          'returned case clears officer_id and records return_reason')
    check(psql(f"SELECT new_value->>'reason' FROM audit_log WHERE action = 'case_returned' AND target = '{low}'")
          == 'Footpath drain belongs to Ward Maintenance', 'case_returned logged')

    low_citizen_photo = psql(f"SELECT p.id FROM complaint_photos p WHERE p.complaint_id = {low_id} AND p.kind = 'complaint'")
    check(photo_hidden(fo1, low_citizen_photo), 'returning officer loses photo access to returned case')

    co_queue = co.get('/complaint-officer?tab=queue')[2]
    check(low in co_queue and 'Footpath drain belongs to Ward Maintenance' in co_queue,
          'returned case and reason appear in Complaint Officer queue')
    act(co, 'queue', low, 'name="officer"', type='road_footpath_repair', department='ward_maintenance', severity='low', officer=fo2_id)
    check(case(low, 'status, return_reason IS NULL') == 'assigned|t', 're-assigned returned case clears return_reason')
    check(low in fo2.get('/field-officer')[2], 're-assigned case appears in new Field Officer queue')

    print(f'ALL {sign_in.passed} INSPECTION CHECKS PASSED')


if __name__ == '__main__':
    main()
