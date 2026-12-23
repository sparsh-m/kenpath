#!/usr/bin/env python3
"""Ward Officer AI summary, contradiction checks (AI7), and Marathi order draft (AI8) tests (D74-D78). Run with tests/run.sh."""
import json
import re
import time

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import ANDHERI, JPEG, citizen
from routing import act, case, forms, officer_id
from inspection import post_multipart
from rules import file_and_wait


def wait_for_ward_summary(case_id):
    status = ''
    for _ in range(60):
        status = psql(
            f"SELECT ai_status FROM ward_reviews WHERE complaint_id = {case_id} AND decided_at IS NULL"
        )
        if status and status != 'pending':
            return status
        time.sleep(0.2)
    return status


def main():
    sign_in.passed = 0
    c = citizen('9820000066')
    c_form = c.form('/report', 'name="photos"')

    # File an initial pothole near ANDHERI so duplicate detection catches c2 as a candidate.
    c_dup_orig = file_and_wait(c, c_form, 'DANGER LIVE WIRE open pit near school')
    c1 = file_and_wait(c, c_form, 'DANGER Pothole PHOTO_CONTRADICTION PHOTO_UNCLEAR on main road')
    c2 = file_and_wait(c, c_form, 'DANGER LIVE WIRE open pit near school')
    c3 = file_and_wait(c, c_form, 'Streetlight dark RAILWAY FAIL_SUMMARY on link road')

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')
    fo2_id = officer_id('FO002')

    act(co, 'queue', c1, 'name="officer"', type='pothole', department='roads_traffic', severity='high', officer=fo1_id)
    act(co, 'queue', c2, 'name="officer"', type='pothole', department='roads_traffic', severity='high', officer=fo1_id)
    act(co, 'queue', c3, 'name="officer"', type='light_not_working', department='ward_maintenance', severity='medium', officer=fo2_id)

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')

    c1_id = case(c1, 'id')
    c2_id = case(c2, 'id')
    c3_id = case(c3, 'id')

    # 1. c1: FO runs AI5 (producing PHOTO_UNCLEAR gap), then submits with downgraded severity (high -> low) and unchecked items.
    _, _, c1_fo_page = fo1.get(f'/field-officer/{c1_id}')
    c1_fo_fields, _ = forms(c1_fo_page, 'name="checklistCount"')
    res_draft1 = post_multipart(fo1, f'/field-officer/{c1_id}', c1_fo_fields + [
        ('id', c1_id), ('checklistCount', '3'), ('check_0', 'on'),
        ('remarks', 'Minor surface crack only'), ('severity', 'low'), ('estimatedCost', '2500'),
        ('report', 'Inspected road surface; minor crack.'), ('intent', 'ai_draft'),
    ], [('photos', 'c1.jpg', 'image/jpeg', JPEG)])
    check(res_draft1[0] == 200 and 'Inspection photo is unclear' in res_draft1[2],
          'c1 AI5 draft records photo gap before submit')

    _, _, c1_fo_ready = fo1.get(f'/field-officer/{c1_id}')
    c1_sub_fields, _ = forms(c1_fo_ready, 'name="checklistCount"')
    sub1 = post_multipart(fo1, f'/field-officer/{c1_id}', c1_sub_fields + [
        ('id', c1_id), ('checklistCount', '3'), ('check_0', 'on'),
        ('remarks', 'Minor surface crack only'), ('severity', 'low'), ('estimatedCost', '2500'),
        ('report', 'Inspected road surface; minor crack.'), ('intent', 'submit'),
    ])
    check(redirects_to(sub1, '/field-officer') and c1 in sub1[1], 'c1 inspection submitted')

    # D74/D75/D78: after() seeds pending -> done in Marathi (default X1) with deterministic + multimodal contradictions and Marathi order draft.
    st1 = wait_for_ward_summary(c1_id)
    check(st1 == 'done', f'D74/D75: after() completes ward summary for c1 (got {st1})')
    row1 = psql(
        f"SELECT ai_summary, ai_contradictions::text, ai_order_draft, ai_model, ai_generated_at IS NOT NULL "
        f"FROM ward_reviews WHERE complaint_id = {c1_id} AND decided_at IS NULL"
    )
    sum1_mr, contra1_mr_raw, order1_mr, model1, has_ts1 = row1.split('|', 4)
    contra1_mr = json.loads(contra1_mr_raw)
    check(model1 == 'mock/summary-model' and has_ts1 == 't', 'ward_reviews records ai_model and ai_generated_at')
    check(bool(re.search(r'[\u0900-\u097F]', sum1_mr)) and c1 in sum1_mr,
          'D78: automatic after() summary is written in Marathi')
    check(bool(re.search(r'[\u0900-\u097F]', order1_mr)) and '\n' in order1_mr and 'mmc:61' in order1_mr,
          'AI8: Marathi order draft includes Devanagari text, newline, and matched rule key')
    check(len(contra1_mr) >= 4 and all(bool(re.search(r'[\u0900-\u097F]', x)) for x in contra1_mr),
          f'D78: Marathi contradictions include severity mismatch, unchecked items, unaddressed AI5 gap, and photo contradiction (got {len(contra1_mr)})')

    # 2. Authorization & Ward Officer English refresh (D74, D78) + non-destructive UI check (D76).
    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')  # K/W
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')  # G/N

    _, _, wo1_c1_mr = wo1.get(f'/ward-officer/{c1_id}')
    check(sum1_mr in wo1_c1_mr and 'Use AI order in Approve' in wo1_c1_mr,
          'Ward Officer detail page renders AI7 summary and non-destructive apply buttons')
    # D76: orderText textareas must NOT be prefilled on load.
    approve_ta = re.search(r'<textarea[^>]*name="orderText"[^>]*>(.*?)</textarea>', wo1_c1_mr, re.S)
    check(approve_ta is not None and approve_ta.group(1) == '',
          'D76: approve orderText textarea starts empty without auto-prefilling ai_order_draft')

    # Cross-ward WO cannot refresh c1.
    ref_fields, _ = forms(wo1_c1_mr, 'value="refresh_ai"')
    wo2.post(f'/ward-officer/{c1_id}', ref_fields + [('id', c1_id), ('kind', 'refresh_ai')])
    check(psql(f"SELECT ai_summary FROM ward_reviews WHERE complaint_id = {c1_id} AND decided_at IS NULL") == sum1_mr,
          'G/N ward officer cannot refresh K/W ward summary')

    # WO1 switches to English and triggers on-demand refresh -> summary & contradictions switch to English while order_draft_mr stays Marathi.
    wo1.cookies['lang'] = 'en'
    res_ref1 = wo1.post(f'/ward-officer/{c1_id}', ref_fields + [('id', c1_id), ('kind', 'refresh_ai')])
    check(res_ref1[0] == 200 and 'AI case summary, contradictions, and Marathi order draft updated.' in res_ref1[2],
          'WO1 on-demand refresh succeeds in English')
    row1_en = psql(
        f"SELECT ai_summary, ai_contradictions::text, ai_order_draft FROM ward_reviews WHERE complaint_id = {c1_id} AND decided_at IS NULL"
    )
    sum1_en, contra1_en_raw, order1_after = row1_en.split('|', 2)
    contra1_en = json.loads(contra1_en_raw)
    check('Inspection for ' + c1 in sum1_en and bool(re.search(r'[\u0900-\u097F]', order1_after)),
          'D78: English refresh localizes summary to English while keeping AI8 order draft in Marathi')
    check(any('differs from routed severity' in g for g in contra1_en)
          and any('Checklist item left unchecked' in g for g in contra1_en)
          and any('Unaddressed inspection AI gap' in g for g in contra1_en)
          and any('Inspection photo does not match' in g for g in contra1_en),
          'AI7: English refresh surfaces severity mismatch, unchecked items, AI5 gap, and multimodal photo contradiction')

    # D76 CRLF check: submitting multiline ai_order_draft with \r\n verbatim logs ai_order_edited = false.
    app_fields, _ = forms(res_ref1[2], 'value="approve"')
    crlf_order = order1_after.replace('\n', '\r\n')
    res_app1 = wo1.post(f'/ward-officer/{c1_id}', app_fields + [
        ('id', c1_id), ('kind', 'approve'), ('orderText', crlf_order), ('reason', 'Approved with AI draft'),
    ])
    check(redirects_to(res_app1, '/ward-officer') and c1 in res_app1[1], 'c1 approved with multiline AI order')
    check(psql(f"SELECT new_value->>'ai_order_edited' FROM audit_log WHERE action = 'case_approved' AND target = '{c1}'") == 'false',
          'D76/X5: CRLF normalization logs ai_order_edited=false when multiline AI order draft confirmed unchanged')
    check('AI order draft confirmed unchanged' in wo1.get(f'/ward-officer/{c1_id}')[2],
          'CaseHistory displays AI order draft confirmed unchanged')

    # 3. c2: Zero cost on high severity + unreferred ai_emergency + unlinked duplicate candidate + multi-round return_fo.
    _, _, c2_fo_page = fo1.get(f'/field-officer/{c2_id}')
    c2_fields, _ = forms(c2_fo_page, 'name="checklistCount"')
    sub2 = post_multipart(fo1, f'/field-officer/{c2_id}', c2_fields + [
        ('id', c2_id), ('checklistCount', '3'), ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Site inspected'), ('severity', 'high'), ('estimatedCost', '0'),
        ('report', 'High severity pothole inspected at ₹0.'), ('intent', 'submit'),
    ], [('photos', 'c2.jpg', 'image/jpeg', JPEG)])
    check(redirects_to(sub2, '/field-officer') and c2 in sub2[1], 'c2 inspection submitted')

    st2 = wait_for_ward_summary(c2_id)
    check(st2 == 'done', f'c2 after() summary completed (got {st2})')
    _, _, wo1_c2_en = wo1.get(f'/ward-officer/{c2_id}')
    ref2_fields, _ = forms(wo1_c2_en, 'value="refresh_ai"')
    res_ref2 = wo1.post(f'/ward-officer/{c2_id}', ref2_fields + [('id', c2_id), ('kind', 'refresh_ai')])
    contra2 = json.loads(psql(f"SELECT ai_contradictions::text FROM ward_reviews WHERE complaint_id = {c2_id} AND decided_at IS NULL"))
    check(any('₹0 estimated cost' in g for g in contra2)
          and any('no emergency referral was logged' in g for g in contra2)
          and any('duplicate candidate(s) remain unlinked' in g for g in contra2),
          'AI7 deterministic checks detect ₹0 high-severity cost, unreferred AI emergency, and unlinked duplicates')

    # Return to FO -> closed review row keeps round 1; FO resubmit creates fresh open ward_reviews row; reject with edited AI order logs ai_order_edited=true.
    ret_fields, _ = forms(res_ref2[2], 'value="return_fo"')
    res_ret2 = wo1.post(f'/ward-officer/{c2_id}', ret_fields + [
        ('id', c2_id), ('kind', 'return_fo'), ('reason', 'Provide realistic cost estimate'),
    ])
    check(redirects_to(res_ret2, '/ward-officer') and c2 in res_ret2[1], 'c2 returned to FO')

    _, _, c2_fo_resub = fo1.get(f'/field-officer/{c2_id}')
    c2_resub_fields, _ = forms(c2_fo_resub, 'name="checklistCount"')
    sub2_again = post_multipart(fo1, f'/field-officer/{c2_id}', c2_resub_fields + [
        ('id', c2_id), ('checklistCount', '3'), ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Updated cost estimate'), ('severity', 'high'), ('estimatedCost', '4000'),
        ('report', 'Re-inspected with cost ₹4000.'), ('intent', 'submit'),
    ])
    check(redirects_to(sub2_again, '/field-officer') and c2 in sub2_again[1], 'c2 resubmitted by FO')
    st2_round2 = wait_for_ward_summary(c2_id)
    check(st2_round2 == 'done', f'second inspection round runs fresh ward summary (got {st2_round2})')
    check(psql(f"SELECT count(*) FROM ward_reviews WHERE complaint_id = {c2_id}") == '2',
          'D40/D75: multi-round return_fo preserves round 1 and creates a new open ward_reviews row for round 2')

    order2_mr = psql(f"SELECT ai_order_draft FROM ward_reviews WHERE complaint_id = {c2_id} AND decided_at IS NULL")
    _, _, wo1_c2_r2 = wo1.get(f'/ward-officer/{c2_id}')
    rej_fields, _ = forms(wo1_c2_r2, 'value="reject"')
    res_rej2 = wo1.post(f'/ward-officer/{c2_id}', rej_fields + [
        ('id', c2_id), ('kind', 'reject'), ('reason', 'Handled under emergency ward repair'),
        ('orderText', order2_mr.replace('\n', '\r\n') + '\r\nअतिरिक्त सूचना.'),
    ])
    check(redirects_to(res_rej2, '/ward-officer') and c2 in res_rej2[1], 'c2 rejected with edited AI order')
    check(psql(f"SELECT new_value->>'ai_order_edited' FROM audit_log WHERE action = 'case_rejected' AND target = '{c2}'") == 'true',
          'X5: edited AI order draft before reject logs ai_order_edited=true')
    check('AI order draft edited before confirmation' in wo1.get(f'/ward-officer/{c2_id}')[2],
          'CaseHistory displays AI order draft edited before confirmation')

    # 4. c3: T1 resilience when OpenRouter fails (FAIL_SUMMARY) + streetlight missing supplierRef + ai_other_agency deterministic checks.
    _, _, c3_fo_page = fo2.get(f'/field-officer/{c3_id}')
    c3_fields, _ = forms(c3_fo_page, 'name="checklistCount"')
    sub3 = post_multipart(fo2, f'/field-officer/{c3_id}', c3_fields + [
        ('id', c3_id), ('checklistCount', '3'), ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Pole near railway foot overbridge'), ('severity', 'medium'), ('estimatedCost', '1200'),
        ('supplierRef', ''), ('report', 'Checked streetlight near railway line.'), ('intent', 'submit'),
    ], [('photos', 'c3.jpg', 'image/jpeg', JPEG)])
    check(redirects_to(sub3, '/field-officer') and c3 in sub3[1], 'c3 inspection submitted')

    st3 = wait_for_ward_summary(c3_id)
    check(st3 == 'failed', f'T1/D75: FAIL_SUMMARY marks ward_reviews ai_status=failed (got {st3})')
    row3 = psql(
        f"SELECT ai_summary IS NULL, ai_order_draft IS NULL, ai_model IS NULL, ai_contradictions::text "
        f"FROM ward_reviews WHERE complaint_id = {c3_id} AND decided_at IS NULL"
    )
    s3_null, o3_null, m3_null, contra3_raw = row3.split('|', 3)
    contra3 = json.loads(contra3_raw)
    check(s3_null == 't' and o3_null == 't' and m3_null == 't',
          'ai_summary, ai_order_draft, and ai_model remain NULL when OpenRouter fails')
    check(len(contra3) >= 2, 'T1: deterministic streetlight supplierRef + ai_other_agency contradictions still saved on AI failure')

    _, _, wo1_c3 = wo1.get(f'/ward-officer/{c3_id}')
    check('AI summary generation failed' in wo1_c3, 'WO sees AI failure advisory banner')
    ref3_fields, _ = forms(wo1_c3, 'value="refresh_ai"')
    res_ref3 = wo1.post(f'/ward-officer/{c3_id}', ref3_fields + [('id', c3_id), ('kind', 'refresh_ai')])
    check(res_ref3[0] == 200
          and 'Streetlight inspection is missing supplier reference number' in res_ref3[2]
          and 'another agency’s job (Indian Railways)' in res_ref3[2],
          'English refresh after failure still shows deterministic streetlight & other-agency contradictions')

    app3_fields, _ = forms(res_ref3[2], 'value="approve"')
    res_app3 = wo1.post(f'/ward-officer/{c3_id}', app3_fields + [
        ('id', c3_id), ('kind', 'approve'),
        ('orderText', 'Verify BEST/Adani boundary and coordinate with Railways.'), ('reason', 'Manual order after AI failure'),
    ])
    check(redirects_to(res_app3, '/ward-officer') and c3 in res_app3[1],
          'T1: Ward Officer approves case cleanly after AI failure')
    check(psql(f"SELECT new_value ? 'ai_order_edited' FROM audit_log WHERE action = 'case_approved' AND target = '{c3}'") == 'f',
          'manual approval without ai_order_draft omits ai_order_edited')

    print(f'ALL {sign_in.passed} SUMMARY CHECKS PASSED')


if __name__ == '__main__':
    main()
